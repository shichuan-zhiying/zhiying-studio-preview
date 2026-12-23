import { test, expect } from 'vitest';
import {
  describeReel,
  readReview,
  reviewRows,
  resolveComment,
  countOpen,
  feedbackKey,
  type ReviewSetup,
} from '@shared/review';
import type { CanvasFlowNode } from '@shared/canvas-types';
import { gainForSound, moveClip, toClip, updateClip } from '@shared/delivery';

const sample = ['信封', '灯塔', '来信'].map((title, i): CanvasFlowNode => ({
  id: 'shot-' + i,
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: {
    kind: 'video_gen',
    status: 'done',
    prompt: '内部提示词',
    title,
    durationSec: 5,
    mediaRel: '视频/' + title + '.mp4',
  },
}));
const scene: ReviewSetup = { project: '夜班', aspectRatio: '9:16', nodes: sample, clips: sample.map(toClip) };
const fixture = async () => {
  const reel = await describeReel(scene);
  return {
    kind: 'zhiying-review',
    version: 1,
    token: '1'.repeat(32),
    reviewer: '谢导',
    sent: '2026-12-18T13:58:00Z',
    projectHash: reel.projectHash,
    shots: reel.shots.map((s, i) => ({
      ...s,
      accepted: i === 0,
      notes:
        i === 1
          ? [
              { at: 1.28, note: '多留半秒。' },
              { at: 2, note: '台词稍快。' },
            ]
          : [],
    })),
  };
};
test('换序后仍按镜头跳转，保留同一段的多个标记', async () => {
  const value = await fixture();
  const next = await describeReel({ ...scene, clips: moveClip(scene.clips, 1, 2) });
  const sheet = readReview(JSON.stringify(value), next);
  const rows = reviewRows(sheet, next);
  expect(rows[1].clip?.ordinal).toBe(3);
  expect(rows[1].changed).toBe(false);
  expect(rows[1].jump(rows[1].notes[0].at)).toBeCloseTo(11.28);
  expect(countOpen([sheet])).toBe(2);
  const resolved = resolveComment(sheet, rows[1].key, 0);
  expect(countOpen([resolved])).toBe(1);
  expect(feedbackKey(resolved)).toEqual(feedbackKey(sheet));
  expect(countOpen([sheet])).toBe(2);
});
test('换素材、调时长、移除都能识别，定位不会串到下一段', async () => {
  const value = await fixture();
  const nodes = structuredClone(scene.nodes);
  nodes[0].data.mediaRel = '视频/替换.mp4';
  const next = await describeReel({
    ...scene,
    nodes,
    clips: updateClip(scene.clips, 1, { durationSec: 1 }).slice(0, 2),
  });
  const rows = reviewRows(readReview(JSON.stringify(value), next), next);
  expect(rows[0].changed).toBe(true);
  expect(rows[1].changed).toBe(true);
  expect(rows[1].jump(2)).toBeLessThan(6);
  expect(rows[2].clip).toBeUndefined();
  expect(rows[2].jump()).toBeUndefined();
});
test('不把另一个项目、其他时间线或重复镜头的反馈套在当前版本', async () => {
  const src = await fixture(),
    reel = await describeReel(scene),
    text = JSON.stringify(src);
  const next = await describeReel({ ...scene, project: '无关项目' });
  expect(() => readReview(text, next)).toThrow(/另一个项目/);
  expect(() => readReview(text, { ...reel, shots: [] })).toThrow(/当前时间线/);
  expect(() => readReview('{', reel)).toThrow(/JSON/);
  src.shots[1].key = src.shots[0].key;
  expect(() => readReview(JSON.stringify(src), reel)).toThrow(/重复/);
});
test('反馈只包含片段指纹、相对位置与意见，忽略外来处理状态', async () => {
  const src = await fixture(),
    reel = await describeReel(scene);
  expect(JSON.stringify(reel)).not.toMatch(/夜班|信封|内部提示词|\.mp4/);
  Object.assign(src.shots[1].notes[1], { resolved: true, editor: 'external', path: 'unknown' });
  const restored = readReview(JSON.stringify(src), reel);
  expect(restored.shots[1].notes[1]).toEqual({ at: 2, note: '台词稍快。' });
  src.shots[1].notes[0].at = 500;
  expect(() => readReview(JSON.stringify(src), reel)).toThrow(/时间和文字/);
});
test('改变入点保留可用时长，不能越过素材结尾', () => {
  const updated = updateClip(scene.clips, 1, { startSec: 2.5 }, 5);
  expect(updated[1].durationSec).toBe(2.5);
  expect(scene.clips[1].durationSec).toBe(5);
  expect(() => updateClip(updated, 1, { durationSec: 3 }, 5)).toThrow(/可用/);
  expect(() => updateClip(updated, 1, { startSec: 5 }, 5)).toThrow(/更早/);
  expect(() => updateClip(updated, 0, { durationSec: 0.05 })).toThrow(/至少/);
  expect(() => updateClip(updated, 0, { startSec: -1 })).toThrow(/开头/);
  expect(updateClip(scene.clips, 0, { fit: 'cover' })[0].fit).toBe('cover');
});
test('预览和导出都把声音调节在有效区间', () => {
  expect([-2, 0, 0.39, 5, NaN, undefined].map(gainForSound)).toEqual([0, 0, 0.39, 1, 0.32, 0.32]);
});
