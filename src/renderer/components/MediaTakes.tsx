import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MoveHorizontal,
  SplitSquareHorizontal,
  GalleryHorizontalEnd,
  Play,
  Pause,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  CopyCheck,
  Layers3,
  X,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData } from '@shared/canvas-types';
import { useStudioStore } from '@renderer/store/useStudioStore';
import './media-takes.css';
import { AttachShot } from './AttachShot';

type Take = { rel: string; url?: string; error?: string };
function TakePreview({
  item,
  caption,
  video,
  onFailure,
}: {
  item?: Take;
  caption: string;
  video: boolean;
  onFailure: (rel: string) => void;
}) {
  return (
    <figure>
      <div className="takes-view">
        {item?.error ? (
          <span role="status">{item.error}</span>
        ) : !item?.url ? (
          <span>正在读取本地文件…</span>
        ) : video ? (
          <video
            key={item.rel}
            src={item.url}
            controls
            preload="metadata"
            playsInline
            onError={() => onFailure(item.rel)}
          />
        ) : (
          <img key={item.rel} src={item.url} alt={caption} onError={() => onFailure(item.rel)} />
        )}
      </div>
      <figcaption>
        <b>{caption}</b>
        <span title={item?.rel}>{item?.rel?.split(/[\\/]/).pop()}</span>
      </figcaption>
    </figure>
  );
}

