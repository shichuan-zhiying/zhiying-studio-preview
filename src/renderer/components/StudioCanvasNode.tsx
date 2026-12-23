import { useWaveform } from './useWaveform';
import React, { useEffect, useRef, useState } from 'react';
import { Handle, Position, NodeToolbar, type NodeProps, type Node } from '@xyflow/react';
import {
  FileText,
  Sparkles,
  Wand2,
  Image as ImageIcon,
  Video,
  Upload,
  Cpu,
  UserCheck,
  LayoutGrid,
  ArrowRightLeft,
  Clapperboard,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Scan,
  Loader2,
  CheckCircle2,
  Download,
  Maximize2,
  Scissors,
  History,
  Repeat2,
  SunMedium,
  Camera,
  CopyPlus,
  Trash2,
  Film,
  SlidersHorizontal,
  AudioLines,
  Plus,
  Clock,
  X,
} from 'lucide-react';
import type { CanvasNodeData, CanvasNodeKind } from '@shared/canvas-types';
import { isSinkOnlyCanvasNode, isSourceOnlyCanvasNode } from '@shared/canvas-dag';

export type CanvasQuickAction =
  | 'run'
  | 'agent_assist'
  | 'open_director'
  | 'upload_ref'
  | 'preview_lightbox'
  | 'download_media'
  | 'capture_current'
  | 'capture_first'
  | 'capture_last'
  | 'audio_split_smart'
  | 'audio_split_custom'
  | 'to_video'
  | 'to_grid9'
  | 'to_grid4'
  | 'to_bridge'
  | 'to_image'
  | 'to_llm'
  | 'relight'
  | 'upscale'
  | 'desub'
  | 'reshoot'
  | 'mocap'
  | 'split_av'
  | 'frame_cut'
  | 'replace'
  | 'erase'
  | 'extend'
  | 'cancel_run'
  | 'duplicate'
  | 'delete';

export interface StudioNodeRuntimeData extends CanvasNodeData {
  highlighted?: boolean;
  hideToolbar?: boolean;
  connectedInputsCount?: number;
  onRunSingle?: (nodeId: string) => void;
  onRecoverMovie?: (nodeId: string) => void;
  onDeleteNode?: (nodeId: string) => void;
  onPatchNode?: (nodeId: string, patch: Partial<CanvasNodeData>) => void;
  onQuickAction?: (nodeId: string, action: CanvasQuickAction) => void;
  onPlusClick?: (nodeId: string, event: React.MouseEvent) => void;
  onCaptureVideoFrame?: (
    nodeId: string,
    payload: {
      mode: 'current' | 'first' | 'last';
      dataUrl: string;
      timeLabel: string;
      width: number;
      height: number;
    }
  ) => void;
}

type StudioRFNode = Node<StudioNodeRuntimeData, 'studioNode'>;

export const NODE_KIND_META: Record<
  CanvasNodeKind,
  {
    label: string;
    subtitle: string;
    group: 'basic' | 'director';
    badgeCls: string;
    minimapColor: string;
    icon: React.FC<{ className?: string }>;
  }
> = {
  text: {
    label: '文本',
    subtitle: '创意想法 / 提示词',
    group: 'basic',
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
    minimapColor: '#64748b',
    icon: FileText,
  },
  script: {
    label: '脚本',
    subtitle: '短剧分场剧本与台词',
    group: 'basic',
    badgeCls: 'bg-sky-50 text-sky-700 border-sky-200',
    minimapColor: '#0284c7',
    icon: FileText,
  },
  image_gen: {
    label: '图片节点',
    subtitle: '文生图 / 参考图生图',
    group: 'basic',
    badgeCls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    minimapColor: '#4f46e5',
    icon: ImageIcon,
  },
  video_gen: {
    label: '视频节点',
    subtitle: '全能参考 / 图生视频 / 运镜',
    group: 'basic',
    badgeCls: 'bg-blue-50 text-blue-700 border-blue-200',
    minimapColor: '#2563eb',
    icon: Video,
  },
  director_3d: {
    label: '导演台',
    subtitle: '3D 站位 / 机位焦段 / 灯光',
    group: 'director',
    badgeCls: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    minimapColor: '#0891b2',
    icon: Clapperboard,
  },
  editor: {
    label: '剪辑预览',
    subtitle: '连接素材进入轻剪辑时间线',
    group: 'director',
    badgeCls: 'bg-violet-50 text-violet-700 border-violet-200',
    minimapColor: '#7c3aed',
    icon: Film,
  },
  audio_voice: {
    label: '音频节点',
    subtitle: '配音旁白 / 配乐 / 音效 / 智能切分',
    group: 'basic',
    badgeCls: 'bg-rose-50 text-rose-700 border-rose-200',
    minimapColor: '#e11d48',
    icon: AudioLines,
  },
  llm: {
    label: 'LLM 扩写',
    subtitle: '智能润色电影级提示词',
    group: 'basic',
    badgeCls: 'bg-amber-50 text-amber-700 border-amber-200',
    minimapColor: '#d97706',
    icon: Sparkles,
  },
  refine: {
    label: '提示词精炼',
    subtitle: '去重提纯高命中词',
    group: 'basic',
    badgeCls: 'bg-teal-50 text-teal-700 border-teal-200',
    minimapColor: '#0d9488',
    icon: Wand2,
  },
  media: {
    label: '图片素材',
    subtitle: '本地上传参考图',
    group: 'basic',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    minimapColor: '#059669',
    icon: Upload,
  },
  asset: {
    label: '角色设定',
    subtitle: '三视图锁定不换脸',
    group: 'director',
    badgeCls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    minimapColor: '#059669',
    icon: UserCheck,
  },
  grid_deduce: {
    label: '四/九宫格',
    subtitle: '剧情推演与多角度切分',
    group: 'director',
    badgeCls: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
    minimapColor: '#c026d3',
    icon: LayoutGrid,
  },
  frame_bridge: {
    label: '前后帧衔接',
    subtitle: '推演 3秒前 / 5秒后',
    group: 'director',
    badgeCls: 'bg-amber-50 text-amber-700 border-amber-200',
    minimapColor: '#d97706',
    icon: ArrowRightLeft,
  },
  comfy: {
    label: 'ComfyUI 节点',
    subtitle: '工作流导入只读节点',
    group: 'director',
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
    minimapColor: '#475569',
    icon: Cpu,
  },
};

function computeAdaptiveMediaDims(naturalW: number, naturalH: number): { width: number; height: number } {
  if (!naturalW || !naturalH || naturalW <= 0 || naturalH <= 0) {
    return { width: 292, height: 178 };
  }
  const ratio = naturalW / naturalH;
  const MAX_W = 340;
  const MAX_H = 360;
  const MIN_W = 160;
  const MIN_H = 120;

  let width: number;
  let height: number;
  if (ratio >= 1.15) {
    // 横图 / 宽画幅三视图：以舒适大宽度完整展现，绝不裁切左右
    width = Math.min(MAX_W, Math.max(260, Math.round(250 * Math.sqrt(ratio))));
    height = Math.round(width / ratio);
    if (height < MIN_H) {
      height = MIN_H;
      width = Math.min(420, Math.round(height * ratio));
    }
  } else if (ratio <= 0.85) {
    // 竖图：按原比例自然竖展
    height = Math.min(MAX_H, Math.max(280, Math.round(260 / Math.sqrt(ratio))));
    width = Math.round(height * ratio);
    if (width < MIN_W) {
      width = MIN_W;
      height = Math.min(420, Math.round(width / ratio));
    }
  } else {
    // 接近正方形
    width = 248;
    height = Math.round(width / ratio);
  }
  return { width: Math.round(width), height: Math.round(height) };
}

