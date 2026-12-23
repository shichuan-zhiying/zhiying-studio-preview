import { test, expect, vi, beforeAll, afterAll } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { resolveAppPaths } from '@main/storage/paths';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { CanvasService } from '@main/services/canvas-service';
import { RotatingLogger } from '@main/storage/atomic';
import { runBrainTurn } from '@main/ai/brain-engine';
// @ts-expect-error The packaged engine is plain JavaScript.
import { buildVideoJobs } from '../resources/drama-workbench-engine/lib/project.mjs';
// @ts-expect-error The packaged engine is plain JavaScript.
import * as engine from '../resources/drama-workbench-engine/lib/seedance.mjs';
const {
  startVideoJobs,
  readVideoTasks,
  resumeVideoJobs,
  updateTask,
  videoBusy,
  watchLocalGeneration,
}=engine;
vi.mock('@main/ai/brain-engine', () => ({
  runBrainTurn: vi.fn(async () => '测试文本：缓慢推进镜头，保持红色灯笼不变。'),
}));
const name = '雨巷灯火';
let dir: string, service: CanvasService;
const config = { mock: true, mockVideoDelay: 30 };
const emitter = { emit: () => {} };
const say = (_k: string, _x: unknown) => {};
let tmp: string;
afterAll(async () => {
  vi.unstubAllGlobals();
  if (tmp) await fs.rm(tmp, { recursive: true, force: true });
});
beforeAll(async () => {
  vi.stubGlobal('fetch', async () => {
    throw new Error('禁止联网');
  });
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-sync-'));
  const paths = resolveAppPaths({
    userDataDir: path.join(tmp, 'data'),
    documentsDir: path.join(tmp, 'Docs'),
    installResourcesDir: path.resolve('resources'),
  });
  const vault = new CredentialVault(paths.credentialsFile);
  const settingsService = new SettingsService(paths, vault);
  await settingsService.updateSettings({ writerChoice: 'agy' });
  const projects = new ProjectService(paths, settingsService);
  service = new CanvasService({
    paths,
    vault,
    settingsService,
    skillService: new SkillService(paths),
    logger: new RotatingLogger(paths.logsDir),
  });
  dir = (await projects.createProject({ name, kind: 'drama' })).dirPath;
  await fs.writeFile(path.join(dir, '剧本', '剧本.md'), '# 雨巷灯火\n夜雨中，掌灯人回到老店。');
  await fs.writeFile(
    path.join(dir, '提示词', '图片提示词.md'),
    Array.from(
      { length: 10 },
      (_, i) => '### @图片' + (i + 1) + ' · 道具' + (i + 1) + '\n灯笼参考图' + (i + 1) + '\n'
    ).join('')
  );
  await fs.writeFile(
    path.join(dir, '提示词', '视频提示词.md'),
    Array.from(
      { length: 15 },
      (_, i) =>
        '## 第' +
        (i + 1) +
        '组（' +
        i * 4 +
        '秒到' +
        (i * 4 + 4) +
        '秒）\n' +
        ('参考图：@图片1、@图片2、@图片3。' + (i === 0 ? '缓慢推进。'.repeat(80) : '向前走。')).padEnd(
          i === 0 ? 420 : 30,
          '雨'
        ) +
        '\n'
    ).join('')
  );
});
test('A 同步与未进入画布的源文档内容', async () => {
  const d = await service.syncFromProjectDocs(name);
  const v = d.nodes.filter((n) => n.data.kind === 'video_gen');
  const imgs = d.nodes.filter((n) => ['image_gen', 'asset'].includes(n.data.kind));
  const inputs = d.edges.filter((e) => e.target === v[0].id);
  say('SYNC', {
    imgs: imgs.length,
    vids: v.length,
    firstPrompt: v[0].data.prompt.length,
    firstDuration: v[0].data.durationSec,
    firstRefs: inputs.length,
    total: d.nodes.length,
  });
  expect(v.length).toBe(15);
  expect(imgs.length).toBe(10);
  expect(inputs.length).toBe(3);
  expect(v[0].data.prompt).toBe(
    (await fs.readFile(path.join(dir, '提示词', '视频提示词.md'), 'utf8')).split('\n')[1]
  );
  expect(v[0].data.durationSec).toBe(4);
});
test('B 文字结果如何进入视频节点', async () => {
  await expect(service.deduceNodeWithBrain(name, 'sync_vid_1')).rejects.toThrow(/生成队列/);
  expect(runBrainTurn).not.toHaveBeenCalled();
  expect(Object.keys(await readVideoTasks(dir))).toHaveLength(0);
});
test('C 再同步前后的手动修改', async () => {
  const d = await service.loadCanvas(name);
  const mark = '导演批注：保留红灯笼，删去二号道具';
  const update = (n: any) => {
    if (n.id === 'sync_vid_1') n.data.prompt = mark;
  };
  d.nodes.forEach(update);
  d.boards?.forEach((b) => b.nodes.forEach(update));
  await service.saveCanvas(name, d);
  const readV = async () => (await service.loadCanvas(name)).nodes.find((n) => n.id === 'sync_vid_1')!.data;
  expect((await readV()).prompt).toBe(mark);
  await service.syncFromProjectDocs(name);
  const after = await readV();
  say('RESYNC', {
    manualEditRetained: after.prompt === mark,
    previewRetained: !!after.previewText,
    status: after.status,
    originalFileGroups: (await fs.readFile(path.join(dir, '提示词', '视频提示词.md'), 'utf8')).match(
      /^## 第/gm
    )?.length,
  });
  expect(after.prompt).toBe(mark);
  expect(after.status).toBe('idle');
  await fs.access(path.join(dir, '.workbench', 'versions', '同步前画布.json'));
  const file = path.join(dir, '提示词', '视频提示词.md');
  await fs.writeFile(file, (await fs.readFile(file, 'utf8')).replace('缓慢推进', '回到起点'));
  await service.syncFromProjectDocs(name);
  expect((await readV()).syncConflict).toBe(true);
  expect((await readV()).prompt).toBe(mark);
});
test('D 直接把外层视频节点 ID 传给内嵌引擎，仅构建计划', async () => {
  const d = await service.loadCanvas(name);
  const nodes = d.nodes
    .filter((n) => n.data.kind === 'video_gen')
    .map((n) => ({ id: n.id, title: n.data.title, prompt: n.data.prompt, images: [], duration: 5 }));
  const jobs = await buildVideoJobs(dir, { nodes });
  const rels = [...new Set(jobs.map((j: any) => j.rel))];
  say('BRIDGE', { jobs: jobs.length, distinct: rels.length, paths: rels });
  expect(jobs.length).toBe(15);
  expect(rels.length).toBe(15);
});
test('E 内嵌引擎离线模拟排队、生成、完成', async () => {
  const states: string[] = [];
  const key = 'probe-1';
  await startVideoJobs(
    config,
    dir,
    [{ key, label: '样例镜头', rel: '视频/probe1.mp4', req: { images: [], duration: 4, prompt: '雨落' } }],
    { emit: (t: any) => states.push(t[key].state) }
  );
  await vi.waitFor(() => expect(videoBusy(dir)).toBe(false), { timeout: 4000 });
  const t = (await readVideoTasks(dir))[key];
  say('QUEUE', { states, isMock: t.mock, bytes: (await fs.stat(path.join(dir, t.rel))).size });
  expect(t.mock).toBe(true);
  expect(t.state).toBe('完成');
});
test('F 已有任务 ID 和未提交队列恢复', async () => {
  await updateTask(
    dir,
    'resume',
    { state: '生成中', taskId: 'mock-100-abcde', rel: '视频/resume.mp4' },
    emitter
  );
  await updateTask(dir, 'unsent', { state: '排队中' }, emitter);
  await resumeVideoJobs(config, dir, emitter);
  await vi.waitFor(() => expect(videoBusy(dir)).toBe(false), { timeout: 4000 });
  const t = await readVideoTasks(dir);
  say('RESUME', { submitted: t.resume.state, queued: t.unsent.state });
  expect(t.resume.state).toBe('完成');
  expect(t.unsent.state).toBe('未开始');
});

