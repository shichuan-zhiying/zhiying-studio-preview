import type { SkillCategory, SkillSummary } from '@shared/types';

/** Keep the keys in sync with SkillService's registry. */
export const stages = [
  ['story', '剧本'],
  ['storyboard', '分镜'],
  ['image', '图像'],
  ['video', '视频'],
  ['sound', '声音'],
  ['accept', '质检'],
  ['viral', '拆解'],
] as const;
export type Stage = (typeof stages)[number][0];
export type Art = Stage | 'director' | 'custom';
export type Lane = Stage | 'all';
export const groups: Record<SkillCategory, string> = {
  director_suite: '导演套装',
  pipeline_style: '视听制作',
  review_qc: '评估与质检',
  viral_analysis: '参考片拆解',
  custom: '自定义',
};
export const filters = {
  all: '全部技能',
  pinned: '我的收藏',
  drafts: '有草稿',
  user: '我添加的',
  override: '已改内置',
  enabled: '已启用',
  disabled: '已停用',
  ...groups,
};
export type SkillFilter = keyof typeof filters;
export const sourceNames = { builtin: '内置', override: '已改内置', user: '我添加的' };

export function stageText(values: string[]) {
  return values.map((key) => stages.find(([value]) => key === value)?.[1] || key).join(' · ');
}
export function stageArt(stage?: string): Art {
  return stages.find(([key]) => key === stage)?.[0] ?? 'custom';
}

interface Profile {
  art: Art;
  title: string;
  about: string;
  example: string;
}

