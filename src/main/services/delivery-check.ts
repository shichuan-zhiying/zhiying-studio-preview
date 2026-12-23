import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { CanvasFlowNode, TimelineClipItem } from '@shared/canvas-types';
import {
  gainForSound,
  nearestFrameTick,
  renderDurations,
  toClip,
  type DeliveryInput,
} from '@shared/delivery';
import type { DeliveryCheck, DeliveryClipCheck, DeliveryIssue } from '@shared/delivery-check';
import { assertInsideDir } from '@main/storage/atomic';
import { audioExt, findLocalTool, imageExt, videoExt } from './local-edit';
import type { ProjectMedia } from './project-media';

const fps = 25;
const probeLimit = 3;
const perSourceMs = 8000;
const budgetMs = 30000;
// Keep playlist/concat demuxers out even if a manifest was renamed to a media
// extension. A probe must not follow references to other files or hosts.
const allowedFormats = [
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,m4v',
  'mp3,aac,ogg,wav,w64,flac',
  'image2,image2pipe,png_pipe,jpeg_pipe,bmp_pipe,webp_pipe,gif,gif_pipe,apng,mjpeg,jpeg_mpf,avif,webp',
].join(',');
// These are renderClip's actual output dimensions, including its 960 px square preset.
const sizes = {
  '9:16': [
    [720, 1280],
    [1080, 1920],
  ],
  '16:9': [
    [1280, 720],
    [1920, 1080],
  ],
  '1:1': [
    [960, 960],
    [1080, 1080],
  ],
  '3:4': [
    [720, 960],
    [1080, 1440],
  ],
} as const;

type Problem = DeliveryIssue;
const error = (code: string, title: string, message: string): Problem => ({
  level: 'error',
  code,
  title,
  message,
});
const warn = (code: string, title: string, message: string): Problem => ({
  level: 'warning',
  code,
  title,
  message,
});
const info = (code: string, title: string, message: string): Problem => ({
  level: 'info',
  code,
  title,
  message,
});
const seconds = (n: number) => Number(n.toFixed(3)) + ' 秒';
const time = (n: unknown) => (Number.isFinite(Number(n)) && Number(n) > 0 ? Number(n) : undefined);
const unc = (s: string) => /^[\\/]{2}/.test(s);

interface Probe {
  visualType?: 'still' | 'video';
  video: boolean;
  audio: boolean;
  width?: number;
  height?: number;
  duration?: number;
  audioDuration?: number;
  containerDuration?: number;
}
type Asset = {
  kind: 'video' | 'still' | 'music';
  key: string;
  file?: string;
  inline?: string;
  absolute?: boolean;
};
type Result = { probe?: Probe; issue?: Problem };
type ProbeStream = {
  codec_type?: string;
  width?: number;
  height?: number;
  duration?: string;
  side_data_list?: Array<{ rotation?: number }>;
  disposition?: { attached_pic?: number };
};

function parseProbe(raw: string): Probe {
  const data = JSON.parse(raw) as {
    streams?: ProbeStream[];
    format?: { duration?: string; format_name?: string; tags?: { major_brand?: string } };
  };
  const video = data.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const audio = data.streams?.find((s) => s.codec_type === 'audio');
  const rotation = video?.side_data_list?.find((s) => Number.isFinite(s.rotation))?.rotation || 0;
  const rotate = Math.abs(rotation % 180) === 90;
  const width = time(rotate ? video?.height : video?.width);
  const height = time(rotate ? video?.width : video?.height);
  const containerDuration = time(data.format?.duration);
  const format = data.format?.format_name?.split(',')[0] || '';
  const brand = data.format?.tags?.major_brand || '';
  const still =
    /^(?:image2|image2pipe|gif|apng|jpeg_mpf|avif|webp|\w+_pipe)$/.test(format) ||
    /^(avif|avis|mif1|msf1)$/.test(brand);
  return {
    visualType: still ? 'still' : /^(mov|matroska|avi|webm|m4v)$/.test(format) ? 'video' : undefined,
    video: !!(video && width && height),
    audio: !!audio,
    width,
    height,
    duration: time(video?.duration) ?? containerDuration,
    audioDuration: time(audio?.duration) ?? containerDuration,
    containerDuration,
  };
}

