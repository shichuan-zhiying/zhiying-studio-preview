import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSession } from '@renderer/save-session';
import { changeProject } from '@renderer/components/ProjectControls';
import {
  FolderOutput,
  Copy,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Check,
  Expand,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  Pin,
  PinOff,
  Star,
  Trash2,
  Pencil,
  Search,
  X,
  PanelsTopLeft,
  PanelTopClose,
  PanelTopOpen,
  RefreshCw,
  ArrowDownWideNarrow,
  CheckCheck,
  GalleryHorizontal,
  Play,
  Plus,
  MoreHorizontal,
} from 'lucide-react';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { Glyph, ObjectIcon } from '@renderer/components/Glyphs';
import { launchStudio, useViewPref } from '@renderer/components/StudioRail';
import { illustrations, projectFromFile } from '@renderer/components/StudioLaunch';
import { ResumeProject, ContactStrip } from '@renderer/components/ResumeProject';
import { series, featured, Spotlight, StorySheet, type Featured } from '@renderer/components/Spotlight';
import { isCanvas, ProjectViewer, ProjectTile } from '@renderer/components/ProjectViewer';
import { studioConfirm } from '@renderer/components/StudioDialogModal';
import type { ProjectSummary as P, ProjectReel as R } from '@shared/types';

type Status = 'all' | 'stars' | 'canvas' | 'drama';
type Sort = 'changed' | 'name' | 'visited' | 'created';
const categories: { id: Status; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'stars', label: '星标' },
  { id: 'drama', label: '剧本' },
  { id: 'canvas', label: '画布' },
];
const sortNames: Record<Sort, string> = {
  visited: '最近打开',
  changed: '最近修改',
  created: '创建时间',
  name: '项目名称',
};
type MenuState = { p: P; x: number; y: number; anchor: HTMLElement };
const fast: ['script' | 'canvas' | 'import' | 'writer', string, string][] = [
  ['script', '剧本创作', '从一句灵感开始'],
  ['canvas', '无限画布', '编排镜头与素材'],
  ['import', '导入项目', '工程文件夹或剧本'],
  ['writer', '写作模型', '连接 Gemini / ChatGPT'],
];
const titleOf = (q: P) => q.name + ' ' + (q.meta.seriesName || '');
const recentScore = (q: P, order: string[]) => order.indexOf(q.meta.id) + 1 || 10000;
function usePreviews(projects: P[]) {
  const [reels, put] = useState<Map<string, R>>(() => new Map());
  const key = JSON.stringify(
    projects.map((p) => [p.name, p.meta.id, p.meta.updatedAt, p.stats.imagesCount, p.stats.canvasNodesCount])
  );
  useEffect(() => {
    let ok = true;
    const names = projects.map((q) => q.name);
    async function run() {
      for (let i = 0; ok && i < names.length; i += 24) {
        const r = await window.studio.projects.reels(names.slice(i, i + 24));
        if (!ok || !r.ok || !r.data) return;
        const rows = r.data;
        put((prev) => {
          const m = new Map(prev);
          for (const v of rows) m.set(v.name, v);
          return m;
        });
      }
    }
    void run().catch(() => {});
    return () => {
      ok = false;
    };
  }, [key]);
  return reels;
}
function FloatingMenu({
  state,
  close,
  children,
}: {
  state: MenuState;
  close: () => void;
  children: React.ReactNode;
}) {
  const node = useRef<HTMLDivElement>(null);
  React.useLayoutEffect(() => {
    const box = node.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    box.style.top = Math.max(8, Math.min(state.y, window.innerHeight - rect.height - 9)) + 'px';
    box.style.left = Math.max(8, Math.min(state.x, window.innerWidth - rect.width - 9)) + 'px';
    box.querySelector('button')?.focus({ preventScroll: true });
    function hide(e: Event) {
      if (e.target instanceof Node && box?.contains(e.target)) return;
      close();
    }
    function keys(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        close();
        state.anchor.focus({ preventScroll: true });
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const all = Array.from(box?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') || []);
        const i = all.indexOf(document.activeElement as HTMLButtonElement);
        all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus({ preventScroll: true });
      }
    }
    window.addEventListener('keydown', keys);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', keys);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('scroll', hide, true);
    };
  }, [state]);
  return (
    <div
      role="menu"
      ref={node}
      className="zs-menu"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onClick={close}
      aria-label="项目操作"
    >
      {children}
    </div>
  );
}

