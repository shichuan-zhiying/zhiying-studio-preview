import type { CanvasFlowEdge, CanvasFlowNode, CanvasNodeKind } from '@shared/canvas-types';
import { autoLayoutCanvasNodes } from '@shared/canvas-dag';

export interface VisualCardOption {
  value: string;
  label: string;
  desc: string;
  gradient: string;
}

export const MOKE_CATEGORIES = [
  '不限',
  '电影感',
  '世界观九方面',
  '视觉构图九拍',
  '杜可风技法',
] as const;

export const COLOR_PRESET_CARDS: VisualCardOption[] = [
  { value: '不限', label: '不限', desc: '由模型自由配色', gradient: 'linear-gradient(135deg,#e7e5df,#cfd4dc)' },
  { value: '暖色调', label: '暖色调', desc: '金黄夕阳 · 温暖治愈', gradient: 'linear-gradient(135deg,#fb923c,#f59e0b,#fde047)' },
  { value: '冷色调', label: '冷色调', desc: '青蓝夜色 · 冷静克制', gradient: 'linear-gradient(135deg,#1d4ed8,#0284c7,#67e8f9)' },
  { value: '高饱和', label: '高饱和', desc: '赛博撞色 · 鲜艳醒目', gradient: 'linear-gradient(135deg,#ec4899,#8b5cf6,#06b6d4)' },
  { value: '低饱和', label: '低饱和', desc: '莫兰迪 · 高级电影灰', gradient: 'linear-gradient(135deg,#94a3b8,#cbd5e1,#d6d3d1)' },
  { value: '黑白', label: '黑白', desc: '高反差胶片单色质感', gradient: 'linear-gradient(135deg,#18181b,#52525b,#e4e4e7)' },
];

export const STYLE_PRESET_CARDS: VisualCardOption[] = [
  { value: '不限', label: '不限', desc: '贴合描述自动匹配', gradient: 'linear-gradient(135deg,#e7e5df,#d4d1c7)' },
  { value: '扁平插画', label: '扁平插画', desc: '轻快矢量 · 绘本视觉', gradient: 'linear-gradient(135deg,#34d399,#60a5fa)' },
  { value: '科技感', label: '科技感', desc: '全息霓虹 · 未来机能', gradient: 'linear-gradient(135deg,#312e81,#4f46e5,#22d3ee)' },
  { value: '写实摄影', label: '写实摄影', desc: '35mm 胶片 · 真实光影', gradient: 'linear-gradient(135deg,#78350f,#b45309,#f59e0b)' },
  { value: '国风', label: '国风', desc: '东方水墨 · 古韵留白', gradient: 'linear-gradient(135deg,#0f766e,#14b8a6,#f5f5f4)' },
  { value: '3D渲染', label: '3D渲染', desc: 'UE5 体积光 · 精致材质', gradient: 'linear-gradient(135deg,#7c3aed,#c084fc,#f472b6)' },
];

export const MOVE_PRESET_CARDS: VisualCardOption[] = [
  { value: '不限', label: '不限', desc: '按描述自然运动', gradient: 'linear-gradient(135deg,#e7e5df,#d6d3cb)' },
  { value: '推镜', label: '推镜', desc: '缓缓推进聚焦主体', gradient: 'linear-gradient(135deg,#2563eb,#60a5fa)' },
  { value: '拉镜', label: '拉镜', desc: '向后拉远展现环境', gradient: 'linear-gradient(135deg,#0d9488,#5eead4)' },
  { value: '摇镜', label: '摇镜', desc: '水平横移交代空间', gradient: 'linear-gradient(135deg,#d97706,#fcd34d)' },
  { value: '跟拍', label: '跟拍', desc: '紧随人物动作前行', gradient: 'linear-gradient(135deg,#dc2626,#fb7185)' },
  { value: '环绕', label: '环绕', desc: '360° 轨道旋转大片感', gradient: 'linear-gradient(135deg,#7c3aed,#a78bfa)' },
  { value: '固定机位', label: '固定机位', desc: '三脚架稳拍突出表演', gradient: 'linear-gradient(135deg,#475569,#94a3b8)' },
];

export const ASPECT_RATIO_OPTIONS = ['1:1', '3:4', '4:3', '16:9', '9:16', '2:3', '3:2', '21:9'] as const;
export const VIDEO_DURATION_OPTIONS = [5, 10, 15] as const;

export const COMFY_SAMPLERS = [
  'euler',
  'euler_ancestral',
  'heun',
  'heunpp2',
  'dpm_2',
  'dpm_2_ancestral',
  'lms',
  'dpm_fast',
  'dpm_adaptive',
  'dpmpp_2s_ancestral',
  'dpmpp_sde',
  'dpmpp_2m',
  'dpmpp_2m_sde',
  'dpmpp_3m_sde',
  'uni_pc',
] as const;

export const COMFY_SCHEDULERS = [
  'normal',
  'karras',
  'exponential',
  'sgm_uniform',
  'simple',
  'ddim_uniform',
  'beta',
] as const;

export const AGENT_SLASH_SKILLS = [
  {
    cmd: '/创作分镜',
    label: '/创作分镜',
    desc: '根据剧情自动搭出分镜图 + 运镜视频流',
    template: '/创作分镜 请为我搭建一套包含文本、分镜提示词扩写、关键帧生图和视频生成的完整节点流：',
  },
  {
    cmd: '/剧本开发',
    label: '/剧本开发',
    desc: '把一句脑洞扩展为短剧分场剧本与核心角色',
    template: '/剧本开发 把下面这个点子拆解成短剧剧本节点与角色设定流：',
  },
  {
    cmd: '/视频反解',
    label: '/视频反解',
    desc: '拆解爆款视频的节奏、景别与复刻节点流',
    template: '/视频反解 帮我拆解这个参考视频的镜头结构，并生成可复刻的节点流：',
  },
  {
    cmd: '/全流程广告片导演',
    label: '/全流程广告片导演',
    desc: '产品卖点 → 双风格主视觉 → 商业成片视频',
    template: '/全流程广告片导演 为以下产品搭建全流程商业广告片画布工作流：',
  },
  {
    cmd: '/剧情短片',
    label: '/剧情短片',
    desc: '高情绪反差剧情短片：故事→画面→连贯视频',
    template: '/剧情短片 设计一支 15 秒高反转剧情短片的完整画布节点流：',
  },
] as const;

export interface PresetTutorialStep {
  nodeId: string;
  title: string;
  tip: string;
}