/**
 * One bounded read per distinct source. Inline storyboard images go over stdin,
 * never via a temporary file. Only local protocols are enabled, and the child
 * gets no account environment, proxy settings or FFREPORT output destination.
 */
async function inspect(bin: string, asset: Asset, timeout: number): Promise<Probe> {
  const input = asset.file || 'pipe:0';
  const bytes = asset.inline
    ? Buffer.from(asset.inline.slice(asset.inline.indexOf(',') + 1), 'base64')
    : undefined;
  const args = [
    '-v',
    'error',
    '-protocol_whitelist',
    asset.file ? 'file' : 'pipe',
    '-format_whitelist',
    allowedFormats,
    '-show_entries',
    'format=duration,format_name:format_tags=major_brand:stream=codec_type,duration,width,height:stream_side_data=rotation:stream_disposition=attached_pic',
    '-of',
    'json',
    input,
  ];
  const env: NodeJS.ProcessEnv =
    process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR } : {};
  const raw = await new Promise<string>((resolve, reject) => {
    const job = execFile(
      bin,
      args,
      { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 512 * 1024, env },
      (failure, stdout) => (failure ? reject(failure) : resolve(stdout))
    );
    job.stdin?.on('error', () => {}); // An invalid image can close the pipe before all bytes arrive.
    job.stdin?.end(bytes);
  });
  return parseProbe(raw);
}

const typeIssue = (music: boolean) =>
  music
    ? error(
        'music_type',
        '配乐格式不对',
        '请重新选择音频文件，例如 WAV、MP3 或 M4A。视频和图片不能作为配乐。'
      )
    : error('visual_type', '画面素材类型不对', '请替换成项目内的图片或视频。声音文件可放在配乐轨。');
const outside = (music: boolean) =>
  error(
    music ? 'music_external' : 'external',
    music ? '配乐不在项目内' : '素材不在项目内',
    '外部路径或链接无法随工程迁移。请把原文件导入项目，再重新选择。'
  );
const missing = (music: boolean) =>
  music
    ? error('music_missing', '配乐文件缺失', '请恢复音频、重新选择配乐，或选「不加配乐」。')
    : error('media_missing', '找不到画面文件', '请恢复项目内的原文件，或在源节点重新导入素材。');

function locate(dir: string, raw: string, music: boolean): Asset | Problem {
  if (raw.startsWith('blob:'))
    return error(
      music ? 'music_temporary' : 'temporary',
      '仅有临时预览',
      '临时地址不能用于交付。请先导入本机文件，再选择这个素材。'
    );
  if (raw.startsWith('data:')) {
    if (music) return typeIssue(true);
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(raw) || raw.length > 50 * 1024 * 1024)
      return error('inline_image', '内嵌图片无法使用', '请将原图另存为 PNG、JPEG 或 WebP，再导入项目。');
    return { kind: 'still', key: raw, inline: raw };
  }
  const protocol = raw.startsWith('zy-media:');
  try {
    let source = raw;
    if (protocol) {
      const url = new URL(raw);
      source = url.searchParams.get('path') || '';
      if (url.hostname !== 'local' || !path.isAbsolute(source)) return outside(music);
    }
    if (
      unc(source) ||
      (/^[a-z][a-z0-9+.-]*:/i.test(source) && !path.isAbsolute(source)) ||
      (path.win32.isAbsolute(source) && !path.isAbsolute(source))
    )
      return outside(music);
    const file = assertInsideDir(dir, path.resolve(dir, source));
    if (path.relative(dir, file).includes(':')) return outside(music);
    const kind = imageExt.test(file)
      ? 'still'
      : videoExt.test(file)
        ? 'video'
        : audioExt.test(file)
          ? 'music'
          : null;
    if (!kind || music !== (kind === 'music')) return typeIssue(music);
    return {
      kind,
      file,
      key: process.platform === 'win32' ? file.toLowerCase() : file,
      absolute: !protocol && path.isAbsolute(source),
    };
  } catch {
    return outside(music);
  }
}

