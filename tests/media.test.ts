import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ProjectMedia } from '@main/services/project-media';
import { MediaTasks } from '@main/services/media-tasks';
import type { SettingsService } from '@main/services/settings-service';
import type { DramaEngineHost } from '@main/services/drama-engine-host';
import type { MediaRequest } from '@shared/production';

let root: string, project: string, media: ProjectMedia, queue: MediaTasks;
let posted: Record<string, unknown>[] = [];
let table: Record<string, unknown> = {};
const name = '雨巷灯火';
const query = (): MediaRequest => ({
  project: name,
  board: 'auto',
  id: randomUUID().replaceAll('-', ''),
  confirmed: true,
  upstream: [],
  model: 'test-video',
  node: {
    id: 'sync_vid_1',
    type: 'studioNode',
    position: { x: 1, y: 2 },
    data: { kind: 'video_gen', title: '路口', prompt: '侧面推进', status: 'idle', durationSec: 4 },
  },
});
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-media-test-'));
  project = path.join(root, name);
  await fs.mkdir(path.join(project, '.workbench'), { recursive: true });
  media = new ProjectMedia({
    getSettings: async () => ({ projectsDir: root }),
  } as unknown as SettingsService);
  queue = new MediaTasks(
    {
      ensureStarted: async () => ({ ready: true, url: 'http://mock.invalid' }),
    } as unknown as DramaEngineHost,
    media
  );
  table = {};
  posted = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, input: RequestInit) => {
      const api = new URL(url);
      if (api.hostname !== 'mock.invalid') throw Error('禁止联网');
      if (api.pathname === '/api/info')
        return Response.json({
          imageModel: 'test-image',
          hasOpenAIKey: true,
          hasArkKey: true,
          mock: false,
          video: { model: 'test-video' },
        });
      if (api.pathname.endsWith('/videos')) return Response.json(table);
      if (api.pathname.endsWith('/video-recover') && input.method === 'POST') {
        posted.push(JSON.parse(input.body as string));
        return Response.json({ count: 1 });
      }
      if (input.method === 'POST') {
        const q = JSON.parse(input.body as string);
        posted.push(q);
        table[(q.nodes ? 'node:' : 'img:') + (q.id || q.nodes[0].id)] = { state: '生成中' };
        return Response.json({ ok: true });
      }
      throw Error('unexpected request');
    })
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  if (root) await fs.rm(root, { recursive: true, force: true });
});
test('项目素材分块落盘和中途取消', async () => {
  const id = await media.begin(name, '声音.wav', 5);
  expect(await media.write(id, new Uint8Array([1, 2]))).toBeNull();
  const file = await media.write(id, new Uint8Array([3, 4, 5]));
  expect(file?.url).toContain('zy-media://');
  expect(await fs.readFile(path.join(project, file!.rel))).toEqual(Buffer.from([1, 2, 3, 4, 5]));
  await expect(media.write(id, new Uint8Array([1]))).rejects.toThrow();
  const drop = await media.begin(name, '声音.wav', 5);
  await media.abort(drop);
  expect(
    (await fs.readdir(path.dirname(path.join(project, file!.rel)))).filter((f) => f.endsWith('part'))
  ).toEqual([]);
  await expect(media.begin(name, '非法文本.txt', 4)).rejects.toThrow();
});
test('未确认、模型切换或参考文件丢失时不提交', async () => {
  await expect(queue.submit({ ...query(), confirmed: false })).rejects.toThrow();
  await expect(queue.submit({ ...query(), model: 'changed' })).rejects.toThrow();
  const req = query();
  req.node.data.refImages = ['素材/不存在.jpg'];
  await expect(queue.submit(req)).rejects.toThrow(/参考文件/);
  req.node.data.refImages = [];
  req.node.data.prompt = '保持 @图片3';
  await expect(queue.submit(req)).rejects.toThrow(/图片3/);
  expect(posted).toHaveLength(0);
});
test('重复点击和同节点并发均只提交一次', async () => {
  const q = query();
  const [a, b] = await Promise.all([queue.submit(q), queue.submit(q)]);
  expect(a.id).toBe(b.id);
  await expect(queue.submit(query())).rejects.toThrow(/已有生成任务/);
  expect(posted).toHaveLength(1);
  expect((await queue.status(name, a)).state).toBe('running');
  table['node:' + a.id] = { state: '完成', mock: true, rel: '视频/占位.mp4' };
  expect((await queue.status(name, a)).state).toBe('mock');
  table['node:' + a.id] = { state: '失败', error: '测试服务商返回失败' };
  expect((await queue.status(name, a)).state).toBe('error');
});
test('多结果任务只在所有真实文件落盘后完成', async () => {
  const q = query();
  q.node.data.generateCount = 2;
  const r = await queue.submit(q),
    key = 'node:' + r.id;
  table[key] = { state: '完成', rel: 'a.mp4' };
  table[key + '~2'] = { state: '排队中' };
  expect((await queue.status(name, r)).state).toBe('queued');
  table[key + '~2'] = { state: '完成', rel: 'b.mp4' };
  expect(await queue.status(name, r)).toMatchObject({
    state: 'error',
    message: expect.stringContaining('缺少输出文件'),
  });
  for (const p of ['a', 'b']) await fs.writeFile(path.join(project, p + '.mp4'), p);
  const result = await queue.status(name, r);
  expect(result.state).toBe('done');
  expect(result.files).toHaveLength(2);
});
test('跨节点参考图片按送入顺序重编号，保留时长', async () => {
  const q = query();
  q.node.data.prompt = '参考 @图片8 与 @图片4';
  q.upstream = [4, 8].map((i) => ({
    id: 'sync_img_' + i,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { kind: 'image_gen', title: '道具' + i, status: 'done', prompt: '', mediaRel: i + '.png' },
  }));
  await Promise.all([4, 8].map((n) => fs.writeFile(path.join(project, n + '.png'), 'test')));
  await queue.submit(q);
  expect(posted[0]).toMatchObject({
    confirm: true,
    nodes: [
      {
        prompt: '参考 图片2 与 图片1',
        images: [{ rel: '4.png' }, { rel: '8.png' }],
        duration: 4,
        model: 'test-video',
      },
    ],
  });
});
test('生图提交到图像服务，模拟结果不可作成品', async () => {
  const q = query();
  q.node.data.kind = 'image_gen';
  q.node.data.aspectRatio = '9:16';
  q.model = 'test-image';
  const receipt = await queue.submit(q);
  expect(posted[0]).toMatchObject({ model: 'test-image', size: '竖版', confirm: true });
  table['img:' + receipt.id] = { state: '完成', mock: true, rels: ['preview.png'] };
  expect((await queue.status(name, receipt)).state).toBe('mock');
});