test('本地图片请求运行期间不被恢复流程打断，程序中断后提示核对账单', async () => {
  const k = 'img:recovery',
    end = watchLocalGeneration(dir, k);
  try {
    await updateTask(dir, k, { state: '生成中', kind: 'image' }, emitter);
    await resumeVideoJobs(config, dir, emitter);
    expect((await readVideoTasks(dir))[k].state).toBe('生成中');
  } finally {
    end();
  }
  await resumeVideoJobs(config, dir, emitter);
  const failed = (await readVideoTasks(dir))[k];
  expect(failed.state).toBe('失败');
  expect(failed.error).toMatch(/未自动/);
});
test('设定图互相引用、方形道具、首帧和共享提示词均按文档同步', async () => {
  const p = path.join(dir, '提示词', '图片提示词.md');
  const v = path.join(dir, '提示词', '视频提示词.md');
  const previous = await fs.readFile(p),
    prevVideo = await fs.readFile(v);
  try {
    await fs.writeFile(
      p,
      '### @图片1 · 角色设定\n尺寸：竖版\n人物，红围巾\n### @图片2 · 配饰道具\n尺寸：方形\n参考：@图片1\n围巾静物\n### @图片3 · 分镜首帧\n参考：@图片1、@图片2\n人物与道具\n'
    );
    await fs.writeFile(
      v,
      '# 视频提示词\n## 公共设定\n9:16 竖屏，下雪\n## 第1组（0秒到9秒）\n参考图：@图片2、@图片3\n灯光略暖\n'
    );
    const doc = await service.syncFromProjectDocs(name);
    const second = doc.nodes.find((n) => n.id === 'sync_img_2');
    const last = doc.nodes.find((n) => n.id === 'sync_vid_1');
    expect(doc.edges.filter((e) => e.id.startsWith('e_i_'))).toHaveLength(3);
    expect(second?.data.aspectRatio).toBe('1:1');
    expect(last?.data.sharedPrompt).toContain('下雪');
    expect(last?.data.docRefs).toEqual([2, 3]);
    await fs.writeFile(p, (await fs.readFile(p, 'utf8')).replace('参考：@图片1、@图片2', '参考：@图片2'));
    expect(
      (await service.syncFromProjectDocs(name)).edges.filter((e) => e.id.startsWith('e_i_'))
    ).toHaveLength(2);
  } finally {
    await fs.writeFile(p, previous);
    await fs.writeFile(v, prevVideo);
  }
});

