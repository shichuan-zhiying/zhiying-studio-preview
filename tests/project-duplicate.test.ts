import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { ProjectService } from '@main/services/project-service';
import { CanvasService } from '@main/services/canvas-service';
import type { SettingsService } from '@main/services/settings-service';
import type { ResolvedAppPaths } from '@main/storage/paths';

// @ts-expect-error The packaged workflow engine is native JavaScript.
import * as engine from '../resources/drama-workbench-engine/lib/project.mjs';

vi.mock('electron', () => ({}));
const temporary = path.resolve(os.tmpdir());
let root: string, library: string, service: ProjectService, canvas: CanvasService;
const wb = (dir: string, file: string) => path.join(dir, '.workbench', file);
const save = async (file: string, content: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof content === 'string' ? content : JSON.stringify(content));
};
const read = async (dir: string, file: string) => JSON.parse(await fs.readFile(wb(dir, file), 'utf8'));
const local = (dir: string, rel: string) =>
  'zy-media://local?path=' + encodeURIComponent(path.join(dir, rel));
const exists = (file: string) =>
  fs
    .lstat(file)
    .then(() => true)
    .catch(() => false);
const clean = async () => {
  expect((await fs.readdir(library)).filter((n) => /^\.(?:move|import)-/.test(n))).toEqual([]);
};
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(temporary, 'zy-duplicate-'));
  library = path.join(root, '项目库');
  const settingsService = {
    getSettings: async () => ({ projectsDir: library, defaultAspectRatio: '9:16' }),
  } as SettingsService;
  const paths = {} as ResolvedAppPaths;
  service = new ProjectService(paths, settingsService);
  // Only loadCanvas is used. No live settings, vault, worker or provider is created.
  canvas = new CanvasService({ paths, settingsService } as ConstructorParameters<typeof CanvasService>[0]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  if (path.dirname(root) === temporary && path.basename(root).startsWith('zy-duplicate-')) {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});

const first = '视频/正片 1.mp4',
  alternate = '视频/备选 2.mp4',
  poster = '图片/角色/雾 #1.png';
const sound = '素材/环境声.wav',
  prompt = '请保留旧项目名，以及所有路径字样。';
