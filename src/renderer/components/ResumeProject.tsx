import React, { useEffect, useState } from 'react';
import { ArrowRight, Expand, MoreHorizontal, Pin, Star, ChevronLeft, ChevronRight } from 'lucide-react';
import type { ProjectSummary as P, ProjectReel as R } from '@shared/types';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { Frame, isCanvas, screenStats } from './ProjectViewer';
import { Sheet } from './StudioLaunch';
import { flushSession } from '@renderer/save-session';
import { Glyph } from './Glyphs';

type Props = {
  p: P;
  reel?: R;
  initial?: number;
  preview: (i: number) => void;
  more: (el: HTMLElement, x?: number, y?: number) => void;
  pinned: boolean;
  star: boolean;
  favorite: () => void;
};
export function ResumeProject({ p, reel, initial, preview, more, pinned, star, favorite }: Props) {
  const enter = useStudioStore((s) => s.enterProjectMode);
  const n = reel?.frames.length || 0;
  const fallback = /示例 · 灯塔来信/.test(p.name) ? 2 : n - 1;
  const [current, choose] = useState<number | undefined>();
  useEffect(() => choose(undefined), [p.name, initial]);
  const at = Math.max(0, Math.min(n - 1, current ?? initial ?? fallback));
  const canvas = isCanvas(p);
  const status = screenStats(p, reel),
    plan = reel?.plan;
  const [compare, show] = useState(false),
    [busy, working] = useState(false),
    [error, fail] = useState('');
  const sync = async () => {
    if (busy) return;
    working(true);
    fail('');
    try {
      if (!(await flushSession())) {
        fail('有修改还未保存，请先保存文档与画布。');
        return;
      }
      const result = await window.studio.canvas.syncFromDocs(p.name);
      if (!result.ok || !result.data) {
        fail(result.error || '请检查文档内容与分组编号。');
        return;
      }
      const store = useStudioStore.getState();
      const conflicts = result.data.nodes.filter((nd) => !!nd.data.syncConflict);
      store.bumpCanvasReload();
      await store.refreshProjects();
      show(false);
      if (useStudioStore.getState().activeTab === 'home') enter(p.name, 'canvas');
      store.pushToast(
        conflicts.length ? 'info' : 'success',
        conflicts.length
          ? '已同步，保留了 ' + conflicts.length + ' 处修改，可在画布核对差异。'
          : '已将文档中的分组同步到画布。'
      );
    } catch {
      fail('同步未完成，请检查项目目录。');
    } finally {
      working(false);
    }
  };
  const subtitle = [
    p.stats.docsCount ? p.stats.docsCount + ' 份文档' : '',
    status.count,
    status.duration,
    p.stats.imagesCount ? p.stats.imagesCount + ' 张图片' : '',
    !reel?.shotCount && canvas ? p.stats.canvasNodesCount + ' 个节点' : '',
  ].filter(Boolean);
  const open = () => preview(at);
  const step = (dir: number) => {
    if (n > 1) choose((at + dir + n) % n);
  };
  return (
    <section
      aria-label={'继续创作 ' + p.name}
      className={'zs-focus zs-mine' + (n < 1 ? ' no-media' : '')}
      onContextMenu={(e) => {
        e.preventDefault();
        more(e.currentTarget, e.clientX, e.clientY);
      }}
    >
      <button
        className="zs-my-poster"
        aria-label="预览项目"
        title="空格预览　·　方向键切换画面"
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            step(e.key === 'ArrowLeft' ? -1 : 1);
          }
        }}
      >
        <Frame key={reel?.frames[at] || p.meta.id} p={p} url={reel?.frames[at]} />
      </button>
      <div className="zs-vignette" />
      <div className="zs-focus-copy">
        <div className="zs-kicker">
          {pinned ? (
            <>
              <Pin size={14} />
              已置顶
            </>
          ) : (
            <>
              <Glyph name="workflow" size={16} />
              继续创作
            </>
          )}
          <i />
          {status.ratio}
          <i />
          {p.meta.seriesName || (canvas ? '无限画布' : '剧本创作')}
        </div>
        <h2 title={p.name}>{p.name.replace(/^示例 · /, '')}</h2>
        <p>
          {subtitle.length
            ? subtitle.join('　·　')
            : canvas
              ? '导入一张图片，开始编排第一个镜头。'
              : '写下创意，或粘贴已有的剧本。'}
        </p>
        <div className="zs-feature-actions">
          <button className="zs-white" onClick={() => enter(p.name, canvas ? 'canvas' : 'workflow')}>
            {canvas ? '打开画布' : '进入工作台'}
            <ArrowRight size={15} />
          </button>
          <button onClick={() => enter(p.name, canvas ? 'workflow' : 'canvas')}>
            <Glyph name={canvas ? 'workflow' : 'canvas'} size={16} />
            {canvas ? '创作对话' : '打开画布'}
          </button>
          {plan?.needsSync && (
            <button className="zs-check-plan" title="分组数有变化，查看差异" onClick={() => show(true)}>
              <span />
              核对同步
            </button>
          )}
        </div>
      </div>
      {compare && plan && (
        <Sheet title="核对文档与画布" busy={busy} close={() => show(false)}>
          <div className="zs-sheet-pad">
            <h2>核对文档与画布</h2>
            <p className="zs-subtext">「{p.name}」的文档与画布分组不一致。</p>
            <div className="zs-sync-data">
              <div>
                <span>视频提示词</span>
                <b>{plan.groups} 组</b>
                <small>{[status.count, status.duration].filter(Boolean).join('　·　')}</small>
              </div>
              <div>
                <span>分镜画布</span>
                <b>{plan.canvasGroups} 组</b>
                <small>当前已同步的节点</small>
              </div>
            </div>
            {plan.aspectRatio && plan.aspectRatio !== p.meta.aspectRatio && (
              <p className="zs-subtext">
                项目默认画幅是 {p.meta.aspectRatio}。当前视频文档指定了 {plan.aspectRatio}，首页按文档展示。
              </p>
            )}
            <p className="zs-subtext">
              同步会补齐新分组，标记文档中移除的节点。手工修改的内容保留，自由画布不受影响。此操作不会生成视频。
            </p>
            {error && (
              <p role="alert" className="zs-error">
                {error}
              </p>
            )}
            <footer className="zs-foot">
              <button disabled={busy} className="zs-quiet" onClick={() => show(false)}>
                取消
              </button>
              <button disabled={busy} className="zs-neutral" onClick={() => enter(p.name, 'canvas')}>
                查看原画布
              </button>
              <button data-initial disabled={busy} className="zs-primary" onClick={() => void sync()}>
                {busy ? '正在同步…' : '同步到画布'}
              </button>
            </footer>
          </div>
        </Sheet>
      )}
      <div className="zs-my-options">
        <button title={star ? '取消星标' : '添加星标'} onClick={favorite} aria-pressed={star}>
          <Star size={15} fill={star ? 'currentColor' : 'none'} />
        </button>
        <button title="项目操作" onClick={(e) => more(e.currentTarget)}>
          <MoreHorizontal size={17} />
        </button>
      </div>
      <div className="zs-carousel zs-my-nav">
        {n > 1 && (
          <>
            <button aria-label="上一张" onClick={() => step(-1)}>
              <ChevronLeft size={17} />
            </button>
            <span>
              {String(at + 1).padStart(2, '0')}
              <em>/</em>
              {String(n).padStart(2, '0')}
            </span>
            <button aria-label="下一张" onClick={() => step(1)}>
              <ChevronRight size={17} />
            </button>
          </>
        )}
        <button title="预览项目" aria-label="快速预览" onClick={open}>
          <Expand size={15} />
        </button>
      </div>
    </section>
  );
}

export function ContactStrip({ p, reel, preview }: { p: P; reel: R; preview: (at: number) => void }) {
  return (
    <div className="zs-rushes">
      {reel.frames.slice(0, 8).map((src, i) => (
        <button
          key={src + i}
          className="zs-cover"
          title={reel.frameLabels?.[i] || '预览图 ' + (i + 1)}
          aria-label={'预览第 ' + (i + 1) + ' 张'}
          onClick={() => preview(i)}
        >
          <Frame p={p} url={src} />
          <span>
            {reel.frameLabels?.[i] ? (
              <strong>{reel.frameLabels[i]}</strong>
            ) : (
              <em>{String(i + 1).padStart(2, '0')}</em>
            )}
            <Expand size={14} />
          </span>
        </button>
      ))}
    </div>
  );
}
