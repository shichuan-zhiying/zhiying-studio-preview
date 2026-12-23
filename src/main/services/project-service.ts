import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  assertInsideDir,
  atomicWriteJson,
  atomicWriteText,
  pathExists,
  readJsonSafe,
  sanitizeSegmentName,
  withFileLock,
} from '@main/storage/atomic';
import { ResolvedAppPaths } from '@main/storage/paths';
import { SettingsService } from '@main/services/settings-service';
import { migrateProjectFiles } from './project-transfer';
import { projectReels } from '@main/services/project-reels';
import type { ProjectReelOptions } from '@shared/types';
import { ImportProjectResult, LegacyProjectCandidate, ProjectMeta, ProjectSummary } from '@shared/types';

export const PROJECT_SCHEMA_VERSION = 1;

/**
 * 参照 AI漫剧工作台的项目直观可读目录规范
 */
export const PROJECT_SUBDIRS = [
  '剧本',
  '提示词',
  '图片',
  '图片/角色',
  '图片/场景',
  '图片/道具',
  '图片/站位图',
  '图片/分镜首帧',
  '图片/其他',
  '图片/验收',
  '图片/预览',
  '视频',
  '视频/历史视频',
  '画布',
  '素材',
  '声线',
  '声线/原始',
  '拆解',
  '验收',
  '最终文档',
  '.workbench',
  '.workbench/versions',
] as const;

export interface TrashHandler {
  (targetPath: string): Promise<void>;
}

async function countFilesRecursive(dirPath: string, exts?: Set<string>): Promise<number> {
  if (!(await pathExists(dirPath))) return 0;
  let total = 0;
  const entries = await fs.readdir(dirPath, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await countFilesRecursive(full, exts);
    } else if (entry.isFile()) {
      if (!exts || exts.has(path.extname(entry.name).toLowerCase())) {
        total += 1;
      }
    }
  }
  return total;
}

async function findFirstCoverImage(imagesDir: string): Promise<string | undefined> {
  if (!(await pathExists(imagesDir))) return undefined;
  const imgExts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
  const entries = await fs.readdir(imagesDir, { withFileTypes: true }).catch(() => []);
  // 优先取根目录正式图，如 图片1_xxx.png
  for (const entry of entries) {
    if (entry.isFile() && imgExts.has(path.extname(entry.name).toLowerCase())) {
      return path.join(imagesDir, entry.name);
    }
  }
  // 其次向角色/场景/分镜子目录找第一张图
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '验收') {
      const found = await findFirstCoverImage(path.join(imagesDir, entry.name));
      if (found) return found;
    }
  }
  return undefined;
}

const nameLock = (root: string) => path.join(root, '.project-names');
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT';

function projectTargetName(input: string, label: string) {
  const name = sanitizeSegmentName(input, label);
  if (name.startsWith('.') || name === '_系列') throw Error(label + '不能以点开头或使用系统的系列目录名。');
  return name;
}
async function copyName(root: string, base: string) {
  const existing = new Set((await fs.readdir(root)).map((n) => n.toLowerCase()));
  let candidate = base;
  for (let i = 2; existing.has(candidate.toLowerCase()); i++) {
    const suffix = '_' + i;
    const prefix = base.slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/, '');
    candidate = prefix + suffix;
  }
  return candidate;
}
async function requireUnused(dir: string) {
  const exists = await fs.lstat(dir).catch((e) => {
    if (!missing(e)) throw e;
    return null;
  });
  if (exists) throw Error('目标名称「' + path.basename(dir) + '」已存在');
}
async function ordinarySource(dir: string) {
  const stat = await fs.lstat(dir).catch((e) => {
    if (!missing(e)) throw e;
    return null;
  });
  if (!stat) throw Error('项目目录不存在');
  if (!stat.isDirectory()) throw Error('请选择实际的项目文件夹，不能使用文件、快捷方式或目录链接。');
}

function contains(parent: string, child: string) {
  const rel = path.relative(parent, child);
  return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}
