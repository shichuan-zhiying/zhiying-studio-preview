import React, { useState } from 'react';
import {
  AudioLines,
  Download,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Expand,
  Film,
  Focus,
  Image as ImageIcon,
  Maximize2,
  PanelsTopLeft,
  Search,
  Settings2,
  X,
  XCircle,
  Columns2,
  Minimize2,
  Clapperboard,
  Pause,
  Play,
  Volume2,
  VolumeOff,
  ChevronDown,
} from 'lucide-react';
import type { Shot, ShotCatalog } from '@shared/canvas-shots';
import { matchingShots, sec, timeLabel } from '@shared/canvas-shots';
import { Sheet } from './StudioLaunch';
import './shot-inspector.css';

type Change = (id: string, text: string) => void;
type InspectorActions = {
  recover: (id: string) => void;
  edit: Change;
  advanced: (id: string) => void;
  compare: () => void;
  reveal: (id: string) => void;
  close: () => void;
};
const count = (v: number) => String(v).padStart(2, '0');
const label = (s: Shot) =>
  s.sound ? '音频' : s.movie ? '视频' : s.reference ? '参考图' : s.thumb ? '静帧' : '待制作';
const statusText = {
  idle: '待制作',
  error: '生成失败',
  queued: '排队中',
  running: '生成中',
  stale: '参数已更改',
  done: '已完成',
};
function sequence(catalog: ShotCatalog, shot: Shot) {
  return catalog.videos.includes(shot) ? catalog.videos : catalog.images.includes(shot) ? catalog.images : [];
}

function Notes({
  shot,
  recover,
  edit,
  advanced,
  reveal,
  compare,
  inRoom = false,
}: Omit<InspectorActions, 'close'> & { shot: Shot; inRoom?: boolean }) {
  const { node, upstream } = shot,
    d = node.data;
  const [copied, setCopied] = useState<'ok' | 'error'>();
  const textarea = React.useRef<HTMLTextAreaElement>(null);
  const editable = !d.isImportedMedia && ['video_gen', 'image_gen', 'asset', 'audio_voice'].includes(d.kind);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d.prompt ?? '');
      setCopied('ok');
    } catch {
      textarea.current?.focus();
      textarea.current?.select();
      setCopied('error');
    }
    setTimeout(() => setCopied(undefined), 1600);
  };
  const locked = Boolean(d.syncConflict);
  return (
    <>
      <div className="zi-fields">
        <div className="zi-heading">
          <h3>{shot.title}</h3>
          <div>
            <span data-tone={d.status}>
              {d.isImportedMedia
                ? '已导入'
                : d.recoveryReceipt && !d.receipt
                  ? '可取回'
                  : statusText[d.status] || label(shot)}
            </span>
            {d.aspectRatio && <span>{d.aspectRatio}</span>}
            {d.durationSec != null && <span>{sec(shot.duration)}</span>}
            {d.resolutionLabel && <span>{d.resolutionLabel}</span>}
          </div>
        </div>
        {locked && (
          <button className="zi-diff" onClick={compare}>
            <CircleAlert size={14} />
            有文档修改待核对 <ArrowUpRight size={14} />
          </button>
        )}
        {d.recoveryReceipt && !d.receipt && d.kind === 'video_gen' && !d.isImportedMedia ? (
          <div className="zi-fetch-box">
            <strong>{d.mediaRel ? '仍有候选视频可取回' : '保留了原任务'}</strong>
            <p>{d.errorMessage || d.takeHint || '下载尚未完成。'}</p>
            <button type="button" onClick={() => recover(shot.node.id)}>
              <Download size={14} />
              取回视频
            </button>
            <small>只查询并下载，不会重新生成。</small>
          </div>
        ) : d.errorMessage && d.status === 'error' ? (
          <p className="zi-fault">{d.errorMessage}</p>
        ) : null}
        {(editable || d.prompt) && (
          <div className="zi-notes">
            <div className="zi-label">
              <strong>
                {d.kind === 'audio_voice' ? '声音文案' : d.isImportedMedia ? '素材说明' : '提示词'}
              </strong>
              <small>{(d.prompt || '').length}</small>
              {copied && <small role="status">{copied === 'ok' ? '已复制' : '请按 Ctrl+C'}</small>}
              <button className="zs-tool" onClick={copy} disabled={!d.prompt} title="复制提示词">
                {copied === 'ok' ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
            <textarea
              ref={textarea}
              spellCheck={false}
              aria-label="当前节点的提示词"
              readOnly={!editable}
              value={d.prompt || ''}
              onChange={(e) => edit(node.id, e.target.value)}
              placeholder={
                d.kind === 'video_gen'
                  ? '写下镜头怎么动、主体做什么…'
                  : d.kind === 'audio_voice'
                    ? '写下声音内容…'
                    : '写下主体、场景、构图和光线…'
              }
            />
          </div>
        )}
        {upstream.length > 0 && (
          <div className="zi-sources">
            <div className="zi-label">
              <strong>上游参考</strong>
              <small>{upstream.length}</small>
            </div>
            <div>
              {upstream.map((n) => (
                <button key={n.id} title={'定位到 ' + n.data.title} onClick={() => reveal(n.id)}>
                  {n.data.previewImageUrl ? (
                    <img src={n.data.previewImageUrl} alt="" />
                  ) : n.data.kind === 'audio_voice' ? (
                    <AudioLines size={19} />
                  ) : (
                    <PanelsTopLeft size={19} />
                  )}
                  <span>{n.data.title}</span>
                  <ArrowUpRight size={14} />
                </button>
              ))}
            </div>
          </div>
        )}
        {d.sharedPrompt && (
          <details>
            <summary>
              <ChevronDown size={13} />
              公共提示词
            </summary>
            <p>{String(d.sharedPrompt)}</p>
          </details>
        )}
      </div>
      <footer className="zi-tools">
        {inRoom && (
          <button className={editable ? 'zs-neutral' : 'zs-ink'} onClick={() => reveal(node.id)}>
            <Focus size={15} />
            定位画布
          </button>
        )}
        {editable && (
          <button className="zs-ink" onClick={() => advanced(node.id)}>
            <Settings2 size={15} />
            生成设置
          </button>
        )}
        {!inRoom && !editable && <span>本地素材</span>}
      </footer>
    </>
  );
}