async function fixture() {
  const project = await service.createProject({
    name: '过站 01',
    kind: 'drama',
    seriesName: '候车室',
    aspectRatio: '16:9',
  });
  const dir = project.dirPath;
  const outside = path.join(root, '参考库');
  const previous = path.join(library, '过站 00');
  const refDirs = [path.join(dir, '素材'), outside, previous, dir + ' 姐妹项目'];
  const created = '2020-02-02T12:03:00.000Z';
  const meta = {
    ...project.meta,
    episodeNumber: 2,
    sequelOf: '过站 00',
    refDirs,
    createdAt: created,
    dirPath: dir,
    sessions: { api: { id: 'previous-thread', started: true } },
    extra: { tone: '温暖' },
  };
  await save(wb(dir, 'project.json'), meta);
  await save(wb(dir, '状态.json'), {
    created,
    phase: '对话',
    projectId: meta.id,
    projectName: project.name,
    refDirs,
    series: '候车室',
    sequelOf: { name: meta.sequelOf, episode: 2, dir: previous },
    session: { id: 'old', started: true },
    geminiSession: { id: 'old', started: true },
    codexSession: { id: 'old', started: true },
    agySession: { id: 'old', started: true },
    sessions: { api: { id: 'old' } },
    images: { items: { 1: { name: '角色', state: '通过', ready: true, rel: poster } }, progress: '全部完成' },
  });
  for (const rel of [first, alternate, poster, sound, '剧本/剧情.md']) {
    await save(path.join(dir, rel), 'fixture-' + rel);
  }
  const nodes = [
    {
      id: 'v',
      data: {
        kind: 'video_gen',
        title: '近景',
        status: 'done',
        prompt: dir,
        mediaRel: first,
        posterRel: path.join(dir, poster),
        generatedFiles: [first, path.join(dir, alternate)],
        previewVideoUrl: local(dir, first),
        previewImageUrl: local(dir, poster),
        refImages: [
          local(dir, poster),
          pathToFileURL(path.join(dir, poster)).href,
          'data:image/png;base64,AAAA',
        ],
      },
    },
    {
      id: 'sound',
      data: {
        kind: 'audio_voice',
        title: '底噪',
        status: 'done',
        prompt,
        mediaRel: path.join(dir, sound),
        previewAudioUrl: pathToFileURL(path.join(dir, sound)).href,
        generatedFiles: [sound],
      },
    },
    {
      id: 'timeline',
      data: {
        kind: 'editor',
        title: '合成',
        status: 'idle',
        prompt,
        soundtrackId: 'sound',
        soundtrackGain: 0.7,
        timelineClips: [
          { id: 'c1', sourceNodeId: 'v', thumb: local(dir, poster), startSec: 1.25, durationSec: 2.75 },
        ],
        reviews: [{ note: dir, confirmed: true }],
        timelineEdited: true,
      },
    },
  ];
  const doc = {
    nodes,
    edges: [{ id: 'edge', source: 'v', target: 'timeline' }],
    boards: [{ id: 'manual', name: '主创', role: 'manual', nodes, edges: [] }],
    activeBoardId: 'manual',
  };
  await save(wb(dir, 'canvas.json'), doc);
  await save(wb(dir, '画布.json'), doc);
  await save(wb(dir, 'versions/同步前画布.json'), doc);
  await save(wb(dir, 'versions/旧版同步前画布.json'), doc);
  await save(wb(dir, '创作草稿.json'), { text: dir, updated: 42 });
  await save(wb(dir, '编辑草稿/片段.md.json'), {
    text: prompt,
    overall: '删去最后一句',
    notes: [{ quote: '站台', note: '夜间' }],
  });
  await save(wb(dir, '版本/稿一/剧本/剧情.md'), prompt);
  await save(wb(dir, '对话.json'), [
    { role: 'user', text: dir, meta: { attachments: [path.join(dir, poster)] } },
  ]);
  await save(wb(dir, 'chat.json'), [{ role: 'assistant', id: 'm1', content: prompt }]);
  return { dir, project, meta, doc, created, previous, refDirs };
}
test('库内副本保留内容、版本、系列及外部引用，媒体和所有写作会话独立', async () => {
  const { dir, project, meta, created, previous, refDirs } = await fixture();
  await save(wb(dir, '示例.json'), { source: 'try' });
  await save(wb(dir, '导出中/tmp/临时.mov'), 'not exported');
  await save(path.join(dir, '素材/途中.png.part'), 'in progress');
  const request = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('不应发起请求'));
  const { project: copy, copiedFiles } = await service.importLegacyProject(dir, '剪辑 · B');
  const dst = copy.dirPath;
  expect(copy.name).toBe('剪辑 · B');
  expect(copy.meta).toMatchObject({
    kind: 'drama',
    seriesName: '候车室',
    episodeNumber: 2,
    sequelOf: '过站 00',
    aspectRatio: '16:9',
    extra: { tone: '温暖' },
    dirPath: dst,
    refDirs: [path.join(dst, '素材'), ...refDirs.slice(1)],
  });
  expect(copy.meta.id).not.toBe(project.meta.id);
  expect(copy.meta.createdAt).not.toBe(created);
  expect(copy.meta.importedFrom).toBeUndefined();
  expect(copy.meta.sessions).toBeUndefined();
  expect(copy.stats).toMatchObject({ docsCount: 1, imagesCount: 1, videosCount: 2, canvasNodesCount: 3 });
  expect(copy.coverPath).toBe(path.join(dst, poster));
  expect(copiedFiles).toBeGreaterThan(10);
  expect(await exists(wb(dst, '示例.json'))).toBe(false);
  expect(await exists(wb(dst, '导出中'))).toBe(false);
  expect(await exists(path.join(dst, '素材/途中.png.part'))).toBe(false);
  const state = await read(dst, '状态.json');
  expect(state).toMatchObject({
    projectName: copy.name,
    projectId: copy.meta.id,
    series: '候车室',
    sequelOf: { name: '过站 00', episode: 2, dir: previous },
    refDirs: copy.meta.refDirs,
  });
  for (const key of ['session', 'codexSession', 'geminiSession', 'agySession'])
    expect(state[key]).toEqual({ id: null, started: false });
  expect(state.sessions).toBeUndefined();
  expect((await read(dst, '对话.json'))[0]).toEqual({
    role: 'user',
    text: dir,
    meta: { attachments: [path.join(dst, poster)] },
  });
  expect(await read(dst, 'chat.json')).toEqual(await read(dir, 'chat.json'));
  expect(await read(dst, '创作草稿.json')).toEqual({ text: dir, updated: 42 });
  expect(await read(dst, '编辑草稿/片段.md.json')).toEqual(await read(dir, '编辑草稿/片段.md.json'));
  expect(await fs.readFile(wb(dst, '版本/稿一/剧本/剧情.md'), 'utf8')).toBe(prompt);
  await fs.writeFile(path.join(dst, first), 'new take');
  await fs.writeFile(wb(dst, '创作草稿.json'), '{}');
  expect(await fs.readFile(path.join(dir, first), 'utf8')).toBe('fixture-' + first);
  expect((await read(dir, '创作草稿.json')).text).toBe(dir);
  expect(await read(dir, 'project.json')).toEqual(meta);
  expect((await read(dir, '状态.json')).codexSession.id).toBe('old');
  expect(request).not.toHaveBeenCalled();
  await clean();
});
test('多画布、备份、分镜多版本、首帧、音乐轨和参考图经过复制再重命名仍指向自己', async () => {
  const { dir, doc } = await fixture();
  const copy = (await service.importLegacyProject(dir)).project;
  expect(copy.name).toBe('过站 01_2');
  for (const phase of ['copy', 'rename']) {
    const current = phase === 'copy' ? copy : await service.renameProject(copy.name, '剪辑终稿');
    const dst = current.dirPath;
    expect(current.meta.id).toBe(copy.meta.id);
    for (const file of [
      'canvas.json',
      '画布.json',
      'versions/同步前画布.json',
      'versions/旧版同步前画布.json',
    ]) {
      const data = await read(dst, file);
      for (const nodes of [data.nodes, data.boards[0].nodes]) {
        expect(nodes[0].data).toMatchObject({
          mediaRel: first,
          posterRel: poster,
          prompt: dir,
          generatedFiles: [first, alternate],
          previewVideoUrl: local(dst, first),
          previewImageUrl: local(dst, poster),
          refImages: [local(dst, poster), local(dst, poster), 'data:image/png;base64,AAAA'],
        });
        expect(nodes[1].data).toMatchObject({
          mediaRel: sound,
          previewAudioUrl: local(dst, sound),
          generatedFiles: [sound],
        });
        expect(nodes[2].data).toMatchObject({
          soundtrackId: 'sound',
          soundtrackGain: 0.7,
          timelineEdited: true,
          timelineClips: [
            { id: 'c1', sourceNodeId: 'v', startSec: 1.25, durationSec: 2.75, thumb: local(dst, poster) },
          ],
          reviews: [{ note: dir, confirmed: true }],
        });
      }
    }
    const loaded = await canvas.loadCanvas(current.name);
    const nodes = loaded.boards!.flatMap((b) => b.nodes);
    expect(nodes.find((n) => n.id === 'sound')!.data.previewAudioUrl).toBe(local(dst, sound));
    expect(nodes.find((n) => n.id === 'timeline')!.data.timelineClips![0].thumb).toBe(local(dst, poster));
    expect(nodes.find((n) => n.id === 'v')!.data.previewVideoUrl).toBe(local(dst, first));
  }
  expect(await read(dir, 'canvas.json')).toEqual(doc);
  await clean();
});
test('从全部画布、备份、媒体槽和中英文任务记录摘除凭单，包括没有任务 ID 的排队项', async () => {
  const { dir, doc } = await fixture();
  const running = {
    id: 'fresh',
    data: {
      kind: 'video_gen',
      status: 'queued',
      progressPercent: 5,
      receipt: { id: 'bill-before-copy' },
      requestId: 'pending',
      queueMessage: '排队',
      generatingStartedAt: 1,
    },
  };
  const pending = {
    ...doc,
    nodes: [running],
    boards: [
      {
        id: 'b',
        nodes: [
          running,
          {
            id: 'old',
            data: { kind: 'video_gen', status: 'running', receipt: { id: 'old' }, mediaRel: first },
          },
        ],
      },
    ],
  };
  for (const file of ['canvas.json', '画布.json', 'versions/同步前画布.json'])
    await save(wb(dir, file), pending);
  await save(wb(dir, '媒体任务/node-key.json'), { id: 'bill-before-copy', type: 'video', count: 1 });
  await save(wb(dir, 'ledger.json'), { schemaVersion: 1, events: [{ id: 'original-payment' }] });
  await save(wb(dir, '视频任务.json'), {
    a: { state: '生成中', taskId: 'unpaid' },
    b: { state: '排队中' },
    c: { state: '完成', taskId: 'paid', rel: first },
    d: { state: 'running', taskId: 'live', receipt: { id: 'pending' } },
    e: { state: '生成中', kind: 'image', rels: [poster] },
  });
  await save(wb(dir, 'video-jobs.json'), [
    { status: 'queued', providerTaskId: 'bill', requestId: 'request' },
    { status: 'done', taskId: 'old', rel: first },
  ]);
  await save(wb(dir, '状态.json'), {
    phase: '生图中',
    images: {
      progress: '生成中',
      startedAt: 10,
      items: {
        '1': { state: '生成中', taskId: 'bad' },
        '2': { state: '通过', rel: poster, ready: true },
      },
    },
  });
  const dst = (await service.importLegacyProject(dir)).project.dirPath;
  for (const file of ['canvas.json', '画布.json', 'versions/同步前画布.json']) {
    const data = await read(dst, file);
    expect(data.nodes[0].data).toEqual({ kind: 'video_gen', status: 'idle' });
    expect(data.boards[0].nodes[0]).toEqual(data.nodes[0]);
    expect(data.boards[0].nodes[1].data).toEqual({ kind: 'video_gen', status: 'done', mediaRel: first });
  }
  expect(await exists(wb(dst, '媒体任务'))).toBe(false);
  expect(await read(dst, 'ledger.json')).toEqual({ schemaVersion: 1, events: [] });
  const jobs = await read(dst, '视频任务.json');
  for (const x of Object.values(jobs) as Record<string, unknown>[]) {
    expect(x.taskId).toBeUndefined();
    expect(x.receipt).toBeUndefined();
    expect(['running', '排队中', '生成中']).not.toContain(x.state);
  }
  expect(jobs.c).toEqual({ state: '完成', rel: first });
  expect(jobs.e.rels).toEqual([poster]);
  const english = await read(dst, 'video-jobs.json');
  expect(english[0].status).toBe('error');
  expect(english[0].providerTaskId).toBeUndefined();
  expect(english[0].requestId).toBeUndefined();
  expect(english[1]).toEqual({ status: 'done', rel: first });
  expect((await read(dst, '状态.json')).images).toEqual({
    progress: '',
    items: {
      '1': { state: '未开始' },
      '2': { state: '通过', rel: poster, ready: true },
    },
  });
  expect((await read(dir, '媒体任务/node-key.json')).id).toBe('bill-before-copy');
  expect((await read(dir, '视频任务.json')).a.taskId).toBe('unpaid');
  expect(await read(dir, 'canvas.json')).toEqual(pending);
});
test('重命名保留 ID、聊天与已完成记录，按新目录重建写作会话', async () => {
  const { dir, project, meta, created } = await fixture();
  await save(wb(dir, '视频任务.json'), { a: { state: '完成', taskId: 'done', rel: first } });
  await save(wb(dir, '媒体任务/slot.json'), { id: 'paid' });
  const renamed = await service.renameProject(project.name, '过站 02');
  expect(renamed.meta).toMatchObject({ id: meta.id, createdAt: created });
  expect(renamed.meta.sessions).toBeUndefined();
  expect((await read(renamed.dirPath, 'chat.json'))[0].content).toBe(prompt);
  expect((await read(renamed.dirPath, '状态.json')).session).toEqual({ id: null, started: false });
  expect((await read(renamed.dirPath, '状态.json')).agySession).toEqual({ id: null, started: false });
  expect((await read(renamed.dirPath, '状态.json')).projectName).toBe(renamed.name);
  expect((await read(renamed.dirPath, '视频任务.json')).a.taskId).toBe('done');
  expect((await read(renamed.dirPath, '媒体任务/slot.json')).id).toBe('paid');
  expect(await exists(dir)).toBe(false);
  await clean();
});
test('旧版导入支持 BOM 与旧画布，按状态恢复系列和比例，不在旧目录写升级文件', async () => {
  const source = path.join(root, '外部', '旧版');
  await save(
    wb(source, '状态.json'),
    '\uFEFF' +
      JSON.stringify({
        series: '纪录片',
        sequelOf: { name: '序', episode: 3 },
        kind: 'canvas',
        aspectRatio: '3:4',
        refDirs: [path.join(source, '图片')],
        phase: '文档',
      })
  );
  await save(wb(source, '画布.json'), {
    nodes: [{ id: 'old', status: 'running', taskId: 'old' }],
    edges: [],
  });
  const { project } = await service.importLegacyProject(source, '导入');
  expect(project.meta).toMatchObject({
    importedFrom: source,
    seriesName: '纪录片',
    sequelOf: '序',
    episodeNumber: 3,
    refDirs: [path.join(project.dirPath, '图片')],
    kind: 'canvas',
    aspectRatio: '3:4',
  });
  expect((await read(project.dirPath, 'canvas.json')).nodes[0]).toEqual({ id: 'old', status: 'idle' });
  expect(await exists(wb(source, 'project.json'))).toBe(false);
  expect(await exists(wb(source, 'canvas.json'))).toBe(false);
  expect((await read(source, '画布.json')).nodes[0].taskId).toBe('old');
});
test('并行复制 80 字项目时自动后缀不截断代理对或越过名称上限', async () => {
  const base = '幕'.repeat(77) + '🎞甲';
  const original = await service.createProject({ name: base, kind: 'canvas' });
  const copies = await Promise.all(
    Array.from({ length: 4 }, () => service.importLegacyProject(original.dirPath, base))
  );
  const names = copies.map((x) => x.project.name).sort();
  expect(names).toEqual([2, 3, 4, 5].map((i) => '幕'.repeat(77) + '_' + i));
  expect(new Set(copies.map((x) => x.project.meta.id)).size).toBe(4);
  await expect(service.importLegacyProject(original.dirPath, base + '甲')).rejects.toThrow('80');
  await expect(service.importLegacyProject(original.dirPath, '_系列')).rejects.toThrow();
  await expect(service.importLegacyProject(original.dirPath, '.隐藏')).rejects.toThrow();
  await expect(service.renameProject(original.name, names[0])).rejects.toThrow('已存在');
  expect(await service.listProjects()).toHaveLength(5);
  await clean();
});
test.each([
  ['视频任务.json', { a: { state: '生成中', taskId: 'cost' } }],
  ['video-jobs.json', [{ status: 'queued' }]],
  ['canvas.json', { nodes: [{ data: { status: 'running', receipt: { id: 'running' } } }] }],
  ['状态.json', { phase: '生图中' }],
])('重命名前检查在途任务 %s，绝不搬移仍在使用中的媒体目录', async (file, data) => {
  const source = await service.createProject({ name: '原稿', kind: 'canvas' });
  await save(wb(source.dirPath, file), data);
  await expect(service.renameProject(source.name, '新名')).rejects.toThrow('生成任务');
  expect(await read(source.dirPath, file)).toEqual(data);
  expect(await exists(path.join(library, '新名'))).toBe(false);
  await clean();
});
test('复制中途失败，等待同批写入结束并清掉隐藏目录，不改变任何源文件', async () => {
  const { dir, meta } = await fixture();
  const copyFile = fs.copyFile;
  vi.spyOn(fs, 'copyFile').mockImplementation(async (from, to, options) => {
    if (String(from) === path.join(dir, first)) throw Error('合成磁盘失败');
    return copyFile(from, to, options);
  });
  await expect(service.importLegacyProject(dir, '失败副本')).rejects.toThrow('合成磁盘失败');
  expect(await read(dir, 'project.json')).toEqual(meta);
  expect(await fs.readFile(path.join(dir, first), 'utf8')).toBe('fixture-' + first);
  expect(await exists(path.join(library, '失败副本'))).toBe(false);
  await clean();
});
test('重命名中途失败，按原始字节回退所有替换，项目仍以旧名存在', async () => {
  const { dir, project } = await fixture();
  const target = path.join(library, '试验');
  const names = ['project.json', '状态.json', 'canvas.json'];
  const before = await Promise.all(names.map((n) => fs.readFile(wb(dir, n), 'utf8')));
  const rename = fs.rename;
  let injected = false;
  vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (!injected && String(to) === wb(target, 'canvas.json')) {
      injected = true;
      throw Error('合成替换失败');
    }
    return rename(from, to);
  });
  await expect(service.renameProject(project.name, path.basename(target))).rejects.toThrow('合成替换失败');
  expect(injected).toBe(true);
  expect(await Promise.all(names.map((n) => fs.readFile(wb(dir, n), 'utf8')))).toEqual(before);
  expect(await exists(target)).toBe(false);
  await clean();
});
test('拒绝递归来源、目录穿透和破损任务表，不跟随链接读取外部素材', async () => {
  const project = await service.createProject({ name: '原稿', kind: 'canvas' });
  await expect(service.importLegacyProject(root)).rejects.toThrow('项目库');
  await expect(service.importLegacyProject(project.dirPath, '../越界')).rejects.toThrow();
  await save(wb(project.dirPath, '视频任务.json'), '{');
  await expect(service.importLegacyProject(project.dirPath)).rejects.toThrow('视频任务');
  await fs.unlink(wb(project.dirPath, '视频任务.json'));
  const ext = path.join(root, '外部');
  await save(path.join(ext, '参考.txt'), '本机参考');
  await fs.symlink(
    ext,
    path.join(project.dirPath, '素材', '外部引用'),
    process.platform === 'win32' ? 'junction' : 'dir'
  );
  await expect(service.importLegacyProject(project.dirPath)).rejects.toThrow('链接');
  expect(await fs.readFile(path.join(ext, '参考.txt'), 'utf8')).toBe('本机参考');
  expect((await service.listProjects()).map((x) => x.name)).toEqual([project.name]);
  await clean();
});

