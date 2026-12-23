import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  Clapperboard,
  Folder,
  FolderOpen,
  Folders,
  HardDrive,
  Image,
  Layers3,
  LoaderCircle,
  Moon,
  Palette,
  PenLine,
  RefreshCw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import type { AppSettings, DramaEngineStatus } from '@shared/types';
import { THEME_PRESETS, getThemeMeta, type ThemePreset } from '@shared/theme';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { flushSession, onSave } from '@renderer/save-session';
import { VideoToolsRow } from './VideoTools';
import { ModelArt, ThemeArt } from './SettingsArt';
import { UpdateSettingsSection } from './UpdateSettingsSection';
import './studio-settings.css';

export type UnifiedSettingsTab = 'general' | 'writer' | 'image' | 'video' | 'skills' | 'updates';
interface UnifiedSettingsModalProps {
  open: boolean;
  initialTab?: UnifiedSettingsTab;
  initialReason?: string;
  onClose: () => void;
}

const tabs = {
  general: { label: '通用', icon: SlidersHorizontal },
  appearance: { label: '界面外观', icon: Palette },
  writer: { label: '写作模型', icon: PenLine },
  image: { label: '图片生成', icon: Image },
  video: { label: '视频生成', icon: Clapperboard },
  skills: { label: '技能与流程', icon: Layers3 },
  tools: { label: '工具与目录', icon: HardDrive },
  updates: { label: '软件更新', icon: RefreshCw },
} as const;
type Page = keyof typeof tabs;
const sections = [
  { label: '', items: ['general', 'appearance'] },
  { label: '创作模型', items: ['writer', 'image', 'video'] },
  { label: '工作室', items: ['skills', 'tools', 'updates'] },
] as const;
const models = ['writer', 'image', 'video'] as const;
const embeds = ['writer', 'image', 'video', 'skills'] as const;
const aspects = ['9:16', '16:9', '1:1', '3:4'] as const;
const channel = 'zy-workbench-bridge';

interface FrameState {
  tab: UnifiedSettingsTab;
  dirty: boolean;
  busy: boolean;
  confirming: boolean;
  mock: boolean;
  writer: string;
  image: boolean;
  video: boolean;
  review: boolean;
  gateway: boolean;
  quality: string;
  batch: number;
}
function readState(d: Record<string, unknown>): FrameState | null {
  const tab = d.tab;
  if (tab !== 'general' && tab !== 'writer' && tab !== 'image' && tab !== 'video' && tab !== 'skills')
    return null;
  return {
    tab,
    dirty: d.dirty === true,
    busy: d.busy === true,
    confirming: d.confirming === true,
    mock: d.mock === true,
    writer:
      typeof d.writer === 'string' && ['ChatGPT', 'Gemini', 'Claude', 'API'].includes(d.writer)
        ? d.writer
        : '',
    image: d.image === true,
    video: d.video === true,
    review: d.review === true,
    gateway: d.gateway === true,
    quality:
      typeof d.quality === 'string' && ['480p', '720p', '1080p', '4k'].includes(d.quality) ? d.quality : '',
    batch:
      typeof d.batch === 'number' && Number.isInteger(d.batch) && d.batch > 0 && d.batch <= 100 ? d.batch : 0,
  };
}
const nativePage = (page: Page) =>
  page === 'general' || page === 'appearance' || page === 'tools' || page === 'updates';
const startsAt = (p?: string): UnifiedSettingsTab =>
  p === 'updates' ? 'updates' : embeds.find((k) => k === p) || 'general';
function compactPath(value?: string) {
  if (!value) return '暂未读取到项目目录';
  const parts = value.split(/[\\/]+/).filter(Boolean);
  return parts.length <= 2 ? value : ['…', ...parts.slice(-2)].join(value.includes('\\') ? '\\' : '/');
}
function originFor(status?: DramaEngineStatus) {
  if (!status?.ready || !Number.isInteger(status.port) || status.port < 1 || status.port > 65535) return '';
  const origin = 'http://127.0.0.1:' + status.port;
  return status.url === origin || status.url === origin + '/' ? origin : '';
}

