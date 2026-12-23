import { ProjectControls } from './components/ProjectControls';
import { flushSession } from './save-session';
import { WritingAccounts } from './components/WritingAccounts';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Home,
  FolderKanban,
  Clapperboard,
  BookOpen,
  Settings,
  Workflow,
  Boxes,
  X,
  ArrowRight,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import { BRAND } from '@shared/brand';
import type { WindowStateSnapshot } from '@shared/types';
import { useStudioStore, NavTab } from '@renderer/store/useStudioStore';
import { HomeView } from '@renderer/views/HomeView';
import { ProjectsView } from '@renderer/views/ProjectsView';
import { WorkflowView } from '@renderer/views/WorkflowView';
import { lazy, Suspense } from 'react';
const CanvasView = lazy(() => import('@renderer/views/CanvasView').then((m) => ({ default: m.CanvasView })));
import { SkillsView } from '@renderer/views/SkillsView';
import { ResizeDivider, readStoredNumber } from '@renderer/components/ResizeDivider';
import { InputContextMenu } from '@renderer/components/InputContextMenu';
import { AppTitleBar } from '@renderer/components/AppTitleBar';
import { CommandPaletteModal, type WorkbenchSubTarget } from '@renderer/components/CommandPaletteModal';
import { UnifiedSettingsModal, type UnifiedSettingsTab } from '@renderer/components/UnifiedSettingsModal';
import { StudioDialogHost } from '@renderer/components/StudioDialogModal';
import { StudioErrorBoundary } from '@renderer/components/StudioErrorBoundary';

import { StudioRail, launchStudio, useViewPref } from './components/StudioRail';
import { StudioLaunch } from './components/StudioLaunch';