function Wipe({
  before,
  after,
  selected,
  active,
  onFailure,
}: {
  before: Take;
  after: Take;
  selected: number;
  active: number;
  onFailure: (rel: string) => void;
}) {
  const [offset, slide] = useState(50);
  return (
    <figure className="takes-wipe">
      <div className="takes-view">
        <img
          draggable={false}
          src={after.url}
          alt={'候选 · 第 ' + selected + ' 版'}
          onError={() => onFailure(after.rel)}
        />
        <img
          draggable={false}
          style={{ clipPath: 'inset(0 ' + (100 - offset) + '% 0 0)' }}
          src={before.url}
          alt={'当前 · 第 ' + active + ' 版'}
          onError={() => onFailure(before.rel)}
        />
        <b style={{ left: offset + '%' }}>
          <i>
            <MoveHorizontal size={19} />
          </i>
        </b>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={offset}
          aria-label="对比位置"
          aria-valuetext={'当前版本占 ' + offset + '%'}
          onDoubleClick={() => slide(50)}
          onChange={(e) => slide(Number(e.target.value))}
        />
        <span>当前　{active}</span>
        <span>候选　{selected}</span>
      </div>
      <figcaption>
        <b>滑动查看变化</b>
        <span>左右拖动分界线对比画面，双击回到中间。</span>
      </figcaption>
    </figure>
  );
}
function DualPlayback({
  before,
  after,
  selected,
  active,
  onFailure,
}: {
  before: Take;
  after: Take;
  selected: number;
  active: number;
  onFailure: (rel: string) => void;
}) {
  const a = useRef<HTMLVideoElement>(null),
    b = useRef<HTMLVideoElement>(null);
  const [playing, play] = useState(false),
    [length, lengthOf] = useState(0),
    [time, show] = useState(0);
  const [sound, hear] = useState<'left' | 'right' | 'silent'>('silent');
  const [warning, warn] = useState('');
  const position = useRef(0);
  const stop = () => {
    play(false);
    a.current?.pause();
    b.current?.pause();
  };
  const seek = (value: number) => {
    position.current = value;
    show(value);
    if (a.current && b.current) {
      a.current.currentTime = value;
      b.current.currentTime = value;
    }
  };
  const toggle = async () => {
    if (!a.current || !b.current || !length) return;
    if (playing) {
      stop();
      return;
    }
    warn('');
    if (position.current >= length - 0.01) seek(0);
    play(true);
    try {
      await Promise.all([a.current.play(), b.current.play()]);
    } catch {
      stop();
      warn('同步播放失败，试试并排查看。');
    }
  };
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const left = a.current,
        right = b.current;
      if (!left || !right) return;
      const t = left.currentTime;
      if (t >= length || left.ended || right.ended) {
        stop();
        seek(length);
        return;
      }
      if (Math.abs(right.currentTime - t) > 0.06 && !right.seeking) right.currentTime = t;
      position.current = t;
      show(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, length]);
  const measure = () => {
    const d = Math.min(a.current?.duration ?? 0, b.current?.duration ?? 0);
    if (Number.isFinite(d) && d > 0) lengthOf(d);
  };
  return (
    <div className="takes-synchronized">
      <div>
        {[before, after].map((item, i) => (
          <figure key={item.rel}>
            <div className="takes-view">
              <video
                ref={i ? b : a}
                preload="auto"
                muted={sound !== (i ? 'right' : 'left')}
                playsInline
                src={item.url}
                onLoadedMetadata={measure}
                onError={() => onFailure(item.rel)}
                onClick={() => void toggle()}
              />
            </div>
            <figcaption>
              <b>{i ? '候选 · 第 ' + selected + ' 版' : '当前 · 第 ' + active + ' 版'}</b>
              <span>{item.rel.split(/[\\/]/).pop()}</span>
            </figcaption>
          </figure>
        ))}
      </div>
      <div className="takes-sync-bar">
        <button
          type="button"
          title={playing ? '暂停' : '同步播放'}
          onClick={() => void toggle()}
          disabled={!length}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <code>
          {time.toFixed(2)} / {length.toFixed(2)} s
        </code>
        <input
          type="range"
          aria-label="同步播放进度"
          min={0}
          max={length || 1}
          step={0.01}
          value={time}
          disabled={!length}
          onChange={(e) => {
            stop();
            seek(Number(e.target.value));
          }}
        />
        <span>{warning || '按较短一版结束'}</span>
        <select aria-label="对比声音" value={sound} onChange={(e) => hear(e.target.value as typeof sound)}>
          <option value="silent">静音</option>
          <option value="left">听当前版</option>
          <option value="right">听候选版</option>
        </select>
      </div>
    </div>
  );
}
type Props = {
  node: CanvasFlowNode;
  onUpdate: (id: string, patch: Partial<CanvasNodeData>) => void;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
};
export function MediaTakes({ node, onUpdate, onNotify }: Props) {
  const d = node.data,
    project = useStudioStore((s) => s.activeProjectName);
  const dialog = useRef<HTMLDialogElement>(null);
  const items = useMemo(
    () => [...new Set([...(d.generatedFiles || []), ...(d.mediaRel ? [d.mediaRel] : [])].filter(Boolean))],
    [d.generatedFiles, d.mediaRel]
  );
  const current = items.findIndex((f) => f === d.mediaRel);
  const [open, setOpen] = useState(false),
    [index, setIndex] = useState(0);
  const [files, setFiles] = useState<Record<string, Take>>({});
  const [compare, setCompare] = useState<'pair' | 'single' | 'wipe'>('pair');
  const video = d.kind === 'video_gen';
  const busy = !!d.receipt || d.status === 'queued' || d.status === 'running';
  const selected = files[items[index]];
  const showBoth = compare !== 'single' && current >= 0 && current !== index;
  const base = files[items[current]];
  const dual = showBoth && compare === 'wipe' && !!base?.url && !!selected?.url;
  const skip = (n: number) => setIndex((prev) => (prev + n + items.length) % items.length);
  const failed = (rel: string) =>
    setFiles((data) => ({ ...data, [rel]: { rel, error: '当前文件无法预览，请检查项目素材。' } }));
  useEffect(() => {
    if (!open || !project) return;
    let closed = false;
    const box = dialog.current;
    box?.showModal();
    setFiles({});
    let cursor = 0;
    async function load() {
      while (!closed && cursor < items.length) {
        const rel = items[cursor++];
        try {
          const result = await window.studio.media.resolveTake(project!, rel);
          if (closed) return;
          const info =
            result.ok && result.data
              ? result.data
              : { rel, error: '本机找不到这一版，请检查文件是否被移动。' };
          setFiles((f) => ({ ...f, [rel]: info }));
        } catch {
          if (!closed) failed(rel);
        }
      }
    }
    void Promise.all([load(), load(), load()]);
    return () => {
      closed = true;
      box?.close();
    };
  }, [open, project, items]);
  useEffect(() => {
    dialog.current
      ?.querySelector('nav [aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index, open]);
  if (!project) return null;
  const accept = () => {
    if (!selected?.url || busy || !project || useStudioStore.getState().activeProjectName !== project) return;
    if (current !== index) {
      const patch: Partial<CanvasNodeData> = {
        mediaRel: selected.rel,
        mediaDurationSec: undefined,
        previewVideoUrl: video ? selected.url : undefined,
        previewImageUrl: video ? undefined : selected.url,
        mediaWidth: undefined,
        mediaHeight: undefined,
        resolutionLabel: undefined,
        takeHint: undefined,
        status: 'done',
        errorMessage: undefined,
        generatedFiles: items,
      };
      onUpdate(node.id, patch);
      onNotify('success', '已应用第 ' + (index + 1) + ' 版，其他版本仍保留在项目里。');
    } else if (d.takeHint) onUpdate(node.id, { takeHint: undefined });
    setOpen(false);
  };
  return (
    <>
      <div className="takes-strip">
        <AttachShot node={node} project={project} disabled={busy} onUpdate={onUpdate} onNotify={onNotify} />
        {items.length > 1 || (items.length && current < 0) ? (
          <button
            type="button"
            className="takes-open"
            disabled={busy}
            onClick={() => {
              setIndex(current === 0 ? 1 : 0);
              setCompare('pair');
              setOpen(true);
            }}
          >
            <Layers3 size={14} />
            {items.length} 个版本　{items.length > 1 ? '对比与选择' : '选择版本'}
          </button>
        ) : null}
        {d.takeHint && (
          <>
            <span title={d.takeHint}>{d.takeHint}</span>
            <button
              type="button"
              aria-label="知道了"
              onClick={() => onUpdate(node.id, { takeHint: undefined })}
            >
              <X size={14} />
            </button>
          </>
        )}
      </div>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="takes-modal"
            aria-labelledby="takes-title"
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === dialog.current) setOpen(false);
            }}
            onCancel={(e) => {
              e.preventDefault();
              setOpen(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (
                e.target instanceof HTMLVideoElement ||
                e.target instanceof HTMLInputElement ||
                e.target instanceof HTMLSelectElement
              )
                return;
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                skip(e.key === 'ArrowLeft' ? -1 : 1);
              }
            }}
          >
            <section>
              <header>
                <Layers3 size={18} />
                <h2 id="takes-title">{d.title} · 选择版本</h2>
                <div className="takes-modes" role="group" aria-label="对比模式">
                  <button
                    type="button"
                    aria-pressed={compare === 'single'}
                    onClick={() => setCompare('single')}
                  >
                    <GalleryHorizontalEnd size={14} />
                    单独
                  </button>
                  <button
                    type="button"
                    aria-pressed={compare === 'pair'}
                    disabled={current < 0 || items.length < 2}
                    onClick={() => {
                      if (current === index) skip(1);
                      setCompare('pair');
                    }}
                  >
                    <Columns2 size={14} />
                    并排
                  </button>
                  <button
                    type="button"
                    aria-pressed={compare === 'wipe'}
                    disabled={current < 0 || items.length < 2}
                    onClick={() => {
                      if (current === index) skip(1);
                      setCompare('wipe');
                    }}
                  >
                    <SplitSquareHorizontal size={14} />
                    {video ? '同步' : '滑动'}
                  </button>
                </div>
                <button type="button" aria-label="关闭" onClick={() => setOpen(false)}>
                  <X size={18} />
                </button>
              </header>
              <div className="takes-pair">
                {dual ? (
                  video ? (
                    <DualPlayback
                      key={selected.rel}
                      before={base}
                      after={selected}
                      selected={index + 1}
                      active={current + 1}
                      onFailure={failed}
                    />
                  ) : (
                    <Wipe
                      key={selected.rel}
                      before={base}
                      after={selected}
                      selected={index + 1}
                      active={current + 1}
                      onFailure={failed}
                    />
                  )
                ) : (
                  <>
                    {showBoth && (
                      <TakePreview
                        item={files[items[current]]}
                        caption={'当前 · 第 ' + (current + 1) + ' 版'}
                        video={video}
                        onFailure={failed}
                      />
                    )}
                    <TakePreview
                      item={selected}
                      caption={(current === index ? '当前' : '候选') + ' · 第 ' + (index + 1) + ' 版'}
                      video={video}
                      onFailure={failed}
                    />
                  </>
                )}
              </div>
              <nav aria-label="素材版本">
                <button type="button" aria-label="上一版" onClick={() => skip(-1)}>
                  <ChevronLeft size={18} />
                </button>
                <div>
                  {items.map((rel, i) => (
                    <button
                      type="button"
                      key={rel}
                      aria-pressed={index === i}
                      onClick={() => setIndex(i)}
                      title={rel}
                    >
                      {files[rel]?.url && !video && <img src={files[rel].url} alt="" loading="lazy" />}
                      {current === i && <Check size={13} />}第 {i + 1} 版
                    </button>
                  ))}
                </div>
                <button type="button" aria-label="下一版" onClick={() => skip(1)}>
                  <ChevronRight size={18} />
                </button>
              </nav>
              <footer>
                <span>{d.takeHint || '切换只更换画布里的素材。提示词和已有版本都会保留。'}</span>
                <button type="button" onClick={() => setOpen(false)}>
                  取消
                </button>
                <button
                  type="button"
                  disabled={!selected?.url || busy}
                  className="takes-apply"
                  onClick={accept}
                >
                  <CopyCheck size={15} />
                  {current === index ? '保留当前版' : '用这一版'}
                </button>
              </footer>
            </section>
          </dialog>,
          document.body
        )}
    </>
  );
}
