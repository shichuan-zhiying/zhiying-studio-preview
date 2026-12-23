import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Play,
  PinOff,
  ArrowRight,
  Clock3,
  CirclePlay,
  BookOpen,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  RotateCcw,
} from 'lucide-react';
import { Glyph } from './Glyphs';
import { illustrations, Sheet } from './StudioLaunch';
import { stories, type StoryId } from '@shared/starters';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { launchStudio } from './StudioRail';
import type { ProjectSummary, ProjectReel } from '@shared/types';

const preview = new URL('../assets/light-preview.mp4', import.meta.url).href;
export type Featured = 'lantern' | StoryId;
export const series: Featured[] = ['lantern', 'crane', 'bird'];
export const featured = {
  lantern: {
    name: '灯塔来信',
    genre: '悬疑漫剧',
    lead: '她收到自己寄来的信。信上只写着「明晚九点，别关灯。」',
  },
  ...stories,
};
function stamp(s: number) {
  return (
    Math.floor(s / 60)
      .toString()
      .padStart(2, '0') +
    ':' +
    (Math.floor(s) % 60).toString().padStart(2, '0')
  );
}

function Cinema({ close, example }: { close: () => void; example: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [at, set] = useState(0),
    [muted, mute] = useState(false),
    [playing, play] = useState(false),
    [ended, end] = useState(false),
    [problem, error] = useState('');
  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => error('播放遇到问题，请重新打开示例。'));
    } else v.pause();
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = ref.current;
      if (!el || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        toggle();
      }
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        el.currentTime = Math.max(0, Math.min(20, el.currentTime + (e.key === 'ArrowRight' ? 1 : -1)));
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const jump = (to: number) => {
    if (ref.current) {
      ref.current.currentTime = to;
      set(to);
      end(false);
    }
  };
  const current = Math.min(3, Math.floor(at / 5));
  return (
    <Sheet title="灯塔来信 · 20 秒样片" style="zs-player" close={close}>
      <div className="zs-screen" data-initial tabIndex={-1}>
        <div className="zs-reel-box">
          <video
            ref={ref}
            autoPlay
            playsInline
            disablePictureInPicture
            src={preview}
            onClick={toggle}
            onPlay={() => {
              play(true);
              end(false);
            }}
            onPause={() => play(false)}
            onEnded={() => end(true)}
            onTimeUpdate={(e) => set(e.currentTarget.currentTime)}
            onError={() => error('本机暂时无法播放样片，仍可打开示例查看分镜。')}
          />
          {!playing && !problem && (
            <button onClick={toggle} className="zs-resume" aria-label={ended ? '重播' : '播放'}>
              {ended ? <RotateCcw size={25} /> : <Play size={25} fill="currentColor" />}
            </button>
          )}
          {problem && <p className="zs-play-error">{problem}</p>}
          <div className="zs-video-bar">
            <button aria-label={playing ? '暂停' : '播放'} onClick={toggle}>
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <span>{stamp(at)}</span>
            <input
              aria-label="样片进度"
              type="range"
              value={at}
              step={0.04}
              onChange={(e) => jump(Number(e.target.value))}
              min={0}
              max={20}
            />
            <span>00:20</span>
            <button
              aria-label={muted ? '打开声音' : '静音'}
              onClick={() => {
                if (ref.current) ref.current.muted = !muted;
                mute(!muted);
              }}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button
              aria-label="全屏播放"
              onClick={() => {
                const v = ref.current;
                if (v) {
                  v.controls = true;
                  const reset = () => {
                    if (!document.fullscreenElement) {
                      v.controls = false;
                      document.removeEventListener('fullscreenchange', reset);
                    }
                  };
                  document.addEventListener('fullscreenchange', reset);
                  void v.requestFullscreen().catch(reset);
                }
              }}
            >
              <Maximize size={15} />
            </button>
          </div>
        </div>
        <section className="zs-screen-side">
          <small>示例工程　/　9:16</small>
          <h2>灯塔来信</h2>
          <p>守灯人林晚准备关灯。海水浸透的信封从门缝里滑进来，信上的笔迹和她一模一样。</p>
          <div className="zs-screen-chapters">
            {['熄灯', '拆信', '日历翻页', '礁石上的人'].map((name, i) => (
              <button key={i} onClick={() => jump(i * 5)} aria-current={current === i ? 'true' : undefined}>
                <span>{stamp(i * 5)}</span>
                {name}
                {current === i && <CirclePlay size={16} />}
              </button>
            ))}
          </div>
          <button
            className="zs-primary"
            onClick={() => {
              close();
              example();
            }}
          >
            打开示例工程
            <ArrowUpRight size={16} />
          </button>
        </section>
      </div>
    </Sheet>
  );
}
export function StorySheet({ id, close, example }: { id: Featured; close: () => void; example: () => void }) {
  if (id === 'lantern') return <Cinema close={close} example={example} />;
  const story = stories[id];
  return (
    <Sheet title={story.name + ' · 故事预览'} style="zs-storysheet" close={close}>
      <div
        className="zs-seed-poster"
        style={{
          backgroundImage:
            'linear-gradient(90deg,rgba(7,10,19,.8),transparent 75%),url("' + illustrations[id] + '")',
        }}
      >
        <small>故事模板　/　{story.genre}</small>
        <h2>{story.name}</h2>
      </div>
      <article className="zs-sheet-pad">
        <p>{story.seed}</p>
        <ol className="zs-beats">
          {story.shots.map(([title, framing, action, voice], i) => (
            <li key={i}>
              <span>0{i + 1}</span>
              <div>
                <b>{title}</b>
                <small>{framing}</small>
                <p>{action}</p>
                <em>{voice}</em>
              </div>
            </li>
          ))}
        </ol>
        <footer className="zs-foot">
          <small className="zs-foot-note">保存在本机，可随时改写</small>
          <button
            className="zs-primary"
            data-initial
            onClick={() => {
              close();
              launchStudio(id);
            }}
          >
            使用模板
            <ArrowRight size={15} />
          </button>
        </footer>
      </article>
    </Sheet>
  );
}

