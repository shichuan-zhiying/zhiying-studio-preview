import React, { useEffect, useState } from 'react';
import {
  ChevronsUpDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  Layers3,
  ArrowUpRight,
} from 'lucide-react';
import { type NavTab, useStudioStore } from '@renderer/store/useStudioStore';
import { Glyph, type ShapeName } from './Glyphs';

export type EntryAction = 'drama' | 'canvas' | 'import' | 'crane' | 'bird' | 'shortcuts' | 'writer';
export const launchStudio = (action: EntryAction = 'drama') =>
  window.dispatchEvent(new CustomEvent('zs:launch', { detail: action }));
export const openWriter = () => window.dispatchEvent(new Event('zy:connect-writer'));
export function useViewPref<T>(key: string, fallback: T) {
  const read = () => {
    try {
      const v = localStorage.getItem('zs.' + key);
      return v ? (JSON.parse(v) as T) : fallback;
    } catch {
      return fallback;
    }
  };
  const [value, set] = useState<T>(read);
  useEffect(() => {
    const refresh = () => set(read());
    window.addEventListener('zs:pref:' + key, refresh);
    return () => window.removeEventListener('zs:pref:' + key, refresh);
  }, [key]);
  function change(v: T) {
    set(v);
    try {
      localStorage.setItem('zs.' + key, JSON.stringify(v));
      window.dispatchEvent(new Event('zs:pref:' + key));
    } catch {}
  }
  return [value, change] as const;
}
type Item = [NavTab, string, ShapeName];
const groups: [string, Item[]][] = [
  [
    '工作空间',
    [
      ['home', '首页', 'home'],
      ['projects', '项目库', 'projects'],
    ],
  ],
  [
    '创作工具',
    [
      ['workflow', '创作者工作台', 'workflow'],
      ['canvas', '无限画布', 'canvas'],
      ['skills', '创作技能', 'skills'],
    ],
  ],
];
type Props = {
  collapsed: boolean;
  width: number;
  toggle: () => void;
  writer: string;
  settings: () => void;
  settingsOpen: boolean;
};
export function StudioRail({ collapsed, width, toggle, writer, settings, settingsOpen }: Props) {
  const { activeProjectName, activeTab, setActiveTab, projects, enterProjectMode, skills } = useStudioStore();
  const [stars] = useViewPref<string[]>('stars', []);
  const [order] = useViewPref<string[]>('last-opened', []);
  const noBrain = !writer || /选择|连接/.test(writer);
  const recent = projects
    .slice()
    .sort(
      (a, b) =>
        Number(stars.includes(b.meta.id)) - Number(stars.includes(a.meta.id)) ||
        (order.indexOf(a.meta.id) + 1 || 999) - (order.indexOf(b.meta.id) + 1 || 999)
    )
    .slice(0, 6);
  const go = (id: NavTab) => {
    if ((id === 'canvas' || id === 'workflow') && !activeProjectName) {
      launchStudio(id === 'canvas' ? 'canvas' : 'drama');
      return;
    }
    setActiveTab(id);
  };
  return (
    <aside
      aria-label="全局导航"
      className={'zs-rail' + (collapsed ? ' is-rail' : '')}
      style={{ width: collapsed ? 62 : width }}
    >
      <div className="rail-space">
        {!collapsed && (
          <span>
            <span className="rail-space-badge">
              <Layers3 size={15} />
            </span>
            我的工作室
          </span>
        )}
        <button
          aria-label={collapsed ? '展开侧栏' : '收起侧栏'}
          title={(collapsed ? '展开' : '收起') + '侧栏  Ctrl+B'}
          className="zs-tool"
          onClick={toggle}
        >
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </button>
      </div>
      <button
        className="zs-create"
        title="新建项目  Ctrl+N"
        aria-label="新建项目"
        onClick={() => launchStudio('drama')}
      >
        <Glyph name="new" size={18} />
        {!collapsed && (
          <>
            新建项目<kbd>Ctrl N</kbd>
          </>
        )}
      </button>
      <div className="rail-upper">
        {groups.map(([title, entries], ix) => (
          <nav key={title} aria-label={title}>
            {!collapsed && ix !== 0 ? <h5>{title}</h5> : null}
            {entries.map(([id, label, glyph]) => {
              const sel = activeTab === id || (id === 'workflow' && activeTab === 'director');
              return (
                <button
                  key={id}
                  data-nav={id}
                  title={label}
                  aria-label={label}
                  onClick={() => go(id)}
                  aria-current={sel ? 'page' : undefined}
                  className={'rail-route' + (sel ? ' is-current' : '')}
                >
                  <Glyph name={glyph} lit={sel} size={19} />
                  {!collapsed && (
                    <>
                      <span>{label}</span>
                      {id === 'skills' && skills.length > 0 ? (
                        <small>{skills.length}</small>
                      ) : id === 'projects' && projects.length ? (
                        <small>{projects.length}</small>
                      ) : null}
                    </>
                  )}
                </button>
              );
            })}
          </nav>
        ))}
        {!collapsed && recent.length > 0 && (
          <nav aria-label="快捷访问" className="rail-recent">
            <h5>
              快捷访问
              <button title="管理项目" aria-label="管理项目" onClick={() => setActiveTab('projects')}>
                <ChevronRight size={14} />
              </button>
            </h5>
            {recent.map((p) => (
              <button
                key={p.name}
                className={'rail-route rail-shortcut' + (activeProjectName === p.name ? ' open' : '')}
                onClick={() => enterProjectMode(p.name, p.meta.kind === 'canvas' ? 'canvas' : 'workflow')}
                title={p.name}
              >
                {stars.includes(p.meta.id) ? <Glyph name="star" size={14} lit /> : <i />}
                <span>{p.name.replace(/^示例 · /, '')}</span>
                <ArrowUpRight size={14} className="rail-lift" />
              </button>
            ))}
          </nav>
        )}
      </div>
      <div className="rail-bottom">
        <button className="rail-route" title="键盘快捷键  Ctrl+/" onClick={() => launchStudio('shortcuts')}>
          <Glyph name="keyboard" size={18} />
          {!collapsed && (
            <>
              <span>快捷键</span>
              <kbd>Ctrl /</kbd>
            </>
          )}
        </button>
        <button
          title="设置中心（Ctrl+,）"
          aria-label="设置"
          className={'rail-route' + (settingsOpen ? ' is-current' : '')}
          onClick={settings}
        >
          <Glyph name="settings" size={18} />
          {!collapsed && <span>设置</span>}
        </button>
        {!(activeTab === 'workflow' && collapsed) && (
          <button
            className="rail-account"
            onClick={openWriter}
            title={noBrain ? '连接 Gemini 或 ChatGPT' : '切换写作模型 · ' + writer}
          >
            <span className="rail-gem">
              <Glyph name="writer" size={19} />
              {!noBrain && <i />}
            </span>
            {!collapsed && (
              <>
                <span className="rail-account-words">
                  <strong>{noBrain ? '连接写作账号' : writer}</strong>
                  <small>{noBrain ? 'Gemini / ChatGPT' : '写作模型'}</small>
                </span>
                <ChevronsUpDown size={14} />
              </>
            )}
          </button>
        )}
      </div>
    </aside>
  );
}
