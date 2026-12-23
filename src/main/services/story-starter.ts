import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertInsideDir,
  atomicWriteJson,
  atomicWriteText,
  readJsonSafe,
  sanitizeSegmentName,
  withFileLock,
} from '@main/storage/atomic';
import { starterDocuments, stories, starterId, type StoryId } from '@shared/starters';
import type { ProjectSummary } from '@shared/types';
import type { ProjectService } from './project-service';
import type { CanvasService } from './canvas-service';

type ProjectInput = Parameters<ProjectService['createProject']>[0];
type NewProject = ProjectInput & { starter?: string; importedScript?: string };
type ImageJob = { n: number; name: string; prompt: string };
type LocalImages = {
  collectImageJobs: (dir: string) => Promise<ImageJob[]>;
  jobKey: (job: ImageJob) => string;
};
const artRel = '图片/图片1_美术风格设定.png';

async function requireFreeTarget(target: string) {
  try {
    await fs.lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw Error('项目「' + path.basename(target) + '」已存在，请换一个名称');
}

async function readArtwork(resources: string, id: StoryId) {
  const source = path.join(resources, 'assets', 'stories', id + '.png');
  const file = await fs.readFile(source).catch(() => null);
  if (!file) throw Error('未找到内置插画，请检查应用资源。');
  if (
    file.length < 45 ||
    file.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    file.subarray(-8, -4).toString('ascii') !== 'IEND'
  )
    throw Error('内置插画不完整，请重新安装完整的软件包。');
  return file;
}

async function initialState(root: string) {
  const stateFile = path.join(root, '.workbench', '状态.json');
  const state = await readJsonSafe<Record<string, unknown> | null>(stateFile, null);
  if (!state || typeof state !== 'object' || Array.isArray(state))
    throw Error('无法读取新建项目的状态，请检查项目目录。');
  return { stateFile, state };
}

async function populate(
  root: string,
  name: string,
  id: StoryId,
  created: ProjectSummary,
  picture: Buffer,
  images: LocalImages,
  canvas: CanvasService
) {
  const story = stories[id];
  const documents = starterDocuments(id, name, created.meta.aspectRatio);
  for (const [file, md] of Object.entries(documents)) {
    await atomicWriteText(assertInsideDir(root, path.join(root, file)), md + '\n');
  }
  await fs.writeFile(path.join(root, artRel), picture, { flag: 'wx' });
  const jobs = await images.collectImageJobs(root);
  const [job] = jobs;
  if (jobs.length !== 1 || job.n !== 1 || !job.name || !job.prompt)
    throw Error('无法识别模板中的美术设定图。');
  const art = {
    name: job.name,
    n: job.n,
    rel: artRel,
    key: images.jobKey(job),
    source: '本地故事模板',
    attempts: 0,
    problems: [],
  };
  await atomicWriteJson(path.join(root, '图片', '清单.json'), [art]);
  const { stateFile, state } = await initialState(root);
  await atomicWriteJson(stateFile, {
    ...state,
    images: {
      items: { 1: { ...art, state: '设定图', ready: true, attempt: 0, t: Date.now() } },
      progress: '',
    },
  });
  await atomicWriteJson(path.join(root, '.workbench', '对话.json'), [
    {
      role: 'assistant',
      time: new Date().toISOString(),
      text:
        '**' +
        name +
        '**\n\n' +
        story.seed +
        '\n\n已放入 ' +
        story.shots.length +
        ' 个分镜、1 张风格设定图和整套提示词。你可以在「创作文档」里直接改结局，也可以告诉我想让主角做出什么选择。\n\n项目保存在本机，尚未生成视频。',
    },
  ]);

  // Only parse local files here. No image, video or writing request is scheduled.
  const doc = await canvas.syncFromProjectDocs(created.name);
  const shots = doc.nodes.filter((n) => n.data.kind === 'video_gen');
  const reference = doc.nodes.find((n) => n.data.kind === 'asset' && n.data.mediaRel === artRel);
  if (
    !reference ||
    !doc.nodes.some((n) => n.data.kind === 'script') ||
    shots.length !== story.shots.length ||
    shots.some(
      (n) =>
        n.data.aspectRatio !== created.meta.aspectRatio ||
        !(Number(n.data.durationSec) > 0) ||
        !doc.edges.some((e) => e.source === reference.id && e.target === n.id)
    )
  ) {
    throw Error('未能完整载入故事分镜，请重试。');
  }
  // The reader resolves mediaRel against the project on every open. Never
  // persist a local preview URL that will break after the final rename.
  for (const node of [...doc.nodes, ...(doc.boards ?? []).flatMap((board) => board.nodes)]) {
    if (node.data.mediaRel) delete node.data.previewImageUrl;
  }
  await atomicWriteJson(path.join(root, '.workbench', 'canvas.json'), doc);
  return {
    ...created.stats,
    docsCount: Object.keys(documents).length,
    imagesCount: jobs.length,
    canvasNodesCount: doc.nodes.length,
  };
}

function initialContent({ kind, starter, importedScript }: NewProject) {
  if (importedScript === undefined) {
    if (starter === undefined) return;
    if (!starterId(starter) || kind !== 'drama') throw Error('请选择已有的故事模板。');
    return { type: 'story', id: starter } as const;
  }
  if (starter !== undefined) throw Error('导入剧本时不能同时选择故事模板。');
  if (kind !== 'drama') throw Error('导入剧本时请选择剧本项目。');
  if (typeof importedScript !== 'string') throw Error('未能读取剧本正文，请重新选择文件。');
  // The local document editor and direct-import.js both limit UTF-16 string length.
  if (importedScript.length > 2_000_000) throw Error('剧本超过 200 万字符，请分章后再导入。');
  if (!/[^\s\u200b-\u200d\u2060]/u.test(importedScript)) throw Error('剧本正文为空，请选择有内容的文件。');
  // Reject binary controls and lone surrogates that UTF-8 serialization would silently replace.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(importedScript))
    throw Error('剧本含有无效字符，请检查文件编码后重试。');
  return { type: 'script', text: importedScript } as const;
}

async function importScript(root: string, created: ProjectSummary, script: string) {
  const { stateFile, state } = await initialState(root);
  // The new project is still private. Never interpret input as a path, follow
  // Markdown links, add a trailing newline, or replace a pre-existing file.
  await fs.writeFile(path.join(root, '剧本', '剧本.md'), script, { encoding: 'utf8', flag: 'wx' });
  const time = new Date().toISOString();
  await atomicWriteJson(stateFile, { ...state, scriptImportedAt: time });
  await atomicWriteJson(path.join(root, '.workbench', '对话.json'), [
    {
      role: 'assistant',
      time,
      text: '已导入剧本，原文件没有改动。你可以在「创作文档」里打开「剧本」继续编辑，按 Ctrl+S 保存。\n\n本次导入在本机完成，未向模型发送正文。',
    },
  ]);
  return { ...created.stats, docsCount: 1 };
}

// Never remove a different project, a directory link, or an unverified folder.
async function discardStage(library: string, stageName: string, created: ProjectSummary) {
  const stage = assertInsideDir(library, path.join(library, stageName));
  if (!created.meta.id || created.name !== stageName || created.dirPath !== stage) return;
  const realRoot = await fs.realpath(library).catch(() => null);
  const realStage = await fs.realpath(stage).catch(() => null);
  if (!realRoot || realStage !== path.join(realRoot, stageName)) return;
  const meta = await readJsonSafe<{ id?: string } | null>(
    path.join(stage, '.workbench', 'project.json'),
    null
  );
  if (meta?.id === created.meta.id)
    await fs.rm(stage, { recursive: true, force: true, maxRetries: 2 }).catch(() => {});
}

type Populate = (root: string, name: string, created: ProjectSummary) => Promise<ProjectSummary['stats']>;

async function createStaged(
  projects: ProjectService,
  input: ProjectInput,
  library: string,
  target: string,
  writeContent: Populate,
  cover?: string
): Promise<ProjectSummary> {
  const name = path.basename(target);
  // A unique hidden sibling keeps incomplete projects out of the library.
  const stageName = '.zy-start-' + crypto.randomUUID();
  const stage = assertInsideDir(library, path.join(library, stageName));
  const created = await projects.createProject({ ...input, name: stageName });
  try {
    if (created.dirPath !== stage || created.name !== stageName)
      throw Error('项目库已更改，请在当前项目库重新创建。');
    const stats = await writeContent(stage, name, created);
    const meta = { ...created.meta, name, updatedAt: new Date().toISOString() };
    await atomicWriteJson(path.join(stage, '.workbench', 'project.json'), meta);
    if (path.resolve(await projects.getProjectsRoot()) !== library)
      throw Error('项目库已更改，请在当前项目库重新创建。');
    // Another app may have created a project while this one was being prepared.
    await requireFreeTarget(target);
    await fs.rename(stage, target);
    return { meta, stats, name, dirPath: target, coverPath: cover ? path.join(target, cover) : undefined };
  } catch (error) {
    // The library can also change between our first lookup and createProject().
    const owner = created.dirPath === stage ? library : await projects.getProjectsRoot().catch(() => null);
    if (owner) await discardStage(owner, stageName, created);
    throw error;
  }
}

export async function startProject(
  projects: ProjectService,
  canvas: CanvasService,
  resources: string,
  input: NewProject
): Promise<ProjectSummary> {
  const content = initialContent(input);
  if (input.seriesName !== undefined && typeof input.seriesName !== 'string')
    throw Error('请填写有效的系列名称。');
  const seriesName = input.seriesName?.trim() ? sanitizeSegmentName(input.seriesName, '系列名称') : undefined;
  const name = sanitizeSegmentName(input.name, '项目名称');
  if (name.startsWith('.') || name === '_系列') throw Error('请换一个项目名，项目库保留了这个名称。');
  const options = { name, kind: input.kind, aspectRatio: input.aspectRatio, seriesName };
  const library = path.resolve(await projects.getProjectsRoot());
  const target = assertInsideDir(library, path.join(library, name));
  // Serialize all creation paths by their final destination, including case variants.
  return withFileLock(target, async () => {
    if (!content) return projects.createProject(options);
    await requireFreeTarget(target);
    if (options.aspectRatio !== undefined && !['9:16', '16:9', '1:1', '3:4'].includes(options.aspectRatio))
      throw Error('请选择支持的项目画幅。');
    if (content.type === 'script')
      return createStaged(projects, options, library, target, (root, _, created) =>
        importScript(root, created, content.text)
      );
    const { id } = content;
    const picture = await readArtwork(resources, id);
    const enginePath = path.join(resources, 'drama-workbench-engine', 'lib', 'images.mjs');
    const images = (await import(pathToFileURL(enginePath).href)) as LocalImages;
    return createStaged(
      projects,
      options,
      library,
      target,
      (root, title, created) => populate(root, title, id, created, picture, images, canvas),
      artRel
    );
  });
}
