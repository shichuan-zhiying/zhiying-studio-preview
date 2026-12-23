import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
// @ts-expect-error The embedded engine runs as native ES modules.
import * as video from '../resources/drama-workbench-engine/lib/seedance.mjs';
// @ts-expect-error The embedded engine runs as native ES modules.
import { verifyMp4, storeMovie } from '../resources/drama-workbench-engine/lib/video-result.mjs';

let dir: string;
const key = 'clip:1',
  rel = '视频/第1组.mp4';
const localJob = (k = key, file = rel, model = 'fixture-video') => ({
  key: k,
  label: '窗外的小雨',
  rel: file,
  req: {
    images: [],
    mode: 't2v',
    model,
    duration: 4,
    ratio: '16:9',
    resolution: '720p',
    generateAudio: false,
    prompt: '窗外下起小雨',
  },
});
const io = { emit() {} };
const read = async (k = key) => (await video.readVideoTasks(dir))[k];
const idle = async () =>
  vi.waitFor(() => expect(video.videoBusy(dir)).toBe(false), { timeout: 3000, interval: 20 });
const fake = (fn: (route: string, init: RequestInit) => Response | Promise<Response>) => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (new URL(url).hostname !== 'fixture.invalid') throw Error('测试仅接受本地模拟请求');
    calls.push((init.method || 'GET') + ' ' + new URL(url).pathname);
    return fn(url, init);
  });
  return calls;
};
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-movie-'));
  vi.stubEnv('ARK_API_KEY', 'local-fixture-value');
  vi.stubEnv('ARK_BASE_URL', 'https://fixture.invalid/api/v3');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await fs.rm(dir, { recursive: true, force: true });
});