export interface PresetTutorial {
  id: string;
  name: string;
  subtitle: string;
  nodes: CanvasFlowNode[];
  edges: CanvasFlowEdge[];
  steps: PresetTutorialStep[];
}

/**
 * 原版智影画布「示例」图：雨夜霓虹街头喝茶的熊猫
 */
export function buildZhiyingExampleGraph(): { nodes: CanvasFlowNode[]; edges: CanvasFlowEdge[] } {
  const stamp = Date.now().toString(36);
  const tId = `ex_text_${stamp}`;
  const lId = `ex_llm_${stamp}`;
  const iId = `ex_img_${stamp}`;
  return {
    nodes: [
      {
        id: tId,
        type: 'studioNode',
        position: { x: 80, y: 150 },
        data: {
          kind: 'text',
          title: '文本输入 / 提示词',
          prompt: '一只穿着唐装的大熊猫，在雨夜赛博霓虹街头路边摊悠闲喝茶，热气腾腾，电影级景深。',
          status: 'idle',
        },
      },
      {
        id: lId,
        type: 'studioNode',
        position: { x: 430, y: 150 },
        data: {
          kind: 'llm',
          title: 'LLM 提示词扩写',
          systemPrompt: '将简短中文创意扩写成电影级光影、材质、镜头焦段齐全的高质量生图提示词。',
          prompt: '结合上游创意，补全镜头景别、霓虹倒影、雨滴细节与温暖茶烟的冷暖反差。',
          status: 'idle',
        },
      },
      {
        id: iId,
        type: 'studioNode',
        position: { x: 800, y: 120 },
        data: {
          kind: 'image_gen',
          title: '图像生成 · 雨夜熊猫喝茶',
          prompt: '雨夜赛博霓虹街头，身穿深红织金唐装的大熊猫在木桌前手捧青瓷茶杯品茶，暖黄茶烟与青蓝霓虹雨夜形成电影级冷暖对比，35mm浅景深摄影。',
          status: 'idle',
          aspectRatio: '16:9',
          colorPreset: '冷色调',
          stylePreset: '写实摄影',
          mokeCat: '电影感',
          modelId: 'gpt-image-2',
        },
      },
    ],
    edges: [
      { id: `e_${tId}_${lId}`, source: tId, target: lId, label: '文本输入' },
      { id: `e_${lId}_${iId}`, source: lId, target: iId, label: '扩写提示词' },
    ],
  };
}

/**
 * 原版智影画布 3 套「预设教程」（含分步互动高亮引导）
 */