function skipEntry(rel: string, portable: boolean) {
  if (portable) {
    const file = rel.split('/').at(-1)!;
    // The transferable workbench consists of content, drafts and revision history.
    // Generated skill mirrors, task tables, local configuration and indexes of
    // external folders belong to the original workstation.
    if (
      /^\.workbench\//i.test(rel) &&
      !/^\.workbench\/(?:(?:project|状态|对话|chat|创作草稿|canvas|画布)\.json$|(?:versions|版本|编辑草稿)(?:\/|$))/i.test(
        rel
      )
    )
      return true;
    if (
      file !== '.workbench' &&
      /^(?:\.|node_modules$|__pycache__$|Thumbs\.db$|desktop\.ini$|~\$)/i.test(file)
    )
      return true;
    if (
      /^(?:config|settings|providers?|accounts?|api[-_]?keys?|tokens?|auth|sessions?|credentials?|private[-_]?config|secrets?|vault|keychain|密钥|凭据|本机设置)(?:\.|$)/i.test(
        file
      )
    )
      return true;
    if (/\.(?:lnk|url|key|pem|pfx|p12|log|lock|crdownload|download)$/i.test(file)) return true;
  }
  // A receipt slot makes MediaTasks.submit look up the previous project. It must
  // never appear in a clone, even temporarily. The sample marker is also unique.
  return (
    /^\.workbench\/(?:媒体任务|导出中|示例\.json|参考资料索引\.md|参考缓存|项目内文字版|运行日志\.txt|codex_[^/]+\.txt)$/i.test(
      rel
    ) ||
    /(?:^|\/)[^/]+\.(?:tmp|part)$/i.test(rel) ||
    /^(?:\.git|\.env(?:\.[^/]+)?|\.codex|\.gemini|\.claude)$/i.test(rel)
  );
}
async function copyDirRecursiveCount(
  srcDir: string,
  dstDir: string,
  sidecars?: string[],
  rel = ''
): Promise<number> {
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  let count = 0;
  const files: string[] = [];
  for (const entry of entries) {
    const relative = rel ? rel + '/' + entry.name : entry.name;
    if (sidecars && entry.isSymbolicLink())
      throw Error('迁移项目含链接，请先把「' + entry.name + '」替换为普通文件或文件夹。');
    if (skipEntry(relative, !!sidecars)) continue;
    if (entry.isDirectory()) {
      const target = path.join(dstDir, entry.name);
      await fs.mkdir(target);
      count += await copyDirRecursiveCount(path.join(srcDir, entry.name), target, sidecars, relative);
    } else if (entry.isFile()) {
      if (
        sidecars &&
        /^(?:\.workbench\/(?:编辑草稿|versions|版本)\/.+\.json|图片\/(?:清单|资产)\.json|拆解\/.+\/frames\.json)$/i.test(
          relative
        ) &&
        !/^\.workbench\/versions\/[^/]*(?:画布|canvas)[^/]*\.json$/i.test(relative)
      )
        sidecars.push(relative);
      files.push(entry.name);
    } else
      throw Error('项目含链接或特殊文件，不能安全复制。请先将「' + entry.name + '」替换为普通文件或文件夹。');
  }
  // Keep file descriptors bounded and wait for all in-flight writes before rollback.
  for (let i = 0; i < files.length; i += 6) {
    const copied = await Promise.allSettled(
      files
        .slice(i, i + 6)
        .map((name) =>
          fs.copyFile(path.join(srcDir, name), path.join(dstDir, name), fs.constants.COPYFILE_EXCL)
        )
    );
    for (const result of copied) if (result.status === 'rejected') throw result.reason;
  }
  return count + files.length;
}
async function clearStage(root: string, stage: string, prefix: '.import-' | '.move-') {
  if (path.dirname(stage) !== path.resolve(root) || !path.basename(stage).startsWith(prefix)) return;
  const real = await fs.realpath(stage).catch(() => null);
  if (!real || real !== path.join(await fs.realpath(root), path.basename(stage))) return;
  await fs.rm(assertInsideDir(root, stage), { recursive: true, force: true, maxRetries: 3 }).catch(() => {
    throw Error('操作未完成。临时目录「' + path.basename(stage) + '」被占用，请关闭占用该目录的程序。');
  });
}

export class ProjectService {
  private readonly paths: ResolvedAppPaths;
  private readonly settingsService: SettingsService;
  private readonly trashFn: TrashHandler;

  constructor(paths: ResolvedAppPaths, settingsService: SettingsService, trashFn?: TrashHandler) {
    this.paths = paths;
    this.settingsService = settingsService;
    this.trashFn =
      trashFn ??
      (async (targetPath: string) => {
        await fs.rm(targetPath, { recursive: true, force: true });
      });
  }

