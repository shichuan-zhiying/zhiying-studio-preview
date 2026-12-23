import React, { useEffect, useState } from 'react';
import {
  Search,
  Pin,
  Settings,
  FolderOpen,
  FolderCog,
  FolderPlus,
  PanelLeft,
  Maximize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  RefreshCw,
  LogOut,
  Check,
  Home,
  FolderKanban,
  Boxes,
  Clapperboard,
  BookOpen,
  Compass,
  Sparkles,
  Copy,
  Palette,
} from 'lucide-react';
import { BRAND } from '@shared/brand';
import { THEME_PRESETS, getThemeMeta, resolveThemePreset } from '@shared/theme';
import { Mark, Glyph } from './Glyphs';
import type { WindowStateSnapshot } from '@shared/types';
import { useStudioStore, type NavTab } from '@renderer/store/useStudioStore';

export type TitleBarMenuKey = 'file' | 'view' | 'window' | 'about' | null;

interface AppTitleBarProps {
  windowState: WindowStateSnapshot;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenCommandPalette: () => void;
  onOpenSettings: () => void;
  onNewProject: () => void;
  onOpenProjectsDir: () => void;
  onChangeProjectsDir: () => void;
  onSetZoom: (factor: number) => void;
}

const TAB_META: Record<NavTab, { label: string; icon: React.FC<{ className?: string }> }> = {
  home: { label: '工作台首页', icon: Home },
  projects: { label: '项目库', icon: FolderKanban },
  canvas: { label: '无限画布', icon: Boxes },
  workflow: { label: '创作者工作台', icon: Clapperboard },
  director: { label: '3D 导演台', icon: Compass },
  skills: { label: '创作技能', icon: BookOpen },
  settings: { label: '系统设置', icon: Settings },
};

interface MenuActionItem {
  id: string;
  label: string;
  shortcut?: string;
  icon?: React.FC<{ className?: string }>;
  checked?: boolean;
  danger?: boolean;
  divider?: boolean;
  onClick?: () => void;
}

