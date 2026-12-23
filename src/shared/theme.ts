export type ThemePreset =
  | 'studio_dark'
  | 'warm_light'
  | 'rose_pine_dawn'
  | 'everforest_light'
  | 'pure_light'
  | 'cool_light'
  | 'catppuccin_latte'
  | 'dark'
  | 'linear_dark'
  | 'catppuccin_mocha';

export type ThemeGroup = 'warm' | 'light' | 'dark';

export const DEFAULT_THEME_PRESET: ThemePreset = 'studio_dark';
export const THEME_STORAGE_KEY = 'zy_theme_preset';
export const THEME_CHANGED_EVENT = 'zy:theme-changed';

export interface ThemePresetMeta {
  id: ThemePreset;
  group: ThemeGroup;
  name: string;
  shortName: string;
  origin: string;
  badge?: string;
  description: string;
  sceneHint: string;
  isDark: boolean;
  windowBg: string;
  canvasBg: string;
  canvasDotColor: string;
  minimapBg: string;
  minimapMask: string;
  minimapNode: string;
  preview: {
    appBg: string;
    sidebarBg: string;
    cardBg: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentSoft: string;
    primaryBtn: string;
    primaryBtnText: string;
  };
  swatches: [string, string, string, string];
}

export const THEME_GROUPS: ReadonlyArray<{ id: ThemeGroup; label: string; subtitle: string }> = [
  { id: 'warm', label: '浅色暖调 · 护眼精选', subtitle: '低蓝光纸质观感，长时间剧本、分镜与画布创作首选' },
  { id: 'light', label: '纯净与冷调 · 现代办公', subtitle: '中性零色偏或利落冰白，适合视觉校色与高密度审阅' },
  { id: 'dark', label: '专业深色 · 暗房沉浸', subtitle: '低眩光剪辑室暗色层级，突出图片与视频画面本身' },
];