// Engine messages can contain remote response text. Don't copy it into URLs, browser history or the UI.
function describeIssue(reason: string) {
  if (!reason) return '';
  if (/401|403|权限|无效/.test(reason)) return '授权未通过，请核对密钥和模型访问权限。';
  if (/429|限流/.test(reason)) return '服务暂时繁忙，请稍后重试，或降低同时生成的数量。';
  if (/网络|超时|连接|地址/.test(reason)) return '服务连接失败，请核对接口地址和网络。';
  if (/密钥|key|配置/i.test(reason)) return '请先补全以下连接信息，再返回项目继续。';
  return '当前项目需要检查这项设置，保存后可返回项目重试。';
}

type Question = { kind: 'folder'; path: string } | { kind: 'leave'; page?: Page; issue?: string };
function Confirm({ question, answer }: { question: Question; answer: (yes: boolean) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const folder = question.kind === 'folder';
  return (
    <dialog
      ref={box}
      className="ss ss-ask"
      aria-labelledby="ss-confirm-label"
      aria-describedby="ss-confirm-text"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        answer(false);
      }}
    >
      <div className="ss-ask-mark">{folder ? <Folder size={21} /> : <CircleAlert size={21} />}</div>
      <h2 id="ss-confirm-label">{folder ? '切换项目目录？' : '放弃未保存的修改？'}</h2>
      <p id="ss-confirm-text">
        {folder
          ? '项目库将显示新目录里的项目。原有文件留在原处，随时可以切换回来。'
          : '离开后，这一页未保存的内容会丢失。你可以返回编辑，保存后再离开。'}
      </p>
      {folder && <p className="ss-path">{question.path}</p>}
      <div className="ss-ask-actions">
        <button className="ss-btn" onClick={() => answer(false)}>
          {folder ? '取消' : '返回编辑'}
        </button>
        <button className={'ss-btn ' + (folder ? 'ss-solid' : 'ss-delete')} onClick={() => answer(true)}>
          {folder ? '切换目录' : '放弃修改'}
        </button>
      </div>
    </dialog>
  );
}

export const UnifiedSettingsModal: React.FC<UnifiedSettingsModalProps> = ({ open, ...props }) =>
  open ? <SettingsPanel {...props} /> : null;

