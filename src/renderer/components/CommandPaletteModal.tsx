import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, CircleAlert, CornerDownLeft, LoaderCircle, Star, X } from 'lucide-react';
import { flushSession } from '@renderer/save-session';
import { Glyph } from './Glyphs';
import { Frame } from './ProjectViewer';
import { useViewPref } from './StudioRail';
import { CommandIcon, Preview, useCovers } from './CommandPreview';
import {
  projectRoute,
  routeLabel,
  useCommands,
  type Command,
  type CommandPaletteModalProps,
} from './commandActions';
import {
  groupCommands,
  moveSelection,
  rememberCommand,
  scopeLabels,
  type CommandScope,
  type CommandTarget,
} from './commandSearch';
import './commandPalette.css';

export type { WorkbenchSubTarget } from './commandActions';

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = (props) =>
  props.open ? <CommandPanel {...props} /> : null;

function Keys({ value }: { value: string }) {
  return (
    <span className="zs-cmd-keys">
      {value.split(' ').map((k) => (
        <kbd key={k}>{k}</kbd>
      ))}
    </span>
  );
}

function MatchedTitle({ title, query }: { title: string; query: string }) {
  const words = query.trim().split(/\s+/).filter(Boolean);
  const text = title.toLowerCase();
  let at = -1,
    width = 0;
  for (const word of words) {
    const start = text.indexOf(word.toLowerCase());
    if (start >= 0 && (at < 0 || start < at)) {
      at = start;
      width = word.length;
    }
  }
  return (
    <span title={title} className="zs-cmd-name">
      {at < 0 ? (
        title
      ) : (
        <>
          {title.slice(0, at)}
          <mark>{title.slice(at, at + width)}</mark>
          {title.slice(at + width)}
        </>
      )}
    </span>
  );
}