export function buildPresetTutorials(): PresetTutorial[] {
  return [
    {
      id: 'tut_basic_image',
      name: '入门：一句话出图',
      subtitle: '文本输入 → LLM 扩写 → 图像生成（3 步零基础上手）',
      nodes: [
        {
          id: 'tut1_text',
          type: 'studioNode',
          position: { x: 70, y: 150 },
          data: {
            kind: 'text',
            title: '文本输入 / 提示词',
            prompt: '清晨薄雾里的江南古镇石桥，一位撑油纸伞的汉服少女缓步走过，水面映出晨光。',
            status: 'idle',
          },
        },
        {
          id: 'tut1_llm',
          type: 'studioNode',
          position: { x: 420, y: 150 },
          data: {
            kind: 'llm',
            title: 'LLM 扩写润色',
            systemPrompt: '将输入语句扩写成细节饱满的画面提示词，包含构图、光影与氛围。',
            prompt: '根据上游文本扩写清晨水墨电影感细节。',
            status: 'idle',
          },
        },
        {
          id: 'tut1_img',
          type: 'studioNode',
          position: { x: 780, y: 120 },
          data: {
            kind: 'image_gen',
            title: '图像生成 · 江南晨雾',
            prompt: '清晨薄雾中的江南水乡石桥，汉服少女手撑竹骨油纸伞回眸微笑，金色晨光穿透雾气，国风电影构图。',
            status: 'idle',
            aspectRatio: '16:9',
            colorPreset: '暖色调',
            stylePreset: '国风',
            mokeCat: '电影感',
          },
        },
      ],
      edges: [
        { id: 'et1_1', source: 'tut1_text', target: 'tut1_llm', label: '想法输入' },
        { id: 'et1_2', source: 'tut1_llm', target: 'tut1_img', label: '扩写生图' },
      ],
      steps: [
        {
          nodeId: 'tut1_text',
          title: '第 1 步：输入一句话创意',
          tip: '在左侧「文本输入」卡片中直接修改你的画面想法，零基础直接说大白话就行。',
        },
        {
          nodeId: 'tut1_llm',
          title: '第 2 步：让 LLM 自动补全电影细节',
          tip: '点击中间「LLM 扩写」卡片上的 ▶ 按钮，AI 会自动把大白话润色为专业画面提示词。',
        },
        {
          nodeId: 'tut1_img',
          title: '第 3 步：在生成面板点选配色与风格出图',
          tip: '选中右侧「图像生成」卡片，在生成面板点选配色/风格/比例，点击蓝色「生成 ↑」即可出图！',
        },
      ],
    },
    {
      id: 'tut_drama_video',
      name: '短剧分镜：剧情→画面→视频',
      subtitle: '文本剧情 → LLM 拆镜 → 关键帧生图 → 动态视频生成',
      nodes: [
        {
          id: 'tut2_text',
          type: 'studioNode',
          position: { x: 60, y: 160 },
          data: {
            kind: 'text',
            title: '文本 · 剧情大纲',
            prompt: '雨夜悬崖边，银发剑客缓缓拔出长剑，雷电照亮身后千军万马。',
            status: 'idle',
          },
        },
        {
          id: 'tut2_llm',
          type: 'studioNode',
          position: { x: 390, y: 160 },
          data: {
            kind: 'llm',
            title: 'LLM 分镜提示词扩写',
            systemPrompt: '将剧情拆成高张力的单镜头首帧描述与运镜节奏。',
            prompt: '强化闪电冷光、雨丝飞溅与拔剑瞬间特写。',
            status: 'idle',
          },
        },
        {
          id: 'tut2_img',
          type: 'studioNode',
          position: { x: 720, y: 140 },
          data: {
            kind: 'image_gen',
            title: '图像生成 · 首帧定妆',
            prompt: '雨夜悬崖，银发玄衣剑客侧身拔剑，苍白闪电划破夜空勾勒剑锋寒光，竖屏国漫大片质感。',
            status: 'idle',
            aspectRatio: '9:16',
            colorPreset: '冷色调',
            stylePreset: '3D渲染',
            mokeCat: '视觉构图九拍',
          },
        },
        {
          id: 'tut2_vid',
          type: 'studioNode',
          position: { x: 1060, y: 140 },
          data: {
            kind: 'video_gen',
            title: '视频生成 · 5秒高燃拔剑',
            prompt: '0-2秒雨水顺剑刃滑落，剑客眼神骤然凌厉；2-5秒急速环绕推镜，长剑出鞘激发蓝色电弧。',
            status: 'idle',
            aspectRatio: '9:16',
            durationSec: 5,
            colorPreset: '冷色调',
            stylePreset: '3D渲染',
            movePreset: '环绕',
          },
        },
      ],
      edges: [
        { id: 'et2_1', source: 'tut2_text', target: 'tut2_llm', label: '剧情输入' },
        { id: 'et2_2', source: 'tut2_llm', target: 'tut2_img', label: '首帧提示词' },
        { id: 'et2_3', source: 'tut2_img', target: 'tut2_vid', label: '首帧图生视频' },
      ],
      steps: [
        {
          nodeId: 'tut2_text',
          title: '第 1 步：写下你的短剧高潮片段',
          tip: '先在文本节点写一句冲突感强的剧情描述，支持随时改动。',
        },
        {
          nodeId: 'tut2_llm',
          title: '第 2 步：扩写镜头语言',
          tip: '运行 LLM 节点，让大脑自动补充景别、光影与情绪细节。',
        },
        {
          nodeId: 'tut2_img',
          title: '第 3 步：生成关键首帧（可进 3D 导演台摆机位）',
          tip: '在图像生成面板里可点击「🎬 导演台」用 3D 人偶定机位并回传参考图。',
        },
        {
          nodeId: 'tut2_vid',
          title: '第 4 步：设置运镜与时长一键生视频',
          tip: '选中视频节点，挑选「环绕/推镜」运镜与 5/10/15 秒时长，点击「生成 ↑」或顶部「▶ 运行节点图」。',
        },
      ],
    },
    {
      id: 'tut_ecom_dual',
      name: '电商主图：卖点→双风格并行',
      subtitle: '产品卖点 → LLM 提炼 → 写实棚拍 + 科技感双方案并行出图',
      nodes: [
        {
          id: 'tut3_text',
          type: 'studioNode',
          position: { x: 70, y: 200 },
          data: {
            kind: 'text',
            title: '文本 · 产品核心卖点',
            prompt: '旗舰降噪无线耳机，哑光钛灰金属机身，主打静谧空间感与旗舰音质。',
            status: 'idle',
          },
        },
        {
          id: 'tut3_llm',
          type: 'studioNode',
          position: { x: 410, y: 200 },
          data: {
            kind: 'llm',
            title: 'LLM 卖点转视觉脚本',
            systemPrompt: '将产品卖点转换为商业广告棚拍的材质光影与构图描述。',
            prompt: '突出金属拉丝质感、悬浮构图与干净的商业高级感。',
            status: 'idle',
          },
        },
        {
          id: 'tut3_img_a',
          type: 'studioNode',
          position: { x: 770, y: 60 },
          data: {
            kind: 'image_gen',
            title: '方案 A · 极简写实棚拍',
            prompt: '哑光钛灰无线耳机置于浅色岩石台面，柔和侧逆商业棚拍光，极简高级构图，微距产品摄影。',
            status: 'idle',
            aspectRatio: '3:4',
            colorPreset: '低饱和',
            stylePreset: '写实摄影',
            mokeCat: '电影感',
          },
        },
        {
          id: 'tut3_img_b',
          type: 'studioNode',
          position: { x: 770, y: 340 },
          data: {
            kind: 'image_gen',
            title: '方案 B · 悬浮声波科技感',
            prompt: '哑光钛灰无线耳机在深蓝光晕中悬浮，四周环绕细腻玻璃质感透明声波纹，未来科技感 3D 渲染。',
            status: 'idle',
            aspectRatio: '3:4',
            colorPreset: '冷色调',
            stylePreset: '科技感',
            mokeCat: '视觉构图九拍',
          },
        },
      ],
      edges: [
        { id: 'et3_1', source: 'tut3_text', target: 'tut3_llm', label: '卖点输入' },
        { id: 'et3_2', source: 'tut3_llm', target: 'tut3_img_a', label: '分支A' },
        { id: 'et3_3', source: 'tut3_llm', target: 'tut3_img_b', label: '分支B' },
      ],
      steps: [
        {
          nodeId: 'tut3_text',
          title: '第 1 步：填入你的商品与核心卖点',
          tip: '写下产品材质、颜色和想突出的核心卖点。',
        },
        {
          nodeId: 'tut3_llm',
          title: '第 2 步：一份文案同时驱动两条分支',
          tip: '中间节点会同时连接下方两张图像节点，修改一次卖点即可双方案同步更新。',
        },
        {
          nodeId: 'tut3_img_a',
          title: '第 3 步：点击顶部「▶ 运行节点图」并行产出双风格',
          tip: '同层级的两个图像节点会自动并发执行，可在右上角「● 并发」查看实时进度！',
        },
      ],
    },
  ];
}

function inferAspectFromDims(w?: number, h?: number): string {
  if (!w || !h || w <= 0 || h <= 0) return '1:1';
  const ratio = w / h;
  const table: Array<{ label: string; r: number }> = [
    { label: '1:1', r: 1 },
    { label: '3:4', r: 3 / 4 },
    { label: '4:3', r: 4 / 3 },
    { label: '16:9', r: 16 / 9 },
    { label: '9:16', r: 9 / 16 },
    { label: '2:3', r: 2 / 3 },
    { label: '3:2', r: 3 / 2 },
    { label: '21:9', r: 21 / 9 },
  ];
  let best = table[0];
  let bestDiff = Math.abs(ratio - best.r);
  for (const item of table) {
    const diff = Math.abs(ratio - item.r);
    if (diff < bestDiff) {
      best = item;
      bestDiff = diff;
    }
  }
  return best.label;
}

export interface ImportedCanvasGraph {
  sourceFormat: 'studio' | 'comfy_ui' | 'comfy_api';
  summary: string;
  nodes: CanvasFlowNode[];
  edges: CanvasFlowEdge[];
}

