import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  CircleAlert,
  FileCode2,
  FolderInput,
  FolderOpen,
  History,
  ListFilter,
  LoaderCircle,
  Power,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { IpcResult, SkillDetail, SkillHistoryEntry, SkillSummary } from '@shared/types';
import { Glyph } from '@renderer/components/Glyphs';
import { useViewPref } from '@renderer/components/StudioRail';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { SkillArt, SkillGlyph } from './SkillArt';
import { SkillEditor, SkillFiles, SkillGuide, SkillHistory, type Target } from './SkillPanels';
import { SkillSheets, type NewSkill, type DialogState } from './SkillSheets';
import { skillDrafts, composeKey } from './skill-drafts';
import {
  browseSkills,
  filters,
  folderName,
  formatStamp,
  groups,
  newSource,
  overlapsSkillFolder,
  profile,
  sourceNames,
  stages,
  stageText,
  type Lane,
  type SkillFilter,
} from './skill-library';
import './skills-view.css';

type Pane = 'guide' | 'source' | 'files' | 'history';
type Loaded = { name: string; data?: SkillDetail; error?: string };
const errorText = (e: unknown) => (e instanceof Error ? e.message : '操作失败，请检查文件和目录权限。');
const normal = (text: string) => text.replace(/\r\n?/g, '\n');
const asResult = <T,>(result: IpcResult<T>, message: string): T => {
  if (!result.ok || result.data === undefined) throw new Error(result.error || message);
  return result.data;
};
const summaryOf = (item: SkillDetail): SkillSummary => {
  const { content: _text, referenceFiles: _files, ...summary } = item;
  return summary;
};
function patchSummary(item: SkillSummary) {
  useStudioStore.setState((s) => ({
    skills: s.skills.some((x) => x.name === item.name)
      ? s.skills.map((x) => (x.name === item.name ? item : x))
      : [...s.skills, item],
  }));
}

