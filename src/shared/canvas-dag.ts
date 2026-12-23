import {
  AUTO_WORKFLOW_BOARD_ID,
  DEFAULT_MANUAL_BOARD_ID,
  type CanvasBoardTab,
  type CanvasDagPlan,
  type CanvasDocument,
  type CanvasFlowEdge,
  type CanvasFlowNode,
  type CanvasNodeData,
  type CanvasNodeKind,
  type CanvasTemplate,
} from '@shared/canvas-types';

const TEXT_ONLY_KINDS = new Set<CanvasNodeKind>(['text', 'script', 'llm', 'refine']);
const PURE_IMAGE_KINDS = new Set<CanvasNodeKind>([
  'image_gen',
  'media',
  'asset',
  'grid_deduce',
  'frame_bridge',
  'director_3d',
]);

/**
 * 判断节点是否为「只出不进」的成品素材源节点（本地导入图片 / 本地导入成品视频或音频 / 只读节点）
 */
export function isSourceOnlyCanvasNode(data: CanvasNodeData): boolean {
  if (data.kind === 'media' || data.kind === 'comfy') return true;
  if (data.isImportedMedia) return true;
  if (data.kind === 'video_gen' && Boolean(data.previewVideoUrl) && !(data.prompt || '').trim()) {
    return true;
  }
  if (data.kind === 'audio_voice' && Boolean(data.previewAudioUrl) && !(data.prompt || '').trim()) {
    return true;
  }
  return false;
}

/**
 * 判断节点是否为「只进不出」的终点汇总节点（剪辑器）
 */
export function isSinkOnlyCanvasNode(data: CanvasNodeData): boolean {
  return data.kind === 'editor';
}

/**
 * 统一的画布节点连线合法性校验（防止自连、重边、环路、连入成品素材节点及跨类型非法连接）
 */
export function validateCanvasConnection(
  sourceNode: { id: string; data: CanvasNodeData } | undefined,
  targetNode: { id: string; data: CanvasNodeData } | undefined,
  existingEdges: Array<{ source: string; target: string }>
): { valid: boolean; reason?: string } {
  if (!sourceNode || !targetNode) {
    return { valid: false, reason: '节点不存在' };
  }
  if (sourceNode.id === targetNode.id) {
    return { valid: false, reason: '不能将节点连接到自身' };
  }
  if (existingEdges.some((e) => e.source === sourceNode.id && e.target === targetNode.id)) {
    return { valid: false, reason: '这两个节点已经连接过了' };
  }
  if (isSinkOnlyCanvasNode(sourceNode.data)) {
    return { valid: false, reason: '剪辑器为成片汇总终点，不能再往外连线' };
  }
  if (isSourceOnlyCanvasNode(targetNode.data)) {
    return { valid: false, reason: '导入的成品素材仅支持作为上游输出，不能接入输入' };
  }

  const sk = sourceNode.data.kind;
  const tk = targetNode.data.kind;

  // 剪辑器仅接收图片/视频/音频媒体素材，不接收纯文本/脚本
  if (tk === 'editor' && TEXT_ONLY_KINDS.has(sk)) {
    return { valid: false, reason: '剪辑器仅支持接入图片、视频或音频素材' };
  }

  // 原始文本/脚本节点不接收图片/视频/音频连入
  if ((tk === 'text' || tk === 'script') && !TEXT_ONLY_KINDS.has(sk)) {
    return { valid: false, reason: '文本/脚本节点不支持接入图片、视频或音频' };
  }

  // 音频节点不接收纯图片类节点连入（允许文本/脚本/LLM/视频/音频）
  if (tk === 'audio_voice' && PURE_IMAGE_KINDS.has(sk)) {
    return { valid: false, reason: '音频节点仅支持接入文本、脚本、视频或音频参考' };
  }

  // 环路检测：检查从 targetNode 是否能沿现有边到达 sourceNode
  const adj = new Map<string, string[]>();
  for (const e of existingEdges) {
    const arr = adj.get(e.source);
    if (arr) arr.push(e.target);
    else adj.set(e.source, [e.target]);
  }
  const visited = new Set<string>([targetNode.id]);
  const queue: string[] = [targetNode.id];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === sourceNode.id) {
      return { valid: false, reason: '不能形成循环连线' };
    }
    for (const nxt of adj.get(cur) ?? []) {
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }

  return { valid: true };
}

/**
 * Kahn 拓扑排序 + DP 分层：用于 DAG 环检测、分层并发执行与自动整齐排版
 */