/**
 * 修复原版智影画布导入 ComfyUI 工作流 Bug：
 * 同时兼容 ① 本软件/智影画布导出 JSON、② ComfyUI 完整 UI 工作流 JSON、③ ComfyUI API Prompt JSON
 */
export function parseImportedCanvasJson(rawJsonText: string): ImportedCanvasGraph {
  const parsed = JSON.parse(rawJsonText) as Record<string, unknown>;
  const stamp = Date.now().toString(36);

  // 情况 1：本软件或原版智影画布导出的 JSON（nodes 为数组且含 studioNode 或原版 type）
  if (Array.isArray(parsed.nodes) && !Array.isArray(parsed.links)) {
    const rawNodes = parsed.nodes as Array<Record<string, unknown>>;
    const rawEdges = Array.isArray(parsed.edges) ? (parsed.edges as Array<Record<string, unknown>>) : [];
    const kindAlias: Record<string, CanvasNodeKind> = {
      text: 'text',
      llm: 'llm',
      refine: 'refine',
      image: 'image_gen',
      image_gen: 'image_gen',
      video: 'video_gen',
      video_gen: 'video_gen',
      comfy: 'comfy',
      media: 'media',
      script: 'script',
      asset: 'asset',
      grid_deduce: 'grid_deduce',
      frame_bridge: 'frame_bridge',
      director_3d: 'director_3d',
      audio_voice: 'audio_voice',
    };

    const idMap = new Map<string, string>();
    const nodes: CanvasFlowNode[] = rawNodes.map((rn, idx) => {
      const oldId = String(rn.id ?? `n_${idx}`);
      const newId = `imp_${stamp}_${idx}`;
      idMap.set(oldId, newId);
      const dataObj = (rn.data as Record<string, unknown>) || rn;
      const rawKind = String(dataObj.kind || rn.type || 'image_gen');
      const kind: CanvasNodeKind = kindAlias[rawKind] ?? 'image_gen';
      const pos = (rn.position as { x?: number; y?: number }) || {
        x: Number(rn.x ?? 80 + (idx % 3) * 340),
        y: Number(rn.y ?? 90 + Math.floor(idx / 3) * 260),
      };
      return {
        id: newId,
        type: 'studioNode',
        position: { x: Number(pos.x || 0), y: Number(pos.y || 0) },
        data: {
          ...(dataObj as Record<string, unknown>),
          kind,
          title: String(dataObj.title || rn.label || `导入节点 ${idx + 1}`),
          prompt: String(dataObj.prompt || dataObj.text || ''),
          status: 'idle',
        },
      };
    });

    const edges: CanvasFlowEdge[] = [];
    rawEdges.forEach((re, idx) => {
      const src = idMap.get(String(re.source ?? re.from ?? ''));
      const tgt = idMap.get(String(re.target ?? re.to ?? ''));
      if (src && tgt && src !== tgt) {
        edges.push({
          id: `imp_e_${stamp}_${idx}`,
          source: src,
          target: tgt,
          label: typeof re.label === 'string' ? re.label : undefined,
        });
      }
    });

    return {
      sourceFormat: 'studio',
      summary: `已导入画布文件（${nodes.length} 个节点，${edges.length} 条连线）`,
      nodes,
      edges,
    };
  }

  // 情况 2：ComfyUI UI 导出格式（包含 nodes 数组 + links 数组）
  if (Array.isArray(parsed.nodes) && Array.isArray(parsed.links)) {
    const comfyNodes = parsed.nodes as Array<Record<string, unknown>>;
    const comfyLinks = parsed.links as Array<unknown[]>;
    const idMap = new Map<string, string>();

    let extractedModelId = '';
    let extractedRatio = '16:9';
    let extractedNeg = '';

    for (const cn of comfyNodes) {
      const ctype = String(cn.type || '');
      const wv = Array.isArray(cn.widgets_values) ? cn.widgets_values : [];
      if (/CheckpointLoader|UNETLoader/i.test(ctype) && typeof wv[0] === 'string') {
        extractedModelId = wv[0];
      }
      if (/EmptyLatentImage|ResolutionSelector/i.test(ctype)) {
        const w = Number(wv[0]);
        const h = Number(wv[1]);
        if (w > 0 && h > 0) extractedRatio = inferAspectFromDims(w, h);
      }
      if (/CLIPTextEncode/i.test(ctype) && /neg/i.test(String(cn.title || ''))) {
        if (typeof wv[0] === 'string') extractedNeg = wv[0];
      }
    }

    const nodes: CanvasFlowNode[] = comfyNodes.map((cn, idx) => {
      const oldId = String(cn.id ?? idx);
      const newId = `cfy_${stamp}_${oldId}`;
      idMap.set(oldId, newId);
      const ctype = String(cn.type || 'ComfyNode');
      const title = String(cn.title || ctype);
      const wv = Array.isArray(cn.widgets_values) ? cn.widgets_values : [];
      const posArr = Array.isArray(cn.pos) ? (cn.pos as number[]) : [80 + idx * 320, 120];
      const pos = { x: Number(posArr[0] || 80), y: Number(posArr[1] || 120) };

      if (/CLIPTextEncode/i.test(ctype)) {
        return {
          id: newId,
          type: 'studioNode',
          position: pos,
          data: {
            kind: 'text',
            title: title || 'CLIP 提示词',
            prompt: typeof wv[0] === 'string' ? wv[0] : '',
            status: 'idle',
          },
        };
      }

      if (/KSampler/i.test(ctype)) {
        // 标准 KSampler widgets_values: [seed, control_after_generate, steps, cfg, sampler_name, scheduler, denoise]
        const seed = typeof wv[0] === 'number' ? wv[0] : undefined;
        const offset = typeof wv[1] === 'string' ? 1 : 0;
        const steps = Number(wv[1 + offset] || 25);
        const cfg = Number(wv[2 + offset] || 7);
        const sampler = typeof wv[3 + offset] === 'string' ? String(wv[3 + offset]) : 'dpmpp_2m';
        const scheduler = typeof wv[4 + offset] === 'string' ? String(wv[4 + offset]) : 'karras';
        const denoise = Number(wv[5 + offset] ?? 1);

        return {
          id: newId,
          type: 'studioNode',
          position: pos,
          data: {
            kind: 'image_gen',
            title: title || '图像生成（ComfyUI 采样器）',
            prompt: '',
            negativePrompt: extractedNeg || undefined,
            aspectRatio: extractedRatio,
            modelId: extractedModelId || undefined,
            comfySeed: seed,
            comfySteps: steps,
            comfyCfg: cfg,
            comfySampler: sampler,
            comfyScheduler: scheduler,
            comfyDenoise: denoise,
            status: 'idle',
          },
        };
      }

      const summary = wv
        .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
        .slice(0, 4)
        .map((v) => String(v).slice(0, 40))
        .join(' · ');

      return {
        id: newId,
        type: 'studioNode',
        position: pos,
        data: {
          kind: 'comfy',
          title,
          prompt: summary || ctype,
          comfySummary: `${ctype}${summary ? ` | ${summary}` : ''}`,
          status: 'idle',
        },
      };
    });

    const edges: CanvasFlowEdge[] = [];
    comfyLinks.forEach((lk, idx) => {
      if (!Array.isArray(lk) || lk.length < 5) return;
      const src = idMap.get(String(lk[1]));
      const tgt = idMap.get(String(lk[3]));
      const linkType = typeof lk[5] === 'string' ? lk[5] : undefined;
      if (src && tgt && src !== tgt) {
        edges.push({
          id: `cfy_e_${stamp}_${idx}`,
          source: src,
          target: tgt,
          label: linkType,
        });
      }
    });

    const laid = autoLayoutCanvasNodes(nodes, edges, 80, 90);
    return {
      sourceFormat: 'comfy_ui',
      summary: `已语义解析 ComfyUI 工作流（${laid.length} 个节点，${edges.length} 条连线）`,
      nodes: laid,
      edges,
    };
  }

  // 情况 3：ComfyUI API Prompt JSON（顶层为 { "3": { class_type: "KSampler", inputs: {...} } }）
  const entries = Object.entries(parsed).filter(
    ([, val]) => val && typeof val === 'object' && 'class_type' in (val as Record<string, unknown>)
  );
  if (entries.length > 0) {
    const idMap = new Map<string, string>();
    const nodes: CanvasFlowNode[] = [];
    const edges: CanvasFlowEdge[] = [];

    entries.forEach(([oldId], idx) => {
      idMap.set(oldId, `cfya_${stamp}_${oldId}_${idx}`);
    });

    entries.forEach(([oldId, rawVal], idx) => {
      const obj = rawVal as { class_type: string; inputs?: Record<string, unknown>; _meta?: { title?: string } };
      const newId = idMap.get(oldId)!;
      const ctype = obj.class_type;
      const inputs = obj.inputs || {};
      const title = obj._meta?.title || ctype;

      if (/CLIPTextEncode/i.test(ctype)) {
        nodes.push({
          id: newId,
          type: 'studioNode',
          position: { x: 80 + idx * 320, y: 120 },
          data: {
            kind: 'text',
            title,
            prompt: typeof inputs.text === 'string' ? inputs.text : '',
            status: 'idle',
          },
        });
      } else if (/KSampler/i.test(ctype)) {
        nodes.push({
          id: newId,
          type: 'studioNode',
          position: { x: 80 + idx * 320, y: 120 },
          data: {
            kind: 'image_gen',
            title,
            prompt: '',
            comfySeed: typeof inputs.seed === 'number' ? inputs.seed : undefined,
            comfySteps: typeof inputs.steps === 'number' ? inputs.steps : 25,
            comfyCfg: typeof inputs.cfg === 'number' ? inputs.cfg : 7,
            comfySampler: typeof inputs.sampler_name === 'string' ? inputs.sampler_name : 'dpmpp_2m',
            comfyScheduler: typeof inputs.scheduler === 'string' ? inputs.scheduler : 'karras',
            comfyDenoise: typeof inputs.denoise === 'number' ? inputs.denoise : 1,
            status: 'idle',
          },
        });
      } else {
        const summary = Object.entries(inputs)
          .filter(([, v]) => !Array.isArray(v))
          .slice(0, 4)
          .map(([k, v]) => `${k}=${String(v).slice(0, 24)}`)
          .join(', ');
        nodes.push({
          id: newId,
          type: 'studioNode',
          position: { x: 80 + idx * 320, y: 120 },
          data: {
            kind: 'comfy',
            title,
            prompt: summary || ctype,
            comfySummary: `${ctype}${summary ? ` | ${summary}` : ''}`,
            status: 'idle',
          },
        });
      }

      // 提取输入引用 [sourceId, slotIndex]
      for (const [key, val] of Object.entries(inputs)) {
        if (Array.isArray(val) && val.length >= 2) {
          const src = idMap.get(String(val[0]));
          if (src && src !== newId) {
            edges.push({
              id: `cfya_e_${stamp}_${src}_${newId}_${key}`,
              source: src,
              target: newId,
              label: key,
            });
          }
        }
      }
    });

    const laid = autoLayoutCanvasNodes(nodes, edges, 80, 90);
    return {
      sourceFormat: 'comfy_api',
      summary: `已语义解析 ComfyUI API 工作流（${laid.length} 个节点，${edges.length} 条连线）`,
      nodes: laid,
      edges,
    };
  }

  throw new Error('无法识别的 JSON 格式，请导入智影画布 JSON 或 ComfyUI 工作流 JSON');
}

