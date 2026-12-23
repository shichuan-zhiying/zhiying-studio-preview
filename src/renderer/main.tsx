import React from 'react';
import ReactDOM from 'react-dom/client';
import { getThemeMeta, resolveThemePreset, THEME_STORAGE_KEY } from '@shared/theme';
import { App } from '@renderer/App';
import './index.css';
import './studio.css';

// 首帧即应用持久化主题（保留个人配色偏好），防止冷启动白屏/冷色闪屏
(() => {
  try {
    const initialTheme = resolveThemePreset(window.localStorage.getItem(THEME_STORAGE_KEY));
    const meta = getThemeMeta(initialTheme);
    document.documentElement.dataset.theme = initialTheme;
    document.documentElement.dataset.themeMode = meta.isDark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = meta.isDark ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'studio_dark';
    document.documentElement.dataset.themeMode = 'dark';
    document.documentElement.style.colorScheme = 'dark';
  }
})();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
