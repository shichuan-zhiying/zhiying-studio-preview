import { useMemo } from 'react';
import {
  Flame,
  FolderCog,
  FolderOpen,
  Maximize2,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  RotateCcw,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { stories, type StoryId } from '@shared/starters';
import { THEME_PRESETS, type ThemePresetMeta } from '@shared/theme';
import type { ProjectSummary, WindowStateSnapshot } from '@shared/types';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { launchStudio, openWriter, useViewPref } from './StudioRail';
import type { ShapeName } from './Glyphs';
import type { CommandDescriptor, CommandTarget } from './commandSearch';

export type WorkbenchSubTarget = 'chat' | 'docs' | 'images' | 'videos' | 'voices' | 'viral' | 'accept';

export interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  windowState: WindowStateSnapshot;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onOpenProjectsDir: () => void;
  onChangeProjectsDir: () => void;
  onSetZoom: (factor: number) => void;
  onJumpWorkbenchSub: (sub: WorkbenchSubTarget) => void;
}

export type Command = CommandDescriptor & {
  group: string;
  icon: ShapeName | LucideIcon;
  art?: 'script' | 'canvas' | 'import' | 'writer';
  project?: ProjectSummary;
  context?: ProjectSummary;
  story?: StoryId;
  theme?: ThemePresetMeta;
  active?: boolean;
  favorite?: boolean;
  saveFirst?: boolean;
  verb?: string;
  run: (target?: CommandTarget) => void;
};

export function projectRoute(c: Command, target?: CommandTarget): CommandTarget {
  return target || (c.project?.meta.kind === 'canvas' ? 'canvas' : 'workflow');
}

export function routeLabel(target: CommandTarget) {
  return target === 'canvas' ? '画布' : '工作台';
}

const mediaSettings = (tab: 'image' | 'video') =>
  window.dispatchEvent(new CustomEvent('zy:open-unified-settings', { detail: { tab } }));

const listOrEmpty = (a: string[]) => (Array.isArray(a) ? a : []);