// Human-readable shortcuts for the packaged skills. Never replace a custom author's own title or text.
const catalog = new Map<string, Profile>();
function introduce(id: string, art: Art, title: string, about: string, example: string) {
  catalog.set(id, { art, title, about, example });
}
introduce(
  'short-drama-director',
  'director',
  '漫剧全流程导演',
  '把故事拆成剧本、拍摄分镜和角色资产，再逐镜整理出视频提示词。',
  '我想拍一集 60 秒的悬疑漫剧。末班车上，售票员发现所有乘客都拿着同一张车票。先给我两个开场和一个反转，等我选好再拆分镜。'
);
introduce(
  'sd-script-engine',
  'story',
  '剧本创作与小说改编',
  '从故事大纲或小说章节中提炼人物动机、冲突和分集悬念，写成可表演的剧本。',
  '把下面一章改成 90 秒短剧。保留主角的秘密，用动作代替内心独白，最后留一个能接下一集的悬念。'
);
introduce(
  'sd-storyboard-engine',
  'storyboard',
  '短剧分镜设计',
  '把台词、表演和机位拆到具体镜头，安排镜头时长与前后衔接。',
  '把这段两人对峙的剧本拆成 8 个镜头。前半段交代两人的距离，后半段用近景揭示谎言，写清每镜的视线和切点。'
);
introduce(
  'drama-scene-blocking',
  'storyboard',
  '场景与站位连续性',
  '固定场景地标、人物站位和视线方向，检查正反打、走位与首帧的一致性。',
  '给这场便利店夜戏画一份俯视站位说明。收银台固定在画面右侧，标出三个人物的进出路线，逐镜检查有没有跳轴。'
);
introduce(
  'drama-asset-image-prompts',
  'image',
  '角色与场景出图',
  '把剧本里的角色、场景、道具整理成资产清单，分别编写可复用的图片提示词。',
  '拆出第一集反复出现的角色、场景和道具。先写女主角正面、侧面和背面的统一设定，再补两套表情和服装细节。'
);
introduce(
  'anime-2d-style-layer',
  'image',
  '二维手绘风格',
  '统一线条、色块和光影，减少人物设定与场景之间的画风漂移。',
  '将这组分镜改成干净的二维手绘画风。角色保留细描边，阴影控制在两级，夜景只用一处暖光。请逐句改写图片提示词。'
);
introduce(
  'seedance-storyboard-s1',
  'video',
  'Seedance 电影分镜',
  '将剧本和镜头设想写成中文电影分镜提示词，明确动作、节奏与运镜。',
  '把雨夜追车这段写成 3 个连续镜头的 Seedance 视频提示词。每镜注明起始构图、动作节拍、机位变化和结尾姿态。'
);
introduce(
  'drama-sound-music-prompts',
  'sound',
  '音效与配乐设计',
  '按分镜时间码安排环境声、动作音效与音乐进出点，给对白留出空间。',
  '根据这份分镜表做逐镜声音清单。门铃响起前先抽掉配乐，保留冰箱的低鸣。把环境声、拟音和音乐分开列出。'
);
introduce(
  'suno-engineer',
  'sound',
  'Suno 配乐提示词',
  '把情绪、配器和节奏变化转成分段配乐指令，标出关键的音乐卡点。',
  '这场戏从试探变成追逐。帮我写两段纯器乐提示词，前段以克制的弦乐铺底，后段加入鼓点，给出衔接方案。'
);
introduce(
  'drama-quality-review',
  'accept',
  '漫剧画面评审',
  '对照分镜检查首帧、提示词和成片，按镜头列出问题与可执行的修改建议。',
  '逐镜检查角色服装、道具和光源的一致性。请把会影响剧情理解的问题排在前面，并写出每镜最小改动方案。'
);
introduce(
  'drama-evaluator',
  'accept',
  '竖屏故事评估',
  '评估故事冲突、节奏与竖屏改编潜力，找出影响观众继续观看的关键段落。',
  '从前 3 秒的吸引力、人物目标和结尾反转三个角度审读这版故事。指出最值得保留的一场，以及第一处需要改写的地方。'
);
introduce(
  'short-drama-review',
  'accept',
  '短剧项目审查',
  '从故事、剧本和分镜一路检查到成片素材，标注依据、风险与修改顺序。',
  '做一次交片前检查。分清已核实的问题和缺少素材而无法判断的部分，按严重程度列出镜号、证据和建议。'
);
introduce(
  'viral-video-decomposer',
  'viral',
  '参考片结构分析',
  '按时间段拆解参考视频的开场、信息点、情绪转折和镜头结构。',
  '拆解这条参考片的前 15 秒。记录每次切镜、信息揭露和声音变化，解释观众为什么会继续看。'
);
introduce(
  'viral-video-deconstructor',
  'viral',
  '短视频拆解与改写',
  '从参考片中提炼叙事节奏和情绪结构，再用原创人物、场景与冲突重写。',
  '提炼这条参考片的叙事节奏，用完全不同的职业和人物关系创作一版原创故事。给我两种不同的结尾。'
);
introduce(
  'sd-decision-engine',
  'storyboard',
  '导演与镜头选型',
  '根据题材与表演重点选择镜头语言，为景别、节奏与运镜取舍给出依据。',
  '同一场告别戏，分别给出长镜头和正反打方案。比较两种方案的信息量、情绪距离与制作难度。'
);
introduce(
  'sd-combat-engine',
  'storyboard',
  '动作戏分镜',
  '拆解攻防动作和空间关系，保持方向、速度与动作衔接清晰。',
  '把两人在走廊争夺钥匙的动作分成五拍。先交代钥匙的位置，再写出每拍的重心、视线和手部动作。'
);
introduce(
  'sd-real-engine',
  'storyboard',
  '真人动作设计',
  '为真人动作场景安排机位、身体重心和动作节拍，突出可信的受力与反应。',
  '设计一段两人错身躲避的写实动作。限制在固定走廊内，每个镜头写清脚步、重心和停顿。'
);
introduce(
  'sd-xuanhuan-engine',
  'storyboard',
  '玄幻动作设计',
  '把玄幻场面的运动轨迹、能量变化与角色反应拆成清晰可视的分镜。',
  '设计一段御剑掠过山谷的戏。先让观众看清人与山峰的尺度，再用两个动作镜头表现转向和减速。'
);
introduce(
  'sd-asset-engine',
  'image',
  '美术资产规划',
  '规划整集所需的人物与场景设定，梳理出图顺序和可复用的素材。',
  '根据剧本列出美术资产计划。优先安排重复使用的关键场景，注明哪些角色造型需要独立生成。'
);
introduce(
  'sd-feed-engine',
  'video',
  '视频提示词交付',
  '整理分镜、参考素材及生成参数，逐镜核对模型需要的输入。',
  '将这场戏的分镜整理为逐镜生成清单。标记每张参考图负责锁定什么，检查有无缺失的首尾帧和角色设定。'
);
introduce(
  'sd-qc-engine',
  'accept',
  '成片连续性质检',
  '检查前后镜头的动作、位置、服装和道具状态，定位需要返修的片段。',
  '先列出相邻镜头的交接状态，再找出姿势、道具位置或服装突然改变的地方，按镜号给出返修建议。'
);
introduce(
  'sd-recon-engine',
  'viral',
  '素材采风与对标',
  '梳理参考素材的来源、可借鉴手法与创作边界，确定前期调研方向。',
  '整理我提供的参考素材，把视觉手法、叙事节奏和需要另行确认的授权问题分开列出。'
);