async function verifyAsset(
  media: ProjectMedia,
  project: string,
  dir: string,
  asset: Asset,
  bin: string | undefined,
  deadline: number
): Promise<Result> {
  const music = asset.kind === 'music';
  const file = asset.file;
  let previous: import('node:fs').Stats | undefined;
  if (file) {
    try {
      const rel = path.relative(dir, file);
      let parent = dir;
      // Reject directory junctions before following them. The exporter's own
      // ProjectMedia guard then checks the real path, file type and nonzero size.
      for (const segment of rel.split(path.sep)) {
        parent = path.join(parent, segment);
        previous = await fs.lstat(parent);
        if (previous.isSymbolicLink()) return { issue: outside(music) };
      }
      await media.local(project, rel);
    } catch {
      return { issue: missing(music) };
    }
  }
  if (!bin) return {};
  const remaining = deadline - Date.now();
  const timeout = warn(
    'probe_timeout',
    music ? '配乐时长未核实' : '未能读完素材信息',
    '检查超时。请确认本地文件能播放，然后重新检查。'
  );
  if (remaining <= 0) return { issue: timeout };
  try {
    const probe = await inspect(bin, asset, Math.min(remaining, perSourceMs));
    if (file) {
      const stat = await fs.lstat(file).catch(() => null);
      if (!stat?.isFile() || !stat.size) return { issue: missing(music) };
      if (previous && (stat.size !== previous.size || stat.mtimeMs !== previous.mtimeMs))
        return {
          issue: warn('source_changed', '检查期间素材发生变化', '请等待文件保存完毕，再重新检查当前版本。'),
        };
    }
    return { probe };
  } catch (e) {
    if (file && !(await fs.lstat(file).catch(() => null))) return { issue: missing(music) };
    if ((e as { killed?: boolean })?.killed || Date.now() >= deadline) return { issue: timeout };
    return {
      issue: error(
        music ? 'music_unreadable' : 'unreadable',
        music ? '配乐无法读取' : '素材无法读取',
        '无法识别文件内容。请检查文件能否完整播放或打开，再用原文件重新导入。'
      ),
    };
  }
}

function timeline(clips: TimelineClipItem[]): DeliveryClipCheck[] {
  let timings: number[];
  try {
    if (clips.some((c) => !Number.isFinite(c.durationSec) || c.durationSec <= 0)) throw Error();
    timings = renderDurations(clips);
  } catch {
    // The exporter stops at the first impossible cut. Keep the rest of the
    // timeline inspectable and mark every invalid or sub-frame cut individually.
    let elapsed = 0,
      correction = 0,
      tick = 0;
    timings = clips.map((c) => {
      if (!Number.isFinite(c.durationSec) || c.durationSec <= 0) return 0;
      const delta = c.durationSec - correction;
      const sum = elapsed + delta;
      const end = nearestFrameTick(sum);
      if (!Number.isSafeInteger(end)) return 0;
      correction = sum - elapsed - delta;
      elapsed = sum;
      const length = (end - tick) / fps;
      tick = end;
      return length;
    });
  }
  let frame = 0;
  return clips.map((c, index) => {
    const issues: Problem[] = [];
    if (!Number.isFinite(c.durationSec) || c.durationSec <= 0)
      issues.push(error('invalid_duration', '片段时长无效', '请把时长改为正数，建议至少保留 0.1 秒。'));
    else if (!(timings[index] > 0))
      issues.push(
        error('short_clip', '片段不足一帧', '按每秒 25 帧对齐后没有可用画面。请把时长加到至少 0.1 秒。')
      );
    if (!Number.isFinite(c.startSec ?? 0) || (c.startSec ?? 0) < 0)
      issues.push(error('invalid_start', '入点无效', '入点不能早于素材开头，请改为 0 秒或其他有效位置。'));
    const startSec = frame / fps;
    frame += Math.round(timings[index] * fps);
    return {
      index,
      id: c.id,
      sourceNodeId: c.sourceNodeId || c.id,
      title: c.title || '片段 ' + (index + 1),
      kind: 'unknown',
      startSec,
      durationSec: timings[index],
      issues,
    };
  });
}

