/**
 * Local layout in graph coordinates. A short direct connection stays a cubic.
 * When it would cut through another card, try a rounded detour in a free gutter.
 * This never changes the board data, port identity or the position of a node.
 */
export type NodeBounds = { id: string; left: number; top: number; right: number; bottom: number };
type Pt = [number, number];
export type Trace = { d: string; labelX: number; labelY: number; detour: boolean };
export function measureCards(
  nodes: Array<{
    id: string;
    position: { x: number; y: number };
    measured?: { height?: number; width?: number };
    width?: number;
    height?: number;
  }>
): NodeBounds[] {
  const boxes: NodeBounds[] = [];
  for (const n of nodes) {
    const w = n.measured?.width ?? n.width,
      h = n.measured?.height ?? n.height;
    if (!w || !h) continue;
    const { x, y } = n.position;
    boxes.push({ id: n.id, left: x - 9, top: y - 33, right: x + w + 9, bottom: y + h + 11 });
  }
  return boxes;
}
const insideSegment = (a: Pt, b: Pt, r: NodeBounds) => {
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 2; i++) {
    const origin = a[i],
      speed = b[i] - origin,
      l = i ? r.top : r.left,
      h = i ? r.bottom : r.right;
    if (!speed) {
      if (origin <= l || origin >= h) return false;
      continue;
    }
    const u = (l - origin) / speed,
      v = (h - origin) / speed;
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
    if (lo >= hi) return false;
  }
  return true;
};
const distance = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
function corners(raw: Pt[]): Trace {
  const pts: Pt[] = [];
  for (const p of raw) {
    const last = pts.at(-1);
    if (!last || distance(p, last) > 0.01) pts.push(p);
  }
  let d = 'M' + pts[0].join(' ');
  const end = pts.length - 1;
  let large = 0,
    middle = pts[0];
  for (let i = 1; i <= end; i++) {
    const prev = pts[i - 1],
      now = pts[i],
      next = pts[i + 1],
      length = distance(prev, now);
    if (length > large) {
      large = length;
      middle = [(prev[0] + now[0]) / 2, (prev[1] + now[1]) / 2];
    }
    if (!next) {
      d += ' L' + now.join(' ');
      break;
    }
    const radius = Math.min(17, length / 2, distance(now, next) / 2);
    const trim = (p: Pt) => p.map((x, j) => now[j] + Math.sign(x - now[j]) * radius).join(' ');
    d += ' L' + trim(prev) + ' Q' + now.join(' ') + ' ' + trim(next);
  }
  return { d, labelX: middle[0], labelY: middle[1], detour: true };
}
export function routeWire(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  boxes: NodeBounds[],
  source: string,
  target: string,
  slot = 0
): Trace {
  const dx = tx - sx;
  const ax = sx + (dx >= 0 ? dx * 0.5 : Math.sqrt(-dx) * 7.5),
    bx = tx - (dx >= 0 ? dx * 0.5 : Math.sqrt(-dx) * 7.5);
  const simple: Trace = {
    d: 'M' + sx + ' ' + sy + ' C' + ax + ' ' + sy + ' ' + bx + ' ' + ty + ' ' + tx + ' ' + ty,
    labelX: (sx + tx) / 2,
    labelY: (sy + ty) / 2,
    detour: false,
  };
  if (!boxes.length || !Number.isFinite(sx + sy + tx + ty)) return simple;
  const nearby = boxes.filter((b) => b.right >= Math.min(sx, tx) - 48 && b.left <= Math.max(sx, tx) + 48);
  const others = nearby.filter((r) => r.id !== source && r.id !== target);
  if (dx >= 0) {
    const between = others.filter(
      (r) => r.bottom > Math.min(ty, sy) && r.top < Math.max(sy, ty) && r.right > sx && r.left < tx
    );
    if (!between.length) return simple;
    let a: Pt = [sx, sy],
      hit = false;
    for (let i = 1; i <= 20; i++) {
      const t = i / 20,
        u = 1 - t;
      const b: Pt = [
        sx * u ** 3 + ax * 3 * t * u * u + bx * 3 * t * t * u + tx * t ** 3,
        sy * (1 - t * t * (3 - 2 * t)) + ty * t * t * (3 - 2 * t),
      ];
      if (between.some((r) => insideSegment(a, b, r))) {
        hit = true;
        break;
      }
      a = b;
    }
    if (!hit) return simple;
  }
  const lane = Math.min(3, Math.max(-3, slot)) * 2.5;
  const pivotX = sx + 23 + lane,
    landingX = tx - 23 - lane;
  const start: Pt = [sx, sy],
    finish: Pt = [tx, ty],
    a: Pt = [pivotX, sy],
    b: Pt = [landingX, ty];
  if (others.some((r) => insideSegment(start, a, r) || insideSegment(b, finish, r))) return simple;
  const free = (p: Pt, q: Pt) => !nearby.some((r) => insideSegment(p, q, r));
  // Prefer a single bend column. Shorter routes are easier to follow and select.
  if (dx > 48) {
    for (const x of [(sx + tx) / 2 + lane, pivotX, landingX]) {
      const p: Pt = [x, sy],
        q: Pt = [x, ty];
      if (free(a, p) && free(p, q) && free(q, b)) return corners([start, p, q, finish]);
    }
  }
  const ys = new Set<number>([(ty + sy) / 2 + lane, sy, ty]);
  for (const r of nearby) {
    ys.add(r.top - 10 + lane);
    ys.add(r.bottom + 10 + lane);
  }
  const cost = (y: number) => Math.abs(y - sy) + Math.abs(y - ty) + 0.08 * Math.abs(y - (sy + ty) / 2);
  const candidates = Array.from(ys).sort((f, g) => cost(f) - cost(g));
  const limit = Math.min(72, candidates.length);
  for (let i = 0; i < limit; i++) {
    const y = candidates[i],
      p: Pt = [pivotX, y],
      q: Pt = [landingX, y];
    if (free(a, p) && free(p, q) && free(q, b)) return corners([start, a, p, q, b, finish]);
  }
  return simple;
}