export const THEME_PRESETS: readonly ThemePresetMeta[] = [
  {
    id: 'studio_dark',
    group: 'dark',
    name: '影厅黑',
    shortName: '影厅黑',
    origin: '智影画布',
    badge: '默认',
    description: '石墨灰与琥珀色，给画面留出空间',
    sceneHint: '画布、调度和样片审看',
    isDark: true,
    windowBg: '#111214',
    canvasBg: '#111215',
    canvasDotColor: '#303137',
    minimapBg: '#1d1e22',
    minimapMask: 'rgba(7,8,10,.6)',
    minimapNode: '#ff875e',
    preview: {
      appBg: '#111214', sidebarBg:'#16171a', cardBg:'#1d1e22',border:'#303136',
      text:'#f4f4f5', muted:'#a6a7af', accent:'#ff875e', accentSoft:'rgba(255,119,69,.14)',
      primaryBtn:'#f5f4f2',primaryBtnText:'#17181a'
    },
    swatches:['#111214','#27282d','#ff875e','#f4f4f5'],
  },
  {
    id: 'warm_light',
    group: 'warm',
    name: '暖纸白',
    shortName: '暖纸白',
    origin: '智影画布',
    description: '温和的白色背景，适合写作与校稿',
    sceneHint: '日常全天候创作与长文阅读',
    isDark: false,
    windowBg: '#FAF9F5',
    canvasBg: '#F6F5F0',
    canvasDotColor: '#DDD9D2',
    minimapBg: '#FFFDFB',
    minimapMask: 'rgba(122, 106, 91, 0.14)',
    minimapNode: '#D97757',
    preview: {
      appBg: '#FAF9F5',
      sidebarBg: '#F3F1EF',
      cardBg: '#FFFFFF',
      border: '#E0DAD6',
      text: '#141413',
      muted: '#7A6A5B',
      accent: '#D97757',
      accentSoft: '#F6E7DF',
      primaryBtn: '#141413',
      primaryBtnText: '#FAF9F5',
    },
    swatches: ['#FAF9F5', '#F3F1EF', '#D97757', '#141413'],
  },
  {
    id: 'rose_pine_dawn',
    group: 'warm',
    name: 'Rosé Pine 晨曦暖',
    shortName: '晨曦暖',
    origin: 'Rosé Pine Dawn 配色灵感',
    description: '柔和晨曦桃白底配低饱和玫瑰红与墨紫灰字，文艺舒缓',
    sceneHint: '漫剧脚本打磨、角色设定与情绪分镜',
    isDark: false,
    windowBg: '#FAF4ED',
    canvasBg: '#F7EFE6',
    canvasDotColor: '#DFD5CE',
    minimapBg: '#FFFAF3',
    minimapMask: 'rgba(87, 82, 121, 0.12)',
    minimapNode: '#B4637A',
    preview: {
      appBg: '#FAF4ED',
      sidebarBg: '#F2E9E1',
      cardBg: '#FFFAF3',
      border: '#DFDAD9',
      text: '#575279',
      muted: '#797593',
      accent: '#B4637A',
      accentSoft: '#F5E4E8',
      primaryBtn: '#575279',
      primaryBtnText: '#FFFAF3',
    },
    swatches: ['#FAF4ED', '#F2E9E1', '#B4637A', '#575279'],
  },
  {
    id: 'everforest_light',
    group: 'warm',
    name: 'Everforest 森林纸',
    shortName: '森林纸',
    origin: 'Everforest Light 原厂护眼色板',
    description: '经典米黄护眼羊皮底配自然森林松绿，极大降低眼部疲劳',
    sceneHint: '超长时间深度伏案与精细参数调试',
    isDark: false,
    windowBg: '#FDF6E3',
    canvasBg: '#F8F2DF',
    canvasDotColor: '#D8D3BA',
    minimapBg: '#FFFDF5',
    minimapMask: 'rgba(92, 106, 114, 0.14)',
    minimapNode: '#35A77C',
    preview: {
      appBg: '#FDF6E3',
      sidebarBg: '#F4F0D9',
      cardBg: '#FFFDF5',
      border: '#E0DCC7',
      text: '#465258',
      muted: '#7A8478',
      accent: '#35A77C',
      accentSoft: '#E6F3EC',
      primaryBtn: '#35A77C',
      primaryBtnText: '#FFFFFF',
    },
    swatches: ['#FDF6E3', '#F4F0D9', '#35A77C', '#5C6A72'],
  },

  // ================= 纯净与冷调组 =================
  {
    id: 'pure_light',
    group: 'light',
    name: 'Notion 纯净白',
    shortName: 'Notion白',
    origin: 'Notion Light 配色灵感',
    description: '零色偏极简白纸与极轻暖灰侧栏，客观呈现每一帧原始色彩',
    sceneHint: '剧照校色、视觉资产验收与成片对比',
    isDark: false,
    windowBg: '#FFFFFF',
    canvasBg: '#F9F9F8',
    canvasDotColor: '#DCDCD9',
    minimapBg: '#FFFFFF',
    minimapMask: 'rgba(55, 53, 48, 0.12)',
    minimapNode: '#007BE5',
    preview: {
      appBg: '#FFFFFF',
      sidebarBg: '#F7F6F3',
      cardBg: '#FFFFFF',
      border: '#E1E1E0',
      text: '#373530',
      muted: '#787774',
      accent: '#007BE5',
      accentSoft: '#E9F3F7',
      primaryBtn: '#373530',
      primaryBtnText: '#FFFFFF',
    },
    swatches: ['#FFFFFF', '#F7F6F3', '#007BE5', '#373530'],
  },
  {
    id: 'cool_light',
    group: 'light',
    name: 'Linear 冰白冷调',
    shortName: 'Linear冷',
    origin: 'Linear Light 配色灵感',
    description: '清透北欧冰灰底与标志性 Linear 靛蓝紫强调，利落干练',
    sceneHint: '高密度工作流面板与项目全局调度',
    isDark: false,
    windowBg: '#F7F8F8',
    canvasBg: '#F4F5F7',
    canvasDotColor: '#D0D6E0',
    minimapBg: '#FFFFFF',
    minimapMask: 'rgba(34, 35, 38, 0.12)',
    minimapNode: '#5E6AD2',
    preview: {
      appBg: '#F7F8F8',
      sidebarBg: '#F3F4F5',
      cardBg: '#FFFFFF',
      border: '#E2E6EE',
      text: '#222326',
      muted: '#62666D',
      accent: '#5E6AD2',
      accentSoft: '#EEF0FB',
      primaryBtn: '#5E6AD2',
      primaryBtnText: '#FFFFFF',
    },
    swatches: ['#F7F8F8', '#FFFFFF', '#5E6AD2', '#222326'],
  },
  {
    id: 'catppuccin_latte',
    group: 'light',
    name: 'Catppuccin 拿铁',
    shortName: '拿铁浅',
    origin: 'Catppuccin Latte 配色灵感',
    description: '社区口碑第一的柔雾浅灰蓝底配清亮蓝莓强调，层次柔和',
    sceneHint: '多节点画布编排与长时间柔和浏览',
    isDark: false,
    windowBg: '#EFF1F5',
    canvasBg: '#ECEFF4',
    canvasDotColor: '#BCC0CC',
    minimapBg: '#FFFFFF',
    minimapMask: 'rgba(76, 79, 105, 0.14)',
    minimapNode: '#1E66F5',
    preview: {
      appBg: '#EFF1F5',
      sidebarBg: '#E6E9EF',
      cardBg: '#FFFFFF',
      border: '#CCD0DA',
      text: '#4C4F69',
      muted: '#6C6F85',
      accent: '#1E66F5',
      accentSoft: '#E7EEFE',
      primaryBtn: '#1E66F5',
      primaryBtnText: '#FFFFFF',
    },
    swatches: ['#EFF1F5', '#E6E9EF', '#1E66F5', '#4C4F69'],
  },

  // ================= 专业深色组 =================
  {
    id: 'dark',
    group: 'dark',
    name: 'Claude 暖炭暗房',
    shortName: 'Claude暗',
    origin: 'Anthropic Claude Dark 配色灵感',
    description: '低疲劳炭棕暗底配柔和奶白字与暖光陶土强调，夜间最舒适',
    sceneHint: '夜间长时沉浸创作、无刺眼冷蓝光',
    isDark: true,
    windowBg: '#262624',
    canvasBg: '#21211F',
    canvasDotColor: '#3D3C38',
    minimapBg: '#1E1E1C',
    minimapMask: 'rgba(0, 0, 0, 0.45)',
    minimapNode: '#F4845F',
    preview: {
      appBg: '#262624',
      sidebarBg: '#1E1E1C',
      cardBg: '#2F2F2C',
      border: '#3E3D39',
      text: '#E8E4DC',
      muted: '#A6A196',
      accent: '#F4845F',
      accentSoft: 'rgba(244, 132, 95, 0.16)',
      primaryBtn: '#E8E4DC',
      primaryBtnText: '#1A1A18',
    },
    swatches: ['#262624', '#1E1E1C', '#F4845F', '#E8E4DC'],
  },
  {
    id: 'linear_dark',
    group: 'dark',
    name: 'Linear 极夜暗黑',
    shortName: 'Linear暗',
    origin: 'Linear Dark 配色灵感',
    description: '精密阶梯式午夜深灰与 1px 微光发丝边，顶级专业工具美学',
    sceneHint: '影视剪辑质感、视频画布精修与暗光环境',
    isDark: true,
    windowBg: '#08090A',
    canvasBg: '#0C0D0F',
    canvasDotColor: '#26282E',
    minimapBg: '#141517',
    minimapMask: 'rgba(0, 0, 0, 0.55)',
    minimapNode: '#5E6AD2',
    preview: {
      appBg: '#08090A',
      sidebarBg: '#0F1011',
      cardBg: '#191A1B',
      border: '#26282E',
      text: '#F7F8F8',
      muted: '#8A8F98',
      accent: '#5E6AD2',
      accentSoft: 'rgba(94, 106, 210, 0.18)',
      primaryBtn: '#5E6AD2',
      primaryBtnText: '#FFFFFF',
    },
    swatches: ['#08090A', '#191A1B', '#5E6AD2', '#F7F8F8'],
  },
  {
    id: 'catppuccin_mocha',
    group: 'dark',
    name: 'Catppuccin 摩卡暗',
    shortName: '摩卡暗',
    origin: 'Catppuccin Mocha 配色灵感',
    description: '经典柔紫深空底配粉彩薰衣草强调，全球开发者最爱暗色之一',
    sceneHint: '夜间舒缓低对比度创作与画布串联',
    isDark: true,
    windowBg: '#1E1E2E',
    canvasBg: '#181825',
    canvasDotColor: '#3A3C52',
    minimapBg: '#181825',
    minimapMask: 'rgba(17, 17, 27, 0.52)',
    minimapNode: '#CBA6F7',
    preview: {
      appBg: '#1E1E2E',
      sidebarBg: '#181825',
      cardBg: '#26273B',
      border: '#3B3D54',
      text: '#CDD6F4',
      muted: '#A6ADC8',
      accent: '#CBA6F7',
      accentSoft: 'rgba(203, 166, 247, 0.16)',
      primaryBtn: '#CBA6F7',
      primaryBtnText: '#11111B',
    },
    swatches: ['#1E1E2E', '#181825', '#CBA6F7', '#CDD6F4'],
  },
] as const;

const VALID_THEMES = new Set<ThemePreset>(THEME_PRESETS.map((t) => t.id));

export function resolveThemePreset(input?: unknown): ThemePreset {
  if (typeof input === 'string' && VALID_THEMES.has(input as ThemePreset)) {
    return input as ThemePreset;
  }
  return DEFAULT_THEME_PRESET;
}

export function getThemeMeta(theme?: unknown): ThemePresetMeta {
  const resolved = resolveThemePreset(theme);
  return THEME_PRESETS.find((t) => t.id === resolved) || THEME_PRESETS[0];
}
