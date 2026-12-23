import React, { useEffect, useState } from 'react';
import {
  Check,
  CircleAlert,
  Download,
  FolderOpen,
  Globe,
  HardDrive,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  AppSettings,
  UpdateCheckResult,
  UpdateProgressEvent,
  UpdateSourceMode,
} from '@shared/types';
import { useStudioStore } from '@renderer/store/useStudioStore';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '未知大小';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function UpdateSettingsSection({
  currentVersion,
  settings,
  onSaveSettings,
  blocked,
}: {
  currentVersion?: string;
  settings: AppSettings | null;
  onSaveSettings: (patch: Partial<AppSettings>, okText: string) => Promise<void>;
  blocked: boolean;
}) {
  const pushToast = useStudioStore((s) => s.pushToast);
  const [mode, setMode] = useState<UpdateSourceMode>(settings?.updateSourceMode || 'none');
  const [folderPath, setFolderPath] = useState(settings?.updateSourcePath || '');
  const [sourceUrl, setSourceUrl] = useState(settings?.updateSourceUrl || '');
  const [autoCheck, setAutoCheck] = useState(settings?.updateAutoCheck !== false);
  const [checking, setChecking] = useState(false);
  const [applyingSkills, setApplyingSkills] = useState(false);
  const [installingApp, setInstallingApp] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [selectedSkills, setSelectedSkills] = useState<Record<string, boolean>>({});
  const [allowConflict, setAllowConflict] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setMode(settings?.updateSourceMode || 'none');
    setFolderPath(settings?.updateSourcePath || '');
    setSourceUrl(settings?.updateSourceUrl || '');
    setAutoCheck(settings?.updateAutoCheck !== false);
  }, [
    settings?.updateSourceMode,
    settings?.updateSourcePath,
    settings?.updateSourceUrl,
    settings?.updateAutoCheck,
  ]);

  useEffect(() => {
    return window.studio.updates.onProgress((ev) => {
      setProgress(ev);
    });
  }, []);

  const dirty =
    mode !== (settings?.updateSourceMode || 'none') ||
    folderPath.trim() !== (settings?.updateSourcePath || '') ||
    sourceUrl.trim().replace(/\/+$/, '') !== (settings?.updateSourceUrl || '') ||
    autoCheck !== (settings?.updateAutoCheck !== false);

  const busy = blocked || checking || applyingSkills || installingApp;

  const pickFolder = async () => {
    const r = await window.studio.system.pickFolder('选择专用更新文件夹（请勿选择项目文件夹）');
    if (r.ok && r.data) {
      setMode('folder');
      setFolderPath(r.data);
    }
  };

  const saveSource = async () => {
    setErrorMsg('');
    await onSaveSettings(
      {
        updateSourceMode: mode,
        updateSourcePath: folderPath.trim(),
        updateSourceUrl: sourceUrl.trim().replace(/\/+$/, ''),
        updateAutoCheck: autoCheck,
      },
      '已保存更新源配置'
    );
  };

  const checkNow = async () => {
    setErrorMsg('');
    if (dirty) {
      await saveSource();
    }
    setChecking(true);
    setProgress(null);
    try {
      const r = await window.studio.updates.check();
      if (!r.ok || !r.data) {
        setErrorMsg(r.error || '检查更新失败');
        return;
      }
      setResult(r.data);
      const defaults: Record<string, boolean> = {};
      for (const sk of r.data.skills) {
        defaults[sk.name] = sk.status === 'update' || sk.status === 'new';
      }
      setSelectedSkills(defaults);
      setAllowConflict(false);
    } finally {
      setChecking(false);
    }
  };

  const applySelectedSkills = async () => {
    if (!result) return;
    const names = Object.entries(selectedSkills)
      .filter(([, checked]) => checked)
      .map(([name]) => name);
    if (!names.length) {
      pushToast('info', '请先勾选要热更新的指定 Skill');
      return;
    }
    setErrorMsg('');
    setApplyingSkills(true);
    try {
      const r = await window.studio.updates.applySkills(names, allowConflict);
      if (!r.ok || !r.data) {
        setErrorMsg(r.error || 'Skill 热更新失败');
        return;
      }
      if (r.data.applied.length > 0) {
        pushToast('success', `已热更新 ${r.data.applied.length} 套指定 Skill：${r.data.applied.join('、')}`);
      } else if (r.data.skipped.length > 0) {
        pushToast('info', `跳过 ${r.data.skipped.length} 套（${r.data.skipped[0].reason}）`);
      }
      await checkNow();
    } finally {
      setApplyingSkills(false);
    }
  };

  const installAppNow = async () => {
    if (!result?.app?.hasUpdate) return;
    const ok = window.confirm(
      `确认下载并安装新版本 v${result.app.version}？\n\n软件校验安装包通过后会自动退出并启动安装程序，你的项目文件夹、剧本、图片、视频和登录态均会完整保留。`
    );
    if (!ok) return;
    setErrorMsg('');
    setInstallingApp(true);
    try {
      const r = await window.studio.updates.installApp();
      if (!r.ok) {
        setErrorMsg(r.error || '启动更新失败');
      }
    } finally {
      setInstallingApp(false);
    }
  };

  const pickedCount = Object.values(selectedSkills).filter(Boolean).length;

  return (
    <div className="ss-scroll" key="updates">
      <section className="ss-section">
        <h3>更新源配置</h3>
        <div className="ss-upd-card">
          <div className="ss-upd-modes" role="radiogroup" aria-label="更新源模式">
            {(
              [
                ['none', '暂不启用', '仅手动传包', ShieldCheck],
                ['folder', '同步盘专用文件夹', '零成本 · 坚果云 / OneDrive / WPS', HardDrive],
                ['https', '远程 HTTPS 地址', 'COS / OSS / R2 直链', Globe],
              ] as const
            ).map(([value, label, sub, Icon]) => (
              <button
                key={value}
                type="button"
                className={'ss-upd-mode' + (mode === value ? ' is-active' : '')}
                role="radio"
                aria-checked={mode === value}
                disabled={busy}
                onClick={() => setMode(value)}
              >
                <Icon size={16} />
                <span>
                  <b>{label}</b>
                  <small>{sub}</small>
                </span>
              </button>
            ))}
          </div>

          {mode === 'folder' && (
            <div className="ss-upd-row">
              <input
                type="text"
                value={folderPath}
                onChange={(e) => setFolderPath(e.target.value)}
                placeholder="例如：D:\同步盘\智影画布-更新频道（专用更新目录）"
                disabled={busy}
              />
              <button type="button" className="ss-btn" disabled={busy} onClick={() => void pickFolder()}>
                <FolderOpen size={15} />
                选择文件夹
              </button>
            </div>
          )}

          {mode === 'https' && (
            <div className="ss-upd-row">
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://your-bucket.example.com/zhiying-updates"
                disabled={busy}
              />
            </div>
          )}

          <label className="ss-upd-check">
            <input
              type="checkbox"
              checked={autoCheck}
              disabled={busy}
              onChange={(e) => setAutoCheck(e.target.checked)}
            />
            <span>配置更新源后，启动软件时自动静默检查（有新版再提示，不打断当前创作）</span>
          </label>

          <p className="ss-upd-note">
            只传输软件安装包与开发者明确指定的 Skill 规则，<b>绝不同步、不改动任何项目文件夹</b>。
          </p>

          <div className="ss-upd-actions">
            <button
              type="button"
              className="ss-btn"
              disabled={busy || !dirty}
              onClick={() => void saveSource()}
            >
              <Check size={15} />
              保存配置
            </button>
            <button
              type="button"
              className="ss-btn ss-upd-primary"
              disabled={busy}
              onClick={() => void checkNow()}
            >
              {checking ? <LoaderCircle size={15} className="ss-spin" /> : <RefreshCw size={15} />}
              {checking ? '正在检查…' : '立即检查更新'}
            </button>
            <span className="ss-upd-ver">当前版本：v{currentVersion || '0.2.0-beta.4'}</span>
          </div>
        </div>
      </section>

      {errorMsg && (
        <div className="ss-warning" role="alert">
          <CircleAlert size={15} />
          <span>{errorMsg}</span>
        </div>
      )}

      {progress && progress.phase !== 'done' && progress.phase !== 'error' && (
        <section className="ss-section">
          <div className="ss-upd-progress">
            <span>{progress.message}</span>
            <b>{progress.percent}%</b>
            <div className="ss-upd-bar">
              <i style={{ width: `${Math.min(100, Math.max(4, progress.percent))}%` }} />
            </div>
          </div>
        </section>
      )}

      {result && (
        <>
          <section className="ss-section">
            <h3>软件本体更新</h3>
            <div className="ss-upd-card">
              {!result.app ? (
                <p className="ss-upd-muted">更新源中未检测到 `latest.json` 安装包清单。</p>
              ) : result.app.hasUpdate ? (
                <div className="ss-upd-app">
                  <div>
                    <b>
                      发现新版本 v{result.app.version}
                      <span className="ss-upd-tag is-new">可更新</span>
                    </b>
                    <small>
                      安装包：{result.app.installer} · {formatBytes(result.app.size)}
                    </small>
                    {result.app.notes.length > 0 && (
                      <ul className="ss-upd-notes">
                        {result.app.notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <button
                    type="button"
                    className="ss-btn ss-upd-primary"
                    disabled={busy}
                    onClick={() => void installAppNow()}
                  >
                    {installingApp ? <LoaderCircle size={15} className="ss-spin" /> : <Download size={15} />}
                    {installingApp ? '准备安装…' : '更新并重启安装'}
                  </button>
                </div>
              ) : (
                <p className="ss-upd-ok">
                  <Check size={15} />
                  当前软件已是最新版本（v{result.app.currentVersion}）
                </p>
              )}
            </div>
          </section>

          <section className="ss-section">
            <h3>指定 Skill 热更新（仅更新开发者白名单）</h3>
            <div className="ss-upd-card">
              {result.skills.length === 0 ? (
                <p className="ss-upd-muted">
                  本次发版未指定需要热更新的 Skill，不会改动你本机的任何 Skill。
                </p>
              ) : (
                <>
                  <div className="ss-upd-skills">
                    {result.skills.map((sk) => {
                      const canCheck = sk.status !== 'latest';
                      const tagLabel =
                        sk.status === 'latest'
                          ? '已是最新'
                          : sk.status === 'new'
                            ? '新增'
                            : sk.status === 'conflict'
                              ? '本地已改'
                              : '可更新';
                      return (
                        <label
                          key={sk.name}
                          className={'ss-upd-skill' + (sk.status === 'conflict' ? ' is-conflict' : '')}
                        >
                          <input
                            type="checkbox"
                            disabled={busy || !canCheck}
                            checked={Boolean(selectedSkills[sk.name])}
                            onChange={(e) =>
                              setSelectedSkills((prev) => ({ ...prev, [sk.name]: e.target.checked }))
                            }
                          />
                          <div className="ss-upd-skill-body">
                            <b>
                              <Sparkles size={13} />
                              {sk.title}
                              <span className={`ss-upd-tag is-${sk.status}`}>{tagLabel}</span>
                              <small>
                                {sk.name} · v{sk.version}
                              </small>
                            </b>
                            {sk.notes && <p>{sk.notes}</p>}
                            {sk.conflictReason && <p className="ss-upd-warn">{sk.conflictReason}</p>}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                  {result.skills.some((s) => s.status === 'conflict') && (
                    <label className="ss-upd-check">
                      <input
                        type="checkbox"
                        checked={allowConflict}
                        disabled={busy}
                        onChange={(e) => setAllowConflict(e.target.checked)}
                      />
                      <span>我确认允许覆盖勾选的「本地已改」Skill（覆盖前会自动备份到历史记录）</span>
                    </label>
                  )}
                  <div className="ss-upd-actions">
                    <button
                      type="button"
                      className="ss-btn ss-upd-primary"
                      disabled={busy || pickedCount === 0}
                      onClick={() => void applySelectedSkills()}
                    >
                      {applyingSkills ? <LoaderCircle size={15} className="ss-spin" /> : <Sparkles size={15} />}
                      {applyingSkills ? '正在热更新…' : `热更新选中的 Skill（${pickedCount}）`}
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