export function useCommands(props: CommandPaletteModalProps) {
  const {
    activeTab,
    activeProjectName,
    projects,
    themePreset,
    setThemePreset,
    setActiveTab,
    enterProjectMode,
    pushToast,
  } = useStudioStore();
  const {
    windowState,
    sidebarCollapsed,
    onToggleSidebar,
    onOpenSettings,
    onOpenProjectsDir,
    onChangeProjectsDir,
    onJumpWorkbenchSub,
    onSetZoom,
  } = props;
  const [stars, setStars] = useViewPref<string[]>('stars', []);
  const [order] = useViewPref<string[]>('last-opened', []);
  const selected = projects.find((p) => p.name === activeProjectName);

  function favorite(id: string) {
    const ids = listOrEmpty(stars);
    setStars(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
  }

  const commands = useMemo(() => {
    const output: Command[] = [];
    const add = (
      group: string,
      scope: Command['scope'],
      id: string,
      title: string,
      icon: Command['icon'],
      aliases: string,
      detail: string,
      run: Command['run'],
      extra?: Partial<Omit<Command, keyof CommandDescriptor | 'run'>> & { keys?: string }
    ) => {
      output.push({ group, scope, id, title, icon, aliases, detail, run, ...extra });
    };
    const starred = new Set(listOrEmpty(stars));
    const recent = new Map(listOrEmpty(order).map((id, index) => [id, index]));
    const byVisit = (p: ProjectSummary) => recent.get(p.meta.id) ?? Infinity;
    const sorted = projects
      .slice()
      .sort(
        (a, b) =>
          Number(b === selected) - Number(a === selected) ||
          Number(starred.has(b.meta.id)) - Number(starred.has(a.meta.id)) ||
          byVisit(a) - byVisit(b)
      );
    for (const p of sorted) {
      const current = p === selected,
        star = starred.has(p.meta.id);
      const aliases = [
        'project',
        '项目',
        p.meta.seriesName,
        p.meta.aspectRatio,
        p.meta.kind,
        current && '当前',
        star && '星标 收藏',
        p.meta.kind === 'canvas' ? '画布' : '剧本',
        p.meta.episodeNumber && '第' + p.meta.episodeNumber + '集',
      ]
        .filter(Boolean)
        .join(' ');
      add(
        '项目',
        'projects',
        'project-' + p.name,
        p.name,
        p.meta.kind === 'canvas' ? 'canvas' : 'workflow',
        aliases,
        p.meta.seriesName || '',
        (target) => enterProjectMode(p.name, target || 'workflow'),
        { project: p, active: current, favorite: star, saveFirst: true }
      );
    }

    const create = (title: string, id: 'drama' | 'canvas' | 'import', aliases: string, detail: string) => {
      const icon = id === 'drama' ? 'script' : id;
      add('常用操作', 'create', 'new-' + id, title, icon, aliases, detail, () => launchStudio(id), {
        keys: id === 'drama' ? 'Ctrl N' : undefined,
        art: icon,
        saveFirst: true,
        verb: '继续',
      });
    };
    create(
      '新建项目',
      'drama',
      'new create drama 新建剧本 创建项目 剧本创作 写作 短剧 漫剧' + (selected ? '' : ' 工作台 创作者工作台'),
      '给故事起个名字，选择画幅。从一句灵感开始，或接着已有剧本写。'
    );
    create(
      '新建画布',
      'canvas',
      'new canvas 空白画布 创建 无限画布 节点',
      '新建一张空白画布，拖入参考图，把分镜连成一段视频。'
    );
    create(
      '导入项目',
      'import',
      'import old 旧项目 迁移 文件夹',
      '从本机文件夹复制项目到项目库，保留原来的文件。'
    );
    add(
      '常用操作',
      'system',
      'writer',
      '连接写作账号',
      'writer',
      'Gemini Google ChatGPT OpenAI GPT AI 账户 登录 订阅 模型 写作 切换',
      '选择 Gemini 或 ChatGPT，连接你的账号，或切换当前写作模型。',
      openWriter,
      { art: 'writer', verb: '选择账号' }
    );
    add(
      '常用操作',
      'create',
      'nav-projects',
      '项目库',
      'projects',
      'projects 管理 项目库管理 全部项目 重命名 星标',
      '查看本机项目，按系列浏览、重命名或管理星标。',
      () => setActiveTab('projects'),
      { active: activeTab === 'projects', saveFirst: true }
    );

    if (selected) {
      const sub = (
        id: WorkbenchSubTarget,
        title: string,
        icon: Command['icon'],
        aliases: string,
        detail: string
      ) => {
        add(
          '当前项目',
          'create',
          'sub-' + id,
          title,
          icon,
          id + ' ' + aliases,
          detail,
          () => onJumpWorkbenchSub(id),
          { context: selected, saveFirst: true }
        );
      };
      sub(
        'chat',
        '创作对话',
        'workflow',
        'workflow 工作流 工作台 创作者工作台 写剧本 聊天',
        '回到对话，补充故事设定，接着写剧本。'
      );
      sub(
        'docs',
        '创作文档',
        'script',
        '剧本 文字分镜 产出文档 审稿 审阅 图片提示词 视频提示词 配音音乐 编辑',
        '检查和修改剧本、分镜、图片提示词、视频提示词和配音音乐提示词。'
      );
      sub(
        'images',
        '图像资产',
        'assets',
        '生图资产 图片 画廊 素材 图片提示词',
        '查看本集图片，筛选已生成的资产，补做缺少的镜头。'
      );
      sub(
        'videos',
        '视频分镜',
        'shots',
        '视频提示词 分镜 出片 运镜 镜头',
        '逐组核对画面和时长，整理视频生成提示词。'
      );
      sub(
        'voices',
        '角色声线库',
        Mic,
        '音频 音色库 角色配音 配音 声音 voice',
        '试听已有声线，或上传角色的配音样本。'
      );
      sub(
        'viral',
        '参考片拆解',
        Flame,
        '爆款拆解 调研 参考视频 节奏',
        '导入参考视频，拆解开头、转折与镜头节奏。'
      );
      sub(
        'accept',
        '作品检查',
        ShieldCheck,
        '系统验收 质检 评分 质量',
        '检查剧情节奏与制作质量，查看修改建议。'
      );
      add(
        '当前项目',
        'create',
        'nav-canvas',
        '无限画布',
        'canvas',
        'canvas 画布 当前画布 节点 编排',
        '打开当前项目的画布，连接分镜、图像与视频节点。',
        () => setActiveTab('canvas'),
        { context: selected, active: activeTab === 'canvas', saveFirst: true }
      );
      add(
        '当前项目',
        'create',
        'open-project',
        '打开项目文件夹',
        FolderOpen,
        'open folder 本地文件 当前项目目录',
        '在文件管理器里查看这个项目的文档、图片和视频。',
        () => {
          void window.studio.system
            .openFolder(selected.dirPath)
            .then((r) => {
              if (!r.ok) pushToast('error', r.error || '无法打开项目文件夹。');
            })
            .catch(() => pushToast('error', '无法打开项目文件夹。'));
        },
        { context: selected }
      );
    }

    add(
      '工作空间',
      'create',
      'nav-home',
      '首页',
      'home',
      'home 主页 工作台首页 最近项目',
      '从最近的项目继续，或挑一个故事模板开始创作。',
      () => setActiveTab('home'),
      { active: activeTab === 'home', saveFirst: true }
    );
    add(
      '工作空间',
      'create',
      'nav-skills',
      '创作技能',
      'skills',
      'skills skill 技能中心 默认 规则',
      '选择和调整创作技能，让写作助手遵循团队的创作规则。',
      () => setActiveTab('skills'),
      { active: activeTab === 'skills', saveFirst: true }
    );
    for (const id of Object.keys(stories) as StoryId[]) {
      const s = stories[id];
      add(
        '故事模板',
        'create',
        'story-' + id,
        s.name,
        'library',
        'template 示例 故事模板 副本 ' + s.genre,
        s.lead,
        () => launchStudio(id),
        { story: id, verb: '使用模板', saveFirst: true }
      );
    }

    add(
      '设置',
      'system',
      'settings',
      '设置',
      'settings',
      'settings 系统 设置 模型 引擎 api 额度 偏好',
      '调整通用偏好、写作账号、图像与视频模型。',
      onOpenSettings,
      { keys: 'Ctrl ,' }
    );
    add(
      '设置',
      'system',
      'models-image',
      '图像模型',
      'assets',
      '模型 生图 图片 生成图片 接口 供应商 API key image',
      '设置生成图片时使用的模型与接口。',
      () => mediaSettings('image')
    );
    add(
      '设置',
      'system',
      'models-video',
      '视频模型',
      'shots',
      '模型 生成视频 图生视频 生视频 接口 供应商 API key video',
      '设置生成视频时使用的模型与接口。',
      () => mediaSettings('video')
    );
    add(
      '设置',
      'system',
      'shortcuts',
      '键盘快捷键',
      'keyboard',
      '帮助 热键 keyboard shortcuts',
      '查看新建、预览、搜索和切换窗口的常用快捷键。',
      () => launchStudio('shortcuts'),
      { keys: 'Ctrl /' }
    );
    add(
      '本地文件',
      'system',
      'open-dir',
      '打开项目库文件夹',
      'folder',
      'open folder 总目录 项目库 存储 路径',
      '在文件管理器里查看所有项目的本地文件夹。',
      onOpenProjectsDir
    );
    add(
      '本地文件',
      'system',
      'change-dir',
      '更改项目库位置…',
      FolderCog,
      'change folder 项目库 目录 存储 路径 位置',
      '选择另一个文件夹作为项目库。已有项目保留在原位置。',
      onChangeProjectsDir,
      { saveFirst: true, verb: '选择位置' }
    );

    const { alwaysOnTop, fullscreen } = windowState;
    add(
      '窗口',
      'system',
      'pin',
      alwaysOnTop ? '取消窗口置顶' : '窗口置顶',
      alwaysOnTop ? PinOff : Pin,
      'pin top 钉住 取消置顶',
      '让智影窗口保持在其他窗口前面，方便对照参考素材。',
      () => void window.studio.window.setAlwaysOnTop(!alwaysOnTop),
      { verb: alwaysOnTop ? '取消置顶' : '置顶' }
    );
    add(
      '窗口',
      'system',
      'sidebar',
      sidebarCollapsed ? '展开侧栏' : '收起侧栏',
      sidebarCollapsed ? PanelLeftOpen : PanelLeftClose,
      'sidebar 侧边栏 导航 展开 收起',
      '调整左侧导航栏，给创作区域留出更多空间。',
      onToggleSidebar,
      { keys: 'Ctrl B', verb: sidebarCollapsed ? '展开' : '收起' }
    );
    add(
      '窗口',
      'system',
      'fullscreen',
      fullscreen ? '退出全屏' : '进入全屏',
      Maximize2,
      'fullscreen 全屏',
      fullscreen ? '回到窗口模式。' : '隐藏系统窗口边缘，专注查看画面。',
      () => void window.studio.window.toggleFullscreen(),
      { keys: 'F11', verb: fullscreen ? '退出全屏' : '全屏' }
    );
    const zoom = windowState.zoomFactor || 1;
    const zoomAction = (id: string, title: string, icon: LucideIcon, value: number, key: string) => {
      add(
        '窗口',
        'system',
        id,
        title,
        icon,
        id === 'zoom-reset' ? 'zoom reset 缩放 重置 界面' : 'zoom 缩放 界面',
        '当前缩放 ' + Math.round(zoom * 100) + '%，将整个应用调整到 ' + Math.round(value * 100) + '%。',
        () => onSetZoom(value),
        { keys: activeTab === 'canvas' ? undefined : 'Ctrl ' + key, verb: '调整' }
      );
    };
    zoomAction('zoom-reset', '重置缩放为 100%', RotateCcw, 1, '0');
    if (zoom < 1.5) zoomAction('zoom-in', '放大界面', ZoomIn, Math.min(1.5, +(zoom + 0.1).toFixed(2)), '+');
    if (zoom > 0.75)
      zoomAction('zoom-out', '缩小界面', ZoomOut, Math.max(0.75, +(zoom - 0.1).toFixed(2)), '−');
    for (const t of THEME_PRESETS) {
      add(
        '外观主题',
        'system',
        'theme-' + t.id,
        t.name,
        t.isDark ? 'moon' : 'sun',
        [
          'theme 切换主题 配色 外观 皮肤',
          t.isDark ? '深色 夜间 暗色' : '浅色 日间 亮色',
          t.id,
          t.shortName,
          t.origin,
        ].join(' '),
        t.description,
        () => void setThemePreset(t.id),
        { theme: t, active: t.id === themePreset, verb: '应用主题' }
      );
    }
    return output;
  }, [
    activeTab,
    selected,
    projects,
    stars,
    order,
    themePreset,
    setThemePreset,
    setActiveTab,
    enterProjectMode,
    pushToast,
    windowState,
    sidebarCollapsed,
    onToggleSidebar,
    onOpenSettings,
    onOpenProjectsDir,
    onChangeProjectsDir,
    onJumpWorkbenchSub,
    onSetZoom,
  ]);
  return { commands, favorite };
}
