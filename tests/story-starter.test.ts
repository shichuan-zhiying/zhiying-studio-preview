import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { resolveAppPaths } from '@main/storage/paths';
import { RotatingLogger } from '@main/storage/atomic';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { CanvasService } from '@main/services/canvas-service';
import { startProject } from '@main/services/story-starter';
import { stories } from '@shared/starters';
// @ts-expect-error The production workbench engine is shipped as JavaScript.
import * as engine from '../resources/drama-workbench-engine/lib/project.mjs';
// @ts-expect-error The production image manifest reader is shipped as JavaScript.
import { imageStatus } from '../resources/drama-workbench-engine/lib/images.mjs';
// @ts-expect-error The editable document store is shipped as JavaScript.
import { openDesk } from '../resources/drama-workbench-engine/lib/document-desk.mjs';

const blocked = vi.hoisted(() =>
  vi.fn(() => {
    throw Error('本地故事不能发送请求或启动模型客户端。');
  }),
);
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: blocked,
  execFile: blocked,
  exec: blocked,
}));

const { buildVideoJobs, check, isRunning, readDocs, videoView } = engine;
const resources = path.resolve(__dirname, '../resources');
let temp: string, projects: ProjectService, canvas: CanvasService, settingsService: SettingsService;
const json = async (dir: string, rel: string) => JSON.parse(await fs.readFile(path.join(dir, rel), 'utf8'));
const create = (
  name: string,
  starter: 'crane' | 'bird' = 'crane',
  aspectRatio: '16:9' | '9:16' | '1:1' | '3:4' = '16:9',
) => startProject(projects, canvas, resources, { name, kind: 'drama', starter, aspectRatio });

