import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { checkDelivery } from '@main/services/delivery-check';
import { ff, findLocalTool } from '@main/services/local-edit';
import { ProjectMedia } from '@main/services/project-media';
import type { SettingsService } from '@main/services/settings-service';
import type { CanvasFlowNode, CanvasNodeData, TimelineClipItem } from '@shared/canvas-types';
import type { DeliveryInput } from '@shared/delivery';
import type { DeliveryIssue } from '@shared/delivery-check';

const control = vi.hoisted(() => ({
  mock: false,
  noTools: false,
  disappear: '',
  replace: '',
  calls: [] as string[],
  timeouts: [] as number[],
  active: 0,
  peak: 0,
}));

vi.mock('@main/services/local-edit', async (getActual) => {
  const actual = await getActual<typeof import('@main/services/local-edit')>();
  return {
    ...actual,
    findLocalTool: async (name: 'ffprobe' | 'ffmpeg') => {
      if (control.noTools) throw Error('tool missing');
      return control.mock ? name : actual.findLocalTool(name);
    },
  };
});

// Leave execFile's built-in promisify hook alone for the real, local FFmpeg fixture.
vi.mock('node:child_process', async (getActual) => {
  const actual = await getActual<typeof import('node:child_process')>();
  return {
    ...actual,
    execFile: new Proxy(actual.execFile, {
      apply(target, receiver, args) {
        if (!control.mock) return Reflect.apply(target, receiver, args);
        const [, list, options, done] = args as [
          string,
          string[],
          { timeout: number },
          (err: unknown, stdout: string) => void,
        ];
        const file = list.at(-1)!;
        control.calls.push(file);
        control.timeouts.push(options.timeout);
        control.peak = Math.max(control.peak, ++control.active);
        setTimeout(async () => {
          control.active--;
          if (file === control.disappear) await fs.unlink(file);
          if (file === control.replace) await fs.writeFile(file, 'replacement');
          if (file.endsWith('超时.mp4')) return done({ killed: true }, '');
          const image = { codec_type: 'video', width: 160, height: 90 };
          const audio = { codec_type: 'audio', duration: '1.5' };
          const streams = file.endsWith('封面.mp4')
            ? [audio, { ...image, disposition: { attached_pic: 1 } }]
            : file.endsWith('无声.wav')
              ? [image]
              : file.endsWith('.wav')
                ? [audio]
                : file.endsWith('旋转.mp4')
                  ? [{ ...image, side_data_list: [{ rotation: -90 }] }]
                  : [{ ...image, duration: file.endsWith('短画面.mp4') ? '1' : undefined }];
          return done(
            null,
            JSON.stringify({ streams, format: { duration: file.endsWith('未知.mp4') ? 'N/A' : '2' } })
          );
        }, 8);
        return {};
      },
    }),
  };
});

const tools = await Promise.all([findLocalTool('ffmpeg'), findLocalTool('ffprobe')]).then(
  () => true,
  () => false
);
const project = '本地交付检查';
const tmp = path.resolve(os.tmpdir());
let root: string, dir: string, media: ProjectMedia;
const file = (name: string) => path.join(dir, name);
const url = (name: string) => 'zy-media://local?path=' + encodeURIComponent(file(name));
const ratio = (aspectRatio: string) =>
  fs.writeFile(file('.workbench/project.json'), JSON.stringify({ aspectRatio }));
const fixtures = (...names: string[]) =>
  Promise.all(names.map((name) => fs.writeFile(file(name), 'fixture')));
function node(id: string, data: Partial<CanvasNodeData> = {}): CanvasFlowNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { kind: 'video_gen', status: 'done', title: id, prompt: '', ...data },
  };
}
const cut = (id: string, durationSec = 1, startSec = 0): TimelineClipItem => ({
  id,
  title: id,
  durationSec,
  startSec,
});
function input(nodes: CanvasFlowNode[], extra: Partial<DeliveryInput> = {}): DeliveryInput {
  return { project, boardName: '剪辑', mode: 'movie', nodes, clips: nodes.map((n) => cut(n.id)), ...extra };
}
const codes = (report: { issues: DeliveryIssue[] }) => report.issues.map((i) => i.code);

