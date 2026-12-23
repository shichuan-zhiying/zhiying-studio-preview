import type { CanvasFlowNode, CanvasFlowEdge, CanvasNodeKind, CanvasAgentGraphResult } from './canvas-types';
import { computeCanvasDagPlan, autoLayoutCanvasNodes } from './canvas-dag';

export type CanvasPlanRequest = { id: string; board: string; instruction: string; reference: string };
const kinds = new Set<CanvasNodeKind>([
  'text',
  'llm',
  'script',
  'asset',
  'refine',
  'grid_deduce',
  'frame_bridge',
  'image_gen',
  'video_gen',
  'audio_voice',
  'director_3d',
]);
const sizes = ['9:16', '16:9', '4:3', '1:1', '3:4', '21:9'];
const str = (value: unknown, max = 128) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
function object(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('有个节点或连接格式不完整。');
  return value as Record<string, unknown>;
}
export function proposalFromText(
  raw: string,
  input: CanvasPlanRequest,
  ratio = '9:16'
): CanvasAgentGraphResult {
  const match =
    raw.match(/\x60{3}(?:graph|json)?\s*([\s\S]*?)\x60{3}/i) ||
    raw.match(/(\{[\s\S]*"nodes"\s*:\s*\[[\s\S]*\})/);
  const notes = (match ? raw.replace(match[0], '') : raw).trim().slice(0, 6000);
  const nodes: CanvasFlowNode[] = [],
    edges: CanvasFlowEdge[] = [];
  const base = {
    id: input.id,
    board: input.board,
    instruction: input.instruction,
    when: new Date().toISOString(),
  };
  if (!match)
    return { ...base, reply: notes || '没有收到可用的方案。请补充人物、场景或时长。', nodes, edges };
  try {
    const parsed = object(JSON.parse(match[1]));
    if (!Array.isArray(parsed.nodes) || !parsed.nodes.length || parsed.nodes.length > 24)
      throw Error('单次方案请控制在 1 到 24 个节点。');
    if (parsed.edges !== undefined && (!Array.isArray(parsed.edges) || parsed.edges.length > 160))
      throw Error('请把方案拆成几个较小的场景。');
    const ids = new Map<string, string>(),
      seen = new Set<string>();
    const prefix = 'ai_' + input.id + '_';
    for (const [index, record] of parsed.nodes.entries()) {
      const n = object(record),
        kind = n.kind as CanvasNodeKind;
      const id = prefix + index,
        sourceKey = String(n.id ?? 'n' + (index + 1));
      if (!kinds.has(kind)) throw Error('方案包含不能自动添加的节点类型。');
      if (!sourceKey || ids.has(sourceKey)) throw Error('节点编号重复。');
      ids.set(sourceKey, id);
      const text = str(n.prompt, 14000);
      if (!text) throw Error('有节点没有描述。');
      const video = kind === 'video_gen';
      let ar = str(n.aspectRatio, 10);
      if (!sizes.includes(ar)) ar = sizes.includes(ratio) ? ratio : '9:16';
      if (!video && !['16:9', '9:16', '1:1'].includes(ar)) ar = ar === '3:4' ? '9:16' : '16:9';
      const duration = Number(n.durationSec ?? 5);
      if (video && (!Number.isInteger(duration) || duration < 4 || duration > 30))
        throw Error('视频镜头请拆成每段 4 到 30 秒。');
      nodes.push({
        id,
        type: 'studioNode',
        position: { x: 0, y: 0 },
        data: {
          title: str(n.title, 68) || '第 ' + (index + 1) + ' 步',
          kind,
          prompt: text,
          status: 'idle',
          aspectRatio: ar,
          durationSec: video ? duration : undefined,
          stepBadge: '第 ' + (index + 1) + ' 步',
          stylePreset: str(n.stylePreset) || undefined,
          movePreset: str(n.movePreset) || undefined,
          colorPreset: str(n.colorPreset) || undefined,
          lightingPreset: str(n.lightingPreset) || undefined,
          cameraPreset: str(n.cameraPreset) || undefined,
          threeViewLock: kind === 'asset',
          gridMode: n.gridMode === '3x3' || n.gridMode === '2x2' ? n.gridMode : undefined,
          bridgeDirection:
            n.bridgeDirection === 'after_5s' ||
            n.bridgeDirection === 'after_3s' ||
            n.bridgeDirection === 'before_3s'
              ? n.bridgeDirection
              : undefined,
          generateCount: 1,
        },
      });
    }
    for (const record of parsed.edges || []) {
      const row = object(record),
        source = ids.get(String(row.source)),
        target = ids.get(String(row.target));
      if (!source || !target || source === target) throw Error('连接指向了不存在的节点或节点自身。');
      const key = source + '>' + target;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({
        id: prefix + 'e' + edges.length,
        source,
        target,
        label: str(row.label, 32) || undefined,
        animated: true,
      });
    }
    if (computeCanvasDagPlan(nodes, edges).hasCycle) throw Error('连接形成了循环，需要改成单向流程。');
    return { ...base, nodes, edges, reply: notes || '方案已准备好，展开节点检查提示词，确认后添加到画布。' };
  } catch (err) {
    const reason =
      err instanceof SyntaxError
        ? '模型返回的结构不完整。'
        : err instanceof Error
          ? err.message
          : '节点结构有误。';
    return {
      ...base,
      nodes: [],
      edges: [],
      reply: [notes, reason + ' 没有改动画布，可以调整要求再试。'].filter(Boolean).join('\n\n'),
    };
  }
}
export function planPosition(
  plan: CanvasAgentGraphResult,
  current: CanvasFlowNode[],
  zone: 'auto_workflow' | 'manual'
) {
  if (!plan.nodes.length) throw Error('这条回复没有可添加的节点。');
  const exists = new Set(current.map((n) => n.id));
  if (plan.nodes.some((n) => exists.has(n.id))) throw Error('画布上已有这份方案的节点。');
  const bottom = current.reduce((max, n) => Math.max(max, n.position.y + 510), 80);
  const left = current.length ? Math.min(...current.map((n) => n.position.x)) : 80;
  return autoLayoutCanvasNodes(plan.nodes, plan.edges, left, bottom).map((n) => ({
    ...n,
    position: { x: n.position.x, y: bottom + (n.position.y - bottom) * 1.65 },
    data: { ...n.data, zone },
  }));
}
export function contextForPlan(
  nodes: CanvasFlowNode[],
  selected: Set<string>,
  mode: 'selection' | 'all' | 'none'
) {
  const available = nodes.filter(
    (n) => !n.data.detached && (mode === 'all' || (mode === 'selection' && selected.has(n.id)))
  );
  const ordered =
    mode === 'all'
      ? [...available.filter((n) => selected.has(n.id)), ...available.filter((n) => !selected.has(n.id))]
      : available;
  const lines: string[] = [];
  let total = 0,
    trimmed = false;
  for (const n of ordered) {
    const full = (n.data.previewText || n.data.prompt || '').trim();
    const text = full.slice(0, 700);
    const line =
      lines.length +
      1 +
      '. ' +
      n.data.title.slice(0, 64) +
      (n.data.durationSec ? ' · ' + n.data.durationSec + ' 秒' : '') +
      '\n' +
      text;
    if (total + line.length > 12000) break;
    if (full.length > 700) trimmed = true;
    total += line.length;
    lines.push(line);
  }
  return {
    reference: lines.join('\n\n'),
    used: lines.length,
    available: available.length,
    trimmed: trimmed || lines.length < available.length,
  };
}