export function computeCanvasDagPlan(
  nodes: CanvasFlowNode[],
  edges: CanvasFlowEdge[],
  startFromIds?: string[]
): CanvasDagPlan {
  const idSet = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  const indeg = new Map<string, number>();

  for (const n of nodes) {
    adj.set(n.id, []);
    indeg.set(n.id, 0);
  }

  for (const e of edges) {
    if (!idSet.has(e.source) || !idSet.has(e.target) || e.source === e.target) continue;
    adj.get(e.source)!.push(e.target);
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  }

  // 计算从指定节点出发的下游受影响集合（含自身）
  let scopeSet: Set<string>;
  if (startFromIds && startFromIds.length > 0) {
    scopeSet = new Set<string>();
    const queue = startFromIds.filter((id) => idSet.has(id));
    for (const q of queue) scopeSet.add(q);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const nxt of adj.get(cur) ?? []) {
        if (!scopeSet.has(nxt)) {
          scopeSet.add(nxt);
          queue.push(nxt);
        }
      }
    }
  } else {
    scopeSet = new Set(idSet);
  }

  // 在 scopeSet 内执行 Kahn 拓扑分层
  const subIndeg = new Map<string, number>();
  for (const id of scopeSet) subIndeg.set(id, 0);
  for (const e of edges) {
    if (scopeSet.has(e.source) && scopeSet.has(e.target) && e.source !== e.target) {
      subIndeg.set(e.target, (subIndeg.get(e.target) ?? 0) + 1);
    }
  }

  const layers: string[][] = [];
  let remaining = scopeSet.size;
  let frontier = Array.from(scopeSet).filter((id) => (subIndeg.get(id) ?? 0) === 0);

  while (frontier.length > 0) {
    layers.push(frontier);
    remaining -= frontier.length;
    const nextFrontier: string[] = [];
    for (const u of frontier) {
      for (const v of adj.get(u) ?? []) {
        if (!scopeSet.has(v)) continue;
        const d = (subIndeg.get(v) ?? 0) - 1;
        subIndeg.set(v, d);
        if (d === 0) nextFrontier.push(v);
      }
    }
    frontier = nextFrontier;
  }

  return {
    hasCycle: remaining > 0,
    layers,
    affectedNodeIds: Array.from(scopeSet),
  };
}

/**
 * 找出某节点修改后受影响的纯下游节点（不含自身）
 */
export function getPureDownstreamIds(
  nodes: CanvasFlowNode[],
  edges: CanvasFlowEdge[],
  changedNodeId: string
): string[] {
  const plan = computeCanvasDagPlan(nodes, edges, [changedNodeId]);
  return plan.affectedNodeIds.filter((id) => id !== changedNodeId);
}

/**
 * 按 DAG 拓扑层级自动整理画布节点坐标，让初学者一键把画布排得清清楚楚
 */