function FilterMenu({ filter, pick }: { filter: SkillFilter; pick: (key: SkillFilter) => void }) {
  const [shown, show] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!shown) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) show(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        show(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [shown]);
  return (
    <div
      className="zs-sk-filter"
      ref={root}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <button
        ref={trigger}
        className="zs-tool"
        aria-label="筛选技能"
        aria-expanded={shown}
        aria-pressed={filter !== 'all' || shown}
        title="按来源、状态或分类筛选"
        onClick={() => show(!shown)}
      >
        <ListFilter size={17} />
      </button>
      {shown && (
        <div className="zs-sk-menu" role="group" aria-label="技能筛选条件">
          {(Object.keys(filters) as SkillFilter[]).map((key) => (
            <React.Fragment key={key}>
              {key === 'director_suite' && <h4>技能分类</h4>}
              <button
                aria-pressed={filter === key}
                onClick={() => {
                  pick(key);
                  show(false);
                  trigger.current?.focus();
                }}
              >
                {filters[key]}
                {key === filter && <Check size={14} />}
              </button>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

interface Selection {
  name: string;
  pane: Pane;
}
let lastSelection: Selection = { name: '', pane: 'guide' };

export const SkillsView: React.FC = () => {
  const items = useStudioStore((s) => s.skills);
  const notify = useStudioStore((s) => s.pushToast);
  const paths = useStudioStore((s) => s.systemInfo);
  const project = useStudioStore((s) => s.projects.find((item) => item.name === s.activeProjectName)?.name);
  const revision = useSyncExternalStore(skillDrafts.subscribe, skillDrafts.version);
  const busy = !!skillDrafts.busy;
  const [lane, setLane] = useState<Lane>('all');
  const [filter, setFilter] = useState<SkillFilter>('all');
  const [query, setQuery] = useState('');
  const [pins, changePins] = useViewPref<string[]>('skills.starred', []);
  const [selection, select] = useState(lastSelection.name);
  const [pane, choose] = useState<Pane>(lastSelection.pane);
  const [loadedSkill, setDocument] = useState<Loaded>();
  const [attempt, retry] = useState(0);
  const [focus, setFocus] = useState(false);
  const [target, setTarget] = useState<Target>();
  const [dialog, open] = useState<DialogState>();
  const [failure, setFailure] = useState('');
  const mounted = useRef(false);
  const request = useRef(0);
  const active = useRef('');
  const searchInput = useRef<HTMLInputElement>(null);
  const rowList = useRef<HTMLDivElement>(null);
  const pinned = useMemo(() => new Set(Array.isArray(pins) ? pins : []), [pins]);
  const drafted = useMemo(
    () => new Set(items.filter((x) => !!skillDrafts.get(x.name)).map((x) => x.name)),
    [items, revision]
  );
  const { rows, counts } = useMemo(
    () => browseSkills(items, query, filter, lane, pinned, drafted),
    [items, query, filter, lane, pinned, drafted]
  );
  const summary = rows.find((s) => s.name === selection) ?? rows[0];
  const name = summary?.name ?? '';
  const loaded = loadedSkill?.name === name ? loadedSkill : undefined;
  const detail = loaded?.data && summary ? { ...loaded.data, ...summary } : undefined;
  const draft = name ? skillDrafts.get(name) : null;
  const raw = detail ? normal(detail.content) : '';
  const text = draft?.content ?? raw;
  const conflict = !!detail && !!draft && raw !== draft.base && raw !== draft.content;
  const focused = !!summary && focus && pane === 'source';
  const enabledCount = items.filter((s) => s.enabled).length;
  const currentProfile = summary ? profile(summary) : null;
  const saving = skillDrafts.busy === 'save:' + name;
  const newDraft = !!skillDrafts.get(composeKey);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      skillDrafts.flush();
    };
  }, []);
  useEffect(() => {
    active.current = name;
    if (!name) return;
    lastSelection = { name, pane };
    const selected = rowList.current?.querySelector<HTMLElement>('[aria-current=true]');
    selected?.scrollIntoView({ block: 'nearest' });
  }, [name, pane, pinned]);
  useEffect(() => {
    const ticket = ++request.current;
    if (!name) return;
    let cancelled = false;
    void window.studio.skills
      .get(name)
      .then((result) => {
        if (cancelled || ticket !== request.current) return;
        const data = asResult(result, '无法读取技能原文。');
        if (data.name !== name) throw new Error('读取的技能与所选项目不一致，请重试。');
        setDocument({ name, data });
        if (skillDrafts.get(name)?.content === normal(data.content) && skillDrafts.busy !== 'save:' + name)
          skillDrafts.drop(name);
      })
      .catch((e) => {
        if (!cancelled && ticket === request.current) setDocument({ name, error: errorText(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [name, summary?.updatedAt, summary?.source, attempt]);

  function install(item: SkillDetail) {
    if (mounted.current && active.current === item.name) {
      request.current++;
      setDocument({ name: item.name, data: item });
    }
    patchSummary(summaryOf(item));
  }
  function navigate(route: Pane, point?: Target) {
    setTarget(point);
    choose(route);
    if (route !== 'source') setFocus(false);
  }
  function clear() {
    setFilter('all');
    setLane('all');
    setQuery('');
  }
  function show(state: DialogState) {
    setFailure('');
    open(state);
  }
  function close() {
    setFailure('');
    open(undefined);
  }
  function jump(item: SkillDetail, route: Pane = 'guide') {
    install(item);
    if (!mounted.current) return;
    clear();
    select(item.name);
    navigate(route);
    close();
    setDocument({ name: item.name, data: item });
  }
  function mutate(label: string, fn: () => Promise<void>, inside = false) {
    if (skillDrafts.busy) return;
    setFailure('');
    void skillDrafts.run(label, fn).catch((e) => {
      if (inside && mounted.current) setFailure(errorText(e));
      else notify('error', errorText(e));
    });
  }
  function toggle(item: SkillSummary) {
    mutate('toggle:' + item.name, async () => {
      const result = asResult(await window.studio.skills.setEnabled(item.name, !item.enabled), '切换失败。');
      patchSummary(result);
      notify('info', '「' + profile(result).title + '」已' + (result.enabled ? '启用' : '停用'));
    });
  }
  function assign(item: SkillDetail, values: string[]) {
    mutate(
      'tasks',
      async () => {
        const result = asResult(
          await window.studio.skills.setBoundStages(item.name, values),
          '关联任务保存失败。'
        );
        patchSummary(result);
        if (mounted.current) {
          if (lane !== 'all' && !result.boundStages.includes(lane)) setLane('all');
          select(result.name);
          close();
        }
        notify('success', '已更新关联任务');
      },
      true
    );
  }
  function openDir(item: SkillDetail) {
    const root = item.source === 'builtin' ? paths?.builtinSkillsDir : paths?.userSkillsDir;
    if (!root || /[\\/:]/.test(item.name) || /^\.+$/.test(item.name)) {
      notify('error', '暂时无法确定技能目录。');
      return;
    }
    void window.studio.system
      .openFolder(root.replace(/[\\/]+$/, '') + '/' + item.name)
      .then((result) => {
        if (!result.ok || !result.data) notify('error', result.error || '无法打开技能目录。');
      })
      .catch((e) => notify('error', errorText(e)));
  }
  function create(input: NewSkill) {
    mutate(
      'create',
      async () => {
        const item = asResult(
          await window.studio.skills.save({
            name: input.id,
            content: newSource(input.id, input.title, input.goal, input.tasks),
            reason: '创建技能',
            isNew: true,
          }),
          '新建失败。'
        );
        let created = item;
        let warning = '';
        // A user may reuse the identifier of a deleted skill. Clear any previous registry assignments.
        if (input.tasks.length || item.boundStages.length) {
          try {
            const changed = asResult(
              await window.studio.skills.setBoundStages(item.name, input.tasks),
              '请重新设置关联任务。'
            );
            created = { ...item, ...changed };
          } catch (e) {
            warning = '技能已创建，关联任务未保存。' + errorText(e);
          }
        }
        skillDrafts.drop(composeKey);
        jump(created, 'source');
        if (warning) notify('error', warning);
        else notify('success', '已创建「' + profile(created).title + '」，可以继续编辑原文。');
      },
      true
    );
  }
  function importSkill() {
    mutate('pick', async () => {
      const source = asResult(
        await window.studio.system.pickFolder('选择包含 SKILL.md 的技能文件夹'),
        '无法选择文件夹。'
      );
      if (!source || !mounted.current) return;
      const id = folderName(source);
      if (!id || id.startsWith('.')) throw new Error('请选择单个技能文件夹，目录根部应包含 SKILL.md。');
      if (paths?.userSkillsDir && overlapsSkillFolder(source, paths.userSkillsDir)) {
        throw new Error('这里已经是工作室的技能目录。请选择另一份独立的技能文件夹。');
      }
      const same = items.find((item) => item.name.toLowerCase() === id.toLowerCase());
      if (same && skillDrafts.get(same.name)) {
        clear();
        select(same.name);
        navigate('source');
        throw new Error('同名技能有草稿，请先保存或放弃草稿，再导入。');
      }
      show({
        type: 'confirm',
        title: same ? '替换同名技能？' : '导入技能',
        message:
          '所选目录\n' +
          source +
          '\n\n' +
          (same
            ? '将替换「' + profile(same).title + '」的原文及参考文件。当前版本会先存入历史。'
            : '将复制 SKILL.md 及随附参考文件。请确认你信任这份技能的来源。'),
        submit: same ? '备份并替换' : '确认导入',
        danger: !!same,
        action: () =>
          mutate(
            'import',
            async () => {
              const item = asResult(
                await window.studio.skills.importFolder(source),
                '导入失败，请检查目录和 SKILL.md。'
              );
              jump(item);
              notify('success', '已导入「' + profile(item).title + '」');
            },
            true
          ),
      });
    });
  }
  function save(item: SkillDetail, confirmed?: string) {
    const pending = skillDrafts.get(item.name);
    if (!pending || busy) return;
    const submitted = pending.content;
    if (!submitted.trim()) {
      const message = '技能原文不能为空，请填写规则或放弃草稿。';
      if (confirmed !== undefined) setFailure(message);
      else notify('error', message);
      return;
    }
    mutate(
      'save:' + item.name,
      async () => {
        const fresh = asResult(await window.studio.skills.get(item.name), '读取最新技能失败，草稿已保留。');
        if (fresh.name !== item.name) throw new Error('未能核实原文件，草稿已保留。');
        const current = normal(fresh.content);
        if (current === submitted) {
          skillDrafts.acknowledge(item.name, submitted, current);
          install(fresh);
          if (mounted.current) close();
          return;
        }
        if (current !== (confirmed ?? pending.base)) {
          install(fresh);
          if (mounted.current && active.current === item.name) {
            show({
              type: 'confirm',
              title: '原文件已更新',
              message:
                '「' +
                profile(item).title +
                '」已在其他位置修改。继续会把最新文件存入历史，再用本机草稿替换它。取消后可保留草稿继续核对。',
              submit: '备份并覆盖',
              danger: true,
              action: () => save(fresh, current),
            });
          } else notify('error', '原文件已更新，未覆盖「' + profile(item).title + '」，本机草稿已保留。');
          return;
        }
        const result = asResult(
          await window.studio.skills.save({
            name: item.name,
            content: fresh.content.includes('\r\n') ? submitted.replace(/\n/g, '\r\n') : submitted,
            reason: '在创作技能中编辑',
          }),
          '保存失败，草稿已保留。'
        );
        if (result.name !== item.name) throw new Error('返回的技能不一致，草稿已保留。');
        skillDrafts.acknowledge(item.name, submitted, normal(result.content));
        install(result);
        if (mounted.current && confirmed !== undefined) close();
        notify(
          'success',
          '已保存「' +
            profile(result).title +
            '」' +
            (skillDrafts.get(item.name) ? '，后续输入仍在草稿中。' : '')
        );
      },
      confirmed !== undefined
    );
  }
  function discard(item: SkillDetail) {
    show({
      type: 'confirm',
      title: '放弃本机草稿？',
      danger: true,
      submit: '放弃草稿',
      message: '「' + profile(item).title + '」将恢复为已保存的原文。本次未保存的编辑将被清除。',
      action: () => {
        skillDrafts.drop(item.name);
        close();
      },
    });
  }
  function revise(item: SkillDetail, action: 'restore' | 'reset' | 'delete', entry?: SkillHistoryEntry) {
    const remove = action === 'delete',
      reset = action === 'reset';
    const title = remove ? '删除技能？' : reset ? '恢复内置版本？' : '恢复历史版本？';
    const message =
      '「' +
      profile(item).title +
      '」' +
      (remove
        ? '的技能文件和参考资料将从个人技能库移除。'
        : reset
          ? '将恢复为内置原文及配套参考资料。'
          : '将恢复至 ' + formatStamp(entry!.timestamp) + ' 的备份。') +
      (remove ? '' : '当前已保存的文件会先存入历史。') +
      (skillDrafts.get(item.name) ? '\n\n本机仍有未保存的草稿，继续操作会清除这份草稿。' : '');
    show({
      type: 'confirm',
      title,
      message,
      submit: remove ? '确认删除' : reset ? '恢复内置' : '恢复此版',
      danger: true,
      action: () =>
        mutate(
          action,
          async () => {
            if (remove) {
              if (!asResult(await window.studio.skills.remove(item.name), '删除失败。'))
                throw new Error('删除失败。');
              useStudioStore.setState((s) => ({ skills: s.skills.filter((x) => x.name !== item.name) }));
              if (mounted.current) changePins([...pinned].filter((id) => id !== item.name));
            } else {
              const restored = asResult(
                await (reset
                  ? window.studio.skills.resetToBuiltin(item.name)
                  : window.studio.skills.restoreHistory(item.name, entry!.id)),
                '恢复失败，原有草稿已保留。'
              );
              install(restored);
            }
            skillDrafts.drop(item.name);
            if (mounted.current) {
              navigate('guide');
              close();
            }
            notify('success', remove ? '已删除自建技能' : reset ? '已恢复内置版本' : '已恢复历史版本');
          },
          true
        ),
    });
  }
  function copy(data: string, label: string, goToProject = false) {
    void (async () => {
      try {
        await navigator.clipboard.writeText(data);
        const store = useStudioStore.getState();
        if (goToProject && project && store.activeProjectName === project && mounted.current) {
          store.setActiveTab('workflow');
          window.setTimeout(() => {
            const next = useStudioStore.getState();
            if (next.activeProjectName === project && next.activeTab === 'workflow') {
              window.dispatchEvent(new CustomEvent('zy:workbench-jump', { detail: { sub: 'chat' } }));
            }
          }, 60);
          notify('success', '指令已复制。在「' + project + '」的创作对话中按 Ctrl + V 粘贴。');
        } else notify('success', label + '已复制');
      } catch {
        if (mounted.current) show({ type: 'copy', title: '复制' + label, text: data });
      }
    })();
  }
  function star(id: string) {
    select(id);
    const next = new Set(pinned);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    changePins([...next]);
  }
  function setCurrent(id: string) {
    if (id === name) {
      select(id);
      return;
    }
    skillDrafts.flush();
    select(id);
    navigate('guide');
  }

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || dialog || window.document.querySelector('dialog[open]')) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (detail && draft) save(detail);
        return;
      }
      if (
        (mod && event.key.toLowerCase() === 'f' && pane !== 'source') ||
        (event.key === '/' &&
          !mod &&
          !event.altKey &&
          !(event.target as HTMLElement)?.matches('input,textarea,[contenteditable=true]'))
      ) {
        event.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
      }
      if (event.key === 'F2' && detail) {
        event.preventDefault();
        navigate('source', { offset: 0, length: 0 });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const tabs: [Pane, string, React.ReactNode][] = [
    ['guide', '用法', <BookOpen size={15} />],
    ['source', '技能原文', <FileCode2 size={15} />],
    ['files', '参考文件', <FolderOpen size={15} />],
    ['history', '历史版本', <History size={15} />],
  ];
  const selectFilter = (key: SkillFilter) => {
    setFilter(key);
    setLane('all');
    setQuery('');
  };
  const editing = pane === 'source';

  return (
    <div className="zs-sk-root" data-focus={focused || undefined}>
      <div className="zs-sk-top">
        <div className="zs-sk-titlebar">
          <h1>创作技能</h1>
          <span className="zs-sk-total">
            <i data-idle={!enabledCount || undefined} />
            {enabledCount} 项已启用
          </span>
          <div className="zs-sk-space" />
          {skillDrafts.error ? (
            <button className="zs-quiet zs-sk-retry" onClick={() => skillDrafts.flush()}>
              <CircleAlert size={14} />
              重试暂存
            </button>
          ) : (
            drafted.size > 0 && (
              <button
                className="zs-quiet zs-sk-drafted"
                aria-pressed={filter === 'drafts'}
                onClick={() => {
                  selectFilter(filter === 'drafts' ? 'all' : 'drafts');
                  navigate('guide');
                }}
              >
                <i />
                草稿 {drafted.size}
              </button>
            )
          )}
          <button
            className="zs-neutral"
            onClick={importSkill}
            title="导入包含 SKILL.md 的文件夹"
            disabled={busy}
          >
            <FolderInput size={16} />
            导入<span className="zs-sk-extra">技能</span>
          </button>
          <button
            className="zs-primary zs-sk-new"
            onClick={() => show({ type: 'create' })}
            disabled={busy}
            title={newDraft ? '继续新建草稿' : '新建技能'}
          >
            <Glyph name="new" size={16} />
            新建技能{newDraft && <i />}
          </button>
        </div>
        <nav aria-label="按创作任务筛选" className="zs-sk-lanes">
          {([['all', '全部'], ...stages] as [Lane, string][]).map(([key, title]) => (
            <button
              key={key}
              aria-pressed={lane === key}
              title={title + ' · ' + counts.get(key) + ' 项'}
              onClick={() => {
                setLane(key);
                navigate('guide');
              }}
            >
              {key === 'all' ? <Glyph name="library" size={16} /> : <SkillGlyph kind={key} size={15} />}
              {title}
              <small>{counts.get(key)}</small>
            </button>
          ))}
        </nav>
      </div>
      <div className="zs-sk-main">
        <aside className="zs-sk-library" aria-label="技能库">
          <div className="zs-sk-find">
            <div className="zs-sk-search">
              <Search size={15} />
              <input
                ref={searchInput}
                aria-label="搜索技能"
                value={query}
                placeholder="搜索技能或任务"
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (pane !== 'guide') navigate('guide');
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setQuery('');
                    e.currentTarget.blur();
                  }
                  if ((e.key === 'ArrowDown' || e.key === 'Enter') && rows.length) {
                    e.preventDefault();
                    setCurrent(rows[0].name);
                    rowList.current?.querySelector<HTMLButtonElement>('.zs-sk-select')?.focus();
                  }
                }}
              />
              {query ? (
                <button
                  className="zs-sk-clear"
                  aria-label="清空搜索"
                  onClick={() => {
                    setQuery('');
                    searchInput.current?.focus();
                  }}
                >
                  <X size={14} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </div>
            <FilterMenu
              filter={filter}
              pick={(key) => {
                selectFilter(key);
                navigate('guide');
              }}
            />
          </div>
          {filter !== 'all' && (
            <div className="zs-sk-active-filter">
              <button onClick={() => setFilter('all')} title="清除筛选">
                {filters[filter]} <X size={12} />
              </button>
              <small>{rows.length} 项</small>
            </div>
          )}
          <div
            ref={rowList}
            className="zs-sk-list"
            role="navigation"
            aria-label="技能列表"
            onKeyDown={(e) => {
              if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
              const input = e.target as HTMLElement;
              if (!input.classList.contains('zs-sk-select')) return;
              const controls = Array.from(
                rowList.current?.querySelectorAll<HTMLButtonElement>('.zs-sk-select') ?? []
              );
              const at = controls.indexOf(input as HTMLButtonElement);
              const next =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? controls.length - 1
                    : at + (e.key === 'ArrowUp' ? -1 : 1);
              e.preventDefault();
              if (controls[next] && rows[next]) {
                setCurrent(rows[next].name);
                controls[next].focus();
              }
            }}
          >
            {rows.map((item) => {
              const p = profile(item),
                chosen = item.name === name,
                marked = drafted.has(item.name);
              return (
                <div
                  key={item.name}
                  className="zs-sk-row zs-sk-tone"
                  data-art={p.art}
                  data-selected={chosen || undefined}
                  data-muted={!item.enabled || undefined}
                >
                  <button
                    className="zs-sk-select"
                    aria-current={chosen}
                    aria-label={p.title}
                    title={p.title + ' · ' + item.name}
                    onClick={() => setCurrent(item.name)}
                  >
                    <span className="zs-sk-badge">
                      <SkillGlyph kind={p.art} />
                    </span>
                    <span className="zs-sk-rowtext">
                      <strong>
                        <span className="zs-sk-crop">{p.title}</span>
                        {pinned.has(item.name) && <Star size={12} fill="currentColor" />}
                      </strong>
                      <small className="zs-sk-crop">
                        {marked && <b>草稿</b>}
                        {stageText(item.boundStages) || '未关联任务'}
                      </small>
                    </span>
                  </button>
                  <button
                    className="zs-tool zs-sk-toggle-row"
                    role="switch"
                    aria-checked={item.enabled}
                    disabled={busy}
                    aria-label={(item.enabled ? '停用' : '启用') + p.title}
                    title={item.enabled ? '停用此技能' : '此技能已停用，点击启用'}
                    onClick={() => toggle(item)}
                  >
                    {skillDrafts.busy === 'toggle:' + item.name ? (
                      <LoaderCircle size={14} className="zs-sk-spinner" />
                    ) : (
                      <Power size={14} />
                    )}
                  </button>
                </div>
              );
            })}
            {!rows.length && <div className="zs-sk-zero">没有匹配的技能</div>}
          </div>
        </aside>
        {!summary || !currentProfile ? (
          <div className="zs-sk-blank zs-sk-empty">
            <Glyph name="skills" size={30} lit />
            <h2>{items.length ? '没有匹配的技能' : '添加第一份创作技能'}</h2>
            <p>
              {items.length
                ? '换个关键词，或清除当前筛选条件。'
                : '把常用的写作、分镜或评审要求保存为可复用规则。'}
            </p>
            {items.length ? (
              <button type="button" className="zs-neutral" onClick={clear}>
                清除全部筛选
              </button>
            ) : (
              <button type="button" className="zs-ink" onClick={() => show({ type: 'create' })}>
                新建技能
              </button>
            )}
          </div>
        ) : (
          <section
            className="zs-sk-inspector zs-sk-tone"
            data-art={currentProfile.art}
            data-editing={editing || undefined}
            aria-label="技能详情"
          >
            <div className="zs-sk-cover">
              <div className="zs-sk-intro">
                <div className="zs-sk-kicker">
                  <span>{groups[summary.category]}</span>
                  <i />
                  {sourceNames[summary.source]}
                  {summary.version && (
                    <>
                      <i />
                      <span className="zs-sk-crop" title={summary.version}>
                        {/^v/i.test(summary.version) ? summary.version : 'v' + summary.version}
                      </span>
                    </>
                  )}
                </div>
                <div className="zs-sk-name">
                  <h2 title={summary.title} className="zs-sk-crop">
                    {currentProfile.title}
                  </h2>
                  <button
                    className="zs-tool zs-sk-star"
                    aria-pressed={pinned.has(name)}
                    title={pinned.has(name) ? '取消收藏' : '收藏并置顶'}
                    aria-label={pinned.has(name) ? '取消收藏' : '收藏技能'}
                    onClick={() => star(name)}
                  >
                    <Star size={17} fill={pinned.has(name) ? 'currentColor' : 'none'} />
                  </button>
                </div>
                <p title={currentProfile.about}>{currentProfile.about}</p>
                <div className="zs-sk-meta">
                  <button
                    type="button"
                    className="zs-sk-toggle"
                    role="switch"
                    aria-checked={summary.enabled}
                    title={summary.enabled ? '停用此技能' : '启用此技能'}
                    onClick={() => toggle(summary)}
                    disabled={busy}
                  >
                    <i />
                    {summary.enabled ? '已启用' : '已停用'}
                  </button>
                  <span className="zs-sk-vline" />
                  <button
                    type="button"
                    className="zs-sk-assign"
                    title="管理关联任务"
                    aria-label="关联任务"
                    disabled={!detail || busy}
                    onClick={() => detail && show({ type: 'stages', detail })}
                  >
                    <SlidersHorizontal size={14} />
                    <span className="zs-sk-crop">{stageText(summary.boundStages) || '关联任务'}</span>
                    <ChevronDown size={13} />
                  </button>
                </div>
              </div>
              <SkillArt key={name} kind={currentProfile.art} />
            </div>
            <div className="zs-sk-nav">
              <nav aria-label="技能内容">
                {tabs.map(([key, label, icon]) => (
                  <button type="button" key={key} aria-pressed={pane === key} onClick={() => navigate(key)}>
                    {icon}
                    {label}
                    {key === 'source' && draft && <i title="本机草稿" />}
                    {key === 'files' && summary.fileCount > 1 && <small>{summary.fileCount - 1}</small>}
                  </button>
                ))}
              </nav>
              <div className="zs-sk-space" />
              {summary.source === 'override' && (
                <button
                  className="zs-tool"
                  title="恢复内置版本"
                  aria-label="恢复内置版本"
                  disabled={busy || !detail}
                  onClick={() => detail && revise(detail, 'reset')}
                >
                  <RotateCcw size={16} />
                </button>
              )}
              {summary.source === 'user' && (
                <button
                  className="zs-tool zs-sk-trash"
                  title="删除技能"
                  aria-label="删除技能"
                  disabled={busy || !detail}
                  onClick={() => detail && revise(detail, 'delete')}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            {loaded?.error ? (
              <div className="zs-sk-blank" role="alert">
                <CircleAlert />
                {loaded.error}
                <button
                  className="zs-neutral"
                  onClick={() => {
                    setDocument(undefined);
                    retry((n) => n + 1);
                  }}
                >
                  <RefreshCw size={14} />
                  重新读取
                </button>
              </div>
            ) : !detail ? (
              <div className="zs-sk-blank" role="status">
                <LoaderCircle className="zs-sk-spinner" />
                正在读取技能
              </div>
            ) : pane === 'source' ? (
              <SkillEditor
                key={name}
                detail={detail}
                text={text}
                dirty={!!draft}
                busy={busy}
                saving={saving}
                failed={skillDrafts.error}
                conflict={conflict}
                focused={focused}
                setFocused={setFocus}
                target={target}
                onChange={(value) => skillDrafts.edit(name, draft?.base ?? raw, value, saving)}
                onSave={() => save(detail)}
                discard={() => discard(detail)}
                copy={copy}
              />
            ) : pane === 'history' ? (
              <SkillHistory
                key={name}
                detail={detail}
                busy={busy}
                restore={(item) => revise(detail, 'restore', item)}
              />
            ) : pane === 'files' ? (
              <SkillFiles key={name} detail={detail} open={() => openDir(detail)} copy={copy} />
            ) : (
              <SkillGuide
                key={name}
                detail={detail}
                content={text}
                jump={(point) => navigate('source', point)}
                copy={copy}
                project={project}
                tryExample={(value) => copy(value, '示例指令', true)}
              />
            )}
          </section>
        )}
      </div>
      {dialog && (
        <SkillSheets
          key={dialog.type}
          state={dialog}
          lane={lane}
          items={items}
          busy={busy}
          close={close}
          error={failure}
          create={create}
          assign={assign}
        />
      )}
    </div>
  );
};
