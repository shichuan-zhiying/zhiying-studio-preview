import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import {
  assertInsideDir,
  atomicWriteJson,
  atomicWriteText,
  pathExists,
  readJsonSafe,
  sanitizeSegmentName,
  RotatingLogger,
} from '@main/storage/atomic';
import { ResolvedAppPaths } from '@main/storage/paths';
import { SettingsService } from '@main/services/settings-service';
import { BRAND } from '@shared/brand';
import type {
  ApplySkillsResult,
  AppUpdateInfo,
  SkillUpdateItem,
  UpdateCheckResult,
  UpdateProgressEvent,
  UpdateSourceMode,
} from '@shared/types';

interface RawLatestManifest {
  schemaVersion?: number;
  appId?: string;
  version?: string;
  publishedAt?: string;
  installer?: string;
  size?: number;
  sha256?: string;
  notes?: string[];
}

interface RawSkillFileEntry {
  relPath: string;
  sha256: string;
  size?: number;
}

interface RawSkillEntry {
  name: string;
  title?: string;
  version?: string;
  sha256?: string;
  notes?: string;
  files?: RawSkillFileEntry[];
}

interface RawSkillsManifest {
  schemaVersion?: number;
  publishedAt?: string;
  skills?: RawSkillEntry[];
}

interface AppliedHotSkillRecord {
  version: string;
  sha256: string;
  files: Record<string, string>;
  appliedAt: string;
}

interface UpdateStateStore {
  schemaVersion: number;
  hotSkills: Record<string, AppliedHotSkillRecord>;
}

const VALID_SKILL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,60}$/;
const VALID_SHA256 = /^[a-f0-9]{64}$/i;
const VALID_INSTALLER = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,120}\.exe$/i;

function parseSemver(ver: string): { core: number[]; pre: string[] } | null {
  const m = String(ver || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    core: [Number(m[1]), Number(m[2]), Number(m[3])],
    pre: m[4] ? m[4].split('.') : [],
  };
}

export function compareVersions(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return String(a).localeCompare(String(b));
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] !== pb.core[i]) return pa.core[i] > pb.core[i] ? 1 : -1;
  }
  if (!pa.pre.length && !pb.pre.length) return 0;
  if (!pa.pre.length) return 1;
  if (!pb.pre.length) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) > Number(y) ? 1 : -1;
    if (xn !== yn) return xn ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

export function validateSafeRelPath(relPath: string): string {
  const raw = String(relPath || '').replace(/\\/g, '/').trim();
  if (!raw || raw.startsWith('/') || raw.includes('\0') || /^[a-zA-Z]:/.test(raw)) {
    throw new Error(`非法的文件相对路径：${relPath}`);
  }
  const segs = raw.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..' || s.startsWith('.'))) {
    throw new Error(`非法的文件相对路径：${relPath}`);
  }
  return segs.join('/');
}

export function isSubOrSamePath(parent: string, target: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(target));
  return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}

export function assertSafeUpdateSourceUrl(url: string): string {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('更新地址格式无效，请填写完整的 https:// 地址');
  }
  const isLocalLoopback =
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalLoopback) {
    throw new Error('远程更新地址必须使用 HTTPS（本机调试可使用 127.0.0.1）');
  }
  return clean;
}

