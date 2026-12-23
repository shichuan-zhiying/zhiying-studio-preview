import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { AudioEdit, AudioPiece } from '@shared/delivery';
import type { ProjectMedia } from './project-media';
import { assertInsideDir } from '@main/storage/atomic';

const run = promisify(execFile);
export const imageExt = /\.(png|jpe?g|avif|bmp|gif|webp)$/i;
export const videoExt = /\.(mp4|mkv|webm|mov|avi|m4v)$/i;
export const audioExt = /\.(mp3|wav|flac|aac|opus|ogg|m4a)$/i;
export async function findLocalTool(tool: 'ffmpeg' | 'ffprobe') {
  const folders = (process.env.PATH || '')
    .split(path.delimiter)
    .map((x) => x.replace(/^"|"$/g, ''))
    .filter((x) => path.isAbsolute(x));
  if (process.env.WB_FFMPEG && path.isAbsolute(process.env.WB_FFMPEG))
    folders.unshift(path.dirname(process.env.WB_FFMPEG));
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const winget = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet');
    folders.push(path.join(winget, 'Links'));
    const pkg = path.join(winget, 'Packages', 'Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe');
    // A newly installed WinGet package may precede the next PATH refresh.
    for (const version of (await fs.readdir(pkg).catch(() => [])).sort().reverse()) {
      if (/^ffmpeg-[\w.\-]+$/i.test(version)) folders.push(path.join(pkg, version, 'bin'));
    }
  }
  for (const folder of folders) {
    const target = path.join(folder, tool + (process.platform === 'win32' ? '.exe' : ''));
    const stat = await fs.stat(target).catch(() => null);
    if (stat?.isFile()) return target;
  }
  throw Error('此功能需要本机 FFmpeg 和 FFprobe。安装后重启智影，或先导出剪辑素材包。');
}
export async function probeSource(file: string, signal?: AbortSignal) {
  const bin = await findLocalTool('ffprobe');
  let raw;
  try {
    raw = (
      await run(
        bin,
        [
          '-v',
          'error',
          '-protocol_whitelist',
          'file,pipe',
          '-show_entries',
          'format=duration:stream=codec_type,duration,width,height',
          '-of',
          'json',
          file,
        ],
        { windowsHide: true, timeout: 20000, signal }
      )
    ).stdout;
  } catch {
    throw Error(
      signal?.aborted ? '操作已停止。' : '无法解析媒体文件 ' + path.basename(file) + '，请检查文件格式。'
    );
  }
  const data = JSON.parse(raw);
  const video = data.streams?.find((s: { codec_type: string }) => s.codec_type === 'video');
  return {
    subtitle: !!data.streams?.some((s: { codec_type: string }) => s.codec_type === 'subtitle'),
    audio: !!data.streams?.some((s: { codec_type: string }) => s.codec_type === 'audio'),
    video: !!video,
    width: Number(video?.width || 0),
    height: Number(video?.height || 0),
    duration: Number(data.format?.duration || video?.duration || 0),
  };
}
export async function ff(args: string[], signal?: AbortSignal, info = false) {
  const bin = await findLocalTool('ffmpeg');
  try {
    const v = await run(
      bin,
      ['-nostdin', '-hide_banner', '-nostats', '-loglevel', info ? 'info' : 'error', '-n', ...args],
      { windowsHide: true, timeout: 1800000, signal, maxBuffer: 8 * 1024 * 1024 }
    );
    return v.stderr;
  } catch (e) {
    if (signal?.aborted) throw Error('已停止导出。');
    const detail = (e as { stderr?: string }).stderr?.trim().split(/\r?\n/).at(-1)?.slice(-110);
    throw Error('本地处理失败，请检查磁盘空间和 FFmpeg 编码器。' + (detail || ''));
  }
}
const input = (file: string) => ['-protocol_whitelist', 'file,pipe', '-i', file];
export async function renderClip(
  file: string,
  start: number,
  duration: number,
  target: string,
  ratio: string,
  muted: boolean,
  signal: AbortSignal,
  fit: 'contain' | 'cover' = 'contain',
  quality: 720 | 1080 = 720
) {
  const still = imageExt.test(file);
  if (!still && !videoExt.test(file)) throw Error('请使用图片或视频作为画面。');
  const source = await probeSource(file, signal);
  if (!source.video) throw Error('素材没有可读取的画面。');
  if (!still && source.duration && start >= source.duration) throw Error('片段起点已超出原始视频时长。');
  const dims: Record<string, string> =
    quality === 1080
      ? { '9:16': '1080:1920', '16:9': '1920:1080', '1:1': '1080:1080', '3:4': '1080:1440' }
      : { '9:16': '720:1280', '16:9': '1280:720', '3:4': '720:960', '1:1': '960:960' };
  const size = dims[ratio] || dims['9:16'];
  const silent = muted || still || !source.audio;
  const items = [...(still ? ['-loop', '1', '-framerate', '25'] : ['-ss', String(start)]), ...input(file)];
  if (silent) items.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
  const sizing =
    fit === 'cover'
      ? 'scale=' + size + ':force_original_aspect_ratio=increase,crop=' + size
      : 'scale=' +
        size +
        ':force_original_aspect_ratio=decrease,pad=' +
        size +
        ':(ow-iw)/2:(oh-ih)/2:color=black';
  const filter = sizing + ',setsar=1,fps=25,tpad=stop_mode=clone:stop_duration=' + duration;
  await ff(
    [
      ...items,
      '-map',
      '0:v:0',
      '-map',
      silent ? '1:a:0' : '0:a:0',
      '-t',
      String(duration),
      '-vf',
      filter,
      '-af',
      'apad',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'pcm_s16le',
      '-ar',
      '48000',
      '-ac',
      '2',
      target,
    ],
    signal
  );
}
export async function joinClips(
  list: string,
  output: string,
  music: string | undefined,
  duration: number,
  signal: AbortSignal,
  gain = 0.32
) {
  const args = ['-f', 'concat', '-safe', '1', ...input(list)];
  if (music)
    args.push(
      ...input(music),
      '-filter_complex',
      '[1:a]volume=' +
        String(Math.max(0, Math.min(1, gain))) +
        '[bed];[0:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.98:latency=1[a]',
      '-map',
      '0:v:0',
      '-map',
      '[a]',
      '-c:a',
      'aac',
      '-b:a',
      '160k'
    );
  else args.push('-c:a', 'aac', '-b:a', '160k');
  await ff([...args, '-c:v', 'copy', '-t', String(duration), '-movflags', '+faststart', output], signal);
  const probe = await probeSource(output, signal);
  if (!probe.video || !probe.duration || Math.abs(probe.duration - duration) > Math.max(0.3, duration * 0.02))
    throw Error('合并后的画面或时长异常，已停止交付。');
  return probe.duration;
}
export function cutPoints(duration: number, mode: AudioEdit['mode'], interval: number, log = '') {
  if (!Number.isFinite(duration) || duration < 0.4) throw Error('音频太短，无法切分。');
  const stops = [0];
  if (mode === 'fixed') {
    if (!Number.isFinite(interval) || interval < 0.25 || interval >= duration)
      throw Error('每段长度应至少为 0.25 秒，且小于音频总时长。');
    if (duration / interval > 120) throw Error('一次最多切分为 120 段，请增加每段时长。');
    for (let n = 1; n * interval < duration - 0.001; n++) stops.push(n * interval);
  } else {
    for (const m of log.matchAll(/silence_end:\s*([\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/g)) {
      const v = Number(m[1]) - Number(m[2]) / 2;
      if (v > stops[stops.length - 1] + 0.45 && v < duration - 0.45) stops.push(v);
    }
  }
  if (stops.length > 120) throw Error('停顿过多，请改用定长切分。');
  if (stops.length < 2) throw Error('没有检测到合适的停顿，请按固定秒数切分。');
  stops.push(duration);
  return stops;
}
export async function splitRecording(media: ProjectMedia, request: AudioEdit): Promise<AudioPiece[]> {
  const { project, source, mode } = request;
  if (!audioExt.test(source)) throw Error('先导入一段可播放的本地音频。');
  const dir = await media.projectDir(project);
  await media.local(project, source);
  const file = assertInsideDir(dir, path.join(dir, source));
  const probe = await probeSource(file);
  if (!probe.audio) throw Error('找不到音轨。');
  const log =
    mode === 'pause'
      ? await ff(
          [...input(file), '-af', 'silencedetect=noise=-38dB:d=0.32', '-vn', '-f', 'null', '-'],
          undefined,
          true
        )
      : '';
  const stops = cutPoints(probe.duration, mode, Number(request.interval), log);
  const batch = randomUUID();
  const folder = path.join(dir, '素材', '声音切分', batch);
  await fs.mkdir(folder, { recursive: true });
  const clips: AudioPiece[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const rel = '素材/声音切分/' + batch + '/' + String(i + 1).padStart(3, '0') + '.wav';
    const duration = stops[i + 1] - stops[i];
    await ff([
      '-ss',
      String(stops[i]),
      ...input(file),
      '-vn',
      '-t',
      String(duration),
      '-ar',
      '48000',
      '-c:a',
      'pcm_s16le',
      path.join(dir, rel),
    ]);
    clips.push({ ...(await media.local(project, rel)), duration });
  }
  return clips;
}
