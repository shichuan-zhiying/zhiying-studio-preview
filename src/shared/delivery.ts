import type { CanvasFlowNode, TimelineClipItem } from './canvas-types';
export type DeliveryInput = {
  project: string;
  boardName: string;
  nodes: CanvasFlowNode[];
  clips?: TimelineClipItem[];
  mode: 'package' | 'movie';
  outputSize?: 720 | 1080;
  soundtrackId?: string;
  soundtrackGain?: number;
  muted?: boolean;
};
export type DeliveryResult = {
  reviewEmbedded?: boolean;
  reviewWarning?: string;
  dir: string;
  count: number;
  missing: string[];
  duration: number;
  file?: string;
};
export type AudioEdit = { project: string; source: string; mode: 'pause' | 'fixed'; interval?: number };
export type AudioPiece = { rel: string; url: string; duration: number };
export const visualNode = (n: CanvasFlowNode) =>
  !!(n.data.previewImageUrl || n.data.previewVideoUrl) && !n.data.previewAudioUrl;
export const toClip = (n: CanvasFlowNode): TimelineClipItem => ({
  id: n.id,
  sourceNodeId: n.id,
  title: n.data.title,
  durationSec: Math.max(0.1, n.data.durationSec || 5),
  thumb: n.data.previewImageUrl,
});
export const totalDuration = (clips: TimelineClipItem[]) => clips.reduce((s, c) => s + c.durationSec, 0);
export function splitClip(clips: TimelineClipItem[], index: number, offset: number, id: string) {
  const c = clips[index];
  const first = Math.round(offset * 1000) / 1000;
  if (!c || !Number.isFinite(first) || first < 0.1 || c.durationSec - first < 0.09999)
    throw Error('将播放头移到片段中间，两段至少各留 0.1 秒。');
  const rest = Math.round((c.durationSec - first) * 1000) / 1000;
  return [
    ...clips.slice(0, index),
    { ...c, durationSec: first },
    {
      ...c,
      id,
      sourceNodeId: c.sourceNodeId || c.id,
      startSec: Math.round(((c.startSec || 0) + first) * 1000) / 1000,
      durationSec: rest,
    },
    ...clips.slice(index + 1),
  ];
}
export function moveClip(clips: TimelineClipItem[], from: number, target: number) {
  if (from < 0 || target < 0 || from >= clips.length || target >= clips.length) return clips;
  const temp = [...clips];
  temp.splice(target, 0, ...temp.splice(from, 1));
  return temp;
}
export function locateTime(clips: TimelineClipItem[], position: number) {
  let start = 0;
  for (const [i, c] of clips.entries()) {
    if (position < start + c.durationSec || i === clips.length - 1)
      return { index: i, offset: Math.max(0, Math.min(position - start, c.durationSec)), start };
    start += c.durationSec;
  }
  return { index: 0, offset: 0, start: 0 };
}

export function gainForSound(value?: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.32;
}
export function updateClip(
  clips: TimelineClipItem[],
  index: number,
  edit: Partial<Pick<TimelineClipItem, 'durationSec' | 'startSec' | 'fit'>>,
  sourceDuration?: number
) {
  const c = clips[index];
  if (!c) throw Error('请选择片段。');
  const next = { ...c, ...edit };
  const entry = Number((next.startSec ?? 0).toFixed(3));
  const duration = Number(next.durationSec.toFixed(3));
  if (!Number.isFinite(duration) || duration < 0.1) throw Error('片段至少保留 0.1 秒。');
  if (!Number.isFinite(entry) || entry < 0) throw Error('入点不能早于素材开头。');
  const limit =
    typeof sourceDuration === 'number' && Number.isFinite(sourceDuration) && sourceDuration > 0
      ? sourceDuration
      : undefined;
  if (limit !== undefined && entry > limit - 0.1 + 0.001)
    throw Error('该视频长 ' + limit.toFixed(2) + ' 秒，请选更早的入点。');
  if (limit !== undefined && entry + duration > limit + 0.04 && edit.durationSec !== undefined)
    throw Error('从该入点开始可用 ' + (limit - entry).toFixed(2) + ' 秒。');
  next.startSec = entry;
  next.durationSec =
    limit === undefined ? duration : Math.min(duration, Math.round((limit - entry) * 1000) / 1000);
  return clips.map((item, i) => (i === index ? next : item));
}

// Keep exact half-frame ties on the later frame (0.58 * 25 is 14.499999999999998 in JS).
// Restrict correction to a few floating-point units and never more than 1e-7 of a frame.
export function nearestFrameTick(seconds: number, fps = 25) {
  const frames = seconds * fps;
  const half = Math.floor(frames) + 0.5;
  const tolerance = Math.min(1e-7, 4 * Number.EPSILON * Math.max(1, Math.abs(frames)));
  return Math.round(Math.abs(frames - half) <= tolerance ? half : frames);
}

// Sum original durations with compensation, then round cumulative boundaries. In particular,
// never quantize imported sub-millisecond lengths independently or truncate them to milliseconds.
export function renderDurations(clips: TimelineClipItem[], fps = 25) {
  let elapsed = 0, correction = 0, tick = 0;
  return clips.map((c) => {
    const delta = c.durationSec - correction;
    const sum = elapsed + delta;
    correction = (sum - elapsed) - delta;
    elapsed = sum;
    const end = nearestFrameTick(elapsed, fps);
    if (!Number.isFinite(end) || end <= tick) throw Error('时间线有片段不足一帧，请检查时长。');
    const seconds = (end - tick) / fps;
    tick = end;
    return seconds;
  });
}