export function autoLayoutCanvasNodes(
  nodes: CanvasFlowNode[],
  edges: CanvasFlowEdge[],
  originX = 80,
  originY = 90
): CanvasFlowNode[] {
  const plan = computeCanvasDagPlan(nodes, edges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const positioned = new Map<string, { x: number; y: number }>();

  const COL_GAP = 370;
  const ROW_GAP = 290;

  plan.layers.forEach((layer, colIdx) => {
    layer.forEach((id, rowIdx) => {
      positioned.set(id, {
        x: originX + colIdx * COL_GAP,
        y: originY + rowIdx * ROW_GAP,
      });
    });
  });

  // 若有环中未排到的节点，追加在最右侧
  let extraRow = 0;
  const extraCol = Math.max(plan.layers.length, 1);
  for (const n of nodes) {
    if (!positioned.has(n.id)) {
      positioned.set(n.id, {
        x: originX + extraCol * COL_GAP,
        y: originY + extraRow * ROW_GAP,
      });
      extraRow += 1;
    }
  }

  return nodes.map((n) => ({
    ...byId.get(n.id)!,
    position: positioned.get(n.id) ?? n.position,
  }));
}

/**
 * 4 套面向零基础初学者的一键出片官方模板（对标 LibTV 核心玩法）
 */
export const BUILTIN_CANVAS_TEMPLATES: CanvasTemplate[] = [
  {
    id: 'tpl-beginner-4step',
    name: '新手 4 步极速出片流',
    description:
      '最适合零基础入门！照着 第1步 → 第2步 → 第3步 → 第4步 顺着连线点运行，轻松做出第一支 AI 短剧视频',
    badge: '新手首选',
    isBuiltin: true,
    nodes: [
      {
        id: 'n_script_1',
        type: 'studioNode',
        position: { x: 60, y: 150 },
        data: {
          kind: 'script',
          stepBadge: '第 1 步 · 写想法',
          title: '故事创意与台词',
          prompt: '雨夜霓虹古巷，女侠林夏手握发微光的青铜玉佩回头，身后黑衣刺客从屋檐跃下，3秒强反差开场。',
          status: 'idle',
          aspectRatio: '9:16',
          docRelPath: '剧本/剧本.md',
        },
      },
      {
        id: 'n_asset_1',
        type: 'studioNode',
        position: { x: 430, y: 40 },
        data: {
          kind: 'asset',
          stepBadge: '第 2 步 · 锁主角',
          title: '主角三视图锁定（防换脸）',
          prompt:
            '林夏，24岁国漫风女侠，墨绿色立领风衣、高马尾、腰挂发光青铜玉佩，正面/侧面/背面三视图设定。',
          status: 'idle',
          assetRole: 'character',
          threeViewLock: true,
          aspectRatio: '9:16',
          stylePreset: '国漫3D精致风',
        },
      },
      {
        id: 'n_img_1',
        type: 'studioNode',
        position: { x: 430, y: 310 },
        data: {
          kind: 'image_gen',
          stepBadge: '第 3 步 · 出首帧',
          title: '开场分镜首帧图',
          prompt:
            '中景，雨夜古巷青石板反光，林夏身穿墨绿色立领风衣猛然回头，侧逆冷青光勾勒轮廓，背景暖红灯笼虚化。',
          status: 'idle',
          aspectRatio: '9:16',
          stylePreset: '国漫3D精致风',
          lightingPreset: '冷暖双色轮廓光',
          cameraPreset: '50mm 中景推镜',
        },
      },
      {
        id: 'n_vid_1',
        type: 'studioNode',
        position: { x: 810, y: 150 },
        data: {
          kind: 'video_gen',
          stepBadge: '第 4 步 · 生成视频',
          title: '第 1 组 AI 视频（5秒）',
          prompt: '0-2秒雨水滑落林夏侧脸，她猛然回头眼神凌厉；2-5秒镜头急速后拉，身后屋檐黑影俯冲而下。',
          status: 'idle',
          aspectRatio: '9:16',
          durationSec: 5,
          cameraPreset: '缓慢推进转急拉',
        },
      },
      {
        id: 'n_voice_1',
        type: 'studioNode',
        position: { x: 810, y: 410 },
        data: {
          kind: 'audio_voice',
          stepBadge: '可选 · 加声音',
          title: '角色配音与雨夜配乐',
          prompt: '林夏台词：“等你们很久了。” 搭配雨声、拔剑金属嗡鸣与低沉鼓点。',
          status: 'idle',
          voiceRole: '林夏（清冷女声）',
        },
      },
    ],
    edges: [
      { id: 'e_1', source: 'n_script_1', target: 'n_asset_1', animated: true, label: '提取主角' },
      { id: 'e_2', source: 'n_script_1', target: 'n_img_1', animated: true, label: '拆首帧' },
      { id: 'e_3', source: 'n_asset_1', target: 'n_img_1', animated: true, label: '锁定长相' },
      { id: 'e_4', source: 'n_img_1', target: 'n_vid_1', animated: true, label: '首帧驱动' },
      { id: 'e_5', source: 'n_asset_1', target: 'n_vid_1', animated: true, label: '一致性参考' },
      { id: 'e_6', source: 'n_voice_1', target: 'n_vid_1', label: '绑定声线' },
    ],
  },
  {
    id: 'tpl-libtv-grid4',
    name: 'LibTV 招牌 · 四宫格剧情推演',
    description: '一句话自动推演 4 个连续剧情画面（起→承→转→合），挑中直接转成连贯视频',
    badge: 'LibTV 标杆',
    isBuiltin: true,
    nodes: [
      {
        id: 'g4_script',
        type: 'studioNode',
        position: { x: 60, y: 160 },
        data: {
          kind: 'script',
          stepBadge: '第 1 步',
          title: '一句话剧情点子',
          prompt: '失意厨师在深夜大排档意外切开一颗发光陨石食材，满街食客瞬间惊呆。',
          status: 'idle',
          aspectRatio: '9:16',
        },
      },
      {
        id: 'g4_deduce',
        type: 'studioNode',
        position: { x: 430, y: 140 },
        data: {
          kind: 'grid_deduce',
          stepBadge: '第 2 步 · 四宫格推演',
          title: '四宫格剧情推演（起承转合）',
          prompt:
            '1格：深夜孤灯切菜；2格：刀锋触碰陨石迸发金光；3格：金光映照厨师震惊瞳孔；4格：全街食客起身围观。',
          status: 'idle',
          gridMode: '2x2',
          aspectRatio: '9:16',
          stylePreset: '写实电影感',
          lightingPreset: '夜市霓虹+金色主光',
        },
      },
      {
        id: 'g4_vid',
        type: 'studioNode',
        position: { x: 810, y: 160 },
        data: {
          kind: 'video_gen',
          stepBadge: '第 3 步',
          title: '连贯成片视频',
          prompt: '按四宫格画面节奏顺畅衔接，镜头环绕厨师与发光食材。',
          status: 'idle',
          durationSec: 8,
          aspectRatio: '9:16',
        },
      },
    ],
    edges: [
      { id: 'eg4_1', source: 'g4_script', target: 'g4_deduce', animated: true, label: '推演4格' },
      { id: 'eg4_2', source: 'g4_deduce', target: 'g4_vid', animated: true, label: '切分生视频' },
    ],
  },
  {
    id: 'tpl-libtv-grid9',
    name: 'LibTV 招牌 · 九宫格多机位分镜',
    description: '锁定人物与场景后，一键生成 9 种不同机位/景别分镜图，像专业导演一样挑镜头',
    badge: '多机位控图',
    isBuiltin: true,
    nodes: [
      {
        id: 'g9_asset',
        type: 'studioNode',
        position: { x: 60, y: 60 },
        data: {
          kind: 'asset',
          stepBadge: '锁定角色',
          title: '角色三视图设定',
          prompt: '白衣剑客沈渊，银白束发，深蓝玄纹长袍，冷峻目光。',
          status: 'idle',
          assetRole: 'character',
          threeViewLock: true,
          aspectRatio: '9:16',
        },
      },
      {
        id: 'g9_dir',
        type: 'studioNode',
        position: { x: 60, y: 330 },
        data: {
          kind: 'director_3d',
          stepBadge: '3D 机位站位',
          title: '3D 导演台站位参考',
          prompt: '俯视站位与低角度仰拍构图，人物居左三分之一处拔剑。',
          status: 'idle',
          cameraPreset: '35mm 低角度仰拍',
          lightingPreset: '侧逆轮廓光',
        },
      },
      {
        id: 'g9_grid',
        type: 'studioNode',
        position: { x: 440, y: 180 },
        data: {
          kind: 'grid_deduce',
          stepBadge: '九宫格切分',
          title: '九宫格多机位分镜板',
          prompt: '一次性生成远景/全景/中景/近景/特写/过肩/仰拍/俯拍/背影 9 个统一画风镜头。',
          status: 'idle',
          gridMode: '3x3',
          aspectRatio: '9:16',
          stylePreset: '东方仙侠3D',
        },
      },
      {
        id: 'g9_vid',
        type: 'studioNode',
        position: { x: 820, y: 180 },
        data: {
          kind: 'video_gen',
          stepBadge: '精选出片',
          title: '高燃分镜视频',
          prompt: '选取九宫格中第3、第7机位连续剪辑生成高燃打戏片段。',
          status: 'idle',
          durationSec: 5,
          aspectRatio: '9:16',
        },
      },
    ],
    edges: [
      { id: 'eg9_1', source: 'g9_asset', target: 'g9_grid', animated: true, label: '人物锁' },
      { id: 'eg9_2', source: 'g9_dir', target: 'g9_grid', animated: true, label: '站位机位' },
      { id: 'eg9_3', source: 'g9_grid', target: 'g9_vid', animated: true, label: '精选机位' },
    ],
  },
  {
    id: 'tpl-libtv-bridge',
    name: 'LibTV 招牌 · 前后帧丝滑衔接流',
    description: '解决 AI 视频两段镜头跳变！自动推演当前画面的“3秒后”衔接帧，把两段视频无缝接起来',
    badge: '防跳变神器',
    isBuiltin: true,
    nodes: [
      {
        id: 'br_img',
        type: 'studioNode',
        position: { x: 60, y: 160 },
        data: {
          kind: 'image_gen',
          stepBadge: '第 1 帧',
          title: '起始关键帧',
          prompt: '少年站在摩天大楼天台边缘，风吹起黑色校服衣角，城市夜景灯光璀璨。',
          status: 'idle',
          aspectRatio: '9:16',
          stylePreset: '日系番剧2D',
        },
      },
      {
        id: 'br_next',
        type: 'studioNode',
        position: { x: 430, y: 160 },
        data: {
          kind: 'frame_bridge',
          stepBadge: '前后帧推演',
          title: '推演「3 秒后」衔接画面',
          prompt: '基于起始帧推演 3 秒后：少年纵身跃起张开双臂，镜头俯拍城市灯海极速后退。',
          status: 'idle',
          bridgeDirection: 'after_3s',
          aspectRatio: '9:16',
        },
      },
      {
        id: 'br_vid',
        type: 'studioNode',
        position: { x: 800, y: 160 },
        data: {
          kind: 'video_gen',
          stepBadge: '首尾帧生视频',
          title: '首尾帧无缝过渡视频',
          prompt: '以起始帧为首帧、3秒后推演帧为尾帧，丝滑过渡完成起跳动作。',
          status: 'idle',
          durationSec: 5,
          aspectRatio: '9:16',
        },
      },
    ],
    edges: [
      { id: 'ebr_1', source: 'br_img', target: 'br_next', animated: true, label: '推演3秒后' },
      { id: 'ebr_2', source: 'br_img', target: 'br_vid', animated: true, label: '首帧' },
      { id: 'ebr_3', source: 'br_next', target: 'br_vid', animated: true, label: '尾帧' },
    ],
  },
];

/* ==================== 自动化工作流区：识别、双子区（图片/视频）工整排版与动态外包盒 ==================== */

export interface AutoWorkflowSubZoneBox {
  x: number;
  y: number;
  width: number;
  height: number;
  nodeCount: number;
  nodeIds: string[];
}

export interface AutoWorkflowZoneBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  nodeCount: number;
  imageCount: number;
  videoCount: number;
  imageZone: AutoWorkflowSubZoneBox | null;
  videoZone: AutoWorkflowSubZoneBox | null;
}

