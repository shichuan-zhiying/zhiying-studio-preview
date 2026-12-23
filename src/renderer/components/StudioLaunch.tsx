import '../../../resources/drama-workbench-engine/public/direct-import.js';
import { flushSession } from '@renderer/save-session';
import './readscript.css';
import { ScriptPreview } from './ScriptPreview';
import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  ArrowRight,
  Check,
  ChevronsDownUp,
  ChevronDown,
  ChevronRight,
  FolderPlus,
  LoaderCircle,
  RefreshCw,
  X,
} from 'lucide-react';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { Glyph, ObjectIcon } from './Glyphs';
import { type EntryAction, openWriter } from './StudioRail';
import type { LegacyProjectCandidate } from '@shared/types';
import { stories, starterId, type StoryId } from '@shared/starters';
export const illustrations = {
  lantern: new URL('../assets/studio-lantern.webp', import.meta.url).href,
  bird: new URL('../assets/studio-bird.webp', import.meta.url).href,
  crane: new URL('../assets/studio-crane.webp', import.meta.url).href,
};
type Ratio = '9:16' | '16:9' | '1:1' | '3:4';
const formats: { value: Ratio; size: [number, number]; label: string }[] = [
  { value: '9:16', size: [13.5, 24], label: '竖屏' },
  { value: '16:9', size: [25, 14], label: '横屏' },
  { value: '1:1', size: [19, 19], label: '方形' },
  { value: '3:4', size: [17, 22], label: '竖幅' },
];
export function Sheet({
  title,
  close,
  busy = false,
  style = '',
  children,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  style?: string;
  children: React.ReactNode;
}) {
  const el = useRef<HTMLDialogElement>(null);
  const down = useRef(false);
  useEffect(() => {
    const n = el.current;
    if (!n) return;
    n.showModal();
    const t = window.setTimeout(() => {
      const i = n.querySelector<HTMLElement>('[data-initial]');
      if (i) {
        i.focus();
        if (i instanceof HTMLInputElement) i.select();
      }
    }, 40);
    return () => {
      clearTimeout(t);
      n.close();
    };
  }, []);
  return (
    <dialog
      className={'zs-sheet ' + style}
      aria-label={title}
      ref={el}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (down.current && !busy && e.target === e.currentTarget) close();
        down.current = false;
      }}
    >
      <div className="zs-sheet-body">
        <button
          title="关闭  Esc"
          aria-label="关闭"
          disabled={busy}
          onClick={close}
          type="button"
          className="zs-tool sheet-close"
        >
          <X size={17} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