const order = Array.from(catalog.keys());
export function profile(skill: SkillSummary): Profile {
  const original = catalog.get(skill.name);
  if (original && skill.source === 'builtin') return original;
  const title = skill.title.trim() || skill.name;
  const localTitle =
    skill.source === 'override' && title.startsWith(skill.name + ' · ')
      ? title.slice(skill.name.length + 3) || title
      : title;
  const about = skill.description.trim() || '这份技能使用自定义执行规则。打开技能原文查看具体要求。';
  return {
    art: skill.source === 'override' && original ? original.art : stageArt(skill.boundStages[0]),
    title:
      skill.source === 'override' && original && title.startsWith('漫剧老李 AIGC 全流程 Skill · V7.5.0-SLIM')
        ? original.title
        : localTitle,
    about,
    example: '',
  };
}
export function browseSkills(
  items: SkillSummary[],
  query: string,
  filter: SkillFilter,
  lane: Lane,
  pins: ReadonlySet<string>,
  drafted: ReadonlySet<string>
) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = (item: SkillSummary) => {
    switch (filter) {
      case 'pinned':
        return pins.has(item.name);
      case 'drafts':
        return drafted.has(item.name);
      case 'enabled':
        return item.enabled;
      case 'disabled':
        return !item.enabled;
      case 'user':
        return item.source === 'user';
      case 'override':
        return item.source === 'override';
      case 'all':
        return true;
      default:
        return item.category === filter;
    }
  };
  const pool = items.filter((s) => {
    if (!matches(s)) return false;
    if (!terms.length) return true;
    const p = profile(s);
    const text = [
      p.title,
      p.about,
      s.title,
      s.description,
      s.name,
      stageText(s.boundStages),
      groups[s.category],
      sourceNames[s.source],
    ]
      .join(' ')
      .toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const counts = new Map<Lane, number>([['all', pool.length]]);
  for (const [key] of stages) counts.set(key, pool.filter((s) => s.boundStages.includes(key)).length);
  const rank = (s: SkillSummary) => {
    const i = order.indexOf(s.name);
    return i < 0 ? -1 : i;
  };
  const rows = pool
    .filter((s) => lane === 'all' || s.boundStages.includes(lane))
    .sort(
      (a, b) =>
        Number(pins.has(b.name)) - Number(pins.has(a.name)) ||
        rank(a) - rank(b) ||
        a.title.localeCompare(b.title, 'zh-CN')
    );
  return { rows, counts };
}

export function skillNameError(name: string, existing: SkillSummary[]) {
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(name)) return '标识须为 2 到 64 位英文字母、数字、短横线或下划线。';
  if (
    /^(con|prn|aux|nul|com\d|lpt\d|__proto__|constructor|prototype|toString|hasOwnProperty|valueOf)$/i.test(
      name
    )
  )
    return '这个标识被系统保留，请换一个。';
  if (existing.some((s) => s.name.toLowerCase() === name.toLowerCase()))
    return '已有同名技能，请换一个标识。';
  return '';
}
export function nextId(items: SkillSummary[]) {
  const ids = new Set(items.map((x) => x.name.toLowerCase()));
  let n = 1;
  while (ids.has('my-skill-' + String(n).padStart(2, '0'))) n++;
  return 'my-skill-' + String(n).padStart(2, '0');
}
export function newSource(id: string, title: string, goal: string, task: string[]) {
  const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  const intent = clean(goal) || '按「' + clean(title) + '」的要求整理创作素材并给出可执行的制作建议。';
  // The host parser reads a single quoted line. Keep the user's original punctuation in the body.
  const description = intent.replace(/"/g, '”').replace(/\\/g, '／');
  return [
    '---',
    'name: ' + id,
    'description: "' + description + '"',
    'version: "1.0.0"',
    '---',
    '',
    '# ' + clean(title),
    '',
    '## 创作目标',
    goal.trim() || intent,
    '',
    '## 执行步骤',
    '- 先核对已提供的素材、目标受众和交付格式。',
    '- ' +
      (task.length ? '结合' + stageText(task) + '阶段的创作目标，' : '') +
      '逐项检查已有内容，注明需要补充的信息。',
    '- 保留已经确定的人物设定与关键情节，列出具体可执行的修改。',
    '',
    '## 输出要求',
    '先给简短结论，再按制作顺序列出结果与待确认项。',
    '',
  ].join('\n');
}

export function folderName(path: string) {
  return (
    path
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .at(-1) || ''
  );
}
export function overlapsSkillFolder(source: string, userDir: string) {
  const clean = (s: string) =>
    s.trim().replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').normalize('NFC').toLowerCase();
  const name = clean(folderName(source));
  if (!name || !userDir) return false;
  const dir = clean(source),
    target = clean(userDir) + '/' + name;
  return dir === target || dir.startsWith(target + '/') || target.startsWith(dir + '/');
}

export interface Heading {
  label: string;
  offset: number;
  line: number;
}
export function headings(text: string): Heading[] {
  const entries: Heading[] = [];
  let offset = 0,
    fence = '';
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const code = line.match(/^\s*(```|~~~)/);
    if (code && (!fence || fence === code[1])) fence = fence ? '' : code[1];
    if (!fence) {
      const match = line.match(/^##\s+(.+?)\s*$/);
      if (match) entries.push({ label: match[1].replace(/[*_`]/g, ''), offset, line: i + 1 });
    }
    offset += line.length + 1;
  }
  return entries;
}
export function formatStamp(value: string) {
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '暂无时间记录';
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    d.getFullYear() +
    '.' +
    pad(d.getMonth() + 1) +
    '.' +
    pad(d.getDate()) +
    ' ' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes())
  );
}