function Stepper({ items, at, step }: { items: Shot[]; at: number; step: (at: number) => void }) {
  if (items.length < 2 || at < 0) return null;
  return (
    <div className="zi-step">
      <button className="zs-tool" disabled={at <= 0} title="上一个" onClick={() => step(at - 1)}>
        <ChevronLeft size={16} />
      </button>
      <span>
        {count(at + 1)} / {count(items.length)}
      </span>
      <button
        className="zs-tool"
        disabled={at + 1 >= items.length}
        title="下一个"
        onClick={() => step(at + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

export function ShotInspector({
  shot,
  catalog,
  monitor,
  playing,
  ...actions
}: InspectorActions & { shot: Shot; catalog: ShotCatalog; monitor: (id: string) => void; playing: boolean }) {
  const candidates = sequence(catalog, shot);
  const media = React.useRef<HTMLMediaElement | null>(null);
  React.useEffect(() => {
    if (!playing) media.current?.pause();
  }, [playing]);
  const playable = candidates.length > 0;
  const [failed, fail] = useState(false);
  return (
    <aside className="zi-info zi-inspector" aria-label="节点检查器">
      <header>
        {shot.sound ? (
          <AudioLines size={16} />
        ) : catalog.videos.includes(shot) ? (
          <Film size={16} />
        ) : (
          <ImageIcon size={16} />
        )}
        <b>{shot.sound ? '声音' : catalog.videos.includes(shot) ? '镜头' : '图像'}</b>
        <Stepper
          items={candidates}
          at={candidates.indexOf(shot)}
          step={(at) => actions.reveal(candidates[at].node.id)}
        />
        <button title="关闭检查器  Esc" className="zs-tool" onClick={actions.close}>
          <X size={17} />
        </button>
      </header>
      {(shot.movie || shot.thumb || shot.sound) && (
        <div className={'zi-frame' + (shot.sound ? ' zi-sound' : '')}>
          {shot.sound ? (
            <audio
              ref={(n) => {
                media.current = n;
              }}
              controls
              src={shot.sound}
              preload="metadata"
            />
          ) : shot.movie && !failed ? (
            <video
              ref={(n) => {
                media.current = n;
              }}
              src={shot.movie}
              poster={shot.thumb}
              playsInline
              controls
              preload="metadata"
              onError={() => fail(true)}
            />
          ) : shot.thumb ? (
            <button onClick={() => monitor(shot.node.id)} title="大图浏览">
              <img src={shot.thumb} alt="" />
            </button>
          ) : (
            <small>暂时无法读取此素材</small>
          )}
          {shot.reference && <small>{shot.node.data.refImages?.length ? '参考图' : '上游参考'}</small>}
          {playable && (
            <button
              className="zi-expand"
              title="进入镜头浏览  F6"
              onClick={() => {
                media.current?.pause();
                monitor(shot.node.id);
              }}
            >
              <Expand size={15} />
            </button>
          )}
        </div>
      )}
      <Notes {...actions} shot={shot} />
    </aside>
  );
}

function Player({
  shot,
  running,
  play,
  end,
  muted,
  mute,
  wide,
  resize,
}: {
  shot: Shot;
  running: boolean;
  play: (b: boolean) => void;
  end: () => void;
  muted: boolean;
  mute: (b: boolean) => void;
  wide: boolean;
  resize: () => void;
}) {
  const video = React.useRef<HTMLVideoElement>(null);
  const [error, fail] = useState<'video' | 'photo'>();
  const [elapsed, tick] = useState(0),
    [total, dur] = useState(shot.duration);
  const elapse = React.useRef(0),
    finish = React.useRef(end);
  finish.current = end;
  const film = !!shot.movie && !error;
  const poster = error !== 'photo' ? shot.thumb : undefined;
  const seek = (t: number) => {
    elapse.current = t;
    tick(t);
    if (video.current) video.current.currentTime = t;
  };
  React.useEffect(() => {
    const v = video.current;
    if (v && film) {
      if (running) {
        if (v.ended) v.currentTime = 0;
        let alive = true;
        v.play().catch((e) => {
          if (alive && e.name !== 'AbortError') play(false);
        });
        return () => {
          alive = false;
          v.pause();
        };
      }
      v.pause();
      return;
    }
    if (!running) return;
    if (elapse.current >= total) elapse.current = 0;
    let id = 0,
      last = performance.now(),
      base = elapse.current;
    const draw = (now: number) => {
      const t = Math.min(total, base + (now - last) / 1000);
      elapse.current = t;
      tick(t);
      if (t >= total) finish.current();
      else id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [running, film, total, play]);
  return (
    <div className="zi-screen">
      <div className="zi-theatre">
        {poster && <img key={poster} alt="" className="zi-glow" src={poster} aria-hidden />}
        <button className="zi-picture" aria-label={running ? '暂停' : '播放'} onClick={() => play(!running)}>
          {film ? (
            <video
              ref={video}
              src={shot.movie}
              poster={poster}
              playsInline
              preload="metadata"
              muted={muted}
              onLoadedMetadata={(e) => {
                const length = e.currentTarget.duration;
                if (Number.isFinite(length) && length > 0) dur(length);
              }}
              onError={() => {
                fail('video');
                dur(shot.duration);
                tick(0);
                elapse.current = 0;
              }}
              onTimeUpdate={(e) => tick(e.currentTarget.currentTime)}
              onEnded={end}
            />
          ) : poster ? (
            <img src={poster} alt={shot.title} onError={() => fail('photo')} />
          ) : (
            <span className="zi-unshot">
              <Clapperboard size={29} />
              <b>{shot.title}</b>
              <span>{shot.node.data.prompt?.trim().slice(0, 155) || '还没有画面'}</span>
            </span>
          )}
          {!running && film && (
            <span className="zi-playmark">
              <Play size={21} fill="currentColor" />
            </span>
          )}
          <span className="zi-slate">
            {error ? (poster ? '视频不可用 · 静帧' : '媒体不可用') : label(shot)}
          </span>
        </button>
      </div>
      <div className="zi-controls">
        <button
          className="zs-tool"
          onClick={() => play(!running)}
          title={running ? '暂停  空格' : '顺序播放  空格'}
        >
          {running ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <time>{timeLabel(elapsed)}</time>
        <input
          aria-label="镜头播放进度"
          type="range"
          min={0}
          max={total}
          step="0.01"
          value={Math.min(total, elapsed)}
          style={{ '--pos': Math.min(100, (elapsed / total) * 100) + '%' } as React.CSSProperties}
          onChange={(e) => {
            play(false);
            seek(Number(e.target.value));
          }}
        />
        <time>{timeLabel(total)}</time>
        {film && (
          <button
            className="zs-tool"
            aria-pressed={!muted}
            onClick={() => mute(!muted)}
            title={muted ? '启用片段声音' : '静音'}
          >
            {muted ? <VolumeOff size={16} /> : <Volume2 size={16} />}
          </button>
        )}
        <button
          className="zs-tool"
          aria-pressed={wide}
          title={wide ? '显示检查器' : '收起检查器'}
          onClick={resize}
        >
          {wide ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>
    </div>
  );
}

export function ShotMonitor({
  catalog,
  initial,
  project,
  ...actions
}: InspectorActions & {
  catalog: ShotCatalog;
  initial: string;
  project: string;
}) {
  const [images, showImages] = useState(
    () => catalog.images.some((n) => n.node.id === initial) || !catalog.videos.length
  );
  const all = images ? catalog.images : catalog.videos;
  const [active, select] = useState(initial),
    [query, search] = useState('');
  const shots = React.useMemo(() => matchingShots(all, query), [all, query]);
  const [running, play] = useState(false),
    [wide, expand] = useState(false),
    [muted, mute] = useState(true);
  const at = Math.max(
      0,
      shots.findIndex((s) => s.node.id === active)
    ),
    current = shots[at];
  const [pinned, pin] = useState<string | null>(null);
  const reference = pinned ? catalog.items.get(pinned) : null;
  const bar = React.useRef<HTMLDivElement>(null);
  const filter = React.useRef<HTMLInputElement>(null);
  const jump = (pos: number) => {
    if (!shots[pos]) return;
    play(false);
    select(shots[pos].node.id);
  };
  const part = (kind: boolean) => {
    showImages(kind);
    play(false);
    search('');
    select('');
  };
  React.useEffect(() => {
    const b = bar.current,
      thumb = b?.querySelector<HTMLElement>('[aria-current=true]');
    if (b && thumb) {
      const start = thumb.offsetLeft;
      if (start < b.scrollLeft || start + thumb.clientWidth > b.scrollLeft + b.clientWidth)
        b.scrollTo({
          left: start - (b.clientWidth - thumb.clientWidth) * 0.5,
          behavior: window.matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
        });
    }
  }, [at, images, query]);
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.isComposing || !document.querySelector('dialog.zi-room[open]')) return;
      const target = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        filter.current?.focus();
        filter.current?.select();
        return;
      }
      if (
        (target.closest?.('textarea,input,[contenteditable=true]') && e.key !== 'F6') ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey
      )
        return;
      if (e.key === 'Escape' && reference) pin(null);
      else if (e.key === 'ArrowRight') jump(at + 1);
      else if (e.key === 'ArrowLeft') jump(at - 1);
      else if (e.key === 'Home') jump(0);
      else if (e.key === 'End') jump(shots.length - 1);
      else if (e.key === ' ' && current) {
        if (!e.repeat) play((p) => !p);
      } else if (e.key === 'F6') actions.close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    const pause = () => play(false);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', pause);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', pause);
    };
  });
  return (
    <Sheet style="zi-room" title="镜头浏览" close={actions.close}>
      <header className="zi-monhead">
        <span>
          <Clapperboard size={17} />
          <b>镜头浏览</b>
          <i>/</i>
          <span title={project}>{project}</span>
        </span>
        <div className="zi-modes">
          {catalog.videos.length > 0 && (
            <button aria-pressed={!images} onClick={() => part(false)}>
              <Film size={14} />
              镜头 {catalog.videos.length}
            </button>
          )}
          {catalog.images.length > 0 && (
            <button aria-pressed={images} onClick={() => part(true)}>
              <ImageIcon size={14} />
              图片 {catalog.images.length}
            </button>
          )}
        </div>
        <label className="zi-filter">
          <Search size={14} />
          <input
            type="text"
            ref={filter}
            value={query}
            onChange={(e) => {
              play(false);
              search(e.target.value);
              select('');
            }}
            placeholder="搜编号、标题、提示词"
            aria-label="搜索镜头"
          />
          {query ? (
            <button title="清空搜索" onClick={() => search('')}>
              <XCircle size={15} />
            </button>
          ) : (
            <kbd>Ctrl F</kbd>
          )}
        </label>
      </header>
      {current ? (
        <>
          <div className="zi-stage" data-split={!!reference}>
            {reference && (
              <div className="zi-reference">
                <header>
                  <span>A</span>
                  <strong>{reference.title}</strong>
                  <button title="取消固定" aria-label="取消固定" onClick={() => pin(null)}>
                    <X size={16} />
                  </button>
                </header>
                <div>
                  {reference.movie ? (
                    <video
                      src={reference.movie}
                      poster={reference.thumb}
                      controls
                      muted
                      playsInline
                      preload="metadata"
                    />
                  ) : (
                    <img alt={reference.title} src={reference.thumb} />
                  )}
                </div>
              </div>
            )}
            <Player
              key={'player:' + current.node.id}
              shot={current}
              running={running}
              play={play}
              muted={muted}
              mute={mute}
              wide={wide}
              resize={() => expand(!wide)}
              end={() => {
                if (shots[at + 1]) select(shots[at + 1].node.id);
                else play(false);
              }}
            />
            {!wide && (
              <aside className="zi-info" key={'info:' + current.node.id}>
                <header>
                  <b>
                    {images ? '图片' : '镜头'} {count(all.indexOf(current) + 1)}
                  </b>
                  <Stepper items={shots} at={at} step={jump} />
                </header>
                <Notes
                  inRoom
                  {...actions}
                  edit={(id, txt) => {
                    if (query) {
                      select(id);
                      search('');
                    }
                    actions.edit(id, txt);
                  }}
                  shot={current}
                />
              </aside>
            )}
          </div>
          <div className="zi-reel">
            <div className="zi-reelline">
              <button
                className="zi-compare"
                title={reference ? '恢复单画面  Esc' : '固定当前画面，再选一个镜头或图片对照'}
                disabled={!reference && !current.thumb && !current.movie}
                aria-pressed={!!reference}
                onClick={() => {
                  play(false);
                  if (reference) pin(null);
                  else {
                    pin(current.node.id);
                    if (shots.length > 1) jump((at + 1) % shots.length);
                  }
                }}
              >
                <Columns2 size={14} />
                {reference ? '退出对照' : '固定对照'}
              </button>
              {reference && <b className="zi-letter">B</b>}
              <strong>{current.title}</strong>
              <span>
                {shots.length} {images ? '张' : '镜'}
                {!images && '　·　计划 ' + timeLabel(shots.reduce((total, s) => total + s.duration, 0))}
              </span>
              <span className="zi-keys">
                <kbd>←</kbd>
                <kbd>→</kbd> 切换　<kbd>空格</kbd> 连播
              </span>
              {wide && <Stepper items={shots} at={at} step={jump} />}
            </div>
            <div
              className="zi-film"
              ref={bar}
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && bar.current)
                  bar.current.scrollLeft += e.deltaY;
              }}
            >
              {shots.map((shot, i) => (
                <button
                  key={shot.node.id}
                  data-fixed={shot.node.id === pinned}
                  onClick={() => jump(i)}
                  title={shot.title + (shot.reference ? ' · 参考图' : '')}
                  aria-current={i === at}
                  aria-label={shot.title}
                >
                  {shot.thumb ? (
                    <img loading="lazy" src={shot.thumb} alt="" />
                  ) : shot.movie ? (
                    <video src={shot.movie} preload="metadata" muted playsInline />
                  ) : (
                    <span>{shot.title}</span>
                  )}
                  <b>{count(all.indexOf(shot) + 1)}</b>
                  {!images && <small>{Math.round(shot.duration * 1000) / 1000}s</small>}
                  {shot.node.data.syncConflict === true && <i aria-label="待核对" />}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="zi-none">
          <Search size={23} />
          <strong>没有匹配的{images ? '图片' : '镜头'}</strong>
          <button
            className="zs-neutral"
            onClick={() => {
              search('');
              filter.current?.focus();
            }}
          >
            清空搜索
          </button>
        </div>
      )}
    </Sheet>
  );
}