export const AppTitleBar: React.FC<AppTitleBarProps> = ({
  windowState,
  sidebarCollapsed,
  onToggleSidebar,
  onOpenCommandPalette,
  onOpenSettings,
  onNewProject,
  onOpenProjectsDir,
  onChangeProjectsDir,
  onSetZoom,
}) => {
  const { activeTab, activeProjectName, themePreset, setThemePreset, settings, systemInfo, pushToast } =
    useStudioStore();
  const [openMenu, setOpenMenu] = useState<TitleBarMenuKey>(null);
  const dark = getThemeMeta(themePreset).isDark;
  const swapTheme = () => {
    try {
      localStorage.setItem(dark ? 'zs.dark' : 'zs.light', themePreset);
      const stored = localStorage.getItem(dark ? 'zs.light' : 'zs.dark');
      const choice = resolveThemePreset(stored);
      void setThemePreset(
        stored && getThemeMeta(choice).isDark !== dark ? choice : dark ? 'warm_light' : 'studio_dark',
        { silent: true }
      );
    } catch {
      void setThemePreset(dark ? 'warm_light' : 'studio_dark', { silent: true });
    }
  };

  useEffect(() => {
    if (!openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openMenu]);

  const currentTabMeta = TAB_META[activeTab] || TAB_META.home;
  const CurrentTabIcon = currentTabMeta.icon;
  const zoomPercent = Math.round((windowState.zoomFactor || 1) * 100);
  const focused = windowState.focused;

  const runAndClose = (fn: () => void) => {
    setOpenMenu(null);
    fn();
  };

  const fileItems: MenuActionItem[] = [
    {
      id: 'new-project',
      label: '新建创作项目',
      icon: FolderPlus,
      onClick: () => runAndClose(onNewProject),
    },
    {
      id: 'quick-switch',
      label: '全局指令 / 切换项目',
      shortcut: 'Ctrl+K',
      icon: Search,
      onClick: () => runAndClose(onOpenCommandPalette),
    },
    { id: 'div-f1', label: '', divider: true },
    {
      id: 'open-dir',
      label: '打开项目总文件夹',
      icon: FolderOpen,
      onClick: () => runAndClose(onOpenProjectsDir),
    },
    {
      id: 'change-dir',
      label: '更改大项目文件夹位置…',
      icon: FolderCog,
      onClick: () => runAndClose(onChangeProjectsDir),
    },
    { id: 'div-f2', label: '', divider: true },
    {
      id: 'settings',
      label: '偏好与引擎设置',
      shortcut: 'Ctrl+,',
      icon: Settings,
      onClick: () => runAndClose(onOpenSettings),
    },
    {
      id: 'quit',
      label: '退出工作台',
      shortcut: 'Alt+F4',
      icon: LogOut,
      danger: true,
      onClick: () => runAndClose(() => void window.studio.window.close()),
    },
  ];

  const viewItems: MenuActionItem[] = [
    {
      id: 'toggle-sidebar',
      label: sidebarCollapsed ? '展开左侧导航栏' : '收起左侧导航栏',
      shortcut: 'Ctrl+B',
      icon: PanelLeft,
      checked: !sidebarCollapsed,
      onClick: () => runAndClose(onToggleSidebar),
    },
    {
      id: 'toggle-fullscreen',
      label: windowState.fullscreen ? '退出全屏模式' : '进入全屏模式',
      shortcut: 'F11',
      icon: Maximize2,
      checked: windowState.fullscreen,
      onClick: () => runAndClose(() => void window.studio.window.toggleFullscreen()),
    },
    { id: 'div-v1', label: '', divider: true },
    {
      id: 'zoom-in',
      label: '放大界面',
      shortcut: 'Ctrl+=',
      icon: ZoomIn,
      onClick: () => runAndClose(() => onSetZoom(Number(((windowState.zoomFactor || 1) + 0.1).toFixed(2)))),
    },
    {
      id: 'zoom-out',
      label: '缩小界面',
      shortcut: 'Ctrl+-',
      icon: ZoomOut,
      onClick: () => runAndClose(() => onSetZoom(Number(((windowState.zoomFactor || 1) - 0.1).toFixed(2)))),
    },
    {
      id: 'zoom-reset',
      label: `重置界面缩放（当前 ${zoomPercent}%）`,
      shortcut: 'Ctrl+0',
      icon: RotateCcw,
      onClick: () => runAndClose(() => onSetZoom(1)),
    },
    { id: 'div-v2', label: '', divider: true },
    ...THEME_PRESETS.map((t) => ({
      id: `theme-${t.id}`,
      label: `配色主题：${t.name}${t.badge ? '（推荐）' : ''}`,
      icon: Palette,
      checked: themePreset === t.id,
      onClick: () => runAndClose(() => void setThemePreset(t.id)),
    })),
    { id: 'div-v3', label: '', divider: true },
    {
      id: 'reload',
      label: '重新加载工作台',
      shortcut: 'Ctrl+R',
      icon: RefreshCw,
      onClick: () => runAndClose(() => void window.studio.window.reload()),
    },
  ];

  const windowItems: MenuActionItem[] = [
    {
      id: 'pin-top',
      label: '窗口置顶（方便对照参考素材）',
      icon: Pin,
      checked: windowState.alwaysOnTop,
      onClick: () => runAndClose(() => void window.studio.window.setAlwaysOnTop(!windowState.alwaysOnTop)),
    },
    { id: 'div-w1', label: '', divider: true },
    {
      id: 'minimize',
      label: '最小化窗口',
      onClick: () => runAndClose(() => void window.studio.window.minimize()),
    },
    {
      id: 'maximize',
      label: windowState.maximized ? '还原窗口尺寸' : '最大化窗口',
      onClick: () => runAndClose(() => void window.studio.window.toggleMaximize()),
    },
    {
      id: 'close',
      label: '关闭窗口',
      danger: true,
      onClick: () => runAndClose(() => void window.studio.window.close()),
    },
  ];

  const renderMenuList = (items: MenuActionItem[]) => (
    <div
      className="zy-menu-drop zy-titlebar-nodrag absolute left-0 top-[calc(100%+5px)] z-[96] min-w-[232px] rounded-xl border border-[#dce3ef] bg-white/98 p-1.5 shadow-[0_18px_44px_-12px_rgba(15,23,42,0.22),0_2px_8px_rgba(15,23,42,0.06)] backdrop-blur-xl"
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) => {
        if (item.divider) {
          return <div key={item.id} className="my-1 h-px bg-[#eef2f7]" />;
        }
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium transition ${
              item.danger
                ? 'text-[#dc2626] hover:bg-[#fef2f2]'
                : 'text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
            }`}
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center">
                {item.checked ? (
                  <Check className="h-3.5 w-3.5 text-[#2563eb]" />
                ) : Icon ? (
                  <Icon className={`h-3.5 w-3.5 ${item.danger ? 'text-[#ef4444]' : 'text-[#64748b]'}`} />
                ) : null}
              </span>
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="shrink-0 font-mono text-[10.5px] text-[#94a3b8]">{item.shortcut}</span>
            )}
          </button>
        );
      })}
    </div>
  );

  const handleBarDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('.zy-titlebar-nodrag')) return;
    void window.studio.window.toggleMaximize();
  };

  const handleCopyProjectsDir = async () => {
    const dir = settings?.projectsDir || systemInfo?.projectsDir;
    if (!dir) return;
    try {
      await navigator.clipboard.writeText(dir);
      pushToast('success', '已复制项目总目录路径');
    } catch {
      pushToast('info', dir);
    }
  };

  return (
    <>
      {/* 全局透明点击捕手：确保即使下方存在内嵌工作台 iframe，点击任意区域也能立即收起下拉菜单 */}
      {openMenu && (
        <div
          className="fixed inset-0 z-[90]"
          onMouseDown={() => setOpenMenu(null)}
          onContextMenu={(e) => {
            e.preventDefault();
            setOpenMenu(null);
          }}
        />
      )}

      <header
        onDoubleClick={handleBarDoubleClick}
        className={`zs-framebar zy-titlebar-drag relative z-[95] grid h-[38px] shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b pl-2.5 pr-0 transition-colors duration-150 ${
          focused
            ? 'border-[#e2e8f0] bg-gradient-to-b from-[#ffffff] to-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]'
            : 'border-[#e9edf4] bg-[#f8fafc]'
        }`}
      >
        {/* 左侧：定制品牌徽标 + 轻量商业菜单 */}
        <div
          className={`flex min-w-0 items-center gap-0.5 transition-opacity duration-150 ${
            focused ? 'opacity-100' : 'opacity-70'
          }`}
        >
          {/* 定制矢量品牌标 + 关于浮卡 */}
          <div className="zy-titlebar-nodrag relative">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'about' ? null : 'about'))}
              title={BRAND.displayName}
              className={`zs-brand group inline-flex items-center gap-2 rounded-lg px-1.5 py-1 transition ${
                openMenu === 'about' ? 'bg-[#eef2f8]' : 'hover:bg-[#f1f5f9]'
              }`}
            >
              <Mark size={23} />
              <strong>智影画布</strong>
              <small>BETA</small>
            </button>

            {openMenu === 'about' && (
              <div
                className="zy-menu-drop zy-titlebar-nodrag absolute left-0 top-[calc(100%+6px)] z-[96] w-[308px] rounded-2xl border border-[#dce3ef] bg-white/98 p-4 shadow-[0_22px_54px_-14px_rgba(15,23,42,0.26)] backdrop-blur-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start gap-3">
                  <div className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563eb] to-[#4f46e5] text-white shadow-[0_6px_16px_-4px_rgba(15,23,42,0.32)]">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#0f172a]">{BRAND.displayName}</div>
                    <div className="mt-0.5 text-[11px] text-[#64748b]">
                      版本 v{BRAND.version} · {BRAND.editionLabel}
                    </div>
                  </div>
                </div>

                <div className="mt-3.5 rounded-xl border border-[#e8edf5] bg-[#f8fafc] p-2.5">
                  <div className="flex items-center justify-between text-[10.5px] font-medium text-[#64748b]">
                    <span>当前项目总存储目录</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyProjectsDir()}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[#2563eb] transition hover:bg-[#eff6ff]"
                    >
                      <Copy className="h-3 w-3" />
                      复制
                    </button>
                  </div>
                  <div className="mt-1 break-all font-mono text-[10.5px] leading-relaxed text-[#334155]">
                    {settings?.projectsDir || systemInfo?.projectsDir || '正在读取…'}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => runAndClose(onOpenProjectsDir)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#dfe5f0] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#334155] transition hover:bg-[#f8fafc] hover:text-[#0f172a]"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[#64748b]" />
                    打开目录
                  </button>
                  <button
                    type="button"
                    onClick={() => runAndClose(onChangeProjectsDir)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] px-2.5 py-1.5 text-[11.5px] font-medium text-[#1d4ed8] transition hover:bg-[#dbeafe]"
                  >
                    <FolderCog className="h-3.5 w-3.5" />
                    更改位置
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mx-1 h-3.5 w-px bg-[#e2e8f0]" />

          {/* 3 组精简商业下拉菜单 */}
          {(
            [
              { key: 'file', label: '文件', items: fileItems },
              { key: 'view', label: '视图', items: viewItems },
              { key: 'window', label: '窗口', items: windowItems },
            ] as const
          ).map((menu) => {
            const isOpen = openMenu === menu.key;
            return (
              <div key={menu.key} className="zy-titlebar-nodrag relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(isOpen ? null : menu.key)}
                  onMouseEnter={() => {
                    if (openMenu && openMenu !== 'about' && openMenu !== menu.key) {
                      setOpenMenu(menu.key);
                    }
                  }}
                  className={`rounded-[7px] px-2 py-1 text-[12px] font-medium transition ${
                    isOpen
                      ? 'bg-[#e8effa] text-[#0f172a]'
                      : 'text-[#475569] hover:bg-[#eef2f7] hover:text-[#0f172a]'
                  }`}
                >
                  {menu.label}
                </button>
                {isOpen && renderMenuList(menu.items)}
              </div>
            );
          })}
        </div>

        {/* 中间：绝对居中的智影全局指令舱（Ctrl+K） */}
        <div
          className={`zy-titlebar-nodrag flex items-center justify-center px-2 transition-opacity duration-150 ${
            focused ? 'opacity-100' : 'opacity-75'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onOpenCommandPalette();
            }}
            title="搜索项目或命令  Ctrl+K"
            className="zs-search group flex h-[26px] w-[clamp(190px,29vw,420px)] items-center justify-between gap-2 rounded-[9px] border border-[#dfe6f0] bg-[#f1f5f9]/85 px-2.5 text-left transition-all duration-150 hover:border-[#cbd5e1] hover:bg-white hover:shadow-[0_2px_10px_-3px_rgba(37,99,235,0.16)]"
          >
            <span className="zs-search-label">
              <Glyph name="search" size={15} />
              {activeTab === 'home' || activeTab === 'projects' ? (
                '搜索项目、功能或命令'
              ) : (
                <>
                  <span>{currentTabMeta.label}</span>
                  {activeProjectName && (
                    <>
                      <i>/</i>
                      <strong>{activeProjectName}</strong>
                    </>
                  )}
                </>
              )}
            </span>
            <kbd>Ctrl K</kbd>
          </button>
        </div>

        {/* 右侧：快捷微控 + 商业定制窗控三键 */}
        <div className="flex min-w-0 items-center justify-end">
          <div
            className={`zy-titlebar-nodrag flex items-center gap-1 pr-1.5 transition-opacity duration-150 ${
              focused ? 'opacity-100' : 'opacity-70'
            }`}
          >
            {/* 仅当缩放不为 100% 时显示一键复原徽章，极致克制 */}
            {zoomPercent !== 100 && (
              <button
                type="button"
                onClick={() => onSetZoom(1)}
                title="点击恢复 100% 默认界面缩放（Ctrl+0）"
                className="rounded-md border border-[#dbeafe] bg-[#eff6ff] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#2563eb] transition hover:bg-[#dbeafe]"
              >
                {zoomPercent}%
              </button>
            )}

            <button
              className="zs-tool"
              data-appearance
              aria-label={dark ? '切换浅色' : '切换深色'}
              title={dark ? '切换到浅色外观' : '切换到深色外观'}
              onClick={swapTheme}
            >
              <Glyph name={dark ? 'sun' : 'moon'} size={16} />
            </button>
            <button
              type="button"
              onClick={() => void window.studio.window.setAlwaysOnTop(!windowState.alwaysOnTop)}
              title={windowState.alwaysOnTop ? '取消窗口置顶' : '窗口置顶（方便边看参考素材边创作）'}
              className={`inline-flex h-[26px] w-[26px] items-center justify-center rounded-[7px] transition ${
                windowState.alwaysOnTop
                  ? 'border border-[#bfdbfe] bg-[#eff6ff] text-[#2563eb] shadow-[0_1px_2px_rgba(37,99,235,0.12)]'
                  : 'text-[#64748b] hover:bg-[#eef2f7] hover:text-[#0f172a]'
              }`}
            >
              <Pin
                className={`h-3.5 w-3.5 transition-transform duration-150 ${
                  windowState.alwaysOnTop ? 'rotate-0 fill-[#2563eb]/20' : 'rotate-45'
                }`}
              />
            </button>
          </div>

          <div className="h-3.5 w-px bg-[#e2e8f0]" />

          {/* 商业定制 Windows 三键窗控（精密 1.4px 几何 SVG 线条 + 黄金命中热区） */}
          <div className="zy-titlebar-nodrag flex h-[38px] items-center">
            <button
              type="button"
              aria-label="最小化"
              title="最小化"
              onClick={() => void window.studio.window.minimize()}
              className={`inline-flex h-full w-[44px] items-center justify-center transition-colors duration-100 hover:bg-[#e8edf5] active:bg-[#dce4f0] ${
                focused ? 'text-[#334155]' : 'text-[#94a3b8]'
              }`}
            >
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2 6.2H10" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
              </svg>
            </button>

            <button
              type="button"
              aria-label={windowState.maximized ? '还原窗口' : '最大化'}
              title={windowState.maximized ? '还原窗口' : '最大化'}
              onClick={() => void window.studio.window.toggleMaximize()}
              className={`inline-flex h-full w-[44px] items-center justify-center transition-colors duration-100 hover:bg-[#e8edf5] active:bg-[#dce4f0] ${
                focused ? 'text-[#334155]' : 'text-[#94a3b8]'
              }`}
            >
              {windowState.maximized ? (
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <rect
                    x="2.2"
                    y="3.8"
                    width="6"
                    height="6"
                    rx="1.1"
                    stroke="currentColor"
                    strokeWidth="1.25"
                  />
                  <path
                    d="M4.2 3.8V2.9C4.2 2.35 4.65 1.9 5.2 1.9H9.1C9.65 1.9 10.1 2.35 10.1 2.9V6.8C10.1 7.35 9.65 7.8 9.1 7.8H8.2"
                    stroke="currentColor"
                    strokeWidth="1.25"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <rect
                    x="2.1"
                    y="2.1"
                    width="7.8"
                    height="7.8"
                    rx="1.35"
                    stroke="currentColor"
                    strokeWidth="1.3"
                  />
                </svg>
              )}
            </button>

            <button
              type="button"
              aria-label="关闭窗口"
              title="关闭窗口"
              onClick={() => void window.studio.window.close()}
              className={`inline-flex h-full w-[46px] items-center justify-center transition-colors duration-100 hover:bg-[#ef4444] hover:text-white active:bg-[#dc2626] active:text-white ${
                focused ? 'text-[#334155]' : 'text-[#94a3b8]'
              }`}
            >
              <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path
                  d="M2.6 2.6L9.4 9.4M9.4 2.6L2.6 9.4"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </div>
      </header>
    </>
  );
};