type HeroProps = {
  slide: Featured;
  setSlide: (id: Featured) => void;
  preview: (id: Featured) => void;
  example: () => void;
  busy: boolean;
};
export function Spotlight({ slide, setSlide, preview, example, busy }: HeroProps) {
  const choices = series;
  const key = slide;
  const index = choices.indexOf(key);
  function select(i: number) {
    setSlide(choices[(i + choices.length) % choices.length]);
  }
  const pic = illustrations[slide];
  const story = featured[slide],
    exampleMode = slide === 'lantern';
  const label = story.name;
  const swipe = useRef<number | null>(null);
  return (
    <section
      aria-roledescription="轮播图"
      className={'zs-focus zs-' + key}
      aria-label="故事放映厅"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          select(index + (e.key === 'ArrowLeft' ? -1 : 1));
        }
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') swipe.current = e.clientX;
      }}
      onPointerUp={(e) => {
        if (swipe.current !== null && Math.abs(swipe.current - e.clientX) > 55)
          select(index + (swipe.current > e.clientX ? 1 : -1));
        swipe.current = null;
      }}
    >
      <img
        className="zs-focus-art"
        key={pic}
        fetchPriority="high"
        decoding="sync"
        src={pic}
        draggable={false}
        alt=""
      />
      <div className="zs-vignette" />
      <div className="zs-focus-copy" key={key} aria-live="polite">
        <div className="zs-kicker">
          <Glyph name="workflow" size={16} />
          {exampleMode ? '示例工程' : '故事模板'}
          <i />
          {story.genre}
          <i />
          {exampleMode ? '20 秒' : '4 镜'}
        </div>
        <h2 title={label}>{label}</h2>
        <p>{story.lead}</p>
        <div className="zs-feature-actions">
          <button className="zs-white" onClick={() => preview(slide)}>
            {exampleMode ? <Play fill="currentColor" size={14} /> : <BookOpen size={16} />}
            {exampleMode ? '播放样片' : '预览故事'}
          </button>
          {exampleMode ? (
            <button data-example onClick={example} disabled={busy}>
              {busy ? '正在准备…' : '打开示例'}
              <ArrowUpRight size={16} />
            </button>
          ) : (
            <button onClick={() => launchStudio(slide as StoryId)}>
              使用模板
              <ArrowUpRight size={16} />
            </button>
          )}
        </div>
      </div>

      <div className="zs-carousel">
        <button aria-label="上一个故事" onClick={() => select(index - 1)}>
          <ChevronLeft size={17} />
        </button>
        <div className="zs-ticks">
          {choices.map((id, i) => (
            <button
              key={id}
              onClick={() => select(i)}
              aria-label={featured[id].name}
              aria-current={i === index ? 'true' : undefined}
            >
              <i />
            </button>
          ))}
        </div>
        <button aria-label="下一个故事" onClick={() => select(index + 1)}>
          <ChevronRight size={17} />
        </button>
      </div>
    </section>
  );
}
