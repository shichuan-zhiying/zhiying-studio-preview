import { DeliveryCheckPanel } from './DeliveryCheckPanel';
import type { DeliveryInput } from '@shared/delivery';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ListChecks,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  Download,
  FolderDown,
  Maximize2,
  MessageSquarePlus,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  Redo2,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData, TimelineClipItem as Clip } from '@shared/canvas-types';
import { gainForSound, moveClip, toClip, updateClip, visualNode } from '@shared/delivery';
import { describeReel, type ReelInfo } from '@shared/review';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { Glyph } from './Glyphs';
import { ReviewDesk, type ReviewDeskHandle } from './ReviewDesk';
import { CutRail } from './CutRail';
import {
  FPS,
  bound,
  canDivide,
  clockFrame,
  divideAt,
  frameSeconds,
  frameTime,
  measureCut,
  nearestFrame,
  shotAt,
  type EdgeEdit,
} from './cutFrames';
import { collectMarkers } from './cutNotes';
import './cut-timeline.css';

type Props = {
  node: CanvasFlowNode;
  nodes: CanvasFlowNode[];
  clips: Clip[];
  patch: (data: Partial<CanvasNodeData>) => void;
  close: () => void;
  undo: () => void;
  redo: () => void;
  deliver: (mode: 'movie' | 'package') => void;
  busy: boolean;
};
type Mode = 'dock' | 'wide' | 'mini';

function TimeInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
}) {
  const [draft, set] = useState(String(value));
  const cancelled = useRef(false);
  useEffect(() => set(String(value)), [value]);
  return (
    <label>
      {label}
      <span className="cut-seconds">
        <input
          type="number"
          min={0}
          step={1 / FPS}
          aria-label={label + '（秒）'}
          value={draft}
          title="按方向键逐帧微调，回车确认"
          onFocus={(e) => {
            cancelled.current = false;
            e.target.select();
          }}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.preventDefault();
              cancelled.current = e.key === 'Escape';
              e.currentTarget.closest<HTMLElement>('.cut-dock')?.focus({ preventScroll: true });
            }
          }}
          onBlur={(e) => {
            const raw = e.currentTarget.value.trim();
            if (!cancelled.current && raw && Number(raw) !== value) onCommit(Number(raw));
            set(String(value));
          }}
        />
        <small>秒</small>
      </span>
    </label>
  );
}

