import { changeProject } from '@renderer/components/ProjectControls';
import { Glyph } from '@renderer/components/Glyphs';
import { launchStudio } from '@renderer/components/StudioRail';
import { PanelLeft, Minimize, Maximize, MoreHorizontal } from 'lucide-react';
import { onSave, flushWriterFrame, flushSession } from '../save-session';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  ChevronRight,
  FileText,
  FolderCog,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  PanelRight,
  RefreshCw,
  Video,
} from 'lucide-react';
import { useStudioStore } from '@renderer/store/useStudioStore';
import type { DramaEngineStatus } from '@shared/types';
import { QuotaDashboardModal, type QuotaRingItem } from '@renderer/components/QuotaDashboardModal';

const BRIDGE_CHANNEL = 'zy-workbench-bridge';

interface WorkbenchUiState {
  view: string;
  phase: string;
  running: string;
  docsReadyCount: number;
  docsTotalCount: number;
  imagesCount: number;
  hasImageDoc: boolean;
  hasVideoDoc: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  writerLabel: string;
  quota: QuotaRingItem[];
}

/**
 * 商业化 Antigravity 风格「创作者工作台」：
 * - 极简唯一单行主导航栏：5 步流水线直达 + 右侧 5 项实用图标工具组（绝不多层套娃）
 * - 左下角内置实时额度条与向上速览卡，点击弹出工业仪表「模型额度看板」
 * - 工作台设置以居中毛玻璃大悬浮窗呈现，不破坏背后创作上下文
 */