function checkVisual(report: DeliveryCheck, row: DeliveryClipCheck, clip: TimelineClipItem, probe: Probe) {
  const { width, height, duration } = probe;
  if (!probe.video || !width || !height) {
    row.issues.push(
      error(
        'no_video',
        '素材没有可用画面',
        '没找到可以读取的画面轨。请检查文件内容，或重新导出为 H.264 视频、PNG 图片。'
      )
    );
    row.kind = 'unknown';
    return;
  }
  if (probe.visualType && row.kind !== probe.visualType) {
    row.issues.push(
      error(
        'visual_type',
        '文件内容与扩展名不符',
        '检测到' + (probe.visualType === 'still' ? '静态图片' : '视频') + '内容，请保留原文件格式后重新导入。'
      )
    );
    row.kind = 'unknown';
    return;
  }
  row.width = width;
  row.height = height;
  const sourceAspect = width / height,
    outputAspect = report.width / report.height;
  const wide = sourceAspect > outputAspect;
  const clipped = 1 - Math.min(outputAspect / sourceAspect, sourceAspect / outputAspect);
  // Match the scale step before crop/pad, including small but visible bars.
  const crop = clip.fit === 'cover';
  const edge = wide === crop ? report.width : report.height;
  const pixels = (edge * clipped) / (crop ? 1 - clipped : 1);
  if (Math.round(pixels) > 0) {
    const size = width + ' × ' + height;
    if (crop) {
      const percent =
        clipped < 0.001 ? '不到 0.1%' : '约 ' + Math.min(99.9, Math.round(1000 * clipped) / 10) + '%';
      row.issues.push(
        warn(
          'crop',
          '裁切铺满会截去' + (wide ? '左右' : '上下') + '画面',
          '原素材 ' +
            size +
            '，铺满 ' +
            report.aspectRatio +
            ' 将裁掉' +
            percent +
            ' 的' +
            (wide ? '宽度' : '高度') +
            '。请检查主体和字幕，或改用「完整显示」。'
        )
      );
    } else {
      row.issues.push(
        info(
          'padding',
          '完整显示会在' + (wide ? '上下' : '左右') + '留黑边',
          '原素材 ' +
            size +
            '，与成片 ' +
            report.aspectRatio +
            ' 不同。要去掉黑边，可改用「裁切铺满」并检查构图。'
        )
      );
    }
  }
  if (row.kind !== 'video') return;
  if (!duration) {
    row.issues.push(
      warn('duration_unknown', '未识别出原片时长', '请预览这一段的入点和最后一帧，必要时重新导入源片。')
    );
    return;
  }
  row.sourceDurationSec = duration;
  const start = clip.startSec ?? 0;
  if (start < 0 || !Number.isFinite(start)) return;
  const end = Math.min(duration, probe.containerDuration ?? duration);
  if (start >= end)
    row.issues.push(
      error(
        'past_end',
        '入点已超出源片',
        '入点 ' + seconds(start) + '，源片可用 ' + seconds(end) + '。请提前入点，或换用更长的素材。'
      )
    );
  else if (start + row.durationSec > end + 0.0005) {
    const available = end - start;
    row.issues.push(
      warn(
        'freeze_tail',
        '末帧会延长 ' + seconds(row.durationSec - available),
        '从当前入点起只剩 ' + seconds(available) + ' 画面。可提前入点、缩短片段或更换更长的源片。'
      )
    );
  }
}

function checkMusic(report: DeliveryCheck, probe: Probe) {
  if (!probe.audio) {
    report.issues.push(
      error('no_audio', '配乐没有可用音轨', '请换用带声音的 WAV 或 MP3 文件，或选「不加配乐」。')
    );
  } else if (probe.video && probe.visualType === 'video') {
    report.issues.push(typeIssue(true));
  } else if (!probe.audioDuration) {
    report.issues.push(
      warn('music_duration', '未识别出配乐时长', '请在时间线末段试听，检查配乐是否已结束。')
    );
  } else if (probe.audioDuration + 0.0005 < report.duration) {
    report.issues.push(
      warn(
        'music_short',
        '配乐比成片短 ' + seconds(report.duration - probe.audioDuration),
        '配乐长 ' + seconds(probe.audioDuration) + '，结束后不会自动循环。请确认留白，或换用更长的音轨。'
      )
    );
  }
}