/* ==================== LibTV 前端画布专属预设常量 ==================== */

export const LIBTV_VIDEO_MODELS = [
  { id:'跟随视频设置',tag:'默认',eta:'',desc:'使用视频设置中已连接的服务，提交前显示具体模型。' },
] as const;
export const LIBTV_IMAGE_MODELS = [
  { id:'跟随生图设置',tag:'默认',desc:'使用图片设置中已连接的服务，提交前显示具体模型。' },
] as const;
export const LIBTV_VIDEO_MODES = [
  { value: 'text2vid', label: '文生视频', desc: '纯文字直接生成动态视频' },
  { value: 'omni_ref', label: '全能参考', desc: '多图角色/场景/站位综合参考（推荐）' },
  { value: 'img2vid', label: '图生视频', desc: '以首帧图片驱动画面运动' },
  { value: 'first_last', label: '首尾帧', desc: '锁定首帧与尾帧丝滑过渡' },
  { value: 'img_ref', label: '图片参考', desc: '按主体/风格图片参考生成' },
] as const;

export const COMPOSITION_PRESET_CARDS: VisualCardOption[] = [
  { value: '不限', label: '不限', desc: '智能构图', gradient: 'linear-gradient(135deg,#e7e5df,#d4d1c7)' },
  { value: '三分法构图', label: '三分法', desc: '经典电影视觉焦点', gradient: 'linear-gradient(135deg,#6366f1,#a5b4fc)' },
  { value: '中心对称', label: '中心对称', desc: '仪式感与压迫感大片', gradient: 'linear-gradient(135deg,#0f766e,#5eead4)' },
  { value: '前景框架', label: '前景框架', desc: '门窗镜框纵深层次', gradient: 'linear-gradient(135deg,#b45309,#fbbf24)' },
  { value: '低角度仰拍', label: '低角度仰拍', desc: '凸显人物气场与高大感', gradient: 'linear-gradient(135deg,#7c3aed,#c4b5fd)' },
  { value: '特写微距', label: '特写微距', desc: '眼神瞳孔情绪杀', gradient: 'linear-gradient(135deg,#be123c,#fda4af)' },
];

