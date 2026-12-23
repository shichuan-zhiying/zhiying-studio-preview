import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  Copy,
  FileCode2,
  FileText,
  FolderOpen,
  History,
  List,
  LoaderCircle,
  Maximize2,
  Minimize2,
  PencilLine,
  RotateCcw,
  Save,
  Search,
  X,
} from 'lucide-react';
import type { SkillDetail, SkillHistoryEntry } from '@shared/types';
import { Glyph } from '@renderer/components/Glyphs';
import { formatStamp, headings, profile, sourceNames } from './skill-library';

export type CopyFn = (text: string, title: string) => void;
export type Target = { offset: number; length: number };

export function SkillGuide({
  detail,
  content,
  jump,
  copy,
  project,
  tryExample,
}: {
  detail: SkillDetail;
  content: string;
  jump: (target?: Target) => void;
  copy: CopyFn;
  project?: string;
  tryExample: (value: string) => void;
}) {
  const items = useMemo(() => headings(content), [content]);
  const [expanded, setExpanded] = useState(false);
  const view = profile(detail);
  const info = detail.description || '可在原文里补充技能的适用场景、执行步骤和输出要求。';
  return (
    <div className="zs-sk-pane zs-sk-guide">
      {view.example ? (
        <section className="zs-sk-sample">
          <header>
            <h3>
              <Glyph name="skills" size={16} lit />
              示例指令
            </h3>
            <div className="zs-sk-actions">
              <button className="zs-sk-minor" onClick={() => copy(view.example, '示例指令')}>
                <Copy size={14} />
                复制指令
              </button>
              {project && (
                <button
                  className="zs-sk-minor zs-sk-try"
                  title={'复制指令并切换到「' + project + '」，粘贴后可继续修改'}
                  onClick={() => tryExample(view.example)}
                >
                  复制并去工作台
                  <ArrowUpRight size={14} />
                </button>
              )}
            </div>
          </header>
          <p>{view.example}</p>
        </section>
      ) : (
        <section className="zs-sk-sample">
          <header>
            <h3>
              <BookOpen size={16} />
              技能说明
            </h3>
            {detail.description && (
              <button className="zs-sk-minor" onClick={() => copy(detail.description, '技能说明')}>
                <Copy size={14} />
                复制说明
              </button>
            )}
          </header>
          <p>{info}</p>
        </section>
      )}
      <section className="zs-sk-index">
        <header>
          <h3>
            <List size={16} />
            规则目录 {items.length > 0 && <small>{items.length}</small>}
          </h3>
          <button className="zs-sk-minor" onClick={() => jump()}>
            <PencilLine size={14} />
            编辑原文
          </button>
        </header>
        {items.length ? (
          <div className="zs-sk-chapters">
            {items.slice(0, expanded ? undefined : 5).map((item, i) => (
              <button
                key={item.offset}
                title={item.label}
                onClick={() => jump({ offset: item.offset, length: 0 })}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
                <span className="zs-sk-crop">
                  {item.label.replace(/^(?:[★☆]\s*|\d+\s*[.、]\s*|[〇零一二三四五六七八九十百]+、\s*)/, '')}
                </span>
                <small>第 {item.line} 行</small>
                <ArrowUpRight size={14} />
              </button>
            ))}
          </div>
        ) : (
          <p className="zs-sk-help">在原文中添加二级标题，如「## 创作目标」，即可按章节跳转。</p>
        )}
        {items.length > 5 && (
          <button className="zs-sk-inline" onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起目录' : '查看其余 ' + (items.length - 5) + ' 节'}
            <ChevronRight size={14} style={{ transform: expanded ? 'rotate(-90deg)' : 'rotate(90deg)' }} />
          </button>
        )}
      </section>
      <div className="zs-sk-facts">
        <span>{sourceNames[detail.source]}</span>
        <span>{detail.name}</span>
        <span>最近修改于 {formatStamp(detail.updatedAt)}</span>
      </div>
    </div>
  );
}