test('手动参考图支持按连线顺序绑定，附带全剧公共设定', async () => {
  const q = query();
  q.node.data.prompt = '参考 @图片1';
  q.node.data.sharedPrompt = '风雪夜';
  q.upstream = [
    {
      id: 'manual_image',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: { kind: 'media', title: '道具', status: 'done', prompt: '', mediaRel: 'manual.png' },
    },
  ];
  await fs.writeFile(path.join(project, 'manual.png'), 'test');
  await queue.submit(q);
  expect(posted[0]).toMatchObject({
    nodes: [{ prompt: '风雪夜\n参考 图片1', images: [{ rel: 'manual.png' }] }],
  });
});

test('多段视频中有一段失败，保留有文件的成片并标注进度', async () => {
  const q = query();
  q.node.data.generateCount = 2;
  const receipt = await queue.submit(q),
    key = 'node:' + receipt.id;
  table[key] = { state: '失败', error: '参考帧无效' };
  table[key + '~2'] = { state: '完成', rel: '成功.mp4' };
  await fs.writeFile(path.join(project, '成功.mp4'), 'video');
  const result = await queue.status(name, receipt);
  expect(result).toMatchObject({
    state: 'done',
    partial: true,
    message: expect.stringContaining('1 / 2'),
    files: [{ rel: '成功.mp4' }],
  });
  expect(posted.length).toBe(1);
});
test('四张图片中有一张失败，保留另外三张，顺序不受完成时间影响', async () => {
  const link = '../resources/drama-workbench-engine/lib/media-batch.mjs';
  const { gatherTakes } = await import(link);
  const q = query();
  q.node.data.kind = 'image_gen';
  q.model = 'test-image';
  q.node.data.generateCount = 4;
  const receipt = await queue.submit(q),
    key = 'img:' + receipt.id;
  const calls: number[] = [],
    progress: string[][] = [];
  const batch = await gatherTakes(
    4,
    async (i: number) => {
      calls.push(i);
      if (i === 1) throw Error('单张失败');
      if (i === 0) await new Promise((r) => setTimeout(r, 20));
      return Buffer.from('image ' + i);
    },
    async (data: Buffer, n: number) => {
      const rel = '版本' + (n + 1) + '.png';
      await fs.writeFile(path.join(project, rel), data);
      return rel;
    },
    (files: string[]) => progress.push(files)
  );
  expect(calls).toEqual([0, 1, 2, 3]);
  expect(progress.map((a) => a.length)).toEqual([1, 2, 3]);
  expect(batch).toEqual({ partial: true, rels: ['版本1.png', '版本3.png', '版本4.png'], reason: '单张失败' });
  table[key] = { state: '完成', partial: batch.partial, rels: batch.rels, error: batch.reason };
  const result = await queue.status(name, receipt);
  expect(result).toMatchObject({ state: 'done', partial: true, message: expect.stringContaining('3 / 4') });
  expect(result.files?.map((t) => t.rel)).toEqual(batch.rels);
  expect(posted).toHaveLength(1);
});
test('全失败不产生虚假版本记录', async () => {
  const link = '../resources/drama-workbench-engine/lib/media-batch.mjs';
  const { gatherTakes } = await import(link);
  const save = vi.fn(),
    change = vi.fn();
  await expect(
    gatherTakes(
      2,
      async () => {
        throw Error('服务不可用');
      },
      save,
      change
    )
  ).rejects.toThrow('服务不可用');
  expect(save).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
});