function getBoxDimensions(
  kind: CanvasNodeKind,
  aspectRatio?: string,
  mediaWidth?: number,
  mediaHeight?: number,
  hasAudioContent?: boolean
): { width: number; height: number } {
  if (kind === 'editor') return { width: 320, height: 196 };
  if (kind === 'audio_voice') {
    // 音频节点：未生成/空态为精致大方竖卡，已有真实音频或已生成态为紧凑高级声波播放器卡
    return hasAudioContent ? { width: 276, height: 122 } : { width: 224, height: 248 };
  }
  if (kind === 'text' || kind === 'script' || kind === 'llm' || kind === 'refine') {
    return { width: 280, height: 168 };
  }
  if (kind === 'comfy') return { width: 250, height: 108 };

  // 仅图片类节点按原图真实像素自适应；视频节点严格遵循用户自己定义的画幅比例！
  if (kind !== 'video_gen' && mediaWidth && mediaHeight && mediaWidth > 0 && mediaHeight > 0) {
    return computeAdaptiveMediaDims(mediaWidth, mediaHeight);
  }

  const r = aspectRatio || '16:9';
  if (r === '9:16') return { width: 210, height: 356 };
  if (r === '3:4' || r === '2:3') return { width: 228, height: 304 };
  if (r === '1:1') return { width: 252, height: 252 };
  if (r === '4:3' || r === '3:2') return { width: 296, height: 222 };
  if (r === '21:9') return { width: 344, height: 148 };
  return { width: 320, height: 180 }; // 16:9
}

function getResolutionText(data: CanvasNodeData, naturalSize?: { w: number; h: number } | null): string {
  if (data.kind === 'audio_voice') {
    // 空音频节点顶部不显示虚假时长，仅在已有真实音频或生成完成后显示
    return data.previewAudioUrl ? data.audioDuration || '' : '';
  }
  // 视频节点分辨率始终跟随用户选定的画幅比例，不被上游参考图像素覆盖
  if (data.kind !== 'video_gen') {
    const mw = naturalSize?.w || data.mediaWidth;
    const mh = naturalSize?.h || data.mediaHeight;
    if (mw && mh) return `${mw} × ${mh}`;
    if (data.resolutionLabel) return data.resolutionLabel;
  }
  const r = data.aspectRatio || '16:9';
  const map: Record<string, string> = {
    '9:16': '720 × 1280',
    '16:9': '1280 × 720',
    '1:1': '1024 × 1024',
    '3:4': '896 × 1152',
    '4:3': '1152 × 896',
    '2:3': '832 × 1248',
    '3:2': '1248 × 832',
    '21:9': '1536 × 640',
  };
  return map[r] || '';
}