/**
 * 判定节点是否归属于「自动化工作流区」：
 * - 显式标记 zone === 'auto_workflow'
 * - 兼容老画布中已同步出来的 sync_* / real_img_* / agent_* 节点（未显式改回 manual 时）
 */
export function isAutoWorkflowNode(node: Pick<CanvasFlowNode, 'id' | 'data'>): boolean {
  if (node.data.zone === 'manual') return false;
  if (node.data.zone === 'auto_workflow') return true;
  return /^(sync_|real_img_|agent_)/.test(node.id);
}

export function isAutoImageZoneKind(kind: CanvasNodeData['kind']): boolean {
  return (
    kind === 'asset' ||
    kind === 'image_gen' ||
    kind === 'media' ||
    kind === 'grid_deduce' ||
    kind === 'frame_bridge' ||
    kind === 'director_3d'
  );
}

export function isAutoVideoZoneKind(kind: CanvasNodeData['kind']): boolean {
  return kind === 'video_gen' || kind === 'audio_voice' || kind === 'editor';
}

export function estimateNodeBoxSize(node: Pick<CanvasFlowNode, 'data'>): { width: number; height: number } {
  const kind = node.data.kind;
  if (kind === 'editor') return { width: 320, height: 224 };
  if (kind === 'audio_voice') {
    return node.data.previewAudioUrl || node.data.status === 'done'
      ? { width: 276, height: 150 }
      : { width: 224, height: 276 };
  }
  if (kind === 'text' || kind === 'script' || kind === 'llm' || kind === 'refine') {
    return { width: 280, height: 196 };
  }
  if (kind === 'comfy') return { width: 250, height: 136 };

  const r = node.data.aspectRatio || '16:9';
  if (r === '9:16') return { width: 210, height: 384 };
  if (r === '3:4' || r === '2:3') return { width: 228, height: 332 };
  if (r === '1:1') return { width: 252, height: 280 };
  if (r === '4:3' || r === '3:2') return { width: 296, height: 250 };
  if (r === '21:9') return { width: 344, height: 176 };
  return { width: 320, height: 208 }; // 16:9 + 顶部标题栏
}

