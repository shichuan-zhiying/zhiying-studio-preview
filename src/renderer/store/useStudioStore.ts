import { create } from 'zustand';
import {
  DEFAULT_THEME_PRESET,
  getThemeMeta,
  resolveThemePreset,
  THEME_CHANGED_EVENT,
  THEME_STORAGE_KEY,
  type ThemePreset,
} from '@shared/theme';
import type {
  AppSettings,
  ProjectSummary,
  ProviderProfile,
  SkillSummary,
  SystemPathsInfo,
} from '@shared/types';

export type NavTab = 'home' | 'projects' | 'workflow' | 'canvas' | 'director' | 'skills' | 'settings';

const LAST_PROJECT_STORAGE_KEY = 'zy_last_active_project';

function readSavedThemePreset(): ThemePreset {
  try {
    return resolveThemePreset(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME_PRESET;
  }
}

export function applyThemePresetToDom(theme: ThemePreset): void {
  const resolved = resolveThemePreset(theme);
  const meta = getThemeMeta(resolved);
  try {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.dataset.themeMode = meta.isDark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = meta.isDark ? 'dark' : 'light';
    window.localStorage.setItem(THEME_STORAGE_KEY, resolved);
    window.dispatchEvent(new CustomEvent(THEME_CHANGED_EVENT, { detail: { theme: resolved } }));
  } catch {
    // ignore
  }
}

function readLastProjectName(): string | null {
  try {
    const val = window.localStorage.getItem(LAST_PROJECT_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function saveLastProjectName(name: string | null): void {
  try {
    if (name && name.trim()) {
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, name.trim());
    }
  } catch {
    // ignore
  }
}

export interface ToastItem {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}

interface StudioState {
  activeTab: NavTab;
  activeProjectName: string | null;
  /** 全局商业配色主题 */
  themePreset: ThemePreset;
  /** 递增版本号：当外部（如创作者工作台同步文档）更新了画布文件时触发保活画布刷新 */
  canvasReloadTick: number;
  /** 点开项目时弹出的「选择进入工作流还是独立画布」弹窗目标项目 */
  entryPickerProject: ProjectSummary | null;
  systemInfo: SystemPathsInfo | null;
  settings: AppSettings | null;
  providers: ProviderProfile[];
  projects: ProjectSummary[];
  skills: SkillSummary[];
  loading: boolean;
  toasts: ToastItem[];

  setActiveTab: (tab: NavTab) => void;
  setActiveProjectName: (name: string | null) => void;
  setThemePreset: (theme: ThemePreset, opts?: { silent?: boolean }) => Promise<void>;
  bumpCanvasReload: () => void;
  openProjectEntryPicker: (project: ProjectSummary | null) => void;
  enterProjectMode: (projectName: string, mode: 'workflow' | 'canvas' | 'director') => void;
  pushToast: (kind: ToastItem['kind'], message: string) => void;
  dismissToast: (id: string) => void;
  bootstrap: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  refreshSkills: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

export const useStudioStore = create<StudioState>((set, get) => ({
  activeTab: 'home',
  activeProjectName: readLastProjectName(),
  themePreset: readSavedThemePreset(),
  canvasReloadTick: 0,
  entryPickerProject: null,
  systemInfo: null,
  settings: null,
  providers: [],
  projects: [],
  skills: [],
  loading: true,
  toasts: [],

  setActiveTab: (tab) => set({ activeTab: tab }),
  setActiveProjectName: (name) => {
    saveLastProjectName(name);
    set({ activeProjectName: name });
  },
  setThemePreset: async (theme, opts) => {
    const resolved = resolveThemePreset(theme);
    const meta = getThemeMeta(resolved);
    applyThemePresetToDom(resolved);
    set((s) => ({
      themePreset: resolved,
      settings: s.settings ? { ...s.settings, themePreset: resolved } : s.settings,
    }));
    try {
      const res = await window.studio.settings.update({ themePreset: resolved });
      if (res.ok && res.data) {
        set({ settings: res.data });
      }
    } catch {
      // 本地 localStorage 已生效，写盘失败不阻断视觉切换
    }
    if (!opts?.silent) {
      get().pushToast('success', `已切换为「${meta.name}」配色主题`);
    }
  },
  bumpCanvasReload: () => set((s) => ({ canvasReloadTick: s.canvasReloadTick + 1 })),
  openProjectEntryPicker: (project) => set({ entryPickerProject: project }),
  enterProjectMode: (projectName, mode) => {
    saveLastProjectName(projectName);
    set({
      activeProjectName: projectName,
      activeTab: mode,
      entryPickerProject: null,
    });
  },

  pushToast: (kind, message) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 3600);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  bootstrap: async () => {
    set({ loading: true });
    try {
      const [infoRes, settingsRes, providersRes, projectsRes, skillsRes] = await Promise.all([
        window.studio.system.getInfo(),
        window.studio.settings.get(),
        window.studio.settings.listProviders(),
        window.studio.projects.list(),
        window.studio.skills.list(),
      ]);
      const projects = projectsRes.ok && projectsRes.data ? projectsRes.data : [];
      const cur = get().activeProjectName;
      const savedLast = readLastProjectName();
      const resolvedProject =
        (cur && projects.some((p) => p.name === cur) ? cur : null) ??
        (savedLast && projects.some((p) => p.name === savedLast) ? savedLast : null) ??
        projects[0]?.name ??
        null;
      saveLastProjectName(resolvedProject);
      const resolvedSettings = settingsRes.ok ? (settingsRes.data ?? null) : null;
      const resolvedTheme = resolveThemePreset(resolvedSettings?.themePreset);
      applyThemePresetToDom(resolvedTheme);
      set({
        systemInfo: infoRes.ok ? (infoRes.data ?? null) : null,
        settings: resolvedSettings,
        themePreset: resolvedTheme,
        providers: providersRes.ok ? (providersRes.data ?? []) : [],
        projects,
        skills: skillsRes.ok ? (skillsRes.data ?? []) : [],
        activeProjectName: resolvedProject,
        loading: false,
      });
    } catch (err) {
      set({ loading: false });
      get().pushToast('error', `初始化加载失败：${err instanceof Error ? err.message : String(err)}`);
    }
  },

  refreshProjects: async () => {
    const res = await window.studio.projects.list();
    if (res.ok && res.data) {
      const projects = res.data;
      const cur = get().activeProjectName;
      const savedLast = readLastProjectName();
      const resolved =
        (cur && projects.some((p) => p.name === cur) ? cur : null) ??
        (savedLast && projects.some((p) => p.name === savedLast) ? savedLast : null) ??
        projects[0]?.name ??
        null;
      saveLastProjectName(resolved);
      set({
        projects,
        activeProjectName: resolved,
      });
    }
  },

  refreshSkills: async () => {
    const res = await window.studio.skills.list();
    if (res.ok && res.data) {
      set({ skills: res.data });
    }
  },

  refreshSettings: async () => {
    const [infoRes, settingsRes, providersRes] = await Promise.all([
      window.studio.system.getInfo(),
      window.studio.settings.get(),
      window.studio.settings.listProviders(),
    ]);
    const nextSettings = settingsRes.ok ? (settingsRes.data ?? null) : get().settings;
    const nextTheme = resolveThemePreset(nextSettings?.themePreset ?? get().themePreset);
    applyThemePresetToDom(nextTheme);
    set({
      systemInfo: infoRes.ok ? (infoRes.data ?? null) : get().systemInfo,
      settings: nextSettings,
      themePreset: nextTheme,
      providers: providersRes.ok ? (providersRes.data ?? []) : get().providers,
    });
  },
}));