export const RHYTHM_PRESET_CARDS: VisualCardOption[] = [
  { value: '不限', label: '不限', desc: '自然叙事节奏', gradient: 'linear-gradient(135deg,#e7e5df,#d4d1c7)' },
  { value: '舒缓唯美', label: '舒缓唯美', desc: '慢推长镜头 · 氛围拉满', gradient: 'linear-gradient(135deg,#0284c7,#7dd3fc)' },
  { value: '紧凑悬疑', label: '紧凑悬疑', desc: '快切压迫 · 前3秒强钩子', gradient: 'linear-gradient(135deg,#334155,#94a3b8)' },
  { value: '高燃打斗', label: '高燃打斗', desc: '极速推拉 · 动作冲击感', gradient: 'linear-gradient(135deg,#dc2626,#fb923c)' },
  { value: '升格慢动作', label: '升格慢动作', desc: '水滴发丝唯美定格瞬间', gradient: 'linear-gradient(135deg,#9333ea,#e879f9)' },
  { value: '一镜到底', label: '一镜到底', desc: '丝滑穿越多空间的连续运镜', gradient: 'linear-gradient(135deg,#059669,#6ee7b7)' },
];

export const LIBTV_AUDIO_MODES = [
  { value: 'dubbing', label: '配音旁白', desc: '角色台词与情感对白合成' },
  { value: 'music', label: '音乐配乐', desc: '氛围 BGM 与影视原声生成' },
  { value: 'sfx', label: '音效', desc: '雨声、拔剑、脚步等环境拟音' },
  { value: 'voice_clone', label: '音色生成', desc: '提取并锁定专属角色声线' },
] as const;

export interface LibtvAudioModelOption {
  id: string;
  badge?: string;
  iconKind: 'bars' | 'spiral' | 'cube' | 'wave';
  modes: Array<'dubbing' | 'music' | 'sfx' | 'voice_clone'>;
}

export const LIBTV_AUDIO_MODELS: LibtvAudioModelOption[] = [
  { id: 'Seed Audio 1.5', badge: '2min', iconKind: 'bars', modes: ['dubbing', 'sfx', 'voice_clone'] },
  { id: 'Seed Audio 1.0', iconKind: 'bars', modes: ['dubbing', 'sfx', 'voice_clone'] },
  { id: 'Minimax-speech-2.8-hd', iconKind: 'spiral', modes: ['dubbing'] },
  { id: 'Minimax-speech-2.8-turbo', iconKind: 'cube', modes: ['dubbing'] },
  { id: 'Eleven V3', iconKind: 'cube', modes: ['dubbing', 'sfx'] },
  { id: 'Mureka V8', iconKind: 'wave', modes: ['music'] },
  { id: 'Suno V4.5', badge: '4min', iconKind: 'wave', modes: ['music'] },
  { id: 'Seed Music 1.0', iconKind: 'bars', modes: ['music'] },
  { id: 'Udio Pro', iconKind: 'cube', modes: ['music'] },
];

export const LIBTV_AUDIO_LANGUAGES = [
  '中文',
  '英文',
  '日语',
  '韩语',
  '西班牙语（墨西哥）',
  '德语',
  '法语',
  '葡萄牙语（巴西）',
  '泰语',
  '印尼语',
  '越南语',
  '马来语',
  '阿拉伯语',
  '西班牙语（西班牙）',
  '葡萄牙语（葡萄牙）',
  '菲律宾语',
  '意大利语',
  '俄语',
  '荷兰语',
  '波兰语',
  '土耳其语',
] as const;

export const LIBTV_AUDIO_SAMPLE_RATES = ['8k', '16k', '24k', '48k'] as const;
export const LIBTV_AUDIO_FORMATS = ['wav', 'mp3', 'ogg_opus'] as const;

export const LIBTV_AUDIO_TIMBRES = [
  { value: '自动', desc: '根据文本与上下文自动匹配最贴合声线' },
  { value: '温柔少女', desc: '声线清甜柔和，气声细腻，适合女主旁白' },
  { value: '清冷御姐', desc: '声线克制冷静，带疏离与气场，适合古风/悬疑' },
  { value: '磁性男声', desc: '低沉浑厚有胸腔共鸣，适合电影解说与男主' },
  { value: '热血少年', desc: '明亮清澈富有爆发力，适合国漫与燃向短剧' },
  { value: '沧桑旁白', desc: '微带颗粒感的叙事老者声线，史诗厚重' },
] as const;

export const LIBTV_AUDIO_EXPRESSIONS = [
  { value: '自然', desc: '贴近真人日常说话节奏与自然停顿' },
  { value: '娓娓道来', desc: '舒缓轻柔，有故事感与呼吸细节' },
  { value: '压低神秘', desc: '贴耳低语、气息偏多，营造悬疑氛围' },
  { value: '情绪饱满', desc: '重音鲜明、情感起伏强烈，适合高潮对白' },
  { value: '高燃激昂', desc: '节奏紧凑充满力量感，适合战斗与反转' },
  { value: '轻快活泼', desc: '明朗俏皮、语尾上扬，适合轻松喜剧' },
] as const;

export const LIBTV_SFX_QUICK_TAGS = [
  '脚步声',
  '开门声',
  '雨声',
  '风声',
  '键盘敲击',
  '玻璃碎裂',
] as const;

export interface MusicStyleCardItem {
  id: string;
  name: string;
  desc: string;
  coverGradient: string;
  accentColor: string;
  /** 用于真实 Web Audio 轻试听的 4 个和弦频率 (Hz) */
  previewNotes: number[];
  waveform: number[];
}