test('迁移副本仅含本机相对素材，不携带外部目录、会话、任务、工作机配置或参考缓存', async () => {
  const { dir, project, doc } = await fixture();
  const parent = path.join(root, '迁移包');
  await fs.mkdir(parent);
  const secret = 'synthetic-removed-field';
  const meta = await read(dir, 'project.json');
  await save(wb(dir, 'project.json'), {
    ...meta,
    apiKey: secret,
    providerConfig: { token: secret },
    importedFrom: dir,
  });
  const state = await read(dir, '状态.json');
  await save(wb(dir, '状态.json'), {
    ...state,
    writerSession: { id: secret, started: true },
    endpoint: 'https://example.invalid/engine',
    other: { access_token: secret, clientSecret: secret },
    baseDir: dir,
    refDirs: [...state.refDirs, '../not-local', 'https://example.invalid/ref'],
  });
  const remote = 'https://example.invalid/video';
  const data = await read(dir, 'canvas.json');
  data.nodes[0].data.refImages.push(remote, local(root, '外部/图片/角色.png'), '../可疑.png');
  data.nodes[0].data.assetLink = remote;
  data.nodes[0].data.credentials = { token: secret };
  data.nodes[0].data.userPath = path.join(root, '外部', '资源');
  data.nodes[0].data.externalFile = pathToFileURL(path.join(root, '外部', '资源')).href;
  data.boards[0].nodes[0].data.receipt = { id: secret };
  await save(wb(dir, 'canvas.json'), data);
  await save(wb(dir, 'versions/旧稿/canvas.json'), data);
  const omissions = [
    '.env',
    '.claude/options.json',
    '.workbench/媒体任务/live.json',
    '.workbench/视频任务.json',
    '.workbench/ledger.json',
    '.workbench/video-jobs.json',
    '.workbench/credentials.json',
    '.workbench/skills/local/SKILL.md',
    '.workbench/参考缓存/私有文字.txt',
    '.workbench/参考资料索引.md',
    '.workbench/工作机.json',
    '素材/取景.mov.part',
    '配置/api-key.json',
    '配置/auth.json',
    '导入.tmp',
    'keys/private.pem',
    'Thumbs.db',
  ];
  for (const rel of omissions) await save(path.join(dir, rel), { taskId: secret });
  await save(path.join(dir, '图片/资产.json'), [
    { imagePath: path.join(dir, poster), source: remote, token: secret },
  ]);
  await save(path.join(dir, '图片/清单.json'), [
    { rel: poster, ready: true, key: 'asset-tag', reusedFrom: path.join(root, 'old') },
  ]);
  await save(path.join(dir, '拆解/测试-visual/frames.json'), { video: path.join(dir, first), duration: 6 });
  await save(wb(dir, '编辑草稿/第二稿.md.json'), {
    text: prompt,
    filePath: path.join(dir, '剧本', '剧情.md'),
    apiKey: secret,
  });
  const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('不应访问服务'));
  const result = await service.createHandoff(project.name, parent);
  const dst = result.dirPath;
  expect(result.name).toBe(project.name);
  expect(dst).toBe(path.join(parent, project.name));
  expect(result.copiedFiles).toBeGreaterThan(10);
  for (const rel of omissions) expect(await exists(path.join(dst, rel)), rel).toBe(false);
  const generated = await read(dst, 'project.json');
  expect(generated.id).not.toBe(meta.id);
  expect(generated.refDirs).toEqual([]);
  expect(generated.seriesName).toBe(meta.seriesName);
  expect(generated.episodeNumber).toBe(2);
  expect(generated.sequelOf).toBe('过站 00');
  const portable = await read(dst, '状态.json');
  expect(portable.refDirs).toEqual([]);
  expect(portable.sequelOf).toEqual({ name: '过站 00', episode: 2 });
  for (const x of [generated, portable]) {
    expect(JSON.stringify(x)).not.toContain(secret);
    expect(JSON.stringify(x)).not.toContain('example.invalid');
    expect(JSON.stringify(x)).not.toContain('zy-duplicate-');
  }
  for (const file of ['canvas.json', '画布.json', 'versions/旧稿/canvas.json', 'versions/同步前画布.json']) {
    const saved = await read(dst, file);
    for (const nodes of [saved.nodes, saved.boards[0].nodes]) {
      const video = nodes[0].data;
      expect(video.previewVideoUrl).toBe(first);
      expect(video.previewImageUrl).toBe(poster);
      expect(video.generatedFiles).toEqual([first, alternate]);
      expect(video.refImages).toEqual([poster, poster, 'data:image/png;base64,AAAA']);
      expect(video.prompt).toBe(dir);
      expect(video.userPath).toBeUndefined();
      expect(video.externalFile).toBeUndefined();
      expect(nodes[1].data.previewAudioUrl).toBe(sound);
      expect(nodes[2].data.timelineClips[0].thumb).toBe(poster);
      expect(nodes[2].data.soundtrackId).toBe('sound');
    }
    const output = JSON.stringify(saved);
    expect(output).not.toContain(secret);
    expect(output).not.toContain('example.invalid');
    expect(output).not.toContain('zy-media:');
    expect(output).not.toContain('file://');
  }
  expect(await read(dst, '编辑草稿/第二稿.md.json')).toEqual({ text: prompt, filePath: '剧本/剧情.md' });
  expect((await read(dst, '创作草稿.json')).text).toBe(dir);
  expect(await read(dst, '对话.json')).toEqual([
    { role: 'user', text: dir, meta: { attachments: [poster] } },
  ]);
  const readOutside = async (rel: string) => JSON.parse(await fs.readFile(path.join(dst, rel), 'utf8'));
  expect(await readOutside('图片/资产.json')).toEqual([{ imagePath: poster }]);
  expect(await readOutside('图片/清单.json')).toEqual([{ rel: poster, ready: true, key: 'asset-tag' }]);
  expect(await readOutside('拆解/测试-visual/frames.json')).toEqual({ video: first, duration: 6 });
  expect((await read(dir, 'project.json')).apiKey).toBe(secret);
  expect((await read(dir, 'canvas.json')).nodes[0].data.refImages).toContain(remote);
  expect(await read(dir, '画布.json')).toEqual(doc);
  expect(network).not.toHaveBeenCalled();
  expect(await fs.readdir(parent)).toEqual([project.name]);
});