async function projectFormat(dir: string, issues: Problem[]): Promise<keyof typeof sizes> {
  if (unc(dir)) {
    issues.push(error('project_directory', '项目位于网络目录', '请先将项目移至本地磁盘，再检查时间线。'));
    return '9:16';
  }
  const folder = path.join(dir, '.workbench');
  const file = path.join(folder, 'project.json');
  try {
    if (!(await fs.lstat(dir)).isDirectory() || !(await fs.lstat(folder)).isDirectory()) throw Error();
  } catch {
    issues.push(
      error('project_directory', '项目目录不可用', '请从项目库重新打开本地工程，检查工作目录和链接。')
    );
    return '9:16';
  }
  try {
    if (!(await fs.lstat(file)).isFile()) throw Error();
    const value = JSON.parse(await fs.readFile(file, 'utf8')).aspectRatio;
    if (value === '9:16' || value === '16:9' || value === '3:4' || value === '1:1') return value;
  } catch {
    /* Same fallback as DeliveryService. */
  }
  issues.push(
    warn('aspect_fallback', '将按默认竖屏出片', '未能确认项目画幅，将按 9:16 导出。请检查项目设置。')
  );
  return '9:16';
}

const finish = (report: DeliveryCheck) => {
  const count = (issues: Problem[]) => {
    for (const problem of issues) {
      if (problem.level === 'error') report.errorCount++;
      else if (problem.level === 'warning') report.warningCount++;
      else report.infoCount++;
    }
  };
  count(report.issues);
  for (const row of report.clips) {
    count(row.issues);
    if (row.kind === 'video') report.videoCount++;
    if (row.kind === 'still') report.stillCount++;
  }
  return report;
};