beforeEach(async () => {
  blocked.mockClear();
  vi.stubGlobal('fetch', blocked);
  temp = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-story-test-'));
  const paths = resolveAppPaths({
    userDataDir: path.join(temp, 'data'),
    documentsDir: path.join(temp, 'docs'),
    installResourcesDir: resources,
  });
  const vault = new CredentialVault(paths.credentialsFile);
  settingsService = new SettingsService(paths, vault);
  projects = new ProjectService(paths, settingsService);
  canvas = new CanvasService({
    paths,
    settingsService,
    skillService: new SkillService(paths),
    vault,
    logger: new RotatingLogger(paths.logsDir),
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (
    temp &&
    path.dirname(temp) === path.resolve(os.tmpdir()) &&
    path.basename(temp).startsWith('zy-story-test-')
  )
    await fs.rm(temp, { recursive: true, force: true, maxRetries: 2 });
  expect(blocked).not.toHaveBeenCalled();
});

const cases = (['bird', 'crane'] as const).flatMap((id) =>
  (['9:16', '16:9', '1:1', '3:4'] as const).map((ratio) => ({ id, ratio })),
);

test.each(cases)('$id · $ratio 从创作文档、图片到四个五秒视频任务均能离线解析', async ({ id, ratio }) => {
  const story = stories[id];
  const p = await create(story.name + ' 试映版', id, ratio);
  expect(p.meta).toMatchObject({ kind: 'drama', aspectRatio: ratio, name: p.name });
  expect(p.stats).toEqual({
    docsCount: 5,
    imagesCount: 1,
    videosCount: 0,
    voicesCount: 0,
    canvasNodesCount: 6,
  });
  const [saved] = await projects.listProjects();
  expect(saved).toMatchObject({
    name: p.name,
    dirPath: p.dirPath,
    stats: p.stats,
    coverPath: p.coverPath,
    meta: { id: p.meta.id },
  });
  const dir = p.dirPath;
  expect(
    (await fs.readFile(p.coverPath!)).equals(
      await fs.readFile(path.join(resources, 'assets', 'stories', id + '.png')),
    ),
  ).toBe(true);
  const docs = await readDocs(dir);
  expect(docs.story).toContain(story.seed);
  expect(docs.image).toContain(story.reference);
  expect(docs.video).toContain(ratio);
  expect(docs.sound).toContain(story.sound);
  expect(docs.storyboard).toContain(story.fixed);
  expect((await check(dir)).issues).toEqual([]);
  const messages = await json(dir, '.workbench/对话.json');
  expect(messages).toHaveLength(1);
  expect(messages[0].text).toContain('创作文档');
  expect(messages[0].text).toContain(p.name);
  const state = await json(dir, '.workbench/状态.json');
  expect(state.session.started).toBe(false);
  expect(state.images.items[1]).toMatchObject({ ready: true, state: '设定图', attempt: 0 });
  const status = await imageStatus(dir, state.images.items);
  expect(status).toHaveLength(1);
  expect(status[0]).toMatchObject({
    status: 'done',
    job: { n: 1, name: '美术风格设定' },
    rec: { key: status[0].key, attempts: 0 },
  });
  const view = await videoView(dir);
  expect(view).toMatchObject({ grouped: true, total: 20 });
  expect(view.groups).toHaveLength(4);
  expect(view.clips).toHaveLength(4);
  const jobs = await buildVideoJobs(dir, { keys: ['clip:1', 'clip:2', 'clip:3', 'clip:4'] });
  expect(jobs).toHaveLength(4);
  const persisted = await fs.readFile(path.join(dir, '.workbench/canvas.json'), 'utf8');
  expect(persisted).not.toMatch(/\.zy-start-|zy-media:/);
  const board = await canvas.loadCanvas(p.name);
  expect(board.nodes).toHaveLength(6);
  const art = board.nodes.find((n) => n.data.kind === 'asset')!;
  expect(art.data).toMatchObject({ title: '美术风格设定', status: 'done', mediaRel: status[0].rec.rel });
  expect(art.data.previewImageUrl).toBe('zy-media://local?path=' + encodeURIComponent(p.coverPath!));
  expect(board.nodes.filter((n) => n.data.kind === 'script')).toHaveLength(1);
  const shots = board.nodes.filter((n) => n.data.kind === 'video_gen');
  expect(shots).toHaveLength(4);
  for (const [i, shot] of shots.entries()) {
    expect(shot.data).toMatchObject({ durationSec: 5, aspectRatio: ratio, docRefs: [1], status: 'idle' });
    expect(shot.data.prompt).toContain(story.shots[i][2]);
    expect(shot.data.sharedPrompt).toContain(ratio);
    expect(board.edges).toContainEqual(expect.objectContaining({ source: art.id, target: shot.id }));
    expect(view.clips[i]).toMatchObject({
      start: i * 5,
      end: (i + 1) * 5,
      dur: 5,
      warn: '',
      generationSec: 5,
    });
    expect(jobs[i]).toMatchObject({
      missing: [],
      refs: [1],
      req: { ratio, duration: 5, images: [p.coverPath] },
    });
    expect(jobs[i].req.prompt).toContain(story.shots[i][2]);
  }
  expect(isRunning(p.name)).toBeNull();
  expect(await json(dir, '.workbench/video-jobs.json')).toEqual([]);
  expect(await fs.readdir(path.join(dir, '视频'))).toEqual(['历史视频']);
  const [reel] = await projects.reels([p.name]);
  expect(reel).toMatchObject({ shotCount: 4, durationSec: 20, frames: [art.data.previewImageUrl] });
});

test('同名并发创建只保留一份完整工程，已有剧本不被覆盖', async () => {
  const name = '同时创建';
  const attempts = await Promise.allSettled([create(name, 'bird'), create(name, 'crane')]);
  expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
  expect(attempts.find((a) => a.status === 'rejected')).toMatchObject({
    reason: expect.objectContaining({ message: expect.stringContaining('已存在') }),
  });
  const [p] = await projects.listProjects();
  const original = path.join(p.dirPath, '剧本', '剧本.md');
  await fs.writeFile(original, '用户保存的不同版本');
  await expect(create('  ' + name + '  ')).rejects.toThrow('已存在');
  expect(await fs.readFile(original, 'utf8')).toBe('用户保存的不同版本');
  expect(await fs.readdir(await projects.getProjectsRoot())).toEqual([name]);
  expect((await projects.listProjects())[0].meta.id).toEqual(p.meta.id);
});

test('失败仅回收自己的半成品，不暴露暂存工程，原项目和系列不受影响', async () => {
  const base = await projects.createProject({ name: '已有项目', kind: 'drama', seriesName: '已有系列' });
  const library = await projects.getProjectsRoot();
  const spec = path.join(library, '_系列', '已有系列', '制作规范.md');
  await fs.writeFile(spec, '客户的原始规范');
  const sync = canvas.syncFromProjectDocs.bind(canvas);
  vi.spyOn(canvas, 'syncFromProjectDocs').mockImplementationOnce(async (name) => {
    await sync(name);
    expect((await projects.listProjects()).map((p) => p.name)).toEqual([base.name]);
    throw Error('模拟同步被中断');
  });
  await expect(
    startProject(projects, canvas, resources, {
      name: '未完成',
      kind: 'drama',
      seriesName: '已有系列',
      starter: 'bird',
    }),
  ).rejects.toThrow('模拟同步被中断');
  expect((await fs.readdir(library)).sort()).toEqual(['_系列', base.name].sort());
  expect(await fs.readFile(spec, 'utf8')).toBe('客户的原始规范');
  expect((await create('未完成')).stats.canvasNodesCount).toBe(6);
});

test('准备期间其他程序占用目标名称时，不能替换对方刚写入的文件', async () => {
  const original = canvas.syncFromProjectDocs.bind(canvas);
  const name = '目录占用',
    target = path.join(await projects.getProjectsRoot(), name);
  vi.spyOn(canvas, 'syncFromProjectDocs').mockImplementationOnce(async (stage) => {
    const doc = await original(stage);
    await fs.mkdir(target);
    await fs.writeFile(path.join(target, '保留.txt'), '已存在的目录');
    return doc;
  });
  await expect(create(name)).rejects.toThrow('已存在');
  expect(await fs.readdir(target)).toEqual(['保留.txt']);
  expect(await fs.readFile(path.join(target, '保留.txt'), 'utf8')).toBe('已存在的目录');
  expect(await fs.readdir(await projects.getProjectsRoot())).toEqual([name]);
});

test('同步缺少参考图连接时停止发布，可使用原名称重新创建', async () => {
  const sync = canvas.syncFromProjectDocs.bind(canvas);
  vi.spyOn(canvas, 'syncFromProjectDocs').mockImplementationOnce(async (name) => {
    const doc = await sync(name);
    doc.edges = doc.edges.filter((edge) => edge.target !== 'sync_vid_2');
    return doc;
  });
  await expect(create('测试镜头')).rejects.toThrow('完整载入故事分镜');
  expect(await fs.readdir(await projects.getProjectsRoot())).toEqual([]);
  expect((await create('测试镜头')).stats.canvasNodesCount).toBe(6);
});

test('不支持的模板、非法系列、缺失或损坏的插画不会在项目库留下空项目', async () => {
  const input = { name: '演练', kind: 'drama', starter: 'bird' } as const;
  await expect(
    startProject(projects, canvas, resources, { ...input, starter: '../unknown' }),
  ).rejects.toThrow('故事模板');
  await expect(startProject(projects, canvas, resources, { ...input, kind: 'canvas' })).rejects.toThrow(
    '故事模板',
  );
  await expect(
    startProject(projects, canvas, resources, { ...input, seriesName: '../invalid' }),
  ).rejects.toThrow('系列名称');
  await expect(startProject(projects, canvas, resources, { ...input, name: '_系列' })).rejects.toThrow(
    '保留',
  );
  await expect(startProject(projects, canvas, temp, input)).rejects.toThrow('未找到内置插画');
  const folder = path.join(temp, 'assets', 'stories');
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, 'bird.png'), '截断的插画');
  await expect(startProject(projects, canvas, temp, input)).rejects.toThrow('插画不完整');
  expect(await fs.readdir(await projects.getProjectsRoot())).toHaveLength(0);
});

