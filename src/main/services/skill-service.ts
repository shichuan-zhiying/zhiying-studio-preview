import fs from 'node:fs/promises';
import path from 'node:path';
import {
  assertInsideDir,
  atomicWriteJson,
  withFileLock,
  atomicWriteText,
  pathExists,
  readJsonSafe,
  sanitizeSegmentName,
} from '@main/storage/atomic';
import { ResolvedAppPaths } from '@main/storage/paths';
import { SkillCategory, SkillDetail, SkillHistoryEntry, SkillSummary } from '@shared/types';

interface SkillRegistryStore {
  schemaVersion: number;
  disabled: Record<string, boolean>;
  stageBindings: Record<string, string[]>;
}

const DEFAULT_STAGE_BINDINGS: Record<string, string[]> = {
  'short-drama-director': ['story', 'storyboard', 'image', 'video'],
  'sd-script-engine': ['story'],
  'sd-decision-engine': ['storyboard'],
  'sd-storyboard-engine': ['storyboard'],
  'sd-combat-engine': ['storyboard', 'video'],
  'sd-xuanhuan-engine': ['storyboard', 'video'],
  'sd-real-engine': ['storyboard', 'video'],
  'sd-asset-engine': ['image'],
  'sd-feed-engine': ['video'],
  'sd-qc-engine': ['accept'],
  'sd-recon-engine': ['viral'],
  'seedance-storyboard-s1': ['story', 'video'],
  'drama-scene-blocking': ['storyboard', 'image'],
  'drama-asset-image-prompts': ['image'],
  'drama-sound-music-prompts': ['sound'],
  'anime-2d-style-layer': ['image', 'video'],
  'suno-engineer': ['sound'],
  'drama-evaluator': ['accept'],
  'drama-quality-review': ['accept'],
  'short-drama-review': ['accept'],
  'viral-video-decomposer': ['viral'],
  'viral-video-deconstructor': ['viral'],
};

function classifySkill(name: string, source: 'builtin' | 'override' | 'user'): SkillCategory {
  if (name === 'short-drama-director' || name.startsWith('sd-')) return 'director_suite';
  if (name.startsWith('viral-')) return 'viral_analysis';
  if (name.includes('review') || name.includes('evaluator')) return 'review_qc';
  if (
    name.startsWith('drama-') ||
    name.startsWith('seedance-') ||
    name === 'anime-2d-style-layer' ||
    name === 'suno-engineer'
  ) {
    return 'pipeline_style';
  }
  return source === 'user' ? 'custom' : 'pipeline_style';
}

function parseFrontmatter(
  raw: string,
  fallbackName: string
): {
  title: string;
  description: string;
  version?: string;
} {
  let title = fallbackName;
  let description = '';
  let version: string | undefined;

  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    const block = fmMatch[1];
    const descMatch = block.match(/^description:\s*(?:"([\s\S]*?)"|'([\s\S]*?)'|([^\r\n]+))/m);
    if (descMatch) {
      description = (descMatch[1] ?? descMatch[2] ?? descMatch[3] ?? '').trim();
    }
    const verMatch = block.match(/^version:\s*["']?([^"'\r\n]+)["']?/m);
    if (verMatch) {
      version = verMatch[1].trim();
    }
  }

  const h1Match = raw.match(/^#\s+(.+)$/m);
  if (h1Match) {
    title = h1Match[1].trim();
  }

  return { title, description, version };
}

async function listFilesRelative(rootDir: string, current = rootDir): Promise<string[]> {
  if (!(await pathExists(current))) return [];
  const out: string[] = [];
  const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await listFilesRelative(rootDir, full)));
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