  async getProjectsRoot(): Promise<string> {
    const settings = await this.settingsService.getSettings();
    await fs.mkdir(settings.projectsDir, { recursive: true });
    return settings.projectsDir;
  }

  private async ensureProjectSkeleton(projectDir: string): Promise<void> {
    for (const sub of PROJECT_SUBDIRS) {
      await fs.mkdir(path.join(projectDir, sub), { recursive: true });
    }
  }

  private async ensureSeriesSkeleton(projectsRoot: string, seriesName: string): Promise<void> {
    const safeSeries = sanitizeSegmentName(seriesName, '系列名称');
    const seriesDir = assertInsideDir(projectsRoot, path.join(projectsRoot, '_系列', safeSeries));
    await fs.mkdir(path.join(seriesDir, '各集总结'), { recursive: true });
    await fs.mkdir(path.join(seriesDir, '历史'), { recursive: true });
    await fs.mkdir(path.join(seriesDir, '声线'), { recursive: true });
    const specPath = path.join(seriesDir, '制作规范.md');
    if (!(await pathExists(specPath))) {
      await atomicWriteText(
        specPath,
        `# 《${safeSeries}》系列制作规范\n\n> 本文件在各集复盘时自动沉淀画风、角色连续性锁、运镜与声线标准。\n`
      );
    }
  }

  private async readProjectSummary(projectDir: string): Promise<ProjectSummary | null> {
    const wbDir = path.join(projectDir, '.workbench');
    if (!(await pathExists(wbDir))) return null;

    const dirName = path.basename(projectDir);
    const metaPath = path.join(wbDir, 'project.json');
    const legacyStatePath = path.join(wbDir, '状态.json');
    const stat = await fs.stat(projectDir);

    let meta = await readJsonSafe<ProjectMeta | null>(metaPath, null);
    if (!meta) {
      // 兼容尚未升级的旧 AI漫剧工作台状态文件
      const legacy = await readJsonSafe<Record<string, unknown>>(legacyStatePath, {});
      meta = {
        schemaVersion: PROJECT_SCHEMA_VERSION,
        id: crypto.randomUUID(),
        name: dirName,
        kind: 'drama',
        phase: typeof legacy.phase === 'string' ? legacy.phase : 'story',
        createdAt: stat.birthtime.toISOString(),
        updatedAt: stat.mtime.toISOString(),
        aspectRatio: '9:16',
        videoModel: typeof legacy.videoModel === 'string' ? legacy.videoModel : 'seedance-2.5',
        refDirs: Array.isArray(legacy.refDirs) ? legacy.refDirs.map(String) : [],
      };
      await atomicWriteJson(metaPath, meta);
    }

    const canvasJson = await readJsonSafe<{ nodes?: unknown[] }>(path.join(wbDir, 'canvas.json'), {});
    const legacyCanvasJson = await readJsonSafe<{ nodes?: unknown[] }>(path.join(wbDir, '画布.json'), {});
    const canvasNodesCount = (canvasJson.nodes ?? legacyCanvasJson.nodes ?? []).length;

    const [scriptDocs, promptDocs, imagesCount, videosCount, voicesCount, coverPath] = await Promise.all([
      countFilesRecursive(path.join(projectDir, '剧本'), new Set(['.md'])),
      countFilesRecursive(path.join(projectDir, '提示词'), new Set(['.md'])),
      countFilesRecursive(path.join(projectDir, '图片'), new Set(['.png', '.jpg', '.jpeg', '.webp'])),
      countFilesRecursive(path.join(projectDir, '视频'), new Set(['.mp4', '.mov', '.webm'])),
      countFilesRecursive(path.join(projectDir, '声线'), new Set(['.mp3', '.wav', '.m4a'])),
      findFirstCoverImage(path.join(projectDir, '图片')),
    ]);

    const changes = await Promise.all(
      ['canvas.json', '对话.json', '创作草稿.json', '状态.json'].map((f) =>
        fs
          .stat(path.join(wbDir, f))
          .then((s) => s.mtimeMs)
          .catch(() => 0)
      )
    );
    return {
      name: dirName,
      dirPath: projectDir,
      meta: {
        ...meta,
        name: dirName,
        updatedAt: new Date(
          Math.max(Date.parse(meta.updatedAt) || 0, stat.mtimeMs, ...changes)
        ).toISOString(),
      },
      stats: {
        docsCount: scriptDocs + promptDocs,
        imagesCount,
        videosCount,
        voicesCount,
        canvasNodesCount,
      },
      coverPath,
    };
  }