function SettingsPanel({
  initialTab = 'general',
  initialReason = '',
  onClose,
}: Omit<UnifiedSettingsModalProps, 'open'>) {
  const { settings, systemInfo, themePreset, setThemePreset, refreshSettings, refreshProjects } =
    useStudioStore();
  const [page, show] = useState<Page>(() => startsAt(initialTab));
  const [issue, setIssue] = useState(() => describeIssue(initialReason));
  const [attempt, retry] = useState(0);
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [frame, setFrame] = useState<FrameState | null>(null);
  const [question, ask] = useState<Question | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, note] = useState<{ text: string; bad?: boolean } | null>(null);
  const [themeBusy, setThemeBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const backdrop = useRef(false);
  const state = useRef<FrameState | null>(null);
  const pending = useRef(false);
  const closed = useRef(false);
  const lastOpen = useRef({ initialTab, initialReason });
  const desired = useRef<Page>(page);
  const current = getThemeMeta(themePreset);
  const rootDir = settings?.projectsDir || systemInfo?.projectsDir;
  const origin = url ? new URL(url).origin : '';
  const inside = !nativePage(page);
  const blocked = saving || themeBusy;
  const waiting = inside && frame?.tab !== page && !failed;

  const post = useCallback(
    (data: Record<string, unknown>) => {
      if (origin) iframe.current?.contentWindow?.postMessage({ channel, ...data }, origin);
    },
    [origin]
  );

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => el.close();
  }, []);
  useEffect(() => {
    if (!notice || notice.bad) return;
    const id = window.setTimeout(() => note(null), 2900);
    return () => window.clearTimeout(id);
  }, [notice]);

  // The iframe URL stays stable for the entire dialog session, including live theme changes.
  useEffect(() => {
    let stopped = false;
    setUrl('');
    setFrame(null);
    state.current = null;
    setFailed(false);
    void (async () => {
      try {
        const r = await window.studio.dramaEngine.getStatus();
        const target = r.ok ? originFor(r.data) : '';
        if (stopped) return;
        if (!target) {
          setFailed(true);
          return;
        }
        const params = new URLSearchParams({
          embed: 'settings',
          theme: useStudioStore.getState().themePreset,
          tab: startsAt(desired.current),
        });
        setUrl(target + '/?' + params);
      } catch {
        if (!stopped) setFailed(true);
      }
    })();
    return () => {
      stopped = true;
    };
  }, [attempt]);
  useEffect(() => {
    if (frame && (!inside || frame.tab === page)) return;
    const t = window.setTimeout(() => setFailed(true), 10000);
    return () => window.clearTimeout(t);
  }, [frame?.tab, inside, page, url, attempt]);
  useEffect(() => {
    if (frame) post({ type: 'set-theme', theme: themePreset });
  }, [post, !!frame, themePreset]);

  const finish = useCallback(() => {
    if (closed.current) return;
    closed.current = true;
    void Promise.allSettled([refreshSettings(), refreshProjects()]);
    window.dispatchEvent(new CustomEvent('zy:unified-settings-closed'));
    onClose();
  }, [onClose, refreshSettings, refreshProjects]);

  const go = useCallback(
    (next?: Page, hint = '', discard = false) => {
      if (!next) {
        finish();
        return;
      }
      desired.current = next;
      note(null);
      setIssue(hint);
      show(next);
      if (state.current && state.current.tab !== next)
        post({ type: 'settings-navigate', tab: startsAt(next), discard });
    },
    [post, finish]
  );

  const request = useCallback(
    (next?: Page, hint = '') => {
      if (closed.current || question || dialog.current?.querySelector('dialog[open]')) return;
      if (next === desired.current) {
        if (hint) setIssue(hint);
        return;
      }
      if (state.current?.busy || pending.current || themeBusy) return;
      if (state.current?.dirty) {
        ask({ kind: 'leave', page: next, issue: hint });
        return;
      }
      go(next, hint);
    },
    [go, question, themeBusy]
  );

  useEffect(() => {
    const last = lastOpen.current;
    if (last.initialTab === initialTab && last.initialReason === initialReason) return;
    lastOpen.current = { initialTab, initialReason };
    request(startsAt(initialTab), describeIssue(initialReason));
  }, [initialTab, initialReason, request]);

  useEffect(() => {
    const close = () => request();
    const open = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      request(startsAt(detail?.tab), describeIssue(detail?.reason || ''));
    };
    const before = (e: BeforeUnloadEvent) => {
      if (state.current?.busy || state.current?.dirty || pending.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const unguard = onSave(
      'drafts',
      async () => !state.current?.busy && !state.current?.dirty && !pending.current
    );
    window.addEventListener('zy:close-unified-settings', close);
    window.addEventListener('zy:open-unified-settings', open);
    window.addEventListener('beforeunload', before);
    return () => {
      unguard();
      window.removeEventListener('zy:close-unified-settings', close);
      window.removeEventListener('zy:open-unified-settings', open);
      window.removeEventListener('beforeunload', before);
    };
  }, [request]);

  useEffect(() => {
    function receive(e: MessageEvent) {
      const d = e.data;
      if (
        !origin ||
        e.origin !== origin ||
        !iframe.current ||
        e.source !== iframe.current.contentWindow ||
        d?.channel !== channel
      )
        return;
      if (d.type === 'settings-state') {
        const f = readState(d);
        if (!f) return;
        state.current = f;
        setFrame(f);
        setFailed(false);
        const want = startsAt(desired.current);
        if (f.tab !== want && !f.busy && !f.dirty) post({ type: 'settings-navigate', tab: want });
      } else if (d.type === 'settings-transition-blocked' && state.current) {
        desired.current = state.current.tab;
        show(state.current.tab);
        note({ text: '请先完成当前操作。' });
      } else if (d.type === 'settings-saved') setIssue('');
      else if (d.type === 'close-unified-settings') request();
      else if (d.type === 'settings-writer-changed') {
        const label = readState(d)?.writer;
        window.dispatchEvent(
          new CustomEvent('zy:writer-label-updated', { detail: { label: label || '选择写作账号' } })
        );
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [origin, request, post]);

  async function local(task: () => Promise<string | void>) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    note(null);
    try {
      const text = await task();
      if (text) note({ text });
    } catch {
      note({ text: '操作没有完成，请检查目录权限后重试。', bad: true });
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  const folder = (path?: string) =>
    path &&
    void local(async () => {
      const res = await window.studio.system.openFolder(path);
      if (!res.ok) note({ text: '无法打开这个目录，请检查它是否存在。', bad: true });
    });
  const chooseDir = () =>
    void local(async () => {
      const picked = await window.studio.system.pickFolder('选择项目目录');
      if (!picked.ok) {
        note({ text: '无法打开目录选择窗口，请重试。', bad: true });
        return;
      }
      if (picked.data && picked.data !== rootDir) ask({ kind: 'folder', path: picked.data });
    });
  async function preference(patch: Partial<AppSettings>) {
    const res = await window.studio.settings.update(patch);
    if (!res.ok) {
      if (patch.projectsDir) await refreshSettings();
      note({
        text: patch.projectsDir ? '项目目录未能同步，请检查新目录权限。' : '设置未保存，请重试。',
        bad: true,
      });
      return;
    }
    await refreshSettings();
    if (patch.projectsDir) {
      await refreshProjects();
      window.dispatchEvent(
        new CustomEvent('zy:projects-dir-changed', {
          detail: { projectsDir: res.data?.projectsDir || patch.projectsDir },
        })
      );
      return '已切换项目目录';
    }
    return '已保存';
  }
  async function answer(yes: boolean) {
    const q = question;
    ask(null);
    if (!yes || !q) return;
    if (q.kind === 'leave') {
      go(q.page, q.issue, true);
      return;
    }
    if (!(await flushSession())) {
      note({ text: '项目有未保存的修改。请先保存，再切换目录。', bad: true });
      return;
    }
    if (!closed.current) void local(() => preference({ projectsDir: q.path }));
  }
  async function chooseTheme(id: ThemePreset) {
    if (id === themePreset || blocked) return;
    setThemeBusy(true);
    note(null);
    try {
      await setThemePreset(id, { silent: true });
      const r = await window.studio.settings.get();
      if (r.data?.themePreset !== id) throw new Error();
      note({ text: '已应用' + getThemeMeta(id).name });
    } catch {
      note({ text: '配色暂时只在本次打开时生效。', bad: true });
    } finally {
      setThemeBusy(false);
    }
  }
  const connect = () => window.dispatchEvent(new Event('zy:connect-writer'));
  const offline = (
    <div className="ss-offline" role="alert">
      <CircleAlert size={18} />
      <span>暂时无法读取模型设置。你仍可以调整外观与本机偏好。</span>
      <button className="ss-btn" onClick={() => retry((n) => n + 1)}>
        <RefreshCw size={14} />
        重试
      </button>
    </div>
  );
  function general() {
    return (
      <div className="ss-scroll" key="general">
        <section className="ss-section">
          <div className="ss-row-head">
            <h3>创作模型</h3>
            {frame?.mock ? (
              <span className="ss-flag" data-tone="muted">
                当前为演示模式
              </span>
            ) : (
              <span>按需连接，三项可独立设置</span>
            )}
          </div>
          <div className="ss-models">
            {models.map((kind) => {
              const ready = !!frame?.[kind] && !frame?.mock;
              const stateText = failed
                ? '暂不可读'
                : !frame
                  ? '读取中'
                  : frame.mock
                    ? '演示模式'
                    : ready
                      ? kind === 'writer'
                        ? '已选择'
                        : '已填密钥'
                      : kind === 'writer'
                        ? '待选择'
                        : '待配置';
              const detail =
                kind === 'writer'
                  ? frame?.writer || 'Gemini / ChatGPT'
                  : kind === 'image'
                    ? frame?.image
                      ? '并行 ' + (frame.batch || '—') + ' 张' + (frame.review ? ' · 自动验收' : '')
                      : 'OpenAI / 兼容接口'
                    : frame?.video
                      ? (frame.gateway ? '自定义接口' : '火山方舟') +
                        (frame.quality ? ' · ' + frame.quality : '')
                      : '火山方舟 / 公司网关';
              return (
                <button key={kind} className={'ss-model ss-model-' + kind} onClick={() => request(kind)}>
                  <div className="ss-model-top">
                    <ModelArt kind={kind} />
                    <span className="ss-flag" data-tone={ready ? 'good' : 'muted'}>
                      {stateText}
                    </span>
                  </div>
                  <div className="ss-title-line">
                    <b>{tabs[kind].label}</b>
                    <ChevronRight size={16} />
                  </div>
                  <span className="ss-model-detail">{detail}</span>
                </button>
              );
            })}
          </div>
          {failed && offline}
        </section>
        <section className="ss-section">
          <h3>项目设置</h3>
          <div className="ss-list">
            <div className="ss-row">
              <div className="ss-copy">
                <b>项目目录</b>
                <p className="ss-path" title={rootDir}>
                  {compactPath(rootDir)}
                </p>
              </div>
              <div className="ss-btn-row">
                <button className="ss-btn" disabled={!rootDir || blocked} onClick={() => folder(rootDir)}>
                  <FolderOpen size={15} />
                  打开
                </button>
                <button className="ss-btn" disabled={blocked} onClick={chooseDir}>
                  更改目录
                </button>
              </div>
            </div>
            <div className="ss-row">
              <div className="ss-copy">
                <b>默认画幅</b>
                <p>用于新建剧本项目</p>
              </div>
              <div className="ss-options" role="group" aria-label="默认画幅">
                {aspects.map((ratio) => {
                  const [w, h] = ratio.split(':').map(Number);
                  return (
                    <button
                      key={ratio}
                      disabled={blocked || !settings}
                      aria-pressed={settings?.defaultAspectRatio === ratio}
                      onClick={() => {
                        if (settings?.defaultAspectRatio !== ratio)
                          void local(() => preference({ defaultAspectRatio: ratio }));
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{ width: (15 * w) / Math.max(w, h), height: (15 * h) / Math.max(w, h) }}
                      />
                      {ratio}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
        <section className="ss-section">
          <h3>创作偏好</h3>
          <div className="ss-list">
            {(
              [
                ['autoSyncDocx', '同步 Word 文档', '在支持的写作流程中同步保存 .docx 副本'],
                [
                  'confirmBeforePaidMedia',
                  '画布生成估算',
                  '提交前可填写单价估算费用，关闭后仍需确认付费生成',
                ],
              ] as const
            ).map(([key, title, hint]) => (
              <label key={key} className="ss-row ss-toggle">
                <span className="ss-copy">
                  <b>{title}</b>
                  <span>{hint}</span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={title}
                  disabled={blocked || !settings}
                  checked={!!settings?.[key]}
                  onChange={(e) => {
                    const patch = { [key]: e.target.checked };
                    void local(() => preference(patch));
                  }}
                />
              </label>
            ))}
          </div>
        </section>
      </div>
    );
  }

  function appearance() {
    return (
      <div className="ss-scroll" key="appearance">
        {(
          [
            ['dark', '深色'],
            ['warm', '暖色'],
            ['light', '浅色'],
          ] as const
        ).map(([group, title]) => (
          <section key={group} className="ss-section">
            <div className="ss-row-head">
              <h3>{title}</h3>
              {group === 'dark' && <span>选择主题后立即应用</span>}
            </div>
            <div className="ss-themes">
              {THEME_PRESETS.filter((t) => t.group === group).map((t) => (
                <button
                  key={t.id}
                  aria-pressed={themePreset === t.id}
                  className="ss-theme"
                  title={t.name}
                  disabled={blocked}
                  onClick={() => void chooseTheme(t.id)}
                >
                  <ThemeArt preset={t} />
                  <span>
                    {t.name}
                    {themePreset === t.id && <Check size={15} />}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    );
  }

  function tools() {
    return (
      <div className="ss-scroll" key="tools">
        <section className="ss-section">
          <h3>视频处理</h3>
          <VideoToolsRow />
        </section>
        <section className="ss-section">
          <h3>本机目录</h3>
          <div className="ss-list">
            {(
              [
                ['应用数据', systemInfo?.userDataDir, Settings2],
                ['内置技能', systemInfo?.builtinSkillsDir, Folders],
                ['运行日志', systemInfo?.logsDir, Folder],
              ] as const
            ).map(([title, path, Icon]) => (
              <button
                className="ss-row ss-link"
                key={title}
                onClick={() => folder(path)}
                disabled={blocked || !path}
              >
                <Icon size={18} />
                <span className="ss-copy">
                  <b>{title}</b>
                  <span className="ss-path" title={path}>
                    {path ? compactPath(path) : '暂时不可用'}
                  </span>
                </span>
                <ArrowUpRight size={16} />
              </button>
            ))}
          </div>
        </section>
        <div className="ss-security">
          {systemInfo?.vaultEncrypted ? <ShieldCheck size={18} /> : <CircleHelp size={18} />}
          <div>
            <b>
              {systemInfo?.vaultEncrypted
                ? '本机凭据保护已启用'
                : systemInfo
                  ? '本机凭据保护暂不可用'
                  : '尚未读取凭据保护状态'}
            </b>
            <p>
              账号由官方客户端管理。使用在线服务时，请核对服务商和接口地址。不要分享应用数据目录、密钥或未经检查的日志。
            </p>
          </div>
        </div>
        {systemInfo?.version && <div className="ss-version">智影画布 · {systemInfo.version}</div>}
      </div>
    );
  }
  const Icon = current.isDark ? Moon : Sun;
  return (
    <dialog
      ref={dialog}
      className="ss ss-shell"
      aria-labelledby="ss-title"
      onPointerDown={(e) => {
        backdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdrop.current && e.target === e.currentTarget) request();
        backdrop.current = false;
      }}
      onCancel={(e) => {
        e.preventDefault();
        request();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key === ',') {
          e.preventDefault();
          e.stopPropagation();
          request();
        }
      }}
    >
      <div className="ss-layout">
        <aside className="ss-sidebar">
          <h1 id="ss-title">设置</h1>
          <nav aria-label="设置">
            {sections.map((section) => (
              <div className="ss-group" key={section.label}>
                {section.label && <span className="ss-group-title">{section.label}</span>}
                {section.items.map((k) => {
                  const Item = tabs[k].icon;
                  return (
                    <button
                      key={k}
                      className="ss-nav"
                      aria-current={k === page ? 'page' : undefined}
                      onClick={() => request(k)}
                      onKeyDown={(e) => {
                        const list = sections.flatMap((section) => [...section.items]);
                        const i = list.indexOf(k);
                        const target =
                          e.key === 'ArrowDown'
                            ? (i + 1) % list.length
                            : e.key === 'ArrowUp'
                              ? (i + list.length - 1) % list.length
                              : e.key === 'Home'
                                ? 0
                                : e.key === 'End'
                                  ? list.length - 1
                                  : -1;
                        if (target === -1) return;
                        e.preventDefault();
                        dialog.current?.querySelectorAll<HTMLButtonElement>('.ss-nav')[target]?.focus();
                      }}
                    >
                      <Item size={17} />
                      {tabs[k].label}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
          <div className="ss-shade">
            <button onClick={() => request('appearance')} title="浏览全部主题">
              <Icon size={15} />
              <span>{current.shortName}</span>
            </button>
            <button
              onClick={() => void chooseTheme(current.isDark ? 'warm_light' : 'studio_dark')}
              disabled={blocked}
              aria-label={current.isDark ? '切换到暖纸白' : '切换到影厅黑'}
              title={current.isDark ? '切换到暖纸白' : '切换到影厅黑'}
            >
              {current.isDark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </aside>
        <div className="ss-main">
          <header className="ss-top">
            <h2 ref={heading} tabIndex={-1}>
              {tabs[page].label}
            </h2>
            <div className="ss-live" role="status" aria-live="polite">
              {frame?.confirming ? (
                <>
                  <CircleHelp size={14} />
                  等待确认
                </>
              ) : blocked || frame?.busy ? (
                <>
                  <LoaderCircle size={14} className="ss-spin" />
                  处理中
                </>
              ) : notice && !notice.bad ? (
                <>
                  <Check size={14} />
                  {notice.text}
                </>
              ) : frame?.dirty ? (
                <span className="ss-draft">未保存</span>
              ) : null}
            </div>
            {page === 'writer' && (!frame || !!frame.writer || failed) && (
              <button
                className="ss-btn"
                disabled={frame?.busy || frame?.dirty || frame?.mock}
                onClick={connect}
              >
                连接写作账号
                <ArrowUpRight size={14} />
              </button>
            )}
            <button
              className="ss-icon"
              onClick={() => request()}
              title="关闭设置 (Esc)"
              aria-label="关闭设置"
            >
              <X size={18} />
            </button>
          </header>
          {notice?.bad && (
            <div className="ss-warning" role="alert">
              <CircleAlert size={15} />
              {notice.text}
              <button className="ss-icon" onClick={() => note(null)} aria-label="关闭提示">
                <X size={14} />
              </button>
            </div>
          )}
          {inside && issue && (
            <div className="ss-warning">
              <CircleAlert size={15} />
              {issue}
              <button className="ss-icon" onClick={() => setIssue('')} aria-label="隐藏说明">
                <X size={14} />
              </button>
            </div>
          )}
          {page === 'general' && general()}
          {page === 'appearance' && appearance()}
          {page === 'tools' && tools()}
          {page === 'updates' && (
            <UpdateSettingsSection
              currentVersion={systemInfo?.version}
              settings={settings}
              onSaveSettings={(patch, okText) => local(() => preference(patch).then(() => okText))}
              blocked={blocked}
            />
          )}
          {inside && failed && offline}
          {waiting && (
            <div className="ss-loading" role="status">
              <LoaderCircle size={19} className="ss-spin" />
              正在读取本机设置…
            </div>
          )}
          {url && (
            <iframe
              ref={iframe}
              key={url}
              src={url}
              referrerPolicy="no-referrer"
              className="ss-embed"
              title="智影设置中心"
              hidden={!inside || failed || waiting}
              onLoad={() => post({ type: 'settings-read' })}
            />
          )}
        </div>
      </div>
      {question && <Confirm question={question} answer={(v) => void answer(v)} />}
    </dialog>
  );
}