test('迁移到新位置后从目录导入，重新连接相对素材、音轨与本地参考，原项目不必存在', async () => {
  const { project, dir } = await fixture();
  const parent = path.join(root, '备份');
  await fs.mkdir(parent);
  const backup = await service.createHandoff(project.name, parent);
  const backupId = (await read(backup.dirPath, 'project.json')).id;
  const offline = path.join(root, '离线');
  const moved = path.join(root, '另一个磁盘', '新路径');
  await fs.mkdir(path.dirname(moved));
  await fs.rename(dir, offline);
  await fs.rename(backup.dirPath, moved);
  const imported = (await service.importLegacyProject(moved, '还原稿')).project;
  const dst = imported.dirPath;
  expect(imported.meta.id).not.toBe(backupId);
  expect(imported.meta.id).not.toBe(project.meta.id);
  expect(imported.meta.refDirs).toEqual([]);
  expect((await read(dst, '状态.json')).session).toEqual({ id: null, started: false });
  expect((await read(dst, '状态.json')).refDirs).toEqual(imported.meta.refDirs);
  expect((await read(dst, '对话.json'))[0].meta.attachments).toEqual([poster]);
  const actual = await canvas.loadCanvas(imported.name);
  const nodes = actual.boards!.flatMap((b) => b.nodes);
  const video = nodes.find((n) => n.id === 'v')!.data;
  expect(video.previewVideoUrl).toBe(local(dst, first));
  expect(video.previewImageUrl).toBe(local(dst, poster));
  expect(video.refImages).toEqual([local(dst, poster), local(dst, poster), 'data:image/png;base64,AAAA']);
  expect(video.generatedFiles).toEqual([first, alternate]);
  expect(nodes.find((n) => n.id === 'timeline')!.data.timelineClips![0].thumb).toBe(local(dst, poster));
  expect(nodes.find((n) => n.id === 'sound')!.data.previewAudioUrl).toBe(local(dst, sound));
  expect(await fs.readFile(path.join(dst, alternate), 'utf8')).toBe('fixture-' + alternate);
  expect((await read(moved, 'project.json')).id).toBe(backupId);
  await clean();
});

