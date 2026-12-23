import type { CanvasNodeData, CanvasNodeKind } from '@shared/canvas-types';

/** 节点外部顶栏标题区域高度（与 StudioCanvasNode 的 mb-1.5 + 16px 标题行严格一致） */
export const NODE_HEADER_OFFSET_Y = 22;

export interface NodeVisualBox {
  id: string;
  /** 节点根坐标 x */
  x: number;
  /** 节点根坐标 y */
  y: number;
  /** 画框本体左边缘 */
  left: number;
  /** 画框本体顶边缘（扣除外部标题行） */
  top: number;
  /** 画框本体右边缘 */
  right: number;
  /** 画框本体底边缘 */
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

export interface SnapGuideLine {
  orientation: 'vertical' | 'horizontal';
  /** 画布世界坐标位置（vertical 为 x，horizontal 为 y） */
  pos: number;
  /** 可选：用于展示辅助线起止范围或贯穿画布 */
  start: number;
  end: number;
  /** 区分边缘对齐 vs 等间距对齐 */
  kind: 'align' | 'spacing';
  label?: string;
}

export interface SnapComputeResult {
  snappedX: number;
  snappedY: number;
  didSnapX: boolean;
  didSnapY: boolean;
  guides: SnapGuideLine[];
}

export function estimateNodeFrameSize(
  kind: CanvasNodeKind,
  aspectRatio?: string
): { width: number; height: number } {
  if (kind === 'editor') return { width: 320, height: 196 };
  if (kind === 'audio_voice') return { width: 256, height: 112 };
  if (kind === 'text' || kind === 'script' || kind === 'llm' || kind === 'refine') {
    return { width: 280, height: 168 };
  }
  if (kind === 'comfy') return { width: 250, height: 108 };

  const r = aspectRatio || '16:9';
  if (r === '9:16') return { width: 210, height: 344 };
  if (r === '3:4' || r === '2:3') return { width: 224, height: 298 };
  if (r === '1:1') return { width: 244, height: 244 };
  if (r === '21:9') return { width: 320, height: 150 };
  return { width: 292, height: 178 };
}

export interface MinimalSnapNode {
  id: string;
  position: { x: number; y: number };
  measured?: { width?: number; height?: number };
  data: CanvasNodeData;
}

/**
 * 计算节点实际画框的精确几何包围盒（虚线严丝合缝贴在画框四边与中心线上）
 */
export function getNodeVisualBox(
  node: MinimalSnapNode,
  overridePos?: { x: number; y: number }
): NodeVisualBox {
  const x = overridePos ? overridePos.x : node.position.x;
  const y = overridePos ? overridePos.y : node.position.y;
  const est = estimateNodeFrameSize(node.data.kind, node.data.aspectRatio);
  const width = node.measured?.width && node.measured.width > 40 ? node.measured.width : est.width;
  // measured.height 包含外部标题行，扣除 NODE_HEADER_OFFSET_Y 得到精确画框高度
  const height =
    node.measured?.height && node.measured.height > 40
      ? Math.max(40, node.measured.height - NODE_HEADER_OFFSET_Y)
      : est.height;

  const left = x;
  const top = y + NODE_HEADER_OFFSET_Y;
  const right = left + width;
  const bottom = top + height;

  return {
    id: node.id,
    x,
    y,
    left,
    top,
    right,
    bottom,
    width,
    height,
    centerX: left + width / 2,
    centerY: top + height / 2,
  };
}

/**
 * 智能磁吸对齐计算：
 * - 动态缩放补偿：屏幕像素阈值恒定为 ~7px，放大/缩小时吸附手感完全一致
 * - 6 条精准画框基准：左/水平中/右 × 顶/垂直中/底，只吸附最近的一条避免乱闪
 * - 支持横向/纵向等间距磁吸（如 A-B 间距 40px 时，把 C 拖到 B 旁约 40px 处轻微吸附并提示间距）
 */
export function computeSmartSnap(
  draggingNode: MinimalSnapNode,
  proposedPos: { x: number; y: number },
  allNodes: MinimalSnapNode[],
  zoom: number,
  options?: { screenThresholdPx?: number; disabled?: boolean }
): SnapComputeResult {
  if (options?.disabled) {
    return {
      snappedX: proposedPos.x,
      snappedY: proposedPos.y,
      didSnapX: false,
      didSnapY: false,
      guides: [],
    };
  }

  const screenPx = options?.screenThresholdPx ?? 7;
  // 按当前缩放动态换算画布坐标阈值，并钳制在合理区间防止极端缩放下过黏或失灵
  const threshold = Math.max(4, Math.min(22, screenPx / Math.max(zoom, 0.25)));

  const cur = getNodeVisualBox(draggingNode, proposedPos);
  const others = allNodes
    .filter((n) => n.id !== draggingNode.id)
    .map((n) => getNodeVisualBox(n));

  if (others.length === 0) {
    return {
      snappedX: proposedPos.x,
      snappedY: proposedPos.y,
      didSnapX: false,
      didSnapY: false,
      guides: [],
    };
  }

  let bestDx: number | null = null;
  let bestAbsDx = threshold + 0.001;
  let bestVLinePos: number | null = null;
  let bestVAnchor: NodeVisualBox | null = null;

  let bestDy: number | null = null;
  let bestAbsDy = threshold + 0.001;
  let bestHLinePos: number | null = null;
  let bestHAnchor: NodeVisualBox | null = null;

  // 1. 垂直对齐（X 轴吸附：左-左、左-右、右-左、右-右、中-中）
  for (const o of others) {
    const xPairs: Array<[number, number]> = [
      [cur.left, o.left],
      [cur.right, o.right],
      [cur.centerX, o.centerX],
      [cur.left, o.right],
      [cur.right, o.left],
    ];
    for (const [srcVal, tgtVal] of xPairs) {
      const diff = tgtVal - srcVal;
      const absDiff = Math.abs(diff);
      if (absDiff < bestAbsDx) {
        bestAbsDx = absDiff;
        bestDx = diff;
        bestVLinePos = tgtVal;
        bestVAnchor = o;
      }
    }

    // 2. 水平对齐（Y 轴吸附：顶-顶、底-底、中-中、顶-底、底-顶）
    const yPairs: Array<[number, number]> = [
      [cur.top, o.top],
      [cur.bottom, o.bottom],
      [cur.centerY, o.centerY],
      [cur.top, o.bottom],
      [cur.bottom, o.top],
    ];
    for (const [srcVal, tgtVal] of yPairs) {
      const diff = tgtVal - srcVal;
      const absDiff = Math.abs(diff);
      if (absDiff < bestAbsDy) {
        bestAbsDy = absDiff;
        bestDy = diff;
        bestHLinePos = tgtVal;
        bestHAnchor = o;
      }
    }
  }

  const guides: SnapGuideLine[] = [];
  let snappedX = proposedPos.x;
  let snappedY = proposedPos.y;
  let didSnapX = false;
  let didSnapY = false;

  if (bestDx !== null && bestVLinePos !== null && bestVAnchor) {
    snappedX = Math.round(proposedPos.x + bestDx);
    didSnapX = true;
    const afterCur = getNodeVisualBox(draggingNode, { x: snappedX, y: proposedPos.y });
    guides.push({
      orientation: 'vertical',
      pos: bestVLinePos,
      start: Math.min(afterCur.top, bestVAnchor.top) - 40,
      end: Math.max(afterCur.bottom, bestVAnchor.bottom) + 40,
      kind: 'align',
    });
  }

  if (bestDy !== null && bestHLinePos !== null && bestHAnchor) {
    snappedY = Math.round(proposedPos.y + bestDy);
    didSnapY = true;
    const afterCur = getNodeVisualBox(draggingNode, { x: snappedX, y: snappedY });
    guides.push({
      orientation: 'horizontal',
      pos: bestHLinePos,
      start: Math.min(afterCur.left, bestHAnchor.left) - 40,
      end: Math.max(afterCur.right, bestHAnchor.right) + 40,
      kind: 'align',
    });
  }

  // 3. 等间距智能吸附（若 X 未吸附且同排有 >=2 个其他节点，自动检测水平等间距）
  if (!didSnapX && others.length >= 2) {
    const afterCur = getNodeVisualBox(draggingNode, { x: snappedX, y: snappedY });
    const sameRow = others
      .filter((o) => Math.abs(o.centerY - afterCur.centerY) < Math.max(o.height, afterCur.height) * 0.75)
      .sort((a, b) => a.left - b.left);

    if (sameRow.length >= 2) {
      let bestGapDiff: number | null = null;
      let bestGapAbs = threshold + 0.001;
      let bestGapLabel = '';
      let bestGapSpan: [number, number] | null = null;

      for (let i = 0; i < sameRow.length - 1; i++) {
        const a = sameRow[i];
        const b = sameRow[i + 1];
        const gap = b.left - a.right;
        if (gap < 12 || gap > 260) continue;

        // 候选 1：放在 b 右侧同样 gap 处
        const targetRightX = b.right + gap;
        const diffR = targetRightX - afterCur.left;
        if (Math.abs(diffR) < bestGapAbs) {
          bestGapAbs = Math.abs(diffR);
          bestGapDiff = diffR;
          bestGapLabel = `${Math.round(gap)}px`;
          bestGapSpan = [b.right, targetRightX];
        }

        // 候选 2：放在 a 左侧同样 gap 处
        const targetLeftX = a.left - gap - afterCur.width;
        const diffL = targetLeftX - afterCur.left;
        if (Math.abs(diffL) < bestGapAbs) {
          bestGapAbs = Math.abs(diffL);
          bestGapDiff = diffL;
          bestGapLabel = `${Math.round(gap)}px`;
          bestGapSpan = [targetLeftX + afterCur.width, a.left];
        }
      }

      if (bestGapDiff !== null && bestGapSpan) {
        snappedX = Math.round(snappedX + bestGapDiff);
        didSnapX = true;
        guides.push({
          orientation: 'horizontal',
          pos: afterCur.centerY,
          start: bestGapSpan[0],
          end: bestGapSpan[1],
          kind: 'spacing',
          label: bestGapLabel,
        });
      }
    }
  }

  return { snappedX, snappedY, didSnapX, didSnapY, guides };
}

export type MultiAlignAction =
  | 'left'
  | 'center_h'
  | 'right'
  | 'top'
  | 'center_v'
  | 'bottom'
  | 'distribute_h'
  | 'distribute_v';

/**
 * 多选节点一键对齐 / 等距分布（Figma / LibTV 专业排版操作）
 */
export function alignSelectedNodes<T extends MinimalSnapNode>(
  nodes: T[],
  selectedIds: string[],
  action: MultiAlignAction
): T[] {
  const idSet = new Set(selectedIds);
  const targets = nodes.filter((n) => idSet.has(n.id));
  if (targets.length < 2) return nodes;

  const boxes = targets.map((n) => ({ node: n, box: getNodeVisualBox(n) }));
  const nextPosMap = new Map<string, { x: number; y: number }>();

  const minLeft = Math.min(...boxes.map((b) => b.box.left));
  const maxRight = Math.max(...boxes.map((b) => b.box.right));
  const midX = (minLeft + maxRight) / 2;

  const minTop = Math.min(...boxes.map((b) => b.box.top));
  const maxBottom = Math.max(...boxes.map((b) => b.box.bottom));
  const midY = (minTop + maxBottom) / 2;

  if (action === 'left') {
    for (const { node, box } of boxes) nextPosMap.set(node.id, { x: Math.round(minLeft), y: box.y });
  } else if (action === 'center_h') {
    for (const { node, box } of boxes) {
      nextPosMap.set(node.id, { x: Math.round(midX - box.width / 2), y: box.y });
    }
  } else if (action === 'right') {
    for (const { node, box } of boxes) {
      nextPosMap.set(node.id, { x: Math.round(maxRight - box.width), y: box.y });
    }
  } else if (action === 'top') {
    for (const { node, box } of boxes) {
      nextPosMap.set(node.id, { x: box.x, y: Math.round(minTop - NODE_HEADER_OFFSET_Y) });
    }
  } else if (action === 'center_v') {
    for (const { node, box } of boxes) {
      nextPosMap.set(node.id, {
        x: box.x,
        y: Math.round(midY - box.height / 2 - NODE_HEADER_OFFSET_Y),
      });
    }
  } else if (action === 'bottom') {
    for (const { node, box } of boxes) {
      nextPosMap.set(node.id, {
        x: box.x,
        y: Math.round(maxBottom - box.height - NODE_HEADER_OFFSET_Y),
      });
    }
  } else if (action === 'distribute_h' && boxes.length >= 3) {
    const sorted = [...boxes].sort((a, b) => a.box.left - b.box.left);
    const totalW = sorted.reduce((acc, item) => acc + item.box.width, 0);
    const firstLeft = sorted[0].box.left;
    const lastRight = sorted[sorted.length - 1].box.right;
    const gap = Math.max(24, (lastRight - firstLeft - totalW) / (sorted.length - 1));
    let cursorX = firstLeft;
    for (const item of sorted) {
      nextPosMap.set(item.node.id, { x: Math.round(cursorX), y: item.box.y });
      cursorX += item.box.width + gap;
    }
  } else if (action === 'distribute_v' && boxes.length >= 3) {
    const sorted = [...boxes].sort((a, b) => a.box.top - b.box.top);
    const totalH = sorted.reduce((acc, item) => acc + item.box.height, 0);
    const firstTop = sorted[0].box.top;
    const lastBottom = sorted[sorted.length - 1].box.bottom;
    const gap = Math.max(36, (lastBottom - firstTop - totalH) / (sorted.length - 1));
    let cursorTop = firstTop;
    for (const item of sorted) {
      nextPosMap.set(item.node.id, {
        x: item.box.x,
        y: Math.round(cursorTop - NODE_HEADER_OFFSET_Y),
      });
      cursorTop += item.box.height + gap;
    }
  }

  return nodes.map((n) => {
    const np = nextPosMap.get(n.id);
    return np ? { ...n, position: np } : n;
  });
}