function computeSubZoneBox(
  nodes: Array<Pick<CanvasFlowNode, 'id' | 'position' | 'data'>>
): AutoWorkflowSubZoneBox | null {
  if (nodes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of nodes) {
    const sz = estimateNodeBoxSize(n);
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + sz.width);
    maxY = Math.max(maxY, n.position.y + sz.height);
  }

  const SUB_PAD_X = 34;
  const SUB_PAD_TOP = 84;
  const SUB_PAD_BOTTOM = 34;

  return {
    x: Math.round(minX - SUB_PAD_X),
    y: Math.round(minY - SUB_PAD_TOP),
    width: Math.round(maxX - minX + SUB_PAD_X * 2),
    height: Math.round(maxY - minY + SUB_PAD_TOP + SUB_PAD_BOTTOM),
    nodeCount: nodes.length,
    nodeIds: nodes.map((n) => n.id),
  };
}

/**
 * 实时计算「自动化工作流区」总外包盒以及内部「图片子区 / 视频子区」各自独立外包盒
 */
export function computeAutoWorkflowZoneBounds(
  nodes: Array<Pick<CanvasFlowNode, 'id' | 'position' | 'data'>>
): AutoWorkflowZoneBounds | null {
  const autoNodes = nodes.filter(isAutoWorkflowNode);
  if (autoNodes.length === 0) return null;

  const imageNodes = autoNodes.filter((n) => isAutoImageZoneKind(n.data.kind));
  const videoNodes = autoNodes.filter((n) => isAutoVideoZoneKind(n.data.kind));
  const imageZone = computeSubZoneBox(imageNodes);
  const videoZone = computeSubZoneBox(videoNodes);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of autoNodes) {
    const sz = estimateNodeBoxSize(n);
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + sz.width);
    maxY = Math.max(maxY, n.position.y + sz.height);
  }

  // 外层总框完整包裹两个子框，并再留一圈舒适外边距
  if (imageZone) {
    minX = Math.min(minX, imageZone.x);
    minY = Math.min(minY, imageZone.y);
    maxX = Math.max(maxX, imageZone.x + imageZone.width);
    maxY = Math.max(maxY, imageZone.y + imageZone.height);
  }
  if (videoZone) {
    minX = Math.min(minX, videoZone.x);
    minY = Math.min(minY, videoZone.y);
    maxX = Math.max(maxX, videoZone.x + videoZone.width);
    maxY = Math.max(maxY, videoZone.y + videoZone.height);
  }

  const OUTER_PAD = 42;

  return {
    x: Math.round(minX - OUTER_PAD),
    y: Math.round(minY - OUTER_PAD),
    width: Math.round(maxX - minX + OUTER_PAD * 2),
    height: Math.round(maxY - minY + OUTER_PAD * 2),
    nodeCount: autoNodes.length,
    imageCount: imageNodes.length,
    videoCount: autoNodes.filter((n) => n.data.kind === 'video_gen').length,
    imageZone,
    videoZone,
  };
}