/** 右下角「四角取景框 + 相机」截帧图标 */
const FrameCaptureIcon: React.FC<{ className?: string }> = ({ className = 'h-3.5 w-3.5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
  >
    <path d="M4 8V6a2 2 0 0 1 2-2h2" />
    <path d="M16 4h2a2 2 0 0 1 2 2v2" />
    <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
    <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
    <path d="M8.5 10.2a1 1 0 0 1 1-1h.8l.7-.9h2l.7.9h.8a1 1 0 0 1 1 1v4.3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-4.3z" />
    <circle cx="12" cy="12.3" r="1.4" />
  </svg>
);

interface MagneticHandleProps {
  type: 'target' | 'source';
  position: Position;
  nodeHovered: boolean;
  onClickAdd?: (e: React.MouseEvent) => void;
}

interface MagneticEntry {
  getEl: () => HTMLDivElement | null;
  isSource: boolean;
  isDragging: () => boolean;
  apply: (state: { active: boolean; x: number; y: number }) => void;
}

/**
 * 全局唯一磁吸调度器：
 * - 整个画布仅挂 1 个 mousemove 监听，零性能浪费
 * - 仅在连接桩「节点外侧半区」且距离 <= 70px 内感应（绝不向节点内部吸附）
 * - 多个节点邻近时，只选距离鼠标绝对最近的唯一 1 个连接桩响应吸附，其余自动复位
 */
const magneticEntries = new Map<string, MagneticEntry>();
let magneticListenerBound = false;
let magneticSeq = 0;

function dispatchGlobalMagnetic(e: MouseEvent): void {
  const FIELD_RADIUS = 70;
  const MAX_PULL = 18;

  let winnerId: string | null = null;
  let bestDist = Infinity;
  let winnerTarget = { x: 0, y: 0 };

  for (const [key, entry] of magneticEntries) {
    if (entry.isDragging()) continue;
    const el = entry.getEl();
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;

    // 严格仅向节点外侧吸附：鼠标跑进节点内侧超过 2px 即不触发该侧磁吸
    if (entry.isSource ? dx < -2 : dx > 2) continue;

    const dist = Math.hypot(dx, dy);
    if (dist <= FIELD_RADIUS && dist < bestDist) {
      bestDist = dist;
      winnerId = key;

      const scaleZoom = rect.width > 0 ? Math.max(0.3, rect.width / 20) : 1;
      const strength = Math.pow(1 - dist / FIELD_RADIUS, 0.6);
      const pullRatio = (0.38 + 0.3 * strength) / scaleZoom;

      // 保持向外基础舒展 8px，且严格锁死只能向外侧拉伸，绝不向节点内部回缩穿透边框
      const outwardBase = entry.isSource ? 8 : -8;
      let tx = outwardBase + dx * pullRatio;
      let ty = dy * pullRatio;

      if (entry.isSource) {
        tx = Math.max(8, tx);
      } else {
        tx = Math.min(-8, tx);
      }

      const maxLocalPull = MAX_PULL / Math.max(0.7, scaleZoom);
      const offsetXFromRest = tx - outwardBase;
      const pullDist = Math.hypot(offsetXFromRest, ty);
      if (pullDist > maxLocalPull) {
        const ratio = maxLocalPull / pullDist;
        tx = outwardBase + offsetXFromRest * ratio;
        ty = ty * ratio;
      }

      winnerTarget = { x: tx, y: ty };
    }
  }

  for (const [key, entry] of magneticEntries) {
    if (entry.isDragging()) continue;
    if (key === winnerId) {
      entry.apply({ active: true, x: winnerTarget.x, y: winnerTarget.y });
    } else {
      entry.apply({ active: false, x: 0, y: 0 });
    }
  }
}

function ensureGlobalMagneticListener(): void {
  if (magneticListenerBound || typeof window === 'undefined') return;
  magneticListenerBound = true;
  window.addEventListener('mousemove', dispatchGlobalMagnetic, { passive: true });
}

/* ==================== 全局拖线目标 3D 倾斜与边缘激光追光总线（60fps 零卡顿） ==================== */
interface ConnectTiltState {
  active: boolean;
  invalid: boolean;
  invalidReason?: string;
  rotX: number;
  rotY: number;
  localX: number;
  localY: number;
}

interface ConnectDropEntry {
  nodeId: string;
  getEl: () => HTMLDivElement | null;
  apply: (state: ConnectTiltState) => void;
}

type ConnectTargetValidator = (targetNodeId: string) => { valid: boolean; reason?: string };

const connectDropEntries = new Map<string, ConnectDropEntry>();
let activeConnectSourceNodeId: string | null = null;
let activeConnectValidator: ConnectTargetValidator | null = null;
let connectDropListenerBound = false;

const IDLE_TILT: ConnectTiltState = {
  active: false,
  invalid: false,
  rotX: 0,
  rotY: 0,
  localX: 0,
  localY: 0,
};

function resetAllConnectDropTargets(): void {
  for (const entry of connectDropEntries.values()) {
    entry.apply(IDLE_TILT);
  }
}

function dispatchGlobalConnectHover(e: MouseEvent): void {
  if (!activeConnectSourceNodeId) return;
  const PAD = 8;
  let hitNodeId: string | null = null;
  let hitState: ConnectTiltState = IDLE_TILT;

  for (const [nid, entry] of connectDropEntries) {
    if (nid === activeConnectSourceNodeId) continue;
    const el = entry.getEl();
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    if (
      e.clientX >= rect.left - PAD &&
      e.clientX <= rect.right + PAD &&
      e.clientY >= rect.top - PAD &&
      e.clientY <= rect.bottom + PAD
    ) {
      hitNodeId = nid;
      const check = activeConnectValidator ? activeConnectValidator(nid) : { valid: true };
      if (!check.valid) {
        hitState = {
          active: true,
          invalid: true,
          invalidReason: check.reason,
          rotX: 0,
          rotY: 0,
          localX: 0,
          localY: 0,
        };
        break;
      }

      const offsetW = el.offsetWidth || rect.width;
      const offsetH = el.offsetHeight || rect.height;
      const scaleX = rect.width / offsetW;
      const scaleY = rect.height / offsetH;

      const relX = (e.clientX - rect.left) / (scaleX || 1);
      const relY = (e.clientY - rect.top) / (scaleY || 1);
      const nx = Math.max(-1, Math.min(1, (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)));
      const ny = Math.max(-1, Math.min(1, (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)));

      hitState = {
        active: true,
        invalid: false,
        rotX: Number((-ny * 8.5).toFixed(2)),
        rotY: Number((nx * 8.5).toFixed(2)),
        localX: Math.round(relX),
        localY: Math.round(relY),
      };
      break;
    }
  }

  for (const [nid, entry] of connectDropEntries) {
    if (nid === hitNodeId) {
      entry.apply(hitState);
    } else {
      entry.apply(IDLE_TILT);
    }
  }
}

function ensureConnectDropListener(): void {
  if (connectDropListenerBound || typeof window === 'undefined') return;
  connectDropListenerBound = true;
  window.addEventListener('mousemove', dispatchGlobalConnectHover, { passive: true });
}

export function setActiveConnectDrag(
  sourceNodeId: string | null,
  validator?: ConnectTargetValidator | null
): void {
  activeConnectSourceNodeId = sourceNodeId;
  activeConnectValidator = sourceNodeId ? (validator ?? null) : null;
  if (sourceNodeId) {
    ensureConnectDropListener();
  } else {
    resetAllConnectDropTargets();
  }
}

/** 松手瞬间检测光标是否落在某个其他节点任意区域（容差 8px），用于直接建立连线 */
export function findConnectDropTargetNodeId(
  clientX: number,
  clientY: number,
  excludeNodeId: string
): string | null {
  const PAD = 8;
  for (const [nid, entry] of connectDropEntries) {
    if (nid === excludeNodeId) continue;
    const el = entry.getEl();
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (
      rect.width > 0 &&
      rect.height > 0 &&
      clientX >= rect.left - PAD &&
      clientX <= rect.right + PAD &&
      clientY >= rect.top - PAD &&
      clientY <= rect.bottom + PAD
    ) {
      return nid;
    }
  }
  return null;
}

/**
 * 精致克制的三态弹性形变 + 单赢家外向磁吸连接桩：
 * 1. 常态：紧贴节点边缘的小空心圆环（10px，无 + 号）
 * 2. 悬停节点：平滑展开为紧贴边缘外侧的通透透明圆圈 + `+` 号（24px）
 * 3. 鼠标靠近外侧 70px 内：仅距离最近的那个圆圈微微 scale(1.04) 并带着延迟阻尼向外吸向鼠标（最大 18px）
 */
const MagneticHandle: React.FC<MagneticHandleProps> = ({ type, position, nodeHovered, onClickAdd }) => {
  const handleRef = useRef<HTMLDivElement | null>(null);
  const entryKeyRef = useRef<string>('');
  if (!entryKeyRef.current) {
    magneticSeq += 1;
    entryKeyRef.current = `mh_${magneticSeq}`;
  }

  const [mag, setMag] = useState<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });
  const downPosRef = useRef<{ x: number; y: number } | null>(null);
  const isDraggingRef = useRef(false);

  const isSource = type === 'source';
  const expanded = nodeHovered || mag.active;

  useEffect(() => {
    ensureGlobalMagneticListener();
    const key = entryKeyRef.current;

    magneticEntries.set(key, {
      getEl: () => handleRef.current,
      isSource,
      isDragging: () => isDraggingRef.current,
      apply: (next) => {
        setMag((prev) => {
          if (
            prev.active === next.active &&
            Math.abs(prev.x - next.x) < 0.25 &&
            Math.abs(prev.y - next.y) < 0.25
          ) {
            return prev;
          }
          return next;
        });
      },
    });

    const onWinMouseUp = () => {
      isDraggingRef.current = false;
    };
    window.addEventListener('mouseup', onWinMouseUp, { passive: true });
    return () => {
      magneticEntries.delete(key);
      window.removeEventListener('mouseup', onWinMouseUp);
    };
  }, [isSource]);

  const restShiftX = expanded ? (isSource ? 8 : -8) : 0;
  const tx = mag.active ? mag.x : restShiftX;
  const ty = mag.active ? mag.y : 0;

  return (
    <Handle
      ref={handleRef}
      type={type}
      position={position}
      title={isSource ? '按住拖线连接，或直接点击新建下游节点' : '连接上游节点输入'}
      onMouseDown={(e) => {
        downPosRef.current = { x: e.clientX, y: e.clientY };
        isDraggingRef.current = true;
        setMag({ active: true, x: restShiftX, y: 0 });
      }}
      onClick={(e) => {
        if (!isSource || !onClickAdd) return;
        e.stopPropagation();
        const down = downPosRef.current;
        downPosRef.current = null;
        if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
          onClickAdd(e);
        }
      }}
      style={{
        left: isSource ? undefined : 0,
        right: isSource ? 0 : undefined,
      }}
      className="!flex !h-5 !w-5 !items-center !justify-center !overflow-visible !rounded-full !border-0 !bg-transparent !shadow-none"
    >
      <span
        style={{
          transform: `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${mag.active ? 1.04 : 1})`,
          transition:
            'transform 280ms cubic-bezier(0.2, 0.85, 0.3, 1.12), width 220ms cubic-bezier(0.34, 1.56, 0.64, 1), height 220ms cubic-bezier(0.34, 1.56, 0.64, 1), background-color 180ms ease, border-color 180ms ease, box-shadow 180ms ease, color 180ms ease',
        }}
        className={`pointer-events-auto flex shrink-0 cursor-crosshair items-center justify-center rounded-full backdrop-blur-md ${
          mag.active
            ? 'h-[24px] w-[24px] border-[1.5px] border-[#2563eb] bg-[#2563eb]/12 text-[#2563eb] shadow-[0_0_0_2.5px_rgba(37,99,235,0.12),0_4px_12px_rgba(37,99,235,0.18)]'
            : expanded
              ? 'h-[24px] w-[24px] border-[1.5px] border-[#94a3b8]/85 bg-white/55 text-[#475569] shadow-[0_2px_8px_rgba(15,23,42,0.08)]'
              : 'h-[10px] w-[10px] border-[1.8px] border-[#94a3b8]/85 bg-white/85 text-transparent shadow-[0_1px_3px_rgba(15,23,42,0.10)]'
        }`}
      >
        <Plus
          style={{
            transition: 'opacity 160ms ease, transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)',
          }}
          className={`pointer-events-none h-3 w-3 stroke-[2.2] ${
            expanded ? 'scale-100 opacity-100' : 'scale-50 opacity-0'
          }`}
        />
      </span>
    </Handle>
  );
};

/**
 * 浅色高级感画布节点（融合 Linear / Apple HIG Quiet Luxury 视觉规范 + LibTV 交互）：
 * - 画框外精致标题与等宽分辨率
 * - 纯白细腻画框 + 极轻云白内衬渐变 + Apple 蓝 Focus Ring
 * - 单选正上方浮现通透雕花条（多选自动隐藏）
 */