test('写作任务返回后只更新原画布，跨板同名节点和用户新稿均不被覆盖', async () => {
  const doc = await service.loadCanvas(name);
  const current = doc.boards!.find((b) => b.id === doc.activeBoardId)!;
  const original = current.nodes.find((n) => n.data.kind === 'script')!;
  const second = doc.boards!.find((b) => b.id !== doc.activeBoardId)!;
  second.nodes = [structuredClone(original)];
  second.nodes[0].data.prompt = '第二张画布的原稿';
  delete second.nodes[0].data.previewText;
  await service.saveCanvas(name, doc);
  let release!: (text: string) => void;
  const provider = new Promise<string>((resolve) => {
    release = resolve;
  });
  let begin!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  vi.mocked(runBrainTurn).mockImplementationOnce(async () => {
    begin();
    return await provider;
  });
  const article = service.deduceNodeWithBrain(name, original.id, current.id);
  await started;
  original.data.prompt = '等待时完成的新稿';
  await service.saveCanvas(name, {
    ...doc,
    activeBoardId: second.id,
    nodes: second.nodes,
    edges: second.edges,
  });
  release('这是基于旧稿给出的意见');
  const saved = await article;
  expect(saved.node.data.status).toBe('stale');
  expect(saved.node.data.prompt).toBe('等待时完成的新稿');
  expect(saved.node.data.previewText).toBe('这是基于旧稿给出的意见');
  const fresh = await service.loadCanvas(name);
  expect(fresh.activeBoardId).toBe(second.id);
  expect(fresh.nodes[0].data.prompt).toBe('第二张画布的原稿');
  expect(fresh.nodes[0].data.previewText).toBeUndefined();
});
test('停止编排后不写入历史、不修改项目节点', async () => {
  const doc = await service.loadCanvas(name),
    id = 'e'.repeat(32),
    board = doc.activeBoardId!;
  let begin!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  vi.mocked(runBrainTurn).mockImplementationOnce(async (options) => {
    begin();
    return new Promise<string>((_, reject) =>
      options.signal?.addEventListener('abort', () => reject(Error('abort')))
    );
  });
  const task = service.generateGraphWithBrain(name, { id, instruction: '写一个雨景', reference: '', board });
  await started;
  expect(service.stopPlan(id)).toBe(true);
  await expect(task).rejects.toThrow(/停止/);
  expect(await service.listPlans(name, board)).toEqual([]);
  expect((await service.loadCanvas(name)).nodes).toEqual(doc.nodes);
});
