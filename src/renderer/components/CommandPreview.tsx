import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import { stories } from '@shared/starters';
import type { ThemePresetMeta } from '@shared/theme';
import type { ProjectReel } from '@shared/types';
import { Glyph, ObjectIcon } from './Glyphs';
import { Frame, recentDate, screenStats } from './ProjectViewer';
import { illustrations } from './StudioLaunch';
import type { Command } from './commandActions';

// The palette never scans the library. Only load a few visible covers, then cache choices until dismissal.
export function useCovers(names: string[]) {
  const [covers, setCovers] = useState(new Map<string, ProjectReel>());
  const fetched = useRef(new Set<string>());
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const signature = JSON.stringify(names);
  useEffect(() => {
    const pending = names.filter((n) => !fetched.current.has(n));
    if (!pending.length) return;
    const timer = window.setTimeout(async () => {
      pending.forEach((n) => fetched.current.add(n));
      try {
        const r = await window.studio.projects.reels(pending);
        if (!alive.current || !r.ok || !r.data?.length) return;
        const reels = r.data;
        setCovers((old) => {
          const next = new Map(old);
          for (const reel of reels) next.set(reel.name, reel);
          return next;
        });
      } catch {
        /* A missing preview must not prevent opening the project. */
      }
    }, 55);
    return () => window.clearTimeout(timer);
  }, [signature]);
  return covers;
}

export function CommandIcon({ item, size = 17 }: { item: Command; size?: number }) {
  const Icon = item.icon;
  return typeof Icon === 'string' ? (
    <Glyph name={Icon} size={size} />
  ) : (
    <Icon size={size} strokeWidth={1.75} />
  );
}

function ThemeSample({ theme }: { theme: ThemePresetMeta }) {
  const c = theme.preview;
  return (
    <div
      className="zs-cmd-theme"
      style={{ background: c.appBg, color: c.text, borderColor: c.border }}
      aria-hidden="true"
    >
      <div className="zs-cmd-mini-bar" style={{ borderColor: c.border }}>
        <i style={{ background: c.muted }} />
        <i style={{ background: c.muted }} />
        <i style={{ background: c.muted }} />
        <span style={{ background: c.sidebarBg, color: c.muted }}>
          <Glyph name="search" size={10} />
          搜索项目
        </span>
      </div>
      <div className="zs-cmd-mini-nav" style={{ background: c.sidebarBg, borderColor: c.border }}>
        <b style={{ background: c.accentSoft, color: c.accent }}>
          <Glyph name="home" size={12} />
        </b>
        <Glyph name="projects" size={12} />
        <Glyph name="workflow" size={12} />
        <Glyph name="canvas" size={12} />
      </div>
      <div className="zs-cmd-mini-body">
        <div>
          <strong>我的工作室</strong>
          <span style={{ color: c.primaryBtnText, background: c.primaryBtn }}>＋ 新建</span>
        </div>
        <div className="zs-cmd-mini-card" style={{ background: c.cardBg, borderColor: c.border }}>
          <b style={{ background: c.accentSoft, color: c.accent }}>
            <Glyph name="script" size={15} />
          </b>
          <span>
            <strong>剧本创作</strong>
            <i style={{ background: c.muted }} />
          </span>
          <ChevronRight size={12} color={c.muted} />
        </div>
        <span style={{ color: c.muted }}>最近项目</span>
      </div>
    </div>
  );
}

function ProjectStage({ item, reel }: { item: Command; reel?: ProjectReel }) {
  const p = (item.project || item.context)!;
  const [index, setIndex] = useState(0);
  const length = reel?.frames.length || 0;
  const { ratio, duration } = screenStats(p, reel);
  return (
    <div className="zs-cmd-still">
      <Frame p={p} url={reel?.frames[index]} fit />
      <div className="zs-cmd-still-info">
        <span>
          <Glyph name={p.meta.kind === 'canvas' ? 'canvas' : 'workflow'} size={14} />
          {ratio || '项目'}
        </span>
        {duration && <span>{duration}</span>}
      </div>
      {reel && !length && <div className="zs-cmd-step zs-cmd-no-cover">暂无预览图</div>}
      {length > 1 && (
        <div className="zs-cmd-step" onMouseDown={(e) => e.preventDefault()}>
          <button aria-label="上一张预览图" onClick={() => setIndex((index + length - 1) % length)}>
            <ChevronLeft size={14} />
          </button>
          <span title={reel?.frameLabels?.[index]}>
            {index + 1} / {length}
          </span>
          <button aria-label="下一张预览图" onClick={() => setIndex((index + 1) % length)}>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function ActionStage({ item }: { item: Command }) {
  if (item.story)
    return (
      <div className="zs-cmd-still">
        <img alt="" src={illustrations[item.story]} />
      </div>
    );
  if (item.theme) return <ThemeSample theme={item.theme} />;
  return (
    <div className={'zs-cmd-art zs-cmd-' + (item.art || 'symbol')} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      {item.art ? (
        <ObjectIcon kind={item.art} />
      ) : (
        <b>
          <CommandIcon item={item} size={34} />
        </b>
      )}
    </div>
  );
}

export function Preview({
  item,
  reel,
  favorite,
}: {
  item: Command;
  reel?: ProjectReel;
  favorite: (id: string) => void;
}) {
  const { project, context, theme, story } = item;
  const group = project ? (item.active ? '当前项目' : '项目预览') : context ? '当前项目' : item.group;
  const { count } = project ? screenStats(project, reel) : { count: '' };
  const figures = project && [
    [project.stats.docsCount, '文档'],
    [project.stats.imagesCount, '图片'],
    [project.stats.videosCount, '视频'],
    [project.stats.canvasNodesCount, '节点'],
  ];
  return (
    <aside className="zs-cmd-preview" aria-label="所选项预览">
      <div className="zs-cmd-caption">
        <span>{group}</span>
        {project ? (
          <button
            aria-label={item.favorite ? '移除星标' : '添加星标'}
            aria-pressed={item.favorite}
            onMouseDown={(e) => e.preventDefault()}
            title={item.favorite ? '移除星标' : '添加星标'}
            onClick={() => favorite(project.meta.id)}
          >
            <Star size={15} fill={item.favorite ? 'currentColor' : 'none'} />
          </button>
        ) : context ? (
          <strong title={context.name}>{context.name}</strong>
        ) : item.active ? (
          <small>
            <Check size={13} />
            正在使用
          </small>
        ) : null}
      </div>
      {project || context ? <ProjectStage item={item} reel={reel} /> : <ActionStage item={item} />}
      <div className="zs-cmd-info">
        <h2 title={item.title}>{item.title}</h2>
        {project && figures ? (
          <>
            <p title={project.meta.seriesName}>
              {[
                project.meta.seriesName || (project.meta.kind === 'canvas' ? '无限画布' : '剧本创作'),
                count,
                recentDate(project.meta.updatedAt),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <dl>
              {figures.map(([value, label]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <>
            <p>{item.detail}</p>
            {theme && (
              <div className="zs-cmd-swatches">
                {theme.swatches.map((s, i) => (
                  <i key={i} style={{ background: s }} />
                ))}
                <span>
                  {theme.isDark ? '深色' : '浅色'} · {theme.shortName}
                </span>
              </div>
            )}
            {story && (
              <div className="zs-cmd-story-info">
                {stories[story].genre} · {stories[story].shots.length} 个分镜 · 16:9
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
