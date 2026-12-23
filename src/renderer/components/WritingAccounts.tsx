import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Copy,
  Download,
  ExternalLink,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { WriterKind, WriterAction, WriterInfo, AppSettings } from '@shared/types';
import { useStudioStore } from '@renderer/store/useStudioStore';
import './writing-onboard.css';

const kinds: WriterKind[] = ['agy', 'codex'];
const title = { agy: 'Gemini', codex: 'ChatGPT' };
const client = { agy: 'Google Antigravity', codex: 'OpenAI Codex' };
const manualCommand = {
  agy: 'irm https://antigravity.google/cli/install.ps1 | iex',
  codex: 'irm https://chatgpt.com/codex/install.ps1 | iex',
};
const userAccount = { agy: 'Google', codex: 'ChatGPT' };
type Panel = { kind: WriterKind; type: 'install' | 'test' | 'api' | 'done' };
type Task = { kind: WriterKind; action: WriterAction };
type Account = {
  info?: WriterInfo;
  choice: string;
  pending?: WriterAction;
  error?: string;
  note?: string;
  tested?: boolean;
};
type Accounts = Record<WriterKind, Account>;
const initial = (): Accounts => ({
  agy: { choice: '', pending: 'status' },
  codex: { choice: '', pending: 'status' },
});
const other = (k: WriterKind): WriterKind => (k === 'agy' ? 'codex' : 'agy');
const fallback = '暂时无法连接写作服务，请重新检测。';

export function writerModelChoice(info: WriterInfo, preferred = '') {
  if (info.kind !== 'agy' || !info.signedIn || !info.installed) return '';
  return (
    [preferred, info.model].find((x) => !!x && info.models.includes(x)) ||
    info.models.find((x) => x.endsWith('-medium')) ||
    info.models[0] ||
    ''
  );
}

// The embedded writing engine can have a default provider on a new installation.
// Do not label it as selected until the desktop has also saved this choice.
export function writerStatus(
  info: WriterInfo,
  settings: Pick<AppSettings, 'activeBrainMode' | 'activeWritingProviderId' | 'writerChoice'> | null
) {
  if (!info.active || !settings) return info;
  const matches =
    settings.activeBrainMode === 'user_account' &&
    settings.writerChoice === info.kind &&
    settings.activeWritingProviderId === 'user-account-' + info.kind;
  return matches ? info : { ...info, active: false };
}