test('新建空画布不加载任何故事，未指定画幅的故事沿用本机默认值，改名后美术设定随项目移动', async () => {
  await settingsService.updateSettings({ defaultAspectRatio: '3:4' });
  const blank = await startProject(projects, canvas, temp, { name: '纯画布', kind: 'canvas' });
  expect(blank.stats).toMatchObject({ docsCount: 0, imagesCount: 0, canvasNodesCount: 0 });
  const p = await startProject(projects, canvas, resources, { name: '空中', kind: 'drama', starter: 'bird' });
  expect(p.meta.aspectRatio).toBe('3:4');
  const renamed = await projects.renameProject(p.name, '空中 第二稿');
  const loaded = await canvas.loadCanvas(renamed.name);
  const art = loaded.nodes.find((n) => n.id === 'sync_img_1')!;
  expect(art.data.previewImageUrl).toBe('zy-media://local?path=' + encodeURIComponent(renamed.coverPath!));
  const [job] = await buildVideoJobs(renamed.dirPath, { keys: ['clip:1'] });
  expect(job.req.images).toEqual([renamed.coverPath]);
  expect(job.req.ratio).toBe('3:4');
});

test('视频组单优先使用明确写出的画幅，其次项目画幅，场景文字和时间码不当作画幅', async () => {
  const p = await projects.createProject({ name: '画幅核对', kind: 'drama', aspectRatio: '3:4' });
  const prompt = path.join(p.dirPath, '提示词', '视频提示词.md');
  const jobs = async (common: string, body = '广场中央有方形钟楼。', options = {}) => {
    await fs.writeFile(
      prompt,
      ['# 视频提示词', common, '## 第1组（0秒到5秒）', '### 分镜1（0秒到5秒）', body].join('\n'),
    );
    return (await buildVideoJobs(p.dirPath, { keys: ['clip:1'], ...options }))[0].req;
  };
  for (const [text, ratio] of [
    ['画幅：16:9，留白。', '16:9'],
    ['**画面比例** 为 9 ： 16', '9:16'],
    ['尺寸：1:1', '1:1'],
    ['画幅：竖屏（3：4）', '3:4'],
    ['比例 4:3', '4:3'],
    ['横屏 21:9', '21:9'],
    ['横屏16:9', '16:9'],
    ['竖屏，黄昏。', '9:16'],
    ['方形构图', '1:1'],
    ['方形钟楼投下影子，时间码 00:09:16。', '3:4'],
    ['钟楼为方形，时间为 9:16。', '3:4'],
    ['按 4:3 比例拍摄，背景出现一部手机。', '4:3'],
    ['屏幕比例为 4:3，成片画幅 21:9。', '21:9'],
    ['手机上的 9:16 截图，视频画幅是 21:9。', '21:9'],
    ['没有画幅说明。', '3:4'],
  ]) {
    expect((await jobs(text)).ratio, text).toBe(ratio);
  }
  expect((await jobs('横屏 16:9', '画幅：4:3，展示一张票。')).ratio).toBe('4:3');
  expect((await jobs('16:9', '画幅：4:3', { params: { 'clip:1': { ratio: '1:1' } } })).ratio).toBe('1:1');
  expect(
    (await jobs('16:9', '画幅：4:3', { params: { 'clip:1': { ratio: '1:1', mode: 'first' } } })).ratio,
  ).toBe('adaptive');
});

