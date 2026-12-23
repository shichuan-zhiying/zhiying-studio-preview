import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  FileInput,
  MessageSquarePlus,
  MessageSquareText,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  countOpen,
  feedbackKey,
  readReview,
  resolveComment,
  reviewRows,
  type ReelInfo,
  type ReviewSheet,
} from '@shared/review';
import type { CanvasFlowNode, TimelineClipItem } from '@shared/canvas-types';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { clockFrame, frameIn, nearestFrame, shotAt, type CutScale } from './cutFrames';
import { addCutNote, type CutMarker } from './cutNotes';
import { CutStill } from './CutStill';
import './review-desk.css';

type Props = {
  node: CanvasFlowNode;
  nodes: Map<string, CanvasFlowNode>;
  clips: TimelineClipItem[];
  scale: CutScale;
  frame: number;
  reel?: ReelInfo;
  failed: boolean;
  pause: () => void;
  jump: (frame: number) => void;
  change: (sheets: ReviewSheet[]) => void;
  movie: () => void;
  busy: boolean;
};
export type ReviewDeskHandle = { write: () => void; show: (pin?: CutMarker) => void };
const issued = (s: ReviewSheet) =>
  new Date(s.sent).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
function stats(s: ReviewSheet) {
  const okay = s.shots.filter((c) => c.accepted).length;
  const revise = s.shots.filter((c) => c.notes.length).length;
  return okay + ' 镜通过 · ' + revise + ' 镜有意见 · ' + (s.shots.length - revise - okay) + ' 镜未审';
}