test('拒绝写入项目库、源目录和链接，不覆盖同名目录，失败不留可见半成品', async () => {
  const { dir, project } = await fixture();
  await expect(service.createHandoff(project.name, library)).rejects.toThrow('项目库');
  await expect(service.createHandoff(project.name, path.join(dir, '素材'))).rejects.toThrow('项目库');
  await expect(service.createHandoff(project.name, '未选择')).rejects.toThrow();
  await expect(service.createHandoff(project.name, path.join(root, '不存在'))).rejects.toThrow();
  const ext = path.join(root, '目标'),
    alias = path.join(root, '目标别名');
  await save(path.join(ext, project.name, '原文.txt'), '保持原样');
  await fs.symlink(ext, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await expect(service.createHandoff(project.name, alias)).rejects.toThrow('链接');
  const copy = await service.createHandoff(project.name, ext);
  expect(copy.name).toBe(project.name + '_2');
  expect(await fs.readFile(path.join(ext, project.name, '原文.txt'), 'utf8')).toBe('保持原样');
  const rename = fs.rename;
  vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (String(to) === path.join(ext, project.name + '_3')) throw Error('合成交付失败');
    return rename(from, to);
  });
  await expect(service.createHandoff(project.name, ext)).rejects.toThrow('合成交付失败');
  vi.restoreAllMocks();
  await fs.symlink(ext, path.join(dir, '素材', '链接'), process.platform === 'win32' ? 'junction' : 'dir');
  await expect(service.createHandoff(project.name, ext)).rejects.toThrow('链接');
  expect((await fs.readdir(ext)).sort()).toEqual([project.name, copy.name]);
  await clean();
});