  async reels(names: string[], options?: ProjectReelOptions) {
    const { projectsDir } = await this.settingsService.getSettings();
    return projectReels(projectsDir, names, options);
  }

  async listProjects(): Promise<ProjectSummary[]> {
    const root = await this.getProjectsRoot();
    const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
    const summaries: ProjectSummary[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || entry.name === '_系列') continue;
      const summary = await this.readProjectSummary(path.join(root, entry.name));
      if (summary) summaries.push(summary);
    }

    summaries.sort((a, b) => b.meta.updatedAt.localeCompare(a.meta.updatedAt));
    return summaries;
  }

  async createProject(input: {
    name: string;
    kind: 'drama' | 'canvas';
    seriesName?: string;
    aspectRatio?: '9:16' | '16:9' | '1:1' | '3:4';
  }): Promise<ProjectSummary> {
    const root = await this.getProjectsRoot();
    const safeName = sanitizeSegmentName(input.name, '项目名称');
    const projectDir = assertInsideDir(root, path.join(root, safeName));

    // Reserve the name without merging a new skeleton into a concurrently published copy.
    await withFileLock(nameLock(root), async () => {
      try {
        await fs.mkdir(projectDir);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST')
          throw Error('项目「' + safeName + '」已存在，请换一个名称');
        throw e;
      }
    });

    const now = new Date().toISOString();
    const settings = await this.settingsService.getSettings();
    const seriesName = input.seriesName?.trim() || undefined;

    await this.ensureProjectSkeleton(projectDir);
    if (seriesName) {
      await this.ensureSeriesSkeleton(root, seriesName);
    }

    const meta: ProjectMeta = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: crypto.randomUUID(),
      name: safeName,
      kind: input.kind,
      seriesName,
      phase: input.kind === 'canvas' ? 'canvas' : 'story',
      createdAt: now,
      updatedAt: now,
      aspectRatio: input.aspectRatio ?? settings.defaultAspectRatio,
      videoModel: 'seedance-2.5',
      refDirs: [],
    };

    await Promise.all([
      atomicWriteJson(path.join(projectDir, '.workbench', 'project.json'), meta),
      atomicWriteJson(path.join(projectDir, '.workbench', '状态.json'), {
        created: now,
        kind: input.kind === 'canvas' ? 'canvas' : 'workbench',
        session: { id: null, started: false },
        phase: '对话',
        images: { items: {}, progress: '' },
        finalRel: null,
      }),
      atomicWriteJson(path.join(projectDir, '.workbench', '对话.json'), []),
      atomicWriteJson(path.join(projectDir, '.workbench', 'chat.json'), []),
      atomicWriteJson(path.join(projectDir, '.workbench', 'canvas.json'), {
        schemaVersion: 1,
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [],
        edges: [],
      }),
      atomicWriteJson(path.join(projectDir, '.workbench', 'video-jobs.json'), []),
      atomicWriteJson(path.join(projectDir, '.workbench', 'ledger.json'), {
        schemaVersion: 1,
        events: [],
      }),
    ]);

    const summary = await this.readProjectSummary(projectDir);
    if (!summary) throw new Error('项目创建后读取元数据失败');
    return summary;
  }

  async renameProject(oldName: string, newName: string): Promise<ProjectSummary> {
    const root = path.resolve(await this.getProjectsRoot());
    const safeOld = projectTargetName(oldName, '原项目名');
    const safeNew = projectTargetName(newName, '新项目名');
    const oldDir = assertInsideDir(root, path.join(root, safeOld));
    const newDir = assertInsideDir(root, path.join(root, safeNew));
    return withFileLock(nameLock(root), async () => {
      await ordinarySource(oldDir);
      await ordinarySource(path.join(oldDir, '.workbench'));
      if (safeOld === safeNew) {
        const existing = await this.readProjectSummary(oldDir);
        if (!existing) throw Error('项目不存在');
        return existing;
      }
      await requireUnused(newDir);
      // Never copy media on a rename. Prepare replacements and backups for just
      // the affected JSON records, and publish them with same-volume renames.
      const stage = await fs.mkdtemp(path.join(root, '.move-'));
      const plan: Array<{ file: string; next: string; backup?: string }> = [];
      let moved = false,
        applied = 0,
        recovery = false;
      try {
        await migrateProjectFiles(
          oldDir,
          {
            mode: 'rename',
            source: oldDir,
            realSource: await fs.realpath(oldDir),
            target: newDir,
            schema: PROJECT_SCHEMA_VERSION,
          },
          async (file, data) => {
            const src = assertInsideDir(oldDir, path.join(oldDir, file));
            const next = path.join(stage, 'new-' + plan.length + '.json');
            const backup = path.join(stage, 'old-' + plan.length + '.json');
            const exists = await fs
              .copyFile(src, backup)
              .then(() => true)
              .catch((e) => {
                if (!missing(e)) throw e;
                return false;
              });
            await atomicWriteJson(next, data);
            plan.push({ file, next, backup: exists ? backup : undefined });
          }
        );
        await requireUnused(newDir);
        await fs.rename(oldDir, newDir);
        moved = true;
        for (const change of plan) {
          await fs.rename(change.next, path.join(newDir, change.file));
          applied++;
        }
        const summary = await this.readProjectSummary(newDir);
        if (!summary) throw Error('重命名后读取项目失败');
        return summary;
      } catch (error) {
        if (moved) {
          try {
            for (let i = applied - 1; i >= 0; --i) {
              const { file, backup } = plan[i];
              const dest = path.join(newDir, file);
              if (backup) await fs.rename(backup, dest);
              else await fs.unlink(dest);
            }
            await requireUnused(oldDir);
            await fs.rename(newDir, oldDir);
          } catch {
            recovery = true;
            throw Error(
              '重命名未完成。项目保留在「' +
                safeNew +
                '」，请保留同目录的恢复文件夹 ' +
                path.basename(stage) +
                '。'
            );
          }
        }
        throw error;
      } finally {
        if (!recovery) await clearStage(root, stage, '.move-');
      }
    });
  }

  async trashProject(name: string): Promise<boolean> {
    const root = await this.getProjectsRoot();
    const safeName = sanitizeSegmentName(name, '项目名称');
    const projectDir = assertInsideDir(root, path.join(root, safeName));
    if (!(await pathExists(projectDir))) {
      throw new Error(`项目「${safeName}」不存在`);
    }
    await this.trashFn(projectDir);
    return true;
  }

  /**
   * 扫描本机旧版「AI漫剧工作台」默认文档目录中的历史项目
   */
  async scanLegacyWorkbenchProjects(): Promise<LegacyProjectCandidate[]> {
    const roots = [
      this.paths.legacyWorkbenchProjectsDir,
      path.join(path.dirname(this.paths.defaultProjectsDir), '智影画布综合工作台'),
    ];
    const candidates = await Promise.all([...new Set(roots)].map((root) => this.scanProjectRoot(root)));
    return candidates.flat().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  private async scanProjectRoot(legacyRoot: string): Promise<LegacyProjectCandidate[]> {
    if (!(await pathExists(legacyRoot))) return [];

    const entries = await fs.readdir(legacyRoot, { withFileTypes: true }).catch(() => []);
    const results: LegacyProjectCandidate[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.') || entry.name === '_系列') continue;
      const full = path.join(legacyRoot, entry.name);
      const hasWb = await pathExists(path.join(full, '.workbench'));
      const hasScriptOrImages =
        (await pathExists(path.join(full, '剧本'))) || (await pathExists(path.join(full, '图片')));
      if (!hasWb && !hasScriptOrImages) continue;
      const st = await fs.stat(full);
      results.push({
        name: entry.name,
        dirPath: full,
        updatedAt: st.mtime.toISOString(),
        hasWorkbenchMeta: hasWb,
      });
    }

    results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return results;
  }

  /**
   * 一键只读复制导入旧版 AI漫剧工作台项目（绝不破坏原目录）
   */
  async importLegacyProject(sourceDir: string, targetName?: string): Promise<ImportProjectResult> {
    if (!sourceDir?.trim()) throw Error('请先选择项目文件夹。');
    const source = path.resolve(sourceDir);
    await ordinarySource(source);
    const root = path.resolve(await this.getProjectsRoot());
    const base = projectTargetName(targetName || path.basename(source), '导入项目名');
    const [realSource, realRoot] = await Promise.all([fs.realpath(source), fs.realpath(root)]);
    if (contains(realSource, realRoot)) {
      throw Error('请选中一个具体的项目文件夹，导入来源不能包含当前项目库。');
    }
    const entries = await fs.readdir(source, { withFileTypes: true });
    if (
      !entries.some(
        (e) => e.isDirectory() && ['.workbench', '剧本', '图片', '提示词', '视频', '素材'].includes(e.name)
      )
    ) {
      throw Error('未识别到项目。请选择含有 .workbench、剧本、提示词或素材的项目文件夹。');
    }
    const mode = !path.relative(path.dirname(realSource), realRoot) ? 'copy' : 'import';
    return this.publishProject(source, realSource, root, base, mode);
  }

  /**
   * Restorable private snapshot. User-authored documents, messages and media are
   * intentionally retained as written. Only studio-managed metadata is detached.
   */
  async createHandoff(
    name: string,
    parentDir: string
  ): Promise<{ name: string; dirPath: string; copiedFiles: number }> {
    const library = path.resolve(await this.getProjectsRoot());
    const base = projectTargetName(name, '项目名');
    const source = assertInsideDir(library, path.join(library, base));
    if (!parentDir || !path.isAbsolute(parentDir)) throw Error('请选择项目库外的现有文件夹。');
    const root = path.resolve(parentDir);
    await ordinarySource(source);
    await ordinarySource(path.join(source, '.workbench'));
    const destination = await fs.lstat(root).catch((e) => {
      if (!missing(e)) throw e;
      return null;
    });
    if (!destination?.isDirectory()) throw Error('请选择现有的目标文件夹，不支持快捷方式或目录链接。');
    const [realSource, realRoot, realLibrary] = await Promise.all([
      fs.realpath(source),
      fs.realpath(root),
      fs.realpath(library),
    ]);
    if (contains(library, root) || contains(realLibrary, realRoot) || contains(realSource, realRoot)) {
      throw Error('请在项目库和源项目以外选择保存位置。');
    }
    const result = await this.publishProject(source, realSource, root, base, 'handoff').catch(
      (error: NodeJS.ErrnoException) => {
        switch (error.code) {
          case 'ENOSPC':
          case 'EDQUOT':
            throw Error('保存位置空间不足，请清理空间或换一个磁盘。');
          case 'EROFS':
          case 'EACCES':
          case 'EPERM':
            throw Error('无法读写文件，请检查项目读取权限，并选择可写入的保存位置。');
          case 'EBUSY':
            throw Error('部分文件正在使用，请关闭占用文件的程序后重试。');
          case 'ENAMETOOLONG':
            throw Error('保存路径过长，请改用层级更少的保存位置。');
          case 'ENOENT':
            throw Error('复制期间文件发生变化，请等待保存完成后重试。');
          default:
            throw error;
        }
      }
    );
    return { name: result.project.name, dirPath: result.project.dirPath, copiedFiles: result.copiedFiles };
  }

  private async publishProject(
    source: string,
    realSource: string,
    root: string,
    base: string,
    mode: 'copy' | 'import' | 'handoff'
  ): Promise<ImportProjectResult> {
    const sidecars: string[] | undefined = mode === 'handoff' ? [] : undefined;
    const stage = await fs.mkdtemp(path.join(root, '.import-'));
    let committed = false;
    try {
      const copiedFiles = await copyDirRecursiveCount(source, stage, sidecars);
      await this.ensureProjectSkeleton(stage);
      // Concurrent copies can transfer their media independently. Choose a final
      // name only when ready to publish, after all other completed imports.
      return await withFileLock(nameLock(root), async () => {
        const name = await copyName(root, base);
        const target = assertInsideDir(root, path.join(root, name));
        await migrateProjectFiles(
          stage,
          {
            source,
            realSource,
            target,
            mode,
            sidecars,
            schema: PROJECT_SCHEMA_VERSION,
          },
          (file, data) => atomicWriteJson(assertInsideDir(stage, path.join(stage, file)), data)
        );
        const summary = await this.readProjectSummary(stage);
        if (!summary) throw Error('导入项目后校验失败');
        const project: ProjectSummary = {
          ...summary,
          name,
          dirPath: target,
          meta: { ...summary.meta, name },
          coverPath: summary.coverPath
            ? path.join(target, path.relative(stage, summary.coverPath))
            : undefined,
        };
        await requireUnused(target);
        await fs.rename(stage, target);
        committed = true;
        return { project, copiedFiles };
      });
    } finally {
      if (!committed) await clearStage(root, stage, '.import-');
    }
  }
}