function CreateSheet({ kind, close }: { kind: 'drama' | 'canvas' | StoryId; close: () => void }) {
  const { pushToast, settings, projects, enterProjectMode, refreshProjects } = useStudioStore();
  const seed = starterId(kind) ? kind : null;
  const story = seed ? stories[seed] : null;
  const [mode, change] = useState<'drama' | 'canvas'>(kind === 'canvas' ? 'canvas' : 'drama');
  const makeName = (base: string) => {
    let n = base,
      i = 2;
    while (projects.some((p) => p.name === n)) n = base + ' ' + i++;
    return n;
  };
  const [name, setName] = useState(() => (story ? makeName(story.name) : ''));
  const [series, group] = useState(''),
    [show, expand] = useState(false);
  const [ratio, setRatio] = useState<Ratio>(
    story || kind === 'canvas' ? '16:9' : settings?.defaultAspectRatio || '9:16'
  );
  const [busy, working] = useState(false),
    [error, setError] = useState('');
  const canvas = mode === 'canvas';
  const dup = projects.some((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const invalidName = /[\\/:*?"<>|]/.test(name);
  const problem = invalidName
    ? '名称中不能含有斜杠、冒号等文件名符号。'
    : dup
      ? '项目库中已有同名项目，换一个名称即可。'
      : error;
  const label = story ? '使用故事模板' : canvas ? '新建画布' : '新建项目';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || dup || invalidName) return;
    const title = name.trim() || makeName(canvas ? '未命名画布' : '未命名项目');
    working(true);
    setError('');
    try {
      if (!(await flushSession())) {
        setError('上一个项目还有修改未保存，请先保存文档或画布。');
        return;
      }
      const r = await window.studio.projects.create({
        name: title,
        kind: mode,
        aspectRatio: ratio,
        seriesName: series.trim() || undefined,
        starter: seed || undefined,
      });
      if (!r.ok || !r.data) {
        setError(r.error || '请检查文件夹是否可写。');
        return;
      }
      await refreshProjects();
      close();
      enterProjectMode(r.data.name, canvas ? 'canvas' : 'workflow');
      pushToast(
        'success',
        story ? '已保存到你的项目库，模板原稿仍然可用。' : '已创建「' + r.data.name + '」'
      );
    } catch {
      setError('无法创建项目，请检查当前工作目录。');
    } finally {
      working(false);
    }
  };
  return (
    <Sheet title={label} close={close} busy={busy} style="zs-create-sheet">
      {seed && (
        <div
          className="zs-seed-poster"
          style={{
            backgroundImage:
              'linear-gradient(90deg,rgba(7,10,19,.84),transparent 73%),url("' + illustrations[seed] + '")',
          }}
        >
          <small>故事模板 · {story?.genre}</small>
          <h2>{story?.name}</h2>
        </div>
      )}
      <form onSubmit={(e) => void submit(e)} className="zs-sheet-pad launch-form" aria-label="新建项目">
        {story ? (
          <p className="zs-story-note">
            {story.lead}
            <br />
            <span>含剧本、4 个分镜、配音与生成提示词、1 张美术设定图。</span>
          </p>
        ) : (
          <>
            <h2>{label}</h2>
            <div className="zs-choose launch-modes">
              {(['drama', 'canvas'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={k === mode}
                  onClick={() => {
                    if (mode !== k) {
                      change(k);
                      setRatio(k === 'canvas' ? '16:9' : settings?.defaultAspectRatio || '9:16');
                    }
                  }}
                >
                  <ObjectIcon kind={k === 'canvas' ? 'canvas' : 'script'} />
                  <span>
                    <b>{k === 'canvas' ? '无限画布' : '剧本创作'}</b>
                    <small>{k === 'canvas' ? '从图片与视频开始' : '从创作对话开始'}</small>
                  </span>
                  {k === mode && <Check size={15} />}
                </button>
              ))}
            </div>
          </>
        )}
        <label className="zs-field">
          <span>项目名称</span>
          <input
            data-initial
            autoComplete="off"
            id="new-project-name"
            aria-label="项目名称"
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            aria-invalid={!!problem}
            placeholder={canvas ? '未命名画布' : '未命名项目'}
          />
        </label>
        {problem && (
          <p className="zs-error" role="alert">
            {problem}
          </p>
        )}
        <fieldset className="zs-field zs-ratios">
          <legend>项目画幅</legend>
          <div role="group" aria-label="项目画幅">
            {formats.map((a) => (
              <button
                type="button"
                key={a.value}
                aria-pressed={ratio === a.value}
                onClick={() => setRatio(a.value)}
              >
                <span>
                  <i style={{ width: a.size[0], height: a.size[1] }} />
                </span>
                <b>{a.value}</b>
                <small>{a.label}</small>
              </button>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          className="zs-quiet series-trigger"
          aria-expanded={show}
          onClick={() => expand(!show)}
        >
          {show ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {series || '添加系列'}
        </button>
        {show && (
          <label className="zs-field optional-series">
            <input
              list="zs-series"
              autoFocus
              aria-label="系列名称"
              value={series}
              maxLength={76}
              onChange={(e) => group(e.target.value)}
              placeholder="选择或输入系列名称（选填）"
            />
            <datalist id="zs-series">
              {Array.from(new Set(projects.map((p) => p.meta.seriesName).filter(Boolean))).map((v) => (
                <option value={v} key={v} />
              ))}
            </datalist>
          </label>
        )}
        <footer className="zs-foot">
          <span className="zs-foot-note">
            <Glyph name="folder" size={14} /> 本机项目库
          </span>
          <button type="button" className="zs-quiet" disabled={busy} onClick={close}>
            取消
          </button>
          <button type="submit" className="zs-primary launch-create" disabled={busy || dup || invalidName}>
            {busy ? <LoaderCircle className="animate-spin" size={16} /> : null}
            {busy ? '正在创建' : canvas ? '创建画布' : story ? '创建副本' : '进入工作台'}
            <ArrowRight size={15} />
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
function ImportSheet({ close }: { close: () => void }) {
  const { refreshProjects, enterProjectMode, pushToast } = useStudioStore();
  const scriptPicker = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<LegacyProjectCandidate[]>([]),
    [scan, setScan] = useState(true),
    [copy, busy] = useState(''),
    [error, fail] = useState('');
  const refresh = async () => {
    setScan(true);
    try {
      const r = await window.studio.projects.scanLegacy();
      if (r.ok && r.data) setRows(r.data);
    } finally {
      setScan(false);
    }
  };
  useEffect(() => {
    void refresh();
  }, []);
  const go = async (dir: string, n?: string) => {
    if (copy) return;
    busy(dir);
    fail('');
    try {
      if (!(await flushSession())) {
        fail('上一个项目还有修改未保存，请先保存文档或画布。');
        return;
      }
      const r = await window.studio.projects.importLegacy(dir, n);
      if (!r.ok || !r.data) {
        fail(r.error || '没有找到项目内容。');
        return;
      }
      await refreshProjects();
      close();
      const p = r.data.project;
      enterProjectMode(p.name, p.meta.kind === 'canvas' ? 'canvas' : 'workflow');
      pushToast('success', '已导入「' + p.name + '」，共 ' + r.data.copiedFiles + ' 个文件。');
    } catch {
      fail('无法导入，请检查项目目录。');
    } finally {
      busy('');
    }
  };
  const pick = async () => {
    const a = await window.studio.system.pickFolder('选择单个项目文件夹');
    if (a.ok && a.data) await go(a.data);
  };
  return (
    <Sheet title="导入项目" close={close} busy={!!copy}>
      <div className="zs-sheet-pad">
        <h2>导入项目</h2>
        <p className="zs-subtext">将一份副本带进项目库，保留原始工程和素材。</p>
        <div className="zs-source-pair">
          <button className="zs-file-pick" data-initial disabled={!!copy} onClick={() => void pick()}>
            <ObjectIcon kind="import" />
            <strong>选择项目文件夹</strong>
            <small>智影画布或漫剧工作台工程</small>
          </button>
          <button
            type="button"
            className="zs-file-pick"
            disabled={!!copy}
            onClick={() => scriptPicker.current?.click()}
          >
            <ObjectIcon kind="script" />
            <strong>从剧本新建</strong>
            <small>Word · Markdown · TXT</small>
          </button>
          <input
            hidden
            ref={scriptPicker}
            type="file"
            accept={documentTypes}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) projectFromFile(f);
            }}
          />
        </div>
        {error && (
          <p role="alert" className="zs-error">
            {error}
          </p>
        )}
        <header className="zs-flex-spaced">
          <strong>在这台电脑上找到的项目</strong>
          <button title="刷新" className="zs-tool" onClick={() => void refresh()} disabled={scan || !!copy}>
            <RefreshCw size={15} className={scan ? 'animate-spin' : ''} />
          </button>
        </header>
        <section className="zs-import-rows">
          {scan ? (
            <span>正在查找项目…</span>
          ) : rows.length ? (
            rows.map((row) => (
              <button
                type="button"
                onClick={() => void go(row.dirPath, row.name)}
                disabled={!!copy}
                key={row.dirPath}
              >
                <Glyph name="folder" />
                <span>
                  <strong>{row.name}</strong>
                  <small>{row.dirPath}</small>
                </span>
                <b>{copy === row.dirPath ? '正在复制' : '复制导入'}</b>
              </button>
            ))
          ) : (
            <span>没有找到旧项目，也可以把文件夹拖到首页。</span>
          )}
        </section>
      </div>
    </Sheet>
  );
}

type ScriptFile = { text: string; type: string; chars: number; tableCount?: number; links?: boolean };
const documentTypes = '.docx,.md,.markdown,.txt';
export function projectFromFile(file: File) {
  window.dispatchEvent(new CustomEvent('zs:from-script', { detail: file }));
}
function ImportScript({ source, close, pick }: { source: File; close: () => void; pick: (f: File) => void }) {
  const { projects, settings, refreshProjects, enterProjectMode, pushToast } = useStudioStore();
  const [name, setName] = useState(() => {
    const stem =
      source.name
        .replace(/\.(?:docx?|md|markdown|txt)$/i, '')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .trim()
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 74)
        .replace(/[\ud800-\udbff]$/, '') || '我的剧本';
    const taken = new Set(projects.map((p) => p.name.toLowerCase()));
    let value = stem,
      i = 1;
    while (taken.has(value.toLowerCase())) value = stem + ' ' + ++i;
    return value;
  });
  const [ratio, choose] = useState<Ratio>(settings?.defaultAspectRatio || '9:16');
  const [script, set] = useState<ScriptFile>();
  const [reading, wait] = useState(true),
    [error, fail] = useState(''),
    [busy, start] = useState(false);
  const [series, group] = useState('');
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller;
    const importer = (
      window as unknown as {
        directImport: { readFile: (file: File, signal: AbortSignal) => Promise<ScriptFile> };
      }
    ).directImport;
    void importer
      .readFile(source, signal)
      .then((v) => {
        if (!signal.aborted) set(v);
      })
      .catch((e) => {
        if (!signal.aborted) fail(e.message || '无法读取剧本。');
      })
      .finally(() => {
        if (!signal.aborted) wait(false);
      });
    return () => controller.abort();
  }, [source]);
  const existing = projects.some((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const allowed = !!(script && name.trim() && !existing && !busy);
  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!script || !allowed) return;
    start(true);
    fail('');
    try {
      if (!(await flushSession())) {
        fail('上一个项目还有修改未保存，请先保存文档或画布。');
        return;
      }
      const r = await window.studio.projects.create({
        name: name.trim(),
        aspectRatio: ratio,
        kind: 'drama',
        seriesName: series.trim() || undefined,
        importedScript: script.text,
      });
      if (!r.ok || !r.data) {
        fail(r.error || '无法导入剧本，请检查项目库。');
        return;
      }
      await refreshProjects();
      sessionStorage.setItem('zs.import-story', r.data.name);
      close();
      enterProjectMode(r.data.name, 'workflow');
      pushToast('success', '已导入剧本，原文件保持不变。');
    } catch {
      fail('导入未完成，请检查项目库。');
    } finally {
      start(false);
    }
  };
  return (
    <Sheet title="从剧本新建项目" busy={busy} close={close} style="zs-readscript">
      <form onSubmit={(e) => void create(e)} className="zs-sheet-pad">
        <h2>从剧本新建项目</h2>
        <div className="zs-read-grid">
          <section className="zs-words">
            <header>
              <FileText size={16} />
              <span title={source.name}>{source.name}</span>
              <button
                className="zs-quiet"
                type="button"
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                重新选择
              </button>
            </header>
            <input
              ref={file}
              hidden
              type="file"
              accept={documentTypes}
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.target.value = '';
                if (f) pick(f);
              }}
            />
            {reading ? (
              <div className="zs-wait">
                <LoaderCircle size={18} className="animate-spin" />
                正在读取正文…
              </div>
            ) : script ? (
              <>
                <ScriptPreview type={script.type} text={script.text} />
                <footer>
                  <span>
                    {script.type}　·　{script.chars.toLocaleString('zh-CN')} 字
                    {script.tableCount ? '　·　' + script.tableCount + ' 张表格' : ''}
                  </span>
                  <b>本机读取</b>
                </footer>
              </>
            ) : (
              <p className="zs-readerr" role="alert">
                {error}
              </p>
            )}
          </section>
          <div className="zs-script-target">
            <label className="zs-field">
              <span>项目名称</span>
              <input
                value={name}
                aria-label="项目名称"
                aria-invalid={!!existing}
                disabled={busy}
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                  if (script) fail('');
                }}
              />
            </label>
            <fieldset className="zs-choose-ratio">
              <legend>默认画幅</legend>
              {formats.map(({ value, label, size }) => (
                <button
                  type="button"
                  disabled={busy}
                  key={value}
                  aria-pressed={ratio === value}
                  data-ratio={value}
                  onClick={() => choose(value)}
                >
                  <i style={{ width: size[0] * 0.74, height: size[1] * 0.74 }} />
                  <span>{value}</span>
                  <small>{label}</small>
                </button>
              ))}
            </fieldset>
            <label className="zs-field">
              <span>
                系列名称 <small>选填</small>
              </span>
              <input
                value={series}
                placeholder="归入已有系列，或新建系列"
                aria-label="系列名称"
                list="zs-import-series"
                disabled={busy}
                maxLength={74}
                onChange={(e) => group(e.target.value)}
              />
              <datalist id="zs-import-series">
                {Array.from(new Set(projects.map((p) => p.meta.seriesName).filter(Boolean))).map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            <p className="zs-subtext">
              {script?.type === 'Word'
                ? '只提取正文和表格，图片、批注与原排版不会导入。'
                : '按文件中的文字创建剧本，图片引用仅作文字保留。'}
              原文件保留在原处。
            </p>
            {script && (existing || error) && (
              <p className="zs-error" role="alert">
                {existing ? '项目名称已使用，请换个名字。' : error}
              </p>
            )}
          </div>
        </div>
        <footer className="zs-foot">
          <span className="zs-foot-note">创建时不调用模型</span>
          <button type="button" className="zs-quiet" disabled={busy} onClick={close}>
            取消
          </button>
          <button type="submit" className="zs-primary" disabled={!allowed}>
            {busy ? '正在导入…' : '创建并打开剧本'}
            <ArrowRight size={15} />
          </button>
        </footer>
      </form>
    </Sheet>
  );
}