const imported = (name: string, importedScript: string) =>
  startProject(projects, canvas, temp, { name, kind: 'drama', importedScript });

test('剧本原样成为唯一正文，创作文档可直接读取，不写入其他记录或启动任务', async () => {
  const text =
    '  # 第一幕 · 夜航\r\n\r\n\t**小鹿**  \r\n> 下一班船 🚤\r\n\r\n|人|话|\r\n|---|---|\r\n|甲|私有台词|  ';
  const source = path.join(temp, '客户原稿.md');
  await fs.writeFile(source, text);
  const before = await fs.stat(source);
  const spy = vi.spyOn(projects, 'createProject');
  const sync = vi.spyOn(canvas, 'syncFromProjectDocs');
  const p = await startProject(projects, canvas, temp, {
    name: '  渡口  ',
    kind: 'drama',
    aspectRatio: '16:9',
    importedScript: await fs.readFile(source, 'utf8'),
  });
  expect(p).toMatchObject({
    name: '渡口',
    meta: { name: '渡口', kind: 'drama', phase: 'story', aspectRatio: '16:9' },
    stats: { docsCount: 1, imagesCount: 0, videosCount: 0, voicesCount: 0, canvasNodesCount: 0 },
  });
  expect(p.coverPath).toBeUndefined();
  expect(spy.mock.calls[0][0]).not.toHaveProperty('importedScript');
  expect(sync).not.toHaveBeenCalled();
  expect(await fs.readdir(path.join(p.dirPath, '剧本'))).toEqual(['剧本.md']);
  expect(await fs.readdir(path.join(p.dirPath, '提示词'))).toEqual([]);
  expect((await readDocs(p.dirPath)).story).toBe(text);
  expect(await openDesk(p.dirPath, { file: '剧本/剧本.md' })).toMatchObject({
    text,
    draft: null,
    history: [],
    draftError: false,
  });
  const state = await engine.readState(p.dirPath);
  expect(state).toMatchObject({
    kind: 'workbench',
    session: { id: null, started: false },
    phase: '对话',
    images: { items: {}, progress: '' },
    scriptImportedAt: expect.any(String),
  });
  const messages = await engine.readMessages(p.dirPath);
  expect(messages).toEqual([
    { role: 'assistant', time: state.scriptImportedAt, text: expect.stringMatching(/^已导入剧本.*创作文档/) },
  ]);
  expect(JSON.stringify([messages, state, p])).not.toMatch(/私有台词|客户原稿|\.zy-start-/);
  expect(await json(p.dirPath, '.workbench/video-jobs.json')).toEqual([]);
  expect(isRunning(p.name)).toBeNull();
  expect((await projects.listProjects()).map((s) => s.name)).toEqual([p.name]);
  expect((await projects.listProjects())[0]).toMatchObject({
    dirPath: p.dirPath,
    stats: p.stats,
    meta: { id: p.meta.id },
  });
  expect(await fs.readFile(source, 'utf8')).toBe(text);
  expect((await fs.stat(source)).mtimeMs).toBe(before.mtimeMs);
});