export function SkillFiles({ detail, copy, open }: { detail: SkillDetail; copy: CopyFn; open: () => void }) {
  const [query, setQuery] = useState('');
  const rows = detail.referenceFiles.filter((x) => x.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="zs-sk-pane">
      <header>
        <label className="zs-sk-search">
          <Search size={15} />
          <input
            aria-label="查找参考文件"
            placeholder="查找参考文件"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button type="button" className="zs-neutral" onClick={open}>
          <FolderOpen size={15} />
          打开目录
        </button>
      </header>
      {!rows.length ? (
        <div className="zs-sk-blank">
          <FileCode2 />
          {query ? '没有匹配的参考文件' : '这份技能只有原文，没有附带文件。'}
        </div>
      ) : (
        <ul className="zs-sk-files">
          {rows.map((x) => (
            <li key={x}>
              <FileText size={16} />
              <span title={x}>{x}</span>
              <button
                className="zs-tool"
                aria-label={'复制相对路径 ' + x}
                title="复制相对路径"
                onClick={() => copy(x, '相对路径')}
              >
                <Copy size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SkillHistory({
  detail,
  busy,
  restore,
}: {
  detail: SkillDetail;
  busy: boolean;
  restore: (item: SkillHistoryEntry) => void;
}) {
  const [round, retry] = useState(0);
  const [rows, setRows] = useState<SkillHistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    setRows(null);
    void window.studio.skills
      .listHistory(detail.name)
      .then((res) => {
        if (!active) return;
        if (res.ok && res.data) setRows(res.data);
        else setError(res.error || '历史版本暂时无法读取。');
      })
      .catch(() => {
        if (active) setError('历史版本暂时无法读取。');
      });
    return () => {
      active = false;
    };
  }, [detail.name, detail.updatedAt, round]);
  return (
    <div className="zs-sk-pane">
      <header>
        <h3>
          <History size={16} />
          历史备份
        </h3>
        <button className="zs-sk-minor" onClick={() => retry((n) => n + 1)}>
          <RotateCcw size={14} />
          刷新
        </button>
      </header>
      <p className="zs-sk-help">保存修改、还原或替换文件前会备份上一版。恢复操作会保留当前已保存的版本。</p>
      {error ? (
        <div className="zs-sk-blank" role="alert">
          <CircleAlert />
          {error}
          <button className="zs-neutral" onClick={() => retry((n) => n + 1)}>
            重试
          </button>
        </div>
      ) : !rows ? (
        <div className="zs-sk-blank">
          <LoaderCircle className="zs-sk-spinner" />
          正在读取历史记录
        </div>
      ) : !rows.length ? (
        <div className="zs-sk-blank">
          <History />
          还没有历史备份
        </div>
      ) : (
        <ol className="zs-sk-history">
          {rows.map((entry, i) => (
            <li key={entry.id}>
              <span className="zs-sk-number">{String(rows.length - i).padStart(2, '0')}</span>
              <div>
                <strong>{entry.reason}</strong>
                <small title={entry.id}>{formatStamp(entry.timestamp)}</small>
              </div>
              <button className="zs-neutral" disabled={busy} onClick={() => restore(entry)}>
                <RotateCcw size={14} />
                恢复此版
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Match the browser's soft line wrapping, even when the requested section is deep into a long document. */
function reveal(el: HTMLTextAreaElement, target: Target) {
  const { offset, length } = target;
  const sample = document.createElement('div');
  const style = getComputedStyle(el);
  Object.assign(sample.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    left: '0',
    top: '0',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word',
    wordBreak: style.wordBreak,
    boxSizing: 'border-box',
    width: el.clientWidth + 'px',
    padding: style.padding,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing,
    lineHeight: style.lineHeight,
    tabSize: style.tabSize,
  });
  sample.textContent = el.value.slice(0, offset) + '\u200b';
  document.body.appendChild(sample);
  const h = sample.offsetHeight;
  sample.remove();
  el.focus({ preventScroll: true });
  el.setSelectionRange(offset, offset + length);
  el.scrollTop = Math.max(
    0,
    h - parseFloat(style.lineHeight) - parseFloat(style.paddingBottom) - el.clientHeight * 0.26
  );
}

interface EditorProps {
  detail: SkillDetail;
  text: string;
  dirty: boolean;
  busy: boolean;
  saving: boolean;
  failed: boolean;
  conflict: boolean;
  focused: boolean;
  target?: Target;
  setFocused: (on: boolean) => void;
  onChange: (text: string) => void;
  onSave: () => void;
  discard: () => void;
  copy: CopyFn;
}
export function SkillEditor({
  detail,
  text,
  dirty,
  busy,
  saving,
  failed,
  conflict,
  focused,
  target,
  setFocused,
  onChange,
  onSave,
  discard,
  copy,
}: EditorProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [needle, setNeedle] = useState('');
  const [line, setLine] = useState(1);
  const [position, setPosition] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const chapters = useMemo(() => headings(text), [text]);
  const matches = useMemo(() => {
    if (!needle) return [];
    const values: number[] = [],
      lower = text.toLowerCase(),
      query = needle.toLowerCase();
    let i = lower.indexOf(query);
    while (i !== -1) {
      values.push(i);
      i = lower.indexOf(query, i + query.length);
    }
    return values;
  }, [needle, text]);
  const focusAt = (index: number) => {
    if (!area.current || !matches.length) return;
    const at = (index + matches.length) % matches.length;
    setPosition(at);
    reveal(area.current, { offset: matches[at], length: needle.length });
  };
  useEffect(() => {
    if (!target || !area.current) return;
    const el = area.current;
    const id = requestAnimationFrame(() => reveal(el, target));
    return () => cancelAnimationFrame(id);
  }, [target]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector('dialog[open]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        search.current?.focus();
        search.current?.select();
        return;
      }
      if (event.key === 'F3' && needle) {
        event.preventDefault();
        focusAt(position + (event.shiftKey ? -1 : 1));
        return;
      }
      if (event.key === 'Escape') {
        if (document.activeElement === search.current) {
          area.current?.focus();
          setNeedle('');
          return;
        }
        if (expanded) {
          setExpanded(false);
          return;
        }
        if (focused) setFocused(false);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return (
    <div className="zs-sk-editor">
      <div className="zs-sk-editbar">
        <button
          className="zs-tool"
          title="章节目录"
          aria-label="章节目录"
          aria-expanded={expanded}
          disabled={!chapters.length}
          onClick={() => setExpanded(!expanded)}
        >
          <List size={16} />
        </button>
        <label className="zs-sk-search">
          <Search size={14} />
          <input
            aria-label="在原文中查找"
            ref={search}
            placeholder="查找原文  Ctrl F"
            value={needle}
            onChange={(e) => {
              setNeedle(e.target.value);
              setPosition(-1);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                focusAt(position < 0 ? 0 : position + (e.shiftKey ? -1 : 1));
              }
            }}
          />
          {needle && (
            <small>
              {matches.length
                ? Math.max(0, Math.min(matches.length, position + 1)) + '/' + matches.length
                : '无结果'}
            </small>
          )}
        </label>
        {needle && (
          <>
            <button
              className="zs-tool"
              title="上一个匹配"
              aria-label="上一个匹配"
              disabled={!matches.length}
              onClick={() => focusAt(position < 0 ? -1 : position - 1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              className="zs-tool"
              title="下一个匹配"
              aria-label="下一个匹配"
              disabled={!matches.length}
              onClick={() => focusAt(position + 1)}
            >
              <ArrowDown size={14} />
            </button>
            <button className="zs-tool" title="清空查找" aria-label="清空查找" onClick={() => setNeedle('')}>
              <X size={13} />
            </button>
          </>
        )}
        <span className="zs-sk-space" />
        <button
          className="zs-tool"
          title="复制技能全文"
          aria-label="复制技能全文"
          disabled={!text}
          onClick={() => copy(text, '技能全文')}
        >
          <Copy size={15} />
        </button>
        <button
          className="zs-tool"
          aria-label={focused ? '退出专注编辑' : '专注编辑'}
          title={focused ? '退出专注编辑  Esc' : '专注编辑'}
          onClick={() => setFocused(!focused)}
        >
          {focused ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
      </div>
      {expanded && (
        <div className="zs-sk-contents">
          <header>
            <strong>章节目录</strong>
            <button className="zs-tool" aria-label="关闭目录" onClick={() => setExpanded(false)}>
              <X size={15} />
            </button>
          </header>
          {chapters.map((item) => (
            <button
              key={item.offset}
              title={item.label}
              onClick={() => {
                setExpanded(false);
                if (area.current) reveal(area.current, { offset: item.offset, length: 0 });
              }}
            >
              <span className="zs-sk-crop">{item.label}</span>
              <small>{item.line}</small>
            </button>
          ))}
        </div>
      )}
      {conflict && (
        <div className="zs-sk-warn" role="alert">
          <CircleAlert size={15} />
          原文件已有更新。请核对草稿，再决定覆盖或放弃。
        </div>
      )}
      <textarea
        ref={area}
        className="zs-sk-text"
        aria-label="技能原文"
        value={text}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onSelect={(e) => {
          const el = e.currentTarget;
          setLine(el.value.slice(0, el.selectionStart).split('\n').length);
        }}
      />
      <footer className="zs-sk-status">
        <div>
          <span title={detail.name}>
            {text.length.toLocaleString('zh-CN')} 字符<span className="zs-sk-extra"> · 第 {line} 行</span>
          </span>
          <small>
            {failed ? (
              '本地暂存失败'
            ) : dirty ? (
              '本机草稿 · 保存后生效'
            ) : (
              <>
                <Check size={13} /> 已保存
              </>
            )}
          </small>
        </div>
        {dirty && (
          <button className="zs-quiet" disabled={busy} onClick={discard}>
            放弃草稿
          </button>
        )}
        <button
          type="button"
          className="zs-ink"
          disabled={!dirty || busy}
          onClick={onSave}
          title="保存修改  Ctrl S"
        >
          {saving ? <LoaderCircle size={14} className="zs-sk-spinner" /> : <Save size={14} />}
          {saving ? '保存中' : '保存修改'}
        </button>
      </footer>
    </div>
  );
}