const hotkeys = [
  {
    name: '通用',
    hint: '在首页和项目库，用空格快速查看选中的项目。',
    groups: [
      [
        '常用操作',
        ['搜索项目或操作', 'Ctrl K'],
        ['新建项目', 'Ctrl N'],
        ['显示或收起侧栏', 'Ctrl B'],
        ['打开设置', 'Ctrl ,'],
        ['查看快捷键', 'Ctrl /'],
        ['关闭弹窗', 'Esc'],
      ],
      [
        '项目与窗口',
        ['筛选项目', 'Ctrl F'],
        ['预览选中项目', 'Space'],
        ['预览时切换镜头', '← →'],
        ['放大或缩小窗口内容', 'Ctrl + / −'],
        ['恢复默认大小', 'Ctrl 0'],
        ['切换全屏', 'F11'],
      ],
    ],
  },
  {
    name: '写作',
    hint: '在创作者工作台按 F6，收起两侧面板，留出更大的写作空间。',
    groups: [
      [
        '创作对话',
        ['发送消息', 'Enter'],
        ['输入换行', 'Shift Enter'],
        ['查找对话', 'Ctrl F'],
        ['折叠展开的输入框', 'Esc'],
      ],
      [
        '文档与工作台',
        ['查找正文', 'Ctrl F'],
        ['进入或退出专注模式', 'F6'],
        ['切换全屏', 'F11'],
        ['搜索项目或操作', 'Ctrl K'],
      ],
    ],
  },
  {
    name: '画布',
    hint: '双击画布空白处就能添加节点。离开输入框后，单键操作才会生效。',
    groups: [
      [
        '节点与编辑',
        ['查找节点', 'Ctrl F'],
        ['复制选中节点', 'Ctrl D'],
        ['切换选择工具', 'V'],
        ['切换抓手工具', 'H'],
        ['删除选中内容', 'Delete'],
        ['撤销', 'Ctrl Z'],
        ['重做', 'Ctrl Shift Z'],
      ],
      [
        '视野与镜头',
        ['适应画布', 'Ctrl 0'],
        ['自动排列节点', 'Alt Shift F'],
        ['放大或缩小', '滚轮'],
        ['进入或退出镜头浏览', 'F6'],
        ['查找镜头', 'Ctrl F'],
        ['浏览时切换镜头', '← →'],
        ['浏览时播放或暂停', 'Space'],
      ],
    ],
  },
  {
    name: '剪辑',
    hint: '先点击时间线或预览画面，剪辑快捷键只在剪辑器内生效。',
    groups: [
      [
        '播放头',
        ['播放或暂停', 'Space'],
        ['前进或后退一帧', '← →'],
        ['前进或后退一秒', 'Shift ← →'],
        ['跳到开头', 'Home'],
        ['跳到结尾', 'End'],
      ],
      [
        '剪辑与批注',
        ['添加批注', 'M'],
        ['保存批注', 'Ctrl Enter'],
        ['拆分片段', 'S'],
        ['前移或后移片段', 'Alt ← →'],
        ['删除片段', 'Delete'],
        ['撤销', 'Ctrl Z'],
        ['重做', 'Ctrl Shift Z'],
      ],
    ],
  },
] as const;
function ShortcutSheet({ close }: { close: () => void }) {
  const tab = useStudioStore((s) => s.activeTab);
  const [at, set] = useState(() =>
    tab === 'workflow'
      ? 1
      : tab === 'canvas'
        ? document.querySelector('.cut-dock:not(.cut-folded)')
          ? 3
          : 2
        : 0
  );
  const info = hotkeys[at];
  return (
    <Sheet title="键盘快捷键" style="zs-keys" close={close}>
      <div className="zs-sheet-pad">
        <h2>键盘快捷键</h2>
        <nav
          aria-label="快捷键分类"
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            e.preventDefault();
            const to =
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? hotkeys.length - 1
                  : (at + (e.key === 'ArrowLeft' ? -1 : 1) + hotkeys.length) % hotkeys.length;
            set(to);
            e.currentTarget.querySelectorAll('button')[to]?.focus();
          }}
        >
          {hotkeys.map(({ name }, i) => (
            <button
              key={name}
              type="button"
              data-initial={at === i ? '' : undefined}
              aria-pressed={at === i}
              onClick={() => set(i)}
            >
              {name}
            </button>
          ))}
        </nav>
        <div className="zs-key-groups" key={info.name}>
          {info.groups.map(([title, ...entries]) => (
            <section key={title}>
              <h3>{title}</h3>
              {entries.map(([description, key]) => (
                <div className="zs-keyline" key={description}>
                  <span>{description}</span>
                  <div>
                    {key.split(' ').map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </div>
        <footer>
          <Glyph name="keyboard" size={17} />
          {info.hint}
        </footer>
      </div>
    </Sheet>
  );
}

export function StudioLaunch() {
  const [state, show] = useState<EntryAction | null>(null);
  const [incoming, pick] = useState<File>();
  useEffect(() => {
    const prepare = (e: Event) => {
      show(null);
      pick((e as CustomEvent<File>).detail);
    };
    window.addEventListener('zs:from-script', prepare);
    return () => window.removeEventListener('zs:from-script', prepare);
  }, []);
  useEffect(() => {
    const listener = (e: Event) => {
      const action = (e as CustomEvent<EntryAction>).detail;
      if (action === 'writer') {
        openWriter();
        return;
      }
      show(action);
    };
    window.addEventListener('zs:launch', listener);
    return () => window.removeEventListener('zs:launch', listener);
  }, []);
  const close = () => show(null);
  if (incoming)
    return (
      <ImportScript
        key={incoming.name + incoming.lastModified + incoming.size}
        source={incoming}
        pick={pick}
        close={() => pick(undefined)}
      />
    );
  if (!state || state === 'writer') return null;
  if (state === 'shortcuts') return <ShortcutSheet close={close} />;
  if (state === 'import') return <ImportSheet close={close} />;
  return <CreateSheet key={state} close={close} kind={state} />;
}