test('剧本上限与编辑器一致，路径和链接始终只是正文，未选画幅时尊重本地偏好', async () => {
  await settingsService.updateSettings({ defaultAspectRatio: '1:1' });
  const header = '[示例](https://fixture.invalid/item)\n../../相邻/剧本.md\n';
  const text = header + '文'.repeat(2_000_000 - header.length);
  const p = await imported('整部', text);
  expect(p.meta.aspectRatio).toBe('1:1');
  expect(await fs.readFile(path.join(p.dirPath, '剧本', '剧本.md'), 'utf8')).toBe(text);
  await expect(imported('超长', text + '末')).rejects.toThrow('200 万');
  expect(await fs.readdir(await projects.getProjectsRoot())).toEqual(['整部']);
});

test.each([
  ['', /为空/],
  [' \n\r\t　\ufeff', /为空/],
  ['\u200b', /为空/],
  ['正文\0残留', /无效字符/],
  ['\u0007正文', /无效字符/],
  ['正文\ud800', /无效字符/],
  [42, /读取剧本/],
  [null, /读取剧本/],
  [{ path: '../../原文件' }, /读取剧本/],
] as const)('无效剧本 %# 不创建空工程', async (value, error) => {
  const createProject = vi.spyOn(projects, 'createProject');
  await expect(imported('无效内容', value as unknown as string)).rejects.toThrow(error);
  expect(createProject).not.toHaveBeenCalled();
});

test('导入剧本不混用模板或画布，不支持越界路径、非法系列和未知画幅', async () => {
  const input = { name: '短剧', kind: 'drama', importedScript: '开场' } as const;
  const createProject = vi.spyOn(projects, 'createProject');
  for (const overrides of [
    { starter: 'bird' },
    { starter: '' },
    { kind: 'canvas' },
    { seriesName: '../第一季' },
    { seriesName: 37 },
    { name: '../越界' },
    { aspectRatio: '非法画幅' },
  ]) {
    await expect(
      startProject(projects, canvas, temp, { ...input, ...overrides } as Parameters<typeof startProject>[3]),
    ).rejects.toThrow(/故事模板|剧本项目|项目名称|系列名称|画幅/);
  }
  expect(createProject).not.toHaveBeenCalled();
  expect(await fs.readdir(await projects.getProjectsRoot())).toEqual([]);
});

test('导入可选新建或加入系列，沿用项目服务的系列信息，不把规范写进剧本或对话', async () => {
  const createEpisode = (name: string, seriesName: string) =>
    startProject(projects, canvas, temp, { name, kind: 'drama', seriesName, importedScript: '只有这一幕' });
  const first = await createEpisode('第一幕', '  远方  ');
  expect(first.meta.seriesName).toBe('远方');
  const archive = path.join(await projects.getProjectsRoot(), '_系列', '远方');
  const rules = path.join(archive, '制作规范.md');
  const prior = path.join(archive, '各集总结', '第一幕.md');
  expect(await fs.readFile(rules, 'utf8')).toContain('远方');
  await fs.writeFile(rules, '保留的内部规范');
  await fs.writeFile(prior, '已发布项目的记录');
  const second = await createEpisode('第二幕', '远方');
  expect((await json(second.dirPath, '.workbench/project.json')).seriesName).toBe('远方');
  expect((await readDocs(second.dirPath)).story).toBe('只有这一幕');
  expect(JSON.stringify(await engine.readMessages(second.dirPath))).not.toMatch(/内部规范|项目的记录/);
  expect(await fs.readFile(rules, 'utf8')).toBe('保留的内部规范');
  expect(await fs.readFile(prior, 'utf8')).toBe('已发布项目的记录');
  const independent = await createEpisode('独立作品', '   ');
  expect(independent.meta.seriesName).toBeUndefined();
  expect(await fs.readdir(path.dirname(archive))).toEqual(['远方']);
});