function modelName(value: string) {
  // Use the same names and effort levels as the writing conversation.
  if (value === 'studio-auto') return '智能分工（品质优先）';
  if (value === 'gemini-auto') return '智能分工（自动档）';
  if (value === 'gemini-pro-orchestrator-neon') return 'Orchestrator (Neon)';
  if (value === 'gemini-pro-orchestrator') return 'Orchestrator (Carbon)';
  const parts = value.split('-');
  const levels: Record<string, string> = { low: '低', medium: '中', high: '高', xhigh: '极高' };
  const effort = levels[parts.at(-1) || ''];
  if (effort) parts.pop();
  const rawName = parts
    .map((w) => (/^\d+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/ (\d+) (\d+)$/, ' $1.$2');
  return effort ? rawName + ' · ' + effort : rawName;
}

// Only an explicit selection changes the active provider. A slower probe of the
// other client may finish with status from immediately before that selection.
export function updateAccounts(
  prev: Accounts,
  task: Task,
  info: WriterInfo,
  committed: WriterKind | null
): Accounts {
  const { kind: k, action: a } = task;
  const old = prev[k],
    twin = other(k);
  const selected = a === 'select' && info.signedIn && info.active;
  const current =
    committed && committed !== k && info.active && !selected ? { ...info, active: false } : info;
  const choice = writerModelChoice(current, selected ? info.model : old.choice);
  const modelMissing = info.signedIn && k === 'agy' && !choice;
  let note = '',
    error = '';
  if (a === 'install' && info.installed && !modelMissing)
    note = info.signedIn ? '安装完成，已检测到登录。' : '安装完成，下一步点击「去登录」。';
  if (a === 'login' && info.signedIn && !modelMissing)
    note = info.active ? '官方登录成功。' : '登录成功，点击「用于写作」。';
  if (a === 'test' && info.verified) note = '已收到测试回复。';
  if (
    a === 'status' &&
    info.installed &&
    !info.signedIn &&
    info.hint &&
    /更新|失败|暂未|无法/.test(info.hint)
  )
    note = info.hint;
  if (a === 'install' && !info.installed) note = info.hint || '未完成安装，可重试或查看手动安装。';
  if (a === 'guide' && !info.installed) note = '已打开官方说明。安装后回到这里重新检测。';
  if (a === 'login' && !info.signedIn) error = info.hint || '未确认登录，请重新检测。';
  if (a === 'cancel' && !info.signedIn) note = '已取消登录，可以随时重试。';
  if (a === 'select' && !selected) error = info.hint || '尚未切换写作账号，请重新检测。';
  if (a === 'test' && !info.verified) error = info.hint || '未收到测试回复，请重新检测。';
  if (modelMissing && !error) error = info.hint || '暂时没有可用的 Gemini 模型，请重新检测。';
  const next: Account = {
    info: current,
    choice,
    note,
    error,
    tested: !!(a === 'test' ? info.verified : a === 'select' && old.tested && choice === old.choice),
  };
  const result = { ...prev, [k]: next };
  if (selected && result[twin].info)
    result[twin] = { ...prev[twin], info: { ...result[twin].info!, active: false } };
  return result;
}

function broadcastChoice(k: WriterKind, model: string) {
  const label = title[k];
  window.dispatchEvent(new CustomEvent('zy:writer-label-updated', { detail: { label } }));
  for (const f of document.querySelectorAll('iframe')) {
    if (!f.src.startsWith('http://127.0.0.1:')) continue;
    f.contentWindow?.postMessage(
      { channel: 'zy-workbench-bridge', type: 'writer-selected', providerId: k + '-official', model, label },
      new URL(f.src).origin
    );
  }
  // Subsequent canvas actions read the store, while the embedded desk reads its own provider state.
  void useStudioStore
    .getState()
    .refreshSettings()
    .catch(() => {
      useStudioStore.getState().pushToast('info', '已保存写作账号。设置页暂未同步，重新打开后会更新。');
    });
}

// A faceted star and a pair of stacked speech bubbles use the same line weights as the studio icons.
function AccountArt({ kind }: { kind: WriterKind }) {
  const uid = useId(),
    gem = kind === 'agy';
  const paint = (part: string) => 'url(#' + uid + part + ')';
  return (
    <svg viewBox="0 0 60 60" className="wa-art" aria-hidden="true">
      <defs>
        <linearGradient id={uid + 'body'} x1="0.13" y1=".05" x2=".76" y2=".96">
          {gem ? (
            <>
              <stop stopColor="#bcd5ff" />
              <stop offset=".35" stopColor="#7698ff" />
              <stop offset=".7" stopColor="#7765f5" />
              <stop offset="1" stopColor="#c07cff" />
            </>
          ) : (
            <>
              <stop stopColor="#bcfff1" />
              <stop offset=".35" stopColor="#50d7bf" />
              <stop offset=".75" stopColor="#18998c" />
              <stop offset="1" stopColor="#167e85" />
            </>
          )}
        </linearGradient>
        <linearGradient id={uid + 'edge'} x1="0" x2=".45" y1="0" y2="1">
          <stop stopColor="#fff" stopOpacity=".94" />
          <stop offset=".54" stopColor="#fff" stopOpacity=".26" />
          <stop offset="1" stopColor="#fff" stopOpacity=".58" />
        </linearGradient>
        <linearGradient id={uid + 'fold'} x1=".25" x2=".6" y1=".07" y2="1">
          <stop stopColor="#fff" stopOpacity=".86" />
          <stop offset=".95" stopColor="#fff" stopOpacity=".05" />
        </linearGradient>
      </defs>
      {gem ? (
        <g>
          <path
            d="M28 5.5Q29 2.5 30 5.5C34 20 39 25 53 29Q56 30 53 31C39 35 34 41 30 54.5Q29 57.5 28 54.5C24 41 19 35 5 31Q2 30 5 29C19 25 24 20 28 5.5Z"
            fill={paint('body')}
            stroke={paint('edge')}
            strokeWidth="1.2"
          />
          <path d="M28.9 5.7Q23 25 5.5 30H29Z" fill={paint('fold')} />
          <path d="M29 30H52Q34 35 29 53Z" fill={paint('fold')} opacity=".56" />
          <path d="M29 30L44.2 30Q34.7 27.1 29 14Z" fill="#738bff" opacity=".48" />
          <path
            className="wa-star"
            d="M48 3.4Q49.5 10.6 56.6 12 49.5 13.5 48 20.6 46.4 13.5 39.4 12 46.5 10.6 48 3.4Z"
            fill="#90bcff"
          />
        </g>
      ) : (
        <g>
          <g className="wa-bubble">
            <path
              d="M19 21Q19 11 30 11H43Q55 11 55 23V32Q55 40 49 43L50 49Q50.3 50.6 48.4 50L39 45H31Q19 45 19 34Z"
              fill={paint('body')}
              stroke={paint('edge')}
              strokeWidth="1.25"
              opacity=".72"
            />
          </g>
          <path
            d="M5.5 25Q5.5 13 18.2 13H32Q45.1 13 45.1 25V34Q45.1 45.2 33 45.2H24.5L13 52Q11 52.8 11.6 50.5L13 44Q5.5 41.8 5.5 32.5Z"
            fill={paint('body')}
            stroke={paint('edge')}
            strokeWidth="1.5"
          />
          <path d="M7 24Q7 14.5 18 14.5H32Q41 14.5 43.2 23Q32 19 7 36Z" fill={paint('fold')} opacity=".45" />
          <path
            d="M16.5 29V31M22.3 24V36M28.1 26.5V33.5M33.9 28V32"
            stroke="#fff"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  );
}

function Spin() {
  return <LoaderCircle aria-hidden="true" size={15} className="wa-spin" />;
}

export function accountState(k: WriterKind, account: Account) {
  const { info: d, pending: p, choice } = account;
  const noModels = k === 'agy' && d?.signedIn && !choice;
  const active = d?.signedIn && d?.active && !noModels && (k === 'codex' || choice === d.model);
  const step: WriterAction =
    noModels || !d ? 'status' : !d.installed ? 'install' : !d.signedIn ? 'login' : 'select';
  const states: Record<WriterAction, string> = {
    status: '检测中',
    install: '安装中',
    login: '等待授权',
    cancel: '取消中',
    select: '正在保存',
    test: '测试中',
    guide: '查看说明',
  };
  const status = p
    ? states[p]
    : !d
      ? '检测失败'
      : !d.installed
        ? '未安装'
        : !d.signedIn
          ? '待登录'
          : noModels
            ? '缺少模型'
            : active
              ? '当前使用'
              : d.active
                ? '待应用'
                : d.apiKeyMode
                  ? 'API 计费'
                  : '已登录';
  const label = p
    ? p === 'login'
      ? '取消登录'
      : states[p]
    : step === 'status'
      ? '重新检测'
      : step === 'install'
        ? '安装向导'
        : step === 'login'
          ? '去登录'
          : active
            ? '继续使用'
            : '用于写作';
  return { status, label, step, active };
}
type CardProps = {
  kind: WriterKind;
  account: Account;
  panel: Panel | null;
  locked: boolean;
  main: (step: WriterAction) => void;
  test: () => void;
  choose: (value: string) => void;
  retry: () => void;
};
export function WriterCard({ kind: k, account, panel, locked, main, test, choose, retry }: CardProps) {
  const { info: d, pending: p, choice, error, note, tested } = account;
  const { status, label, step, active } = accountState(k, account);
  const waiting = p === 'login',
    working = !!p;
  const disabled = (locked || working) && !waiting;
  const showInstall = panel?.kind === k && panel.type === 'install';
  const canTest = step === 'select';
  const ready = d?.signedIn && canTest && !working;
  const statusId = 'wa-status-' + k;
  const detailId = 'wa-detail-' + k;
  return (
    <article
      data-writer={k}
      aria-labelledby={'wa-name-' + k}
      className={'wa-card' + (active ? ' wa-active' : '') + (panel?.kind === k ? ' wa-chosen' : '')}
    >
      <div className="wa-top">
        <AccountArt kind={k} />
        <span
          id={statusId}
          role="status"
          className="wa-state"
          data-tone={
            working
              ? 'busy'
              : error && !d
                ? 'error'
                : active || d?.apiKeyMode
                  ? 'active'
                  : ready
                    ? 'ready'
                    : 'neutral'
          }
        >
          {working ? (
            <Spin />
          ) : active ? (
            <Check size={13} strokeWidth={2.5} aria-hidden="true" />
          ) : (
            <i aria-hidden="true" />
          )}
          {status}
        </span>
      </div>
      <div className="wa-provider">
        <h3 id={'wa-name-' + k}>{title[k]}</h3>
        <p>{client[k]}</p>
      </div>
      <div className="wa-choice" id={detailId}>
        {p === 'status' ? (
          <span className="wa-scanning">正在读取本机登录状态…</span>
        ) : !d ? (
          <p>暂时无法确认账号状态。</p>
        ) : !d.installed ? (
          <p>{k === 'agy' ? '需要安装 Antigravity CLI' : '需要安装 Codex CLI'}</p>
        ) : !d.signedIn ? (
          <p>在浏览器登录 {userAccount[k]} 账号</p>
        ) : k === 'agy' ? (
          choice ? (
            <label className="wa-model">
              <select
                aria-label="Gemini 模型"
                disabled={disabled}
                value={choice}
                title={choice}
                onChange={(e) => choose(e.target.value)}
              >
                {d.models.map((m) => (
                  <option key={m} value={m}>
                    {modelName(m)}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
          ) : (
            <p>账号已登录，暂时无法选择模型</p>
          )
        ) : d.apiKeyMode ? (
          <p className="wa-meter">
            <CircleAlert size={15} aria-hidden="true" />
            API 密钥可能单独计费
          </p>
        ) : (
          <p>
            <Monitor size={15} aria-hidden="true" />
            使用 Codex 默认模型
          </p>
        )}
      </div>
      <div className="wa-actions">
        <button
          type="button"
          className={'wa-primary' + (waiting ? ' wa-stop' : '')}
          aria-describedby={'wa-name-' + k + ' ' + statusId + ' ' + detailId}
          aria-controls={showInstall ? 'wa-panel' : undefined}
          aria-expanded={step === 'install' ? showInstall : undefined}
          disabled={disabled}
          onClick={() => main(waiting ? 'cancel' : step)}
        >
          {working && !waiting && <Spin />}
          {showInstall && !working ? '收起步骤' : label}
          {!working &&
            (step === 'install' ? (
              <ChevronDown size={15} className={showInstall ? 'wa-flip' : ''} aria-hidden="true" />
            ) : step === 'status' ? (
              <RefreshCw size={14} aria-hidden="true" />
            ) : (
              <ArrowRight size={15} aria-hidden="true" />
            ))}
        </button>
        {canTest && (
          <button
            type="button"
            className="wa-secondary"
            onClick={test}
            data-test-writer={k}
            title={tested ? '测试通过，点击可再次测试' : '发送一条固定短消息验证写作是否可用'}
            aria-describedby={'wa-name-' + k}
            disabled={disabled}
          >
            {tested && <CircleCheck size={14} aria-hidden="true" />}
            {tested ? '已通过' : '测试写作'}
          </button>
        )}
      </div>
      {error ? (
        <p className="wa-problem" role="alert">
          {error}
          {d && step !== 'status' && (
            <button type="button" disabled={disabled} onClick={retry}>
              重新检测
            </button>
          )}
        </p>
      ) : note ? (
        <p className="wa-note" role="status">
          {note}
        </p>
      ) : null}
    </article>
  );
}

type InstallProps = {
  kind: WriterKind;
  account: Account;
  locked: boolean;
  run: (action: WriterAction) => void;
};
function Installation({ kind: k, account, locked, run }: InstallProps) {
  const [copy, setCopy] = useState<'idle' | 'ok' | 'fail'>('idle');
  const native = !!account.info?.installer;
  const busy = locked || !!account.pending;
  const busyInstalling = account.pending === 'install';
  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(manualCommand[k]);
      setCopy('ok');
    } catch {
      setCopy('fail');
    }
  };
  return (
    <div className="wa-setup">
      <h3 id="wa-panel-title">安装 {client[k]} CLI</h3>
      <p>这是连接账号的官方工具。安装一次后，就能在浏览器登录。</p>
      {native && (
        <div className="wa-install">
          <button
            type="button"
            className="wa-call"
            data-install={k}
            disabled={busy}
            onClick={() => run('install')}
          >
            {busyInstalling ? <Spin /> : <Download size={15} aria-hidden="true" />}
            {busyInstalling ? '正在安装，请稍候' : '使用 Windows 安装'}
          </button>
          <small>
            {busyInstalling
              ? '请在系统窗口确认安装，完成前请保持此窗口打开。'
              : '在系统弹窗中确认后才会下载。'}
          </small>
        </div>
      )}
      <details
        open={!native}
        key={String(native)}
        onToggle={(event) => {
          const details = event.currentTarget;
          if (details.open) details.scrollIntoView({ block: 'nearest' });
        }}
      >
        <summary>
          <ChevronDown size={15} aria-hidden="true" />
          手动安装
        </summary>
        <ol>
          <li>
            <button type="button" className="wa-inline" disabled={busy} onClick={() => run('guide')}>
              查看官方安装说明
              <ExternalLink size={13} aria-hidden="true" />
            </button>
            ，先核对发布方与安装命令。
          </li>
          <li>在开始菜单打开 PowerShell，粘贴下方命令并按回车。</li>
        </ol>
        <div className="wa-code">
          <code>{manualCommand[k]}</code>
          <button type="button" disabled={busy} aria-live="polite" onClick={() => void copyCommand()}>
            {copy === 'ok' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copy === 'ok' ? '已复制' : '复制命令'}
          </button>
        </div>
        {copy === 'fail' && (
          <p role="alert" className="wa-problem">
            请选中命令，按 Ctrl+C 复制。
          </p>
        )}
        <div className="wa-line">
          <small>检测成功后，点击「去登录」。若仍未检测到，请重启智影。</small>
          <button type="button" disabled={busy} className="wa-secondary" onClick={() => run('status')}>
            <RefreshCw size={14} aria-hidden="true" />
            已安装，重新检测
          </button>
        </div>
      </details>
    </div>
  );
}
export function WritingAccounts() {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const shelf = useRef<HTMLDivElement>(null);
  const down = useRef(false);
  const [visible, show] = useState(false);
  const [accounts, setAccounts] = useState<Accounts>(initial);
  const [panel, reveal] = useState<Panel | null>(null);
  // Status probes are independent. Only one user-initiated install, sign-in,
  // provider write or chargeable request is allowed at a time.
  const [operation, setOperation] = useState<Task | null>(null);
  const lock = useRef<Task | null>(null);
  const ticket = useRef<Record<WriterKind, number>>({ agy: 0, codex: 0 });
  const committed = useRef<WriterKind | null>(null);
  const focusAfterAction = useRef<WriterKind | null>(null);
  const protectedAction = operation?.action === 'install' || operation?.action === 'select';
  const checking = kinds.some((k) => accounts[k].pending === 'status');

  const transact = async (k: WriterKind, action: WriterAction, model = '') => {
    const task = { kind: k, action };
    const checking = action === 'status';
    const interrupt = action === 'cancel' && lock.current?.kind === k && lock.current.action === 'login';
    if (lock.current && !interrupt) return;
    if (!checking) {
      lock.current = task;
      setOperation(task);
    }
    if (action !== 'status' && action !== 'guide') focusAfterAction.current = k;
    const id = ++ticket.current[k];
    if (action !== 'install' && action !== 'guide' && !checking) reveal(null);
    setAccounts((old) => ({
      ...old,
      [k]: { ...old[k], pending: action, error: '', note: '', tested: action === 'select' && old[k].tested },
    }));
    try {
      const r = await window.studio.writer.act(k, action, model);
      if (ticket.current[k] !== id) return;
      const info =
        r.data && action !== 'select' && committed.current !== k
          ? writerStatus(r.data, useStudioStore.getState().settings)
          : r.data;
      if (!r.ok || !info || info.kind !== k) {
        failure(r.error || fallback);
        return;
      }
      const saved = action === 'select' && info.active && info.signedIn;
      if (saved) committed.current = k;
      const latest = committed.current;
      setAccounts((old) => updateAccounts(old, task, info, latest));
      if (saved) {
        broadcastChoice(k, info.model);
        reveal({ kind: k, type: 'done' });
      } else if (info.installed) {
        reveal((prev) => (prev?.type === 'install' && prev.kind === k ? null : prev));
      }
    } catch {
      if (ticket.current[k] === id) failure(fallback);
    } finally {
      if (ticket.current[k] === id && lock.current === task) {
        lock.current = null;
        setOperation(null);
      }
    }
    function failure(message: string) {
      setAccounts((old) => ({
        ...old,
        [k]: {
          ...(checking ? { choice: '' } : old[k]),
          pending: undefined,
          error: message,
          tested: false,
        },
      }));
      // Keep the manual route available after a failed native installation.
      if (checking) reveal((prev) => (prev?.kind === k ? null : prev));
    }
  };
  const probe = (k: WriterKind) => {
    if (lock.current) return;
    reveal((prev) => (prev?.type === 'install' ? prev : null));
    void transact(k, 'status');
  };
  const refresh = () => {
    if (lock.current) return;
    committed.current = null;
    for (const k of kinds) probe(k);
  };
  const abandon = () => {
    focusAfterAction.current = null;
    ticket.current.agy++;
    ticket.current.codex++;
    const task = lock.current;
    if (task?.action === 'login') void window.studio.writer.act(task.kind, 'cancel').catch(() => {});
    lock.current = null;
  };
  const close = () => {
    if (lock.current?.action === 'install' || lock.current?.action === 'select') return;
    abandon();
    setOperation(null);
    reveal(null);
    show(false);
    dialog.current?.close();
  };
  const goBack = (k: WriterKind, fromTest = false) => {
    reveal(null);
    dialog.current
      ?.querySelector<HTMLButtonElement>(
        '[data-writer="' + k + '"] ' + (fromTest ? '[data-test-writer]' : '.wa-primary')
      )
      ?.focus();
  };
  useEffect(() => {
    const open = () => {
      if (dialog.current?.open) return;
      setAccounts(initial());
      reveal(null);
      setOperation(null);
      show(true);
      refresh();
    };
    const listener = (e: MessageEvent) => {
      if (e.data?.channel !== 'zy-workbench-bridge' || e.data.type !== 'writer-connect') return;
      if (
        [...document.querySelectorAll('iframe')].some(
          (f) =>
            f.contentWindow === e.source &&
            f.src.startsWith('http://127.0.0.1:') &&
            new URL(f.src).origin === e.origin
        )
      )
        open();
    };
    window.addEventListener('zy:connect-writer', open);
    window.addEventListener('message', listener);
    return () => {
      window.removeEventListener('zy:connect-writer', open);
      window.removeEventListener('message', listener);
      abandon();
    };
  }, []);
  useLayoutEffect(() => {
    if (!visible) return;
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    el.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [visible]);
  useLayoutEffect(() => {
    if (!panel || !shelf.current) return;
    // A confirmation never receives focus on the chargeable action.
    (shelf.current.querySelector<HTMLButtonElement>('[data-focus]') || shelf.current).focus({
      preventScroll: true,
    });
    shelf.current.scrollIntoView({ block: 'nearest' });
  }, [panel]);
  useLayoutEffect(() => {
    const k = focusAfterAction.current;
    if (!k || operation || accounts[k].pending) return;
    focusAfterAction.current = null;
    if (!visible || panel?.type === 'done') return;
    // If the user has already moved elsewhere, respect their current focus.
    const el = document.activeElement;
    if (el && el !== dialog.current && el !== document.body && el.isConnected) return;
    dialog.current?.querySelector<HTMLButtonElement>('[data-writer="' + k + '"] .wa-primary')?.focus();
  }, [operation, accounts, visible, panel]);
  const choose = (k: WriterKind, value: string) => {
    if (lock.current) return;
    reveal(null);
    setAccounts((prev) => ({
      ...prev,
      [k]: { ...prev[k], choice: value, error: '', note: '', tested: false },
    }));
  };
  const main = (k: WriterKind, step: WriterAction) => {
    if (step === 'install') {
      if (panel?.kind === k && panel.type === 'install') reveal(null);
      else reveal({ kind: k, type: 'install' });
      return;
    }
    if (step === 'select' && accounts[k].info?.apiKeyMode) {
      reveal({ kind: k, type: 'api' });
      return;
    }
    if (step === 'status') {
      probe(k);
      return;
    }
    void transact(k, step, step === 'select' ? accounts[k].choice : '');
  };
  const escape = () => {
    if (panel && panel.type !== 'done' && !lock.current) goBack(panel.kind, panel.type === 'test');
    else close();
  };
  const settings = () => {
    close();
    window.dispatchEvent(new CustomEvent('zy:open-unified-settings', { detail: { tab: 'writer' } }));
  };
  const confirming = panel?.type === 'test' || panel?.type === 'api';
  const help = kinds.some((k) => accounts[k].info?.signedIn)
    ? '选择账号不会发送作品。写作和测试可能消耗额度，图片和视频模型需单独设置。'
    : '请在官方页面登录，无需在智影填写密码。图片和视频模型需单独设置。';
  return (
    <dialog
      ref={dialog}
      className="wa wa-shell"
      aria-labelledby="wa-heading"
      aria-describedby="wa-intro"
      onCancel={(e) => {
        e.preventDefault();
        escape();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation();
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (down.current && e.target === e.currentTarget) close();
        down.current = false;
      }}
    >
      {visible && (
        <section className="wa-wrap">
          <header>
            <div>
              <h2 id="wa-heading" ref={heading} tabIndex={-1}>
                连接写作账号
              </h2>
              <p id="wa-intro">选一个常用账号，在工作台和画布里写剧本、拆分镜。</p>
            </div>
            <button
              type="button"
              className="wa-x"
              aria-label="关闭"
              title="关闭  Esc"
              disabled={protectedAction}
              onClick={close}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <div className="wa-grid">
            {kinds.map((k) => (
              <WriterCard
                key={k}
                kind={k}
                panel={panel}
                locked={!!operation}
                account={accounts[k]}
                main={(step) => main(k, step)}
                retry={() => probe(k)}
                choose={(value) => choose(k, value)}
                test={() => reveal({ kind: k, type: 'test' })}
              />
            ))}
          </div>
          {panel && (
            <div
              className="wa-panel"
              key={panel.type + panel.kind}
              id="wa-panel"
              ref={shelf}
              tabIndex={-1}
              role="group"
              aria-labelledby="wa-panel-title"
            >
              {panel.type === 'install' && (
                <Installation
                  kind={panel.kind}
                  account={accounts[panel.kind]}
                  locked={!!operation}
                  run={(action) => void transact(panel.kind, action)}
                />
              )}
              {confirming && (
                <div className="wa-check">
                  <div>
                    <h3 id="wa-panel-title">
                      {panel.type === 'test'
                        ? '测试 ' +
                          (accounts[panel.kind].choice
                            ? modelName(accounts[panel.kind].choice)
                            : title[panel.kind]) +
                          ' 的写作连接'
                        : '使用 Codex 的 API 密钥？'}
                    </h3>
                    <p>
                      {panel.type === 'test'
                        ? '仅发送一条固定短消息，不附带项目内容。' +
                          (accounts[panel.kind].info?.apiKeyMode
                            ? '此操作可能产生 API 费用。'
                            : '可能消耗账号额度。')
                        : '检测到 Codex 使用 API 密钥。写作时可能单独计费，本次切换不会发送作品。'}
                    </p>
                  </div>
                  <div className="wa-line">
                    <button
                      type="button"
                      data-focus
                      disabled={!!operation}
                      onClick={() => goBack(panel.kind, panel.type === 'test')}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="wa-call"
                      data-confirm-writer={panel.type}
                      disabled={!!operation}
                      onClick={() =>
                        void transact(
                          panel.kind,
                          panel.type === 'api' ? 'select' : 'test',
                          accounts[panel.kind].choice
                        )
                      }
                    >
                      {panel.type === 'test' ? (
                        <Send size={14} aria-hidden="true" />
                      ) : (
                        <Check size={15} aria-hidden="true" />
                      )}
                      {panel.type === 'test' ? '发送测试' : '确认使用 API'}
                    </button>
                  </div>
                </div>
              )}
              {panel.type === 'done' && (
                <div className="wa-success">
                  <BadgeCheck size={24} aria-hidden="true" />
                  <div role="status">
                    <h3 id="wa-panel-title">已选择 {title[panel.kind]}</h3>
                    <p>
                      {panel.kind === 'agy'
                        ? modelName(accounts.agy.choice)
                        : accounts.codex.info?.apiKeyMode
                          ? 'Codex · API 计费'
                          : 'Codex 默认模型'}{' '}
                      · 工作台与画布共用
                    </p>
                  </div>
                  <button type="button" data-focus className="wa-call wa-done" onClick={close}>
                    回到创作
                    <ArrowRight size={15} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}
          {operation?.action === 'login' ? (
            <div className="wa-privacy" role="status">
              <ExternalLink size={16} aria-hidden="true" />
              <span>
                请在浏览器中完成 {userAccount[operation.kind]}{' '}
                登录，再回到这里。若没有打开网页，可取消登录后重试。
              </span>
            </div>
          ) : operation?.action === 'test' ? (
            <div className="wa-privacy" role="status">
              <Spin />
              <span>正在等待 {title[operation.kind]} 回复。关闭窗口不会中止已发送的测试。</span>
            </div>
          ) : (
            !panel && (
              <div className="wa-privacy">
                <ShieldCheck size={16} aria-hidden="true" />
                <span>{help}</span>
              </div>
            )
          )}
          <footer>
            <button type="button" disabled={!!operation} onClick={settings}>
              <SlidersHorizontal size={15} aria-hidden="true" />
              高级设置与 API
            </button>
            <button
              type="button"
              disabled={checking || !!operation}
              onClick={refresh}
              title="只检测本机客户端和账号状态，不发送写作请求"
            >
              <RefreshCw size={14} className={checking ? 'wa-spin' : ''} aria-hidden="true" />
              {checking ? '正在检测' : '重新检测'}
            </button>
          </footer>
        </section>
      )}
    </dialog>
  );
}
