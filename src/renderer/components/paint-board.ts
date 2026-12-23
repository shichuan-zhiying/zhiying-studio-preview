import { shotCatalog, timeLabel, sec, type Shot } from '@shared/canvas-shots';
import { measureCards, routeWire } from '@shared/wire-path';
import type { CanvasFlowNode as N, CanvasFlowEdge as E } from '@shared/canvas-types';
import { mapSize, contactSize, frameRatio, printCaption, type BoardPrintMode } from '@shared/print-layout';
export interface PrintSource {
  name: string;
  board: string;
  ratio: string;
  cards: (N & { measured?: { width?: number; height?: number } })[];
  edges: E[];
}
export type Options = { mode: BoardPrintMode; light: boolean; words: boolean };
type Artist = CanvasRenderingContext2D;
type Source = HTMLImageElement | HTMLVideoElement;
const local = (src?: string) =>
  src && /^(zy-media:|data:image\/(?:png|jpe?g|webp|bmp|gif|avif);|blob:)/i.test(src) ? src : undefined;
function load(src: string, movie: boolean, signal: AbortSignal): Promise<Source | null> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(null);
    const source = movie ? document.createElement('video') : new Image();
    const event = movie ? 'loadeddata' : 'load';
    const ready = () => finish(source),
      stop = () => finish(null);
    const timeout = setTimeout(stop, movie ? 5500 : 4500);
    function finish(result: Source | null) {
      clearTimeout(timeout);
      source.removeEventListener(event, ready);
      source.removeEventListener('error', stop);
      signal.removeEventListener('abort', stop);
      if (!result) release(source);
      resolve(result);
    }
    signal.addEventListener('abort', stop);
    source.crossOrigin = 'anonymous';
    if (source instanceof HTMLVideoElement) {
      source.muted = true;
      source.preload = 'auto';
    }
    source.addEventListener(event, ready);
    source.addEventListener('error', stop);
    source.src = src;
  });
}
function release(im: Source) {
  im.removeAttribute('src');
  if (im instanceof HTMLVideoElement) im.load();
}
function round(
  ctx: Artist,
  x: number,
  y: number,
  w: number,
  h: number,
  rad: number,
  fill: string,
  stroke?: string
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, rad);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
function line(
  ctx: Artist,
  s: string,
  x: number,
  y: number,
  size: number,
  max: number,
  color: string,
  bold = false,
  right = false
) {
  if (!s || max <= 2) return;
  ctx.font = (bold ? '600 ' : '400 ') + size + 'px "Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  ctx.textAlign = right ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  if (ctx.measureText(s).width > max) {
    const glyphs = Array.from(s);
    let lo = 0,
      hi = glyphs.length;
    while (lo < hi) {
      const m = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(glyphs.slice(0, m).join('') + '…').width > max) hi = m - 1;
      else lo = m;
    }
    s = glyphs.slice(0, lo).join('') + '…';
  }
  ctx.fillText(s, x, y);
}
function excerpt(
  ctx: Artist,
  s: string,
  x: number,
  y: number,
  w: number,
  n: number,
  color: string,
  size = 15
) {
  ctx.font = '400 ' + size + 'px "Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  const glyphs = Array.from(s.replace(/\s+/g, ' ').trim().slice(0, 700));
  let row = '',
    index = 0;
  for (let i = 0; i < glyphs.length; i++) {
    const c = glyphs[i];
    if (ctx.measureText(row + c).width > w) {
      line(ctx, row + (index === n - 1 ? '…' : ''), x, y + index * size * 1.58, size, w, color);
      if (++index === n) return;
      row = '';
    }
    row += c;
  }
  if (row) line(ctx, row, x, y + index * size * 1.58, size, w, color);
}
async function media(
  ctx: Artist,
  shot: Shot | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  signal: AbortSignal,
  fit = false
) {
  if (!shot || signal.aborted) return false;
  const pic = local(shot.thumb);
  const vid = local(shot.movie);
  const original = pic ? await load(pic, false, signal) : null;
  const file = original || (vid ? await load(vid, true, signal) : null);
  if (!file) return false;
  const vw = file instanceof HTMLVideoElement ? file.videoWidth : file.naturalWidth;
  const vh = file instanceof HTMLVideoElement ? file.videoHeight : file.naturalHeight;
  if (!vw || !vh) {
    release(file);
    return false;
  }
  const k = fit ? Math.min(w / vw, h / vh) : Math.max(w / vw, h / vh);
  try {
    ctx.drawImage(file, x + (w - vw * k) / 2, y + (h - vh * k) / 2, vw * k, vh * k);
    return true;
  } finally {
    release(file);
  }
}
const labels: Record<string, string> = {
  script: '剧本',
  text: '文本',
  image_gen: '图像',
  video_gen: '分镜',
  audio_voice: '音频',
  editor: '剪辑',
  director_3d: '导演台',
  refine: '提示词',
  media: '素材',
  asset: '参考图',
  llm: '写作',
  grid_deduce: '多格分镜',
  frame_bridge: '首尾帧',
};
export async function paintSheet(
  canvas: HTMLCanvasElement,
  source: PrintSource,
  opts: Options,
  signal: AbortSignal,
  progress: (n: number) => void
) {
  const { cards, edges, board, name, ratio } = source;
  const cat = shotCatalog(cards, edges);
  const { mode, light, words } = opts;
  const [bg, paper, ink, soft, stroke, wire, accent] = light
    ? ['#f8f8f6', '#ffffff', '#191b1f', '#595b60', '#dedfe1', '#999da5', '#b34f2d']
    : ['#111215', '#1e2025', '#f6f6f4', '#b1b5be', '#36383e', '#777e8b', '#ff895e'];
  const shots = mode === 'assets' ? cat.images : cat.videos;
  const channel = mode === 'board' ? '画布总览' : mode === 'assets' ? '图像资产' : '分镜一览';
  const wide = frameRatio(shots[0]?.node.data.aspectRatio) || frameRatio(ratio) || 16 / 9;
  const map = mapSize(cards);
  const grid = mode === 'board' ? undefined : contactSize(shots.length, wide, words);
  const { w, h, scale, pixelsW, pixelsH } = grid ?? map;
  if (scale < 0.12) throw Error('画布跨度太大。请用「整理」缩小节点间距，或切换为分镜一览。');
  canvas.width = pixelsW;
  canvas.height = pixelsH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw Error('无法准备预览，请稍后再试。');
  ctx.scale(scale, scale);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const start = mode === 'board' ? 62 : 56;
  round(ctx, start, 37, 7, 49, 3.5, accent);
  line(ctx, name, start + 25, 51, 28, w - start * 2 - 260, ink, true);
  line(
    ctx,
    (board === '自动化工作流区' ? '分镜画布' : board) + '   /   ' + channel,
    start + 25,
    85,
    16,
    w - start * 2 - 245,
    soft
  );
  const summary =
    mode === 'board'
      ? cards.length + ' 个节点   ·   ' + edges.length + ' 条连线'
      : mode === 'assets'
        ? shots.length + ' 张图像'
        : shots.length + ' 个镜头   ·   ' + sec(shots.reduce((a, k) => a + k.duration, 0));
  line(ctx, summary, w - start, 65, 19, 236, ink, true, true);
  round(ctx, start, 118, w - start * 2, 1, 0, stroke);
  round(ctx, start, h - 54, w - start * 2, 1, 0, stroke);
  line(ctx, '智影画布    /    ' + channel, start, h - 27, 14, w * 0.38, soft, true);
  line(
    ctx,
    words ? '含文字摘要，完整内容见工程' : '未附提示词',
    w - start,
    h - 27,
    14,
    w * 0.38,
    soft,
    false,
    true
  );
  let missed = 0;
  const placeholder = (x: number, y: number, w: number, h: number, text: string) => {
    round(ctx, x, y, w, h, 10, paper);
    line(ctx, text, x + 17, y + h / 2, 15, w - 30, soft);
  };

  if (grid) {
    const { cols, origin, imageWidth: iw, imageHeight: ih, cellHeight: ch } = grid;
    for (const [i, shot] of shots.entries()) {
      if (signal.aborted) throw Error('已关闭预览');
      const x = origin + (i % cols) * (iw + 24),
        y = 153 + Math.floor(i / cols) * ch;
      const thumb = shot.thumb || shot.movie;
      ctx.save();
      round(ctx, x, y, iw, ih, 12, light ? '#eaeaea' : '#090a0c', stroke);
      ctx.clip();
      const ok = await media(ctx, shot, x, y, iw, ih, signal, true);
      if (!ok) {
        if (thumb) missed++;
        placeholder(x, y, iw, ih, thumb ? '预览不可用' : '待补画面');
      }
      ctx.restore();
      const key = String(i + 1).padStart(2, '0');
      const text = shot.reference
        ? '参考图'
        : shot.movie
          ? '视频'
          : shot.thumb && mode === 'frames'
            ? '静帧'
            : '';
      const at = mode === 'frames' ? timeLabel(shot.time) + '   ·   ' + sec(shot.duration) : '';
      const gap = at ? (iw < 375 ? 112 : 135) : 0;
      line(ctx, key, x, y + ih + 26, 17, 40, accent, true);
      line(ctx, printCaption(shot.title, i), x + 36, y + ih + 26, 17, iw - 45 - gap, ink, true);
      if (at) line(ctx, at, x + iw, y + ih + 27, iw < 375 ? 12 : 14, gap, soft, false, true);
      if (text && ok) {
        round(ctx, x + 11, y + 11, 55, 27, 7, 'rgba(16,17,20,.77)');
        line(ctx, text, x + 20, y + 25, 12, 41, 'white', true);
      }
      if (words) excerpt(ctx, shot.node.data.prompt || '未填写提示词', x, y + ih + 58, iw - 5, 2, soft);
      progress((i + 1) / shots.length);
    }
  } else {
    ctx.save();
    ctx.translate(map.x, map.y);
    const byId = new Map(cards.map((n) => [n.id, n]));
    const size = (c: N & { measured?: { width?: number; height?: number } }) => ({
      x: c.position.x,
      y: c.position.y,
      w: c.measured?.width || 260,
      h: c.measured?.height || 180,
    });
    const boxes = measureCards(cards.map((n) => ({ ...n, width: 260, height: 180 })));
    const slots = new Map<string, number>();
    const fans = new Map<string, number>();
    for (const edge of edges) fans.set(edge.source, (fans.get(edge.source) || 0) + 1);
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.strokeStyle = wire;
    for (const e of edges) {
      const n1 = byId.get(e.source),
        n2 = byId.get(e.target);
      if (!n1 || !n2) continue;
      const a = size(n1),
        b = size(n2);
      const index = slots.get(n1.id) || 0;
      slots.set(n1.id, index + 1);
      const slot = (index - (Math.min(7, fans.get(n1.id) ?? 1) - 1) / 2) % 7;
      const { d } = routeWire(a.x + a.w, a.y + a.h / 2, b.x, b.y + b.h / 2, boxes, e.source, e.target, slot);
      ctx.stroke(new Path2D(d));
    }
    for (const [i, n] of cards.entries()) {
      if (signal.aborted) throw Error('已关闭预览');
      const { x, y, w: cw, h: ch } = size(n),
        d = n.data;
      const shot = cat.items.get(n.id);
      const kind = labels[d.kind] || '节点';
      round(ctx, x + 4, y - 19, 7, 7, 2, shot?.movie || d.kind === 'video_gen' ? accent : wire);
      const tail = d.kind === 'video_gen' && shot ? sec(shot.duration) : kind;
      line(ctx, printCaption(d.title || kind, i, false), x + 18, y - 15, 14, cw - 87, ink, true);
      line(ctx, tail, x + cw - 4, y - 15, 12, 61, soft, false, true);
      ctx.save();
      round(ctx, x, y, cw, ch, 15, paper, stroke);
      ctx.clip();
      const hasMedia = !!(shot?.thumb || shot?.movie);
      const ok = hasMedia && (await media(ctx, shot, x, y, cw, ch, signal));
      if (!ok && hasMedia) missed++;
      if (d.kind === 'editor' && d.timelineClips?.length) {
        const clips = d.timelineClips;
        const shown = clips.slice(0, 4);
        const ww = (cw - 34) / shown.length,
          hh = Math.min(ch - 82, 108);
        if (hh > 18) {
          for (const [j, v] of shown.entries()) {
            const ref = cat.items.get(v.sourceNodeId || '');
            ctx.save();
            round(ctx, x + 12 + j * (ww + 3), y + 16, ww, hh, 6, bg);
            ctx.clip();
            if (ref) await media(ctx, ref, x + 12 + j * (ww + 3), y + 16, ww, hh, signal);
            ctx.restore();
          }
        }
        line(
          ctx,
          clips.length + ' 段剪辑   ·   ' + sec(clips.reduce((s, c) => s + c.durationSec, 0)),
          x + 18,
          y + ch - 30,
          15,
          cw - 36,
          ink,
          true
        );
      } else if (shot?.sound || d.kind === 'audio_voice') {
        line(ctx, '♪   ' + (d.title || '声音'), x + 18, y + ch * 0.4, 17, cw - 36, ink, true);
        line(
          ctx,
          d.audioDuration || (d.durationSec ? sec(d.durationSec) : '音频素材'),
          x + 18,
          y + ch * 0.68,
          13,
          cw - 36,
          soft
        );
      } else if (!ok) {
        const text = d.previewText || d.prompt || '';
        if (words && text)
          excerpt(ctx, text, x + 18, y + 28, cw - 36, Math.max(1, Math.floor((ch - 34) / 22)), ink, 14);
        else
          placeholder(
            x + 1,
            y + 1,
            cw - 2,
            ch - 2,
            hasMedia ? '预览不可用' : kind + (text ? '   ·   ' + text.length + ' 字' : '')
          );
      } else if (words && d.prompt) {
        const hh = Math.min(65, ch / 2);
        round(ctx, x, y + ch - hh, cw, hh, 0, 'rgba(15,17,20,.84)');
        excerpt(ctx, d.prompt, x + 11, y + ch - hh + 19, cw - 22, hh > 50 ? 2 : 1, '#f7f7f6', 13);
      } else if (shot.reference) {
        round(ctx, x + 9, y + 9, 65, 24, 6, 'rgba(15,17,20,.7)');
        line(ctx, '参考图', x + 19, y + 21, 12, 44, '#fff');
      }
      ctx.restore();
      progress((i + 1) / cards.length);
    }
    ctx.restore();
  }
  return { pixelsW, pixelsH, missed, channel, small: scale < 0.6 };
}