test('同名剧本导入只发布一份，随后导入、套用模板、创建空白项目都不能替换正文', async () => {
  const name = '同名工程';
  const attempts = await Promise.allSettled([
    imported(name, '第一稿'),
    imported('  ' + name + '  ', '第二稿'),
  ]);
  expect(attempts.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  const [saved] = await projects.listProjects();
  const read = async () => (await readDocs(saved.dirPath)).story;
  const initial = await read();
  expect(initial).toBe(attempts[0].status === 'fulfilled' ? '第一稿' : '第二稿');
  await expect(imported(name, '替换')).rejects.toThrow('已存在');
  await expect(create(name)).rejects.toThrow('已存在');
  await expect(startProject(projects, canvas, resources, { name, kind: 'drama' })).rejects.toThrow('已存在');
  expect(await read()).toBe(initial);
  expect(await fs.readdir(await projects.getProjectsRoot())).toEqual([name]);
});

test('剧本已写入但发布失败，回收隐藏工程，保留原项目，原名可立即重试', async () => {
  const base = await imported('已存在', '原始正文');
  const library = await projects.getProjectsRoot();
  const target = path.join(library, '新片');
  const rename = fs.rename.bind(fs);
  const publish = vi.spyOn(fs, 'rename').mockImplementation(async (a, b) => {
    if (b !== target) return rename(a, b);
    expect(path.dirname(String(a))).toBe(library);
    expect(path.basename(String(a))).toMatch(/^\.zy-start-/);
    expect((await readDocs(String(a))).story).toBe('待导入正文');
    expect((await projects.listProjects()).map((p) => p.name)).toEqual([base.name]);
    throw Error('模拟发布受阻');
  });
  await expect(imported('新片', '待导入正文')).rejects.toThrow('模拟发布受阻');
  publish.mockRestore();
  expect(await fs.readdir(library)).toEqual([base.name]);
  expect((await readDocs(base.dirPath)).story).toBe('原始正文');
  const retry = await imported('新片', '重试成功');
  expect((await readDocs(retry.dirPath)).story).toBe('重试成功');
});

test('初始化后若状态文件缺失、格式无效或项目名被占用，放弃新项目，已有文件不动', async () => {
  const library = await projects.getProjectsRoot();
  const createProject = projects.createProject.bind(projects);
  const name = '被占用';
  const marker = path.join(library, name, '保留.txt');
  vi.spyOn(projects, 'createProject')
    .mockImplementationOnce(async (opts) => {
      const p = await createProject(opts);
      await fs.unlink(path.join(p.dirPath, '.workbench', '状态.json'));
      return p;
    })
    .mockImplementationOnce(async (opts) => {
      const p = await createProject(opts);
      await fs.writeFile(path.join(p.dirPath, '.workbench', '状态.json'), '[]');
      return p;
    })
    .mockImplementationOnce(async (opts) => {
      const p = await createProject(opts);
      await fs.mkdir(path.dirname(marker));
      await fs.writeFile(marker, '已有文件');
      return p;
    });
  await expect(imported(name, '第一稿')).rejects.toThrow('状态');
  expect(await fs.readdir(library)).toEqual([]);
  await expect(imported(name, '第二稿')).rejects.toThrow('状态');
  expect(await fs.readdir(library)).toEqual([]);
  await expect(imported(name, '第三稿')).rejects.toThrow('已存在');
  expect(await fs.readdir(library)).toEqual([name]);
  expect(await fs.readFile(marker, 'utf8')).toBe('已有文件');
});

test.each(['前', '后'])('暂存项目创建%s切换项目库，两边均不发布，不残留临时剧本', async (when) => {
  const original = await projects.getProjectsRoot();
  const replacement = path.join(temp, '另一项目库');
  await fs.mkdir(replacement);
  for (const root of [original, replacement]) await fs.writeFile(path.join(root, '保留.txt'), '原有内容');
  const createProject = projects.createProject.bind(projects);
  vi.spyOn(projects, 'createProject').mockImplementationOnce(async (opts) => {
    if (when === '前') await settingsService.updateSettings({ projectsDir: replacement });
    const p = await createProject(opts);
    if (when === '后') await settingsService.updateSettings({ projectsDir: replacement });
    return p;
  });
  await expect(imported('切换中', '还未确认的正文')).rejects.toThrow('项目库已更改');
  for (const root of [original, replacement]) {
    expect(await fs.readdir(root)).toEqual(['保留.txt']);
    expect(await fs.readFile(path.join(root, '保留.txt'), 'utf8')).toBe('原有内容');
  }
});
