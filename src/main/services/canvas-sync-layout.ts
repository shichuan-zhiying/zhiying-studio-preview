import { estimateNodeBoxSize, isAutoImageZoneKind } from '@shared/canvas-dag';
import type { CanvasFlowNode } from '@shared/canvas-types';

type Point = CanvasFlowNode['position'];
type Rect = Point & { width: number; height: number };
const columnGap = 54;
const rowGap = 56;
const laneGap = 158; // 34 px of padding on either side of the subzones, plus an open aisle.

function bounds(node: CanvasFlowNode): Rect {
  const size = estimateNodeBoxSize(node);
  const { kind, mediaWidth: w, mediaHeight: h, previewImageUrl } = node.data;
  // StudioCanvasNode adapts photos to the file's real proportions after loading.
  // Reserve its upper bounds until the first measurement comes back from the renderer.
  if (isAutoImageZoneKind(kind) && (previewImageUrl || (w && h))) {
    const ratio = w && h && w > 0 && h > 0 ? w / h : 0;
    const width = !ratio || ratio > 340 / 120 ? 420 : ratio >= 1.15 ? 340 : 248;
    const height = !ratio || ratio < 160 / 360 ? 420 : ratio <= 0.85 ? 360 : ratio < 1.15 ? 292 : 234;
    size.width = Math.max(width, size.width);
    size.height = Math.max(height + 28, size.height);
  }
  if (kind === 'audio_voice' && !node.data.previewAudioUrl) size.height = Math.max(276, size.height);
  return { ...node.position, ...size };
}

const isPicture = (n: CanvasFlowNode) => /^(sync_img_|real_img_)\d+$/.test(n.id);
const isShot = (n: CanvasFlowNode) => /^sync_vid_\d+$/.test(n.id);
const ordered = (a: Point, b: Point) => a.x - b.x || a.y - b.y;

/**
 * The standard layout gives new nodes their preferred coordinates. Existing cards, including
 * user-created editors, pending work and detached cards, are obstacles, never movable items.
 * Return nodes in document order so timeline order is independent of physical placement.
 */
export function placeNewWorkflowNodes(
  nodes: CanvasFlowNode[],
  existing: ReadonlyMap<string, CanvasFlowNode>
): void {
  const leftmost = (list: CanvasFlowNode[]) => list.reduce((x, n) => Math.min(x, n.position.x), Infinity);
  const firstShotColumn = leftmost(nodes.filter((n) => isShot(n) && !n.data.detached));
  const fresh: CanvasFlowNode[] = [],
    fixed: CanvasFlowNode[] = [];
  for (const n of nodes) {
    const point = existing.get(n.id)?.position;
    if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
      n.position = point;
      fixed.push(n);
    } else fresh.push(n);
  }
  if (!fresh.length) return;
  const occupied = fixed.map(bounds).sort((a, b) => a.y - b.y);
  const oldShots = fixed.filter((n) => isShot(n) && !n.data.detached);
  const oldPictures = fixed.filter(isPicture);
  const imageLimit = leftmost(oldShots) - laneGap;
  const pictures = fresh.filter(isPicture).sort((a, b) => ordered(a.position, b.position));
  const shots = fresh.filter(isShot).sort((a, b) => ordered(a.position, b.position));

  // A single top-to-bottom pass finds a free vertical interval. A tall obstacle can span
  // several ordinary rows, and a custom editor can straddle two columns.
  function freeY(x: number, start: number, box: Rect) {
    let y = start;
    for (const other of occupied) {
      if (other.y >= y + box.height + 32) break;
      if (x + box.width + 32 <= other.x || x >= other.x + other.width + 32) continue;
      if (y < other.y + other.height + 32) y = other.y + other.height + rowGap;
    }
    return y;
  }
  function place(node: CanvasFlowNode, columns: number[], top: number) {
    const box = bounds(node);
    let x = columns[0],
      y = freeY(x, top, box);
    for (const candidate of columns.slice(1)) {
      const trial = freeY(candidate, top, box);
      if (trial < y) {
        x = candidate;
        y = trial;
      }
    }
    node.position = { x, y };
    const next = occupied.findIndex((b) => b.y > y);
    occupied.splice(next < 0 ? occupied.length : next, 0, { ...box, x, y });
  }
  for (const node of fresh) {
    if (!isPicture(node) && !isShot(node)) place(node, [node.position.x], node.position.y);
  }

  // Widen new columns for photos whose intrinsic proportions differ from the project format.
  // If existing videos block expansion to the right, continue below the picture columns.
  let lastX = -Infinity,
    right = -Infinity,
    column = -Infinity;
  const overflow: CanvasFlowNode[] = [];
  for (const node of pictures) {
    const { x, y, width } = bounds(node);
    if (x !== lastX) {
      column = Math.max(x, right + columnGap);
      lastX = x;
    }
    right = Math.max(right, column + width);
    if (column + width > imageLimit) overflow.push(node);
    else place(node, [column], y);
  }
  if (overflow.length) {
    const stride = overflow.reduce((w, n) => Math.max(w, bounds(n).width), 0) + columnGap;
    const edges = [...oldPictures, ...pictures.filter((n) => !overflow.includes(n))];
    const rightEdge = imageLimit + columnGap;
    const origin = edges.length ? leftmost(edges) : rightEdge - Math.ceil(overflow.length / 4) * stride;
    const count = Math.max(1, Math.min(overflow.length, Math.round((rightEdge - origin) / stride)));
    const start = Math.min(origin, rightEdge - count * stride);
    const columns = Array.from({ length: count }, (_, index) => start + index * stride);
    for (const node of overflow) place(node, columns, 120);
  }

  // Keep the old video columns as the origin. A growing image list must not send new
  // videos several empty columns to the right of their siblings.
  if (!shots.length) return;
  const imageRight = [...oldPictures, ...pictures].reduce((x, n) => {
    const b = bounds(n);
    return Math.max(x, b.x + b.width);
  }, -Infinity);
  const originX = oldShots.length ? leftmost(oldShots) : Math.max(firstShotColumn, imageRight + 188);
  for (const n of shots) place(n, [originX + (n.position.x - firstShotColumn)], n.position.y);
}
