import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import type { CanvasFlowNode, TimelineClipItem as Clip } from '@shared/canvas-types';
import { visualNode } from '@shared/delivery';
import { CutStill } from './CutStill';
import type { CutMarker } from './cutNotes';
import {
  bound,
  clockFrame,
  frameTime,
  nearestFrame,
  pointerFrame,
  rulerTicks,
  sameCut,
  trimByFrames,
  type CutScale,
  type EdgeEdit,
  type TrimSide,
} from './cutFrames';

type Props = {
  clips: Clip[];
  nodes: Map<string, CanvasFlowNode>;
  index: number;
  frame: number;
  scale: CutScale;
  expanded: boolean;
  sourceLimit?: number;
  draft?: EdgeEdit;
  controls: React.ReactNode;
  markers: CutMarker[];
  openMarker: (pin: CutMarker) => void;
  seek: (frame: number) => void;
  pause: () => void;
  reorder: (from: number, to: number) => void;
  preview: (edit?: EdgeEdit) => void;
  commit: (clips: Clip[], frame: number) => void;
  warn: (message: string) => void;
};

type Drag = {
  id: number;
  side: TrimSide;
  x: number;
  unit: number;
  source?: number;
  clips: Clip[];
  index: number;
  last?: EdgeEdit;
};
const number = (value: number) => String(value).padStart(2, '0');