/**
 * 将「自动化工作流区」内的节点按 剧本 → [图片子工作流区] → [视频子工作流区] 工整排布，
 * 图片与视频子区之间留出宽敞隔离通道，同时 100% 保护手动创作区节点不重叠。
 */
export function layoutAutoWorkflowZone(
  allNodes: CanvasFlowNode[],
  opts?: { startX?: number; startY?: number; zoneGap?: number }
): { nodes: CanvasFlowNode[]; autoBounds: AutoWorkflowZoneBounds | null } {
  const startX = opts?.startX ?? 80;
  const startY = opts?.startY ?? 120;
  const zoneGap = opts?.zoneGap ?? 220;

  const autoNodes = allNodes.filter(isAutoWorkflowNode);
  const manualNodes = allNodes.filter((n) => !isAutoWorkflowNode(n));

  if (autoNodes.length === 0) {
    return { nodes: allNodes, autoBounds: null };
  }

  const laneScript: CanvasFlowNode[] = [];
  const laneAsset: CanvasFlowNode[] = [];
  const laneImage: CanvasFlowNode[] = [];
  const laneVideo: CanvasFlowNode[] = [];

  for (const n of autoNodes) {
    const k = n.data.kind;
    if (k === 'script' || k === 'text' || k === 'llm' || k === 'refine') {
      laneScript.push(n);
    } else if (k === 'asset') {
      laneAsset.push(n);
    } else if (isAutoVideoZoneKind(k)) {
      laneVideo.push(n);
    } else {
      laneImage.push(n);
    }
  }

  const extractOrder = (n: CanvasFlowNode): number => {
    const m = `${n.id} ${n.data.stepBadge || ''} ${n.data.title || ''}`.match(/(\d+)/);
    return m ? Number(m[1]) : 999;
  };
  laneAsset.sort((a, b) => extractOrder(a) - extractOrder(b));
  laneImage.sort((a, b) => extractOrder(a) - extractOrder(b));
  laneVideo.sort((a, b) => extractOrder(a) - extractOrder(b));

  const COL_GAP = 54;
  const ROW_GAP = 56;
  const INNER_LANE_GAP = 64; // 图片子区内部（设定图与分镜图之间）的紧凑间距
  const SCRIPT_TO_IMG_GAP = 128; // 剧本源头列与图片子区之间的间距
  const SUBZONE_GAP = 188; // 图片子工作流区 与 视频子工作流区 之间的清晰隔离通道

  const posMap = new Map<string, { x: number; y: number }>();
  let cursorX = startX;

  const placeLane = (items: CanvasFlowNode[], maxRowsPerCol: number, trailingGap: number) => {
    if (items.length === 0) return;
    const cols = Math.ceil(items.length / maxRowsPerCol);
    const colWidths: number[] = Array(cols).fill(0);
    for (let i = 0; i < items.length; i += 1) {
      const c = Math.floor(i / maxRowsPerCol);
      const sz = estimateNodeBoxSize(items[i]);
      colWidths[c] = Math.max(colWidths[c], sz.width);
    }

    for (let c = 0; c < cols; c += 1) {
      let curY = startY;
      for (let r = 0; r < maxRowsPerCol; r += 1) {
        const idx = c * maxRowsPerCol + r;
        if (idx >= items.length) break;
        const item = items[idx];
        const sz = estimateNodeBoxSize(item);
        posMap.set(item.id, { x: Math.round(cursorX), y: Math.round(curY) });
        curY += sz.height + ROW_GAP;
      }
      cursorX += colWidths[c] + (c < cols - 1 ? COL_GAP : 0);
    }
    cursorX += trailingGap;
  };

  // 1. 剧本源头列
  placeLane(laneScript, 4, SCRIPT_TO_IMG_GAP);
  // 2. 图片子工作流区（设定图 + 分镜参考图）
  const hasImageTail = laneImage.length > 0;
  placeLane(laneAsset, 4, hasImageTail ? INNER_LANE_GAP : SUBZONE_GAP);
  placeLane(laneImage, 4, SUBZONE_GAP);
  // 3. 视频子工作流区（视频分组 / 音频 / 剪辑）
  placeLane(laneVideo, 4, 0);

  const laidAuto = autoNodes.map((n) => ({
    ...n,
    position: posMap.get(n.id) ?? n.position,
    data: { ...n.data, zone: 'auto_workflow' as const },
  }));

  const autoBounds = computeAutoWorkflowZoneBounds(laidAuto);

  // 保护手动创作区：若已有手动节点与自动化区重叠，则整体保持相对布局平滑右移至隔离带之后
  let finalManual = manualNodes;
  if (autoBounds && manualNodes.length > 0) {
    const minManualX = Math.min(...manualNodes.map((n) => n.position.x));
    const safeManualStartX = autoBounds.x + autoBounds.width + zoneGap;
    if (minManualX < safeManualStartX) {
      const shiftX = Math.round(safeManualStartX - minManualX);
      finalManual = manualNodes.map((n) => ({
        ...n,
        position: { x: n.position.x + shiftX, y: n.position.y },
      }));
    }
  }

  const byId = new Map<string, CanvasFlowNode>();
  for (const n of laidAuto) byId.set(n.id, n);
  for (const n of finalManual) byId.set(n.id, n);

  return {
    nodes: allNodes.map((n) => byId.get(n.id) ?? n),
    autoBounds,
  };
}

