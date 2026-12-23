import { it, expect, describe } from 'vitest';
import { reframeOverview as fit } from '@renderer/canvas-framing';
const full = { width: 1400, height: 820 };
const panel = { width: 930, height: 820 };
const original = { x: 64, y: 95, zoom: 0.8 };
const bounds = { x: -10, y: 0, width: 1580, height: 800 };
describe('resize a canvas overview', () => {
  it('keeps the cards visible without moving the cards themselves', () => {
    const next = fit(original, panel, full, bounds)!;
    expect(next.target.zoom).toBeLessThan(original.zoom);
    expect(next.target.x + bounds.x * next.target.zoom).toBeCloseTo(34);
    expect(next.target.x + (bounds.width + bounds.x) * next.target.zoom).toBeCloseTo(panel.width - 34);
    expect(next.target.y).toBeGreaterThanOrEqual(82);
    expect(next.target.y + bounds.height * next.target.zoom).toBeLessThanOrEqual(panel.height - 60);
  });
  it('restores the exact camera after several intermediate sizes', () => {
    let value = fit(original, panel, full, bounds)!;
    let prev = panel;
    for (let width = 900; width < 1190; width += 10) {
      const next = { ...panel, width };
      value = fit(value.target, next, prev, bounds, value)!;
      expect(value.start).toEqual(original);
      prev = next;
    }
    expect(fit(value.target, full, prev, bounds, value)?.target).toEqual(original);
  });
  it('leaves a deliberate close-up, a view that fits and a hand-adjusted camera alone', () => {
    expect(fit({ ...original, zoom: 1.4 }, panel, full, bounds)).toBeUndefined();
    expect(fit({ ...original, x: -50 }, panel, full, bounds)).toBeUndefined();
    expect(fit({ ...original, zoom: 0.35 }, panel, full, bounds)).toBeUndefined();
    const last = fit(original, panel, full, bounds)!;
    expect(fit({ ...last.target, x: last.target.x + 50 }, full, panel, bounds, last)).toBeUndefined();
  });
  it('ignores hidden, unmeasured or impossible sizes', () => {
    expect(fit(original, { width: 0, height: 0 }, full, bounds)).toBeUndefined();
    expect(fit(original, panel, full, { ...bounds, width: Infinity })).toBeUndefined();
    expect(fit({ ...original, zoom: 0.16 }, { width: 270, height: 640 }, full, bounds)).toBeUndefined();
  });
});