export const LIBTV_MUSIC_STYLE_CARDS: MusicStyleCardItem[] = [
  {
    id: 'Gospel',
    name: 'Gospel',
    desc: '厚实合唱与呼应式演唱，适合庆典与神圣宏大场景',
    coverGradient: 'radial-gradient(circle at 35% 30%, #fef08a, #d97706 55%, #451a03 100%)',
    accentColor: '#d97706',
    previewNotes: [261.63, 329.63, 392.0, 523.25],
    waveform: [22, 46, 68, 84, 52, 74, 92, 64, 48, 82, 70, 55, 88, 62, 44, 72, 90, 58, 42, 64, 76, 52, 38, 26],
  },
  {
    id: 'House',
    name: 'House',
    desc: '稳定四拍与循环律动持续推进，适合潮流混剪与夜场',
    coverGradient: 'radial-gradient(circle at 40% 35%, #f43f5e, #312e81 60%, #09090b 100%)',
    accentColor: '#4f46e5',
    previewNotes: [220.0, 261.63, 329.63, 440.0],
    waveform: [86, 38, 62, 40, 90, 42, 66, 38, 88, 44, 70, 40, 92, 42, 64, 36, 86, 46, 68, 42, 88, 38, 56, 34],
  },
  {
    id: 'J-POP',
    name: 'J-POP',
    desc: '旋律丰富、情绪起伏鲜明，适合青春动漫与轻快叙事',
    coverGradient: 'radial-gradient(circle at 30% 25%, #fdf2f8, #a78bfa 55%, #38bdf8 100%)',
    accentColor: '#7c3aed',
    previewNotes: [293.66, 369.99, 440.0, 587.33],
    waveform: [36, 54, 78, 64, 88, 94, 72, 58, 82, 90, 68, 76, 84, 62, 52, 74, 86, 70, 60, 78, 66, 54, 42, 30],
  },
  {
    id: 'K-POP',
    name: 'K-POP',
    desc: '融合多种曲风，节奏鲜明、舞台爆发力极强',
    coverGradient: 'radial-gradient(circle at 35% 30%, #60a5fa, #6366f1 50%, #1e1b4b 100%)',
    accentColor: '#2563eb',
    previewNotes: [246.94, 311.13, 369.99, 493.88],
    waveform: [48, 84, 72, 92, 56, 88, 96, 64, 78, 90, 52, 86, 94, 70, 60, 88, 92, 66, 74, 84, 58, 72, 48, 36],
  },
  {
    id: 'LO-FI',
    name: 'LO-FI',
    desc: '柔和节拍融入复古噪点，适合学习、独白与微醺氛围',
    coverGradient: 'radial-gradient(circle at 35% 30%, #fbbf24, #92400e 55%, #1c1917 100%)',
    accentColor: '#b45309',
    previewNotes: [261.63, 311.13, 392.0, 466.16],
    waveform: [28, 36, 48, 42, 56, 46, 38, 52, 60, 44, 36, 50, 54, 42, 34, 48, 58, 46, 38, 44, 50, 40, 32, 24],
  },
  {
    id: 'R&B',
    name: 'R&B',
    desc: '细腻人声搭配松弛律动，适合情感特写与都市夜景',
    coverGradient: 'radial-gradient(circle at 35% 30%, #fb7185, #881337 55%, #18181b 100%)',
    accentColor: '#e11d48',
    previewNotes: [233.08, 293.66, 349.23, 440.0],
    waveform: [32, 52, 68, 58, 74, 62, 48, 70, 80, 64, 54, 76, 68, 52, 46, 66, 74, 58, 50, 62, 54, 44, 34, 26],
  },
  {
    id: '暗黑奇幻史诗',
    name: '暗黑奇幻史诗',
    desc: '低沉大提琴与管风琴共鸣，适合哥特古堡与宿命感短剧',
    coverGradient: 'radial-gradient(circle at 35% 30%, #991b1b, #27272a 60%, #09090b 100%)',
    accentColor: '#991b1b',
    previewNotes: [196.0, 233.08, 293.66, 392.0],
    waveform: [44, 58, 72, 86, 94, 78, 66, 82, 92, 88, 70, 62, 78, 90, 96, 80, 68, 74, 84, 72, 58, 46, 36, 28],
  },
  {
    id: '国风古韵',
    name: '国风古韵',
    desc: '古筝、箫笛与细腻弦乐交织，适合仙侠江湖与水墨意境',
    coverGradient: 'radial-gradient(circle at 35% 30%, #5eead4, #0f766e 55%, #134e4a 100%)',
    accentColor: '#0f766e',
    previewNotes: [261.63, 293.66, 329.63, 392.0],
    waveform: [24, 42, 60, 74, 52, 66, 80, 58, 44, 68, 76, 54, 46, 64, 72, 56, 48, 62, 70, 50, 38, 32, 26, 20],
  },
  {
    id: '赛博电子',
    name: '赛博电子',
    desc: '脉冲合成器与厚重低频，适合科幻霓虹与未来都市',
    coverGradient: 'radial-gradient(circle at 35% 30%, #22d3ee, #4f46e5 55%, #0f172a 100%)',
    accentColor: '#0284c7',
    previewNotes: [220.0, 277.18, 329.63, 440.0],
    waveform: [64, 88, 52, 76, 92, 48, 82, 68, 94, 56, 78, 62, 90, 50, 84, 72, 88, 60, 76, 54, 82, 48, 64, 40],
  },
  {
    id: '电影管弦',
    name: '电影管弦',
    desc: '宽广弦乐群与铜管铺陈，层层推进的大银幕情绪张力',
    coverGradient: 'radial-gradient(circle at 35% 30%, #93c5fd, #1d4ed8 55%, #172554 100%)',
    accentColor: '#1d4ed8',
    previewNotes: [261.63, 329.63, 392.0, 493.88],
    waveform: [20, 30, 44, 58, 72, 84, 92, 88, 78, 68, 82, 94, 96, 86, 74, 64, 76, 84, 70, 56, 44, 34, 26, 18],
  },
  {
    id: '爵士慵懒',
    name: '爵士慵懒',
    desc: '轻柔萨克斯、电钢与刷鼓，适合咖啡馆与复古街巷',
    coverGradient: 'radial-gradient(circle at 35% 30%, #fde68a, #b45309 55%, #292524 100%)',
    accentColor: '#ca8a04',
    previewNotes: [261.63, 329.63, 392.0, 466.16],
    waveform: [30, 44, 52, 38, 60, 48, 36, 54, 64, 46, 40, 58, 50, 38, 52, 62, 48, 42, 56, 44, 36, 40, 30, 22],
  },
  {
    id: '摇滚燃曲',
    name: '摇滚燃曲',
    desc: '失真电吉他与疾速鼓点，瞬间点燃打斗与高燃剪辑',
    coverGradient: 'radial-gradient(circle at 35% 30%, #fb923c, #dc2626 55%, #18181b 100%)',
    accentColor: '#dc2626',
    previewNotes: [220.0, 293.66, 329.63, 440.0],
    waveform: [72, 90, 84, 96, 78, 92, 88, 96, 80, 94, 86, 92, 74, 90, 88, 96, 82, 94, 86, 90, 76, 82, 66, 50],
  },
];