export function isAutoWorkflowBoard(board: CanvasBoardTab | null | undefined): boolean {
  if (!board) return false;
  return board.role === 'auto_workflow' || board.id === AUTO_WORKFLOW_BOARD_ID;
}

/**
 * 双画布物理隔离规范化（前后端共用唯一真源）：
 * 1. 始终保留唯一专属的「自动化工作流区」画布（boards[0]，id = board_auto_workflow，role = 'auto_workflow'）；
 * 2. 始终保留至少一张「纯享自由画布」（role = 'manual'，默认「自由画布 1」），支持多张自由画布并存；
 * 3. 首次打开老版本混放画布时，自动无损分流：所有自动化节点及其连线归入「自动化工作流区」，
 *    所有手动创建的节点及其连线归入「自由画布 1」，零丢失、互不干涉！
 */
export function normalizeDualBoards(
  doc: Pick<CanvasDocument, 'nodes' | 'edges' | 'boards' | 'activeBoardId'>
): {
  boards: CanvasBoardTab[];
  activeBoardId: string;
  migratedFromLegacy: boolean;
} {
  const rawBoards = Array.isArray(doc.boards) && doc.boards.length > 0 ? doc.boards : null;
  const hasDedicatedAuto = Boolean(rawBoards?.some((b) => isAutoWorkflowBoard(b)));

  if (rawBoards && hasDedicatedAuto) {
    const autoRaw = rawBoards.find((b) => isAutoWorkflowBoard(b))!;
    const autoBoard: CanvasBoardTab = {
      id: AUTO_WORKFLOW_BOARD_ID,
      name: '自动化工作流区',
      role: 'auto_workflow',
      nodes: (autoRaw.nodes ?? []).map((n) => ({
        ...n,
        data: { ...n.data, zone: 'auto_workflow' },
      })),
      edges: autoRaw.edges ?? [],
    };

    const manualBoards: CanvasBoardTab[] = rawBoards
      .filter((b) => !isAutoWorkflowBoard(b))
      .map((b, idx) => ({
        id: b.id || `board_manual_${idx + 1}`,
        name: b.name || `自由画布 ${idx + 1}`,
        role: 'manual' as const,
        nodes: (b.nodes ?? []).map((n) =>
          n.data.zone === 'auto_workflow' ? { ...n, data: { ...n.data, zone: 'manual' as const } } : n
        ),
        edges: b.edges ?? [],
      }));

    if (manualBoards.length === 0) {
      manualBoards.push({
        id: DEFAULT_MANUAL_BOARD_ID,
        name: '自由画布 1',
        role: 'manual',
        nodes: [],
        edges: [],
      });
    }

    const boards = [autoBoard, ...manualBoards];
    const resolvedActive =
      doc.activeBoardId && boards.some((b) => b.id === doc.activeBoardId)
        ? doc.activeBoardId
        : autoBoard.nodes.length > 0
          ? autoBoard.id
          : manualBoards[0].id;

    return { boards, activeBoardId: resolvedActive, migratedFromLegacy: false };
  }

  // 老版本数据无损分流：将所有自动工作流节点抽入「自动化工作流区」，其余手动节点归入「纯享自由画布」
  const sourceBoards: CanvasBoardTab[] = rawBoards ?? [
    { id: 'board_1', name: '自由画布 1', nodes: doc.nodes ?? [], edges: doc.edges ?? [] },
  ];

  const autoNodeMap = new Map<string, CanvasFlowNode>();
  const autoEdges: CanvasFlowEdge[] = [];
  const autoEdgeKeys = new Set<string>();
  const manualBoards: CanvasBoardTab[] = [];

  sourceBoards.forEach((b, idx) => {
    const bNodes = Array.isArray(b.nodes) ? b.nodes : [];
    const bEdges = Array.isArray(b.edges) ? b.edges : [];
    const bAutoNodes: CanvasFlowNode[] = [];
    const bManualNodes: CanvasFlowNode[] = [];

    for (const n of bNodes) {
      if (isAutoWorkflowNode(n)) {
        bAutoNodes.push({ ...n, data: { ...n.data, zone: 'auto_workflow' } });
        if (!autoNodeMap.has(n.id)) {
          autoNodeMap.set(n.id, { ...n, data: { ...n.data, zone: 'auto_workflow' } });
        }
      } else {
        bManualNodes.push({ ...n, data: { ...n.data, zone: 'manual' } });
      }
    }

    const bAutoIds = new Set(bAutoNodes.map((n) => n.id));
    const bManualIds = new Set(bManualNodes.map((n) => n.id));

    for (const e of bEdges) {
      if (bAutoIds.has(e.source) && bAutoIds.has(e.target)) {
        const key = `${e.source}->${e.target}`;
        if (!autoEdgeKeys.has(key)) {
          autoEdgeKeys.add(key);
          autoEdges.push(e);
        }
      }
    }

    const bManualEdges = bEdges.filter((e) => bManualIds.has(e.source) && bManualIds.has(e.target));
    const renamed =
      idx === 0 && (b.name === '画布 1' || !b.name) ? '自由画布 1' : b.name || `自由画布 ${idx + 1}`;
    const manualId =
      idx === 0 && b.id === 'board_1' ? DEFAULT_MANUAL_BOARD_ID : b.id || `board_manual_${idx + 1}`;

    manualBoards.push({
      id: manualId,
      name: renamed,
      role: 'manual',
      nodes: bManualNodes,
      edges: bManualEdges,
    });
  });

  if (manualBoards.length === 0) {
    manualBoards.push({
      id: DEFAULT_MANUAL_BOARD_ID,
      name: '自由画布 1',
      role: 'manual',
      nodes: [],
      edges: [],
    });
  }

  const autoNodesArr = Array.from(autoNodeMap.values());
  const laidAutoNodes = autoNodesArr.length > 0 ? layoutAutoWorkflowZone(autoNodesArr).nodes : [];

  const autoBoard: CanvasBoardTab = {
    id: AUTO_WORKFLOW_BOARD_ID,
    name: '自动化工作流区',
    role: 'auto_workflow',
    nodes: laidAutoNodes,
    edges: autoEdges,
  };

  const boards = [autoBoard, ...manualBoards];
  const resolvedActive = laidAutoNodes.length > 0 ? autoBoard.id : manualBoards[0].id;

  return { boards, activeBoardId: resolvedActive, migratedFromLegacy: true };
}
