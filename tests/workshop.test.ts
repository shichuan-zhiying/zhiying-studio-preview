import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { MediaWorkshop, scaledDimensions } from '@main/services/media-workshop';
import { ProjectMedia } from '@main/services/project-media';
import { ff, probeSource } from '@main/services/local-edit';
import type { SettingsService } from '@main/services/settings-service';
const showSaveDialog = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ dialog: { showSaveDialog } }));
let dir: string, root: string, tools: MediaWorkshop;
const project = '后期工作室';
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio demo '));
  dir = path.join(root, project);
  await fs.mkdir(path.join(dir, '.workbench'), { recursive: true });
  tools = new MediaWorkshop(
    new ProjectMedia({ getSettings: async () => ({ projectsDir: root }) } as unknown as SettingsService)
  );
});
afterEach(async () => {
  vi.clearAllMocks();
  await fs.rm(root, { recursive: true, force: true });
});
test('本地倍增画面保持比例，不超过 4K 长短边上限', () => {
  expect(scaledDimensions(720, 1280)).toEqual({ width: 1440, height: 2560 });
  expect(scaledDimensions(2160, 3840 - 1920)).toEqual({ width: 2430, height: 2160 });
  expect(() => scaledDimensions(2160, 3840)).toThrow(/上限/);
});
test('另存视频保留原始扩展名和字节，取消不写出', async () => {
  await fs.writeFile(path.join(dir, '镜头一.webm'), 'local movie example');
  const r = { project, source: '镜头一.webm', label: '画面01' };
  showSaveDialog.mockResolvedValueOnce({ canceled: true });
  expect(await tools.saveAs(r)).toBe(false);
  const filePath = path.join(root, '另存.webm');
  showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath });
  expect(await tools.saveAs(r)).toBe(true);
  expect(await fs.readFile(filePath, 'utf8')).toBe('local movie example');
  expect(showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: '画面01.webm' }));
});
const real = process.env.ZY_TEST_FFMPEG === '1';
test.runIf(real)(
  '从有声音的视频取帧、导出软字幕外的流并分离音画，保留源文件',
  async () => {
    const source = '夜车.mp4',
      file = path.join(dir, source),
      sub = path.join(dir, '对白.srt');
    await fs.writeFile(sub, '1\n00:00:00,000 --> 00:00:00,800\nGoodnight\n', 'utf8');
    await ff([
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=120x160:rate=25:duration=1.2',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:duration=1.2',
      '-i',
      sub,
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      '-c:s',
      'mov_text',
      file,
    ]);
    const orig = await fs.readFile(file);
    expect((await probeSource(file)).subtitle).toBe(true);
    const shot = await tools.edit({ project, source, action: 'frame_cut' });
    expect(shot).toHaveLength(4);
    expect(shot.every((f) => f.kind === 'image' && f.width === 120 && f.url.startsWith('zy-media:'))).toBe(
      true
    );
    const scaled = await tools.edit({ project, source: shot[0].url, action: 'upscale' });
    expect(scaled[0]).toMatchObject({ width: 240, height: 320 });
    const cap = await tools.edit({ project, source, action: 'desub' });
    expect(await probeSource(path.join(dir, cap[0].rel))).toMatchObject({
      audio: true,
      video: true,
      subtitle: false,
    });
    await expect(tools.edit({ project, source: cap[0].rel, action: 'desub' })).rejects.toThrow(/字幕轨/);
    const tracks = await tools.edit({ project, source, action: 'split_av' });
    expect(tracks.map((v) => v.kind)).toEqual(['video', 'audio']);
    expect((await probeSource(path.resolve(dir, tracks[0].rel))).audio).toBe(false);
    expect((await probeSource(path.resolve(dir, tracks[1].rel))).video).toBe(false);
    expect((await fs.readFile(file)).equals(orig)).toBe(true);
  },
  40000
);
test.runIf(real && process.platform === 'win32')(
  'Windows 离线试音生成独立且可读的 WAV，文本走标准输入',
  async () => {
    const { ffmpeg, ffprobe, voices } = await tools.inspect(true);
    expect(ffmpeg && ffprobe).toBe(true);
    if (!voices.length) throw Error('No local voices installed');
    const voice = voices.find((v) => v.culture.startsWith('zh')) || voices[0];
    await expect(tools.voice({ project, voice: '无此声线', rate: 0, text: '普通文本' })).rejects.toThrow(
      /已安装/
    );
    const result = await tools.voice({ project, voice: voice.name, rate: 0, text: '明晚九点，别关灯。' });
    expect(result.kind).toBe('audio');
    expect(result.duration).toBeGreaterThan(0.3);
    expect((await fs.stat(path.join(dir, result.rel))).size).toBeGreaterThan(4000);
  },
  40000
);