async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function sha256Buffer(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function normalizeSkillManifest(raw: RawSkillsManifest | null): RawSkillEntry[] {
  if (!raw || !Array.isArray(raw.skills)) return [];
  const seen = new Set<string>();
  const out: RawSkillEntry[] = [];
  for (const item of raw.skills) {
    if (!item || typeof item.name !== 'string') continue;
    const name = item.name.trim();
    if (!VALID_SKILL_NAME.test(name) || seen.has(name)) continue;
    if (!Array.isArray(item.files) || item.files.length === 0) continue;
    const files: RawSkillFileEntry[] = [];
    for (const f of item.files) {
      if (!f || !VALID_SHA256.test(String(f.sha256 || ''))) continue;
      files.push({
        relPath: validateSafeRelPath(f.relPath),
        sha256: String(f.sha256).toLowerCase(),
        size: Number(f.size) || 0,
      });
    }
    if (!files.some((f) => f.relPath === 'SKILL.md')) continue;
    seen.add(name);
    const combinedHash = VALID_SHA256.test(String(item.sha256 || ''))
      ? String(item.sha256).toLowerCase()
      : sha256Buffer(
          files
            .map((f) => `${f.relPath}:${f.sha256}`)
            .sort()
            .join('\n')
        );
    out.push({
      name,
      title: String(item.title || name).trim(),
      version: String(item.version || '1.0.0').trim(),
      sha256: combinedHash,
      notes: String(item.notes || '').trim(),
      files,
    });
  }
  return out;
}

export interface UpdateServiceDeps {
  paths: ResolvedAppPaths;
  settings: SettingsService;
  logger: RotatingLogger;
  currentVersion?: string;
  emitProgress?: (evt: UpdateProgressEvent) => void;
  launchInstaller?: (installerPath: string) => void | Promise<void>;
  onBeforeQuit?: () => void;
}

export class UpdateService {
  private readonly paths: ResolvedAppPaths;
  private readonly settings: SettingsService;
  private readonly logger: RotatingLogger;
  private readonly currentVersion: string;
  private readonly emitProgress?: (evt: UpdateProgressEvent) => void;
  private readonly launchInstaller: (installerPath: string) => void | Promise<void>;
  private readonly onBeforeQuit?: () => void;
  private lastCheck: {
    mode: UpdateSourceMode;
    sourceBase: string;
    app: AppUpdateInfo | null;
    rawSkills: RawSkillEntry[];
  } | null = null;
  private busy = false;

  constructor(deps: UpdateServiceDeps) {
    this.paths = deps.paths;
    this.settings = deps.settings;
    this.logger = deps.logger;
    this.currentVersion = deps.currentVersion || BRAND.version;
    this.emitProgress = deps.emitProgress;
    this.launchInstaller =
      deps.launchInstaller ||
      ((installerPath: string) => {
        const child = spawn(installerPath, [], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
      });
    this.onBeforeQuit = deps.onBeforeQuit;
  }

  private get stateFile(): string {
    return path.join(this.paths.userDataDir, 'update-state.json');
  }

  private get dramaEngineSkillsDir(): string {
    return path.join(this.paths.userDataDir, 'drama-engine', 'skills');
  }

  private get downloadsDir(): string {
    return path.join(this.paths.userDataDir, 'updates');
  }

  private async readState(): Promise<UpdateStateStore> {
    const raw = await readJsonSafe<Partial<UpdateStateStore>>(this.stateFile, {});
    return {
      schemaVersion: 1,
      hotSkills: raw.hotSkills && typeof raw.hotSkills === 'object' ? raw.hotSkills : {},
    };
  }

  private async saveState(state: UpdateStateStore): Promise<void> {
    await atomicWriteJson(this.stateFile, state);
  }

  private async resolveSource(): Promise<{ mode: UpdateSourceMode; base: string; label: string }> {
    const s = await this.settings.getSettings();
    const mode: UpdateSourceMode = s.updateSourceMode || 'none';
    if (mode === 'none') return { mode: 'none', base: '', label: '未配置更新源' };
    if (mode === 'folder') {
      const dir = String(s.updateSourcePath || '').trim();
      if (!dir) throw new Error('请先选择「专用更新文件夹」路径（请勿选择项目文件夹）');
      const resolved = path.resolve(dir);
      if (isSubOrSamePath(s.projectsDir, resolved) || isSubOrSamePath(resolved, s.projectsDir)) {
        throw new Error('为了保护你的作品数据，更新源不能是项目文件夹或其父/子目录');
      }
      if (!(await pathExists(resolved))) {
        throw new Error(`找不到更新文件夹：${resolved}`);
      }
      return { mode: 'folder', base: resolved, label: resolved };
    }
    const url = assertSafeUpdateSourceUrl(s.updateSourceUrl || '');
    return { mode: 'https', base: url, label: url };
  }

  private async readJsonFromSource<T>(
    source: { mode: UpdateSourceMode; base: string },
    filename: string
  ): Promise<T | null> {
    if (source.mode === 'folder') {
      const full = assertInsideDir(source.base, path.join(source.base, filename));
      if (!(await pathExists(full))) return null;
      const text = await fs.readFile(full, 'utf8');
      return JSON.parse(text.replace(/^\uFEFF/, '')) as T;
    }
    const resp = await fetch(`${source.base}/${filename}`, {
      signal: AbortSignal.timeout(15_000),
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (resp.status === 404) return null;
    if (!resp.ok) throw new Error(`读取 ${filename} 失败 (HTTP ${resp.status})`);
    return (await resp.json()) as T;
  }

  private async readBinaryFromSource(
    source: { mode: UpdateSourceMode; base: string },
    relPath: string
  ): Promise<Buffer> {
    if (source.mode === 'folder') {
      const full = assertInsideDir(source.base, path.join(source.base, relPath));
      const stat = await fs.lstat(full);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`非法源文件：${relPath}`);
      }
      return fs.readFile(full);
    }
    const resp = await fetch(`${source.base}/${relPath.split('/').map(encodeURIComponent).join('/')}`, {
      signal: AbortSignal.timeout(30_000),
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!resp.ok) throw new Error(`下载 ${relPath} 失败 (HTTP ${resp.status})`);
    return Buffer.from(await resp.arrayBuffer());
  }

  private async inspectSkillStatus(entry: RawSkillEntry, state: UpdateStateStore): Promise<SkillUpdateItem> {
    const userDir = assertInsideDir(this.paths.userSkillsDir, path.join(this.paths.userSkillsDir, entry.name));
    const hasUser = await pathExists(path.join(userDir, 'SKILL.md'));
    const prev = state.hotSkills[entry.name];
    const files = entry.files || [];

    if (prev && prev.sha256 === entry.sha256) {
      if (hasUser) {
        return {
          name: entry.name,
          title: entry.title || entry.name,
          version: entry.version || '1.0.0',
          sha256: entry.sha256 || '',
          notes: entry.notes || '',
          status: 'latest',
          fileCount: files.length,
        };
      }
    }

    if (!hasUser) {
      const hasBuiltin = await pathExists(path.join(this.paths.builtinSkillsDir, entry.name, 'SKILL.md'));
      return {
        name: entry.name,
        title: entry.title || entry.name,
        version: entry.version || '1.0.0',
        sha256: entry.sha256 || '',
        notes: entry.notes || '',
        status: hasBuiltin ? 'update' : 'new',
        fileCount: files.length,
      };
    }

    // 已有本地版本：只有与上次官方热更新记录 SHA256 一致时才视为未改动，否则一律视作冲突保护本地修改！
    let matchesCurrentLocal = true;
    let matchesLastHot = Boolean(prev);
    for (const f of files) {
      const localPath = assertInsideDir(userDir, path.join(userDir, f.relPath));
      if (!(await pathExists(localPath))) {
        matchesCurrentLocal = false;
        matchesLastHot = false;
        break;
      }
      const localHash = (await sha256File(localPath)).toLowerCase();
      if (localHash !== f.sha256) matchesCurrentLocal = false;
      if (!prev || prev.files[f.relPath]?.toLowerCase() !== localHash) matchesLastHot = false;
    }

    if (matchesCurrentLocal) {
      return {
        name: entry.name,
        title: entry.title || entry.name,
        version: entry.version || '1.0.0',
        sha256: entry.sha256 || '',
        notes: entry.notes || '',
        status: 'latest',
        fileCount: files.length,
      };
    }

    if (matchesLastHot) {
      return {
        name: entry.name,
        title: entry.title || entry.name,
        version: entry.version || '1.0.0',
        sha256: entry.sha256 || '',
        notes: entry.notes || '',
        status: 'update',
        fileCount: files.length,
      };
    }

    return {
      name: entry.name,
      title: entry.title || entry.name,
      version: entry.version || '1.0.0',
      sha256: entry.sha256 || '',
      notes: entry.notes || '',
      status: 'conflict',
      fileCount: files.length,
      conflictReason: '检测到本机曾手动修改或自建过同名 Skill，默认跳过以保护你的内容',
    };
  }

  async checkForUpdates(): Promise<UpdateCheckResult> {
    const source = await this.resolveSource();
    if (source.mode === 'none') {
      return {
        checkedAt: new Date().toISOString(),
        mode: 'none',
        sourceLabel: source.label,
        app: null,
        skills: [],
        message: '尚未配置更新源。请选择同步盘里的「专用更新文件夹」或填写 HTTPS 更新地址。',
      };
    }

    this.emitProgress?.({ phase: 'checking', percent: 15, message: '正在检查更新清单…' });
    const [rawLatest, rawSkillsManifest, state] = await Promise.all([
      this.readJsonFromSource<RawLatestManifest>(source, 'latest.json'),
      this.readJsonFromSource<RawSkillsManifest>(source, 'skills-manifest.json'),
      this.readState(),
    ]);

    let appInfo: AppUpdateInfo | null = null;
    if (rawLatest) {
      if (rawLatest.appId && rawLatest.appId !== BRAND.appId) {
        throw new Error(`更新源中的应用标识不匹配（预期 ${BRAND.appId}）`);
      }
      if (!rawLatest.version || !VALID_INSTALLER.test(String(rawLatest.installer || ''))) {
        throw new Error('latest.json 格式不完整或安装包文件名非法');
      }
      if (!VALID_SHA256.test(String(rawLatest.sha256 || ''))) {
        throw new Error('latest.json 缺少有效的安装包 SHA256 校验值');
      }
      appInfo = {
        appId: rawLatest.appId || BRAND.appId,
        version: rawLatest.version,
        currentVersion: this.currentVersion,
        hasUpdate: compareVersions(rawLatest.version, this.currentVersion) > 0,
        publishedAt: rawLatest.publishedAt,
        installer: rawLatest.installer!,
        size: Number(rawLatest.size) || 0,
        sha256: rawLatest.sha256!.toLowerCase(),
        notes: Array.isArray(rawLatest.notes) ? rawLatest.notes.map((x) => String(x)).slice(0, 30) : [],
      };
    }

    // 严格只处理 skills-manifest.json 中开发者明确指定的 Skill
    const rawSkills = normalizeSkillManifest(rawSkillsManifest);
    const skills: SkillUpdateItem[] = [];
    for (const entry of rawSkills) {
      skills.push(await this.inspectSkillStatus(entry, state));
    }

    this.lastCheck = {
      mode: source.mode,
      sourceBase: source.base,
      app: appInfo,
      rawSkills,
    };

    const upgradableSkills = skills.filter((s) => s.status === 'update' || s.status === 'new').length;
    const message =
      appInfo?.hasUpdate && upgradableSkills > 0
        ? `发现新版本 v${appInfo.version}，以及 ${upgradableSkills} 套可热更新的指定 Skill`
        : appInfo?.hasUpdate
          ? `发现新版本 v${appInfo.version}`
          : upgradableSkills > 0
            ? `软件已是最新，发现 ${upgradableSkills} 套开发者指定 Skill 可热更新`
            : rawLatest || rawSkillsManifest
              ? '当前软件和指定 Skill 均已是最新'
              : '更新源中尚未找到 latest.json 或 skills-manifest.json';

    this.emitProgress?.({ phase: 'done', percent: 100, message });
    return {
      checkedAt: new Date().toISOString(),
      mode: source.mode,
      sourceLabel: source.label,
      app: appInfo,
      skills,
      message,
    };
  }

  private async backupDir(targetDir: string, skillName: string, reason: string): Promise<void> {
    if (!(await pathExists(targetDir))) return;
    const safeName = sanitizeSegmentName(skillName, 'Skill 名称');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const histRoot = assertInsideDir(
      this.paths.userSkillsHistoryDir,
      path.join(this.paths.userSkillsHistoryDir, safeName, `${stamp}_hotupdate`)
    );
    await fs.cp(targetDir, histRoot, { recursive: true });
    await atomicWriteJson(path.join(histRoot, '.meta.json'), {
      id: path.basename(histRoot),
      timestamp: new Date().toISOString(),
      reason,
    });
  }

  async applySkillUpdates(
    names: string[],
    allowOverwriteConflicts = false
  ): Promise<ApplySkillsResult> {
    if (this.busy) throw new Error('正在执行另一项更新任务，请稍候');
    this.busy = true;
    try {
      const check = await this.checkForUpdates();
      if (!this.lastCheck || check.mode === 'none') {
        throw new Error('请先配置更新源后再更新 Skill');
      }
      const source = { mode: this.lastCheck.mode, base: this.lastCheck.sourceBase };
      const wanted = new Set(names.map((n) => String(n || '').trim()).filter(Boolean));
      const state = await this.readState();
      const applied: string[] = [];
      const skipped: Array<{ name: string; reason: string }> = [];

      for (const entry of this.lastCheck.rawSkills) {
        if (!wanted.has(entry.name)) continue;
        const statusItem = check.skills.find((s) => s.name === entry.name);
        if (!statusItem || statusItem.status === 'latest') {
          skipped.push({ name: entry.name, reason: '已是最新版本' });
          continue;
        }
        if (statusItem.status === 'conflict' && !allowOverwriteConflicts) {
          skipped.push({ name: entry.name, reason: '本机已修改，默认跳过以保护你的内容' });
          continue;
        }

        // 1. 先全部下载并校验 SHA256（任何文件校验失败绝不写入目标目录）
        const verifiedFiles: Array<{ relPath: string; buf: Buffer; sha256: string }> = [];
        for (const f of entry.files || []) {
          const buf = await this.readBinaryFromSource(source, `skills/${entry.name}/${f.relPath}`);
          const actual = sha256Buffer(buf).toLowerCase();
          if (actual !== f.sha256) {
            throw new Error(`Skill「${entry.name}」的文件 ${f.relPath} 校验失败，可能尚未同步完成`);
          }
          verifiedFiles.push({ relPath: f.relPath, buf, sha256: actual });
        }

        // 2. 写入前在历史目录备份原有版本（覆盖用户目录或内置目录前均可回滚）
        const userSkillDir = assertInsideDir(
          this.paths.userSkillsDir,
          path.join(this.paths.userSkillsDir, entry.name)
        );
        const engineSkillDir = assertInsideDir(
          this.dramaEngineSkillsDir,
          path.join(this.dramaEngineSkillsDir, entry.name)
        );
        if (await pathExists(userSkillDir)) {
          await this.backupDir(userSkillDir, entry.name, `热更新到 v${entry.version || '1.0.0'} 前备份`);
        }

        // 3. 同步原子写入主进程 Skill 目录和内嵌工作台引擎 Skill 目录
        const fileHashes: Record<string, string> = {};
        for (const rootDir of [userSkillDir, engineSkillDir]) {
          await fs.mkdir(rootDir, { recursive: true });
          for (const vf of verifiedFiles) {
            const dst = assertInsideDir(rootDir, path.join(rootDir, vf.relPath));
            await fs.mkdir(path.dirname(dst), { recursive: true });
            await atomicWriteText(dst, vf.buf.toString('utf8'));
            fileHashes[vf.relPath] = vf.sha256;
          }
        }

        state.hotSkills[entry.name] = {
          version: entry.version || '1.0.0',
          sha256: entry.sha256 || '',
          files: fileHashes,
          appliedAt: new Date().toISOString(),
        };
        applied.push(entry.name);
        await this.logger.log('INFO', 'updates', `已热更新指定 Skill「${entry.name}」`, {
          version: entry.version,
        });
      }

      await this.saveState(state);
      return { applied, skipped };
    } finally {
      this.busy = false;
    }
  }

  async downloadAndInstallApp(): Promise<{ started: boolean; installerPath: string }> {
    if (this.busy) throw new Error('正在执行另一项更新任务，请稍候');
    this.busy = true;
    try {
      const check = await this.checkForUpdates();
      if (!this.lastCheck || !check.app) {
        throw new Error('更新源中未找到可用的软件更新包（latest.json）');
      }
      if (!check.app.hasUpdate) {
        throw new Error(`当前已是最新版本 v${this.currentVersion}`);
      }

      const appInfo = check.app;
      await fs.mkdir(this.downloadsDir, { recursive: true });
      const targetPath = assertInsideDir(this.downloadsDir, path.join(this.downloadsDir, appInfo.installer));
      const partPath = `${targetPath}.part`;

      if (this.lastCheck.mode === 'folder') {
        this.emitProgress?.({ phase: 'verifying', percent: 35, message: '正在校验本地同步的安装包…' });
        const srcPath = assertInsideDir(
          this.lastCheck.sourceBase,
          path.join(this.lastCheck.sourceBase, appInfo.installer)
        );
        const stat = await fs.lstat(srcPath);
        if (!stat.isFile() || stat.isSymbolicLink()) {
          throw new Error('安装包不是合法的本地文件');
        }
        const srcHash = (await sha256File(srcPath)).toLowerCase();
        if (srcHash !== appInfo.sha256) {
          throw new Error('安装包校验值不一致，可能同步盘还没传完，请稍后再试');
        }
        await fs.copyFile(srcPath, partPath);
      } else {
        this.emitProgress?.({ phase: 'downloading', percent: 5, message: `正在下载 v${appInfo.version}…` });
        const url = `${this.lastCheck.sourceBase}/${encodeURIComponent(appInfo.installer)}`;
        const resp = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) });
        if (!resp.ok || !resp.body) {
          throw new Error(`下载安装包失败 (HTTP ${resp.status})`);
        }
        const total = Number(resp.headers.get('content-length')) || appInfo.size || 0;
        let received = 0;
        const hash = crypto.createHash('sha256');
        const out = createWriteStream(partPath);
        const nodeStream = Readable.fromWeb(resp.body as unknown as import('node:stream/web').ReadableStream);
        await new Promise<void>((resolve, reject) => {
          nodeStream.on('data', (chunk: Buffer) => {
            received += chunk.length;
            hash.update(chunk);
            if (total > 0) {
              const pct = Math.min(92, Math.max(5, Math.round((received / total) * 90)));
              this.emitProgress?.({
                phase: 'downloading',
                percent: pct,
                message: `正在下载 v${appInfo.version}（${pct}%）…`,
              });
            }
          });
          nodeStream.on('error', reject);
          out.on('error', reject);
          out.on('finish', () => resolve());
          nodeStream.pipe(out);
        });
        const actualHash = hash.digest('hex').toLowerCase();
        if (actualHash !== appInfo.sha256) {
          await fs.rm(partPath, { force: true }).catch(() => {});
          throw new Error('下载的安装包 SHA256 校验未通过，已自动丢弃');
        }
      }

      const finalHash = (await sha256File(partPath)).toLowerCase();
      if (finalHash !== appInfo.sha256) {
        await fs.rm(partPath, { force: true }).catch(() => {});
        throw new Error('复制后的安装包 SHA256 校验未通过，已取消安装');
      }

      await fs.rm(targetPath, { force: true }).catch(() => {});
      await fs.rename(partPath, targetPath);

      this.emitProgress?.({
        phase: 'installing',
        percent: 98,
        message: `正在启动 v${appInfo.version} 安装程序…`,
      });
      await this.logger.log('INFO', 'updates', `校验通过，准备拉起安装包 v${appInfo.version}`, {
        installer: appInfo.installer,
      });
      await this.launchInstaller(targetPath);
      if (this.onBeforeQuit) {
        setTimeout(() => this.onBeforeQuit?.(), 400);
      }
      return { started: true, installerPath: targetPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.emitProgress?.({ phase: 'error', percent: 0, message: msg });
      throw err;
    } finally {
      this.busy = false;
    }
  }
}
