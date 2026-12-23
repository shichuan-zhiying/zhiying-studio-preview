import { test, expect, afterEach, beforeEach } from 'vitest';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { DeliveryService } from '@main/services/delivery';
import { ProjectMedia } from '@main/services/project-media';
import type { SettingsService } from '@main/services/settings-service';
import { cutPoints, ff, splitRecording, probeSource } from '@main/services/local-edit';
import {
  renderDurations,
  locateTime,
  moveClip,
  splitClip,
  toClip,
  totalDuration,
  type DeliveryInput,
} from '@shared/delivery';
import type { CanvasFlowNode } from '@shared/canvas-types';
let root: string, dir: string, media: ProjectMedia, service: DeliveryService;
const project = '剪辑验证';
const node = (name: string, ext: string): CanvasFlowNode => ({
  id: name,
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: {
    kind: ext === 'mp4' ? 'video_gen' : ext === 'wav' ? 'audio_voice' : 'media',
    status: 'done',
    mediaRel: name + '.' + ext,
    prompt: '参考画面，保持前后方向。',
    title: name,
    durationSec: 1,
  },
});
const nodes = [node('空镜', 'png'), node('漫步', 'mp4'), node('配乐', 'wav')];
const job: DeliveryInput = {
  project,
  boardName: '粗剪',
  nodes,
  mode: 'package',
  clips: nodes.slice(0, 2).map(toClip),
};
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-edit-test-'));
  dir = path.join(root, project);
  await fs.mkdir(path.join(dir, '.workbench'), { recursive: true });
  await fs.writeFile(path.join(dir, '.workbench', 'project.json'), '{"aspectRatio":"9:16"}');
  media = new ProjectMedia({
    getSettings: async () => ({ projectsDir: root }),
  } as unknown as SettingsService);
  service = new DeliveryService(media);
});
afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
});
test('剪辑分割不会重复头帧，排序不改变总时长', () => {
  const clips = splitClip(job.clips!, 1, 0.4, 'more');
  expect(clips.map((c) => c.durationSec)).toEqual([1, 0.4, 0.6]);
  expect(clips[2].sourceNodeId).toBe('漫步');
  expect(clips[2].startSec).toBe(0.4);
  expect(totalDuration(moveClip(clips, 2, 0))).toBe(2);
  expect(locateTime(clips, 1.6).index).toBe(2);
  expect(() => splitClip(clips, 0, 0.02, 'bad')).toThrow();
});
test('音频静音切分与定时切分', () => {
  expect(cutPoints(6, 'fixed', 2)).toEqual([0, 2, 4, 6]);
  expect(cutPoints(6, 'pause', 0, 'silence_end: 3.25 | silence_duration: 0.5')).toEqual([0, 3, 6]);
  expect(() => cutPoints(6, 'pause', 0, '')).toThrow();
});
test('素材包清单、缺件报告以及重复导出互不覆盖', async () => {
  await fs.writeFile(path.join(dir, '空镜.png'), 'still');
  await fs.writeFile(path.join(dir, '配乐.wav'), 'sound');
  const first = await service.deliver(job),
    second = await service.deliver(job);
  expect(first.count).toBe(2);
  expect(first.missing).toEqual(['漫步']);
  expect(first.dir).not.toBe(second.dir);
  expect(await fs.readFile(path.join(first.dir, '剪辑清单.csv'), 'utf8')).toContain('"待补"');
  expect((await fs.readFile(path.join(first.dir, '素材索引.json'), 'utf8')).includes(root)).toBe(false);
});
test('中止导出不会产生半成品目录', async () => {
  await fs.writeFile(path.join(dir, '空镜.png'), 'still');
  await expect(
    service.deliver(job, () => {
      void service.stop();
    })
  ).rejects.toThrow(/停止/);
  expect(await fs.readdir(path.join(dir, '.workbench', '导出中'))).toEqual([]);
});
test.runIf(process.env.ZY_TEST_FFMPEG === '1')(
  '真实 FFmpeg 渲染图片、两个视频片段和配乐，核验画幅、时长及音轨',
  async () => {
    await ff(['-f', 'lavfi', '-i', 'color=c=orange:s=200x360', '-frames:v', '1', path.join(dir, '空镜.png')]);
    await ff([
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=240x426:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=210',
      '-t',
      '1',
      '-vcodec',
      'libx264',
      '-c:a',
      'aac',
      path.join(dir, '漫步.mp4'),
    ]);
    await ff([
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=2',
      '-ar',
      '48000',
      path.join(dir, '配乐.wav'),
    ]);
    const clips = splitClip(job.clips!, 1, 0.4, 'end');
    const result = await service.deliver({ ...job, mode: 'movie', clips, soundtrackId: '配乐' });
    expect(result.reviewEmbedded).toBe(true);
    const html = await fs.readFile(path.join(result.dir, '审片单.html'), 'utf8');
    expect(html).toContain('data:video/mp4;base64,');
    expect(html).not.toContain('参考画面，保持前后方向');
    expect(html).not.toContain(root);
    const probe = await probeSource(result.file!);
    expect(probe.video && probe.audio).toBe(true);
    expect([probe.width, probe.height]).toEqual([720, 1280]);
    expect(Math.abs(probe.duration - 2)).toBeLessThan(0.1);
    const metaPath = path.join(dir, '.workbench', 'project.json');
    await fs.writeFile(metaPath, JSON.stringify({ aspectRatio: '16:9' }));
    const hd = await service.deliver({ ...job, mode: 'movie', clips, outputSize: 1080, muted: true });
    const wide = await probeSource(hd.file!);
    expect([wide.width, wide.height]).toEqual([1920, 1080]);
    expect(Math.abs(wide.duration - 2)).toBeLessThan(0.04);
    const audio = await splitRecording(media, { project, mode: 'fixed', source: '配乐.wav', interval: 1 });
    expect(audio.length).toBe(2);
    expect((await probeSource(path.join(dir, audio[0].rel))).duration).toBeCloseTo(1, 1);
  },
  60000
);

test('长时间线按累计帧数取整，百镜头整体误差不超过半帧', () => {
  const parts = Array.from({ length: 103 }, (_, i) => ({
    id: String(i),
    durationSec: 2.51,
    title: String(i),
  }));
  const durations = renderDurations(parts);
  expect(new Set(durations)).toEqual(new Set([2.48, 2.52]));
  expect(Math.abs(durations.reduce((s, n) => s + n, 0) - 2.51 * 103)).toBeLessThanOrEqual(0.02001);
});