test('同镜头同时确认两次只有一次创建，网关超时不会重发', async () => {
  const calls = fake(() => Response.json({}, { status: 504 }));
  const start = () => video.startVideoJobs({}, dir, [localJob()], io);
  const r = await Promise.allSettled([start(), start()]);
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  await idle();
  expect(calls).toEqual(['POST /api/v3/contents/generations/tasks']);
  expect(await read()).toMatchObject({
    state: '失败',
    recoverable: false,
    error: expect.stringMatching(/账单/),
  });
});
test('同一批里重复的任务和重名文件在提交前整体拦下', async () => {
  const calls = fake(() => Response.json({}, { status: 400 }));
  await expect(
    video.startVideoJobs({}, dir, [localJob(), localJob(key, '视频/重复.mp4')], io)
  ).rejects.toThrow(/重复/);
  await expect(video.startVideoJobs({}, dir, [localJob(), localJob('clip:2')], io)).rejects.toThrow(/同一个/);
  expect(calls).toEqual([]);
  expect(video.videoBusy(dir)).toBe(false);
});
test('任务记录无法读取时不覆盖记录，修复后能再次操作', async () => {
  await fs.mkdir(path.join(dir, '.workbench'));
  const file = path.join(dir, '.workbench', '视频任务.json');
  await fs.writeFile(file, '{');
  const calls = fake(() => Response.json({}, { status: 502 }));
  await expect(video.startVideoJobs({}, dir, [localJob()], io)).rejects.toThrow(/保留原记录/);
  expect(await fs.readFile(file, 'utf8')).toBe('{');
  expect(video.videoBusy(dir)).toBe(false);
  expect(calls).toEqual([]);
  await fs.writeFile(file, '{}');
  await video.startVideoJobs({}, dir, [localJob()], io);
  await idle();
  expect(calls.length).toBe(1);
});
test('重开区分未送出的队列和提交途中关机的未知账单', async () => {
  const calls = fake(() => Response.json({}, { status: 500 }));
  await video.updateTask(dir, key, { state: '排队中', action: 'submitting' }, io);
  await video.updateTask(dir, 'clip:2', { state: '排队中', action: 'waiting' }, io);
  await video.resumeVideoJobs({}, dir, io);
  expect(await read()).toMatchObject({ state: '失败', error: expect.stringMatching(/可能已经计费/) });
  expect((await read('clip:2')).state).toBe('未开始');
  expect(calls).toEqual([]);
});
test('新任务没有回执，不能错用上个任务号', async () => {
  await video.updateTask(dir, key, { state: '完成', taskId: 'previous-id', rel }, io);
  fake(() => Response.json({ id: '   ' }));
  await video.startVideoJobs({}, dir, [localJob()], io);
  await idle();
  expect(await read()).toMatchObject({ state: '失败', recoverable: false });
  expect((await read()).taskId).toBeUndefined();
});
test('服务商已失败的任务不显示取回按钮', async () => {
  const calls = fake(() => Response.json({ status: 'failed', error: { message: '请求未通过' } }));
  await video.updateTask(dir, key, { state: '生成中', taskId: 'ordinary-id', route: 'ark', rel }, io);
  await video.resumeVideoJobs({}, dir, io);
  await idle();
  expect(calls).toEqual(['GET /api/v3/contents/generations/tasks/ordinary-id']);
  expect(await read()).toMatchObject({ state: '失败', recoverable: false });
  await expect(video.recoverVideoJobs({}, dir, [key], io)).rejects.toThrow(/未提交/);
  expect(calls.length).toBe(1);
});
test('从网关取回时沿用原始协议，下载到 HTML 也不替换旧片', async () => {
  await fs.mkdir(path.join(dir, '视频'));
  const old = Buffer.from('original');
  await fs.writeFile(path.join(dir, rel), old);
  const calls = fake((url, init) => {
    if (url.includes('/videos/'))
      return Response.json({ status: 'completed', video_url: 'https://fixture.invalid/output' });
    expect(init.headers).toBeUndefined();
    return new Response('<html>expired</html>', { headers: { 'content-type': 'text/html' } });
  });
  await video.updateTask(
    dir,
    key,
    { state: '失败', recoverable: true, taskId: 'vendor-55', route: 'gateway', rel },
    io
  );
  await video.recoverVideoJobs({}, dir, [key], io);
  await idle();
  expect(calls).toEqual(['GET /v1/videos/vendor-55', 'GET /output']);
  expect((await fs.readFile(path.join(dir, rel))).equals(old)).toBe(true);
  expect(await read()).toMatchObject({
    state: '失败',
    recoverable: true,
    error: expect.stringMatching(/MP4/),
  });
  expect(await fs.readdir(path.join(dir, '视频'))).toEqual(['第1组.mp4']);
});
test('只有原服务能取回已有视频，不把任务交给新的接入地址或演示模式', async () => {
  const calls = fake(() => Response.json({}));
  await video.updateTask(
    dir,
    key,
    { state: '失败', recoverable: true, taskId: 'original', route: 'ark', service: 'different', rel },
    io
  );
  await expect(video.recoverVideoJobs({}, dir, [key], io)).rejects.toThrow(/服务地址/);
  await expect(video.recoverVideoJobs({ mock: true }, dir, [key], io)).rejects.toThrow(/当前模式/);
  expect(video.videoBusy(dir)).toBe(false);
  expect(calls).toEqual([]);
});
test('局部失败的候选只取回失败项，同一时刻不会重复取回', async () => {
  const calls = fake(() => Response.json({ status: 'succeeded', content: {} }));
  await video.updateTask(dir, key, { state: '完成', taskId: 'done', rel }, io);
  await video.updateTask(
    dir,
    key + '~2',
    { state: '失败', recoverable: true, taskId: 'second', route: 'ark', rel: '视频/候选2.mp4' },
    io
  );
  const run = () => video.recoverVideoJobs({}, dir, [key, key + '~2'], io);
  const r = await Promise.allSettled([run(), run()]);
  await idle();
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
  expect(calls).toEqual(['GET /api/v3/contents/generations/tasks/second']);
  expect((await read()).state).toBe('完成');
  expect((await read(key + '~2')).recoverable).toBe(true);
});
test('演示任务只保存标记，真实电影文件保持原样', async () => {
  const file = path.join(dir, rel);
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, '原片');
  await video.startVideoJobs({ mock: true, mockVideoDelay: 0 }, dir, [localJob()], io);
  await idle();
  expect(await fs.readFile(file, 'utf8')).toBe('原片');
  expect(await read()).toMatchObject({ mock: true, rel: expect.stringMatching(/演示\.txt$/) });
});
test('伪装成视频的空文件、截断片段与无视频轨的文件都不可交付', async () => {
  for (const data of [
    Buffer.alloc(0),
    Buffer.from('not a video'),
    Buffer.from('000000186674797069736f6d', 'hex'),
    Buffer.from('000000106674797069736f6d69736f6d000000086d6f6f760000000a6d646174ffff', 'hex'),
  ]) {
    await fs.writeFile(path.join(dir, 'test.mp4'), data);
    await expect(verifyMp4(path.join(dir, 'test.mp4'))).rejects.toThrow(/MP4/);
  }
});
test('下载到一半中断，旧片仍然在原位，清理临时片段', async () => {
  const file = path.join(dir, rel);
  await fs.mkdir(path.dirname(file));
  await fs.writeFile(file, '原片');
  fake(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(40));
            setTimeout(() => controller.error(Error('模拟中断')), 10);
          },
        })
      )
  );
  await expect(storeMovie(dir, rel, 'https://fixture.invalid/cut')).rejects.toThrow(/暂未保存/);
  expect(await fs.readFile(file, 'utf8')).toBe('原片');
  expect(await fs.readdir(path.dirname(file))).toEqual(['第1组.mp4']);
});

