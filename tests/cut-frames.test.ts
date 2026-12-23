import { describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { promisify } from 'node:util';
import type { CanvasFlowNode, TimelineClipItem as Clip } from '../src/shared/canvas-types';
import { moveClip, renderDurations } from '../src/shared/delivery';
import { countOpen, describeReel, readReview, resolveComment, type ReviewSheet } from '../src/shared/review';
import {
  canDivide, clockFrame, divideAt, frameIn, frameSeconds, measureCut, pointerFrame,
  rulerTicks, sameCut, shotAt, trimByFrames,
} from '../src/renderer/components/cutFrames';
import { addCutNote, collectMarkers, isLocalSheet } from '../src/renderer/components/cutNotes';

const list = (...duration: number[]): Clip[] => duration.map((durationSec, index) => ({
  id: 'take-' + index, sourceNodeId: 'source-' + index, title: '镜头 ' + (index + 1), durationSec,
}));
const reelFor = (clips: Clip[]) => describeReel({ clips, project: '虚构练习项目', aspectRatio: '16:9', nodes: [] as CanvasFlowNode[] });

describe('the editing ruler matches the export clock', () => {
  it('maps cumulative boundaries without changing a legacy fractional timeline', () => {
    const clips = list(...Array.from({ length: 100 }, () => 1.017));
    const before = JSON.stringify(clips);
    const scale = measureCut(clips);
    expect(scale.spans.map((p) => p.length / 25)).toEqual(renderDurations(clips));
    expect(scale.length).toBe(2543);
    expect(scale.spans.map((s) => s.length)).toContain(26);
    expect(JSON.stringify(clips)).toBe(before);
    for (const [i, span] of scale.spans.entries()) {
      expect(shotAt(scale, span.from)).toBe(i);
      expect(shotAt(scale, span.to - 1)).toBe(i);
      expect(shotAt(scale, span.to)).toBe(Math.min(i + 1, clips.length - 1));
    }
  });
  it('rounds exact decimal ties up without rounding nearby non-ties', () => {
    expect(frameSeconds(.58)).toBe(.6);
    expect(frameSeconds(1.14)).toBe(1.16);
    expect(frameSeconds(.58 - 1e-10)).toBe(.56);
    expect(frameSeconds(.58 + 1e-10)).toBe(.6);
    expect(renderDurations(list(.58, .58, .58, .58))).toEqual([.6, .56, .6, .56]);
    expect(renderDurations(list(.58 - 1e-10))).toEqual([.56]);
  });
  it('matches an integer microsecond reference for long cuts across multiple frame rates', () => {
    const micros = Array.from({ length: 1500 }, (_, i) => [1017000, 525250, 504750, 580000, 100000, 1140000, 220000][i % 7]);
    const clips = list(...micros.map((n) => n / 1e6));
    for (const fps of [24, 25, 30, 50]) {
      let ticks = 0, elapsed = 0;
      const mismatches: number[] = [];
      renderDurations(clips, fps).forEach((seconds, i) => {
        elapsed += micros[i];
        ticks += Math.round(seconds * fps);
        if (ticks !== Math.floor((elapsed * fps + 500000) / 1e6)) mismatches.push(i);
      });
      expect(mismatches).toEqual([]);
    }
  });
  it('preserves every existing whole-frame duration and rejects a sub-frame clip', () => {
    const clips = list(...Array.from({ length: 1500 }, (_, i) => (3 + i * 13 % 232) / 25));
    expect(renderDurations(clips)).toEqual(clips.map((c) => c.durationSec));
    expect(() => renderDurations(list(.001))).toThrow('不足一帧');
  });
  it('never loses one frame at a minute boundary or the final frame', () => {
    expect(clockFrame(1499)).toBe('00:59.96');
    expect(clockFrame(1500)).toBe('01:00.00');
    expect(clockFrame(0)).toBe('00:00.00');
    expect(frameSeconds(.1)).toBe(.12);
    expect(frameIn({ from: 4, to: 10, length: 6 }, 10)).toBe(9);
    expect(measureCut([])).toEqual({ spans: [], length: 0 });
  });
  it('snaps the ruler to a nearby edit while retaining direct one-frame access', () => {
    const scale = measureCut(list(1, 2));
    expect(pointerFrame(22.8, scale, 1, true)).toBe(25);
    expect(pointerFrame(22.8, scale, 1, false)).toBe(23);
    expect(pointerFrame(22.8, scale, 4, true)).toBe(23);
    expect(pointerFrame(1000, scale, 1, false)).toBe(75);
    expect(pointerFrame(-2, scale, 1, false)).toBe(0);
  });
  it('bounds ruler tick rendering to the visible window', () => {
    const ticks = rulerTicks(180000, 800000, 9999, 1200);
    expect(ticks.length).toBeLessThan(210);
    expect(ticks[0].frame).toBeGreaterThan(1800);
    expect(ticks.some(t => t.label)).toBe(true);
    expect(rulerTicks(0, 1200, 0, 100)).toHaveLength(0);
  });
});

describe('split and edge editing', () => {
  it('splits at the displayed frame and retains the same source and total runtime', () => {
    const clips = list(1.017, 2.18, 1.22);
    clips[1].startSec = .8;
    const scale = measureCut(clips);
    const next = divideAt(clips, scale, scale.spans[1].from + 15, 'part2');
    expect(next[2]).toMatchObject({ id: 'part2', sourceNodeId: 'source-1', startSec: 1.4, durationSec: 1.58 });
    expect(measureCut(next).length).toBe(scale.length);
    expect(sameCut(next, 2)).toBe(true);
    expect(sameCut(next, 1)).toBe(false);
  });
  it('blocks too-short split and prevents a cross-clip edit at the last frame', () => {
    const clips = list(.2, .4);
    const scale = measureCut(clips);
    expect(canDivide(clips[0], scale.spans[0], 2)).toBe(false);
    expect(() => divideAt(clips, scale, scale.length, 'no')).toThrow();
    expect(() => divideAt(clips, scale, 5, 'no')).toThrow();
  });
  it('rolls a shared edit in both directions as one transaction', () => {
    const original = list(4.24);
    original[0].startSec = .4;
    const clips = divideAt(original, measureCut(original), 50, 'second');
    const first = trimByFrames(clips, 0, 'out', 5);
    const second = trimByFrames(clips, 1, 'in', 5);
    expect(first.clips).toEqual(second.clips);
    expect(first.clips[0].durationSec).toBe(2.2);
    expect(first.clips[1]).toMatchObject({ startSec: 2.6, durationSec: 2.04 });
    expect(first.frame).toBe(54);
    expect(second.frame).toBe(55);
    expect(measureCut(first.clips).length).toBe(106);
    expect(clips[0].durationSec).toBe(2);
    const left = trimByFrames(clips, 0, 'out', -999);
    const right = trimByFrames(clips, 1, 'in', 999);
    expect(left.clips[0].durationSec).toBe(.12);
    expect(right.clips[1].durationSec).toBe(.12);
  });
  it('keeps independent source edits in range and does not move other sources', () => {
    const clips = list(2, 3);
    clips[0].startSec = .8;
    const out = trimByFrames(clips, 0, 'out', 99, 3.42);
    expect(out.linked).toBe(false);
    expect(out.clips[0].durationSec).toBe(2.6);
    expect(out.clips[1]).toBe(clips[1]);
    const entry = trimByFrames(clips, 0, 'in', -50);
    expect(entry.clips[0]).toMatchObject({ startSec: 0, durationSec: 2.8 });
    expect(trimByFrames(clips, 0, 'out', 0).clips).toBe(clips);
  });
  it('keeps count and frame sums for repeated drag cycles', () => {
    const [one] = list(7.6);
    let clips = divideAt([one], measureCut([one]), 92, 'extra');
    for (let i = 0; i < 250; i++) {
      clips = trimByFrames(clips, i % 2, i % 2 ? 'in' : 'out', (i * 31) % 23 - 11).clips;
      expect(measureCut(clips).length).toBe(190);
      expect(clips.every((c) => c.durationSec >= .1)).toBe(true);
      expect(sameCut(clips, 1)).toBe(true);
    }
  });
});

describe('project-local comments and imported feedback', () => {
  it('collects notes with project-compatible clip identities and separates imported copies', async () => {
    const clips = list(2, 3);
    const reel = await reelFor(clips), scale = measureCut(clips);
    const own = addCutNote([], reel, scale, 61, '  下一镜推近  ');
    expect(isLocalSheet(own[0])).toBe(true);
    expect(own[0].shots[1].notes[0]).toEqual({ at: .44, note: '下一镜推近' });
    const imported = readReview(JSON.stringify(own[0]), reel);
    expect(isLocalSheet(imported)).toBe(false);
    const both = addCutNote([imported], reel, scale, 0, '轻声入场');
    expect(both).toHaveLength(2);
    expect(both[1]).toBe(imported);
  });
  it('groups comments, locates after reorder and excludes resolved pins', async () => {
    const clips = list(2, 3);
    const reel = await reelFor(clips), scale = measureCut(clips);
    let own = addCutNote([], reel, scale, 61, '手部特写');
    own = addCutNote(own, reel, scale, 125, '片尾');
    expect(own).toHaveLength(1);
    expect(countOpen(own)).toBe(2);
    const order = moveClip(clips, 1, 0), nextReel = await reelFor(order);
    expect(collectMarkers(own, nextReel, measureCut(order)).map((p) => p.frame)).toEqual([11, 74]);
    const done = resolveComment(own[0], reel.shots[1].key, 0);
    expect(collectMarkers([done], reel, scale).map((p) => p.frame)).toEqual([124]);
  });
  it('keeps old feedback after an edit and cannot pin to a removed clip', async () => {
    const clips = list(2, 3), reel = await reelFor(clips);
    const own = addCutNote([], reel, measureCut(clips), 42, '收尾过长');
    const next = list(1, 3), revised = await reelFor(next);
    const markers = collectMarkers(own, revised, measureCut(next));
    expect(markers[0]).toMatchObject({ frame: 24, changed: true });
    expect(addCutNote(own, revised, measureCut(next), 0, '版本二')).toHaveLength(2);
    expect(collectMarkers(own, await reelFor([clips[1]]), measureCut([clips[1]]))).toHaveLength(0);
  });
  it('enforces the existing note and sheet limits', async () => {
    const clips = list(3), reel = await reelFor(clips), scale = measureCut(clips);
    expect(() => addCutNote([], reel, scale, 0, '   ')).toThrow();
    expect(() => addCutNote([], reel, scale, 0, 'x'.repeat(601))).toThrow();
    let own: ReviewSheet[] = [];
    for (let i = 0; i < 50; i++) own = addCutNote(own, reel, scale, i, '批注');
    expect(() => addCutNote(own, reel, scale, 0, '第 51 条')).toThrow();
    const imported = readReview(JSON.stringify(own[0]), reel);
    expect(() => addCutNote(Array(30).fill(imported), reel, scale, 0, '第 31 份')).toThrow();
  });
});

it.runIf(process.env.ZY_TEST_FFMPEG === '1')('encodes 15 frames for a 0.58 second source at 25 fps', async () => {
  const { ff, findLocalTool, renderClip } = await import('@main/services/local-edit');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-tick-'));
  const source = path.join(dir, 'sample.png'), output = path.join(dir, 'segment.mov');
  try {
    await ff(['-f', 'lavfi', '-i', 'color=c=navy:s=160x90', '-frames:v', '1', source]);
    const duration = renderDurations(list(.58))[0];
    await renderClip(source, 0, duration, output, '16:9', true, new AbortController().signal);
    const result = await promisify(execFile)(await findLocalTool('ffprobe'), [
      '-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames',
      '-of', 'default=nokey=1:noprint_wrappers=1', output,
    ], { windowsHide: true, timeout: 20000 });
    expect(Number(result.stdout.trim())).toBe(15);
    expect(measureCut(list(.58)).length).toBe(15);
  } finally {
    await fs.rm(source, { force: true });
    await fs.rm(output, { force: true });
    await fs.rmdir(dir);
  }
}, 30000);