export function HomeView({ writer, browse = false }: { writer?: string; browse?: boolean }) {
  const {
    projects,
    activeProjectName,
    systemInfo,
    settings,
    openProjectEntryPicker,
    setActiveTab,
    enterProjectMode,
    refreshProjects,
    pushToast,
  } = useStudioStore();
  const [list, setList] = useViewPref('list', false),
    [stars, saveStars] = useViewPref<string[]>('stars', []),
    [order] = useViewPref<string[]>('last-opened', []);
  const [hide, collapse] = useViewPref('hide-cinema', false);
  const [pin, savePin] = useViewPref<{ id: string; frame: number } | null>('pin', null);
  const [slide, showSlide] = useState<Featured>('lantern');

  const [templates, showTemplates] = useState(false);
  const [pinnedReel, usePinned] = useState<R | undefined>();
  const [expanded, setExpand] = useState<Featured | null>(null);
  const [busy, sample] = useState(false),
    [dragging, drag] = useState(false),
    [copy, copying] = useState(false);
  const [search, showSearch] = useState(false),
    [filter, query] = useState(''),
    [category, select] = useState<Status>('all');
  const [sort, sortBy] = useViewPref<Sort>('sort', 'visited');
  const [view, inspect] = useState<{ p: P; at: number } | null>(null);
  const [menu, showMenu] = useState<MenuState | null>(null);
  const [count, load] = useState(36),
    [loading, loadState] = useState(false);
  const input = useRef<HTMLInputElement>(null),
    root = useRef<HTMLDivElement>(null);
  const main = projects.find((q) => q.meta.id === pin?.id);
  const hero =
    browse || hide
      ? undefined
      : main ||
        projects.find((q) => q.meta.id === order[0]) ||
        projects.find((q) => q.name === activeProjectName) ||
        projects[0];
  const star = (p: P) =>
    saveStars(stars.includes(p.meta.id) ? stars.filter((id) => id !== p.meta.id) : [p.meta.id, ...stars]);
  const flip = (p: P, frame = 0) => {
    if (main === p) {
      savePin(null);
      pushToast('info', '已取消首页置顶。');
      return;
    }
    savePin({ id: p.meta.id, frame });
    collapse(false);
    showTemplates(false);
    pushToast('success', '已将「' + p.name + '」置顶到首页。');
    if (!browse) root.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  useEffect(() => {
    let live = true;
    usePinned(undefined);
    if (hero)
      void window.studio.projects
        .reels([hero.name], { detail: true })
        .then((r) => {
          if (live && r.ok && r.data?.length) usePinned(r.data[0]);
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [hero?.name, hero?.meta.updatedAt, browse, hide]);
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open],[aria-modal=true]') || e.altKey) return;
      if (
        (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey)) ||
        (e.key === '/' &&
          !(
            e.ctrlKey ||
            e.metaKey ||
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement
          ))
      ) {
        e.preventDefault();
        showTemplates(false);
        showSearch(true);
        requestAnimationFrame(() => input.current?.select());
      }
      if (e.key === 'Escape' && search) {
        query('');
        showSearch(false);
      }
    };
    window.addEventListener('keydown', open);
    return () => window.removeEventListener('keydown', open);
  }, [search]);
  const results = useMemo(() => {
    const normalized = filter.trim().toLocaleLowerCase();
    const filtered = projects.filter(
      (p) =>
        (category === 'all' ||
          (category === 'stars' ? stars.includes(p.meta.id) : p.meta.kind === category)) &&
        (!normalized || titleOf(p).toLocaleLowerCase().includes(normalized))
    );
    return filtered.sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name, 'zh-CN', { numeric: true });
      if (sort === 'created') return b.meta.createdAt.localeCompare(a.meta.createdAt);
      if (sort === 'visited') {
        const n = recentScore(a, order) - recentScore(b, order);
        if (n) return n;
      }
      return b.meta.updatedAt.localeCompare(a.meta.updatedAt);
    });
  }, [projects, filter, category, stars, sort, order]);
  const activeReel = pinnedReel?.name === hero?.name ? pinnedReel : undefined;
  const solitary = hero && projects.length === 1 && !filter && !search && category === 'all';
  const filmstrip = solitary && activeReel && activeReel.frames.length >= 2 && !templates;
  const few = !browse && (projects.length === 0 || templates || (!!solitary && !filmstrip));
  const others =
    hero && !search && !filter && category === 'all' ? results.filter((p) => p !== hero) : results;
  const shown = few || filmstrip ? [] : others.slice(0, browse || filter || category !== 'all' ? count : 8);
  const reels = usePreviews(shown);
  const current = menu?.p;

  const showStar =
    !few && !filmstrip && projects.length > 0 && (browse || stars.length > 0 || category === 'stars');
  const storyIds = series.filter(
    (i) =>
      (hide || hero || i !== slide) && !(hero && hero.name.startsWith('示例 · 灯塔来信') && i === 'lantern')
  );
  const hasWriter = writer && !/连接|选择/.test(writer);
  const directory = settings?.projectsDir || systemInfo?.projectsDir;
  const openDir = async (path?: string) => {
    if (!path) return;
    const r = await window.studio.system.openFolder(path);
    if (!r.ok) pushToast('error', r.error || '无法打开文件夹。');
  };
  async function openDemo() {
    if (busy) return;
    sample(true);
    try {
      if (!(await flushSession())) {
        pushToast('error', '有修改还未保存，请先保存文档与画布。');
        return;
      }
      const r = await window.studio.projects.example();
      if (!r.ok || !r.data) {
        pushToast('error', r.error || '无法打开示例工程。');
        return;
      }
      await refreshProjects();
      enterProjectMode(r.data, 'workflow');
    } catch {
      pushToast('error', '示例暂时无法打开。');
    } finally {
      sample(false);
    }
  }
  async function receive(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    drag(false);
    if (copy) return;
    const files = e.dataTransfer.files;
    if (files.length !== 1) {
      pushToast('info', '请一次拖入一个项目文件夹或一份剧本。');
      return;
    }
    const file = files[0];
    if (
      /\.(docx?|txt|markdown|md)$/i.test(file.name) &&
      !e.dataTransfer.items?.[0]?.webkitGetAsEntry?.()?.isDirectory
    ) {
      projectFromFile(file);
      return;
    }
    const path = window.studio.system.droppedFolder(file);
    if (!path || /\.(zip|7z|rar)$/i.test(file.name)) {
      pushToast('info', '请解压后拖入完整项目文件夹。');
      return;
    }
    if (
      !(await studioConfirm({
        title: '导入「' + file.name + '」？',
        message: '将文件夹复制到项目库，完成后打开副本。原文件保留在原处。\n\n' + path,
        confirmText: '复制并打开',
        cancelText: '取消',
      }))
    )
      return;
    copying(true);
    try {
      if (!(await flushSession())) {
        pushToast('error', '有修改还未保存，请先保存文档与画布。');
        return;
      }
      const r = await window.studio.projects.importLegacy(path);
      if (!r.ok || !r.data) {
        pushToast('error', r.error || '无法复制导入该项目。');
        return;
      }
      await refreshProjects();
      const s = useStudioStore.getState();
      const p = r.data.project;
      if (s.activeTab === 'home' || s.activeTab === 'projects')
        enterProjectMode(p.name, isCanvas(p) ? 'canvas' : 'workflow');
      pushToast('success', '已导入「' + p.name + '」，共 ' + r.data.copiedFiles + ' 个文件。');
    } catch {
      pushToast('error', '导入失败，请检查项目文件夹。');
    } finally {
      copying(false);
    }
  }
  const fullCard = !hero && !browse && !list && shown.length === 1 && category === 'all' && !filter;
  const tile = (p: P) => (
    <ProjectTile
      wide={fullCard}
      key={p.meta.id + '-' + p.name}
      p={p}
      reel={reels.get(p.name)}
      star={stars.includes(p.meta.id)}
      favorite={() => star(p)}
      pinned={p === main}
      list={list}
      open={() => enterProjectMode(p.name, isCanvas(p) ? 'canvas' : 'workflow')}
      preview={(at) => inspect({ p, at })}
      more={(el, x, y) => {
        const b = el.getBoundingClientRect();
        showMenu({ p, x: x ?? b.right - 205, y: y ?? b.bottom + 4, anchor: el });
      }}
    />
  );
  const changeMode = () => {
    showTemplates(false);
    query('');
    select('all');
    showSearch(false);
  };
  return (
    <div
      className={'zs-home' + (browse ? ' zs-library' : '') + (projects.length ? ' has-projects' : '')}
      data-project-drop
      ref={root}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          drag(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget || !e.currentTarget.contains(e.relatedTarget as Node)) drag(false);
      }}
      onDrop={(e) => void receive(e)}
    >
      <div className="zs-stage">
        <header className="zs-stage-title">
          <h1>{browse ? '项目库' : '创作空间'}</h1>
          {browse && <span>{projects.length}</span>}
          <div className="zs-tools">
            {browse && (
              <button
                title="刷新项目"
                aria-label="刷新项目"
                className="zs-tool"
                disabled={loading}
                onClick={async () => {
                  loadState(true);
                  try {
                    await refreshProjects();
                  } finally {
                    loadState(false);
                  }
                }}
              >
                <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              </button>
            )}
            <button title={directory} className="zs-quiet" onClick={() => void openDir(directory)}>
              <FolderOpen size={16} />
              <span>项目文件夹</span>
            </button>
            {browse ? (
              <>
                <button className="zs-neutral" onClick={() => launchStudio('import')}>
                  <Glyph name="import" size={16} />
                  导入项目
                </button>
                <button className="zs-primary" onClick={() => launchStudio()}>
                  <Plus size={16} />
                  新建项目
                </button>
              </>
            ) : (
              <>
                <i />
                <button
                  title={hide ? '显示首页封面' : '收起首页封面'}
                  aria-label={hide ? '显示首页封面' : '收起首页封面'}
                  className="zs-tool"
                  onClick={() => collapse(!hide)}
                >
                  {hide ? <PanelTopOpen size={16} /> : <PanelTopClose size={16} />}
                </button>
              </>
            )}
          </div>
        </header>
        {!browse && (
          <>
            {!hide &&
              (hero ? (
                <ResumeProject
                  p={hero}
                  reel={activeReel}
                  initial={main === hero ? pin?.frame : undefined}
                  pinned={main === hero}
                  star={stars.includes(hero.meta.id)}
                  favorite={() => star(hero)}
                  preview={(at) => inspect({ p: hero, at })}
                  more={(anchor, x, y) => {
                    const b = anchor.getBoundingClientRect();
                    showMenu({ p: hero, x: x ?? b.right - 204, y: y ?? b.bottom + 4, anchor });
                  }}
                />
              ) : (
                <Spotlight
                  slide={slide}
                  setSlide={showSlide}
                  preview={setExpand}
                  example={() => void openDemo()}
                  busy={busy}
                />
              ))}
            <nav className="zs-actions" aria-label="快速创作">
              {fast.map(([kind, label, note]) => (
                <button
                  className={'zs-quick zq-' + kind}
                  key={kind}
                  title={kind === 'writer' && hasWriter ? writer : label}
                  onClick={() => launchStudio(kind === 'script' ? 'drama' : kind)}
                >
                  <ObjectIcon kind={kind} />
                  <span>
                    <strong>{label}</strong>
                    <small>{kind === 'writer' && hasWriter ? writer : note}</small>
                  </span>
                  <ArrowUpRight className="zq-arrow" size={15} />
                </button>
              ))}
            </nav>
          </>
        )}
        <section className="zs-collection">
          <header className="zs-project-heading">
            {browse ? (
              <nav aria-label="项目类型">
                {categories.map(({ id, label }) => (
                  <button aria-pressed={id === category} key={id} onClick={() => select(id)}>
                    {id === 'stars' && <Star size={14} />} {label}
                  </button>
                ))}
              </nav>
            ) : (
              <>
                <h2>
                  {few
                    ? '故事模板'
                    : filmstrip
                      ? '项目预览'
                      : category === 'stars'
                        ? '星标项目'
                        : hero && projects.length > 1 && !filter && !search
                          ? '其他项目'
                          : '最近项目'}
                </h2>
                {filmstrip && <span className="zs-rush-count">{activeReel?.frames.length} 张</span>}
                {!!projects.length &&
                  !search &&
                  (!solitary || (!!activeReel && activeReel.frames.length >= 2)) && (
                    <button
                      className="zs-switch-section"
                      onClick={() => {
                        if (few) changeMode();
                        else showTemplates(true);
                      }}
                    >
                      {few ? (solitary ? '项目预览' : '最近项目') : '故事模板'}
                    </button>
                  )}
                {showStar && (
                  <button
                    className="zs-tool"
                    aria-label={category === 'stars' ? '查看最近项目' : '仅看星标项目'}
                    title={category === 'stars' ? '查看最近项目' : '仅看星标项目'}
                    aria-pressed={category === 'stars'}
                    onClick={() => select(category === 'stars' ? 'all' : 'stars')}
                  >
                    <Star size={15} fill={category === 'stars' ? 'currentColor' : 'none'} />
                  </button>
                )}
              </>
            )}
            <div className="zs-tools">
              {browse || search ? (
                <label className="zs-filter-in">
                  <Search size={15} />
                  <input
                    ref={input}
                    aria-label="筛选项目"
                    value={filter}
                    onChange={(e) => query(e.target.value)}
                    placeholder="搜索项目或系列"
                  />
                  {(filter || !browse) && (
                    <button
                      aria-label="清除筛选"
                      onClick={() => {
                        query('');
                        showSearch(false);
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </label>
              ) : projects.length > 0 && !filmstrip && !few ? (
                <button
                  className="zs-tool"
                  aria-label="筛选项目"
                  title="筛选项目  Ctrl+F"
                  onClick={() => {
                    showSearch(true);
                    requestAnimationFrame(() => input.current?.focus());
                  }}
                >
                  <Search size={16} />
                </button>
              ) : null}
              {browse && (
                <label className="zs-sort">
                  <ArrowDownWideNarrow size={15} />
                  <span>{sortNames[sort]}</span>
                  <ChevronDown size={13} />
                  <select aria-label="排序" value={sort} onChange={(e) => sortBy(e.target.value as Sort)}>
                    {Object.entries(sortNames).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {filmstrip && activeReel && hero && (
                <button className="zs-quiet" onClick={() => inspect({ p: hero, at: 0 })}>
                  <Expand size={14} />
                  快速预览
                </button>
              )}
              {(browse || projects.length > 0) && !few && !filmstrip && (
                <div className="zs-switch" role="group" aria-label="项目视图">
                  {([false, true] as const).map((v) => (
                    <button
                      key={String(v)}
                      className="zs-tool"
                      aria-pressed={list === v}
                      aria-label={v ? '列表视图' : '网格视图'}
                      title={v ? '列表视图' : '网格视图'}
                      onClick={() => setList(v)}
                    >
                      {v ? <List size={15} /> : <LayoutGrid size={15} />}
                    </button>
                  ))}
                </div>
              )}
              {!browse && projects.length > 0 && (
                <>
                  <i />
                  <button className="zs-all" onClick={() => setActiveTab('projects')}>
                    全部项目
                    <ChevronRight size={15} />
                  </button>
                </>
              )}
            </div>
          </header>
          {filmstrip && activeReel && hero ? (
            <ContactStrip p={hero} reel={activeReel} preview={(at) => inspect({ p: hero, at })} />
          ) : shown.length || few ? (
            <div
              className={
                !few && list
                  ? 'zs-list'
                  : 'zs-grid' +
                    (few ? ' few' : '') +
                    (fullCard ? ' single' : '') +
                    (shown.length === 2 && !browse ? ' pair' : '')
              }
            >
              {shown.map(tile)}

              {few &&
                storyIds.map((id) => (
                  <div key={id} className="zs-tile zs-template">
                    <button
                      className="zs-preview-open"
                      onClick={() => setExpand(id)}
                      title={'预览《' + featured[id].name + '》'}
                    >
                      <div className="zs-cover">
                        <img
                          src={illustrations[id]}
                          fetchPriority="low"
                          decoding="async"
                          alt=""
                          draggable={false}
                        />
                        <div className="zs-clip-labels">
                          <span>
                            <Glyph name={id === 'lantern' ? 'play' : 'library'} size={14} />
                            {id === 'lantern' ? '示例工程' : '故事模板'}
                          </span>
                        </div>
                        <span className="zs-read">
                          {id === 'lantern' ? <Play size={16} /> : <Expand size={16} />}
                        </span>
                      </div>
                      <span className="zs-tile-text">
                        <strong>{featured[id].name}</strong>
                        <small>
                          {featured[id].genre}
                          <i />
                          {id === 'lantern' ? '20 秒' : '4 个分镜'}
                        </small>
                      </span>
                    </button>
                    <button
                      className="zs-tool zs-tile-more"
                      aria-label={id === 'lantern' ? '打开示例' : '使用模板 ' + featured[id].name}
                      title={id === 'lantern' ? '打开示例' : '使用模板'}
                      onClick={() => (id === 'lantern' ? void openDemo() : launchStudio(id))}
                    >
                      <ArrowUpRight size={16} />
                    </button>
                  </div>
                ))}
            </div>
          ) : (
            <div className="zs-empty">
              <ObjectIcon kind={projects.length ? 'import' : 'script'} />
              <strong>
                {!projects.length
                  ? '创建你的第一个项目'
                  : category === 'stars' && !filter
                    ? '还没有星标项目'
                    : '没有找到匹配的项目'}
              </strong>
              <span>
                {!projects.length
                  ? '可以新建剧本，也可以将已有项目文件夹拖到这里。'
                  : category === 'stars' && !filter
                    ? '在项目封面上点星形图标，就能在这里快速找到。'
                    : '试试其他关键词，或清除筛选条件。'}
              </span>
              {!projects.length ? (
                <button className="zs-neutral" onClick={() => launchStudio()}>
                  新建项目 <ArrowRight size={15} />
                </button>
              ) : (
                <button className="zs-neutral" onClick={changeMode}>
                  查看全部
                </button>
              )}
            </div>
          )}
          {!few && !filmstrip && others.length > shown.length && (
            <button
              className="zs-quiet zs-more"
              onClick={() =>
                browse || filter || category !== 'all' ? load(count + 36) : setActiveTab('projects')
              }
            >
              {browse || filter || category !== 'all'
                ? '显示更多'
                : '查看全部 ' + projects.length + ' 个项目'}
              <ChevronDown size={15} />
            </button>
          )}
        </section>
      </div>
      {(copy || dragging) && (
        <div className="zs-drop">
          <ObjectIcon kind="import" />
          <b>{copy ? '正在复制项目…' : '松开以导入项目文件夹或剧本'}</b>
          <small>保留原始文件</small>
        </div>
      )}
      {menu && current && (
        <FloatingMenu state={menu} close={() => showMenu(null)}>
          <button role="menuitem" onClick={() => inspect({ p: current, at: 0 })}>
            <Expand size={15} />
            快速预览<kbd>Space</kbd>
          </button>
          <button role="menuitem" onClick={() => enterProjectMode(current.name, 'workflow')}>
            <Glyph name="workflow" size={16} />
            进入工作台
          </button>
          <button role="menuitem" onClick={() => enterProjectMode(current.name, 'canvas')}>
            <Glyph name="canvas" size={16} />
            打开画布
          </button>
          <button role="menuitem" onClick={() => openProjectEntryPicker(current)}>
            <PanelsTopLeft size={15} />
            选择打开方式
          </button>
          <hr />
          <button role="menuitem" onClick={() => star(current)}>
            <Star size={15} />
            {stars.includes(current.meta.id) ? '移除星标' : '添加星标'}
          </button>
          <button role="menuitem" onClick={() => flip(current)}>
            {current === main ? <PinOff size={15} /> : <Pin size={15} />}
            {current === main ? '取消首页置顶' : '在首页置顶'}
          </button>
          <button role="menuitem" onClick={() => changeProject(current.name, 'duplicate')}>
            <Copy size={15} />
            复制项目
          </button>
          <button role="menuitem" onClick={() => changeProject(current.name, 'rename')}>
            <Pencil size={15} />
            重命名
          </button>
          <button role="menuitem" onClick={() => changeProject(current.name, 'handoff')}>
            <FolderOutput size={15} />
            导出迁移副本
          </button>
          <button role="menuitem" onClick={() => void openDir(current.dirPath)}>
            <FolderOpen size={15} />
            打开文件夹
          </button>
          <hr />
          <button role="menuitem" className="zs-danger" onClick={() => changeProject(current.name, 'trash')}>
            <Trash2 size={15} />
            移入回收站
          </button>
        </FloatingMenu>
      )}
      {expanded && <StorySheet id={expanded} close={() => setExpand(null)} example={() => void openDemo()} />}
      {view && (
        <ProjectViewer
          p={view.p}
          reel={view.p === hero && activeReel ? activeReel : reels.get(view.p.name)}
          start={view.at}
          pin={(n) => flip(view.p, n)}
          pinned={view.p === main}
          close={() => inspect(null)}
        />
      )}
    </div>
  );
}