test('2.56 秒插镜取 4 秒首帧素材，原分镜时长不变', async () => {
  const q = query();
  Object.assign(q.node.data, { durationSec: 2.56, videoMode: 'img2vid', aspectRatio: '16:9' });
  q.upstream = [
    {
      id: 'sync_img_1',
      type: 'studioNode',
      position: { x: 0, y: 0 },
      data: { kind: 'image_gen', title: '首帧', status: 'done', prompt: '', mediaRel: 'first.png' },
    },
  ];
  await fs.writeFile(path.join(project, 'first.png'), 'fixture');
  await queue.submit(q);
  expect(posted[0]).toMatchObject({ nodes: [{ duration: 4, mode: 'first', ratio: 'adaptive' }] });
  expect(q.node.data.durationSec).toBe(2.56);
});

test('仅按原视频回执取回任务，不携带提示词、媒体或新的生成参数', async () => {
  const r = { type: 'video' as const, count: 3, id: query().id, startedAt: Date.now() };
  const count = await queue.recover(name, r);
  expect(count).toBe(1);
  expect(posted).toEqual([{ keys: ['node:' + r.id, 'node:' + r.id + '~2', 'node:' + r.id + '~3'] }]);
  await expect(queue.recover(name, { ...r, type: 'image' })).rejects.toThrow(/无效/);
  await expect(queue.recover(name, { ...r, count: 5 })).rejects.toThrow(/无效/);
  await expect(queue.recover(name, { ...r, id: 'unknown' })).rejects.toThrow(/无效/);
  expect(posted).toHaveLength(1);
});
test('画布只在可以恢复的失败视频上标出取回入口', async () => {
  const r = { type: 'video' as const, count: 1, id: query().id, startedAt: Date.now() };
  table['node:' + r.id] = { state: '失败', recoverable: true, error: '网络中断' };
  expect(await queue.status(name, r)).toMatchObject({
    state: 'error',
    message: '网络中断',
    recoverable: true,
  });
  table['node:' + r.id] = { state: '失败', error: '供应商已取消' };
  expect((await queue.status(name, r)).recoverable).toBeFalsy();
  table['img:' + r.id] = { state: '失败', recoverable: true };
  expect((await queue.status(name, { ...r, type: 'image' })).recoverable).toBeFalsy();
  expect(posted).toEqual([]);
});
test('批量取回状态保留已经落盘的候选，下载中不再显示失败', async () => {
  const r = { type: 'video' as const, count: 2, id: query().id, startedAt: Date.now() };
  await fs.mkdir(path.join(project, '视频'));
  await fs.writeFile(path.join(project, '视频', '灯光.mp4'), 'fixture');
  table['node:' + r.id] = { state: '完成', rel: '视频/灯光.mp4' };
  table['node:' + r.id + '~2'] = { state: '失败', recoverable: true, error: '下载中断' };
  const report = await queue.status(name, r);
  expect(report).toMatchObject({ state: 'done', recoverable: true, partial: true });
  expect(report.files?.[0].rel).toBe('视频/灯光.mp4');
  table['node:' + r.id + '~2'] = { state: '生成中', action: 'recovering' };
  expect(await queue.status(name, r)).toMatchObject({
    state: 'running',
    message: expect.stringMatching(/取回/),
  });
  table['node:' + r.id + '~2'] = { state: '生成中', action: 'downloading' };
  expect(await queue.status(name, r)).toMatchObject({
    state: 'running',
    message: expect.stringMatching(/下载/),
  });
  expect(posted).toEqual([]);
});