beforeEach(async () => {
  Object.assign(control, {
    mock: true,
    noTools: false,
    disappear: '',
    replace: '',
    calls: [],
    timeouts: [],
    active: 0,
    peak: 0,
  });
  root = await fs.mkdtemp(path.join(tmp, 'zy-delivery-check-'));
  dir = path.join(root, project);
  await fs.mkdir(file('.workbench'), { recursive: true });
  await ratio('16:9');
  media = new ProjectMedia({
    getSettings: async () => ({ projectsDir: root }),
  } as unknown as SettingsService);
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (root && path.dirname(root) === tmp && path.basename(root).startsWith('zy-delivery-check-'))
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
});

it.skipIf(!tools)(
  '用本地生成的真实片段、静帧、内嵌图片和配乐核实可用画面，检查期间不落盘、不请求网络',
  async () => {
    control.mock = false;
    await ff([
      '-f',
      'lavfi',
      '-i',
      'color=c=blue:s=160x90:r=25:d=1',
      '-c:v',
      'mpeg4',
      '-pix_fmt',
      'yuv420p',
      file('片段.mp4'),
    ]);
    await ff(['-f', 'lavfi', '-i', 'color=c=gray:s=160x90:d=1', '-frames:v', '1', file('首帧.png')]);
    await ff(['-f', 'lavfi', '-i', 'sine=frequency=500:duration=0.5', file('配乐.wav')]);
    await fixtures('损坏.mp4');
    const image = 'data:image/png;base64,' + (await fs.readFile(file('首帧.png'))).toString('base64');
    const data = input(
      [
        node('片段', { mediaRel: '片段.mp4' }),
        node('延长', { previewVideoUrl: url('片段.mp4') }),
        node('计划首帧', { posterRel: '首帧.png' }),
        node('图片', { kind: 'image_gen', previewImageUrl: image }),
        node('音乐', { kind: 'audio_voice', previewAudioUrl: url('配乐.wav') }),
        node('损坏', { mediaRel: '损坏.mp4' }),
      ],
      {
        clips: [cut('片段'), cut('延长', 1, 0.4), cut('计划首帧', 1, 99), cut('图片'), cut('损坏')],
        soundtrackId: '音乐',
        muted: true,
      }
    );
    const original = structuredClone(data);
    const before = await fs.readdir(dir, { recursive: true });
    const write = vi.spyOn(fs, 'writeFile');
    const local = vi.spyOn(media, 'local');
    const network = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('offline'));
    const result = await checkDelivery(media, data);
    expect(data).toEqual(original);
    expect(network).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(local).toHaveBeenCalledTimes(4);
    expect(await fs.readdir(dir, { recursive: true })).toEqual(before);
    expect(result).toMatchObject({
      duration: 5,
      videoCount: 2,
      stillCount: 2,
      errorCount: 1,
      warningCount: 2,
      infoCount: 1,
    });
    expect(codes(result)).toEqual(['music_short']);
    expect(result.clips.map(codes)).toEqual([[], ['freeze_tail'], ['poster'], [], ['unreadable']]);
    expect(result.clips[1]).toMatchObject({ sourceDurationSec: 1, width: 160, height: 90, startSec: 1 });
    expect(result.clips[1].issues[0].title).toContain('0.4 秒');
    expect(result.clips[3]).toMatchObject({ kind: 'still', width: 160, height: 90 });
  },
  30000
);