async function copyDir(src: string, dst: string): Promise<void> {
  await fs.mkdir(dst, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDir(s, d);
    } else if (entry.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

export class SkillService {
  private readonly paths: ResolvedAppPaths;

  constructor(paths: ResolvedAppPaths) {
    this.paths = paths;
  }

  private async readRegistry(): Promise<SkillRegistryStore> {
    const stored = await readJsonSafe<Partial<SkillRegistryStore>>(this.paths.skillRegistryFile, {});
    return {
      schemaVersion: 1,
      disabled: stored.disabled ?? {},
      stageBindings: stored.stageBindings ?? {},
    };
  }

  private async saveRegistry(reg: SkillRegistryStore): Promise<void> {
    await atomicWriteJson(this.paths.skillRegistryFile, reg);
  }

  private async getSkillLocation(name: string): Promise<{
    safeName: string;
    builtinDir: string;
    userDir: string;
    hasBuiltin: boolean;
    hasUser: boolean;
    activeDir: string;
    source: 'builtin' | 'override' | 'user';
  }> {
    const safeName = sanitizeSegmentName(name, 'Skill 名称');
    if (safeName.startsWith('.')) throw new Error('技能名称不能以点号开头');
    const builtinDir = assertInsideDir(
      this.paths.builtinSkillsDir,
      path.join(this.paths.builtinSkillsDir, safeName)
    );
    const userDir = assertInsideDir(this.paths.userSkillsDir, path.join(this.paths.userSkillsDir, safeName));
    const hasBuiltin = await pathExists(path.join(builtinDir, 'SKILL.md'));
    const hasUser = await pathExists(path.join(userDir, 'SKILL.md'));
    const source: 'builtin' | 'override' | 'user' = hasUser ? (hasBuiltin ? 'override' : 'user') : 'builtin';
    const activeDir = hasUser ? userDir : builtinDir;
    return { safeName, builtinDir, userDir, hasBuiltin, hasUser, activeDir, source };
  }

  private async snapshotBeforeChange(safeName: string, activeDir: string, reason: string): Promise<void> {
    if (!(await pathExists(activeDir))) return;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const id = `${stamp}_${Math.random().toString(36).slice(2, 6)}`;
    const histRoot = assertInsideDir(
      this.paths.userSkillsHistoryDir,
      path.join(this.paths.userSkillsHistoryDir, safeName, id)
    );
    await copyDir(activeDir, histRoot);
    await atomicWriteJson(path.join(histRoot, '.meta.json'), {
      id,
      timestamp: new Date().toISOString(),
      reason,
    });
  }

  async listSkills(): Promise<SkillSummary[]> {
    const reg = await this.readRegistry();
    const names = new Set<string>();

    for (const dir of [this.paths.builtinSkillsDir, this.paths.userSkillsDir]) {
      if (!(await pathExists(dir))) continue;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
        if (await pathExists(path.join(dir, entry.name, 'SKILL.md'))) {
          names.add(entry.name);
        }
      }
    }

    const list: SkillSummary[] = [];
    for (const name of Array.from(names).sort()) {
      const loc = await this.getSkillLocation(name);
      const mdPath = path.join(loc.activeDir, 'SKILL.md');
      const [raw, stat, files] = await Promise.all([
        fs.readFile(mdPath, 'utf8'),
        fs.stat(mdPath),
        listFilesRelative(loc.activeDir),
      ]);
      const parsed = parseFrontmatter(raw, name);
      list.push({
        name,
        title: parsed.title,
        description: parsed.description,
        version: parsed.version,
        category: classifySkill(name, loc.source),
        source: loc.source,
        enabled: !reg.disabled[name],
        fileCount: files.length,
        boundStages: reg.stageBindings[name] ?? DEFAULT_STAGE_BINDINGS[name] ?? [],
        updatedAt: stat.mtime.toISOString(),
      });
    }

    return list;
  }

  async getSkill(name: string): Promise<SkillDetail> {
    const loc = await this.getSkillLocation(name);
    if (!loc.hasBuiltin && !loc.hasUser) {
      throw new Error(`找不到 Skill「${loc.safeName}」`);
    }
    const reg = await this.readRegistry();
    const mdPath = path.join(loc.activeDir, 'SKILL.md');
    const [content, stat, files] = await Promise.all([
      fs.readFile(mdPath, 'utf8'),
      fs.stat(mdPath),
      listFilesRelative(loc.activeDir),
    ]);
    const parsed = parseFrontmatter(content, loc.safeName);

    return {
      name: loc.safeName,
      title: parsed.title,
      description: parsed.description,
      version: parsed.version,
      category: classifySkill(loc.safeName, loc.source),
      source: loc.source,
      enabled: !reg.disabled[loc.safeName],
      fileCount: files.length,
      boundStages: reg.stageBindings[loc.safeName] ?? DEFAULT_STAGE_BINDINGS[loc.safeName] ?? [],
      updatedAt: stat.mtime.toISOString(),
      content,
      referenceFiles: files.filter((f) => f !== 'SKILL.md'),
    };
  }

  async saveSkill(input: {
    name: string;
    content: string;
    reason?: string;
    isNew?: boolean;
  }): Promise<SkillDetail> {
    return withFileLock(
      path.join(this.paths.userSkillsDir, sanitizeSegmentName(input.name, '技能名称').toLowerCase()),
      async () => {
        const loc = await this.getSkillLocation(input.name);
        if (input.isNew && (loc.hasBuiltin || loc.hasUser)) {
          throw new Error(`Skill「${loc.safeName}」已存在，请换一个英文标识名`);
        }

        if (loc.hasUser || loc.hasBuiltin) {
          await this.snapshotBeforeChange(loc.safeName, loc.activeDir, input.reason || '手动编辑保存');
        }

        // 首次修改内置 Skill 时先复制其 references 子文件到用户覆盖目录，防止丢失参考资料
        if (!loc.hasUser && loc.hasBuiltin) {
          await copyDir(loc.builtinDir, loc.userDir);
        }

        await fs.mkdir(loc.userDir, { recursive: true });
        await atomicWriteText(path.join(loc.userDir, 'SKILL.md'), input.content);
        return this.getSkill(loc.safeName);
      }
    );
  }

  async setEnabled(name: string, enabled: boolean): Promise<SkillSummary> {
    const loc = await this.getSkillLocation(name);
    if (!loc.hasBuiltin && !loc.hasUser) throw new Error(`Skill「${loc.safeName}」不存在`);
    const reg = await this.readRegistry();
    if (enabled) {
      delete reg.disabled[loc.safeName];
    } else {
      reg.disabled[loc.safeName] = true;
    }
    await this.saveRegistry(reg);
    const detail = await this.getSkill(loc.safeName);
    const { content: _c, referenceFiles: _r, ...summary } = detail;
    return summary;
  }

  async setBoundStages(name: string, stages: string[]): Promise<SkillSummary> {
    const loc = await this.getSkillLocation(name);
    if (!loc.hasBuiltin && !loc.hasUser) throw new Error(`Skill「${loc.safeName}」不存在`);
    const reg = await this.readRegistry();
    reg.stageBindings[loc.safeName] = Array.from(new Set(stages.map((s) => s.trim()).filter(Boolean)));
    await this.saveRegistry(reg);
    const detail = await this.getSkill(loc.safeName);
    const { content: _c, referenceFiles: _r, ...summary } = detail;
    return summary;
  }

  async resetToBuiltin(name: string): Promise<SkillDetail> {
    return withFileLock(
      path.join(this.paths.userSkillsDir, sanitizeSegmentName(name, '技能名称').toLowerCase()),
      async () => {
        const loc = await this.getSkillLocation(name);
        if (!loc.hasBuiltin) {
          throw new Error(`「${loc.safeName}」为用户自建 Skill，没有内置默认版本`);
        }
        if (loc.hasUser) {
          await this.snapshotBeforeChange(loc.safeName, loc.userDir, '恢复内置默认前备份');
          await fs.rm(loc.userDir, { recursive: true, force: true });
        }
        return this.getSkill(loc.safeName);
      }
    );
  }

  async removeSkill(name: string): Promise<boolean> {
    return withFileLock(
      path.join(this.paths.userSkillsDir, sanitizeSegmentName(name, '技能名称').toLowerCase()),
      async () => {
        const loc = await this.getSkillLocation(name);
        if (loc.hasBuiltin) {
          throw new Error('默认内置 Skill 不可直接删除，你可以选择将其「停用」或「恢复默认」');
        }
        if (!loc.hasUser) {
          throw new Error(`Skill「${loc.safeName}」不存在`);
        }
        await this.snapshotBeforeChange(loc.safeName, loc.userDir, '删除用户 Skill 前备份');
        await fs.rm(loc.userDir, { recursive: true, force: true });
        return true;
      }
    );
  }

  private async replaceFolder(
    name: string,
    dir: string,
    reason: string,
    isHistory = false
  ): Promise<SkillDetail> {
    const safeName = sanitizeSegmentName(name, '技能名称');
    const root = this.paths.userSkillsDir;
    return withFileLock(path.join(root, safeName.toLowerCase()), async () => {
      const loc = await this.getSkillLocation(safeName);
      await fs.mkdir(root, { recursive: true });
      const [actualRoot, source] = await Promise.all([fs.realpath(root), fs.realpath(dir)]);
      const inside = (parent: string, child: string) => {
        const rel = path.relative(parent, child);
        return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
      };
      if (isHistory) {
        if (!inside(await fs.realpath(this.paths.userSkillsHistoryDir), source))
          throw new Error('找不到指定的历史备份版本');
      } else if (inside(actualRoot, source) || inside(source, actualRoot)) {
        throw new Error('请从技能库以外的文件夹导入，当前文件夹已在库中或包含技能库。');
      }
      if (
        !(await fs
          .lstat(path.join(source, 'SKILL.md'))
          .then((s) => s.isFile())
          .catch(() => false))
      ) {
        throw new Error('请选择根目录含有 SKILL.md 文件的单个技能文件夹。');
      }
      const existing = await fs.lstat(loc.userDir).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') throw err;
        return null;
      });
      if (existing && (!existing.isDirectory() || existing.isSymbolicLink() || !loc.hasUser)) {
        throw new Error('同名位置已有其他文件，请更换技能目录名。');
      }
      // Stage beside the target so both renames stay on one volume. Never delete a source
      // selected in the picker, and keep the old directory until the new one can be read.
      const temp = await fs.mkdtemp(path.join(root, '.replace-'));
      const incoming = path.join(temp, 'incoming'),
        old = path.join(temp, 'old');
      let keepRecovery = false,
        installed = false,
        moved = false;
      try {
        await copyDir(source, incoming);
        await fs.readFile(path.join(incoming, 'SKILL.md'), 'utf8');
        if (loc.hasUser || loc.hasBuiltin)
          await this.snapshotBeforeChange(loc.safeName, loc.activeDir, reason);
        if (existing) {
          await fs.rename(loc.userDir, old);
          moved = true;
        }
        await fs.rename(incoming, loc.userDir);
        installed = true;
        return await this.getSkill(loc.safeName);
      } catch (error) {
        try {
          if (installed) await fs.rename(loc.userDir, incoming);
          if (moved) await fs.rename(old, loc.userDir);
        } catch {
          keepRecovery = true;
          throw new Error('无法自动还原，已保留原文件。请检查目录 ' + temp);
        }
        throw error;
      } finally {
        if (!keepRecovery) await fs.rm(temp, { recursive: true, force: true }).catch(() => {});
      }
    });
  }

  async importSkillFolder(sourceDir: string): Promise<SkillDetail> {
    const resolved = path.resolve(sourceDir);
    return this.replaceFolder(path.basename(resolved), resolved, '文件夹导入覆盖前备份');
  }

  async listHistory(name: string): Promise<SkillHistoryEntry[]> {
    const safeName = sanitizeSegmentName(name, 'Skill 名称');
    const histDir = assertInsideDir(
      this.paths.userSkillsHistoryDir,
      path.join(this.paths.userSkillsHistoryDir, safeName)
    );
    if (!(await pathExists(histDir))) return [];

    const entries = await fs.readdir(histDir, { withFileTypes: true }).catch(() => []);
    const result: SkillHistoryEntry[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const meta = await readJsonSafe<Partial<SkillHistoryEntry>>(
        path.join(histDir, entry.name, '.meta.json'),
        {}
      );
      result.push({
        id: entry.name,
        timestamp: meta.timestamp || entry.name,
        reason: meta.reason || '历史备份',
      });
    }
    result.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return result;
  }

  async restoreHistory(name: string, historyId: string): Promise<SkillDetail> {
    const loc = await this.getSkillLocation(name);
    const safeHistId = sanitizeSegmentName(historyId, '历史版本 ID');
    const snapDir = assertInsideDir(
      this.paths.userSkillsHistoryDir,
      path.join(this.paths.userSkillsHistoryDir, loc.safeName, safeHistId)
    );
    if (!(await pathExists(path.join(snapDir, 'SKILL.md')))) {
      throw new Error('找不到指定的历史备份版本');
    }
    return this.replaceFolder(loc.safeName, snapDir, '回滚到 ' + safeHistId + ' 前备份', true);
  }
}