/** Read only. Never starts, retries or queries any generation task. */
export async function checkDelivery(media: ProjectMedia, input: DeliveryInput): Promise<DeliveryCheck> {
  const movie = input.mode === 'movie';
  const active = (Array.isArray(input.nodes) ? input.nodes : []).filter(
    (n) => n?.data && !n.data.detached && n.data.kind !== 'editor'
  );
  const byId = new Map(active.map((n) => [n.id, n]));
  const clips: TimelineClipItem[] =
    Array.isArray(input.clips) && input.clips.length
      ? Array.from(input.clips, (c) => c ?? { id: '', title: '', durationSec: 0 })
      : movie
        ? []
        : active.filter((n) => n.data.kind === 'video_gen').map(toClip);
  const rows = timeline(clips);
  const issues: Problem[] = [];
  const dir = await media.projectDir(input.project).catch(() => undefined);
  const ratio = dir ? await projectFormat(dir, issues) : '9:16';
  const [width, height] = sizes[ratio][input.outputSize === 1080 ? 1 : 0];
  const report: DeliveryCheck = {
    width,
    height,
    aspectRatio: ratio,
    fps,
    duration: Number(rows.reduce((t, x) => t + x.durationSec, 0).toFixed(3)),
    stillCount: 0,
    videoCount: 0,
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    issues,
    clips: rows,
  };
  if (!dir) issues.push(error('project_missing', '找不到项目', '请确认项目文件夹仍在本地，再重新打开项目。'));
  if (!movie && !active.length)
    issues.push(error('no_nodes', '没有可用素材', '请先在画布中添加要交付的素材。'));
  else if (!clips.length)
    issues.push(
      movie
        ? error('timeline_empty', '时间线是空的', '请先在剪辑器中加入至少一个图片或视频片段。')
        : info('timeline_empty', '没有画面片段', '素材包仍可导出。请先在剪辑器中加入片段，再检查成片。')
    );
  if (!dir || issues.some((i) => i.level === 'error')) return finish(report);
  const tool = async (name: 'ffprobe' | 'ffmpeg') => {
    const bin = await findLocalTool(name).catch(() => undefined);
    return bin && !unc(bin) ? bin : undefined;
  };
  const projectDir = dir;
  const [bin, ffmpeg] = await Promise.all([tool('ffprobe'), movie ? tool('ffmpeg') : undefined]);
  if (!bin || (movie && !ffmpeg)) {
    const absent = [!bin ? 'FFprobe' : '', movie && !ffmpeg ? 'FFmpeg' : ''].filter(Boolean).join(' 和 ');
    issues.push(
      (movie ? error : warn)(
        'tools_missing',
        '缺少 ' + absent,
        (!bin ? '当前只能核对路径和格式，无法验证画面、音轨和时长。' : '') +
          '请安装本机 FFmpeg 和 FFprobe 后重启应用，或先导出剪辑素材包。'
      )
    );
  }

  const deadline = Date.now() + budgetMs;
  const cache = new Map<string, Promise<Result>>();
  async function inspectSource(node: CanvasFlowNode, row?: DeliveryClipCheck) {
    const music = !row;
    const list = row?.issues ?? issues;
    const d = node.data;
    // Match DeliveryService.source exactly. Thumbnails and unused takes cannot
    // substitute for a missing selected file.
    const raw = d.mediaRel || d.previewVideoUrl || d.previewAudioUrl || d.posterRel || d.previewImageUrl;
    const pending = !!d.receipt || d.status === 'queued' || d.status === 'running';
    if (pending) {
      const mustWait = !raw || (!music && !!d.receipt);
      const failed = d.status === 'error';
      list.push(
        (mustWait ? error : warn)(
          music ? 'music_pending' : 'pending',
          (music ? '配乐' : '素材') +
            (failed ? '任务待核实' : d.status === 'queued' ? '正在排队' : '仍在生成'),
          mustWait
            ? '请回到源节点核对任务状态，完成后再检查。'
            : '当前仍会使用上一次保存的素材。请等新版本完成后再确认。'
        )
      );
    }
    if (!raw || typeof raw !== 'string') {
      if (!pending) list.push(missing(music));
      return;
    }
    const asset = locate(projectDir, raw, music);
    if ('level' in asset) {
      list.push(asset);
      return;
    }
    if (asset.absolute)
      list.push(
        warn(
          music ? 'music_absolute' : 'absolute_path',
          '素材使用了绝对路径',
          '此路径绑定当前电脑。移到其他电脑前，请先通过项目素材库重新关联。'
        )
      );
    let task = cache.get(asset.key);
    if (!task) {
      task = verifyAsset(media, input.project, projectDir, asset, bin, deadline);
      cache.set(asset.key, task);
    }
    const { issue, probe } = await task;
    if (issue) list.push(issue);
    if (issue?.level === 'error') return;
    if (!pending && d.status === 'stale')
      list.push(
        warn('outdated', '使用的是旧版本', '上游内容已有修改。请确认保留当前版本，或替换为更新后的素材。')
      );
    if (!pending && d.status === 'error')
      list.push(
        warn('prior_take', '节点上次处理未成功', '当前仍有已保存的本地素材。请确认这是否是要交付的版本。')
      );
    if (row) {
      row.kind = asset.kind === 'still' ? 'still' : 'video';
      if (probe) checkVisual(report, row, clips[row.index], probe);
      if (row.kind === 'still' && d.kind === 'video_gen')
        list.push(
          info('poster', '本段使用静帧', '将按片段时长保持这张图。需要动态画面时，请在源节点换成视频。')
        );
    } else if (probe) checkMusic(report, probe);
  }

  const work: Array<() => Promise<void>> = [];
  for (const row of rows) {
    const node = byId.get(row.sourceNodeId);
    if (!node) {
      row.issues.push(
        error(
          'source_missing',
          '找不到源节点',
          '原节点已移除或与画布断开。请在剪辑器替换这段，或将它移出时间线。'
        )
      );
    } else work.push(() => inspectSource(node, row));
  }
  if (input.soundtrackId) {
    const node = byId.get(input.soundtrackId);
    if (!node)
      issues.push(
        error('music_node_missing', '找不到配乐节点', '请重新选择配乐，或选「不加配乐」后再导出。')
      );
    else work.push(() => inspectSource(node));
    if (gainForSound(input.soundtrackGain) === 0)
      issues.push(info('music_off', '配乐音量为零', '如需加入配乐，请调高配乐音量。'));
  }
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(probeLimit, work.length) }, async () => {
      while (cursor < work.length) await work[cursor++]();
    })
  );
  return finish(report);
}