export const StudioCanvasNode: React.FC<NodeProps<StudioRFNode>> = ({ id, data, selected }) => {
  const meta = NODE_KIND_META[data.kind] ?? NODE_KIND_META.image_gen;
  const Icon = meta.icon;
  const isRunning = data.status === 'running';
  const isDone = data.status === 'done';
  const isError = data.status === 'error';

  // 视频节点仅显示真正生成或导入的视频画面，绝不把上游参考图误铺在视频框里
  const isVideo = data.kind === 'video_gen';
  const isAudio = data.kind === 'audio_voice';
  const isEditor = data.kind === 'editor';
  const isSourceOnly = isSourceOnlyCanvasNode(data);
  const isSinkOnly = isSinkOnlyCanvasNode(data);
  const hasRealVideo = isVideo && Boolean(data.previewVideoUrl);
  const hasRealAudio = isAudio && Boolean(data.previewAudioUrl);
  const visualImage = isVideo ? data.previewImageUrl : data.previewImageUrl || data.refImages?.[0];
  const isTextEditable =
    data.kind === 'text' || data.kind === 'script' || data.kind === 'llm' || data.kind === 'refine';

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(data.title || meta.label);
  const [nodeHovered, setNodeHovered] = useState(false);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [realCurrentTime, setRealCurrentTime] = useState(0);
  const [realDuration, setRealDuration] = useState<number>(data.durationSec || 5);
  const bars = useWaveform(hasRealAudio ? data.previewAudioUrl : undefined, realDuration);
  const [volume, setVolume] = useState(70);
  const [showVolume, setShowVolume] = useState(false);
  const [showCaptureMenu, setShowCaptureMenu] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    data.mediaWidth && data.mediaHeight ? { w: data.mediaWidth, h: data.mediaHeight } : null
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const scrubTrackRef = useRef<HTMLDivElement | null>(null);
  const cardBoxRef = useRef<HTMLDivElement | null>(null);
  const [dropTilt, setDropTilt] = useState<ConnectTiltState>(IDLE_TILT);

  // 注册到全局拖线命中总线，支持拖线到卡片任意位置时触发 3D 倾斜 + 边缘激光追光
  useEffect(() => {
    connectDropEntries.set(id, {
      nodeId: id,
      getEl: () => cardBoxRef.current,
      apply: (next) => {
        setDropTilt((prev) => {
          if (!prev.active && !next.active) return prev;
          if (
            prev.active === next.active &&
            prev.invalid === next.invalid &&
            prev.invalidReason === next.invalidReason &&
            Math.abs(prev.rotX - next.rotX) < 0.15 &&
            Math.abs(prev.rotY - next.rotY) < 0.15 &&
            Math.abs(prev.localX - next.localX) < 1.5 &&
            Math.abs(prev.localY - next.localY) < 1.5
          ) {
            return prev;
          }
          return next;
        });
      },
    });
    return () => {
      connectDropEntries.delete(id);
    };
  }, [id]);

  // 生成中实时计时器（用于精确显示「已等 X 分钟」）
  useEffect(() => {
    if (!isRunning) {
      setElapsedSec(0);
      return;
    }
    const startAt = data.generatingStartedAt || Date.now();
    const sync = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - startAt) / 1000)));
    sync();
    const timer = window.setInterval(sync, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, data.generatingStartedAt]);

  // 当图片源切换时同步重置/对齐自然尺寸
  useEffect(() => {
    if (data.mediaWidth && data.mediaHeight) {
      setNaturalSize({ w: data.mediaWidth, h: data.mediaHeight });
    } else if (!visualImage && !hasRealVideo) {
      setNaturalSize(null);
    }
  }, [data.mediaWidth, data.mediaHeight, visualImage, hasRealVideo]);

  useEffect(() => {
    if (data.durationSec && data.durationSec > 0) {
      setRealDuration(data.durationSec);
    }
  }, [data.durationSec]);

  // 同步真实视频/音频音量
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume / 100));
      videoRef.current.muted = volume === 0;
    }
    if (audioRef.current) {
      audioRef.current.volume = Math.max(0, Math.min(1, volume / 100));
      audioRef.current.muted = volume === 0;
    }
  }, [volume]);

  const totalSec = Math.max(
    0.01,
    Math.round((((hasRealVideo || hasRealAudio) && realDuration) || data.durationSec || 5) * 1000) / 1000
  );

  const togglePlayMedia = () => {
    if (hasRealVideo && videoRef.current) {
      const v = videoRef.current;
      if (v.paused) {
        void v
          .play()
          .then(() => setPlaying(true))
          .catch(() => setPlaying(false));
      } else {
        v.pause();
        setPlaying(false);
      }
      return;
    }
    if (hasRealAudio && audioRef.current) {
      const a = audioRef.current;
      if (a.paused) {
        void a
          .play()
          .then(() => setPlaying(true))
          .catch(() => setPlaying(false));
      } else {
        a.pause();
        setPlaying(false);
      }
      return;
    }
    data.onQuickAction?.(id, 'run');
  };

  const seekMediaPercent = (pct: number) => {
    setProgress(pct);
    if (hasRealVideo && videoRef.current && videoRef.current.duration > 0) {
      const targetTime = (pct / 100) * videoRef.current.duration;
      videoRef.current.currentTime = targetTime;
      setRealCurrentTime(targetTime);
    } else if (hasRealAudio && audioRef.current && audioRef.current.duration > 0) {
      const targetTime = (pct / 100) * audioRef.current.duration;
      audioRef.current.currentTime = targetTime;
      setRealCurrentTime(targetTime);
    }
  };

  const captureRealVideoFrame = (mode: 'current' | 'first' | 'last') => {
    setShowCaptureMenu(false);
    const v = videoRef.current;
    if (!hasRealVideo || !v || v.videoWidth === 0 || v.videoHeight === 0 || !data.onCaptureVideoFrame) {
      data.onQuickAction?.(
        id,
        mode === 'current' ? 'capture_current' : mode === 'first' ? 'capture_first' : 'capture_last'
      );
      return;
    }

    const doDraw = () => {
      const canvas = document.createElement('canvas');
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      const t = v.currentTime || 0;
      const mins = Math.floor(t / 60);
      const secs = (t % 60).toFixed(2).padStart(5, '0');
      data.onCaptureVideoFrame?.(id, {
        mode,
        dataUrl,
        timeLabel: `${String(mins).padStart(2, '0')}:${secs}`,
        width: v.videoWidth,
        height: v.videoHeight,
      });
    };

    if (mode === 'current') {
      doDraw();
      return;
    }
    const prevTime = v.currentTime;
    const wasPaused = v.paused;
    v.pause();
    const target = mode === 'first' ? 0.02 : Math.max(0, (v.duration || 1) - 0.08);
    const onSeeked = () => {
      v.removeEventListener('seeked', onSeeked);
      doDraw();
      v.currentTime = prevTime;
      if (!wasPaused) void v.play();
    };
    v.addEventListener('seeked', onSeeked, { once: true });
    v.currentTime = target;
  };

  const curSec =
    hasRealVideo || hasRealAudio ? Math.round(realCurrentTime) : Math.round((progress / 100) * totalSec);
  const fmtTime = (s: number) => {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  };

  const hasAudioContent = isAudio && hasRealAudio;
  const dims = getBoxDimensions(
    data.kind,
    data.aspectRatio,
    naturalSize?.w || data.mediaWidth,
    naturalSize?.h || data.mediaHeight,
    hasAudioContent
  );
  const resText =
    isTextEditable || isEditor || isVideo
      ? ''
      : isAudio && hasRealAudio
        ? fmtTime(totalSec)
        : getResolutionText(data, naturalSize);
  const label = data.title || meta.label;
  const shot = isVideo && label.match(/^第\s*(\d+)\s*组\s*[（(][^）)]*[）)]\s*(?:[·：:—-]\s*(.+))?\s*$/);
  const compact = shot
    ? shot[2]
      ? shot[1].padStart(2, '0') + ' · ' + shot[2]
      : '第 ' + shot[1].padStart(2, '0') + ' 组'
    : label;

  const fire = (action: CanvasQuickAction) => (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowCaptureMenu(false);
    data.onQuickAction?.(id, action);
  };

  const toolBtnCls =
    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-[#334155] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]';

  const videoStatusMeta = (() => {
    if (isRunning) {
      return {
        text: '生成中',
        cls: 'bg-blue-100/90 text-[#2563eb] ring-1 ring-blue-200/80',
        dot: 'bg-[#2563eb] animate-pulse',
      };
    }
    if (data.status === 'queued') {
      return {
        text: '排队中',
        cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
        dot: 'bg-amber-500',
      };
    }
    if (data.recoveryReceipt && !data.receipt)
      return {
        text: '可取回',
        cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
        dot: 'bg-amber-500',
      };
    if (isDone) {
      return {
        text: '已完成',
        cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80',
        dot: 'bg-emerald-500',
      };
    }
    if (isError) {
      return {
        text: '失败',
        cls: 'bg-rose-50 text-rose-600 ring-1 ring-rose-200/80',
        dot: 'bg-rose-500',
      };
    }
    if (data.status === 'stale') {
      return {
        text: '待更新',
        cls: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/80',
        dot: 'bg-amber-400',
      };
    }
    return {
      text: '待生成',
      cls: 'bg-slate-100 text-[#64748b] ring-1 ring-slate-200/80',
      dot: 'bg-slate-400',
    };
  })();

  const waitedText =
    elapsedSec >= 60
      ? `已等 ${Math.floor(elapsedSec / 60)} 分钟（一般要几分钟）`
      : `已等 0 分钟（${elapsedSec} 秒 · 一般要几分钟）`;

  const handleScrubPointerDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const track = scrubTrackRef.current;
    if (!track) return;
    const updateByClientX = (clientX: number) => {
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
      seekMediaPercent(pct);
    };
    updateByClientX(e.clientX);
    const onMove = (ev: MouseEvent) => updateByClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      onMouseEnter={() => setNodeHovered(true)}
      onMouseLeave={() => setNodeHovered(false)}
      className="zc-node group/node relative select-none"
      data-kind={data.kind}
      data-playing={playing}
      data-ready={data.status}
      data-moving={dropTilt.active}
      style={{ width: dims.width }}
    >
      {/* 单选顶部雕花悬浮条（多选时自动隐藏） */}
      <NodeToolbar isVisible={Boolean(selected) && !data.hideToolbar} position={Position.Top} offset={28}>
        <div className="zc-node-actions flex items-center gap-0.5 rounded-full border border-[#e2e6ee] bg-white/95 px-2 py-1 text-[11px] text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.05),0_12px_32px_-4px_rgba(15,23,42,0.12)] backdrop-blur-md">
          <button
            type="button"
            onClick={fire('agent_assist')}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 font-semibold text-[#0f172a] transition hover:bg-[#f1f5f9]"
          >
            <span className="zc-spark h-3.5 w-3.5 rounded-full bg-gradient-to-tr from-[#38bdf8] via-[#2563eb] to-[#67e8f9] shadow-[0_0_6px_rgba(37,99,235,0.35)]" />
            创作助手
          </button>

          <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />

          {hasRealVideo && (
            <>
              <button type="button" onClick={fire('mocap')} className={toolBtnCls}>
                <Sparkles className="h-3 w-3 text-[#2563eb]" />
                动作参考
              </button>
              <button
                type="button"
                onClick={fire('upscale')}
                title="本机插值放大，最大 3840 × 2160"
                className={toolBtnCls}
              >
                <span className="rounded border border-[#64748b] px-0.5 text-[8px] font-bold leading-tight text-[#334155]">
                  2×
                </span>
                本机放大
              </button>
              <button type="button" onClick={fire('desub')} className={toolBtnCls}>
                移除字幕轨
              </button>
              <button type="button" onClick={fire('reshoot')} className={toolBtnCls}>
                片段重拍
              </button>
              <button
                type="button"
                onClick={() => captureRealVideoFrame('last')}
                title="一键截取尾帧生成下游图片节点"
                className={toolBtnCls}
              >
                <Scan className="h-3 w-3 text-[#475569]" />
                截尾帧
              </button>
            </>
          )}

          {(data.kind === 'image_gen' ||
            data.kind === 'media' ||
            data.kind === 'asset' ||
            data.kind === 'grid_deduce' ||
            data.kind === 'frame_bridge') && (
            <>
              <button type="button" onClick={fire('to_video')} className={toolBtnCls}>
                <Video className="h-3 w-3 text-[#2563eb]" />
                图生视频
              </button>
              <button type="button" onClick={fire('to_grid9')} className={toolBtnCls}>
                <Camera className="h-3 w-3 text-[#475569]" />
                多角度
              </button>
              <button type="button" onClick={fire('relight')} className={toolBtnCls}>
                <SunMedium className="h-3 w-3 text-[#475569]" />
                光线设定
              </button>
              <button type="button" onClick={fire('upscale')} className={toolBtnCls}>
                <span className="rounded border border-[#64748b] px-0.5 text-[8px] font-bold leading-tight text-[#334155]">
                  2×
                </span>
                本机放大
              </button>
              <button
                type="button"
                onClick={fire('open_director')}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-[#2563eb] transition hover:bg-blue-50"
              >
                <Clapperboard className="h-3 w-3" />
                导演台
              </button>
            </>
          )}

          {isAudio && hasRealAudio && (
            <>
              <button type="button" onClick={fire('audio_split_custom')} className={toolBtnCls}>
                <SlidersHorizontal className="h-3 w-3 text-[#475569]" />
                自定义切分
              </button>
              <button
                type="button"
                onClick={fire('audio_split_smart')}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-[#2563eb] transition hover:bg-blue-50"
              >
                <Sparkles className="h-3 w-3" />
                智能切分
              </button>
            </>
          )}

          {isTextEditable && (
            <>
              <button
                type="button"
                onClick={fire('run')}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white shadow-xs transition hover:bg-[#1e293b]"
              >
                <Play className="h-3 w-3 fill-current" />
                运行
              </button>
              <button type="button" onClick={fire('to_image')} className={toolBtnCls}>
                <ImageIcon className="h-3 w-3 text-[#475569]" />
                生图
              </button>
              <button type="button" onClick={fire('to_video')} className={toolBtnCls}>
                <Video className="h-3 w-3 text-[#2563eb]" />
                生视频
              </button>
              <button type="button" onClick={fire('to_grid4')} className={toolBtnCls}>
                <LayoutGrid className="h-3 w-3 text-[#475569]" />
                四宫格
              </button>
            </>
          )}

          <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />

          {hasRealAudio && (
            <button type="button" onClick={fire('download_media')} title="另存音频" className={toolBtnCls}>
              <Download size={14} />
              另存音频
            </button>
          )}
          {(visualImage || data.previewVideoUrl) && (
            <>
              <button
                type="button"
                onClick={fire('download_media')}
                title={data.previewVideoUrl ? '另存视频' : hasRealAudio ? '另存音频' : '另存图片'}
                className="shrink-0 rounded-full p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={fire('preview_lightbox')}
                title="全屏放大查看"
                className="shrink-0 rounded-full p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={fire('duplicate')}
            title="复制节点 (Ctrl+D)"
            className="shrink-0 rounded-full p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <CopyPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fire('delete')}
            title="删除节点 (Delete)"
            className="shrink-0 rounded-full p-1.5 text-[#64748b] transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </NodeToolbar>

      {/* 画框外部正上方极简精致标题 + 视频专属时长与生成状态 + 等宽分辨率 */}
      <div className="scene-title mb-1.5 flex items-center justify-between gap-2 px-0.5 text-[11px]">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 font-medium text-[#334155]">
          <Icon className={`h-3.5 w-3.5 shrink-0 ${selected ? 'text-[#2563eb]' : 'text-[#64748b]'}`} />
          {editingTitle ? (
            <input
              autoFocus
              value={titleDraft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={() => {
                setEditingTitle(false);
                const next = titleDraft.trim();
                if (next && next !== data.title) {
                  data.onPatchNode?.(id, { title: next });
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') {
                  (e.currentTarget as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  setTitleDraft(data.title || meta.label);
                  setEditingTitle(false);
                }
              }}
              className="nodrag nowheel w-full rounded-md border border-[#2563eb] bg-white px-1.5 py-0 text-[11px] font-medium text-[#0f172a] outline-none ring-2 ring-[#2563eb]/15"
            />
          ) : (
            <span
              onDoubleClick={(e) => {
                e.stopPropagation();
                setTitleDraft(data.title || meta.label);
                setEditingTitle(true);
              }}
              title={label + ' · 双击重命名'}
              className="cursor-text truncate rounded px-0.5 transition hover:bg-slate-200/60 hover:text-[#0f172a]"
            >
              {compact}
            </span>
          )}

          {data.syncConflict && <span className="shrink-0 text-[10px] text-amber-700">待核对</span>}
          {data.detached && <span className="shrink-0 text-[10px] text-amber-700">已移出文档</span>}
          {/* 视频节点标题右侧：· XX 秒 + 状态胶囊 */}
          {isVideo ? (
            <>
              <span className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums text-[#64748b]">
                · {totalSec} 秒
              </span>
              <span
                title={videoStatusMeta.text}
                data-state={videoStatusMeta.text}
                data-static={!!data.posterRel && !hasRealVideo}
                className={`scene-status inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[9px] font-semibold leading-none ${videoStatusMeta.cls}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${videoStatusMeta.dot}`} />
                <span>{videoStatusMeta.text}</span>
              </span>
            </>
          ) : (
            <>
              {isRunning && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[#2563eb]" />}
              {isDone && !isRunning && <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />}
            </>
          )}
        </div>
        {resText && (
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-[#94a3b8]">{resText}</span>
        )}
      </div>

      {/* 主画框容器（支持拖线命中时的 3D 透视按压倾斜 + 边缘激光追光；非法目标则显示红色禁连提示） */}
      <div
        ref={cardBoxRef}
        style={{
          height: dims.height,
          transform:
            dropTilt.active && !dropTilt.invalid
              ? `perspective(900px) rotateX(${dropTilt.rotX}deg) rotateY(${dropTilt.rotY}deg) scale(1.012)`
              : undefined,
          transformStyle: 'preserve-3d',
          transition:
            'transform 160ms cubic-bezier(0.22, 1, 0.36, 1), border-color 180ms ease, box-shadow 180ms ease',
        }}
        className={`zc-card relative w-full overflow-visible rounded-2xl border bg-white ${
          dropTilt.active && dropTilt.invalid
            ? 'border-rose-400 shadow-[0_0_0_2px_rgba(244,63,94,0.32),0_12px_28px_-6px_rgba(244,63,94,0.22)]'
            : dropTilt.active
              ? 'border-[#38bdf8] shadow-[0_0_0_2px_rgba(56,189,248,0.45),0_0_28px_rgba(37,99,235,0.28),0_18px_40px_-8px_rgba(15,23,42,0.16)]'
              : data.highlighted
                ? 'border-[#2563eb] shadow-[0_0_0_4px_rgba(37,99,235,0.18),0_12px_28px_-4px_rgba(15,23,42,0.12)]'
                : selected
                  ? 'border-[#2563eb] shadow-[0_0_0_3px_rgba(37,99,235,0.12),0_14px_32px_-6px_rgba(15,23,42,0.12)]'
                  : isError
                    ? 'border-rose-400 shadow-[0_0_0_3px_rgba(244,63,94,0.12)]'
                    : 'border-[#e2e6ee] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_14px_-2px_rgba(15,23,42,0.06)] hover:border-[#cbd5e1] hover:shadow-[0_6px_20px_-4px_rgba(15,23,42,0.10)]'
        }`}
      >
        {/* 非法目标拖线命中时的醒目禁连红胶囊 */}
        {dropTilt.active && dropTilt.invalid && (
          <div className="pointer-events-none absolute -top-9 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-full border border-rose-200 bg-rose-600 px-3 py-1 text-[11px] font-medium text-white shadow-[0_6px_18px_rgba(244,63,94,0.35)]">
            不可连接：{dropTilt.invalidReason || '节点类型不匹配'}
          </div>
        )}
        {/* 拖线靠近合法卡片时的边缘激光追光流光描边 + 表面柔和追光高光 */}
        {dropTilt.active && !dropTilt.invalid && (
          <>
            {/* 边缘锐利冰白→电光蓝追光激光边框（mask 镂空 2.5px 边） */}
            <div
              style={{
                background: `radial-gradient(190px circle at ${dropTilt.localX}px ${dropTilt.localY}px, #ffffff 0%, #7dd3fc 24%, #2563eb 56%, rgba(56, 189, 248, 0.16) 100%)`,
                padding: '2.5px',
                WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
                WebkitMaskComposite: 'xor',
                maskComposite: 'exclude',
                filter: 'drop-shadow(0 0 6px rgba(56, 189, 248, 0.85))',
              }}
              className="pointer-events-none absolute -inset-[1.5px] z-30 rounded-[17px]"
            />
            {/* 跟随光标的卡片表面柔和玻璃光晕 */}
            <div
              style={{
                background: `radial-gradient(220px circle at ${dropTilt.localX}px ${dropTilt.localY}px, rgba(56, 189, 248, 0.22), rgba(37, 99, 235, 0.06) 52%, transparent 78%)`,
              }}
              className="pointer-events-none absolute inset-0 z-30 rounded-[15px]"
            />
          </>
        )}
        {/* 左侧动态三态磁吸输入连接桩（纯本地导入素材节点无上游输入，隐藏左侧输入桩） */}
        {!isSourceOnly && <MagneticHandle type="target" position={Position.Left} nodeHovered={nodeHovered} />}

        {/* 纯净媒体圆角内容区 */}
        <div className="relative h-full w-full overflow-hidden rounded-[15px]">
          {/* A. 图片 / 视频 / 资产 / 宫格 / 前后帧 / 导演台 */}
          {!isTextEditable && !isAudio && !isEditor && data.kind !== 'comfy' && (
            <>
              {hasRealVideo || visualImage ? (
                <div
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    data.onQuickAction?.(id, 'preview_lightbox');
                  }}
                  className={`relative h-full w-full cursor-pointer ${
                    hasRealVideo ? 'bg-slate-950' : 'bg-[#f1f5f9]'
                  }`}
                >
                  {hasRealVideo ? (
                    <video
                      ref={videoRef}
                      src={data.previewVideoUrl}
                      poster={data.previewImageUrl}
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={(e) => {
                        const v = e.currentTarget;
                        if (v.duration && Number.isFinite(v.duration)) {
                          setRealDuration(v.duration);
                        }
                      }}
                      onTimeUpdate={(e) => {
                        const v = e.currentTarget;
                        setRealCurrentTime(v.currentTime);
                        if (v.duration > 0) {
                          setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
                        }
                      }}
                      onEnded={() => setPlaying(false)}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <img
                      src={visualImage}
                      alt={data.title}
                      onLoad={(e) => {
                        if (isVideo) return;
                        const img = e.currentTarget;
                        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                          const w = img.naturalWidth;
                          const h = img.naturalHeight;
                          setNaturalSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
                          if (data.previewImageUrl && (data.mediaWidth !== w || data.mediaHeight !== h)) {
                            data.onPatchNode?.(id, {
                              mediaWidth: w,
                              mediaHeight: h,
                              resolutionLabel: `${w} × ${h}`,
                            });
                          }
                        }
                      }}
                      className={`h-full w-full ${isVideo ? 'object-cover' : 'object-contain'}`}
                    />
                  )}

                  {!isVideo && !data.previewImageUrl && visualImage && (
                    <span className="zc-ref-tag">参考图</span>
                  )}
                  {isVideo && data.posterRel && !hasRealVideo && (
                    <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-2 py-1 text-[10px] text-white backdrop-blur-sm">
                      分镜静帧
                    </span>
                  )}
                  {hasRealVideo && (
                    <div className="absolute right-2 top-2 flex items-center gap-1 opacity-0 transition group-hover/node:opacity-100">
                      <button
                        type="button"
                        onClick={fire('run')}
                        title="重新生成"
                        className="nodrag rounded-lg bg-slate-900/60 p-1.5 text-white backdrop-blur-md transition hover:bg-slate-900/80"
                      >
                        <Repeat2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={fire('preview_lightbox')}
                        title="放大查看"
                        className="nodrag rounded-lg bg-slate-900/60 p-1.5 text-white backdrop-blur-md transition hover:bg-slate-900/80"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  {isVideo && !hasRealVideo && visualImage && (
                    <div className="scene-hint">双击查看分镜静帧</div>
                  )}
                  {hasRealVideo && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="zc-play nodrag absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-slate-950/88 via-slate-950/48 to-transparent px-3 pb-2.5 pt-7 text-[11px] text-white/95"
                    >
                      <button
                        type="button"
                        onClick={togglePlayMedia}
                        title={playing ? '暂停' : '播放'}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/12 backdrop-blur-xs transition hover:bg-white/25"
                      >
                        {playing ? (
                          <Pause className="h-3 w-3 fill-current" />
                        ) : (
                          <Play className="ml-0.5 h-3 w-3 fill-current" />
                        )}
                      </button>

                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/90">
                        {fmtTime(curSec)}
                      </span>

                      {/* 电影级定制纤细进度条（彻底告别原生大白球） */}
                      <div
                        ref={scrubTrackRef}
                        onMouseDown={handleScrubPointerDown}
                        className="group/scrub relative flex h-4 min-w-0 flex-1 cursor-pointer items-center"
                      >
                        <div className="relative h-[3px] w-full overflow-visible rounded-full bg-white/25 transition-all group-hover/scrub:h-[4.5px]">
                          <div
                            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
                            className="relative h-full rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
                          >
                            <span className="absolute -right-[5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2 scale-75 rounded-full bg-white opacity-0 shadow-[0_1px_4px_rgba(0,0,0,0.45)] transition group-hover/scrub:scale-100 group-hover/scrub:opacity-100" />
                          </div>
                        </div>
                      </div>

                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-white/75">
                        {fmtTime(totalSec)}
                      </span>

                      {/* 音量按钮 + 悬停竖向精细滑块 */}
                      <div
                        className="relative"
                        onMouseEnter={() => setShowVolume(true)}
                        onMouseLeave={() => setShowVolume(false)}
                      >
                        <button
                          type="button"
                          onClick={() => setVolume((v) => (v > 0 ? 0 : 70))}
                          title={volume === 0 ? '取消静音' : '静音'}
                          className="flex h-6 w-6 items-center justify-center rounded-lg text-white/90 transition hover:bg-white/18 hover:text-white"
                        >
                          {volume === 0 ? (
                            <VolumeX className="h-3.5 w-3.5" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {showVolume && (
                          <div className="absolute bottom-full left-1/2 z-30 -translate-x-1/2 pb-1.5">
                            <div className="flex flex-col items-center gap-1.5 rounded-xl border border-white/12 bg-slate-900/92 px-2.5 py-2.5 shadow-2xl backdrop-blur-md">
                              <span className="font-mono text-[10px] tabular-nums text-white/90">
                                {volume}
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={100}
                                value={volume}
                                onChange={(e) => setVolume(Number(e.target.value))}
                                style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
                                className="h-16 w-1 cursor-pointer accent-[#38bdf8]"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* 右下角取景框相机图标：直接点击截取当前帧，鼠标悬停向上浮出 3 项 */}
                      <div
                        className="relative"
                        onMouseEnter={() => setShowCaptureMenu(true)}
                        onMouseLeave={() => setShowCaptureMenu(false)}
                      >
                        <button
                          type="button"
                          onClick={() => captureRealVideoFrame('current')}
                          title="点击直接截取当前帧 · 悬停可选首帧/尾帧"
                          className="flex h-6 w-6 items-center justify-center rounded-lg text-white/90 transition hover:bg-white/18 hover:text-white"
                        >
                          <FrameCaptureIcon className="h-4 w-4" />
                        </button>
                        {showCaptureMenu && (
                          <div className="absolute bottom-full right-0 z-40 pb-2">
                            <div className="w-[104px] rounded-xl border border-white/12 bg-slate-900/94 p-1 text-[11px] font-medium text-white/95 shadow-[0_14px_34px_rgba(0,0,0,0.45)] backdrop-blur-md">
                              <button
                                type="button"
                                onClick={() => captureRealVideoFrame('current')}
                                className="block w-full rounded-lg px-2.5 py-1.5 text-left transition hover:bg-white/14"
                              >
                                截取当前帧
                              </button>
                              <button
                                type="button"
                                onClick={() => captureRealVideoFrame('first')}
                                className="block w-full rounded-lg px-2.5 py-1.5 text-left transition hover:bg-white/14"
                              >
                                截取首帧
                              </button>
                              <button
                                type="button"
                                onClick={() => captureRealVideoFrame('last')}
                                className="block w-full rounded-lg px-2.5 py-1.5 text-left transition hover:bg-white/14"
                              >
                                截取尾帧
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {!isVideo && data.previewText && (
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/70 to-transparent px-2.5 pb-2 pt-6 text-[10px] leading-4 text-white opacity-0 transition group-hover/node:opacity-100">
                      <p className="line-clamp-2">{data.previewText}</p>
                    </div>
                  )}
                </div>
              ) : (
                /* 空节点高雅轻云白内衬（彻底告别灰扑扑的土方块） */
                <div className="relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#fafbfd] to-[#f1f4f9] px-4 text-center">
                  {data.kind === 'grid_deduce' ? (
                    <div
                      className={`grid w-full gap-1.5 ${
                        data.gridMode === '3x3' ? 'grid-cols-3' : 'grid-cols-2'
                      }`}
                    >
                      {Array.from({ length: data.gridMode === '3x3' ? 9 : 4 }, (_, i) => (
                        <div
                          key={i}
                          className="flex h-9 items-center justify-center rounded-lg border border-[#e2e6ee] bg-white text-[10px] font-medium text-[#64748b] shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                        >
                          {data.gridMode === '3x3' ? `机位${i + 1}` : `第${i + 1}格`}
                        </div>
                      ))}
                    </div>
                  ) : isVideo ? (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#e2e6ee] bg-white text-[#64748b] shadow-[0_2px_8px_rgba(15,23,42,0.06)] transition group-hover/node:scale-105 group-hover/node:text-[#2563eb]">
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </div>
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#e2e6ee] bg-white text-[#64748b] shadow-[0_2px_8px_rgba(15,23,42,0.06)] transition group-hover/node:scale-105 group-hover/node:text-[#2563eb]">
                      <Icon className="h-5 w-5" />
                    </div>
                  )}

                  {data.previewText || data.prompt ? (
                    <p className="mt-3 line-clamp-3 max-w-[92%] text-[11px] leading-[1.45] text-[#475569]">
                      {data.previewText || data.prompt}
                    </p>
                  ) : (
                    (data.kind === 'image_gen' || data.kind === 'video_gen') && (
                      <div className="nodrag absolute bottom-3 left-3 right-3 flex flex-col items-start gap-1.5 text-left">
                        <span className="text-[10px] font-medium text-[#94a3b8]">尝试：</span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={fire('upload_ref')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#e2e6ee] bg-white/95 px-2 py-1 text-[10px] font-medium text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-[#2563eb]/40 hover:text-[#2563eb]"
                          >
                            <Upload className="h-2.5 w-2.5" />
                            {isVideo ? '上传首帧图' : '上传参考图'}
                          </button>
                          <button
                            type="button"
                            onClick={fire('open_director')}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#e2e6ee] bg-white/95 px-2 py-1 text-[10px] font-medium text-[#334155] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-[#2563eb]/40 hover:text-[#2563eb]"
                          >
                            <Clapperboard className="h-2.5 w-2.5" />
                            3D 导演台
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </>
          )}

          {/* B. 音频节点：空态 极简大方竖卡 +「尝试：音频生视频」，有真实音频/已生成态切为精致声波播放器 */}
          {isAudio && (
            <>
              {hasRealAudio && (
                <audio
                  ref={audioRef}
                  src={data.previewAudioUrl}
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    const a = e.currentTarget;
                    if (a.duration && Number.isFinite(a.duration)) {
                      setRealDuration(a.duration);
                    }
                  }}
                  onTimeUpdate={(e) => {
                    const a = e.currentTarget;
                    setRealCurrentTime(a.currentTime);
                    if (a.duration > 0) {
                      setProgress(Math.min(100, (a.currentTime / a.duration) * 100));
                    }
                  }}
                  onEnded={() => setPlaying(false)}
                />
              )}

              {hasAudioContent ? (
                <div className="zc-audio flex h-full w-full flex-col justify-between bg-gradient-to-b from-white to-[#f8fafc] p-3">
                  {/* 可点击跳转进度的声波视窗 */}
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                      seekMediaPercent(pct);
                    }}
                    data-wave-peaks={bars.join(',')}
                    title="点击声波任意位置跳转播放进度"
                    role="slider"
                    aria-label="音频进度"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        e.stopPropagation();
                        seekMediaPercent(
                          Math.max(0, Math.min(100, progress + (e.key === 'ArrowRight' ? 5 : -5)))
                        );
                      }
                    }}
                    className="nodrag relative flex h-12 cursor-pointer items-center justify-between gap-[2px] rounded-xl border border-[#e2e6ee] bg-white px-2.5 shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-[#cbd5e1]"
                  >
                    <div
                      style={{ left: `${Math.max(4, Math.min(96, progress))}%` }}
                      className="pointer-events-none absolute inset-y-1.5 w-[2px] rounded-full bg-[#2563eb] shadow-[0_0_6px_rgba(37,99,235,0.45)] transition-all"
                    />
                    {bars.map((h, idx) => (
                      <span
                        key={idx}
                        style={{ height: `${Math.max(3, Math.round((h / 100) * 32))}px` }}
                        className={`w-[3px] rounded-full transition ${
                          (idx / bars.length) * 100 <= progress ? 'zc-played bg-[#0f172a]' : 'bg-[#cbd5e1]'
                        }`}
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#64748b]">
                    <span>{fmtTime(curSec)}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePlayMedia();
                      }}
                      className="nodrag flex h-7 w-7 items-center justify-center rounded-full bg-[#111827] text-white shadow-xs transition hover:scale-105 hover:bg-[#2563eb]"
                    >
                      {playing ? (
                        <Pause className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="ml-0.5 h-3 w-3 fill-current" />
                      )}
                    </button>
                    <span>{fmtTime(totalSec)}</span>
                  </div>
                </div>
              ) : isRunning ? (
                <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#f0f7ff] via-[#f8fafc] to-[#e0f2fe] px-4 text-center">
                  <div className="mb-3 flex h-12 items-end gap-1.5">
                    {[18, 32, 42, 26, 38, 22, 30].map((h, i) => (
                      <span
                        key={i}
                        style={{
                          height: `${h}px`,
                          animationDelay: `${i * 0.12}s`,
                        }}
                        className="w-1.5 animate-pulse rounded-full bg-gradient-to-t from-[#2563eb] to-[#38bdf8]"
                      />
                    ))}
                  </div>
                  <div className="text-xs font-semibold text-[#0f172a]">正在准备配音…</div>
                  <div className="mt-1 text-[10px] text-[#64748b]">{data.modelId || '写作助手'}</div>
                </div>
              ) : (
                <div className="relative flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#fafbfd] to-[#f1f5f9]/70 px-4">
                  {/* 正中极简大声波图标 */}
                  <div className="-mt-5 flex h-14 w-14 items-center justify-center rounded-2xl text-[#cbd5e1] transition group-hover/node:scale-105 group-hover/node:text-[#94a3b8]">
                    <AudioLines className="h-9 w-9 stroke-[1.7]" />
                  </div>

                  <p className="mt-2 line-clamp-4 text-center text-xs leading-5 text-[#64748b]">
                    {data.previewText || data.prompt || '输入台词，或导入本地录音'}
                  </p>
                </div>
              )}
            </>
          )}

          {/* C. 剪辑器预览节点 */}
          {isEditor && (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#fafbfd] to-[#f1f4f9] p-4 text-center">
              {data.timelineClips?.some((c) => !!c.thumb) ? (
                <div className="mb-3 flex h-[88px] w-full items-center justify-center gap-1 px-4">
                  {data.timelineClips
                    .filter((c) => c.thumb)
                    .slice(0, 4)
                    .map((c, i) => (
                      <img
                        key={i}
                        src={c.thumb}
                        alt=""
                        className="pointer-events-none h-full min-w-0 flex-1 rounded-md object-cover"
                      />
                    ))}
                </div>
              ) : (
                <>
                  {' '}
                  <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl border border-[#e2e6ee] bg-white text-[#475569] shadow-[0_2px_8px_rgba(15,23,42,0.05)]">
                    <Scissors className="h-5 w-5" />
                  </div>
                </>
              )}
              <div className="text-xs font-semibold text-[#1e293b]">
                {data.timelineClips && data.timelineClips.length > 0
                  ? `已接入 ${data.timelineClips.length} 段轨道素材`
                  : '连接素材节点以进入剪辑器'}
              </div>
              <p className="mt-1 text-[10px] text-[#94a3b8]">点击打开剪辑器，预览或导出 MP4</p>
            </div>
          )}

          {/* D. 文本 / 脚本 / LLM / 精炼 卡片 */}
          {isTextEditable && (
            <div className="flex h-full w-full flex-col bg-white p-2.5">
              <textarea
                value={data.prompt}
                onChange={(e) => data.onPatchNode?.(id, { prompt: e.target.value })}
                placeholder={
                  data.kind === 'script'
                    ? '输入分场剧本与对白...'
                    : data.kind === 'llm'
                      ? '输入扩写方向，或连线上游文本点击顶部「运行」...'
                      : '输入画面创意或提示词...'
                }
                className="nodrag nowheel min-h-0 flex-1 resize-none rounded-xl border border-transparent bg-[#f8fafc] p-2.5 text-xs leading-5 text-[#0f172a] placeholder-[#94a3b8] outline-none transition focus:border-[#cbd5e1] focus:bg-white"
              />
              {data.previewText && (
                <div className="mt-1.5 line-clamp-2 rounded-lg border border-emerald-200/70 bg-emerald-50/70 px-2 py-1 text-[10px] text-emerald-800">
                  {data.previewText}
                </div>
              )}
            </div>
          )}

          {/* E. ComfyUI 只读节点 */}
          {data.kind === 'comfy' && (
            <div className="flex h-full w-full items-center bg-[#f8fafc] p-3 font-mono text-[11px] text-[#475569]">
              <p className="line-clamp-3">{data.comfySummary || data.prompt || 'ComfyUI 节点'}</p>
            </div>
          )}

          {isRunning && (
            <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/90 p-4 text-center text-xs font-medium text-zinc-800 backdrop-blur-sm">
              <Loader2 className="h-5 w-5 animate-spin" />
              {data.queueMessage || '正在处理'}
              <span className="text-[11px] text-zinc-500">{waitedText}</span>
            </div>
          )}
          {/* 错误遮罩 */}
          {data.recoveryReceipt &&
            !isRunning &&
            !data.receipt &&
            data.kind === 'video_gen' &&
            !data.isImportedMedia && (
              <div className={'zi-fetch-layer' + (data.previewVideoUrl ? ' has-film' : '')}>
                {!data.previewVideoUrl && !data.previewImageUrl && <span>下载中断</span>}
                <button
                  type="button"
                  className="nodrag nopan"
                  title="仅查询原任务并下载结果，不重新生成"
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onRecoverMovie?.(id);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                >
                  <Download size={14} />
                  取回视频
                </button>
              </div>
            )}
          {isError && !data.recoveryReceipt && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-white/92 p-3 text-center backdrop-blur-[2px]">
              <span className="text-xs font-semibold text-rose-600">生成失败</span>
              <span className="mt-1 line-clamp-2 text-[10px] text-[#64748b]">
                {data.errorMessage || '请检查模型或大脑配置后重试'}
              </span>
            </div>
          )}
        </div>

        {/* 右侧动态三态磁吸输出连接桩（剪辑器为终点节点，不渲染右侧输出桩） */}
        {!isSinkOnly && (
          <MagneticHandle
            type="source"
            position={Position.Right}
            nodeHovered={nodeHovered}
            onClickAdd={(e) => data.onPlusClick?.(id, e)}
          />
        )}
      </div>
    </div>
  );
};