test.runIf(process.env.ZY_TEST_FFMPEG === '1')(
  '本机 HTTP 走完整创建与轮询，失败后原任务取回真 MP4，历史片可读',
  async () => {
    const fixture = path.join(dir, '本地测试样片.mp4');
    execFileSync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=teal:s=160x90:d=4:r=25',
        '-an',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        fixture,
      ],
      { windowsHide: true, timeout: 12000 }
    );
    const frames = await fs.readFile(fixture);
    const previous = path.join(dir, rel);
    await fs.mkdir(path.dirname(previous));
    await fs.writeFile(previous, '本机旧片');
    let url = '',
      downloads = 0,
      authProblem = false;
    const calls: string[] = [];
    const server = http.createServer(async (req, res) => {
      const route = String(req.url);
      calls.push(String(req.method) + ' ' + route);
      for await (const _chunk of req) {
        /* drain fixture request */
      }
      if (route === '/movie') {
        if (req.headers.authorization) authProblem = true;
        res.writeHead(200, { 'content-type': 'video/mp4' });
        res.end(++downloads === 1 ? frames.subarray(0, frames.length - 28) : frames);
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify(
          req.method === 'POST'
            ? { id: 'task_with_native_prefix' }
            : { id: 'task_with_native_prefix', status: 'succeeded', content: { video_url: url + '/movie' } }
        )
      );
    });
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      if (!address || typeof address === 'string') throw Error('本地 HTTP 服务未启动');
      url = 'http://127.0.0.1:' + address.port;
      vi.stubEnv('ARK_BASE_URL', url + '/api/v3');
      await video.startVideoJobs({}, dir, [localJob()], io);
      await vi.waitFor(() => expect(video.videoBusy(dir)).toBe(false), { timeout: 18500, interval: 80 });
      expect(await read()).toMatchObject({ state: '失败', recoverable: true, route: 'ark' });
      expect(await fs.readFile(previous, 'utf8')).toBe('本机旧片');
      expect(await video.recoverVideoJobs({}, dir, [key], io)).toBe(1);
      await idle();
      expect(await read()).toMatchObject({ state: '完成', recoverable: false });
      expect((await fs.readFile(previous)).equals(frames)).toBe(true);
      const archive = path.join(dir, '视频', '历史视频');
      const entries = await fs.readdir(archive);
      expect(entries.length).toBe(1);
      expect(await fs.readFile(path.join(archive, entries[0]), 'utf8')).toBe('本机旧片');
      expect(calls).toEqual([
        'POST /api/v3/contents/generations/tasks',
        'GET /api/v3/contents/generations/tasks/task_with_native_prefix',
        'GET /movie',
        'GET /api/v3/contents/generations/tasks/task_with_native_prefix',
        'GET /movie',
      ]);
      expect(authProblem).toBe(false);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  },
  30000
);