it.skipIf(!tools)(
  '检测改错扩展名的图片与视频，拒绝伪装成视频的列表文件',
  async () => {
    control.mock = false;
    await ff(['-f', 'lavfi', '-i', 'color=c=gray:s=160x90:d=1', '-frames:v', '1', file('图片.png')]);
    await ff(['-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=25:d=1', '-c:v', 'mpeg4', file('视频.mp4')]);
    await fs.rename(file('图片.png'), file('图片.mp4'));
    await fs.rename(file('视频.mp4'), file('视频.png'));
    await fs.writeFile(file('列表.mp4'), "ffconcat version 1.0\nfile '图片.mp4'\n");
    const data = input(['图片.mp4', '视频.png', '列表.mp4'].map((mediaRel) => node(mediaRel, { mediaRel })));
    const result = await checkDelivery(media, data);
    expect(result.clips.map(codes)).toEqual([['visual_type'], ['visual_type'], ['unreadable']]);
    expect(result).toMatchObject({ errorCount: 3, videoCount: 0, stillCount: 0 });
  },
  30000
);

it('一次列全丢失的节点和文件、待生成、过期与错误类型，不能用旧版或缩略图蒙混过关', async () => {
  await fixtures('已存.png', '声音.wav');
  const result = await checkDelivery(
    media,
    input(
      [
        node('断开', { detached: true }),
        node('剪辑器', { kind: 'editor' }),
        node('原文件丢失', { mediaRel: '缺失.mp4', generatedFiles: ['已存.png'], posterRel: '已存.png' }),
        node('待生成', { status: 'queued' }),
        node('生成中', {
          status: 'running',
          posterRel: '已存.png',
          receipt: { id: 'x', count: 1, type: 'video', startedAt: 0 },
        }),
        node('音频', { mediaRel: '声音.wav' }),
        node('上次失败', { status: 'error', kind: 'image_gen', mediaRel: '已存.png' }),
        node('已过期', { status: 'stale', kind: 'image_gen', mediaRel: '已存.png' }),
        node('仍在生成', { status: 'running', kind: 'image_gen', mediaRel: '已存.png' }),
        node('无输出', { kind: 'image_gen' }),
      ],
      { soundtrackId: '配乐丢失' }
    )
  );
  expect(result.clips.map(codes)).toEqual([
    ['source_missing'],
    ['source_missing'],
    ['media_missing'],
    ['pending'],
    ['pending', 'poster'],
    ['visual_type'],
    ['prior_take'],
    ['outdated'],
    ['pending'],
    ['media_missing'],
  ]);
  expect(result.clips[4].issues[0].level).toBe('error');
  expect(result.clips[8].issues[0].level).toBe('warning');
  expect(codes(result)).toEqual(['music_node_missing']);
  expect(result).toMatchObject({ errorCount: 8, warningCount: 3, infoCount: 1 });
  expect(control.calls).toEqual([file('已存.png')]);
});

it('拒绝工程外路径、越界 zy-media、链接、外网、临时地址和伪图片，区分工程内绝对地址', async () => {
  const outside = path.join(root, '外部');
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, '画面.mp4'), 'fixture');
  await fs.symlink(outside, file('目录链接'), process.platform === 'win32' ? 'junction' : 'dir');
  await fixtures('本地.mp4');
  const raw = [
    '../外部/画面.mp4',
    url('../外部/画面.mp4'),
    '目录链接/画面.mp4',
    'https://example.invalid/视频.mp4',
    'file:///外部/画面.mp4',
    '//server/share/视频.mp4',
    'blob:local',
    'data:text/plain;base64,AA==',
    file('本地.mp4'),
  ];
  const data = input(
    raw.map((mediaRel, i) => node(String(i), { mediaRel })),
    { soundtrackId: '3' }
  );
  const inspect = vi.spyOn(media, 'local');
  const result = await checkDelivery(media, data);
  expect(result.clips.map(codes)).toEqual([
    ...Array(6).fill(['external']),
    ['temporary'],
    ['inline_image'],
    ['absolute_path'],
  ]);
  expect(codes(result)).toEqual(['music_external']);
  expect(result).toMatchObject({ errorCount: 9, warningCount: 1, videoCount: 1 });
  expect(inspect).toHaveBeenCalledTimes(1);
  expect(control.calls).toEqual([file('本地.mp4')]);
});