export const LIBTV_AUDIO_PRESET_PROMPTS: Record<
  'dubbing' | 'music' | 'sfx',
  Array<{ label: string; text: string }>
> = {
  dubbing: [
    { label: '悬疑女主独白', text: '语速偏慢、气息轻柔贴耳，尾音微微下沉带一丝危险笑意：「这间镜廊里，从来没有人能完整地走出去。」' },
    { label: '燃向开场旁白', text: '磁性浑厚、重音铿锵有力，前两秒压低蓄力后骤然拔高：「十年隐忍，今夜拔剑，天命由我重写！」' },
    { label: '温柔治愈对白', text: '轻快自然，带着浅浅微笑与真实呼吸停顿：「别担心，雨很快就会停，我一直都在你身边。」' },
  ],
  music: [
    { label: '哥特暗黑古堡', text: '低沉大提琴与管风琴缓慢铺垫，间歇点缀清冷钢琴高音，营造哥特暗黑奇幻与宿命压迫感，无鼓点抢戏。' },
    { label: '高燃国漫打斗', text: '古筝疾速扫弦融合重低音史诗打击乐，前 4 秒蓄势，第 5 秒骤然爆发高燃旋律，适合动作大场面。' },
    { label: '雨夜都市独白', text: '微醺 Lo-Fi 电钢琴搭配轻柔黑胶底噪与稀疏雨滴环境感，情绪克制而深邃，适合人物内心独白。' },
  ],
  sfx: [
    { label: '古堡推门吱呀', text: '沉重老旧的橡木大门被缓缓推开，铁质合页发出干涩悠长的吱呀摩擦声，伴随空旷石廊轻微回响。' },
    { label: '雨夜拔剑出鞘', text: '冷冽清脆的金属长剑急速出鞘摩擦声，紧接着一声凌厉破空剑鸣，背景夹杂细密夜雨声。' },
    { label: '脚步渐近停顿', text: '硬底皮鞋踩在潮湿石板上的清脆脚步声由远及近，最后在镜头前突然戛然而止，留下一秒死寂。' },
  ],
};

export const LIBTV_PLAZA_CHARACTERS = [
  { id: 'ch_1', name: '清冷仙侠剑客', desc: '白衣玄纹长袍 · 银白束发 · 三视图锁定', gradient: 'linear-gradient(135deg,#cbd5e1,#64748b)' },
  { id: 'ch_2', name: '哥特红黑少女', desc: '暗红蕾丝礼服 · 玫瑰双马尾 · 精致定妆', gradient: 'linear-gradient(135deg,#450a0a,#991b1b,#18181b)' },
  { id: 'ch_3', name: '赛博机能女侠', desc: '墨绿立领风衣 · 霓虹护目镜 · 高马尾', gradient: 'linear-gradient(135deg,#0f766e,#1d4ed8)' },
  { id: 'ch_4', name: '民国旗袍千金', desc: '暗纹刺绣旗袍 · 温婉冷冽 · 电影胶片感', gradient: 'linear-gradient(135deg,#78350f,#d97706)' },
  { id: 'ch_5', name: '国漫热血少年', desc: '劲装短打 · 凌厉眉眼 · 2D 手绘赛璐璐', gradient: 'linear-gradient(135deg,#ea580c,#facc15)' },
  { id: 'ch_6', name: '萌宠橘猫伙伴', desc: '毛发细腻 · 灵动大眼 · 治愈日常短片', gradient: 'linear-gradient(135deg,#fb923c,#fde68a)' },
] as const;

export const LIBTV_ALL_FUNCTIONS = [
  { id: 'fn_hd', category: '视频编辑', label: '本机放大', desc: '本机插值放大至两倍，长边上限 3840', action: 'upscale' },
  { id: 'fn_desub', category: '视频编辑', label: '移除字幕轨', desc: '去掉独立字幕轨，保留画面与音频', action: 'desub' },
  { id: 'fn_reshoot', category: '视频编辑', label: '镜头重拍草稿', desc: '截取当前画面，填写重拍要求', action: 'reshoot' },
  { id: 'fn_split_av', category: '视频编辑', label: '分离音视频', desc: '将视频拆分为画面节点与音频节点', action: 'split_av' },
  { id: 'fn_frame_cut', category: '视频编辑', label: '四帧拉片', desc: '提取首帧、两个中间帧与尾帧', action: 'frame_cut' },
  { id: 'fn_dubbing', category: '视频编辑', label: '配音与试音', desc: '撰写配音台词，使用 Windows 本机语音', action: 'dubbing' },
  { id: 'fn_capture', category: '视频编辑', label: '片段截图', desc: '从选中视频截取当前画面', action: 'capture' },
  { id: 'fn_replace', category: '视频编辑', label: '局部改图草稿', desc: '选取参考帧，描述需要替换的元素', action: 'replace' },
  { id: 'fn_mocap', category: '视频编辑', label: '动作参考草稿', desc: '从当前姿态起草新镜头', action: 'mocap' },
  { id: 'fn_extend', category: '视频编辑', label: '尾帧续写草稿', desc: '以末帧为参考，创建下一镜', action: 'extend' },
  { id: 'fn_erase', category: '视频编辑', label: '清理画面草稿', desc: '以原图或截帧为参考，指定清理内容', action: 'erase' },
  { id: 'fn_grid4', category: '分镜创作', label: '四宫格剧情推演', desc: '将情节拆成 4 格连续画面的提示词', action: 'add_grid4' },
  { id: 'fn_grid9', category: '分镜创作', label: '九宫格多角度', desc: '撰写同一人物的 9 个机位提示词', action: 'add_grid9' },
  { id: 'fn_bridge', category: '分镜创作', label: '前后帧衔接', desc: '推演 3秒前/5秒后画面防跳变', action: 'add_bridge' },
] as const;

