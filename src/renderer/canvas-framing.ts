export type Camera = { x: number; y: number; zoom: number };
type Box = { x: number; y: number; width: number; height: number };
type Area = { width: number; height: number };
export type Reframe = { start: Camera; stage: Area; target: Camera };
const close = (a: Camera, b: Camera) =>
  Math.abs(a.x - b.x) < 1.5 && Math.abs(a.y - b.y) < 1.5 && Math.abs(a.zoom - b.zoom) < 0.001;

/** Keep a complete overview in frame when the right hand panel takes some space.
 * A user's close-up, a moved camera or an unloaded workspace is always left alone.
 * Resize drags are measured from the original camera to avoid cumulative rounding.
 */
export function reframeOverview(
  current: Camera,
  area: Area,
  previous: Area,
  bounds: Box,
  last?: Reframe
): Reframe | undefined {
  if (
    ![
      current.x,
      current.y,
      current.zoom,
      area.width,
      area.height,
      previous.width,
      previous.height,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
    ].every(Number.isFinite)
  )
    return;
  if (
    previous.width < 240 ||
    previous.height < 200 ||
    area.width < 240 ||
    area.height < 200 ||
    current.zoom <= 0 ||
    bounds.width <= 0 ||
    bounds.height <= 0
  )
    return;
  if (last && !close(current, last.target)) return;
  const start = last?.start || current;
  const stage = last?.stage || previous;
  const left = bounds.x * start.zoom + start.x,
    top = bounds.y * start.zoom + start.y;
  const right = left + bounds.width * start.zoom,
    bottom = top + bounds.height * start.zoom;
  if (left < -2 || top < -2 || right > stage.width + 2 || bottom > stage.height + 2) return;
  if (right <= area.width - 13 && bottom <= area.height - 16)
    return last ? { start, stage, target: start } : undefined;
  const zoom = Math.min(start.zoom, (area.width - 68) / bounds.width, (area.height - 142) / bounds.height);
  if (zoom < 0.15) return;
  const marginX = (area.width - bounds.width * zoom) / 2;
  const marginY = 82 + (area.height - 142 - bounds.height * zoom) / 2;
  // Only take up the space the overview needs, leaving room for headings and controls.
  return { start, stage, target: { x: marginX - bounds.x * zoom, y: marginY - bounds.y * zoom, zoom } };
}
