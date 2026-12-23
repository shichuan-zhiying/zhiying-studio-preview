import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Expand,
  FolderOpen,
  MoreHorizontal,
  Pin,
  PinOff,
  Star,
} from 'lucide-react';
import type { ProjectSummary as P, ProjectReel as R } from '@shared/types';
import { Glyph } from './Glyphs';
import { Sheet } from './StudioLaunch';
import { useStudioStore } from '@renderer/store/useStudioStore';

export const isCanvas = (p: P) => p.meta.kind === 'canvas';
const type = (p: P) => (isCanvas(p) ? '无限画布' : '剧本创作');
export function stamp(s?: number) {
  if (!s || s < 0) return '';
  s = Math.ceil(s);
  return (
    Math.floor(s / 60)
      .toString()
      .padStart(2, '0') +
    ':' +
    (s % 60).toString().padStart(2, '0')
  );
}
export function screenStats(p: P, r?: R) {
  const plan = r?.plan;
  const ratio = plan?.aspectRatio || p.meta.aspectRatio;
  const count = plan?.shots
    ? plan.shots + ' 个分镜'
    : plan?.groups
      ? plan.groups + ' 组视频'
      : r?.shotCount
        ? r.shotCount + ' 个片段'
        : '';
  const duration = plan?.durationSec ? '计划 ' + stamp(plan.durationSec) : stamp(r?.durationSec);
  return { ratio, count, duration };
}
export function recentDate(s: string) {
  const d = new Date(s);
  if (isNaN(d.getTime())) return '';
  const f = new Date();
  f.setHours(0, 0, 0, 0);
  const delta = f.getTime() - d.getTime();
  if (delta <= 0 && delta > -86400000)
    return '今天 ' + d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  if (delta < 86400000 && delta > 0) return '昨天';
  return [
    d.getFullYear(),
    (d.getMonth() + 1).toString().padStart(2, '0'),
    d.getDate().toString().padStart(2, '0'),
  ].join('.');
}
export function Landscape({ project }: { project: P }) {
  const key = useId().replace(/[^a-z0-9]/gi, '');
  const colors = [
    ['#202138', '#844969', '#efa575', '#ffdb9b', '#242033'],
    ['#121a38', '#375881', '#a2deda', '#e2ffff', '#13223b'],
    ['#221e33', '#60427a', '#ffa98d', '#ffe6cf', '#31253f'],
    ['#122d37', '#257179', '#bed1a2', '#ffdbad', '#122c36'],
  ];
  let h = 0;
  for (const ch of project.meta.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [top, mid, low, spot, ink] = colors[h % 4];
  const x = 290 + ((h >> 8) & 63) - 36,
    m = 44 + ((h >> 5) & 31);
  return (
    <svg className="zs-land" viewBox="0 0 400 210" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={key} x1="0" x2="0.2" y1="0" y2="1">
          <stop stopColor={top} />
          <stop offset=".51" stopColor={mid} />
          <stop offset=".85" stopColor={low} />
        </linearGradient>
        <radialGradient id={key + 'b'}>
          <stop stopColor={spot} stopOpacity=".48" />
          <stop offset="1" stopColor={spot} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path fill={'url(#' + key + ')'} d="M0 0h400v210H0z" />
      <circle cx={x} cy={m + 20} r={119} fill={'url(#' + key + 'b)'} />
      <circle cx={x} cy={m + 20} r={34} fill={spot} />
      <path
        fill={mid}
        d="M0 93L43 102L72 96L133 114L141 112L164 117L205 111L256 121L302 110L337 115L400 80V160H0Z"
        opacity=".53"
      />
      <path
        fill={top}
        opacity=".6"
        d="M400 94L392 95L371 108L340 119L319 125L311 121L288 134L221 144L167 128L144 127L116 113L71 120L43 98L0 86V157H400Z"
      />
      <path
        fill={ink}
        d="M0 210V95L41 114L63 117L73 127L126 140L173 145L126 148L79 154L56 164L0 171V185L109 174L167 183L222 181L298 168L349 151L400 110V210Z"
      />
      <path
        d={'M' + (x - 6) + ' 153h20m-38 5h22m-9 8h25m-39 6h30'}
        fill="none"
        stroke={spot}
        strokeWidth="1.6"
        opacity=".56"
      />
      <path
        d="M169 71q3-2 7 1q3-6 10-5M139 85q5-1 8 2q6-6 11-4M160 86q3 0 5 3q3-3 7-3"
        fill="none"
        stroke={ink}
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function Frame({ p, url, fit = false }: { p: P; url?: string; fit?: boolean }) {
  const [failed, fail] = useState('');
  return url && url !== failed ? (
    <img
      src={url}
      alt=""
      draggable={false}
      loading={fit ? 'eager' : 'lazy'}
      onError={() => fail(url)}
      className={fit ? 'zs-fit' : ''}
    />
  ) : (
    <Landscape project={p} />
  );
}
type ProjectProps = {
  wide: boolean;
  p: P;
  reel?: R;
  open: () => void;
  preview: (index: number) => void;
  more: (el: HTMLElement, x?: number, y?: number) => void;
  star: boolean;
  favorite: () => void;
  pinned: boolean;
  list: boolean;
};
export function ProjectTile({
  wide,
  p,
  reel,
  open,
  preview,
  more,
  star,
  favorite,
  pinned,
  list,
}: ProjectProps) {
  const [scrub, seek] = useState<number | null>(null);
  const n = reel?.frames.length || 0;
  const at = Math.min(Math.max(0, n - 1), scrub || 0);
  const { ratio, count, duration: time } = screenStats(p, reel);
  const meta = recentDate(p.meta.updatedAt);
  const figures = [
    p.stats.docsCount ? p.stats.docsCount + ' 份文档' : '',
    count ||
      (p.stats.imagesCount
        ? p.stats.imagesCount + ' 张图'
        : isCanvas(p)
          ? p.stats.canvasNodesCount + ' 个节点'
          : ''),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <article
      className={'zs-tile' + (list ? ' list-tile' : '') + (wide ? ' wide-tile' : '')}
      data-project-id={p.meta.id}
      onContextMenu={(e) => {
        e.preventDefault();
        more(e.currentTarget, e.clientX, e.clientY);
      }}
      onPointerLeave={() => seek(null)}
    >
      <button
        className="zs-preview-open"
        aria-label={'打开项目 ' + p.name}
        title={p.name + '　·　空格预览'}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === ' ' && !e.repeat) {
            e.preventDefault();
            preview(at);
          }
          if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
            e.preventDefault();
            more(e.currentTarget);
          }
        }}
      >
        <div
          className="zs-cover"
          onPointerMove={(e) => {
            if (n > 1 && e.pointerType === 'mouse') {
              const b = e.currentTarget.getBoundingClientRect();
              seek(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - b.left) / b.width) * n))));
            }
          }}
        >
          <Frame p={p} url={reel?.frames[at]} />
          <div className="zs-clip-labels">
            <span>
              {pinned ? <Pin size={12} /> : <Glyph name={isCanvas(p) ? 'canvas' : 'workflow'} size={14} />}
              {ratio || type(p)}
            </span>
            {scrub !== null && n > 1 ? (
              <small className="zs-time">
                {at + 1} / {n}
              </small>
            ) : time ? (
              <small className="zs-time">{time}</small>
            ) : null}
          </div>
          {scrub !== null && n > 1 && (
            <div className="zs-scrub">
              {reel?.frames.map((_, i) => (
                <b key={i} className={i === at ? 'here' : ''} />
              ))}
            </div>
          )}
        </div>
        <span className="zs-tile-text">
          {wide && (
            <span className="zs-tile-series">
              <Glyph name={isCanvas(p) ? 'canvas' : 'workflow'} size={15} />
              {p.meta.seriesName || type(p)}
            </span>
          )}
          <strong>{p.name}</strong>
          <small title={p.meta.updatedAt}>
            {!list && meta}
            {!list && figures && <i />}
            {list ? p.meta.seriesName || type(p) : figures || type(p)}
          </small>
          {wide && (
            <span className="zs-file-count">
              {[
                p.stats.imagesCount ? p.stats.imagesCount + ' 张图片' : '',
                p.stats.videosCount ? p.stats.videosCount + ' 段视频' : '',
                p.stats.voicesCount ? p.stats.voicesCount + ' 段音频' : '',
              ]
                .filter(Boolean)
                .join('　/　')}
            </span>
          )}
        </span>
        {list && (
          <>
            <span className="zs-tile-data">{ratio}</span>
            <span className="zs-tile-data">{figures || '暂未添加内容'}</span>
            <span className="zs-tile-data">{meta}</span>
          </>
        )}
      </button>
      {wide && (
        <div className="zs-resume-actions">
          <button className="zs-neutral" onClick={() => preview(at)}>
            预览项目
          </button>
          <button className="zs-ink" onClick={open}>
            继续创作
            <ArrowRight size={15} />
          </button>
        </div>
      )}
      <div className="zs-tile-top">
        <button title="快速预览  Space" aria-label={'预览 ' + p.name} onClick={() => preview(at)}>
          <Expand size={15} />
        </button>
        <button
          aria-pressed={star}
          title={star ? '移除星标' : '添加星标'}
          aria-label={star ? '移除星标' : '添加星标'}
          onClick={favorite}
        >
          <Star size={16} fill={star ? 'currentColor' : 'none'} />
        </button>
      </div>
      <button
        className="zs-tool zs-tile-more"
        title="更多操作"
        aria-label={'更多操作 ' + p.name}
        onClick={(e) => more(e.currentTarget)}
      >
        <MoreHorizontal size={18} />
      </button>
    </article>
  );
}
type ViewerProps = {
  p: P;
  reel?: R;
  start: number;
  pin: (frame: number) => void;
  close: () => void;
  pinned: boolean;
};
export function ProjectViewer({ p, reel, start, pin, close, pinned }: ViewerProps) {
  const { enterProjectMode, pushToast } = useStudioStore();
  const [detail, setDetail] = useState<R | undefined>(reel);
  const [index, set] = useState(start);
  const [ready, done] = useState(false);
  const selection = useRef<HTMLButtonElement>(null);
  const n = detail?.frames.length || 0;
  const at = Math.min(Math.max(0, n - 1), index);
  useEffect(() => {
    let active = true;
    void window.studio.projects
      .reels([p.name], { detail: true })
      .then((r) => {
        const next = r.data?.[0];
        if (!active || !r.ok || !next) return;
        set((i) => {
          const url = reel?.frames[i];
          const exact = url ? next.frames.indexOf(url) : -1;
          return exact >= 0 ? exact : Math.max(0, Math.min(i, next.frames.length - 1));
        });
        setDetail(next);
      })
      .catch(() => {})
      .finally(() => {
        if (active) done(true);
      });
    return () => {
      active = false;
    };
  }, [p.name]);
  useEffect(() => {
    selection.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [index, detail]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (n > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        set((i) => (i + (e.key === 'ArrowLeft' ? -1 : 1) + n) % n);
      }
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [n, close]);
  const node = detail?.frameNodeIds?.[at];
  const jump = (canvas: boolean, locate = false) => {
    if (locate && node) {
      try {
        sessionStorage.setItem('zs.reveal', JSON.stringify({ name: p.name, node, time: Date.now() }));
      } catch {}
    }
    close();
    enterProjectMode(p.name, canvas ? 'canvas' : 'workflow');
  };
  const label = detail?.frameLabels?.[at] || '';
  const status = screenStats(p, detail);
  return (
    <Sheet title={'预览项目 ' + p.name} style="zs-viewer" close={close}>
      <section className="zs-shotstage" tabIndex={-1} data-initial>
        <Frame p={p} url={detail?.frames[at]} fit />
        {!n && <div className="zs-first-frame">{ready ? '项目还没有预览图' : '正在读取分镜…'}</div>}
        {n > 1 && (
          <>
            <button className="zs-prev" title="上一帧  ←" onClick={() => set((at + n - 1) % n)}>
              <ChevronLeft size={20} />
            </button>
            <button className="zs-next" title="下一帧  →" onClick={() => set((at + 1) % n)}>
              <ChevronRight size={20} />
            </button>
            <span className="zs-frame-count">
              {at + 1} / {n}
              {label && '　' + label}
            </span>
          </>
        )}
      </section>
      {n > 1 && (
        <div className="zs-strip">
          {detail?.frames.map((url, i) => (
            <button
              key={url + i}
              ref={i === at ? selection : undefined}
              aria-label={'第 ' + (i + 1) + ' 张预览图'}
              title={detail.frameLabels?.[i]}
              onClick={() => set(i)}
              aria-current={at === i ? 'true' : undefined}
            >
              <img alt="" src={url} loading="lazy" />
            </button>
          ))}
        </div>
      )}
      <div className="zs-project-actions">
        <div>
          <h2 title={p.name}>{p.name}</h2>
          <small>
            {[
              status.ratio,
              status.count,
              status.duration,
              p.stats.docsCount + ' 份文档',
              p.stats.imagesCount + ' 张图',
            ]
              .filter(Boolean)
              .join('　·　')}
          </small>
        </div>
        <button
          title="打开项目文件夹"
          className="zs-tool"
          onClick={async () => {
            const r = await window.studio.system.openFolder(p.dirPath);
            if (!r.ok) pushToast('error', r.error || '打开失败');
          }}
        >
          <FolderOpen size={17} />
        </button>
        <button
          className="zs-tool"
          title={pinned ? '从首页取消置顶' : '在首页置顶项目'}
          aria-pressed={pinned}
          onClick={() => pin(at)}
        >
          {pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
        <button className="zs-neutral" onClick={() => jump(false)}>
          创作对话
        </button>
        <button className="zs-primary" onClick={() => jump(true, true)}>
          {node ? '定位到画布' : '打开画布'}
          <ArrowRight size={15} />
        </button>
      </div>
    </Sheet>
  );
}