export const ReviewDesk = forwardRef<ReviewDeskHandle, Props>(function ReviewDesk(
  { node, nodes, clips, frame, scale, reel, failed, pause, jump, change, movie, busy },
  ref
) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState(0);
  const [warning, warn] = useState('');
  const [pending, preview] = useState<ReviewSheet>();
  const [deleting, remove] = useState(false);
  const [filter, only] = useState<'all' | 'open' | 'changed'>('all');
  const [pin, highlightPin] = useState<CutMarker>();
  const [hover, highlight] = useState(false);
  const [writing, compose] = useState(false);
  const [body, type] = useState('');
  const [at, freeze] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const outside = useRef(false);
  const request = useRef(0);
  const project = useStudioStore((s) => s.activeProjectName);
  const { reviews = [] } = node.data;
  const selectedIndex = Math.min(selected, Math.max(0, reviews.length - 1));
  const active = pending || reviews[selectedIndex];
  const total = countOpen(reviews);
  const rows = useMemo(() => (active && reel ? reviewRows(active, reel) : []), [active, reel]);
  const alerts = rows.filter((s) => s.changed || !s.clip).length;
  const lines =
    pending || filter === 'all'
      ? rows
      : filter === 'open'
        ? rows.filter((s) => s.notes.some((n) => !n.resolved))
        : rows.filter((s) => s.changed || !s.clip);
  const index = shotAt(scale, at);
  const clip = clips[index];
  const origin = clip && nodes.get(clip.sourceNodeId || clip.id);
  function close() {
    request.current++;
    setOpen(false);
    preview(undefined);
    remove(false);
    warn('');
    highlight(false);
    highlightPin(undefined);
    type('');
    compose(false);
  }
  function dismiss() {
    if (writing && body.trim()) {
      warn('批注尚未保存。点击「取消」放弃这条批注。');
      return;
    }
    close();
  }
  function show(marker?: CutMarker) {
    pause();
    only('all');
    setOpen(true);
    highlightPin(marker);
    if (marker)
      select(
        Math.max(
          0,
          reviews.findIndex((s) => feedbackKey(s) === marker.key)
        )
      );
  }
  function write() {
    if (!clips.length) return;
    show();
    warn('');
    remove(false);
    compose(true);
    freeze(Math.min(frame, scale.length - 1));
  }
  useImperativeHandle(ref, () => ({ write, show }));

  function save() {
    if (!reel || !body.trim()) return;
    try {
      change(addCutNote(reviews, reel, scale, at, body));
      select(0);
      close();
    } catch (e) {
      warn(e instanceof Error ? e.message : '无法保存批注。');
    }
  }
  function visit(f?: number) {
    if (f === undefined || pending) return;
    close();
    jump(f);
  }
  useLayoutEffect(() => {
    if (!open) return;
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, [open]);
  useLayoutEffect(() => {
    if (writing) text.current?.focus();
    if (open && pin)
      dialog.current?.querySelector<HTMLElement>('[data-pin-focus]')?.scrollIntoView({ block: 'center' });
  }, [open, writing, pin, reel]);
  useEffect(() => {
    if (open && failed) warn('无法读取当前时间线，请关闭后再试。');
  }, [open, failed]);

  async function load(f?: File) {
    if (!f || !reel || writing || !clips.length) return;
    const id = ++request.current;
    warn('');
    remove(false);
    preview(undefined);
    highlightPin(undefined);
    only('all');
    try {
      if (!/\.json$/i.test(f.name) || f.size > 2_000_000)
        throw Error('请选择审片人下载的 JSON 文件，最大 2 MB。');
      const next = readReview(await f.text(), reel);
      if (
        request.current !== id ||
        !dialog.current?.open ||
        useStudioStore.getState().activeProjectName !== project
      )
        return;
      const i = reviews.findIndex((s) => feedbackKey(s) === feedbackKey(next));
      if (i !== -1) {
        select(i);
        warn('这份反馈已导入，已为你定位到原记录。');
        return;
      }
      if (reviews.length >= 30) throw Error('此剪辑器已收录 30 份反馈，请先移除不再需要的记录。');
      preview(next);
    } catch (e) {
      if (request.current === id) warn(e instanceof Error ? e.message : '反馈文件暂时无法读取。');
    }
  }
  function apply() {
    if (!pending) return;
    change([pending, ...reviews]);
    select(0);
    preview(undefined);
    warn('');
  }
  function adjust(key: string, n: number) {
    if (!pending) change(reviews.map((s, i) => (i === selectedIndex ? resolveComment(s, key, n) : s)));
  }
  if (!project) return null;
  return (
    <>
      <button type="button" data-review-open onClick={() => show()} title="导入审片反馈，按时间码定位">
        <MessageSquareText />
        <span className="cut-label">审片</span>
        {total > 0 && <b className="review-badge">{total}</b>}
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className={'review-desk' + (writing ? ' rd-composer' : '')}
            aria-labelledby="review-head"
            onCancel={(e) => {
              e.preventDefault();
              dismiss();
            }}
            onPointerDown={(e) => {
              outside.current = e.target === dialog.current;
              e.stopPropagation();
            }}
            onWheel={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.nativeEvent.isComposing) return;
              if (writing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                save();
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (outside.current && e.target === dialog.current) dismiss();
              outside.current = false;
            }}
            onDragOver={(e) => {
              e.stopPropagation();
              e.preventDefault();
              highlight(!writing);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) highlight(false);
            }}
            onDrop={(e) => {
              e.stopPropagation();
              e.preventDefault();
              highlight(false);
              void load(e.dataTransfer.files[0]);
            }}
          >
            <section className={hover ? 'is-drag' : ''}>
              <header>
                {writing ? <MessageSquarePlus size={18} /> : <MessageSquareText size={18} />}
                <h2 id="review-head">{writing ? '添加批注' : '审片意见'}</h2>
                {!writing && (
                  <>
                    {!pending && (
                      <button disabled={!clips.length} title="在播放头添加批注  M" onClick={write}>
                        <MessageSquarePlus size={15} />
                        写批注
                      </button>
                    )}
                    <button
                      disabled={!reel || !clips.length}
                      onClick={() => file.current?.click()}
                      className="rd-import"
                    >
                      <FileInput size={15} />
                      导入反馈
                    </button>
                  </>
                )}
                <button onClick={dismiss} aria-label="关闭审片意见">
                  <X size={18} />
                </button>
                <input
                  type="file"
                  hidden
                  ref={file}
                  data-review-file
                  accept=".json,application/json"
                  onChange={(e) => {
                    void load(e.currentTarget.files?.[0]);
                    e.currentTarget.value = '';
                  }}
                />
              </header>
              {warning && (
                <div role="alert" className="rd-alert">
                  {warning}
                </div>
              )}
              {writing ? (
                <>
                  {clip && (
                    <div className="rd-shot">
                      <CutStill node={origin} clip={clip} offset={(at - scale.spans[index].from) / 25} />
                      <div>
                        <b>{clip.title}</b>
                        <span>
                          第 {index + 1} 段　·　<time>{clockFrame(at)}</time>
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="rd-edit">
                    <textarea
                      ref={text}
                      rows={4}
                      maxLength={600}
                      value={body}
                      aria-label="批注内容"
                      placeholder="这一帧有什么需要调整？"
                      onChange={(e) => {
                        type(e.target.value);
                        warn('');
                      }}
                    />
                    <small>{body.length} / 600</small>
                  </div>
                  <footer>
                    <span>按 Ctrl + Enter 保存到这个剪辑器</span>
                    <button onClick={close}>取消</button>
                    <button className="rd-main" disabled={!body.trim() || !reel || !clip} onClick={save}>
                      保存批注
                    </button>
                  </footer>
                </>
              ) : active ? (
                <>
                  <div className="rd-choice">
                    {pending ? (
                      <strong>
                        待导入　{active.reviewer} · {issued(active)}
                      </strong>
                    ) : (
                      <select
                        value={selectedIndex}
                        aria-label="选择审片记录"
                        onChange={(e) => {
                          select(Number(e.target.value));
                          remove(false);
                          warn('');
                          only('all');
                          highlightPin(undefined);
                        }}
                      >
                        {reviews.map((s, i) => (
                          <option key={feedbackKey(s)} value={i}>
                            {s.reviewer} · {issued(s)} · {countOpen([s])} 条待处理
                          </option>
                        ))}
                      </select>
                    )}
                    <span>{stats(active)}</span>
                    {!pending && (
                      <button aria-label="移除这份反馈" onClick={() => remove(!deleting)}>
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                  {deleting && !pending && (
                    <div className="rd-confirm">
                      <span>将从这个剪辑器移除整份反馈。已导入的原文件会保留。</span>
                      <button onClick={() => remove(false)}>取消</button>
                      <button
                        className="rd-main"
                        onClick={() => {
                          change(reviews.filter((_, i) => i !== selectedIndex));
                          remove(false);
                          select(0);
                          only('all');
                          warn('');
                        }}
                      >
                        确认移除
                      </button>
                    </div>
                  )}
                  {alerts > 0 && (
                    <p className="rd-alert">
                      {alerts} 个片段已变化或移出时间线。旧版通过记录仅供参考，请重新核对。
                    </p>
                  )}
                  {!pending && (
                    <div className="rd-tabs">
                      <button aria-pressed={filter === 'all'} onClick={() => only('all')}>
                        全部镜头
                      </button>
                      <button aria-pressed={filter === 'open'} onClick={() => only('open')}>
                        待处理 {countOpen([active])}
                      </button>
                      {alerts > 0 && (
                        <button aria-pressed={filter === 'changed'} onClick={() => only('changed')}>
                          版本有变 {alerts}
                        </button>
                      )}
                    </div>
                  )}
                  <div className="rd-body" key={feedbackKey(active) + filter}>
                    {!lines.length && (
                      <p className="rd-finished">
                        <CheckCircle2 />
                        {!reel
                          ? '正在核对镜头…'
                          : filter === 'changed'
                            ? '镜头版本一致'
                            : '没有待处理的修改意见'}
                      </p>
                    )}
                    {lines.map((row) => {
                      const ready = !row.changed && row.clip;
                      const ordinal = row.clip?.ordinal;
                      const current = ordinal ? clips[ordinal - 1] : undefined;
                      const span = ordinal ? scale.spans[ordinal - 1] : undefined;
                      const node = current && nodes.get(current.sourceNodeId || current.id);
                      const outstanding = row.notes.some((n) => !n.resolved);
                      return (
                        <article key={row.key}>
                          <div className="rd-row">
                            {current && <CutStill clip={current} node={node} />}
                            <div className="rd-id">
                              <b>
                                {ordinal
                                  ? '镜头 ' + String(ordinal).padStart(2, '0')
                                  : '原镜头 ' + row.ordinal}
                                {current && '　' + current.title}
                              </b>
                              <span>
                                {ordinal && ordinal !== row.ordinal ? '原第 ' + row.ordinal + ' 镜 · ' : ''}
                                {row.clip && span
                                  ? clockFrame(span.from) + ' · ' + row.clip.duration + ' 秒'
                                  : '已移出'}
                              </span>
                            </div>
                            <em
                              className={
                                !ready
                                  ? 'old'
                                  : row.accepted || (row.notes.length && !outstanding)
                                    ? 'ok'
                                    : outstanding
                                      ? 'todo'
                                      : ''
                              }
                            >
                              {!ready
                                ? '版本有变'
                                : row.accepted
                                  ? '已通过'
                                  : outstanding
                                    ? '需修改'
                                    : row.notes.length
                                      ? '已处理'
                                      : '未审'}
                            </em>
                            {!pending && span && (
                              <button onClick={() => visit(span.from)} title="跳到片段开头">
                                <ArrowRight size={15} />
                              </button>
                            )}
                          </div>
                          {row.notes.map((note, j) => {
                            if (filter === 'open' && note.resolved && !pending) return null;
                            const f = span ? frameIn(span, note.at) : nearestFrame(row.start + note.at);
                            return (
                              <div
                                key={j}
                                className={'rd-line' + (note.resolved ? ' is-done' : '')}
                                data-pin-focus={pin?.shot === row.key && pin.index === j ? true : undefined}
                              >
                                <button
                                  className="rd-at"
                                  title="定位到这条意见"
                                  onClick={() => visit(f)}
                                  disabled={!!pending || !span}
                                >
                                  {clockFrame(f)}
                                </button>
                                <p>{note.note}</p>
                                {!pending && (
                                  <button className="rd-resolve" onClick={() => adjust(row.key, j)}>
                                    {note.resolved ? (
                                      <>
                                        <Undo2 size={14} />
                                        重新打开
                                      </>
                                    ) : (
                                      <>
                                        <Check size={14} />
                                        标为完成
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </article>
                      );
                    })}
                  </div>
                  {pending ? (
                    <footer>
                      <span>导入后可以点时间码定位，原剪辑不会改动。</span>
                      <button onClick={() => preview(undefined)}>取消</button>
                      <button className="rd-main" onClick={apply}>
                        确认导入
                      </button>
                    </footer>
                  ) : (
                    <footer>
                      <span>点时间码回到剪辑器。反馈保存在这个项目中。</span>
                      <button className="rd-main" onClick={close}>
                        完成
                      </button>
                    </footer>
                  )}
                </>
              ) : (
                <div className="rd-empty">
                  <div>
                    <MessageSquareText size={26} />
                  </div>
                  <h3>把审片意见带回时间线</h3>
                  <p>播放时按 M 写下批注，或用审片单收集同事的意见。</p>
                  <ol>
                    <li>导出 MP4 和离线审片单，按提示一起发给审片人。</li>
                    <li>把对方回传的 JSON 拖到这里，核对镜头后导入。</li>
                    <li>点时间码定位到画面，处理完一条就勾掉一条。</li>
                  </ol>
                  <button
                    className="rd-main"
                    disabled={busy || !clips.length}
                    onClick={() => {
                      close();
                      movie();
                    }}
                  >
                    导出 MP4 和审片单
                  </button>
                  {!clips.length && <p>先加入要送审的片段。</p>}
                </div>
              )}
            </section>
          </dialog>,
          document.body
        )}
    </>
  );
});