export function CutRail({
  clips,
  nodes,
  frame,
  index,
  scale,
  expanded,
  sourceLimit,
  controls,
  markers,
  openMarker,
  seek,
  pause,
  reorder,
  preview,
  commit,
  warn,
  draft,
}: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const film = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const sourceIndex = useRef(-1);
  const [drop, over] = useState(-1);
  const [width, measure] = useState(800);
  const [scroll, setScroll] = useState(0);
  const [hover, see] = useState<number>();
  const [zoom, setZoom] = useState(() => bound(Math.ceil(clips.length / 24), 1, 32));
  const length = scale.length;
  const maxZoom = Math.max(2, Math.min(128, Math.ceil((length * 6) / width)));
  const factor = Math.min(zoom, maxZoom);
  const pixels = Math.round(width * factor);
  const unit = pixels / Math.max(1, length);
  const ticks = useMemo(() => rulerTicks(length, pixels, scroll, width), [length, pixels, scroll, width]);
  const x = frame * unit;
  const clusters = useMemo(() => {
    const list: { marker: CutMarker; count: number }[] = [];
    for (const marker of markers) {
      const last = list.at(-1);
      if (last && (marker.frame - last.marker.frame) * unit < 15) last.count++;
      else list.push({ marker, count: 1 });
    }
    return list;
  }, [markers, unit]);

  useLayoutEffect(() => {
    const target = viewport.current!;
    const resize = () => {
      if (target.clientWidth) measure(target.clientWidth);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || drag.current || draft) return;
    if (x > el.scrollLeft + width - 5 || x < el.scrollLeft + 3)
      el.scrollLeft = bound(x - width * 0.32, 0, pixels - width);
  }, [x, width, pixels, draft]);
  const changeZoom = (ratio: number) => {
    if (drag.current) return;
    const el = viewport.current;
    const next = bound(ratio, 1, maxZoom);
    const anchor = el && x >= el.scrollLeft && x <= el.scrollLeft + width ? x - el.scrollLeft : width * 0.35;
    setZoom(next);
    requestAnimationFrame(() => {
      if (el) el.scrollLeft = bound((x * next) / factor - anchor, 0, width * (next - 1));
    });
  };
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    function wheel(e: WheelEvent) {
      if (!el || !length) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        changeZoom(factor * (e.deltaY > 0 ? 0.8 : 1.25));
      } else if (factor > 1 && e.deltaY && !e.deltaX) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    }
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [length, factor, x, width, maxZoom]);

  function rulerPosition(e: React.PointerEvent<HTMLInputElement>) {
    const raw = (e.clientX - e.currentTarget.getBoundingClientRect().left) / unit;
    return pointerFrame(raw, scale, unit, !e.shiftKey);
  }
  function grab(e: React.PointerEvent, side: TrimSide) {
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    e.stopPropagation();
    pause();
    film.current?.focus({ preventScroll: true });
    film.current?.setPointerCapture(e.pointerId);
    drag.current = {
      id: e.pointerId,
      side,
      x: e.clientX,
      unit: e.shiftKey ? Math.max(unit, 5) : unit,
      source: sourceLimit,
      clips,
      index,
    };
  }
  function moveEdge(e: React.PointerEvent) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const delta = Math.round((e.clientX - d.x) / d.unit);
    if (delta === d.last?.delta) return;
    try {
      d.last = trimByFrames(d.clips, d.index, d.side, delta, d.source);
      preview(d.last);
    } catch (error) {
      warn(error instanceof Error ? error.message : '无法调整剪辑点。');
    }
  }
  function release(save: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = undefined;
    if (film.current?.hasPointerCapture(d.id)) film.current.releasePointerCapture(d.id);
    preview();
    if (save && d.last?.delta) commit(d.last.clips, d.last.frame);
  }
  function handle(side: TrimSide, left: number) {
    const part = scale.spans[index];
    const linked = sameCut(clips, side === 'in' ? index : index + 1);
    const label = linked ? '微调相邻片段的切点' : side === 'in' ? '修剪入点' : '修剪出点';
    return (
      <button
        type="button"
        className={
          'cut-handle cut-handle-' + side + (linked ? ' cut-joint' : '') + (range < 38 ? ' cut-thin' : '')
        }
        style={{ left }}
        title={label + ' · 拖动或按方向键，按住 Shift 拖动可精调'}
        aria-label={label}
        onPointerDown={(e) => grab(e, side)}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || !part) return;
          e.preventDefault();
          e.stopPropagation();
          try {
            const delta = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1);
            const next = trimByFrames(clips, index, side, delta, sourceLimit);
            if (next.delta) commit(next.clips, next.frame);
          } catch (error) {
            warn(error instanceof Error ? error.message : '无法调整剪辑点。');
          }
        }}
      >
        <i />
      </button>
    );
  }
  const part = scale.spans[index];
  const range = part && part.length * unit;
  const current = clips[index];
  const source = current && nodes.get(current.sourceNodeId || current.id);
  const edgeX = draft && part ? (draft.side === 'in' ? part.from : part.to) * unit : 0;

  return (
    <div className="cut-transport">
      <div className="cut-controls">
        {controls}
        <div className="cut-zoom">
          <button
            title="缩小时间线"
            disabled={!length || factor <= 1}
            onClick={() => changeZoom(factor / 1.5)}
          >
            <Minus />
          </button>
          <button title="时间线适配窗口" disabled={!length} onClick={() => changeZoom(1)}>
            <Maximize />
          </button>
          <button
            title="放大时间线"
            disabled={!length || factor >= maxZoom}
            onClick={() => changeZoom(factor * 1.5)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div className="cut-scroll" ref={viewport} onScroll={(e) => setScroll(e.currentTarget.scrollLeft)}>
        {length ? (
          <div
            className="cut-film"
            ref={film}
            style={{ width: pixels }}
            tabIndex={-1}
            onPointerMove={moveEdge}
            onPointerUp={() => release(true)}
            onPointerCancel={() => release(false)}
            onLostPointerCapture={() => release(false)}
            onKeyDown={(e) => {
              if (!drag.current) return;
              e.stopPropagation();
              if (e.key === 'Escape') {
                e.preventDefault();
                release(false);
              }
            }}
          >
            <div className="cut-ruler">
              {ticks.map((tick) => (
                <span
                  key={tick.frame}
                  style={{ left: tick.frame * unit }}
                  className={tick.label ? 'cut-major' : ''}
                >
                  {tick.frame * unit <= pixels - 40 ? tick.label : ''}
                </span>
              ))}
              <input
                type="range"
                aria-label="播放头位置"
                aria-valuetext={clockFrame(frame)}
                min={0}
                max={frameTime(length)}
                step={1 / 25}
                value={frameTime(frame)}
                onChange={(e) => seek(nearestFrame(Number(e.target.value)))}
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.currentTarget.focus({ preventScroll: true });
                  e.currentTarget.setPointerCapture(e.pointerId);
                  see(undefined);
                  seek(rulerPosition(e));
                }}
                onPointerMove={(e) => {
                  const f = rulerPosition(e);
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(f);
                  else see(f);
                }}
                onPointerLeave={() => see(undefined)}
                onBlur={() => see(undefined)}
              />
              {hover !== undefined && !draft && (
                <output style={{ left: bound(hover * unit, 31, pixels - 31) }}>{clockFrame(hover)}</output>
              )}
              {!draft &&
                clusters.map(({ marker, count }) => (
                  <button
                    key={marker.id}
                    className={'cut-pin' + (marker.changed ? ' cut-pin-old' : '')}
                    title={
                      clockFrame(marker.frame) +
                      ' · ' +
                      marker.by +
                      ' · ' +
                      marker.note +
                      (count > 1 ? ' 等 ' + count + ' 条' : '')
                    }
                    aria-label={'查看批注 ' + clockFrame(marker.frame) + ' ' + marker.note}
                    style={{ left: bound(marker.frame * unit, 6, pixels - 6) }}
                    onClick={() => openMarker(marker)}
                  >
                    <i />
                  </button>
                ))}
            </div>
            <div className="cut-clips">
              {clips.map((item, i) => {
                const s = scale.spans[i],
                  w = s.length * unit,
                  pos = s.from * unit;
                const owner = nodes.get(item.sourceNodeId || item.id);
                const absent = !owner || !visualNode(owner);
                const label =
                  number(i + 1) + ' · ' + item.title + ' · ' + item.durationSec.toFixed(2) + ' 秒';
                return (
                  <button
                    key={item.id}
                    type="button"
                    style={{ left: pos, width: w }}
                    aria-current={index === i}
                    tabIndex={index === i ? 0 : -1}
                    className={'cut-clip' + (drop === i ? ' cut-drop' : '') + (absent ? ' cut-absent' : '')}
                    aria-label={label}
                    title={label + ' · 拖动片段排序'}
                    draggable={!draft}
                    onDragStart={(e) => {
                      if (drag.current) {
                        e.preventDefault();
                        return;
                      }
                      e.stopPropagation();
                      sourceIndex.current = i;
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('application/x-zhiying-cut', String(i));
                      pause();
                    }}
                    onDragOver={(e) => {
                      if (sourceIndex.current < 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      over(i);
                    }}
                    onDrop={(e) => {
                      if (sourceIndex.current < 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      reorder(sourceIndex.current, i);
                      sourceIndex.current = -1;
                      over(-1);
                    }}
                    onDragEnd={() => {
                      sourceIndex.current = -1;
                      over(-1);
                    }}
                    onClick={(e) => {
                      const fraction = e.detail
                        ? (e.clientX - e.currentTarget.getBoundingClientRect().left) / w
                        : 0;
                      seek(s.from + bound(Math.round(fraction * s.length), 0, s.length - 1));
                    }}
                  >
                    <CutStill
                      node={owner}
                      clip={item}
                      samples={!draft && expanded ? bound(Math.floor(w / 105), 1, 4) : 1}
                    />
                    {w >= (index === i ? 35 : 25) && <span className="cut-index">{number(i + 1)}</span>}
                    {w >= 65 && (
                      <small>{absent ? '缺少素材' : Number(item.durationSec.toFixed(2)) + 's'}</small>
                    )}
                    {w >= 135 && <span className="cut-name">{item.title}</span>}
                  </button>
                );
              })}
              {part &&
                range >= 20 &&
                (source?.data.previewVideoUrl || sameCut(clips, index)) &&
                handle('in', part.from * unit)}
              {part && range >= 13 && handle('out', part.to * unit)}
            </div>
            <div className="cut-playhead" style={{ left: bound(x, 0, pixels - 1) }} aria-hidden="true">
              <i />
            </div>
            {draft && (
              <output className="cut-offset" style={{ left: bound(edgeX, 56, pixels - 56) }}>
                {draft.linked ? '切点 ' : draft.side === 'in' ? '入点 ' : '出点 '}
                {draft.delta > 0 ? '+' : ''}
                {draft.delta} 帧
              </output>
            )}
          </div>
        ) : (
          <div className="cut-empty">从画布选择图片或视频，点击「加入」开始剪辑。</div>
        )}
      </div>
    </div>
  );
}