export const App: React.FC = () => {
  const {
    activeTab,
    activeProjectName,

    systemInfo,
    settings,
    skills,
    loading,
    toasts,
    setActiveTab,

    pushToast,
    dismissToast,
    bootstrap,
    refreshSettings,
    refreshProjects,
  } = useStudioStore();

  // 仅在首页默认展开左侧导航栏，切换到其他任意页面自动默认为收起状态（用户仍可随时手动展开/收起）
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(activeTab !== 'home');
  // 保活「创作者工作台」与「无限画布」：在不同页面间来回切换时，项目、画布视口位置、缩放与流式对话 100% 保持原样不重置
  const [workflowMounted, setWorkflowMounted] = useState<boolean>(activeTab === 'workflow');
  const [canvasMounted, setCanvasMounted] = useState<boolean>(activeTab === 'canvas');
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    readStoredNumber('zy_ui_sidebar_w', 214, 180, 320)
  );
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<UnifiedSettingsTab>('general');
  const [settingsInitialReason, setSettingsInitialReason] = useState<string>('');
  const [liveWriterLabel, setLiveWriterLabel] = useState<string>('');
  const [windowState, setWindowState] = useState<WindowStateSnapshot>({
    maximized: false,
    fullscreen: false,
    focused: true,
    alwaysOnTop: false,
    zoomFactor: 1,
  });

  useEffect(() => {
    bootstrap();
    return window.studio.window.beforeLeave(() => flushSession());
  }, [bootstrap]);

  // 配置了更新源且开启自动检查时，启动后静默检查一次（只提醒，不打断当前创作）
  useEffect(() => {
    if (!settings || settings.updateSourceMode === 'none' || settings.updateAutoCheck === false) return;
    const timer = window.setTimeout(() => {
      void window.studio.updates.check().then((res) => {
        if (!res.ok || !res.data) return;
        const hasApp = Boolean(res.data.app?.hasUpdate);
        const skillCount = res.data.skills.filter((s) => s.status === 'update' || s.status === 'new').length;
        if (hasApp || skillCount > 0) {
          useStudioStore
            .getState()
            .pushToast(
              'info',
              res.data.message
                ? `${res.data.message}（可前往「设置 → 软件更新」查看）`
                : '检测到可用更新（可前往「设置 → 软件更新」查看）'
            );
        }
      });
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [settings?.updateSourceMode, settings?.updateAutoCheck, settings?.updateSourcePath, settings?.updateSourceUrl]);

  // 订阅 Electron 主进程窗口状态（最大化、全屏、聚焦态、置顶、缩放）
  useEffect(() => {
    let active = true;
    void window.studio.window.getState().then((res) => {
      if (active && res.ok && res.data) {
        setWindowState(res.data);
      }
    });
    const unsubscribe = window.studio.window.onStateChange((next) => {
      setWindowState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const openUnifiedSettings = useCallback((tab: UnifiedSettingsTab = 'general', reason = '') => {
    setSettingsInitialTab(tab);
    setSettingsInitialReason(reason);
    setSettingsModalOpen(true);
  }, []);

  useEffect(() => {
    if (activeTab === 'settings') {
      openUnifiedSettings('general');
      setActiveTab('home');
      return;
    }
    setSidebarCollapsed(['workflow', 'canvas', 'director'].includes(activeTab));
    if (activeTab === 'workflow') {
      setWorkflowMounted(true);
    }
    if (activeTab === 'canvas') {
      setCanvasMounted(true);
    }
  }, [activeTab, openUnifiedSettings, setActiveTab]);

  // 响应来自创作者工作台左下角账户卡、引擎内部及实时写作模型标签同步
  useEffect(() => {
    const onOpenUnified = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: UnifiedSettingsTab; reason?: string }>).detail;
      openUnifiedSettings(detail?.tab || 'general', detail?.reason || '');
    };
    const onWriterUpdated = (e: Event) => {
      const label = (e as CustomEvent<{ label?: string }>).detail?.label;
      if (label) setLiveWriterLabel(label);
    };
    window.addEventListener('zy:open-unified-settings', onOpenUnified);
    window.addEventListener('zy:writer-label-updated', onWriterUpdated);
    return () => {
      window.removeEventListener('zy:open-unified-settings', onOpenUnified);
      window.removeEventListener('zy:writer-label-updated', onWriterUpdated);
    };
  }, [openUnifiedSettings]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const handleSetZoom = useCallback((factor: number) => {
    const clamped = Math.min(1.5, Math.max(0.75, Number(factor) || 1));
    void window.studio.window.setZoomFactor(clamped).then((res) => {
      if (res.ok && res.data) {
        setWindowState(res.data);
      }
    });
  }, []);

  const handleOpenProjectsDir = useCallback(() => {
    const target = settings?.projectsDir || systemInfo?.projectsDir;
    if (target) {
      void window.studio.system.openFolder(target);
    }
  }, [settings?.projectsDir, systemInfo?.projectsDir]);

  const handleChangeProjectsDir = useCallback(async () => {
    const picked = await window.studio.system.pickFolder('选择大项目存储根目录');
    if (!picked.ok || !picked.data) return;
    const nextDir = picked.data;
    const upd = await window.studio.settings.update({ projectsDir: nextDir });
    if (!upd.ok) {
      pushToast('error', upd.error || '更新项目存储目录失败');
      return;
    }
    await Promise.all([refreshSettings(), refreshProjects()]);
    window.dispatchEvent(new CustomEvent('zy:projects-dir-changed', { detail: { projectsDir: nextDir } }));
    pushToast('success', `大项目文件夹已更改为：${nextDir}`);
  }, [pushToast, refreshProjects, refreshSettings]);

  const handleJumpWorkbenchSub = useCallback(
    (sub: WorkbenchSubTarget) => {
      setWorkflowMounted(true);
      setActiveTab('workflow');
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('zy:workbench-jump', { detail: { sub } }));
      }, 60);
    },
    [setActiveTab]
  );

  // 全局商业快捷键系统（Ctrl+K 指令舱 / Ctrl+B 侧栏 / Ctrl+, 设置 / F11 全屏 / Ctrl+R 重载 / Ctrl+缩放）
  useEffect(() => {
    const execAction = (action: string) => {
      if (action === 'settings') {
        if (settingsModalOpen) {
          window.dispatchEvent(new Event('zy:close-unified-settings'));
        } else {
          openUnifiedSettings('general');
        }
      } else if (action === 'toggle-sidebar') {
        toggleSidebar();
      } else if (action === 'fullscreen') {
        void window.studio.window.toggleFullscreen();
      } else if (action === 'zoom-in') {
        handleSetZoom(Number(((windowState.zoomFactor || 1) + 0.1).toFixed(2)));
      } else if (action === 'zoom-out') {
        handleSetZoom(Number(((windowState.zoomFactor || 1) - 0.1).toFixed(2)));
      } else if (action === 'zoom-reset') {
        handleSetZoom(1);
      } else if (action === 'reload') {
        void window.studio.window.reload();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === 'n' || e.key === '/')) {
        e.preventDefault();
        if (!commandPaletteOpen && !settingsModalOpen) launchStudio(e.key === '/' ? 'shortcuts' : 'drama');
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (mod && key === 'b') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          toggleSidebar();
        }
        return;
      }
      if (mod && e.key === ',') {
        e.preventDefault();
        execAction('settings');
        return;
      }
      if (e.key === 'F11') {
        e.preventDefault();
        void window.studio.window.toggleFullscreen();
        return;
      }
      if (mod && key === 'r' && !e.shiftKey) {
        e.preventDefault();
        void window.studio.window.reload();
        return;
      }
      // 画布激活态下 Ctrl+= / - / 0 专控画布视口缩放与居中，避免与整窗缩放打架
      if (activeTab !== 'canvas') {
        if (mod && (e.key === '=' || e.key === '+')) {
          e.preventDefault();
          execAction('zoom-in');
          return;
        }
        if (mod && e.key === '-') {
          e.preventDefault();
          execAction('zoom-out');
          return;
        }
        if (mod && e.key === '0') {
          e.preventDefault();
          execAction('zoom-reset');
        }
      }
    };

    const onOpenPaletteEvt = () => setCommandPaletteOpen((v) => !v);
    const onShortcutForward = (e: Event) => {
      const action = (e as CustomEvent<{ action?: string }>).detail?.action;
      if (action) execAction(action);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('zy:open-command-palette', onOpenPaletteEvt);
    window.addEventListener('zy:shortcut-forward', onShortcutForward);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('zy:open-command-palette', onOpenPaletteEvt);
      window.removeEventListener('zy:shortcut-forward', onShortcutForward);
    };
  }, [
    activeTab,
    handleSetZoom,
    openUnifiedSettings,
    settingsModalOpen,
    toggleSidebar,
    windowState.zoomFactor,
  ]);

  const handleResizeSidebar = (w: number) => {
    setSidebarWidth(w);
    try {
      window.localStorage.setItem('zy_ui_sidebar_w', String(w));
    } catch {
      // ignore
    }
  };

  const brainLabel =
    liveWriterLabel ||
    (settings?.activeBrainMode === 'official_relay'
      ? '官方预置中转站'
      : settings?.activeBrainMode === 'custom_api'
        ? '自定义中转 API'
        : settings?.writerChoice === 'codex'
          ? 'ChatGPT'
          : settings?.writerChoice === 'agy'
            ? 'Gemini'
            : '连接写作账号');

  // 始终保留可自由收起/调宽的最左侧全局导航栏（包括在独立画布中，随时可一键收起）
  const showSidebar = true;
  const projects = useStudioStore((s) => s.projects);
  const [order, storeOrder] = useViewPref<string[]>('last-opened', []);
  useEffect(() => {
    let p = projects.find((a) => a.name === activeProjectName);
    if (!p || !['workflow', 'canvas'].includes(activeTab) || p.meta.id === order[0]) return;
    storeOrder([p.meta.id, ...order.filter((x) => x !== p.meta.id)].slice(0, 100));
  }, [activeProjectName, activeTab, projects]);

  return (
    <div
      className={`flex h-screen flex-col overflow-hidden bg-[#f5f6f8] text-[#0f172a] ${
        windowState.maximized || windowState.fullscreen ? '' : 'ring-1 ring-inset ring-[#d5dce8]'
      }`}
    >
      {/* 商业定制 38px 三段式无边框顶部标题栏 */}
      <StudioLaunch />
      <AppTitleBar
        windowState={windowState}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenSettings={() => openUnifiedSettings('general')}
        onNewProject={() => launchStudio('drama')}
        onOpenProjectsDir={handleOpenProjectsDir}
        onChangeProjectsDir={() => void handleChangeProjectsDir()}
        onSetZoom={handleSetZoom}
      />

      {/* 下方主工作区（独立低层叠上下文 z-0，确保永远不会盖住顶部标题栏下拉菜单） */}
      <div className="relative z-0 flex min-h-0 flex-1 overflow-hidden">
        {/* 最左侧全局导航栏：支持一键收起成极窄图标条，展开时可拖拽右边缘自由调宽 */}
        {showSidebar && (
          <>
            <StudioRail
              collapsed={sidebarCollapsed}
              width={sidebarWidth}
              toggle={toggleSidebar}
              writer={brainLabel}
              settingsOpen={settingsModalOpen}
              settings={() =>
                settingsModalOpen ? setSettingsModalOpen(false) : openUnifiedSettings('general')
              }
            />

            {!sidebarCollapsed ? (
              <ResizeDivider
                side="left"
                currentWidth={sidebarWidth}
                minWidth={180}
                maxWidth={320}
                defaultWidth={214}
                onResize={handleResizeSidebar}
              />
            ) : (
              <div className="w-px shrink-0 bg-[#e2e6ee]" />
            )}
          </>
        )}

        {/* 主内容舞台（创作者工作台与无限画布双常驻保活，加装商业级错误边界绝不白屏） */}
        <main className="relative min-w-0 flex-1 overflow-hidden">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-[#64748b]">
              正在加载工作台与内置创作技能…
            </div>
          ) : (
            <StudioErrorBoundary scopeLabel="创作主工作区">
              {workflowMounted && (
                <div className={activeTab === 'workflow' ? 'h-full w-full' : 'hidden'}>
                  <StudioErrorBoundary scopeLabel="创作者工作台">
                    <WorkflowView />
                  </StudioErrorBoundary>
                </div>
              )}
              {canvasMounted && (
                <div className={activeTab === 'canvas' ? 'h-full w-full' : 'hidden'}>
                  <StudioErrorBoundary scopeLabel="无限画布">
                    <Suspense
                      fallback={
                        <div className="h-full grid place-items-center text-sm opacity-70">正在准备画布…</div>
                      }
                    >
                      <CanvasView />
                    </Suspense>
                  </StudioErrorBoundary>
                </div>
              )}
              {activeTab === 'home' && <HomeView writer={brainLabel} />}
              {activeTab === 'projects' && <ProjectsView />}
              {activeTab === 'skills' && <SkillsView />}
            </StudioErrorBoundary>
          )}
        </main>
      </div>

      {/* 全软件唯一商业级「设置中心」居中毛玻璃大悬浮窗（不打断背后画布与工作台） */}
      <WritingAccounts />
      <UnifiedSettingsModal
        open={settingsModalOpen}
        initialTab={settingsInitialTab}
        initialReason={settingsInitialReason}
        onClose={() => setSettingsModalOpen(false)}
      />

      {/* 智影全局指令舱（Ctrl+K） */}
      <CommandPaletteModal
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        windowState={windowState}
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        onOpenSettings={() => openUnifiedSettings('general')}
        onOpenProjectsDir={handleOpenProjectsDir}
        onChangeProjectsDir={() => void handleChangeProjectsDir()}
        onSetZoom={handleSetZoom}
        onJumpWorkbenchSub={handleJumpWorkbenchSub}
      />

      <ProjectControls />

      {/* Global Toasts（底部居中实底毛玻璃胶囊，绝不遮挡侧栏文字） */}
      <div
        aria-live="polite"
        aria-relevant="additions"
        className="zs-toasts pointer-events-none fixed bottom-[24px] left-1/2 z-[130] flex -translate-x-1/2 flex-col items-center gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            data-level={t.kind}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto flex items-center gap-2.5 rounded-full border bg-white/98 px-4 py-2 text-xs font-medium text-[#0f172a] shadow-[0_14px_34px_-8px_rgba(15,23,42,0.32)] backdrop-blur-md ${
              t.kind === 'error'
                ? 'border-rose-200'
                : t.kind === 'success'
                  ? 'border-emerald-200'
                  : 'border-[#dce3ee]'
            }`}
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                t.kind === 'error' ? 'bg-rose-500' : t.kind === 'success' ? 'bg-emerald-500' : 'bg-[#2563eb]'
              }`}
            />
            <span>{t.message}</span>
            <button
              aria-label="关闭通知"
              title="关闭通知"
              onClick={() => dismissToast(t.id)}
              className="text-[#64748b] transition hover:text-[#0f172a]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      {/* 全局商业级确认/输入弹层宿主（替代原生 confirm/prompt） */}
      <StudioDialogHost />
      {/* 全局 LibTV 风格输入框右键菜单（复制/剪切/粘贴/全选） */}
      <InputContextMenu />
    </div>
  );
};