it('同一源片只读一次，各剪辑入点独立核实，额外处理旋转、视频短于容器、封面轨、未知时长', async () => {
  const names = ['片.mp4', '旋转.mp4', '短画面.mp4', '封面.mp4', '未知.mp4', '无声.wav'];
  await fixtures(...names);
  const clips = [
    cut('片.mp4', 2),
    { ...cut('重用', 1, 2), sourceNodeId: '片.mp4' },
    { ...cut('旋转.mp4'), fit: 'cover' as const },
    { ...cut('保留边框'), sourceNodeId: '旋转.mp4' },
    cut('短画面.mp4', 1.5),
    cut('封面.mp4'),
    cut('未知.mp4'),
  ];
  const result = await checkDelivery(
    media,
    input(
      names.map((mediaRel) => node(mediaRel, { mediaRel })),
      { clips, soundtrackId: '无声.wav' }
    )
  );
  expect(result.clips.map(codes)).toEqual([
    [],
    ['past_end'],
    ['crop'],
    ['padding'],
    ['freeze_tail'],
    ['no_video'],
    ['duration_unknown'],
  ]);
  expect(result.clips[1]).toMatchObject({
    index: 1,
    id: '重用',
    sourceNodeId: '片.mp4',
    startSec: 2,
    durationSec: 1,
  });
  expect(result.clips[2]).toMatchObject({ width: 90, height: 160 });
  expect(result.clips[2].issues[0].title).toContain('上下');
  expect(result.clips[4].sourceDurationSec).toBe(1);
  expect(result.clips[5].kind).toBe('unknown');
  expect(codes(result)).toEqual(['no_audio']);
  expect(control.calls).toHaveLength(names.length);
});

it('已经完成的短片按 25 帧累计取整，默认配乐足够长时无需额外修复', async () => {
  await fixtures('正片.mp4', '音乐.wav');
  const data = input(
    [node('正片', { mediaRel: '正片.mp4' }), node('配乐', { kind: 'audio_voice', mediaRel: '音乐.wav' })],
    {
      clips: [cut('正片', 0.58), { ...cut('后半', 0.58, 0.58), sourceNodeId: '正片' }],
      soundtrackId: '配乐',
    }
  );
  const result = await checkDelivery(media, data);
  expect(result).toMatchObject({
    duration: 1.16,
    videoCount: 2,
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
  });
  expect(result.clips.map((c) => c.startSec)).toEqual([0, 0.6]);
  expect(control.calls).toHaveLength(2);
});

it('探测并发、超时受限，检查时被删除的文件不误报通过，重复地址共享本轮结果', async () => {
  const names = [...Array.from({ length: 12 }, (_, i) => i + '.mp4'), '超时.mp4', '消失.mp4'];
  await fixtures(...names);
  control.disappear = file('消失.mp4');
  const data = input([
    ...names.map((mediaRel) => node(mediaRel, { mediaRel })),
    node('别名', { previewVideoUrl: url('消失.mp4') }),
  ]);
  const result = await checkDelivery(media, data);
  expect(control.peak).toBe(3);
  expect(control.calls).toHaveLength(names.length);
  expect(control.timeouts.every((t) => t > 0 && t <= 8000)).toBe(true);
  expect(result.clips.slice(-3).map(codes)).toEqual([
    ['probe_timeout'],
    ['media_missing'],
    ['media_missing'],
  ]);
  expect(result).toMatchObject({ errorCount: 2, warningCount: 1 });
  await fixtures('消失.mp4');
  control.disappear = '';
  const retry = await checkDelivery(media, input([node('重试', { mediaRel: '消失.mp4' })]));
  expect(retry).toMatchObject({ errorCount: 0, videoCount: 1 });
});