export const WorkflowView: React.FC = () => {
  const {
    activeProjectName,
    themePreset,
    settings,
    setActiveProjectName,
    setActiveTab,
    bumpCanvasReload,
    refreshProjects,
    refreshSettings,
    pushToast,
  } = useStudioStore();

  const [engine, setEngine] = useState<DramaEngineStatus | null>(null);
  const [booting, setBooting] = useState(true);
  const [iframeReady, setIframeReady] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [quotaBoardOpen, setQuotaBoardOpen] = useState(false);
  const [quotaUpdatedAt, setQuotaUpdatedAt] = useState<number>(() => Date.now());
  const [quotaRefreshing, setQuotaRefreshing] = useState(false);
  const [quotaCalibrated, setQuotaCalibrated] = useState(true);
  const quotaRefreshStartRef = useRef<number>(0);
  const quotaRefreshEndTimerRef = useRef<number | null>(null);
  const pendingJumpRef = useRef<string | null>(null);
  const iframeReadyRef = useRef<boolean>(false);
  iframeReadyRef.current = iframeReady;

  const [wbState, setWbState] = useState<WorkbenchUiState>({
    view: 'chat',
    phase: '对话',
    running: '',
    docsReadyCount: 0,
    docsTotalCount: 5,
    imagesCount: 0,
    hasImageDoc: false,
    hasVideoDoc: false,
    leftCollapsed: false,
    rightCollapsed: false,
    writerLabel: '连接写作账号',
    quota: [],
  });

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialProjectRef = useRef<string>(activeProjectName || '');
  const initialThemeRef = useRef<string>(themePreset);
  const lastSentProjectRef = useRef<string>('');

  useEffect(
    () =>
      onSave('drafts', () =>
        iframeReady ? flushWriterFrame(iframeRef.current?.contentWindow) : Promise.resolve(true)
      ),
    [iframeReady]
  );
  const postToIframe = useCallback((payload: Record<string, unknown>) => {
    try {
      iframeRef.current?.contentWindow?.postMessage({ channel: BRIDGE_CHANNEL, ...payload }, '*');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const retire = (e: Event) => {
      const detail = (e as CustomEvent<{ from: string; to?: string }>).detail;
      if (lastSentProjectRef.current === detail.from) lastSentProjectRef.current = '';
      postToIframe({ type: 'retire-project', ...detail });
    };
    window.addEventListener('zs:retire-project', retire);
    return () => window.removeEventListener('zs:retire-project', retire);
  }, [postToIframe]);
  const activeFolder = useStudioStore((s) => s.projects.find((p) => p.name === s.activeProjectName)?.dirPath);
  const [focus, toggleFocus] = useState(false);
  const [more, setMore] = useState(false);
  const moreRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const reloadDesk = async () => {
    if (iframeReady && !(await flushWriterFrame(iframeRef.current?.contentWindow))) {
      pushToast('error', '草稿尚未保存，已取消刷新。');
      return;
    }
    lastSentProjectRef.current = '';
    initialProjectRef.current = useStudioStore.getState().activeProjectName || '';
    initialThemeRef.current = useStudioStore.getState().themePreset;
    setIframeReady(false);
    setReloadNonce((n) => n + 1);
  };
  useEffect(() => {
    if (iframeReady) postToIframe({ type: 'studio-focus', value: focus });
  }, [focus, iframeReady, postToIframe]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const s = useStudioStore.getState();
      if (
        s.activeTab !== 'workflow' ||
        e.isComposing ||
        document.querySelector('dialog[open],[aria-modal=true]')
      )
        return;
      if (e.key === 'F6') {
        e.preventDefault();
        toggleFocus((v) => !v);
      }
      if (e.key === 'Escape') {
        if (more) {
          setMore(false);
          moreRef.current?.focus();
        } else toggleFocus(false);
      }
    }
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Node &&
        !menuRef.current?.contains(e.target) &&
        !moreRef.current?.contains(e.target)
      )
        setMore(false);
    };
    const blur = () => setMore(false);
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', blur);
    if (more) menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', blur);
    };
  }, [more]);
  const loadEngineStatus = useCallback(async () => {
    setBooting(true);
    const res = await window.studio.dramaEngine.getStatus();
    if (res.ok && res.data) {
      setEngine(res.data);
    } else {
      setEngine({
        ready: false,
        port: 0,
        url: '',
        projectsDir: settings?.projectsDir || '',
        error: res.error || '内嵌创作者工作台引擎启动失败',
      });
    }
    setBooting(false);
  }, []);

  useEffect(() => {
    void loadEngineStatus();
    return () => {
      if (quotaRefreshEndTimerRef.current) {
        window.clearTimeout(quotaRefreshEndTimerRef.current);
      }
    };
  }, [loadEngineStatus]);

  // 监听来自内嵌创作者工作台的双向互通与实时状态同步
  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      const msg = e.data as {
        channel?: string;
        type?: string;
        projectName?: string;
        sync?: boolean;
        view?: string;
        tab?: string;
        reason?: string;
        action?: string;
        projectsDir?: string;
        phase?: string;
        running?: string;
        docsReadyCount?: number;
        docsTotalCount?: number;
        imagesCount?: number;
        hasImageDoc?: boolean;
        hasVideoDoc?: boolean;
        leftCollapsed?: boolean;
        rightCollapsed?: boolean;
        writerLabel?: string;
        quota?: QuotaRingItem[];
      };
      if (!msg || msg.channel !== BRIDGE_CHANNEL) return;

      if (
        (msg.type === 'ready' || msg.type === 'workbench-state') &&
        msg.projectName &&
        msg.projectName === sessionStorage.getItem('zs.import-story') &&
        useStudioStore.getState().activeProjectName === msg.projectName &&
        e.source === iframeRef.current?.contentWindow
      ) {
        sessionStorage.removeItem('zs.import-story');
        postToIframe({ type: 'open-blank-document', key: 'story', projectName: msg.projectName });
      }
      if (msg.type === 'toggle-studio-focus') {
        toggleFocus((v) => !v);
        return;
      }
      if (
        msg.type === 'manage-project' &&
        e.source === iframeRef.current?.contentWindow &&
        msg.projectName &&
        (msg.action === 'rename' || msg.action === 'trash' || msg.action === 'duplicate')
      ) {
        changeProject(msg.projectName, msg.action);
        return;
      }
      if (msg.type === 'studio-create') {
        launchStudio('drama');
        return;
      }
      if (msg.type === 'studio-keys') {
        launchStudio('shortcuts');
        return;
      }
      if (msg.type === 'studio-close-focus') {
        toggleFocus(false);
        return;
      }
      if (msg.type === 'ready') {
        setIframeReady(true);
        if (msg.projectName) {
          lastSentProjectRef.current = msg.projectName;
        }
        // 消费 Ctrl+K 首次跳转时排队的子模块目标，彻底杜绝首次竞态丢指令
        if (pendingJumpRef.current) {
          const queuedTarget = pendingJumpRef.current;
          pendingJumpRef.current = null;
          window.setTimeout(() => {
            postToIframe({ type: 'switch-view', target: queuedTarget });
          }, 120);
        }
        return;
      }

      if (msg.type === 'workbench-state') {
        if (msg.writerLabel) {
          window.dispatchEvent(
            new CustomEvent('zy:writer-label-updated', { detail: { label: msg.writerLabel } })
          );
        }
        if (Array.isArray(msg.quota) && msg.quota.length > 0) {
          setQuotaUpdatedAt(Date.now());
          setQuotaCalibrated(true);
          if (quotaRefreshStartRef.current > 0) {
            const elapsed = Date.now() - quotaRefreshStartRef.current;
            const remain = Math.max(0, 720 - elapsed);
            if (quotaRefreshEndTimerRef.current) {
              window.clearTimeout(quotaRefreshEndTimerRef.current);
            }
            quotaRefreshEndTimerRef.current = window.setTimeout(() => {
              quotaRefreshStartRef.current = 0;
              quotaRefreshEndTimerRef.current = null;
              setQuotaRefreshing(false);
            }, remain);
          }
        }
        setWbState((prev) => ({
          view: msg.view || prev.view,
          phase: msg.phase || prev.phase,
          running: msg.running ?? '',
          docsReadyCount: typeof msg.docsReadyCount === 'number' ? msg.docsReadyCount : prev.docsReadyCount,
          docsTotalCount: typeof msg.docsTotalCount === 'number' ? msg.docsTotalCount : prev.docsTotalCount,
          imagesCount: typeof msg.imagesCount === 'number' ? msg.imagesCount : prev.imagesCount,
          hasImageDoc: typeof msg.hasImageDoc === 'boolean' ? msg.hasImageDoc : prev.hasImageDoc,
          hasVideoDoc: typeof msg.hasVideoDoc === 'boolean' ? msg.hasVideoDoc : prev.hasVideoDoc,
          leftCollapsed: typeof msg.leftCollapsed === 'boolean' ? msg.leftCollapsed : prev.leftCollapsed,
          rightCollapsed: typeof msg.rightCollapsed === 'boolean' ? msg.rightCollapsed : prev.rightCollapsed,
          writerLabel: msg.writerLabel || prev.writerLabel,
          quota: Array.isArray(msg.quota) ? msg.quota : prev.quota,
        }));
        return;
      }

      if (msg.type === 'open-quota-board') {
        setQuotaBoardOpen(true);
        return;
      }

      if (msg.type === 'shortcut-forward' && msg.action) {
        window.dispatchEvent(new CustomEvent('zy:shortcut-forward', { detail: { action: msg.action } }));
        return;
      }

      if (msg.type === 'open-unified-settings') {
        window.dispatchEvent(
          new CustomEvent('zy:open-unified-settings', {
            detail: { tab: msg.tab || 'general', reason: msg.reason || '' },
          })
        );
        return;
      }

      if (msg.type === 'active-project' && msg.projectName) {
        lastSentProjectRef.current = msg.projectName;
        setActiveProjectName(msg.projectName);
        return;
      }

      if (msg.type === 'projects-changed') {
        void refreshProjects();
        return;
      }

      if (msg.type === 'open-command-palette') {
        window.dispatchEvent(new CustomEvent('zy:open-command-palette'));
        return;
      }

      if (msg.type === 'open-canvas') {
        const targetProj = msg.projectName || activeProjectName;
        if (targetProj) {
          if (!(await flushSession('canvas'))) {
            pushToast('error', '画布修改还未保存，请检查项目目录。');
            return;
          }
          setActiveProjectName(targetProj);
          if (msg.sync) {
            const r = await window.studio.canvas.syncFromDocs(targetProj);
            if (r.ok && r.data) {
              bumpCanvasReload();
              pushToast(
                'success',
                `已自动将「${targetProj}」同步至无限画布（${r.data.nodes.length} 个节点）`
              );
            }
          }
        }
        setActiveTab('canvas');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeProjectName, bumpCanvasReload, pushToast, refreshProjects, setActiveProjectName, setActiveTab]);

  // 外部首页/项目页/画布切换项目时，同步内嵌工作台
  useEffect(() => {
    if (!iframeReady || !activeProjectName) return;
    if (lastSentProjectRef.current === activeProjectName) return;
    lastSentProjectRef.current = activeProjectName;
    postToIframe({ type: 'open-project', projectName: activeProjectName });
  }, [activeProjectName, iframeReady, postToIframe]);

  // 外部切换商业配色主题时，零刷新秒级热同步至内嵌创作者工作台
  useEffect(() => {
    postToIframe({ type: 'set-theme', theme: themePreset });
  }, [themePreset, iframeReady, postToIframe]);

  // 响应顶部商业栏 / 全局指令舱的子模块跳转、目录变更以及统一设置悬浮窗关闭同步
  useEffect(() => {
    const onJump = (e: Event) => {
      const sub = (e as CustomEvent<{ sub?: string }>).detail?.sub;
      if (!sub) return;
      const targetMap: Record<string, string> = {
        chat: 'chat',
        docs: 'doc',
        images: 'images',
        videos: 'video',
        voices: 'voices',
        viral: 'viral',
        accept: 'accept',
      };
      const target = targetMap[sub];
      if (!target) return;
      if (!iframeReadyRef.current) {
        pendingJumpRef.current = target;
        return;
      }
      postToIframe({ type: 'switch-view', target });
    };
    const onDirChanged = (e: Event) => {
      const nextDir = (e as CustomEvent<{ projectsDir?: string }>).detail?.projectsDir;
      if (nextDir) {
        setEngine((prev) => (prev ? { ...prev, projectsDir: nextDir } : prev));
        initialProjectRef.current = '';
        lastSentProjectRef.current = '';
        postToIframe({ type: 'refresh-projects' });
        window.setTimeout(() => postToIframe({ type: 'refresh-projects' }), 450);
      }
    };
    const onUnifiedSettingsClosed = () => {
      postToIframe({ type: 'sync-settings-state' });
    };
    window.addEventListener('zy:workbench-jump', onJump);
    window.addEventListener('zy:projects-dir-changed', onDirChanged);
    window.addEventListener('zy:unified-settings-closed', onUnifiedSettingsClosed);
    return () => {
      window.removeEventListener('zy:workbench-jump', onJump);
      window.removeEventListener('zy:projects-dir-changed', onDirChanged);
      window.removeEventListener('zy:unified-settings-closed', onUnifiedSettingsClosed);
    };
  }, [postToIframe]);

  const syncing = useRef(false);
  const handleOpenCanvasWithAutoSync = async () => {
    if (syncing.current) return;
    syncing.current = true;
    const selected = activeProjectName;
    try {
      if (!(await flushSession('canvas'))) {
        pushToast('error', '画布修改还未保存，已暂停同步。');
        return;
      }
      if (selected && wbState.docsReadyCount > 0) {
        const res = await window.studio.canvas.syncFromDocs(selected);
        if (useStudioStore.getState().activeProjectName !== selected) return;
        if (res.ok && res.data) {
          bumpCanvasReload();
          if (res.data.nodes.some((n) => n.data.syncConflict))
            pushToast('info', '已保留手工修改，点击画布上的「核对差异」查看。');
        } else pushToast('error', res.error || '同步未完成，请检查文档编号。');
      }
      if (useStudioStore.getState().activeProjectName === selected) setActiveTab('canvas');
    } finally {
      syncing.current = false;
    }
  };

  const handleRefreshQuota = () => {
    if (quotaRefreshEndTimerRef.current) {
      window.clearTimeout(quotaRefreshEndTimerRef.current);
      quotaRefreshEndTimerRef.current = null;
    }
    quotaRefreshStartRef.current = Date.now();
    setQuotaCalibrated(false);
    setQuotaRefreshing(true);
    postToIframe({ type: 'refresh-quota' });
    // 超时兜底：若超过 2.5s 仍未收到有效额度回传，只结束扫描态、绝不伪造「已校准」绿标
    quotaRefreshEndTimerRef.current = window.setTimeout(() => {
      quotaRefreshStartRef.current = 0;
      quotaRefreshEndTimerRef.current = null;
      setQuotaRefreshing(false);
    }, 2500);
  };

  const handleChangeProjectsDir = async () => {
    const picked = await window.studio.system.pickFolder('选择大项目存储根目录');
    if (!picked.ok || !picked.data) return;
    const nextDir = picked.data;
    const upd = await window.studio.settings.update({ projectsDir: nextDir });
    if (!upd.ok) {
      pushToast('error', upd.error || '更新项目存储目录失败');
      return;
    }
    await Promise.all([refreshSettings(), refreshProjects()]);
    setEngine((prev) => (prev ? { ...prev, projectsDir: nextDir } : prev));
    initialProjectRef.current = '';
    lastSentProjectRef.current = '';
    postToIframe({ type: 'refresh-projects' });
    window.setTimeout(() => postToIframe({ type: 'refresh-projects' }), 450);
    pushToast('success', `项目库目录已切换至：${nextDir}`);
  };

  const handleSwitchView = (target: 'chat' | 'doc' | 'images' | 'video') => {
    postToIframe({ type: 'switch-view', target });
  };

  const iframeSrc =
    engine?.ready && engine.url
      ? `${engine.url}/?embed=studio&theme=${encodeURIComponent(initialThemeRef.current)}${
          initialProjectRef.current ? `&project=${encodeURIComponent(initialProjectRef.current)}` : ''
        }&v=${reloadNonce}`
      : '';

  return (
    <div className="zs-workflow flex h-full w-full flex-col overflow-hidden bg-white">
      {/* 极简唯一单行工作台主导航栏：左侧 5 步创作流水线（绝不产生莫名滚动条） + 右侧精简图标组 */}
      {engine?.ready && (
        <header className="zs-steps">
          <button
            type="button"
            className="zs-tool zs-project-rail"
            aria-label="切换项目栏"
            aria-pressed={!wbState.leftCollapsed && !focus}
            title={focus ? '退出专注模式并显示项目' : wbState.leftCollapsed ? '展开项目栏' : '隐藏项目栏'}
            onClick={() => {
              if (focus) toggleFocus(false);
              postToIframe({ type: 'toggle-left-sidebar', collapsed: !focus && !wbState.leftCollapsed });
            }}
          >
            <PanelLeft size={17} />
          </button>
          <span className="zs-step-divider" />
          <nav aria-label="创作流程">
            {(
              [
                { id: 'chat', icon: 'writer', label: '创作对话' },
                {
                  id: 'doc',
                  icon: 'script',
                  label: '创作文档',
                  badge:
                    wbState.docsReadyCount > 0 ? wbState.docsReadyCount + '/' + wbState.docsTotalCount : '',
                  hint: !wbState.docsReadyCount ? '直接写剧本或粘贴已有文稿' : '',
                },
                {
                  id: 'images',
                  icon: 'assets',
                  label: '图像资产',
                  badge: wbState.imagesCount ? String(wbState.imagesCount) : '',
                  hint: wbState.imagesCount === 0 && !wbState.hasImageDoc ? '从图片提示词开始' : '',
                },
                {
                  id: 'video',
                  icon: 'shots',
                  label: '视频分镜',
                  hint: !wbState.hasVideoDoc ? '从视频提示词开始' : '',
                },
                { id: 'canvas', icon: 'canvas', label: '无限画布' },
              ] as const
            ).map((tab, index) => {
              const current =
                tab.id === wbState.view ||
                (tab.id === 'images' && ['assets', 'voices'].includes(wbState.view));
              const tip = ('hint' in tab && tab.hint) || '';
              return (
                <React.Fragment key={tab.id}>
                  {index > 0 && <ChevronRight className="zs-sequence" size={13} />}
                  <button
                    className="zs-step"
                    data-step={tab.id}
                    aria-current={current ? 'step' : undefined}
                    title={tab.label + (tip ? '　·　' + tip : '')}
                    disabled={!iframeReady}
                    onClick={() => {
                      if (tab.id === 'canvas') void handleOpenCanvasWithAutoSync();
                      else if (tip && tab.id !== 'doc')
                        postToIframe({
                          type: 'open-blank-document',
                          key: tab.id === 'images' ? 'image' : 'video',
                        });
                      else if (!current) handleSwitchView(tab.id);
                    }}
                  >
                    <Glyph name={tab.icon} size={18} lit={current} />
                    <span>{tab.label}</span>
                    {'badge' in tab && tab.badge ? <small>{tab.badge}</small> : null}
                  </button>
                </React.Fragment>
              );
            })}
          </nav>
          <div className="zs-tools">
            {wbState.running && (
              <span className="zs-work-status">
                <i />
                创作中
              </span>
            )}
            <button
              type="button"
              className="zs-tool"
              aria-label="专注模式"
              aria-pressed={focus}
              title={(focus ? '退出' : '进入') + '专注模式　F6'}
              onClick={() => toggleFocus(!focus)}
            >
              {focus ? <Minimize size={16} /> : <Maximize size={16} />}
            </button>
            <button
              className="zs-tool"
              title="工作台选项"
              aria-label="工作台选项"
              aria-expanded={more}
              onClick={() => setMore(!more)}
              ref={moreRef}
            >
              <MoreHorizontal size={18} />
            </button>
            {more && (
              <div
                role="menu"
                className="zs-menu zs-wb-menu"
                ref={menuRef}
                aria-label="工作台选项"
                onClick={() => setMore(false)}
              >
                <button
                  role="menuitem"
                  title={activeFolder}
                  disabled={!activeFolder}
                  onClick={() => activeFolder && void window.studio.system.openFolder(activeFolder)}
                >
                  <FolderOpen size={15} />
                  打开本项目文件夹
                </button>
                <button
                  role="menuitem"
                  disabled={!engine?.projectsDir}
                  onClick={() =>
                    engine?.projectsDir && void window.studio.system.openFolder(engine.projectsDir)
                  }
                >
                  <Glyph name="projects" size={15} />
                  打开项目库目录
                </button>
                <button role="menuitem" onClick={() => void handleChangeProjectsDir()}>
                  <FolderCog size={15} />
                  更改项目库位置
                </button>
                <hr />
                <button role="menuitem" onClick={() => void reloadDesk()}>
                  <RefreshCw size={15} />
                  刷新工作台
                </button>
                <button role="menuitem" onClick={() => launchStudio('shortcuts')}>
                  <Glyph name="keyboard" size={16} />
                  快捷键<kbd>Ctrl /</kbd>
                </button>
              </div>
            )}
            {wbState.view === 'chat' && (
              <>
                <span className="zs-step-divider" />
                <button
                  type="button"
                  disabled={!iframeReady}
                  className="zs-tool"
                  title={
                    focus
                      ? '退出专注模式并显示进度'
                      : wbState.rightCollapsed
                        ? '展开制作进度'
                        : '隐藏制作进度'
                  }
                  aria-label="切换制作进度"
                  aria-pressed={!wbState.rightCollapsed && !focus}
                  onClick={() => {
                    if (focus) toggleFocus(false);
                    postToIframe({
                      type: 'toggle-right-sidebar',
                      collapsed: !focus && !wbState.rightCollapsed,
                    });
                  }}
                >
                  <PanelRight size={17} />
                </button>
              </>
            )}
          </div>
        </header>
      )}

      {/* 主舞台：承载已按 Antigravity 商业质感全面重塑的创作者工作台 */}
      <div className="relative min-h-0 flex-1 overflow-hidden bg-white">
        {booting ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 text-xs text-[#64748b]">
            <Loader2 className="h-6 w-6 animate-spin text-[#2563eb]" />
            <div>正在打开工作台…</div>
          </div>
        ) : !engine?.ready ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <AlertCircle className="h-8 w-8 text-rose-500" />
            <div className="text-sm font-semibold text-[#0f172a]">创作者工作台引擎未能就绪</div>
            <p className="max-w-md text-xs leading-5 text-[#64748b]">
              {engine?.error || '请检查内置 drama-workbench-engine 资源是否完整'}
            </p>
            <button
              type="button"
              onClick={() => void loadEngineStatus()}
              className="rounded-xl bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2563eb]"
            >
              重新启动引擎
            </button>
          </div>
        ) : (
          <>
            {!iframeReady && (
              <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/95 text-xs text-[#6b7280]">
                <Loader2 className="h-5 w-5 animate-spin text-[#2563eb]" />
                <span>正在载入项目与 22 套创作技能…</span>
              </div>
            )}
            <iframe
              key={reloadNonce}
              ref={iframeRef}
              src={iframeSrc}
              title="创作者工作台"
              onLoad={() => {
                window.setTimeout(() => setIframeReady(true), 1200);
              }}
              className="h-full w-full border-0 bg-white"
            />
          </>
        )}
      </div>

      {/* 模型额度看板 */}
      <QuotaDashboardModal
        open={quotaBoardOpen}
        items={wbState.quota}
        writerLabel={wbState.writerLabel}
        updatedAt={quotaUpdatedAt}
        refreshing={quotaRefreshing}
        calibrated={quotaCalibrated}
        onRefresh={handleRefreshQuota}
        onClose={() => setQuotaBoardOpen(false)}
      />
    </div>
  );
};
