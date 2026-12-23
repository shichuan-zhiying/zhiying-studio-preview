import type { TimelineClipItem as Clip } from '@shared/canvas-types';
import { nearestFrameTick, renderDurations, splitClip, updateClip } from '@shared/delivery';

export const FPS = 25;
export const frameTime = (frame: number) => frame / FPS;
export const nearestFrame = (seconds: number) => nearestFrameTick(seconds, FPS);
export const frameSeconds = (seconds: number) => frameTime(nearestFrame(seconds));
export const bound = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const ms = (value: number) => Math.round(value * 1000) / 1000;
const source = (clip: Clip) => clip.sourceNodeId || clip.id;

export function clockFrame(frame: number, full = true) {
  const ticks = Math.max(0, Math.round(frame));
  const whole = Math.floor(ticks / FPS);
  return (
    String(Math.floor(whole / 60)).padStart(2, '0') +
    ':' +
    String(whole % 60).padStart(2, '0') +
    (full ? '.' + String((ticks % FPS) * 4).padStart(2, '0') : '')
  );
}

export type FrameSpan = { from: number; to: number; length: number };
export type CutScale = { spans: FrameSpan[]; length: number };

// The renderer owns quantization. Avoid per-shot rounding and keep existing clip metadata untouched.
export function measureCut(clips: Clip[]): CutScale {
  let length = 0;
  const spans = renderDurations(clips, FPS).map((seconds) => {
    const from = length;
    length += nearestFrame(seconds);
    return { from, to: length, length: length - from };
  });
  return { spans, length };
}

export function shotAt(scale: CutScale, frame: number) {
  let i = 0,
    j = scale.spans.length - 1;
  while (i < j) {
    const mid = (i + j) >> 1;
    if (scale.spans[mid].to <= frame) i = mid + 1;
    else j = mid;
  }
  return i;
}

export function frameIn(span: FrameSpan, seconds = 0) {
  return bound(span.from + nearestFrame(seconds), span.from, span.to - 1);
}

export function canDivide(clip: Clip | undefined, span: FrameSpan | undefined, frame: number) {
  if (!clip || !span) return false;
  const first = frameTime(frame - span.from);
  return first >= 0.1 && ms(clip.durationSec - first) >= 0.1 && frame < span.to;
}

export function divideAt(clips: Clip[], scale: CutScale, frame: number, id: string) {
  const i = shotAt(scale, frame);
  if (!canDivide(clips[i], scale.spans[i], frame)) throw Error('将播放头移到片段中间，两侧至少各留 0.1 秒。');
  const next = splitClip(clips, i, frameTime(frame - scale.spans[i].from), id);
  // Older high-precision source lengths must not silently gain a frame during a millisecond split.
  const after = measureCut(next);
  if (after.length !== scale.length || after.spans[i].to !== frame)
    throw Error('此处恰好落在半帧边界，请将播放头移一帧再分割。');
  return next;
}

export type TrimSide = 'in' | 'out';
export type EdgeEdit = {
  clips: Clip[];
  frame: number;
  delta: number;
  linked: boolean;
  index: number;
  side: TrimSide;
};

export function sameCut(clips: Clip[], boundary: number) {
  const left = clips[boundary - 1],
    right = clips[boundary];
  return (
    !!left &&
    !!right &&
    source(left) === source(right) &&
    Math.abs(ms((left.startSec || 0) + left.durationSec) - (right.startSec || 0)) < 0.0005
  );
}

// Trim a single source, or roll a shared split. Store just one patch on pointer-up.
export function trimByFrames(
  clips: Clip[],
  index: number,
  side: TrimSide,
  requested: number,
  limit?: number
): EdgeEdit {
  const clip = clips[index];
  if (!clip || !Number.isFinite(requested)) throw Error('请选择要微调的片段。');
  const boundary = side === 'in' ? index : index + 1;
  const linked = sameCut(clips, boundary);
  const remaining = (c: Clip) => Math.max(0, Math.floor((c.durationSec - 0.1) * FPS + 1e-6));
  const start = clip.startSec || 0;
  let delta: number, next: Clip[];
  if (linked) {
    const left = clips[boundary - 1],
      right = clips[boundary];
    delta = bound(Math.round(requested), -remaining(left), remaining(right));
    const dt = frameTime(delta);
    next = [...clips];
    next[boundary - 1] = { ...left, durationSec: ms(left.durationSec + dt) };
    next[boundary] = {
      ...right,
      startSec: ms((right.startSec || 0) + dt),
      durationSec: ms(right.durationSec - dt),
    };
  } else if (side === 'in') {
    delta = bound(Math.round(requested), -Math.floor(start * FPS + 1e-6), remaining(clip));
    const dt = frameTime(delta);
    next = updateClip(clips, index, { startSec: ms(start + dt), durationSec: ms(clip.durationSec - dt) });
  } else {
    const room =
      limit && limit > 0
        ? Math.max(0, Math.floor((limit - start - clip.durationSec) * FPS + 1e-6))
        : Infinity;
    delta = bound(Math.round(requested), -remaining(clip), room);
    next = updateClip(clips, index, { durationSec: ms(clip.durationSec + frameTime(delta)) });
  }
  if (!delta) next = clips;
  const scale = measureCut(next);
  if (linked && scale.length !== measureCut(clips).length)
    throw Error('剪切点过于接近半帧边界，请移动一帧再试。');
  const part = scale.spans[index];
  return { clips: next, frame: side === 'in' ? part.from : part.to - 1, delta, linked, index, side };
}

// Work in frames even at high zoom. Magnetism is only used on the ruler, never on the clip itself.
export function pointerFrame(raw: number, scale: CutScale, pxPerFrame: number, magnet: boolean) {
  const frame = bound(Math.round(raw), 0, scale.length);
  const part = scale.spans[shotAt(scale, frame)];
  if (!magnet || !part || pxPerFrame <= 0) return frame;
  const edge = Math.abs(raw - part.from) < Math.abs(raw - part.to) ? part.from : part.to;
  return Math.abs(edge - raw) * pxPerFrame < 4 && Math.abs(edge - raw) <= 4 ? edge : frame;
}

export function rulerTicks(length: number, pixels: number, scrollLeft: number, viewport: number) {
  if (!length || !pixels) return [];
  const px = pixels / length;
  const major =
    [1, 5, 10, 25, 50, 125, 250, 375, 750, 1500, 3000, 7500, 15000, 30000, 90000].find((v) => v * px >= 62) ||
    Math.ceil(70 / px / FPS) * FPS;
  const step =
    [1, 2, 5, 10]
      .map((d) => major / d)
      .filter((s) => Number.isInteger(s) && s * px >= 7)
      .at(-1) || major;
  const first = Math.max(0, Math.floor((scrollLeft - 70) / (step * px)) * step);
  const end = Math.min(length, (scrollLeft + viewport + 70) / px);
  const ticks: { frame: number; label: string }[] = [];
  for (let f = first; f <= end; f += step) {
    ticks.push({ frame: f, label: f % major === 0 ? clockFrame(f, major < FPS) : '' });
  }
  return ticks;
}