it('探测时被覆盖的画面需要重新检查，不能沿用旧元数据', async () => {
  await fixtures('替换.mp4');
  control.replace = file('替换.mp4');
  const result = await checkDelivery(media, input([node('片段', { mediaRel: '替换.mp4' })]));
  expect(codes(result.clips[0])).toEqual(['source_changed']);
  expect(result.clips[0].sourceDurationSec).toBeUndefined();
});

it('保留 25 fps 累计切点，坏片段不妨碍其余片段检查', async () => {
  await fixtures('画面.mp4');
  const durations = [0.58, 0.58, 0.005, 0, -1, NaN, 1];
  const clips = durations.map((d, index) => ({
    ...cut(String(index), d, index === 6 ? -1 : 0),
    sourceNodeId: '画面',
  }));
  const result = await checkDelivery(media, input([node('画面', { mediaRel: '画面.mp4' })], { clips }));
  expect(result.clips.map((c) => c.durationSec)).toEqual([0.6, 0.56, 0, 0, 0, 0, 1]);
  expect(result.clips.map(codes)).toEqual([
    [],
    [],
    ['short_clip'],
    ['invalid_duration'],
    ['invalid_duration'],
    ['invalid_duration'],
    ['invalid_start'],
  ]);
  expect(result).toMatchObject({ duration: 2.16, fps: 25, errorCount: 5 });
  expect(control.calls).toHaveLength(1);
});

it.each([
  ['9:16', 720, 720, 1280],
  ['9:16', 1080, 1080, 1920],
  ['16:9', 720, 1280, 720],
  ['16:9', 1080, 1920, 1080],
  ['1:1', 720, 960, 960],
  ['1:1', 1080, 1080, 1080],
  ['3:4', 720, 720, 960],
  ['3:4', 1080, 1080, 1440],
] as const)('按出片画幅 %s 与 %i 档给出最终尺寸', async (aspectRatio, outputSize, width, height) => {
  await ratio(aspectRatio);
  const result = await checkDelivery(media, input([], { outputSize }));
  expect(result).toMatchObject({ width, height, aspectRatio, duration: 0, errorCount: 1 });
  expect(codes(result)).toEqual(['timeline_empty']);
});

it('工具缺失仍检查具体文件错误，配乐音量为零仍会核实文件', async () => {
  control.noTools = true;
  await fixtures('画面.png');
  const nodes = [
    node('图片', { kind: 'media', mediaRel: '画面.png' }),
    node('配乐', { kind: 'audio_voice', mediaRel: '丢失.wav' }),
  ];
  const result = await checkDelivery(
    media,
    input(nodes, { clips: [cut('图片')], soundtrackId: '配乐', soundtrackGain: 0 })
  );
  expect(result).toMatchObject({ errorCount: 2, infoCount: 1, stillCount: 1 });
  expect(codes(result)).toEqual(['tools_missing', 'music_off', 'music_missing']);
  expect(result.issues[0].title).toContain('FFprobe');
  expect(result.issues[0].title).toContain('FFmpeg');
  const badTrack = await checkDelivery(media, input(nodes, { clips: [cut('图片')], soundtrackId: '图片' }));
  expect(codes(badTrack)).toEqual(['tools_missing', 'music_type']);
  expect(control.calls).toHaveLength(0);
});

it('项目丢失或元数据损坏时使用可解释的默认尺寸，不补建文件', async () => {
  const nodeList = [node('画面', { posterRel: '图.png' })];
  const lost = await checkDelivery(media, input(nodeList, { project: '不存在' }));
  expect(codes(lost)).toEqual(['project_missing']);
  await fixtures('图.png', '.workbench/project.json');
  const result = await checkDelivery(media, input(nodeList, { mode: 'package', clips: [] }));
  expect(codes(result)).toEqual(['aspect_fallback']);
  expect(result).toMatchObject({ width: 720, height: 1280, stillCount: 1, videoCount: 0, errorCount: 0 });
  expect(await fs.readdir(root)).toEqual([project]);
  expect(await fs.readFile(file('.workbench/project.json'), 'utf8')).toBe('fixture');
});