export function CutTimeline({
  node,
  nodes,
  clips: original,
  patch,
  close,
  undo,
  redo,
  deliver,
  busy,
}: Props) {
  const [inspection, showCheck] = useState<DeliveryInput>();
  const [position, setPosition] = useState(0);
  const [playing, play] = useState(false);
  const [mode, setMode] = useState<Mode>('dock');
  const [inspector, inspect] = useState(true);
  const [adding, add] = useState('');
  const [warning, notify] = useState('');
  const [draft, preview] = useState<EdgeEdit>();
  const [gain, setGain] = useState(gainForSound(node.data.soundtrackGain));
  const [videoInfo, measured] = useState<{ url: string; duration: number }>();
  const [reel, setReel] = useState<ReelInfo>();
  const [failed, fail] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const desk = useRef<ReviewDeskHandle>(null);
  const elapsed = useRef(0);
  const visible = useStudioStore((s) => s.activeTab === 'canvas');
  const project = useStudioStore((s) => s.activeProjectName);
  const ratio = useStudioStore(
    (s) => s.projects.find((p) => p.name === s.activeProjectName)?.meta.aspectRatio || '9:16'
  );
  const map = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const available = useMemo(() => nodes.filter((n) => visualNode(n) && !n.data.detached), [nodes]);
  const music = useMemo(() => nodes.filter((n) => n.data.previewAudioUrl), [nodes]);
  const { soundtrackId, soundtrackGain, muted, reviews } = node.data;
  const sound = music.find((n) => n.id === soundtrackId)?.data.previewAudioUrl;
  const wide = mode === 'wide';
  const mini = mode === 'mini';
  const clips = draft?.clips || original;
  const scale = useMemo(() => measureCut(clips), [clips]);
  const last = scale.length;
  const frame = bound(draft?.frame ?? position, 0, last);
  const index = shotAt(scale, frame);
  const span = scale.spans[index];
  const clip = clips[index];
  const src = clip && map.get(clip.sourceNodeId || clip.id);
  const vUrl = src?.data.previewVideoUrl;
  const image = src?.data.previewImageUrl;
  const fit = clip?.fit === 'cover' ? 'cover' : 'contain';
  const limit = vUrl
    ? videoInfo?.url === vUrl
      ? videoInfo.duration
      : (src?.data.mediaDurationSec ?? src?.data.durationSec)
    : undefined;
  const offset = span ? Math.min(span.length - 1, frame - span.from) : 0;
  const inPoint = clip?.startSec || 0;
  const frameRatio = ratio
    .split(':')
    .map(Number)
    .reduce((w, h) => w / h);
  const missing = useMemo(
    () =>
      clips.reduce<number[]>((a, c, i) => {
        const owner = map.get(c.sourceNodeId || c.id);
        if (!owner || !visualNode(owner)) a.push(i);
        return a;
      }, []),
    [clips, map]
  );
  const pins = useMemo(
    () => (reviews?.length && reel && !draft ? collectMarkers(reviews, reel, scale) : []),
    [reviews, reel, scale, draft]
  );
  const selectedPins = useMemo(
    () => (span ? pins.filter((pin) => pin.frame >= span.from && pin.frame < span.to) : []),
    [span, pins]
  );
  const canSplit = canDivide(clip, span, frame);

  useEffect(() => {
    if (!visible || (inspection && inspection.project !== project)) showCheck(undefined);
  }, [project, visible, inspection]);
  function runCheck() {
    if (!project || !visible || busy || draft || !original.length) return;
    play(false);
    showCheck({
      mode: 'movie',
      boardName: node.data.title || '剪辑器',
      project,
      nodes,
      clips: original,
      soundtrackId,
      soundtrackGain,
      muted,
      outputSize: node.data.outputSize,
    });
  }
  const title = node.data.title || '剪辑器';

  function retainKeys() {
    const active = document.activeElement;
    if (
      active instanceof HTMLButtonElement &&
      dock.current?.contains(active) &&
      !active.classList.contains('cut-handle')
    )
      dock.current.focus({ preventScroll: true });
  }
  function seek(f: number) {
    retainKeys();
    const next = bound(Math.round(f), 0, last);
    play(false);
    notify('');
    elapsed.current = frameTime(next);
    setPosition(next);
  }
  function commit(next: Clip[], f: number) {
    retainKeys();
    play(false);
    preview(undefined);
    notify('');
    patch({ timelineClips: next, timelineEdited: true });
    setPosition(bound(f, 0, measureCut(next).length));
  }
  function edit(delta: Partial<Pick<Clip, 'startSec' | 'durationSec' | 'fit'>>) {
    try {
      const next = updateClip(clips, index, delta, limit);
      const part = measureCut(next).spans[index];
      commit(next, Math.min(frame, part.to - 1));
    } catch (e) {
      notify(e instanceof Error ? e.message : '无法修改片段。');
    }
  }
  function split() {
    if (!clip || draft) return;
    try {
      commit(divideAt(clips, scale, frame, crypto.randomUUID()), frame);
    } catch (e) {
      notify(e instanceof Error ? e.message : '无法分割片段。');
    }
  }
  function reorder(from: number, to: number) {
    if (from < 0 || to < 0 || from === to || to >= clips.length || draft) return;
    const next = moveClip(clips, from, to);
    commit(next, measureCut(next).spans[to].from);
  }
  function remove() {
    if (!clip || draft) return;
    const next = clips.filter((_, i) => i !== index);
    commit(next, measureCut(next).spans[Math.min(index, next.length - 1)]?.from ?? 0);
  }
  function append(id: string) {
    const known = new Set(clips.map((c) => c.sourceNodeId || c.id));
    const added = available
      .filter((n) => (id ? n.id === id : !known.has(n.id)))
      .map((n) => ({
        ...toClip(n),
        id: crypto.randomUUID(),
      }));
    if (!added.length) {
      notify(
        available.length ? '所有可用素材都已加入。若需重复使用，请从列表选取。' : '请先导入或生成图片、视频。'
      );
      return;
    }
    commit([...clips, ...added], last);
    add('');
  }
  function toggle() {
    if (!last || draft) return;
    notify('');
    if (playing) {
      play(false);
      return;
    }
    const start = frame >= last ? 0 : frame;
    elapsed.current = frameTime(start);
    setPosition(start);
    play(true);
  }
  function saveGain(value: string) {
    const amount = Number(value) / 100;
    if (amount !== gainForSound(soundtrackGain)) patch({ soundtrackGain: amount });
  }
  function rewind(history: () => void) {
    if (draft) return;
    retainKeys();
    play(false);
    notify('');
    history();
  }
  function changeMode(next: Mode) {
    if (!draft) setMode(next);
  }
  function onKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const key = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      e.stopPropagation();
      return;
    }
    if ((mod && ['k', ',', '/', 'n', 'b'].includes(key)) || e.key === 'F11') return;
    e.stopPropagation();
    if (draft) return;
    const text =
      e.target instanceof HTMLSelectElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLInputElement && e.target.getAttribute('aria-label') !== '播放头位置');
    if (text) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (wide || mini) changeMode('dock');
      else close();
    } else if (mod && (key === 'z' || key === 'y')) {
      e.preventDefault();
      rewind(key === 'y' || e.shiftKey ? redo : undo);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      const dir = e.key === 'ArrowLeft' ? -1 : 1;
      if (e.altKey) reorder(index, index + dir);
      else seek(frame + dir * (e.shiftKey ? FPS : 1));
    } else if (!mod && !e.altKey && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      seek(e.key === 'Home' ? 0 : last);
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) toggle();
    } else if (!mod && !e.altKey && !mini && !e.repeat) {
      if (key === 's') {
        e.preventDefault();
        split();
      }
      if (key === 'm') {
        e.preventDefault();
        desk.current?.write();
      }
      if (e.key === 'Delete') {
        e.preventDefault();
        remove();
      }
    }
  }

  useLayoutEffect(() => {
    if (visible && !document.querySelector('dialog[open]')) dock.current?.focus({ preventScroll: true });
  }, [visible, mode]);
  useEffect(() => {
    if (!visible) {
      play(false);
      setMode('dock');
      preview(undefined);
    }
  }, [visible]);
  useEffect(() => {
    if (position > last && !draft) setPosition(last);
    if (!last) play(false);
  }, [position, last, draft]);
  useEffect(() => {
    if (!project) return;
    let live = true;
    setReel(undefined);
    fail(false);
    void describeReel({
      project,
      clips: original,
      nodes,
      aspectRatio: ratio,
      soundtrackId,
      muted,
      soundtrackGain,
    }).then(
      (value) => {
        if (live) setReel(value);
      },
      () => {
        if (live) fail(true);
      }
    );
    return () => {
      live = false;
    };
  }, [project, original, nodes, ratio, soundtrackId, muted, soundtrackGain]);
  useEffect(() => setGain(gainForSound(soundtrackGain)), [soundtrackGain]);
  useEffect(() => {
    if (audio.current) audio.current.volume = gain;
  }, [gain, sound]);

  // Paused scrubbing is locked to the rendered frame grid, including the last visible frame.
  const pausedAt = playing ? null : frame;
  useLayoutEffect(() => {
    const media = video.current;
    if (!media || !vUrl) return;
    const align = () => {
      const at = inPoint + frameTime(offset);
      if (Number.isFinite(media.duration) && media.duration > 0) {
        measured((info) =>
          info?.url === vUrl && info.duration === media.duration
            ? info
            : { url: vUrl, duration: media.duration }
        );
      }
      if (Number.isFinite(at) && Math.abs(media.currentTime - at) > 0.006) media.currentTime = at;
    };
    if (media.readyState >= 1) align();
    else media.addEventListener('loadedmetadata', align, { once: true });
    return () => media.removeEventListener('loadedmetadata', align);
  }, [clip?.id, inPoint, vUrl, span?.from, playing, pausedAt]);

  // A single soundtrack continues across cuts. Its gain is independent of the video's original sound.
  useEffect(() => {
    const track = audio.current;
    if (!track) return;
    if (!playing || !last) {
      track.pause();
      return;
    }
    const align = () => {
      if (!Number.isFinite(track.duration) || elapsed.current >= track.duration) return;
      if (Math.abs(track.currentTime - elapsed.current) > 0.02) track.currentTime = elapsed.current;
      void track.play().catch((e) => {
        if (e.name !== 'AbortError') notify('无法播放配乐，请检查音频。');
      });
    };
    if (track.readyState >= 1) align();
    else track.addEventListener('loadedmetadata', align, { once: true });
    return () => {
      track.removeEventListener('loadedmetadata', align);
      track.pause();
    };
  }, [playing, sound, last]);

  useEffect(() => {
    const v = video.current;
    if (!playing || !last || !span) {
      v?.pause();
      return;
    }
    let live = true;
    if (v)
      void v.play().catch((e) => {
        if (live && e.name !== 'AbortError') {
          play(false);
          notify('当前文件无法播放，请检查视频格式。');
        }
      });
    let tick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now(),
        dt = (now - tick) / 1000;
      tick = now;
      const track = audio.current;
      let t = elapsed.current + dt;
      if (v && !v.ended) {
        t = Math.max(elapsed.current, frameTime(span.from) + Math.max(0, v.currentTime - inPoint));
        if (track && track.readyState && track.duration > t && Math.abs(track.currentTime - t) > 0.18)
          track.currentTime = t;
      } else if (!v && track && !track.paused && !track.ended && track.readyState >= 2) {
        t = Math.max(elapsed.current, track.currentTime);
      }
      elapsed.current = Math.min(t, frameTime(last));
      const f = Math.min(last, Math.floor(elapsed.current * FPS + 0.0001));
      setPosition(f);
      if (f >= last) play(false);
    }, 20);
    return () => {
      live = false;
      window.clearInterval(timer);
      v?.pause();
    };
  }, [playing, clip?.id, inPoint, span?.from, sound, last, vUrl]);

  const player = (
    <button
      className="cut-play"
      disabled={!last}
      title={playing ? '暂停' : '播放时间线'}
      aria-label={playing ? '暂停' : '播放时间线'}
      onClick={toggle}
    >
      {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
    </button>
  );
  const timecode = (
    <code className="cut-code" title="分钟、秒与百分秒 · 25 帧 / 秒">
      <b>{clockFrame(frame)}</b>
      <em>/</em>
      {clockFrame(last)}
    </code>
  );
  const buttons = (
    <>
      <div className="cut-step">
        <button
          title="上一段"
          disabled={!clip || (!index && !frame)}
          onClick={() => seek(scale.spans[Math.max(0, index - 1)].from)}
        >
          <SkipBack fill="currentColor" />
        </button>
        {player}
        <button
          title="下一段"
          disabled={!clip || index === clips.length - 1}
          onClick={() => seek(scale.spans[index + 1].from)}
        >
          <SkipForward fill="currentColor" />
        </button>
      </div>
      {timecode}
      <span className="cut-active" title={clip?.title}>
        {clip?.title}
      </span>
      <button
        className="cut-add-note"
        title="在播放头添加批注  M"
        disabled={!clip || !project || !!draft}
        onClick={() => desk.current?.write()}
      >
        <MessageSquarePlus />
        <span>批注</span>
      </button>
      <i className="cut-rule" />
      <button
        title={muted ? '开启视频原声' : '关闭视频原声'}
        disabled={!clip}
        onClick={() => patch({ muted: !muted })}
      >
        {muted ? <VolumeX /> : <Volume2 />}
      </button>
      <select
        aria-label="背景配乐"
        value={soundtrackId || ''}
        title={music.find((n) => n.id === soundtrackId)?.data.title || '背景配乐'}
        onChange={(e) => patch({ soundtrackId: e.target.value || undefined })}
      >
        <option value="">不加配乐</option>
        {soundtrackId && !sound && <option value={soundtrackId}>配乐已移除</option>}
        {music.map((n) => (
          <option key={n.id} value={n.id}>
            {n.data.title}
          </option>
        ))}
      </select>
      <i className="cut-rule" />
    </>
  );

  return (
    <div
      ref={dock}
      tabIndex={-1}
      role="region"
      aria-label="剪辑器"
      className={
        'cut-dock nodrag nowheel' +
        (wide ? ' cut-expanded' : mini ? ' cut-folded' : '') +
        (inspector ? '' : ' cut-focus') +
        (draft ? ' cut-changing' : '')
      }
      data-no-pane-menu
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={onKey}
    >
      {inspection && inspection.project === project && visible && (
        <DeliveryCheckPanel
          key={node.id}
          input={inspection}
          close={() => showCheck(undefined)}
          jump={(i) => {
            showCheck(undefined);
            const target = scale.spans[i];
            if (target) seek(target.from);
            requestAnimationFrame(() => dock.current?.focus({ preventScroll: true }));
          }}
          movie={() => {
            showCheck(undefined);
            play(false);
            deliver('movie');
          }}
        />
      )}
      {mini && (
        <div className="cut-mini">
          <button title="还原剪辑器" onClick={() => changeMode('dock')}>
            <ChevronUp />
          </button>
          <strong title={title}>{title}</strong>
          {player}
          {timecode}
          <input
            type="range"
            aria-label="播放头位置"
            min={0}
            max={frameTime(last || 1)}
            step={1 / FPS}
            disabled={!last}
            value={frameTime(frame)}
            onChange={(e) => seek(nearestFrame(Number(e.target.value)))}
          />
          <button title="大屏预演" onClick={() => changeMode('wide')}>
            <Maximize2 />
          </button>
          <button title="收起剪辑器" onClick={close}>
            <X />
          </button>
        </div>
      )}
      <div className="cut-top">
        <div className="cut-title" title={title}>
          <Glyph name="shots" />
          <strong>{title}</strong>
          <small>{clips.length} 段</small>
        </div>
        <div className="cut-edits">
          <button onClick={() => rewind(undo)} title="撤销">
            <Undo2 />
          </button>
          <button onClick={() => rewind(redo)} title="重做">
            <Redo2 />
          </button>
          <i className="cut-rule" />
          <button
            disabled={!canSplit}
            onClick={split}
            title={canSplit ? '从播放头分割当前片段  S' : '将播放头移到片段中间，两侧至少各留 0.1 秒'}
          >
            <Scissors />
            <span className="cut-label">分割</span>
          </button>
          <button disabled={!clip || !index} onClick={() => reorder(index, index - 1)} title="片段前移">
            <ArrowLeft />
          </button>
          <button
            disabled={!clip || index >= clips.length - 1}
            onClick={() => reorder(index, index + 1)}
            title="片段后移"
          >
            <ArrowRight />
          </button>
          <button className="cut-delete" disabled={!clip} onClick={remove} title="移出时间线，保留源文件">
            <Trash2 />
          </button>
        </div>
        <div className="cut-later">
          <select value={adding} onChange={(e) => add(e.target.value)} aria-label="选择要加入的素材">
            <option value="">画布全部素材</option>
            {available.map((n) => (
              <option key={n.id} value={n.id}>
                {n.data.title}
              </option>
            ))}
          </select>
          <button onClick={() => append(adding)} title="加入时间线">
            <Plus />
            <span>加入</span>
          </button>
          <i className="cut-rule" />
          <ReviewDesk
            key={node.id}
            ref={desk}
            node={node}
            nodes={map}
            clips={original}
            frame={frame}
            scale={scale}
            reel={reel}
            failed={failed}
            pause={() => play(false)}
            jump={seek}
            change={(reviews) => patch({ reviews })}
            movie={() => deliver('movie')}
            busy={busy || !!missing.length}
          />

          <button
            type="button"
            disabled={busy || !clip || !!draft || !project}
            className="dc-open"
            onClick={runCheck}
            title="交付检查 · 核对片段、时长与声音"
            aria-label="交付检查"
          >
            <ListChecks />
            <span>检查</span>
            {!!(missing.length || (soundtrackId && !sound)) && <i />}
          </button>
          <button
            disabled={busy}
            onClick={() => {
              play(false);
              deliver('package');
            }}
            title="导出项目文档、素材和剪辑清单"
          >
            <FolderDown />
            <span className="cut-pack-label">素材包</span>
          </button>
          <button
            disabled={!clip || busy || !!missing.length}
            title="导出 MP4，同时生成可离线使用的审片单"
            className="cut-main"
            onClick={() => {
              play(false);
              deliver('movie');
            }}
          >
            <Download />
            <span>导出 MP4</span>
          </button>
        </div>
        <div className="cut-window">
          {wide ? (
            <button
              className="cut-inspector-button"
              title={inspector ? '隐藏片段设置' : '显示片段设置'}
              onClick={() => inspect(!inspector)}
            >
              {inspector ? <PanelRightClose /> : <PanelRightOpen />}
            </button>
          ) : (
            <button title="折叠为迷你播放器" onClick={() => changeMode('mini')}>
              <ChevronDown />
            </button>
          )}
          <button
            title={wide ? '退出大屏预演' : '大屏预演'}
            onClick={() => changeMode(wide ? 'dock' : 'wide')}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
          <button title="收起剪辑器" onClick={close}>
            <X />
          </button>
        </div>
      </div>
      <div className="cut-body">
        <div
          className="cut-monitor"
          onDoubleClick={() => changeMode(wide ? 'dock' : 'wide')}
          title="双击切换大屏预演"
        >
          <div
            className="cut-screen"
            style={{ aspectRatio: String(frameRatio), width: 'min(100cqw,' + frameRatio * 100 + 'cqh)' }}
          >
            {vUrl ? (
              <video
                ref={video}
                key={vUrl}
                style={{ objectFit: fit }}
                muted={!!muted}
                playsInline
                preload="auto"
                src={vUrl}
                poster={image || undefined}
                onError={() => {
                  play(false);
                  notify('视频无法读取，请重新导入。');
                }}
              />
            ) : image ? (
              <img
                src={image}
                style={{ objectFit: fit }}
                alt={clip?.title}
                onError={() => notify('图片无法读取，请重新导入。')}
              />
            ) : (
              <span>{clip ? '缺少素材' : '预览'}</span>
            )}
          </div>
          {sound && (
            <audio
              ref={audio}
              src={sound}
              preload="metadata"
              onLoadedMetadata={(e) => {
                e.currentTarget.volume = gain;
              }}
            />
          )}
          {!wide && (
            <button title="放大预览画面" onClick={() => changeMode('wide')}>
              <Maximize2 />
            </button>
          )}
        </div>
        <CutRail
          clips={clips}
          nodes={map}
          controls={buttons}
          scale={scale}
          index={index}
          frame={frame}
          expanded={wide}
          sourceLimit={limit}
          seek={seek}
          pause={() => play(false)}
          reorder={reorder}
          preview={preview}
          commit={commit}
          warn={notify}
          draft={draft}
          markers={pins}
          openMarker={(marker) => {
            seek(marker.frame);
            desk.current?.show(marker);
          }}
        />
        <div className="cut-trim">
          {clip ? (
            <>
              <div className="cut-clip-info">
                <span className="cut-num">第 {index + 1} 段</span>
                <strong title={clip.title}>{clip.title}</strong>
                <code>
                  {clockFrame(span.from)} → {clockFrame(span.to)}
                </code>
              </div>
              {vUrl && (
                <TimeInput
                  key={clip.id + 'in'}
                  label="入点"
                  value={inPoint}
                  onCommit={(v) => edit({ startSec: frameSeconds(v) })}
                />
              )}
              <TimeInput
                key={clip.id + 'len'}
                label="时长"
                value={clip.durationSec}
                onCommit={(v) => edit({ durationSec: frameSeconds(v) })}
              />
              <label>
                <span className="cut-fit-label">画面适配</span>
                <select
                  aria-label="画面适配"
                  value={fit}
                  onChange={(e) => edit({ fit: e.target.value === 'cover' ? 'cover' : 'contain' })}
                >
                  <option value="contain">完整显示</option>
                  <option value="cover">裁切铺满</option>
                </select>
              </label>
              <span className="cut-ratio">
                {ratio}
                <small>25 fps</small>
              </span>
              <label>
                导出
                <select
                  title="MP4 输出分辨率"
                  aria-label="导出画质"
                  disabled={busy}
                  value={node.data.outputSize || 720}
                  onChange={(e) => patch({ outputSize: e.target.value === '1080' ? 1080 : 720 })}
                >
                  <option value={720}>720p</option>
                  <option value={1080}>1080p</option>
                </select>
              </label>
              {sound && (
                <label className="cut-gain">
                  配乐
                  <input
                    type="range"
                    aria-label="配乐音量"
                    min={0}
                    max={100}
                    value={Math.round(gain * 100)}
                    style={{
                      background:
                        'linear-gradient(to right,var(--zy-accent) ' +
                        Math.round(gain * 100) +
                        '%,var(--zy-border-strong) 0)',
                    }}
                    onChange={(e) => setGain(Number(e.target.value) / 100)}
                    onPointerUp={(e) => saveGain(e.currentTarget.value)}
                    onKeyUp={(e) => saveGain(e.currentTarget.value)}
                    onBlur={(e) => saveGain(e.currentTarget.value)}
                  />
                  <span>{Math.round(gain * 100)}%</span>
                </label>
              )}
              {wide && selectedPins.length > 0 && (
                <div className="cut-notes">
                  <span>本段待处理　{selectedPins.length}</span>
                  {selectedPins.map((pin) => (
                    <button
                      key={pin.id}
                      title={pin.by + ' · ' + pin.note + (pin.changed ? ' · 版本有变' : '')}
                      onClick={() => {
                        seek(pin.frame);
                        desk.current?.show(pin);
                      }}
                    >
                      <time>{clockFrame(pin.frame)}</time>
                      <b>{pin.note}</b>
                    </button>
                  ))}
                </div>
              )}
              <div className="cut-help">
                <span>
                  <kbd>←</kbd>
                  <kbd>→</kbd>逐帧查看
                </span>
                <span>
                  <kbd>S</kbd>分割
                </span>
                <span>
                  <kbd>M</kbd>批注
                </span>
              </div>
            </>
          ) : (
            <span className="cut-unused">加入片段后，可调整顺序、入点和时长。</span>
          )}
        </div>
      </div>
      {(warning || missing.length > 0 || (soundtrackId && !sound)) && (
        <div className="cut-alert" role="status">
          <CircleAlert />
          <span>
            {warning ||
              (missing.length
                ? missing.length + ' 段缺少画面，请补回素材或移出时间线。'
                : '原配乐已移除，请重新选择。')}
          </span>
          {warning ? (
            <button onClick={() => notify('')} title="关闭提示">
              <X />
            </button>
          ) : (
            missing.length > 0 && <button onClick={() => seek(scale.spans[missing[0]].from)}>定位</button>
          )}
        </div>
      )}
    </div>
  );
}