test('迁移后的创作工作台只在用户添加上一集参考后显示和使用新位置', async () => {
  const { project } = await fixture();
  const parent = path.join(root, '备份');
  await fs.mkdir(parent);
  const backup = await service.createHandoff(project.name, parent);
  const archived = (await service.importLegacyProject(backup.dirPath, '迁入')).project;
  const dir = archived.dirPath;
  const old = path.join(library, '过站 00');
  await save(path.join(old, '剧本/剧情.md'), '同名的另一集');
  const chosen = path.join(root, '已确认资料', '过站 00');
  await save(path.join(chosen, '剧本/剧情.md'), '第一集');
  const first = await engine.overview(dir, archived.name);
  expect(first.sequelOf).toEqual({ name: '过站 00', episode: 2 });
  expect(first.refDirs).toEqual([]);
  const unlinked = engine.sequelGuide(await engine.readState(dir));
  expect(unlinked).toContain('添加参考文件夹');
  expect(unlinked).toContain('过站 00');
  expect(unlinked).not.toContain('undefined');
  expect(unlinked).not.toContain(old);
  expect(engine.sequelGuide({})).toBe('');
  expect(engine.sequelGuide({ sequelOf: { name: '过站 00', dir: old } })).toContain(old);
  expect(engine.sequelGuide({ sequelOf: '过站 00', refDirs: [path.join(root, '其他')] })).not.toContain(
    'undefined'
  );
  const linked = await engine.setRefDirs(dir, archived.name, [...first.refDirs, chosen]);
  expect(linked.dirs.map((x: { dir: string }) => x.dir)).toEqual([chosen]);
  const next = await engine.overview(dir, archived.name);
  expect(next.refDirs).toEqual([chosen]);
  const connected = engine.sequelGuide(await engine.readState(dir));
  expect(connected).toContain(chosen);
  expect(connected).not.toContain(old);
  expect(connected).toContain('只读');
  await engine.setRefDirs(dir, archived.name, []);
  expect(engine.sequelGuide(await engine.readState(dir))).not.toContain(chosen);
  expect(await fs.readFile(path.join(chosen, '剧本/剧情.md'), 'utf8')).toBe('第一集');
});

test('迁移遇到磁盘容量不足或打不开的工作台记录时保留原工程且不发布副本', async () => {
  const { project, dir, meta } = await fixture();
  const target = path.join(root, '小盘');
  await fs.mkdir(target);
  const write = fs.copyFile;
  vi.spyOn(fs, 'copyFile').mockImplementation(async (src, dst, flags) => {
    if (String(src) === path.join(dir, first)) throw Object.assign(Error('disk full'), { code: 'ENOSPC' });
    return write(src, dst, flags);
  });
  await expect(service.createHandoff(project.name, target)).rejects.toThrow('空间不足');
  expect(await fs.readdir(target)).toEqual([]);
  vi.restoreAllMocks();
  await save(wb(dir, '创作草稿.json'), '{');
  await expect(service.createHandoff(project.name, target)).rejects.toThrow('创作草稿.json');
  expect(await fs.readdir(target)).toEqual([]);
  expect(await read(dir, 'project.json')).toEqual(meta);
  expect(await fs.readFile(wb(dir, '创作草稿.json'), 'utf8')).toBe('{');
});