function CommandPanel(props: CommandPaletteModalProps) {
  const { commands, favorite } = useCommands(props);
  const [stored, saveHistory] = useViewPref<string[]>('cmd-history', []);
  const history = Array.isArray(stored) ? stored : [];
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<CommandScope>('all');
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const listId = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const outside = useRef(false);
  const composing = useRef(false);
  const pending = useRef(false);
  const reveal = useRef(true);
  const pointer = useRef<[number, number] | null>(null);
  const hover = useRef<number | undefined>(undefined);
  const rows = useMemo(
    () => groupCommands(commands, query, scope, history),
    [commands, query, scope, history]
  );
  const index = Math.max(
    rows.findIndex((r) => r.item.id === choice),
    0
  );
  const selected = rows[index];
  const item = selected?.item;
  const primary = item?.project ? projectRoute(item, selected.target) : undefined;
  const alternate = primary === 'canvas' ? 'workflow' : 'canvas';
  const selectedName = item?.project?.name || item?.context?.name;
  const names = rows.slice(0, 6).flatMap((m) => (m.item.project ? [m.item.project.name] : []));
  if (selectedName) names.push(selectedName);
  const covers = useCovers(Array.from(new Set(names)));
  const newProject = commands.find((c) => c.id === 'new-drama');
  const noProjects = scope === 'projects' && !commands.some((c) => c.project);
  const hasQuery = Boolean(query.trim());

  useLayoutEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    input.current?.focus({ preventScroll: true });
    return () => {
      window.clearTimeout(hover.current);
      dialog.close();
    };
  }, []);

  useLayoutEffect(() => {
    if (!reveal.current || !list.current) return;
    const el = list.current.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el) return;
    const box = list.current.getBoundingClientRect();
    const row = el.getBoundingClientRect();
    if (index === 0) list.current.scrollTop = 0;
    else if (row.bottom > box.bottom - 5) list.current.scrollTop += row.bottom - box.bottom + 5;
    else if (row.top < box.top + 5) list.current.scrollTop += row.top - box.top - 5;
  }, [index, item?.id, query, scope]);

  function reset(text: string, group: CommandScope) {
    if (pending.current) return;
    window.clearTimeout(hover.current);
    reveal.current = true;
    setChoice('');
    setError('');
    setScope(group);
    setQuery(text);
    input.current?.focus({ preventScroll: true });
  }

  function close() {
    if (!pending.current) props.onClose();
  }

  async function execute(action?: Command, route?: CommandTarget) {
    if (!action || pending.current || composing.current) return;
    window.clearTimeout(hover.current);
    pending.current = true;
    setError('');
    try {
      if (action.saveFirst) {
        setBusy(true);
        const saved = await flushSession();
        if (!modal.current?.open) return;
        if (!saved) {
          setError('有修改未能保存。请检查项目目录，再重试。');
          input.current?.focus();
          return;
        }
      }
      action.run(route);
      // Keep operation IDs only. The app already maintains project visits separately.
      if (!action.project) saveHistory(rememberCommand(history, action.id));
      props.onClose();
    } catch {
      setError('操作未完成，请重试。');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function onKeys(event: React.KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event;
    const mod = ctrlKey || metaKey;
    const lower = key.toLowerCase();
    if (pending.current) {
      event.preventDefault();
      return;
    }
    if (key === 'Escape' || (mod && lower === 'k')) {
      event.preventDefault();
      close();
      return;
    }
    if (key === 'Tab') {
      const buttons = Array.from(
        event.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled)')
      ).filter((el) => el.getClientRects().length);
      const next = buttons.indexOf(document.activeElement as HTMLElement) + (shiftKey ? -1 : 1);
      if (next < 0 || next >= buttons.length) {
        event.preventDefault();
        buttons[next < 0 ? buttons.length - 1 : 0]?.focus();
      }
      return;
    }
    if (altKey && !mod && /^[1-4]$/.test(key)) {
      event.preventDefault();
      reset(query, scopeLabels[Number(key) - 1][0]);
      return;
    }
    if (altKey) return;
    if (mod && lower === 'r') {
      event.preventDefault();
      return;
    }
    if (
      (mod && !shiftKey && ['n', '/', ',', 'b', '0', '-', '='].includes(lower)) ||
      (mod && key === '+') ||
      key === 'F11'
    ) {
      event.preventDefault();
      if (event.repeat) return;
      const hotkey =
        key === 'F11' ? 'F11' : 'Ctrl ' + (key === '-' ? '−' : key === '=' ? '+' : key.toUpperCase());
      void execute(commands.find((c) => c.keys === hotkey));
      return;
    }
    if (
      ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(key) ||
      ((key === 'Home' || key === 'End') && (!query || mod))
    ) {
      event.preventDefault();
      window.clearTimeout(hover.current);
      reveal.current = true;
      input.current?.focus({ preventScroll: true });
      setError('');
      const page = Math.max(1, Math.floor((list.current?.clientHeight ?? 350) / 44) - 1);
      setChoice(rows[moveSelection(index, rows.length, key, page)]?.item.id || '');
      return;
    }
    if (key === 'Enter' && event.target === input.current) {
      event.preventDefault();
      if (!event.repeat) void execute(item, item?.project && shiftKey ? alternate : primary);
    }
  }

  function point(event: React.PointerEvent, id: string) {
    if (pending.current || event.pointerType !== 'mouse') return;
    const { clientX: x, clientY: y } = event;
    if (pointer.current?.[0] === x && pointer.current?.[1] === y) return;
    pointer.current = [x, y];
    window.clearTimeout(hover.current);
    if (item?.id === id) return;
    // A short delay lets the pointer cross other rows on its way to the preview.
    hover.current = window.setTimeout(() => {
      reveal.current = false;
      setChoice(id);
      setError('');
    }, 45);
  }

  return (
    <dialog
      ref={modal}
      aria-label="搜索项目和操作"
      className="zs-cmd-root"
      onCancel={(e) => {
        e.preventDefault();
        if (!composing.current) close();
      }}
      onKeyDown={onKeys}
      onPointerDown={(e) => {
        outside.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (outside.current && e.target === e.currentTarget) close();
        outside.current = false;
      }}
    >
      <div className="zs-cmd-shell" aria-busy={busy}>
        <header className="zs-cmd-bar">
          <Glyph name="search" size={22} />
          <input
            ref={input}
            role="combobox"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label="搜索项目和操作"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={item ? listId + '-' + index : undefined}
            placeholder={scope === 'projects' ? '项目名、系列或拼音首字母' : '搜索项目、操作或设置'}
            readOnly={busy}
            value={query}
            onChange={(e) => reset(e.target.value, scope)}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={() => {
              composing.current = false;
            }}
          />
          {query && (
            <button className="zs-cmd-clear" aria-label="清空搜索" onClick={() => reset('', scope)}>
              <X size={14} />
            </button>
          )}
          <div className="zs-cmd-tabs" role="group" aria-label="搜索范围">
            {scopeLabels.map(([id, label], i) => (
              <button
                key={id}
                aria-pressed={scope === id}
                title={label + '  Alt+' + (i + 1)}
                onClick={() => reset(query, id)}
              >
                {label}
              </button>
            ))}
          </div>
          <button className="zs-cmd-esc" disabled={busy} aria-label="关闭搜索" onClick={close}>
            <kbd>Esc</kbd>
          </button>
        </header>
        <div className={'zs-cmd-content' + (!item ? ' zs-cmd-no-results' : '')}>
          <div role="listbox" aria-label="匹配的项目和操作" ref={list} id={listId} className="zs-cmd-list">
            {rows.map(({ item: c, header, target }, i) => {
              const p = c.project,
                isSelected = i === index;
              return (
                <React.Fragment key={c.id}>
                  {header && (
                    <div role="presentation" className="zs-cmd-group">
                      {header}
                      {(hasQuery || (scope === 'projects' && header === '项目')) && (
                        <span>{rows.length}</span>
                      )}
                    </div>
                  )}
                  <div
                    className="zs-cmd-row"
                    role="option"
                    id={listId + '-' + i}
                    aria-selected={isSelected}
                    onMouseDown={(e) => e.preventDefault()}
                    onPointerMove={(e) => point(e, c.id)}
                    onPointerLeave={() => window.clearTimeout(hover.current)}
                    onClick={(e) => {
                      const route = p ? projectRoute(c, target) : undefined;
                      void execute(
                        c,
                        route && e.shiftKey ? (route === 'canvas' ? 'workflow' : 'canvas') : route
                      );
                    }}
                  >
                    <span className={p ? 'zs-cmd-thumb' : 'zs-cmd-icon'}>
                      {p ? <Frame p={p} url={covers.get(p.name)?.frames[0]} /> : <CommandIcon item={c} />}
                    </span>
                    <MatchedTitle title={c.title} query={query} />
                    {c.favorite && (
                      <Star className="zs-cmd-star" size={12} fill="currentColor" aria-label="星标" />
                    )}
                    <div className="zs-cmd-hint">
                      {c.theme && (
                        <span className="zs-cmd-colors">
                          {c.theme.swatches.map((s, j) => (
                            <i key={j} style={{ background: s }} />
                          ))}
                        </span>
                      )}
                      {c.active ? (
                        p ? (
                          <span className="zs-cmd-current">当前</span>
                        ) : (
                          <Check size={14} aria-label="正在使用" />
                        )
                      ) : c.keys ? (
                        <Keys value={c.keys} />
                      ) : p ? (
                        routeLabel(projectRoute(c, target))
                      ) : hasQuery && !c.theme ? (
                        c.group
                      ) : null}
                    </div>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          {item ? (
            <Preview
              key={item.id}
              item={item}
              reel={selectedName ? covers.get(selectedName) : undefined}
              favorite={(id) => {
                reveal.current = true;
                setChoice(item.id);
                favorite(id);
              }}
            />
          ) : (
            <div className="zs-cmd-empty">
              <Glyph name={noProjects ? 'projects' : 'search'} size={32} />
              <h2>{noProjects ? '项目库还是空的' : '没有找到匹配项'}</h2>
              <p>
                {noProjects
                  ? '新建一个项目，就能在这里快速切换。'
                  : '试试项目名、拼音首字母，或「分镜」「配音」等关键词。'}
              </p>
              {noProjects ? (
                <button onClick={() => void execute(newProject)}>新建项目</button>
              ) : scope === 'all' ? (
                <button onClick={() => reset('', scope)}>清空搜索</button>
              ) : (
                <button onClick={() => reset(query, 'all')}>在全部范围搜索</button>
              )}
            </div>
          )}
        </div>
        <footer className="zs-cmd-foot">
          {error ? (
            <span role="alert">
              <CircleAlert size={15} />
              {error}
            </span>
          ) : busy ? (
            <span role="status">
              <LoaderCircle size={14} />
              正在保存…
            </span>
          ) : (
            <div className="zs-cmd-help">
              <span>
                <kbd>
                  <ArrowUp size={12} />
                </kbd>
                <kbd>
                  <ArrowDown size={12} />
                </kbd>
                选择
              </span>
              <span>
                <kbd>Alt</kbd>
                <kbd>1–4</kbd>切换范围
              </span>
            </div>
          )}
          {item && (
            <div className="zs-cmd-go">
              {item.project && (
                <button disabled={busy} onClick={() => void execute(item, alternate)}>
                  {routeLabel(alternate)}
                  <kbd>Shift</kbd>
                  <kbd>
                    <CornerDownLeft size={12} />
                  </kbd>
                </button>
              )}
              <button disabled={busy} className="zs-cmd-primary" onClick={() => void execute(item, primary)}>
                {primary ? '进入' + routeLabel(primary) : item.verb || '打开'}
                <kbd>
                  <CornerDownLeft size={13} />
                </kbd>
              </button>
            </div>
          )}
        </footer>
      </div>
    </dialog>
  );
}
