import { reframeOverview, type Reframe } from '@renderer/canvas-framing';
import { PrintDialog } from '@renderer/components/PrintDialog';
import type { PrintSource } from '@renderer/components/paint-board';
import { measureCards } from '@shared/wire-path';
import type { CanvasAgentGraphResult } from '@shared/canvas-types';
import { shotCatalog } from '@shared/canvas-shots';
import { ShotInspector, ShotMonitor } from '@renderer/components/ShotInspector';
import { launchStudio } from '@renderer/components/StudioRail';
import { BoardStarter } from '@renderer/components/BoardStarter';
import { SyncReview } from '@renderer/components/SyncReview';
import { reviewRows, reviewChanges, type ReviewRow, type Side } from '@shared/sync-review';
import { BoardAssistant } from '@renderer/components/BoardAssistant';
import { placeOnBoard } from '@shared/canvas-placement';
import { planPosition } from '@shared/canvas-plan';
import { onSave } from '../save-session';
import { classifyChange, detachedCopy } from '@shared/canvas-change';
import { ensureVideoTools } from '@renderer/components/VideoTools';
import './scene-canvas.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  MiniMap,
  addEdge,
  useReactFlow,
  useViewport,
  type Connection,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnectStartParams,
  type Node,
  type Edge,
  BackgroundVariant,
  SelectionMode,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Menu,
  Plus,
  MoreHorizontal,
  List,
  Layers,
  Shapes,
  FolderOpen,
  GitFork,
  LayoutGrid,
  Film,
  Keyboard,
  HelpCircle,
  Play,
  Pause,
  Square,
  Clapperboard,
  Upload,
  Download,
  Undo2,
  Redo2,
  MousePointer2,
  Hand,
  Wand2,
  Map as MapIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Scissors,
  Volume2,
  FileText,
  Image as ImageIcon,
  Video,
  AudioLines,
  BookOpen,
  Sparkles,
  Link2,
  Home,
  FolderKanban,
  FolderPlus,
  Magnet,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  CopyPlus,
  BookmarkPlus,
  Bot,
  Unlink2,
} from 'lucide-react';
import { getThemeMeta } from '@shared/theme';
import { isProductionNode, receiptFor, type MediaReceipt } from '@shared/production';
import { confirmProduction, signature, type Consent } from './media-actions';
import { toClip, visualNode } from '@shared/delivery';
import { CutTimeline } from '@renderer/components/CutTimeline';
import { importFile } from './import-media';
import { useStudioStore } from '@renderer/store/useStudioStore';
import {
  StudioCanvasNode,
  NODE_KIND_META,
  setActiveConnectDrag,
  findConnectDropTargetNodeId,
  type CanvasQuickAction,
  type StudioNodeRuntimeData,
} from '@renderer/components/StudioCanvasNode';
import { FlowGlowEdge, FlowConnectionLine } from '@renderer/components/FlowGlowEdge';
import { LibtvNodePanel, type UpstreamAssetRef } from '@renderer/components/LibtvNodePanel';
import { BatchVideoParamsBar } from '@renderer/components/BatchVideoParamsBar';
import { studioConfirm, studioPrompt } from '@renderer/components/StudioDialogModal';
import { LibtvLeftDrawers, type LeftRailTab } from '@renderer/components/LibtvLeftDrawers';
import { ResizeDivider, readStoredNumber } from '@renderer/components/ResizeDivider';
import {
  autoLayoutCanvasNodes,
  computeAutoWorkflowZoneBounds,
  computeCanvasDagPlan,
  getPureDownstreamIds,
  isAutoWorkflowBoard,
  isAutoWorkflowNode,
  layoutAutoWorkflowZone,
  normalizeDualBoards,
  validateCanvasConnection,
} from '@shared/canvas-dag';
import {
  alignSelectedNodes,
  computeSmartSnap,
  type MultiAlignAction,
  type SnapGuideLine,
} from '@shared/canvas-snap';
import {
  buildPresetTutorials,
  buildZhiyingExampleGraph,
  parseImportedCanvasJson,
  type PresetTutorial,
} from '@shared/zhiying-canvas-utils';
import {
  AUTO_WORKFLOW_BOARD_ID,
  DEFAULT_MANUAL_BOARD_ID,
  type CanvasBoardTab,
  type CanvasDocument,
  type CanvasFlowEdge,
  type CanvasFlowNode,
  type CanvasNodeData,
  type CanvasNodeKind,
  type CanvasTemplate,
} from '@shared/canvas-types';

type RFNode = Node<StudioNodeRuntimeData, 'studioNode'>;
type RFEdge = Edge;

const NODE_TYPES = { studioNode: StudioCanvasNode };
const EDGE_TYPES = { flowGlow: FlowGlowEdge };
const MAX_CONCURRENCY = 2;
const RELIGHT_CYCLE = ['冷暖轮廓光', '丁达尔侧逆光', '暖阳黄金时刻', '雨夜霓虹反光', '电影低照度'];

interface RuntimeTaskItem {
  id: string;
  nodeId: string;
  title: string;
  status: 'queued' | 'running' | 'done' | 'error';
  message?: string;
}

function stripRuntime(nodes: RFNode[]): CanvasFlowNode[] {
  return nodes.map((n) => {
    const {
      highlighted: _h,
      hideToolbar: _ht,
      connectedInputsCount: _c,
      onRunSingle: _a,
      onRecoverMovie: _rm,
      onDeleteNode: _b,
      onPatchNode: _p,
      onQuickAction: _q,
      onPlusClick: _pl,
      onCaptureVideoFrame: _cvf,
      ...cleanData
    } = n.data;
    return {
      id: n.id,
      type: 'studioNode',
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
      data: cleanData,
    };
  });
}

function toFlowEdges(edges: RFEdge[]): CanvasFlowEdge[] {
  return edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    animated: Boolean(e.animated),
    label: typeof e.label === 'string' ? e.label : undefined,
  }));
}

function measureDataUrlSize(src: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function detectMediaFileKind(file: File): 'image' | 'video' | 'audio' | null {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/.test(name)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|m4v)$/.test(name)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|aac|flac)$/.test(name)) return 'audio';
  return null;
}

function pickClosestAspectRatio(w: number, h: number): string {
  if (!w || !h) return '16:9';
  const r = w / h;
  const presets: Array<{ label: string; val: number }> = [
    { label: '9:16', val: 9 / 16 },
    { label: '3:4', val: 3 / 4 },
    { label: '1:1', val: 1 },
    { label: '4:3', val: 4 / 3 },
    { label: '16:9', val: 16 / 9 },
    { label: '21:9', val: 21 / 9 },
  ];
  let best = presets[4];
  let bestDiff = Infinity;
  for (const p of presets) {
    const diff = Math.abs(r - p.val);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = p;
    }
  }
  return best.label;
}

function inspectLocalVideoFile(file: File): Promise<{
  videoUrl: string;
  posterUrl?: string;
  width?: number;
  height?: number;
  durationSec: number;
  aspectRatio: string;
}> {
  const videoUrl = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = videoUrl;

    let finished = false;
    const finish = (posterUrl?: string) => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      const w = video.videoWidth || undefined;
      const h = video.videoHeight || undefined;
      const dur =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(0.1, Math.round(video.duration * 1000) / 1000)
          : 5;
      resolve({
        videoUrl,
        posterUrl,
        width: w,
        height: h,
        durationSec: dur,
        aspectRatio: w && h ? pickClosestAspectRatio(w, h) : '16:9',
      });
    };

    const timer = window.setTimeout(() => finish(undefined), 2800);

    video.onloadedmetadata = () => {
      const seekTo = Number.isFinite(video.duration) && video.duration > 0.2 ? 0.1 : 0;
      try {
        video.currentTime = seekTo;
      } catch {
        finish(undefined);
      }
    };

    video.onseeked = () => {
      try {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const maxSide = 720;
          const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
          const cw = Math.max(1, Math.round(video.videoWidth * scale));
          const ch = Math.max(1, Math.round(video.videoHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, cw, ch);
            finish(canvas.toDataURL('image/jpeg', 0.85));
            return;
          }
        }
      } catch {
        // ignore canvas capture error
      }
      finish(undefined);
    };

    video.onerror = () => finish(undefined);
  });
}

function inspectLocalAudioFile(file: File): Promise<{
  audioUrl: string;
  durationSec: number;
  audioDuration: string;
}> {
  const audioUrl = URL.createObjectURL(file);
  return new Promise((resolve) => {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.src = audioUrl;

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timer);
      const sec =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.max(0.1, Math.round(audio.duration * 1000) / 1000)
          : 1;
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      resolve({
        audioUrl,
        durationSec: sec,
        audioDuration: `${m}:${String(s).padStart(2, '0')}`,
      });
    };

    const timer = window.setTimeout(finish, 2000);
    audio.onloadedmetadata = finish;
    audio.onerror = finish;
  });
}

function styleEdge(e: CanvasFlowEdge): RFEdge {
  return {
    ...e,
    type: 'flowGlow',
    animated: false,
  };
}

interface ScreenRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function pointInScreenRect(x: number, y: number, r: ScreenRect, pad = 3): boolean {
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const cross = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = cross(cx, cy, dx, dy, ax, ay);
  const d2 = cross(cx, cy, dx, dy, bx, by);
  const d3 = cross(ax, ay, bx, by, cx, cy);
  const d4 = cross(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return false;
}

function segmentIntersectsRect(x1: number, y1: number, x2: number, y2: number, r: ScreenRect): boolean {
  if (pointInScreenRect(x1, y1, r) || pointInScreenRect(x2, y2, r)) return true;
  if (
    Math.max(x1, x2) < r.left ||
    Math.min(x1, x2) > r.right ||
    Math.max(y1, y2) < r.top ||
    Math.min(y1, y2) > r.bottom
  ) {
    return false;
  }
  return (
    segmentsIntersect(x1, y1, x2, y2, r.left, r.top, r.right, r.top) ||
    segmentsIntersect(x1, y1, x2, y2, r.right, r.top, r.right, r.bottom) ||
    segmentsIntersect(x1, y1, x2, y2, r.right, r.bottom, r.left, r.bottom) ||
    segmentsIntersect(x1, y1, x2, y2, r.left, r.bottom, r.left, r.top)
  );
}

/**
 * 精确检测当前屏幕框选矩形穿过了哪些 React Flow 连线（AABB 快速初筛 + 24 段贝塞尔采样 + CTM 屏幕坐标变换）
 */
function collectEdgesIntersectingRect(stageEl: HTMLElement, selRect: ScreenRect): Set<string> {
  const hit = new Set<string>();
  const edgeGroups = stageEl.querySelectorAll<SVGGElement>('.react-flow__edge[data-id]');
  for (const group of edgeGroups) {
    const edgeId = group.getAttribute('data-id');
    if (!edgeId) continue;
    const pathEl = group.querySelector<SVGPathElement>('path.react-flow__edge-path');
    if (!pathEl) continue;

    const bbox = pathEl.getBoundingClientRect();
    if (
      bbox.right < selRect.left - 4 ||
      bbox.left > selRect.right + 4 ||
      bbox.bottom < selRect.top - 4 ||
      bbox.top > selRect.bottom + 4
    ) {
      continue;
    }

    const totalLen = pathEl.getTotalLength();
    if (!Number.isFinite(totalLen) || totalLen <= 0) continue;
    const ctm = pathEl.getScreenCTM();
    if (!ctm) continue;

    const steps = 24;
    let prevX = 0;
    let prevY = 0;
    for (let i = 0; i <= steps; i += 1) {
      const pt = pathEl.getPointAtLength((totalLen * i) / steps);
      const sx = pt.x * ctm.a + pt.y * ctm.c + ctm.e;
      const sy = pt.x * ctm.b + pt.y * ctm.d + ctm.f;
      if (pointInScreenRect(sx, sy, selRect)) {
        hit.add(edgeId);
        break;
      }
      if (i > 0 && segmentIntersectsRect(prevX, prevY, sx, sy, selRect)) {
        hit.add(edgeId);
        break;
      }
      prevX = sx;
      prevY = sy;
    }
  }
  return hit;
}

interface SavedCanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

function viewportStorageKey(projectName: string, boardId: string): string {
  return `zy_canvas_vp::${projectName}::${boardId}`;
}

function boardStorageKey(projectName: string): string {
  return `zy_canvas_board::${projectName}`;
}

function isValidViewport(vp: unknown): vp is SavedCanvasViewport {
  if (!vp || typeof vp !== 'object') return false;
  const v = vp as SavedCanvasViewport;
  return (
    Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.zoom) && v.zoom >= 0.08 && v.zoom <= 4
  );
}

function isLegacyPlaceholderViewport(vp?: SavedCanvasViewport | null): boolean {
  if (!vp) return true;
  return Math.abs(vp.x) < 0.001 && Math.abs(vp.y) < 0.001 && Math.abs(vp.zoom - 0.9) < 0.001;
}

function readSavedViewport(projectName: string, boardId: string): SavedCanvasViewport | null {
  try {
    const raw = window.localStorage.getItem(viewportStorageKey(projectName, boardId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isValidViewport(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function saveViewportLocal(projectName: string, boardId: string, vp: SavedCanvasViewport): void {
  if (!projectName || !boardId || !isValidViewport(vp)) return;
  try {
    window.localStorage.setItem(
      viewportStorageKey(projectName, boardId),
      JSON.stringify({ x: vp.x, y: vp.y, zoom: vp.zoom })
    );
  } catch {
    // ignore
  }
}

function readSavedBoardId(projectName: string): string | null {
  try {
    const val = window.localStorage.getItem(boardStorageKey(projectName));
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function saveBoardIdLocal(projectName: string, boardId: string): void {
  if (!projectName || !boardId) return;
  try {
    window.localStorage.setItem(boardStorageKey(projectName), boardId);
  } catch {
    // ignore
  }
}

const CanvasWorkspaceInner: React.FC = () => {
  const {
    activeTab,
    projects,
    activeProjectName,
    themePreset,
    canvasReloadTick,
    setActiveProjectName,
    setActiveTab,
    refreshProjects,
    pushToast,
  } = useStudioStore();
  const canvasThemeMeta = getThemeMeta(themePreset);
  const projectRatio = projects.find((p) => p.name === activeProjectName)?.meta.aspectRatio || '9:16';

  const flow = useReactFlow();
  // Keep callbacks stable through React Flow's initial viewport measurement.
  const reactFlow = useRef(flow).current;
  const stageReady = useRef('');
  const { x: vpX, y: vpY, zoom } = useViewport();
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const activeProjectRef = useRef<string | null>(activeProjectName);
  activeProjectRef.current = activeProjectName;
  const loadedProjectRef = useRef<string | null>(null);
  const pendingViewportRestoreRef = useRef<{
    projectName: string;
    boardId: string;
    docViewport?: SavedCanvasViewport | null;
  } | null>(null);

  // 双画布物理隔离结构：专属「分镜画布」 + 独立的「自由画布」（支持多张自由画布互不干涉）
  const [boards, setBoards] = useState<CanvasBoardTab[]>([
    { id: AUTO_WORKFLOW_BOARD_ID, name: '分镜画布', role: 'auto_workflow', nodes: [], edges: [] },
    { id: DEFAULT_MANUAL_BOARD_ID, name: '自由画布 1', role: 'manual', nodes: [], edges: [] },
  ]);
  const [activeBoardId, setActiveBoardId] = useState<string>(AUTO_WORKFLOW_BOARD_ID);
  const lastManualBoardIdRef = useRef<string>(DEFAULT_MANUAL_BOARD_ID);

  const [nodes, setNodes] = useState<RFNode[]>([]);
  const [review, setReview] = useState<{ project: string; board: string; rows: ReviewRow[] } | null>(null);
  const [edges, setEdges] = useState<RFEdge[]>([]);
  const [printSource, showPrint] = useState<PrintSource>();
  const [monitor, setMonitor] = useState<string | null>(null);
  const [advancedId, setAdvancedId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [savingHint, setSavingHint] = useState('');
  const [localTask, setLocalTask] = useState('');
  const [templates, setTemplates] = useState<CanvasTemplate[]>([]);

  // 顶部菜单弹层
  const [showAppMenu, setShowAppMenu] = useState(false);
  const [showBoardMenu, setShowBoardMenu] = useState(false);
  const [showBoardList, setShowBoardList] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showConcurrencyDrawer, setShowConcurrencyDrawer] = useState(false);
  const [showZoomMenu, setShowZoomMenu] = useState(false);

  // 最左侧 LibTV 6 大固定图标抽屉 + 底部快捷键 & 帮助菜单
  const [leftTab, setLeftTab] = useState<LeftRailTab>('none');
  const [plazaTab, setPlazaTab] = useState<'character' | 'style' | 'color' | 'composition' | 'rhythm'>(
    'character'
  );

  const [showHelpMenu, setShowHelpMenu] = useState(false);

  // 拉线松手 / 点击 `+` / 双击空白处 呼出的「引用该节点生成」菜单（带持续虚线连接源节点与弹窗）
  const [spawnMenu, setSpawnMenu] = useState<{
    screenX: number;
    screenY: number;
    flowPos: { x: number; y: number };
    sourceNodeId?: string;
    sourceHandleScreen?: { x: number; y: number };
  } | null>(null);
  const connectSourceRef = useRef<string | null>(null);
  const connectHandleTypeRef = useRef<'source' | 'target'>('source');
  const connectCompletedRef = useRef<boolean>(false);
  const lastPaneClickRef = useRef<number>(0);

  // 剪辑器底部轻剪辑轨道栏状态

  // 右侧「创作 Agent」AI 导演对话栏（点右下角渐变圆球展开，支持鼠标拖拽调宽）
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentWidth, setAgentWidth] = useState<number>(() =>
    readStoredNumber('zy_libtv_agent_w', 360, 300, 560)
  );
  const [planSeed, setPlanSeed] = useState<{ text: string; ids: string[] } | null>(null);

  // 全屏灯箱看大图 / 播视频
  const [lightbox, setLightbox] = useState<{
    nodeId: string;
    title: string;
    url: string;
    videoUrl?: string;
    prompt: string;
  } | null>(null);

  // 互动预设教程分步引导条
  const [activeTutorial, setActiveTutorial] = useState<{
    tutorial: PresetTutorial;
    stepIdx: number;
  } | null>(null);

  // 并发运行队列
  const [isGraphRunning, setIsGraphRunning] = useState(false);
  const [isAutoVideoRunning, setIsAutoVideoRunning] = useState(false);
  const [isAutoImageRunning, setIsAutoImageRunning] = useState(false);
  const [tasks, setTasks] = useState<RuntimeTaskItem[]>([]);
  const stopRunRef = useRef(false);
  const stopAutoVideoRef = useRef(false);
  const stopAutoImageRef = useRef(false);
  // 左下角视口模式（默认框选模式：系统默认箭头光标 + 鼠标中键直接当抓手拖动）
  const [panMode, setPanMode] = useState<'select' | 'hand'>('select');
  const panModeRef = useRef<'select' | 'hand'>('select');
  panModeRef.current = panMode;
  const [isMiddlePanning, setIsMiddlePanning] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapGuides, setSnapGuides] = useState<SnapGuideLine[]>([]);
  const snapEnabledRef = useRef(true);
  snapEnabledRef.current = snapEnabled;
  const altKeyDownRef = useRef(false);
  const [showGrid, setShowGrid] = useState(true);
  const [showMiniMap, setShowMiniMap] = useState(false);

  const canvasStageRef = useRef<HTMLDivElement | null>(null);
  // 框选连线保护锁：防止松手瞬间 React Flow 原生选区清理或 onPaneClick 误把刚框选中的连线清空
  const marqueeProtectedEdgesRef = useRef<Set<string> | null>(null);
  const marqueeProtectTimerRef = useRef<number | null>(null);
  const suppressNextPaneClickRef = useRef(false);

  // 框选模式下实时检测虚线框穿过的连线并高亮选中，松手后保留选中状态供一键 Delete / Backspace 批量断开
  useEffect(() => {
    let active = false;
    let dragged = false;
    let shiftAdditive = false;
    let startX = 0;
    let startY = 0;
    let initialSelectedIds = new Set<string>();
    let latestHitIds = new Set<string>();
    let rafId = 0;

    const applyEdgeSelection = (nextSelected: Set<string>) => {
      setEdges((prev) => {
        let changed = false;
        const next = prev.map((ed) => {
          const shouldSelect = nextSelected.has(ed.id);
          if (Boolean(ed.selected) !== shouldSelect) {
            changed = true;
            return { ...ed, selected: shouldSelect };
          }
          return ed;
        });
        return changed ? next : prev;
      });
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || panModeRef.current !== 'select') return;
      const stage = canvasStageRef.current;
      if (!stage) return;
      const target = e.target as HTMLElement | null;
      if (!target || !stage.contains(target)) return;
      // 只有点在画布空白面板上才启动框选（点在节点、连接桩、顶部操作条、小地图、弹窗上不启动）
      if (
        !target.closest('.react-flow__pane') ||
        target.closest('.react-flow__node, .react-flow__handle, .react-flow__panel, [data-no-pane-menu]')
      ) {
        return;
      }

      active = true;
      dragged = false;
      shiftAdditive = e.shiftKey;
      startX = e.clientX;
      startY = e.clientY;
      initialSelectedIds = shiftAdditive
        ? new Set(edgesRef.current.filter((ed) => ed.selected).map((ed) => ed.id))
        : new Set<string>();
      latestHitIds = new Set(initialSelectedIds);
      marqueeProtectedEdgesRef.current = null;
      if (marqueeProtectTimerRef.current) {
        window.clearTimeout(marqueeProtectTimerRef.current);
        marqueeProtectTimerRef.current = null;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!active) return;
      const dx = Math.abs(e.clientX - startX);
      const dy = Math.abs(e.clientY - startY);
      if (!dragged && dx < 4 && dy < 4) return;
      if (!dragged) {
        dragged = true;
        if (!shiftAdditive) {
          setSelectedNodeId(null);
        }
      }

      const curX = e.clientX;
      const curY = e.clientY;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const stage = canvasStageRef.current;
        if (!active || !stage) return;
        const rect: ScreenRect = {
          left: Math.min(startX, curX),
          right: Math.max(startX, curX),
          top: Math.min(startY, curY),
          bottom: Math.max(startY, curY),
        };
        const hit = collectEdgesIntersectingRect(stage, rect);
        const merged = shiftAdditive ? new Set([...initialSelectedIds, ...hit]) : hit;
        latestHitIds = merged;
        applyEdgeSelection(merged);
      });
    };

    const onMouseUp = (e: MouseEvent) => {
      if (!active) return;
      active = false;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (!dragged) return;

      const stage = canvasStageRef.current;
      if (stage) {
        const rect: ScreenRect = {
          left: Math.min(startX, e.clientX),
          right: Math.max(startX, e.clientX),
          top: Math.min(startY, e.clientY),
          bottom: Math.max(startY, e.clientY),
        };
        const hit = collectEdgesIntersectingRect(stage, rect);
        latestHitIds = shiftAdditive ? new Set([...initialSelectedIds, ...hit]) : hit;
      }

      if (latestHitIds.size > 0) {
        const finalSet = new Set(latestHitIds);
        marqueeProtectedEdgesRef.current = finalSet;
        suppressNextPaneClickRef.current = true;
        applyEdgeSelection(finalSet);

        // React Flow 松手后会在下一帧把非节点选区重置，这里二次巩固并短暂锁定 180ms
        window.requestAnimationFrame(() => {
          applyEdgeSelection(finalSet);
        });
        marqueeProtectTimerRef.current = window.setTimeout(() => {
          marqueeProtectedEdgesRef.current = null;
          suppressNextPaneClickRef.current = false;
          marqueeProtectTimerRef.current = null;
        }, 180);
      }
    };

    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp, true);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (marqueeProtectTimerRef.current) window.clearTimeout(marqueeProtectTimerRef.current);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp, true);
    };
  }, []);

  useEffect(() => {
    const startMiddlePan = (e: MouseEvent | PointerEvent) => {
      if (e.button !== 1) return;
      const stage = canvasStageRef.current;
      if (stage && e.target instanceof Node && !stage.contains(e.target)) return;
      // 绝不可在捕获阶段调用 e.preventDefault()，否则 React Flow 底层 d3-zoom 会忽略本次拖动！
      setIsMiddlePanning(true);
      document.body.classList.add('zy-middle-panning');
    };
    const endMiddlePan = () => {
      setIsMiddlePanning(false);
      document.body.classList.remove('zy-middle-panning');
      setSnapGuides([]);
    };
    const onWinKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || document.querySelector('dialog[open]')) return;
      if (e.key === 'Alt') {
        altKeyDownRef.current = true;
        setSnapGuides([]);
      }
    };
    const onWinKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt') altKeyDownRef.current = false;
    };
    const onWinBlur = () => {
      altKeyDownRef.current = false;
      setActiveConnectDrag(null);
      endMiddlePan();
    };
    window.addEventListener('pointerdown', startMiddlePan, true);
    window.addEventListener('mousedown', startMiddlePan, true);
    window.addEventListener('pointerup', endMiddlePan, true);
    window.addEventListener('mouseup', endMiddlePan, true);
    window.addEventListener('keydown', onWinKeyDown);
    window.addEventListener('keyup', onWinKeyUp);
    window.addEventListener('blur', onWinBlur);
    return () => {
      document.body.classList.remove('zy-middle-panning');
      window.removeEventListener('pointerdown', startMiddlePan, true);
      window.removeEventListener('mousedown', startMiddlePan, true);
      window.removeEventListener('pointerup', endMiddlePan, true);
      window.removeEventListener('mouseup', endMiddlePan, true);
      window.removeEventListener('keydown', onWinKeyDown);
      window.removeEventListener('keyup', onWinKeyUp);
      window.removeEventListener('blur', onWinBlur);
    };
  }, []);

  // 3D 导演台全屏弹层
  const [directorModal, setDirectorModal] = useState<{
    open: boolean;
    targetNodeId: string | null;
    ready: boolean;
  }>({ open: false, targetNodeId: null, ready: false });
  const directorIframeRef = useRef<HTMLIFrameElement | null>(null);

  // 新建独立画布项目弹窗

  // 文件选择器与外部拖图状态
  const importJsonInputRef = useRef<HTMLInputElement | null>(null);
  const uploadMediaInputRef = useRef<HTMLInputElement | null>(null);
  const uploadNodeRefInputRef = useRef<HTMLInputElement | null>(null);
  const uploadNodeRefTargetId = useRef<string | null>(null);
  const [isFileDraggingOver, setIsFileDraggingOver] = useState(false);

  // 撤销/重做栈
  const historyRef = useRef<Array<{ nodes: CanvasFlowNode[]; edges: CanvasFlowEdge[] }>>([]);
  // 按画布 boardId 严格隔离撤销/重做历史栈，彻底杜绝切换双画布后按 Ctrl+Z 发生跨画布数据倒灌！
  const historyByBoardRef = useRef<
    Map<string, { stack: Array<{ nodes: CanvasFlowNode[]; edges: CanvasFlowEdge[] }>; idx: number }>
  >(new Map());
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSavePayloadRef = useRef<{
    projName: string;
    nList: CanvasFlowNode[];
    eList: CanvasFlowEdge[];
    syncedBoards: CanvasBoardTab[];
    curActiveId: string;
  } | null>(null);

  const nodesRef = useRef<RFNode[]>([]);
  const edgesRef = useRef<RFEdge[]>([]);
  const boardsRef = useRef<CanvasBoardTab[]>(boards);
  const activeBoardIdRef = useRef<string>(activeBoardId);
  nodesRef.current = nodes;
  edgesRef.current = edges;
  boardsRef.current = boards;
  activeBoardIdRef.current = activeBoardId;

  const tutorials = useMemo(() => buildPresetTutorials(), []);

  const setAgentWidthPersist = (w: number) => {
    setAgentWidth(w);
    try {
      window.localStorage.setItem('zy_libtv_agent_w', String(w));
    } catch {
      // ignore
    }
  };

  const syncHistoryButtons = useCallback((boardId: string) => {
    const entry = historyByBoardRef.current.get(boardId);
    setCanUndo(Boolean(entry && entry.idx > 0));
    setCanRedo(Boolean(entry && entry.idx < entry.stack.length - 1));
  }, []);

  const lastEdit = useRef({ field: '', at: 0 });
  const lastSave = useRef<Promise<boolean>>(Promise.resolve(true));
  const pushHistory = useCallback(
    (
      nList: CanvasFlowNode[],
      eList: CanvasFlowEdge[],
      targetBoardId?: string,
      resetStack = false,
      field = ''
    ) => {
      const bId = targetBoardId || activeBoardIdRef.current;
      // stripRuntime has already copied the node data. Share immutable strings and thumbnails.
      const snap = { nodes: nList, edges: eList };
      const key = field ? bId + '|' + field : '';
      const stamp = Date.now();
      const coalesce = !!key && key === lastEdit.current.field && stamp - lastEdit.current.at < 850;
      lastEdit.current = { field: key, at: stamp };
      if (resetStack || !historyByBoardRef.current.has(bId)) {
        historyByBoardRef.current.set(bId, { stack: [snap], idx: 0 });
      } else {
        const entry = historyByBoardRef.current.get(bId)!;
        const nextStack = entry.stack.slice(0, entry.idx + 1);
        if (coalesce && entry.idx > 0 && entry.idx === entry.stack.length - 1) nextStack[entry.idx] = snap;
        else nextStack.push(snap);
        if (nextStack.length > 80) nextStack.shift();
        historyByBoardRef.current.set(bId, { stack: nextStack, idx: nextStack.length - 1 });
      }
      syncHistoryButtons(bId);
    },
    [syncHistoryButtons]
  );

  const flushPendingSaveNow = useCallback(async () => {
    const pending = pendingSavePayloadRef.current;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!pending) return lastSave.current;
    pendingSavePayloadRef.current = null;
    const appliesToViewport =
      stageReady.current === viewportStorageKey(pending.projName, pending.curActiveId) &&
      activeTabRef.current === 'canvas';
    const liveVp = appliesToViewport
      ? reactFlow.getViewport()
      : readSavedViewport(pending.projName, pending.curActiveId);
    const safeVp = liveVp && isValidViewport(liveVp) ? liveVp : { x: 0, y: 0, zoom: 0.9 };
    if (appliesToViewport && liveVp && isValidViewport(liveVp)) {
      saveViewportLocal(pending.projName, pending.curActiveId, liveVp);
    }
    const task = window.studio.canvas
      .save(pending.projName, {
        schemaVersion: 2,
        viewport: safeVp,
        nodes: pending.nList,
        edges: pending.eList,
        boards: pending.syncedBoards,
        activeBoardId: pending.curActiveId,
        updatedAt: new Date().toISOString(),
      })
      .then((res) => res.ok)
      .catch(() => false);
    lastSave.current = task;
    const success = await task;
    if (lastSave.current === task && !pendingSavePayloadRef.current) {
      if (!success) pendingSavePayloadRef.current = pending;
      if (activeProjectRef.current === pending.projName)
        setSavingHint(success ? '已自动保存' : '保存失败，请检查项目文件夹');
    }
    return success;
  }, [reactFlow]);

  useEffect(() => onSave('canvas', flushPendingSaveNow), [flushPendingSaveNow]);
  useEffect(() => {
    if (activeTab !== 'canvas') void flushPendingSaveNow();
  }, [activeTab, flushPendingSaveNow]);
  const schedulePersist = useCallback(
    (
      projName: string,
      nList: CanvasFlowNode[],
      eList: CanvasFlowEdge[],
      overrideBoards?: CanvasBoardTab[],
      overrideActiveId?: string
    ) => {
      if (loadedProjectRef.current !== projName) return;
      if (pendingSavePayloadRef.current && pendingSavePayloadRef.current.projName !== projName)
        void flushPendingSaveNow();
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      setSavingHint('保存中...');
      const curActiveId = overrideActiveId ?? activeBoardIdRef.current;
      const baseBoards = overrideBoards ?? boardsRef.current;
      const syncedBoards = baseBoards.map((b) =>
        b.id === curActiveId ? { ...b, nodes: nList, edges: eList } : b
      );
      boardsRef.current = syncedBoards;
      setBoards(syncedBoards);
      pendingSavePayloadRef.current = {
        projName,
        nList,
        eList,
        syncedBoards,
        curActiveId,
      };

      saveTimerRef.current = window.setTimeout(() => {
        void flushPendingSaveNow();
      }, 300);
    },
    [flushPendingSaveNow]
  );

  const commitChange = useCallback(
    (nextNodes: RFNode[], nextEdges: RFEdge[], recordHist = true, field = '') => {
      if (!activeProjectName || loadedProjectRef.current !== activeProjectName) return;
      const cn = stripRuntime(nextNodes);
      const ce = toFlowEdges(nextEdges);
      if (recordHist) pushHistory(cn, ce, undefined, false, field);
      if (activeProjectName) schedulePersist(activeProjectName, cn, ce);
    },
    [activeProjectName, pushHistory, schedulePersist]
  );

  // Only mark a media task done after the engine confirms a saved file.
  const observations = useRef(new Set<string>());
  const starting = useRef(new Set<string>());
  const patchResult = useCallback(
    (project: string, board: string, id: string, patch: Partial<CanvasNodeData>) => {
      if (activeProjectRef.current !== project || activeBoardIdRef.current !== board) return false;
      if (!nodesRef.current.some((n) => n.id === id)) return false;
      const list = nodesRef.current.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n));
      nodesRef.current = list;
      setNodes(list);
      schedulePersist(project, stripRuntime(list), toFlowEdges(edgesRef.current));
      return true;
    },
    [schedulePersist, setNodes]
  );
  const taskUpdate = useCallback(
    (id: string, nodeId: string, title: string, status: RuntimeTaskItem['status'], message: string) => {
      setTasks((prev) => [
        { id, nodeId, title, status, message },
        ...prev.filter((t) => t.id !== id).slice(0, 59),
      ]);
    },
    []
  );
  const observeTask = useCallback(
    async (project: string, board: string, nodeId: string, title: string, r: MediaReceipt) => {
      if (observations.current.has(r.id)) return false;
      observations.current.add(r.id);
      let retries = 0,
        previous = '';
      const current = () =>
        activeProjectRef.current === project &&
        activeBoardIdRef.current === board &&
        nodesRef.current.find((n) => n.id === nodeId)?.data.receipt?.id === r.id;
      try {
        while (current()) {
          const check = await window.studio.media.status(project, r);
          if (!current()) return false;
          if (!check.ok || !check.data) {
            if (++retries < 4) {
              await new Promise((s) => setTimeout(s, 2200));
              continue;
            }
            const message = '状态暂时不可用，点击生成可重新查询。' + (check.error || '');
            patchResult(project, board, nodeId, {
              status: 'error',
              errorMessage: message,
              queueMessage: undefined,
            });
            taskUpdate(r.id, nodeId, title, 'error', message);
            return false;
          }
          retries = 0;
          const { state, message, files, partial } = check.data;
          if (state === 'queued' || state === 'running') {
            if (message !== previous) {
              previous = message;
              patchResult(project, board, nodeId, {
                status: 'running',
                queueMessage: message,
                errorMessage: undefined,
              });
              taskUpdate(r.id, nodeId, title, state, message);
            }
            await new Promise((s) => setTimeout(s, 1800));
            continue;
          }
          const clear = {
            receipt: undefined,
            recoveryReceipt: check.data.recoverable && r.type === 'video' ? r : undefined,
            queueMessage: undefined,
            progressPercent: undefined,
            generatingStartedAt: undefined,
          };
          if (state !== 'done' || !files?.length) {
            patchResult(project, board, nodeId, {
              ...clear,
              status: state === 'mock' ? 'idle' : 'error',
              errorMessage: message,
            });
            taskUpdate(r.id, nodeId, title, 'error', message);
            pushToast(state === 'mock' ? 'info' : 'error', '「' + title + '」' + message);
            return false;
          }
          const currentAsset = nodesRef.current.find((n) => n.id === nodeId)?.data;
          const takes = [
            ...new Set([
              ...files.map((f) => f.rel),
              ...(currentAsset?.generatedFiles || []),
              ...(currentAsset?.mediaRel ? [currentAsset.mediaRel] : []),
            ]),
          ];
          const keepSelected =
            r.type === 'video' &&
            currentAsset?.recoveryReceipt?.id === r.id &&
            !!currentAsset.mediaRel &&
            !!currentAsset.previewVideoUrl;
          const media =
            r.type === 'video'
              ? { previewVideoUrl: files[0].url, previewImageUrl: undefined }
              : { previewImageUrl: files[0].url };
          patchResult(project, board, nodeId, {
            ...clear,
            ...(keepSelected
              ? {}
              : {
                  ...media,
                  mediaRel: files[0].rel,
                  mediaDurationSec: undefined,
                  mediaWidth: undefined,
                  mediaHeight: undefined,
                  resolutionLabel: undefined,
                }),
            status: 'done',
            generatedFiles: takes,
            takeHint: partial
              ? message
              : keepSelected
                ? '视频已取回，保留当前选版。点候选版本查看。'
                : undefined,
            lastRunAt: new Date().toISOString(),
            errorMessage: undefined,
          });
          taskUpdate(r.id, nodeId, title, 'done', message);
          pushToast(partial ? 'info' : 'success', '「' + title + '」' + message);
          return !partial;
        }
        return false;
      } finally {
        observations.current.delete(r.id);
      }
    },
    [patchResult, pushToast, taskUpdate]
  );
  // Resume status checks after returning to a board. This effect never submits jobs.
  useEffect(() => {
    if (!activeProjectName) return;
    for (const n of nodes) {
      const r = n.data.receipt;
      if (!r || n.data.status === 'error' || starting.current.has(r.id) || observations.current.has(r.id))
        continue;
      void observeTask(activeProjectName, activeBoardId, n.id, n.data.title, r);
    }
  }, [activeProjectName, activeBoardId, nodes, observeTask]);
  // This action never shares the paid creation route. The receipt contains
  // only the local handle. The engine resolves the provider IDs in the project.
  const recoverMovie = useCallback(
    async (nodeId: string) => {
      const project = activeProjectRef.current,
        board = activeBoardIdRef.current;
      const data = nodesRef.current.find((n) => n.id === nodeId)?.data;
      const r = data?.recoveryReceipt;
      if (!project || !data || !r || r.type !== 'video' || data.receipt || data.status === 'running') return;
      const slot = board + nodeId;
      if (starting.current.has(slot) || observations.current.has(r.id) || starting.current.has(r.id)) return;
      const current = () =>
        activeProjectRef.current === project &&
        activeBoardIdRef.current === board &&
        nodesRef.current.find((n) => n.id === nodeId)?.data.receipt?.id === r.id;
      starting.current.add(slot);
      starting.current.add(r.id);
      try {
        if (
          !patchResult(project, board, nodeId, {
            status: 'running',
            receipt: r,
            errorMessage: undefined,
            queueMessage: '正在取回原任务',
            generatingStartedAt: Date.now(),
          })
        )
          return;
        if ((await flushPendingSaveNow()) === false) throw Error('请先保存画布，再取回视频。');
        if (!current()) return;
        const res = await window.studio.media.recover(project, r);
        if (!current()) return;
        if (!res.ok) {
          // A preceding attempt may already have finished when the user reopened the board.
          const check = await window.studio.media.status(project, r);
          if (!check.ok || !check.data || check.data.recoverable)
            throw Error(res.error || '未能取回，请稍后再试。');
        }
        starting.current.delete(r.id);
        await observeTask(project, board, nodeId, data.title, r);
      } catch (err) {
        const message = err instanceof Error ? err.message : '取回视频失败。';
        if (current()) {
          patchResult(project, board, nodeId, {
            status: data.mediaRel ? 'done' : 'error',
            receipt: undefined,
            recoveryReceipt: r,
            generatingStartedAt: undefined,
            queueMessage: undefined,
            errorMessage: message,
          });
          pushToast('error', message);
        }
      } finally {
        starting.current.delete(slot);
        starting.current.delete(r.id);
      }
    },
    [flushPendingSaveNow, observeTask, patchResult, pushToast]
  );
  const runSingleNode = useCallback(
    async (nodeId: string, approved?: Consent) => {
      const project = activeProjectName,
        board = activeBoardIdRef.current;
      if (!project || project !== activeProjectRef.current) return false;
      const raw = nodesRef.current.find((n) => n.id === nodeId);
      if (!raw) return false;
      const n = stripRuntime([raw])[0],
        title = n.data.title;
      if (n.data.syncConflict) {
        pushToast('info', '请先核对文档和画布的差异，再生成。');
        return false;
      }
      if (!isProductionNode(n) && !n.data.isImportedMedia) {
        const prefs = (await window.studio.settings.get()).data;
        if (prefs?.activeBrainMode === 'user_account' && !prefs.writerChoice) {
          window.dispatchEvent(new Event('zy:connect-writer'));
          return false;
        }
      }
      if (
        n.data.isImportedMedia ||
        n.data.detached ||
        ['media', 'comfy', 'editor', 'director_3d'].includes(n.data.kind)
      ) {
        pushToast('info', '该节点是素材或工具，无需生成。');
        return false;
      }
      if (n.data.receipt) return observeTask(project, board, nodeId, title, n.data.receipt);
      if (n.data.status === 'running' || starting.current.has(board + nodeId)) return false;
      const guarded = () => activeProjectRef.current === project && activeBoardIdRef.current === board;
      const id = crypto.randomUUID().replaceAll('-', '');
      const production = isProductionNode(n);
      starting.current.add(board + nodeId);
      try {
        const choices = approved ?? (await confirmProduction([n]));
        if (!choices || !guarded()) return false;
        const chosen = choices.get(nodeId);
        if (production && (!chosen || signature(n) !== chosen.signature)) {
          pushToast('info', '参数有变化，请重新确认后再生成。');
          return false;
        }
        const msg = production ? '正在提交' : '正在撰写文案';
        const receipt = production ? receiptFor(n, id) : undefined;
        starting.current.add(id);
        taskUpdate(id, nodeId, title, 'running', msg);
        if (
          !patchResult(project, board, nodeId, {
            status: 'running',
            errorMessage: undefined,
            queueMessage: msg,
            receipt,
            generatingStartedAt: Date.now(),
            progressPercent: undefined,
          })
        )
          return false;
        const saved = await flushPendingSaveNow();
        if (saved === false) throw Error('画布保存失败，未调用服务。');
        if (!guarded()) return false;
        if (production && chosen && receipt) {
          const list = stripRuntime(nodesRef.current);
          const refs = [
            ...new Set([
              ...edgesRef.current.filter((e) => e.target === nodeId).map((e) => e.source),
              ...(n.data.refNodeIds || []),
            ]),
          ];
          const upstream = refs
            .map((ref) => list.find((x) => x.id === ref))
            .filter((x): x is CanvasFlowNode => !!x);
          if (upstream.length !== refs.length) throw Error('有参考节点已删除，请更新连线。');
          const sent = await window.studio.media.submit({
            id,
            board,
            project,
            node: n,
            upstream,
            confirmed: true,
            model: chosen.model,
          });
          if (!sent.ok || !sent.data) throw Error(sent.error || '未收到生成回执。');
          starting.current.delete(id);
          if (n.data.recoveryReceipt && guarded())
            patchResult(project, board, nodeId, { recoveryReceipt: undefined });
          return await observeTask(project, board, nodeId, title, sent.data);
        }
        const res = await window.studio.canvas.deduceNode(project, nodeId, board);
        if (!res.ok || !res.data) throw Error(res.error || '写作失败');
        const d = res.data.node.data;
        if (!d.previewText?.trim()) throw Error('写作模型没有返回文字。');
        const changed =
          d.status === 'stale' ||
          signature(n) !== signature(stripRuntime(nodesRef.current.filter((x) => x.id === nodeId))[0] || n);
        if (
          !patchResult(project, board, nodeId, {
            status: changed ? 'stale' : 'done',
            previewText: d.previewText,
            lastRunAt: d.lastRunAt,
            queueMessage: undefined,
            generatingStartedAt: undefined,
          })
        )
          return false;
        if (changed) {
          taskUpdate(id, nodeId, title, 'done', '已保留结果，输入有变化');
          pushToast('info', '文案已保存，输入已变化。请核对后再继续。');
          return false;
        }
        taskUpdate(id, nodeId, title, 'done', '已保存文案');
        pushToast('success', '「' + title + '」已保存文案');
        return true;
      } catch (e) {
        const message = e instanceof Error ? e.message : '生成失败';
        if (guarded()) {
          const retain = message.includes('未收到提交回执');
          patchResult(project, board, nodeId, {
            status: 'error',
            queueMessage: undefined,
            errorMessage: message,
            generatingStartedAt: undefined,
            ...(retain ? {} : { receipt: undefined }),
          });
          taskUpdate(id, nodeId, title, 'error', message);
          pushToast('error', message);
        }
        return false;
      } finally {
        starting.current.delete(id);
        starting.current.delete(board + nodeId);
      }
    },
    [activeProjectName, flushPendingSaveNow, observeTask, patchResult, pushToast, taskUpdate]
  );
  const runBatch = useCallback(
    async (layers: string[][], stop: { current: boolean }, skipDone = true) => {
      if (!activeProjectName) return;
      const project = activeProjectName,
        board = activeBoardIdRef.current;
      const selected = new Set(layers.flat());
      const targets = stripRuntime(nodesRef.current).filter(
        (n) =>
          selected.has(n.id) &&
          !n.data.detached &&
          !n.data.isImportedMedia &&
          !['media', 'comfy', 'editor', 'director_3d'].includes(n.data.kind) &&
          !n.data.receipt &&
          !n.data.recoveryReceipt &&
          n.data.status !== 'running' &&
          !(skipDone && n.data.status === 'done')
      );
      const savedTasks = nodesRef.current.filter((n) => selected.has(n.id) && n.data.recoveryReceipt).length;
      if (savedTasks) pushToast('info', savedTasks + ' 个镜头已有任务可取回，本次批量生成已跳过。');
      if (!targets.length) {
        if (!savedTasks) pushToast('info', '没有待处理的节点。已完成的节点可以单独重新生成。');
        return;
      }
      try {
        const choices = await confirmProduction(targets);
        if (!choices) return;
        const eligible = new Set(targets.map((n) => n.id));
        let count = 0;
        const canRun = () =>
          !stop.current && project === activeProjectRef.current && board === activeBoardIdRef.current;
        for (const layer of layers) {
          const ids = layer.filter((id) => eligible.has(id));
          for (let i = 0; i < ids.length && canRun(); i += MAX_CONCURRENCY) {
            const results = await Promise.all(
              ids.slice(i, i + MAX_CONCURRENCY).map((id) => runSingleNode(id, choices))
            );
            count += results.filter(Boolean).length;
            if (results.some((ok) => !ok)) {
              pushToast('info', '已完成 ' + count + ' 个节点。有任务未成功，后续节点已暂停。');
              return;
            }
          }
          if (!canRun()) break;
        }
        pushToast(
          count === targets.length ? 'success' : 'info',
          '本批已完成 ' + count + ' / ' + targets.length + ' 个节点。'
        );
      } catch (e) {
        pushToast('error', e instanceof Error ? e.message : '请检查生成设置。');
      }
    },
    [activeProjectName, pushToast, runSingleNode]
  );

  const patchNodeRef = useRef<(nodeId: string, patch: Partial<CanvasNodeData>) => void>(() => {});
  const deleteNodeRef = useRef<(nodeId: string) => void>(() => {});
  const quickActionRef = useRef<(nodeId: string, action: CanvasQuickAction) => void>(() => {});
  const plusClickRef = useRef<(nodeId: string, event: React.MouseEvent) => void>(() => {});
  const captureVideoFrameRef = useRef<
    (
      nodeId: string,
      payload: {
        mode: 'current' | 'first' | 'last';
        dataUrl: string;
        timeLabel: string;
        width: number;
        height: number;
      }
    ) => void
  >(() => {});

  const attachRuntime = useCallback(
    (rawNodes: CanvasFlowNode[], highlightId?: string | null): RFNode[] =>
      rawNodes.map((n) => ({
        ...n,
        data: {
          ...n.data,
          highlighted: highlightId ? n.id === highlightId : false,
          onRunSingle: (id: string) => void runSingleNode(id),
          onRecoverMovie: (id: string) => void recoverMovie(id),
          onDeleteNode: (id: string) => deleteNodeRef.current(id),
          onPatchNode: (id: string, patch: Partial<CanvasNodeData>) => patchNodeRef.current(id, patch),
          onQuickAction: (id: string, action: CanvasQuickAction) => quickActionRef.current(id, action),
          onPlusClick: (id: string, event: React.MouseEvent) => plusClickRef.current(id, event),
          onCaptureVideoFrame: (
            id: string,
            payload: {
              mode: 'current' | 'first' | 'last';
              dataUrl: string;
              timeLabel: string;
              width: number;
              height: number;
            }
          ) => captureVideoFrameRef.current(id, payload),
        },
      })),
    [recoverMovie, runSingleNode]
  );

  patchNodeRef.current = (nodeId: string, patch: Partial<CanvasNodeData>) => {
    const source = nodesRef.current.find((n) => n.id === nodeId);
    if (!source) return;
    const change = classifyChange(source.data, patch);
    if (!change.changed) return;
    const downstream = change.downstream
      ? new Set(getPureDownstreamIds(stripRuntime(nodesRef.current), toFlowEdges(edgesRef.current), nodeId))
      : null;
    const nextN = nodesRef.current.map((n) => {
      if (n.id === nodeId)
        return { ...n, data: { ...n.data, ...patch, ...(change.stale ? { status: 'stale' as const } : {}) } };
      if (downstream?.has(n.id) && n.data.status === 'done' && !n.data.isImportedMedia)
        return { ...n, data: { ...n.data, status: 'stale' as const } };
      return n;
    });
    setNodes(nextN);
    nodesRef.current = nextN;
    commitChange(
      nextN,
      edgesRef.current,
      change.history,
      change.editKey ? nodeId + '|' + change.editKey : ''
    );
  };

  deleteNodeRef.current = (nodeId: string) => {
    const nextN = nodesRef.current.filter((n) => n.id !== nodeId);
    const nextE = edgesRef.current.filter((e) => e.source !== nodeId && e.target !== nodeId);
    setNodes(nextN);
    setEdges(nextE);
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
    commitChange(nextN, nextE, true);
  };

  const getNodeRightHandleScreen = useCallback((nodeId: string): { x: number; y: number } | undefined => {
    const el = document.querySelector(
      `.react-flow__node[data-id="${CSS.escape(nodeId)}"] .react-flow__handle-right`
    ) as HTMLElement | null;
    if (!el) return undefined;
    const rect = el.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, []);

  plusClickRef.current = (nodeId: string, event: React.MouseEvent) => {
    const src = nodesRef.current.find((n) => n.id === nodeId);
    const handleScreen = getNodeRightHandleScreen(nodeId) ?? {
      x: event.clientX,
      y: event.clientY,
    };
    setSpawnMenu({
      screenX: handleScreen.x + 56,
      screenY: handleScreen.y - 26,
      flowPos: src
        ? { x: src.position.x + 340, y: src.position.y }
        : reactFlow.screenToFlowPosition({ x: handleScreen.x + 120, y: handleScreen.y }),
      sourceNodeId: nodeId,
      sourceHandleScreen: handleScreen,
    });
  };

  captureVideoFrameRef.current = (nodeId, payload) => {
    const src = nodesRef.current.find((n) => n.id === nodeId);
    if (!src) return;
    const prefix = payload.mode === 'first' ? '首帧截图' : payload.mode === 'last' ? '尾帧截图' : '截图';
    const newId = `cap_${Date.now().toString(36)}`;
    const capNode: CanvasFlowNode = {
      id: newId,
      type: 'studioNode',
      position: { x: src.position.x + 340, y: src.position.y },
      data: {
        kind: 'image_gen',
        title: `${prefix} ${payload.timeLabel}`,
        prompt: src.data.prompt || '',
        mediaWidth: payload.width,
        mediaHeight: payload.height,
        resolutionLabel: `${payload.width} × ${payload.height}`,
        previewImageUrl: payload.dataUrl,
        status: 'done',
      },
    };
    const newEdge = styleEdge({
      id: `e_cap_${nodeId}_${newId}`,
      source: nodeId,
      target: newId,
    });
    const nextN = [...nodesRef.current, ...attachRuntime([capNode])];
    const nextE = [...edgesRef.current, newEdge];
    setNodes(nextN);
    setEdges(nextE);
    setSelectedNodeId(newId);
    commitChange(nextN, nextE, true);
    pushToast('success', `已截取真实视频帧「${prefix} ${payload.timeLabel}」`);
  };

  // LibTV 全部节点悬浮雕花条动作（含视频截首尾帧、音频智能切分、拉线建下游、灯箱看图、Agent 辅助）
  quickActionRef.current = async (nodeId: string, action: CanvasQuickAction) => {
    const src = nodesRef.current.find((n) => n.id === nodeId);
    if (!src) return;

    if (action === 'run') {
      void runSingleNode(nodeId);
      return;
    }
    if (action === 'cancel_run') {
      pushToast('info', '任务已提交，请至服务商查看撤销选项。');
      return;
    }
    if (action === 'delete') {
      deleteNodeRef.current(nodeId);
      return;
    }
    if (action === 'agent_assist') {
      setAgentOpen(true);
      setPlanSeed({ ids: [nodeId], text: '参考「' + src.data.title + '」，优化提示词并设计下一个镜头。' });
      return;
    }
    if (action === 'open_director') {
      setDirectorModal({ open: true, targetNodeId: nodeId, ready: false });
      return;
    }
    if (action === 'upload_ref') {
      uploadNodeRefTargetId.current = nodeId;
      uploadNodeRefInputRef.current?.click();
      return;
    }
    if (action === 'preview_lightbox') {
      const url = src.data.previewImageUrl || src.data.refImages?.[0] || '';
      const videoUrl = src.data.previewVideoUrl;
      if (url || videoUrl) {
        setLightbox({
          nodeId,
          title: src.data.title,
          url,
          videoUrl,
          prompt: src.data.previewText || src.data.prompt || '',
        });
      }
      return;
    }
    if (action === 'download_media') {
      if (!activeProjectName) return;
      const source =
        src.data.mediaRel ||
        src.data.previewVideoUrl ||
        src.data.previewAudioUrl ||
        src.data.previewImageUrl ||
        src.data.refImages?.[0];
      if (!source) {
        pushToast('info', '请先选择有本地文件的素材。');
        return;
      }
      const result = await window.studio.media.saveAs({
        source,
        project: activeProjectName,
        label: src.data.title,
      });
      if (!result.ok) pushToast('error', result.error || '另存失败。');
      else if (result.data) pushToast('success', '已另存原始素材。');
      return;
    }
    if (
      [
        'upscale',
        'desub',
        'split_av',
        'frame_cut',
        'reshoot',
        'mocap',
        'extend',
        'replace',
        'erase',
        'capture_current',
        'capture_first',
        'capture_last',
      ].includes(action)
    ) {
      if (!activeProjectName || localTask) return;
      const d = src.data;
      const realVideo = d.previewVideoUrl;
      const source = realVideo || d.previewImageUrl || d.mediaRel || d.refImages?.[0] || '';
      if (
        !source ||
        (!realVideo &&
          ['desub', 'split_av', 'frame_cut', 'capture_current', 'capture_first', 'capture_last'].includes(
            action
          ))
      ) {
        pushToast('info', '请先选中含有可播放视频的节点。');
        return;
      }
      if (d.previewAudioUrl) {
        pushToast('info', '请先选择图片或视频。');
        return;
      }
      const project = activeProjectName,
        board = activeBoardIdRef.current;
      const present = () =>
        activeProjectRef.current === project &&
        activeBoardIdRef.current === board &&
        nodesRef.current.some((n) => n.id === nodeId);
      const newPlace = { x: src.position.x + 365, y: src.position.y };
      const presets: Record<string, { title: string; hint: string; image?: boolean }> = {
        reshoot: {
          title: '镜头重拍',
          hint: '保留参考画面的人物和场景。将机位调整为中景，镜头缓慢靠近，人物神情从平静转为惊讶。',
        },
        extend: {
          title: '从尾帧续写',
          hint: '从上一镜最后一帧开始，保持主体、构图、位置和光线。人物向前走一步，镜头平稳跟随。',
        },
        mocap: { title: '动作参考', hint: '保留参考帧中的姿态、视线与身体朝向。接下来的动作是' },
        replace: {
          title: '替换画面元素',
          hint: '保持参考图构图、光线和其他元素，只替换以下内容。',
          image: true,
        },
        erase: { title: '清理画面', hint: '保留主体和原有构图，补全背景，移除以下干扰元素。', image: true },
      };
      const preset = presets[action];
      let prompt = '';
      if (preset) {
        const change = await studioPrompt({
          title: preset.title,
          message:
            '新建一个带参考帧的' +
            (preset.image ? '图片' : '视频') +
            '草稿，原素材会保留。编辑完成后由你确认是否提交生成。',
          defaultValue: preset.hint,
          placeholder: '填写改动要求',
        });
        if (!change?.trim() || !present()) return;
        prompt = change.trim();
      }
      let frame = source;
      let referenceId = nodeId;
      if (!preset || realVideo) {
        if (!(await ensureVideoTools()) || !present()) return;
        const localAction: import('@shared/desk-tools').LocalAction =
          action === 'desub' || action === 'split_av' || action === 'frame_cut' || action === 'upscale'
            ? action
            : action === 'extend' || action === 'capture_last'
              ? 'last'
              : action === 'capture_first'
                ? 'first'
                : 'frame';
        const seconds =
          document.querySelector<HTMLVideoElement>(
            '.react-flow__node[data-id="' + CSS.escape(nodeId) + '"] video'
          )?.currentTime || 0;
        setLocalTask(localAction === 'upscale' ? '正在本机放大画面…' : '正在处理本地素材…');
        const response = await window.studio.media
          .localEdit({ project, source, action: localAction, seconds })
          .finally(() => setLocalTask(''));
        if (!response.ok || !response.data?.length) {
          pushToast('error', response.error || '未完成本地处理。');
          return;
        }
        if (!present()) {
          pushToast('info', '文件已保存在原项目的素材目录。');
          return;
        }
        const stamp = crypto.randomUUID();
        const additions: CanvasFlowNode[] = response.data.map((x, i) => ({
          id: 'edit_' + stamp + '_' + i,
          type: 'studioNode',
          position: { x: newPlace.x + (i % 2) * 365, y: newPlace.y + Math.floor(i / 2) * 426 },
          data: {
            kind: x.kind === 'video' ? 'video_gen' : x.kind === 'audio' ? 'audio_voice' : 'media',
            title: d.title + ' · ' + x.label,
            prompt: '',
            mediaRel: x.rel,
            isImportedMedia: true,
            status: 'done',
            zone: d.zone,
            aspectRatio: x.width && x.height ? pickClosestAspectRatio(x.width, x.height) : d.aspectRatio,
            mediaWidth: x.width,
            mediaHeight: x.height,
            durationSec: x.duration,
            ...(x.kind === 'video'
              ? { previewVideoUrl: x.url }
              : x.kind === 'audio'
                ? { previewAudioUrl: x.url }
                : { previewImageUrl: x.url }),
          },
        }));
        const nextN = [...nodesRef.current, ...attachRuntime(additions)];
        nodesRef.current = nextN;
        setNodes(nextN);
        commitChange(nextN, edgesRef.current, true);
        frame = response.data[0].url;
        referenceId = additions[0].id;
        if (!preset) {
          focusNode(referenceId);
          pushToast('success', '已创建 ' + additions.length + ' 份本地素材，原文件已保留。');
          return;
        }
        newPlace.x += 365;
      }
      if (preset && present()) {
        createNodeAt(
          preset.image ? 'image_gen' : 'video_gen',
          newPlace,
          {
            title: d.title + ' · ' + preset.title,
            prompt,
            aspectRatio: d.aspectRatio || '9:16',
            refImages: [],
            ...(preset.image ? {} : { videoMode: 'img2vid', durationSec: 5, clarity: '720P' }),
            ...(referenceId === nodeId && d.kind === 'video_gen' && !realVideo ? { refImages: [frame] } : {}),
          },
          referenceId === nodeId && d.kind === 'video_gen' && !realVideo ? undefined : referenceId
        );
        reactFlow.setCenter(newPlace.x + 120, newPlace.y + 234, { zoom: 0.85, duration: 240 });
        pushToast('success', '草稿已创建，未提交生成。');
      }
      return;
    }

    if (action === 'duplicate') {
      const copyId = `n_${src.data.kind}_${Date.now().toString(36)}`;
      const clean = stripRuntime([src])[0];
      const cloned: CanvasFlowNode = {
        ...clean,
        id: copyId,
        position: { x: src.position.x + 42, y: src.position.y + 42 },
        data: { ...detachedCopy(clean.data), title: `${clean.data.title} - 副本` },
      };
      const nextN = [...nodesRef.current, ...attachRuntime([cloned])];
      setNodes(nextN);
      setSelectedNodeId(copyId);
      commitChange(nextN, edgesRef.current, true);
      pushToast('success', `已复制「${clean.data.title}」`);
      return;
    }
    if (action === 'relight') {
      const idx = RELIGHT_CYCLE.indexOf(src.data.lightingPreset || '');
      const nextLight = RELIGHT_CYCLE[(idx + 1) % RELIGHT_CYCLE.length];
      patchNodeRef.current(nodeId, { lightingPreset: nextLight });
      pushToast('info', `已切换智能打光：${nextLight}`);
      return;
    }
    if (action === 'audio_split_smart' || action === 'audio_split_custom') {
      if (!activeProjectName || !src.data.mediaRel || !src.data.previewAudioUrl) {
        pushToast('info', '先把本地音频拖到画布，再选择切分。');
        return;
      }
      const board = activeBoardIdRef.current,
        source = src.data.mediaRel;
      const mode = action === 'audio_split_smart' ? 'pause' : 'fixed';
      const input =
        mode === 'fixed'
          ? await studioPrompt({
              title: '按秒切分音频',
              message: '输入每一段的长度，最后一段保留剩余音频。',
              placeholder: '例如 4',
              defaultValue: String(Math.max(0.25, Math.min(5, (src.data.durationSec || 10) / 2))),
              confirmText: '切分',
            })
          : '';
      if (input === null || !(await ensureVideoTools())) return;
      pushToast('info', mode === 'pause' ? '正在检测停顿…' : '正在切分录音…');
      const r = await window.studio.media.splitAudio({
        project: activeProjectName,
        source,
        mode,
        interval: Number(input),
      });
      if (!r.ok || !r.data) {
        pushToast('error', r.error || '切分失败');
        return;
      }
      if (activeProjectName !== activeProjectRef.current || board !== activeBoardIdRef.current) {
        pushToast('info', '新片段已保存在原项目的素材目录。');
        return;
      }
      const stamp = Date.now().toString(36);
      const childNodes: CanvasFlowNode[] = r.data.map((x, i) => ({
        id: 'audio_' + stamp + '_' + i,
        type: 'studioNode',
        position: { x: src.position.x + 350 + (i % 4) * 290, y: src.position.y + Math.floor(i / 4) * 240 },
        data: {
          kind: 'audio_voice',
          title: src.data.title + ' · ' + (i + 1),
          prompt: '',
          mediaRel: x.rel,
          previewAudioUrl: x.url,
          isImportedMedia: true,
          zone: src.data.zone,
          status: 'done',
          durationSec: x.duration,
          audioDuration:
            Math.floor(x.duration / 60) + ':' + String(Math.floor(x.duration % 60)).padStart(2, '0'),
        },
      }));
      const nextN = [...nodesRef.current, ...attachRuntime(childNodes)];
      nodesRef.current = nextN;
      setNodes(nextN);
      commitChange(nextN, edgesRef.current, true);
      pushToast('success', '已保存并加入 ' + childNodes.length + ' 个音频片段');
      return;
    }

    // 右侧衍生下游节点
    const spawnMap: Record<
      'to_video' | 'to_grid9' | 'to_grid4' | 'to_bridge' | 'to_image' | 'to_llm',
      { kind: CanvasNodeKind; title: string; edgeLabel: string; extra?: Partial<CanvasNodeData> }
    > = {
      to_video: {
        kind: 'video_gen',
        title: `视频节点 ${nodesRef.current.filter((n) => n.data.kind === 'video_gen').length + 1}`,
        edgeLabel: '图生视频',
        extra: {
          durationSec: 5,
          videoMode: 'omni_ref',
          clarity: '720P',
        },
      },
      to_grid9: {
        kind: 'grid_deduce',
        title: `${src.data.title} · 九宫格多角度`,
        edgeLabel: '多角度切分',
        extra: { gridMode: '3x3' },
      },
      to_grid4: {
        kind: 'grid_deduce',
        title: `${src.data.title} · 四宫格推演`,
        edgeLabel: '四宫格推演',
        extra: { gridMode: '2x2' },
      },
      to_bridge: {
        kind: 'frame_bridge',
        title: `${src.data.title} · 衔接帧`,
        edgeLabel: '前后帧衔接',
        extra: { bridgeDirection: 'after_3s' },
      },
      to_image: {
        kind: 'image_gen',
        title: `图片节点 ${nodesRef.current.filter((n) => n.data.kind === 'image_gen').length + 1}`,
        edgeLabel: '生图',
        extra: { clarity: '2K' },
      },
      to_llm: {
        kind: 'llm',
        title: 'LLM 提示词扩写',
        edgeLabel: '扩写',
      },
    };

    const spec = spawnMap[action as keyof typeof spawnMap];
    if (!spec) {
      pushToast('info', '请先选择支持此操作的节点。');
      return;
    }
    const newId = `n_${spec.kind}_${Date.now().toString(36)}`;
    const childNode: CanvasFlowNode = {
      id: newId,
      type: 'studioNode',
      position: { x: src.position.x + 340, y: src.position.y },
      data: {
        kind: spec.kind,
        title: spec.title,
        prompt: src.data.previewText || src.data.prompt || '',
        status: 'idle',
        aspectRatio: spec.kind === 'video_gen' ? projectRatio : src.data.aspectRatio || projectRatio,
        stylePreset: src.data.stylePreset,
        colorPreset: src.data.colorPreset,
        ...spec.extra,
      },
    };
    const newEdge = styleEdge({
      id: `e_${nodeId}_${newId}`,
      source: nodeId,
      target: newId,
      label: spec.edgeLabel,
    });
    const nextN = [...nodesRef.current, ...attachRuntime([childNode])];
    const nextE = [...edgesRef.current, newEdge];
    setNodes(nextN);
    setEdges(nextE);
    setSelectedNodeId(newId);
    commitChange(nextN, nextE, true);
    pushToast('success', `已生成下游节点「${spec.title}」`);
  };

  // 更新教程高亮节点
  useEffect(() => {
    const highlightId = activeTutorial
      ? (activeTutorial.tutorial.steps[activeTutorial.stepIdx]?.nodeId ?? null)
      : null;
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        data: { ...n.data, highlighted: highlightId ? n.id === highlightId : false },
      }))
    );
  }, [activeTutorial]);

  const restoreOrFitViewport = useCallback(
    (projectName: string, boardId: string, docViewport?: SavedCanvasViewport | null) => {
      stageReady.current = '';
      const stage = canvasStageRef.current;
      // 若画布当前处于常驻保活的隐藏态（容器宽高为 0），先登记待恢复任务，等切回画布显示时立刻精准落位
      if (activeTabRef.current !== 'canvas' || !stage || stage.clientWidth < 40 || stage.clientHeight < 40) {
        pendingViewportRestoreRef.current = { projectName, boardId, docViewport };
        return;
      }
      pendingViewportRestoreRef.current = null;
      const localVp = readSavedViewport(projectName, boardId);
      const fallbackDocVp =
        docViewport && isValidViewport(docViewport) && !isLegacyPlaceholderViewport(docViewport)
          ? docViewport
          : null;
      const targetVp = localVp ?? fallbackDocVp;

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (activeProjectRef.current !== projectName || activeBoardIdRef.current !== boardId) return;
          stageReady.current = viewportStorageKey(projectName, boardId);
          if (!localVp && nodesRef.current.some((n) => n.id === 'sample_edit')) {
            const z = Math.max(
              0.3,
              Math.min(1, (stage.clientWidth - 80) / 1480, (stage.clientHeight - 129) / 820)
            );
            reactFlow.setViewport(
              {
                x: (stage.clientWidth - z * 1480) / 2,
                y: 66 + (stage.clientHeight - 127 - z * 820) / 2,
                zoom: z,
              },
              { duration: 0 }
            );
          } else if (targetVp) {
            reactFlow.setViewport(targetVp, { duration: 0 });
          } else {
            reactFlow.fitView({ padding: 0.25, duration: 0 });
          }
        });
      });
    },
    [reactFlow]
  );

  // 当从其他页面切回保活中的「画布」时，若隐藏期间发生了项目切换或外部同步，立刻按最新视口/自适应精准落位
  useEffect(() => {
    if (activeTab !== 'canvas') return;
    const pending = pendingViewportRestoreRef.current;
    if (!pending) return;
    window.requestAnimationFrame(() => {
      restoreOrFitViewport(pending.projectName, pending.boardId, pending.docViewport);
    });
  }, [activeTab, restoreOrFitViewport]);

  // 退出软件或刷新窗口前，兜底保存当前项目+子画布的精确视口坐标与缩放比例
  useEffect(() => {
    const saveNow = () => {
      void flushPendingSaveNow();
      const proj = activeProjectRef.current;
      const bId = activeBoardIdRef.current;
      if (!proj || !bId || stageReady.current !== viewportStorageKey(proj, bId)) return;
      const vp = reactFlow.getViewport();
      if (isValidViewport(vp)) {
        saveViewportLocal(proj, bId, vp);
        saveBoardIdLocal(proj, bId);
      }
    };
    window.addEventListener('beforeunload', saveNow);
    return () => {
      saveNow();
      window.removeEventListener('beforeunload', saveNow);
    };
  }, [reactFlow]);

  const hydrateBoard = useCallback(
    (rawNodes: CanvasFlowNode[], rawEdges: CanvasFlowEdge[], targetBoardId?: string, resetHist = false) => {
      const bId = targetBoardId || activeBoardIdRef.current;
      rawNodes = rawNodes.map((n) =>
        ['queued', 'running'].includes(n.data.status) && !n.data.receipt && !starting.current.has(bId + n.id)
          ? {
              ...n,
              data: {
                ...n.data,
                status: 'error' as const,
                generatingStartedAt: undefined,
                queueMessage: undefined,
                errorMessage: '上次操作被中断，请确认内容后重试。',
              },
            }
          : n
      );
      setNodes(attachRuntime(rawNodes));
      setEdges(rawEdges.map(styleEdge));
      if (resetHist || !historyByBoardRef.current.has(bId)) {
        pushHistory(rawNodes, rawEdges, bId, true);
      } else {
        syncHistoryButtons(bId);
      }
      setSelectedNodeId(null);
    },
    [attachRuntime, pushHistory, syncHistoryButtons]
  );

  const hydrateDoc = useCallback(
    (doc: CanvasDocument, projectName?: string, preserveLiveViewport = false, forceBoardId?: string) => {
      const normalized = normalizeDualBoards(doc);
      const loadedBoards = normalized.boards;
      const savedBoardId = projectName ? readSavedBoardId(projectName) : null;
      const liveBoardId = activeBoardIdRef.current;

      const activeId =
        forceBoardId && loadedBoards.some((b) => b.id === forceBoardId)
          ? forceBoardId
          : preserveLiveViewport && loadedBoards.some((b) => b.id === liveBoardId)
            ? liveBoardId
            : savedBoardId && loadedBoards.some((b) => b.id === savedBoardId)
              ? savedBoardId
              : loadedBoards.some((b) => b.id === normalized.activeBoardId)
                ? normalized.activeBoardId
                : loadedBoards[0].id;

      const cur = loadedBoards.find((b) => b.id === activeId) ?? loadedBoards[0];
      if (!isAutoWorkflowBoard(cur)) {
        lastManualBoardIdRef.current = cur.id;
      } else {
        const firstManual = loadedBoards.find((b) => !isAutoWorkflowBoard(b));
        if (firstManual && !loadedBoards.some((b) => b.id === lastManualBoardIdRef.current)) {
          lastManualBoardIdRef.current = firstManual.id;
        }
      }

      // A document sync outside this view replaces the board even when we stay in
      // the same project. Undo must never jump behind that replacement.
      if (preserveLiveViewport) {
        for (const b of loadedBoards) {
          const previous = boardsRef.current.find((item) => item.id === b.id);
          if (
            !previous ||
            JSON.stringify([b.nodes, b.edges]) !== JSON.stringify([previous.nodes, previous.edges])
          ) {
            historyByBoardRef.current.delete(b.id);
          }
        }
      }
      boardsRef.current = loadedBoards;
      activeBoardIdRef.current = activeId;
      setBoards(loadedBoards);
      setActiveBoardId(activeId);
      if (projectName) saveBoardIdLocal(projectName, activeId);
      hydrateBoard(cur.nodes, cur.edges, activeId, Boolean(forceBoardId) || !preserveLiveViewport);

      if (normalized.migratedFromLegacy && projectName) {
        schedulePersist(projectName, cur.nodes, cur.edges, loadedBoards, activeId);
      }

      if (
        projectName &&
        (!preserveLiveViewport || stageReady.current !== viewportStorageKey(projectName, activeId))
      ) {
        restoreOrFitViewport(projectName, activeId, doc.viewport);
      }
    },
    [hydrateBoard, restoreOrFitViewport, schedulePersist]
  );

  useEffect(() => {
    window.studio.canvas.listTemplates().then((res) => {
      if (res.ok && res.data) setTemplates(res.data);
    });
  }, []);

  useEffect(() => {
    void flushPendingSaveNow();
    const prevProj = loadedProjectRef.current;
    const isSameProjectReload = Boolean(prevProj && activeProjectName && prevProj === activeProjectName);

    // 切离旧项目前，把旧项目当前子画布的精确视口立刻落盘记忆
    if (
      prevProj &&
      prevProj !== activeProjectName &&
      stageReady.current === viewportStorageKey(prevProj, activeBoardIdRef.current)
    ) {
      const curVp = reactFlow.getViewport();
      if (isValidViewport(curVp)) {
        saveViewportLocal(prevProj, activeBoardIdRef.current, curVp);
      }
    }

    if (!activeProjectName) {
      loadedProjectRef.current = null;
      setBoards([
        { id: AUTO_WORKFLOW_BOARD_ID, name: '分镜画布', role: 'auto_workflow', nodes: [], edges: [] },
        { id: DEFAULT_MANUAL_BOARD_ID, name: '自由画布 1', role: 'manual', nodes: [], edges: [] },
      ]);
      setActiveBoardId(DEFAULT_MANUAL_BOARD_ID);
      lastManualBoardIdRef.current = DEFAULT_MANUAL_BOARD_ID;
      setNodes([]);
      setEdges([]);
      setSelectedNodeId(null);
      return;
    }

    let cancelled = false;
    if (!isSameProjectReload) {
      loadedProjectRef.current = null;
      setNodes([]);
      setEdges([]);
      setSelectedNodeId(null);
      historyByBoardRef.current.clear();
      setCanUndo(false);
      setCanRedo(false);
      setActiveTutorial(null);
    }
    window.studio.canvas.load(activeProjectName).then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        loadedProjectRef.current = activeProjectName;
        hydrateDoc(res.data, activeProjectName, isSameProjectReload);
      } else pushToast('error', res.error || '画布加载失败。');
    });
    return () => {
      cancelled = true;
    };
  }, [activeProjectName, canvasReloadTick, hydrateDoc, reactFlow]);

  /* ==================== 双画布隔离切换 / 新建 / 重命名 / 复制 / 删除 ==================== */
  const switchBoard = (targetBoardId: string) => {
    if (targetBoardId === activeBoardId) {
      setShowBoardList(false);
      setShowBoardMenu(false);
      return;
    }
    if (activeProjectName) {
      const curVp = reactFlow.getViewport();
      if (isValidViewport(curVp)) {
        saveViewportLocal(activeProjectName, activeBoardId, curVp);
      }
      saveBoardIdLocal(activeProjectName, targetBoardId);
    }
    const curCn = stripRuntime(nodesRef.current);
    const curCe = toFlowEdges(edgesRef.current);
    const updatedBoards = boardsRef.current.map((b) =>
      b.id === activeBoardId ? { ...b, nodes: curCn, edges: curCe } : b
    );
    const nextBoard = updatedBoards.find((b) => b.id === targetBoardId);
    if (!nextBoard) return;
    if (!isAutoWorkflowBoard(nextBoard)) {
      lastManualBoardIdRef.current = nextBoard.id;
    }
    boardsRef.current = updatedBoards;
    activeBoardIdRef.current = targetBoardId;
    setBoards(updatedBoards);
    setActiveBoardId(targetBoardId);
    setShowBoardList(false);
    setShowBoardMenu(false);
    setActiveTutorial(null);
    hydrateBoard(nextBoard.nodes, nextBoard.edges, targetBoardId, false);
    if (activeProjectName) {
      restoreOrFitViewport(activeProjectName, targetBoardId, null);
      schedulePersist(activeProjectName, nextBoard.nodes, nextBoard.edges, updatedBoards, targetBoardId);
    }
  };

  const handleAddBoard = () => {
    const curCn = stripRuntime(nodesRef.current);
    const curCe = toFlowEdges(edgesRef.current);
    const synced = boardsRef.current.map((b) =>
      b.id === activeBoardId ? { ...b, nodes: curCn, edges: curCe } : b
    );
    const manualCount = synced.filter((b) => !isAutoWorkflowBoard(b)).length;
    const newId = `board_manual_${Date.now().toString(36)}`;
    let number = manualCount + 1;
    while (synced.some((b) => b.name === '自由画布 ' + number)) number++;
    const newBoard: CanvasBoardTab = {
      id: newId,
      name: '自由画布 ' + number,
      role: 'manual',
      nodes: [],
      edges: [],
    };
    const nextBoards = [...synced, newBoard];
    lastManualBoardIdRef.current = newId;
    boardsRef.current = nextBoards;
    activeBoardIdRef.current = newId;
    setBoards(nextBoards);
    setActiveBoardId(newId);
    setShowBoardList(false);
    setShowBoardMenu(false);
    setActiveTutorial(null);
    hydrateBoard([], [], newId, true);
    if (activeProjectName) {
      saveBoardIdLocal(activeProjectName, newId);
      restoreOrFitViewport(activeProjectName, newId, { x: 0, y: 0, zoom: 1 });
      schedulePersist(activeProjectName, [], [], nextBoards, newId);
    }
    pushToast('success', `已新建自由画布「${newBoard.name}」`);
  };

  const handleRenameBoard = async () => {
    setShowBoardMenu(false);
    const cur = boardsRef.current.find((b) => b.id === activeBoardIdRef.current);
    if (!cur) return;
    if (isAutoWorkflowBoard(cur)) {
      pushToast('info', '「分镜画布」为系统专属同步画布，不支持重命名');
      return;
    }
    const name = await studioPrompt({
      title: '重命名自由画布',
      message: '为这张自由画布起一个便于识别的名称：',
      defaultValue: cur.name,
      placeholder: '例如：分镜实验版',
      confirmText: '保存名称',
    });
    if (!name?.trim()) return;
    const nextBoards = boardsRef.current.map((b) =>
      b.id === activeBoardIdRef.current ? { ...b, name: name.trim() } : b
    );
    boardsRef.current = nextBoards;
    setBoards(nextBoards);
    if (activeProjectName) {
      schedulePersist(
        activeProjectName,
        stripRuntime(nodesRef.current),
        toFlowEdges(edgesRef.current),
        nextBoards,
        activeBoardIdRef.current
      );
    }
    pushToast('success', `已重命名为「${name.trim()}」`);
  };

  const handleDuplicateBoard = () => {
    setShowBoardMenu(false);
    const cur = boardsRef.current.find((b) => b.id === activeBoardIdRef.current);
    if (!cur) return;
    const cn = stripRuntime(nodesRef.current);
    const ce = toFlowEdges(edgesRef.current);
    const synced = boardsRef.current.map((b) =>
      b.id === activeBoardIdRef.current ? { ...b, nodes: cn, edges: ce } : b
    );
    const newId = `board_manual_${Date.now().toString(36)}`;
    // 无论复制哪张画布（含从分镜画布克隆做自由实验），生成的都是独立自由画布，绝不干扰自动区
    const clonedNodes = (JSON.parse(JSON.stringify(cn)) as CanvasFlowNode[]).map((n) => ({
      ...n,
      data: { ...detachedCopy(n.data), zone: 'manual' as const },
    }));
    const copy: CanvasBoardTab = {
      id: newId,
      name: isAutoWorkflowBoard(cur) ? '工作流自由副本' : `${cur.name} 副本`,
      role: 'manual',
      nodes: clonedNodes,
      edges: JSON.parse(JSON.stringify(ce)) as CanvasFlowEdge[],
    };
    const nextBoards = [...synced, copy];
    lastManualBoardIdRef.current = newId;
    boardsRef.current = nextBoards;
    activeBoardIdRef.current = newId;
    setBoards(nextBoards);
    setActiveBoardId(newId);
    hydrateBoard(copy.nodes, copy.edges, newId, true);
    if (activeProjectName) {
      saveBoardIdLocal(activeProjectName, newId);
      schedulePersist(activeProjectName, copy.nodes, copy.edges, nextBoards, newId);
    }
    pushToast('success', `已克隆为独立自由画布「${copy.name}」`);
  };

  const handleDeleteBoard = async () => {
    setShowBoardMenu(false);
    const cur = boardsRef.current.find((b) => b.id === activeBoardIdRef.current);
    if (isAutoWorkflowBoard(cur)) {
      pushToast('info', '「分镜画布」为专属同步区不可删除，如需清空可点击「清空当前画布」');
      return;
    }
    const remainingManual = boardsRef.current.filter(
      (b) => !isAutoWorkflowBoard(b) && b.id !== activeBoardIdRef.current
    );
    if (remainingManual.length < 1) {
      pushToast('info', '至少保留一张自由画布，如需清空请点击「清空当前画布」');
      return;
    }
    const ok = await studioConfirm({
      title: `删除自由画布「${cur?.name || '当前画布'}」？`,
      message: '删除后该画布中的节点与连线将被移除（不会影响分镜画布及其他画布）。',
      confirmText: '确认删除',
      danger: true,
    });
    if (!ok) return;
    const deletedId = activeBoardIdRef.current;
    const nextBoards = boardsRef.current.filter((b) => b.id !== deletedId);
    const fallback = remainingManual[0];
    historyByBoardRef.current.delete(deletedId);
    lastManualBoardIdRef.current = fallback.id;
    boardsRef.current = nextBoards;
    activeBoardIdRef.current = fallback.id;
    setBoards(nextBoards);
    setActiveBoardId(fallback.id);
    hydrateBoard(fallback.nodes, fallback.edges, fallback.id, false);
    if (activeProjectName) {
      saveBoardIdLocal(activeProjectName, fallback.id);
      schedulePersist(activeProjectName, fallback.nodes, fallback.edges, nextBoards, fallback.id);
    }
    pushToast('info', '已删除该自由画布');
  };

  const handleClearCurrentBoard = async () => {
    setShowBoardMenu(false);
    if (nodesRef.current.length === 0) return;
    const ok = await studioConfirm({
      title: '清空当前画布全部节点？',
      message: '确认清空当前画布上的全部节点与连线？（可随时按 Ctrl+Z 撤销恢复，不会影响另一块画布）',
      confirmText: '确认清空',
      danger: true,
    });
    if (!ok) return;
    setNodes([]);
    setEdges([]);
    setSelectedNodeId(null);
    setActiveTutorial(null);
    commitChange([], [], true);
    pushToast('info', '当前画布已清空');
  };

  const handleUndo = useCallback(() => {
    const bId = activeBoardIdRef.current;
    const entry = historyByBoardRef.current.get(bId);
    if (!entry || entry.idx <= 0) return;
    lastEdit.current.field = '';
    entry.idx -= 1;
    const snap = entry.stack[entry.idx];
    setNodes(attachRuntime(snap.nodes));
    setEdges(snap.edges.map(styleEdge));
    syncHistoryButtons(bId);
    if (activeProjectName) schedulePersist(activeProjectName, snap.nodes, snap.edges);
  }, [activeProjectName, attachRuntime, schedulePersist, syncHistoryButtons]);

  const handleRedo = useCallback(() => {
    const bId = activeBoardIdRef.current;
    const entry = historyByBoardRef.current.get(bId);
    if (!entry || entry.idx >= entry.stack.length - 1) return;
    lastEdit.current.field = '';
    entry.idx += 1;
    const snap = entry.stack[entry.idx];
    setNodes(attachRuntime(snap.nodes));
    setEdges(snap.edges.map(styleEdge));
    syncHistoryButtons(bId);
    if (activeProjectName) schedulePersist(activeProjectName, snap.nodes, snap.edges);
  }, [activeProjectName, attachRuntime, schedulePersist, syncHistoryButtons]);

  const handleAutoLayout = useCallback(() => {
    if (nodesRef.current.length === 0) return;
    const clean = stripRuntime(nodesRef.current);
    const inAutoBoard = activeBoardIdRef.current === AUTO_WORKFLOW_BOARD_ID;
    const laid = inAutoBoard
      ? layoutAutoWorkflowZone(
          clean.map((n) => ({ ...n, data: { ...n.data, zone: 'auto_workflow' as const } }))
        ).nodes
      : autoLayoutCanvasNodes(clean, toFlowEdges(edgesRef.current));
    const nextN = attachRuntime(laid);
    setNodes(nextN);
    commitChange(nextN, edgesRef.current, true);
    setTimeout(() => reactFlow.fitView({ padding: 0.22, duration: 280 }), 60);
    pushToast('success', inAutoBoard ? '已整理「分镜画布」' : '已自动整理当前自由画布布局');
  }, [attachRuntime, commitChange, pushToast, reactFlow]);

  const handleSelectAllAutoVideos = useCallback(() => {
    const autoVideoIds = new Set(
      nodesRef.current.filter((n) => isAutoWorkflowNode(n) && n.data.kind === 'video_gen').map((n) => n.id)
    );
    if (autoVideoIds.size === 0) return;
    setSelectedNodeId(null);
    setNodes((prev) =>
      prev.map((n) => ({
        ...n,
        selected: autoVideoIds.has(n.id),
      }))
    );
    setBatchVideoBarOpen(true);
    pushToast('info', `已选中「视频工作流区」全部 ${autoVideoIds.size} 个视频节点，可一键批量改参`);
  }, [pushToast]);

  const handleStopAutoZoneVideos = useCallback(() => {
    stopAutoVideoRef.current = true;
    pushToast('info', '已停止后续提交，已提交任务仍将继续。');
  }, [pushToast]);
  const handleRunAutoZoneVideos = useCallback(async () => {
    if (isAutoVideoRunning) return;
    const ids = nodesRef.current
      .filter((n) => isAutoWorkflowNode(n) && n.data.kind === 'video_gen')
      .map((n) => n.id);
    stopAutoVideoRef.current = false;
    setIsAutoVideoRunning(true);
    try {
      await runBatch([ids], stopAutoVideoRef);
    } finally {
      setIsAutoVideoRunning(false);
    }
  }, [isAutoVideoRunning, runBatch]);
  const handleRunAutoZoneImages = useCallback(async () => {
    if (isAutoImageRunning) return;
    const nodes = stripRuntime(nodesRef.current);
    const wanted = new Set(
      nodes
        .filter((n) => isAutoWorkflowNode(n) && ['image_gen', 'asset'].includes(n.data.kind))
        .map((n) => n.id)
    );
    const plan = computeCanvasDagPlan(nodes, toFlowEdges(edgesRef.current));
    if (plan.hasCycle) {
      pushToast('error', '参考图相互依赖，请先断开循环连线。');
      return;
    }
    const layers = plan.layers.map((layer) => layer.filter((id) => wanted.has(id)));
    stopAutoImageRef.current = false;
    setIsAutoImageRunning(true);
    try {
      await runBatch(layers, stopAutoImageRef);
    } finally {
      setIsAutoImageRunning(false);
    }
  }, [isAutoImageRunning, runBatch, pushToast]);

  // 全局键盘快捷键：严格仅在画布激活态响应（杜绝后台常驻保活画布跨页误删节点！）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
      if (activeTabRef.current !== 'canvas') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isEditing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);

      if (e.key === 'Escape') {
        setLightbox(null);
        setSpawnMenu(null);
        setShowHelpMenu(false);
        setShowAppMenu(false);
        setShowBoardMenu(false);
        setShowBoardList(false);
        setShowExportMenu(false);
        setShowZoomMenu(false);
        return;
      }
      if (isEditing) {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.key.toLowerCase() === 'f' &&
          (e.target as Element)?.hasAttribute('data-node-filter')
        ) {
          e.preventDefault();
          (e.target as HTMLInputElement).select();
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((mod && key === 'y') || (mod && e.shiftKey && key === 'z')) {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === 'd' && selectedNodeId) {
        e.preventDefault();
        quickActionRef.current(selectedNodeId, 'duplicate');
      } else if (mod && key === 'f') {
        e.preventDefault();
        setLeftTab('nodes');
        const finder = document.querySelector<HTMLInputElement>('.zs-board [data-node-filter]');
        finder?.focus();
        finder?.select();
      } else if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        reactFlow.zoomIn({ duration: 160 });
      } else if (mod && e.key === '-') {
        e.preventDefault();
        reactFlow.zoomOut({ duration: 160 });
      } else if (mod && key === '0') {
        e.preventDefault();
        reactFlow.fitView({ padding: 0.25, duration: 240 });
      } else if (e.altKey && e.shiftKey && key === 'f') {
        e.preventDefault();
        handleAutoLayout();
      } else if (!mod && !e.altKey && key === 'v') {
        setPanMode('select');
      } else if (!mod && !e.altKey && key === 'h') {
        setPanMode('hand');
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const selectedNodeIds = new Set(nodesRef.current.filter((n) => n.selected).map((n) => n.id));
        const selectedEdgeIds = new Set(edgesRef.current.filter((ed) => ed.selected).map((ed) => ed.id));
        // 仅当既没有框选/点选连线，也没有 React Flow 选中节点时，才回退删除单选激活节点，杜绝框选删连线时误删节点
        if (selectedNodeIds.size === 0 && selectedEdgeIds.size === 0 && selectedNodeId) {
          selectedNodeIds.add(selectedNodeId);
        }

        if (selectedNodeIds.size > 0 || selectedEdgeIds.size > 0) {
          e.preventDefault();
          const nextN = nodesRef.current.filter((n) => !selectedNodeIds.has(n.id));
          const nextE = edgesRef.current.filter(
            (ed) =>
              !selectedEdgeIds.has(ed.id) &&
              !selectedNodeIds.has(ed.source) &&
              !selectedNodeIds.has(ed.target)
          );
          marqueeProtectedEdgesRef.current = null;
          setNodes(nextN);
          setEdges(nextE);
          if (selectedNodeId && selectedNodeIds.has(selectedNodeId)) setSelectedNodeId(null);
          commitChange(nextN, nextE, true);
          if (selectedNodeIds.size === 0 && selectedEdgeIds.size > 0) {
            pushToast('info', `已断开 ${selectedEdgeIds.size} 条连线（Ctrl+Z 可撤销）`);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitChange, handleAutoLayout, handleRedo, handleUndo, pushToast, reactFlow, selectedNodeId]);

  // 3D 导演台双向 postMessage 监听
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as {
        channel?: string;
        type?: string;
        src?: string;
        prompt?: string;
        scene?: unknown;
        kind?: string;
        brief?: { prompt?: string; scene?: unknown; title?: string };
        message?: string;
      };
      if (!msg || msg.channel !== 'zy-director-v2') return;

      if (msg.type === 'ready') {
        setDirectorModal((prev) => {
          if (!prev.open) return prev;
          const target = prev.targetNodeId ? nodesRef.current.find((n) => n.id === prev.targetNodeId) : null;
          directorIframeRef.current?.contentWindow?.postMessage(
            {
              channel: 'zy-director-v2',
              type: 'open',
              scene: target?.data.directorScene ?? null,
            },
            '*'
          );
          return { ...prev, ready: true };
        });
        return;
      }

      if (msg.type === 'preview' && msg.src) {
        const targetId =
          directorModal.targetNodeId ||
          selectedNodeId ||
          nodesRef.current.find((n) => n.data.kind === 'image_gen' || n.data.kind === 'video_gen')?.id;

        if (targetId) {
          const target = nodesRef.current.find((n) => n.id === targetId);
          const nextRefs = [...(target?.data.refImages ?? []), msg.src].slice(-6);
          patchNodeRef.current(targetId, {
            refImages: nextRefs,
            previewImageUrl: msg.src,
            directorScene: msg.scene ?? target?.data.directorScene,
            ...(msg.prompt && !target?.data.prompt ? { prompt: msg.prompt } : {}),
          });
          setSelectedNodeId(targetId);
          pushToast('success', '已将 3D 导演台渲染预览图写入节点参考素材');
        } else {
          const newId = `dir_img_${Date.now().toString(36)}`;
          const newNode: CanvasFlowNode = {
            id: newId,
            type: 'studioNode',
            position: { x: 240, y: 120 },
            data: {
              kind: 'image_gen',
              title: '3D 导演台分镜图',
              prompt: msg.prompt || '基于 3D 导演台机位与站位生成画面',
              status: 'done',
              aspectRatio: projectRatio,
              refImages: [msg.src],
              previewImageUrl: msg.src,
              directorScene: msg.scene,
            },
          };
          const nextN = [...nodesRef.current, ...attachRuntime([newNode])];
          setNodes(nextN);
          setSelectedNodeId(newId);
          commitChange(nextN, edgesRef.current, true);
          pushToast('success', '已从 3D 导演台新建图片节点');
        }
        return;
      }

      if (msg.type === 'workflow') {
        const isVid = msg.kind === 'video';
        const newId = `dir_wf_${Date.now().toString(36)}`;
        const newNode: CanvasFlowNode = {
          id: newId,
          type: 'studioNode',
          position: { x: 200 + nodesRef.current.length * 40, y: 120 },
          data: {
            kind: isVid ? 'video_gen' : 'image_gen',
            title: msg.brief?.title || (isVid ? '导演台视频节点' : '导演台图片节点'),
            prompt: msg.brief?.prompt || '',
            status: 'idle',
            aspectRatio: projectRatio,
            durationSec: isVid ? 5 : undefined,
            refImages: msg.src ? [msg.src] : [],
            previewImageUrl: msg.src,
            directorScene: msg.brief?.scene,
          },
        };
        const nextN = [...nodesRef.current, ...attachRuntime([newNode])];
        setNodes(nextN);
        setSelectedNodeId(newId);
        commitChange(nextN, edgesRef.current, true);
        setDirectorModal({ open: false, targetNodeId: null, ready: false });
        pushToast('success', `已将 3D 导演台${isVid ? '视频' : '图片'}回传画布`);
        return;
      }

      if (msg.type === 'save') {
        if (directorModal.targetNodeId && msg.scene) {
          patchNodeRef.current(directorModal.targetNodeId, { directorScene: msg.scene });
        }
        setDirectorModal({ open: false, targetNodeId: null, ready: false });
        pushToast('success', '已保存 3D 导演台场景并返回画布');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [attachRuntime, commitChange, directorModal.targetNodeId, pushToast, selectedNodeId]);

  const onNodesChange: OnNodesChange<RFNode> = useCallback(
    (changes) => {
      const posChanges = changes.getByType('position');
      const draggingChanges = posChanges.filter((c) => c.dragging && c.position);
      const endedDrag = posChanges.some((c) => c.dragging === false);

      let nextGuides: SnapGuideLine[] = [];
      let snappedOverride: { id: string; x: number; y: number } | null = null;

      if (draggingChanges.length === 1 && snapEnabledRef.current && !altKeyDownRef.current) {
        const dc = draggingChanges[0];
        const curNode = nodesRef.current.find((n) => n.id === dc.id);
        if (curNode && dc.position) {
          const res = computeSmartSnap(curNode, dc.position, nodesRef.current, zoomRef.current, {
            screenThresholdPx: 7,
          });
          nextGuides = res.guides;
          if (res.didSnapX || res.didSnapY) {
            snappedOverride = { id: dc.id, x: res.snappedX, y: res.snappedY };
          }
        }
      }

      if (endedDrag || (posChanges.length > 0 && draggingChanges.length === 0)) {
        setSnapGuides([]);
      } else if (draggingChanges.length > 0) {
        setSnapGuides(nextGuides);
      }

      // 仅实质变更（拖拽结束 / 增删替换节点，过滤点选 select 与尺寸测量 dimensions）才写盘，杜绝选中狂刷写盘
      const hasPersistableChange =
        endedDrag ||
        changes.getByType('remove').length > 0 ||
        changes.getByType('add').length > 0 ||
        changes.getByType('replace').length > 0;
      let next = changes.applyTo(nodesRef.current);
      if (snappedOverride) {
        next = next.map((n) =>
          n.id === snappedOverride!.id
            ? { ...n, position: { x: snappedOverride!.x, y: snappedOverride!.y } }
            : n
        );
      }
      nodesRef.current = next;
      setNodes(next);

      if (endedDrag) {
        pushHistory(stripRuntime(next), toFlowEdges(edgesRef.current));
      }
      if (activeProjectName && (hasPersistableChange || endedDrag)) {
        schedulePersist(activeProjectName, stripRuntime(next), toFlowEdges(edgesRef.current));
      }
    },
    [activeProjectName, pushHistory, schedulePersist]
  );

  const handleMultiAlign = useCallback(
    (action: MultiAlignAction) => {
      const selectedIds = nodesRef.current.filter((n) => n.selected).map((n) => n.id);
      if (selectedIds.length < 2) return;
      const next = alignSelectedNodes(nodesRef.current, selectedIds, action);
      setNodes(next);
      commitChange(next, edgesRef.current, true);
    },
    [commitChange]
  );

  const checkConnectionValid = useCallback((sourceId: string, targetId: string) => {
    const src = nodesRef.current.find((n) => n.id === sourceId);
    const tgt = nodesRef.current.find((n) => n.id === targetId);
    const cleanSrc = src ? stripRuntime([src])[0] : undefined;
    const cleanTgt = tgt ? stripRuntime([tgt])[0] : undefined;
    return validateCanvasConnection(cleanSrc, cleanTgt, toFlowEdges(edgesRef.current));
  }, []);

  const onEdgesChange: OnEdgesChange<RFEdge> = useCallback(
    (changes) => {
      const hasPersistableChange =
        changes.getByType('remove').length > 0 ||
        changes.getByType('add').length > 0 ||
        changes.getByType('replace').length > 0;
      let next = changes.applyTo(edgesRef.current);
      const protectedSet = marqueeProtectedEdgesRef.current;
      if (protectedSet && protectedSet.size > 0) {
        next = next.map((ed) => (protectedSet.has(ed.id) ? { ...ed, selected: true } : ed));
      }
      edgesRef.current = next;
      setEdges(next);
      if (activeProjectName && hasPersistableChange) {
        schedulePersist(activeProjectName, stripRuntime(nodesRef.current), toFlowEdges(next));
      }
    },
    [activeProjectName, schedulePersist]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      connectCompletedRef.current = true;
      setActiveConnectDrag(null);
      if (!connection.source || !connection.target) return;
      const check = checkConnectionValid(connection.source, connection.target);
      if (!check.valid) {
        if (check.reason && check.reason !== '这两个节点已经连接过了') {
          pushToast('error', check.reason);
        }
        return;
      }
      setEdges((eds) => {
        const next = addEdge(
          styleEdge({
            id: `e_${connection.source}_${connection.target}_${Date.now().toString(36)}`,
            source: connection.source,
            target: connection.target,
          }),
          eds
        );
        commitChange(nodesRef.current, next, true);
        return next;
      });
    },
    [checkConnectionValid, commitChange, pushToast]
  );

  // LibTV 招牌交互：拖线靠近合法节点触发 3D 倾斜+边缘激光追光，非法节点红框提示禁连；松手在空白处弹出「引用该节点生成」
  const onConnectStart = useCallback(
    (_e: MouseEvent | TouchEvent, params: OnConnectStartParams) => {
      connectSourceRef.current = params.nodeId;
      const fromHandleType = params.handleType === 'target' ? 'target' : 'source';
      connectHandleTypeRef.current = fromHandleType;
      connectCompletedRef.current = false;
      const srcId = params.nodeId ?? null;
      setActiveConnectDrag(srcId, (hitNodeId) => {
        if (!srcId) return { valid: false, reason: '无效起点' };
        const edgeSource = fromHandleType === 'target' ? hitNodeId : srcId;
        const edgeTarget = fromHandleType === 'target' ? srcId : hitNodeId;
        return checkConnectionValid(edgeSource, edgeTarget);
      });
    },
    [checkConnectionValid]
  );

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent) => {
      const srcId = connectSourceRef.current;
      const fromHandleType = connectHandleTypeRef.current;
      connectSourceRef.current = null;
      setActiveConnectDrag(null);
      if (!srcId || connectCompletedRef.current) return;

      const targetEl = event.target as HTMLElement | null;
      if (targetEl?.closest('.react-flow__handle')) return;

      const clientX = 'changedTouches' in event ? event.changedTouches[0].clientX : event.clientX;
      const clientY = 'changedTouches' in event ? event.changedTouches[0].clientY : event.clientY;

      // 优先检测是否松手在了某个目标节点的任意位置上（含 8px 边缘容差）
      const domNodeId = targetEl?.closest('.react-flow__node')?.getAttribute('data-id') || null;
      const hitNodeId =
        findConnectDropTargetNodeId(clientX, clientY, srcId) ||
        (domNodeId && domNodeId !== srcId ? domNodeId : null);

      if (hitNodeId) {
        const edgeSource = fromHandleType === 'target' ? hitNodeId : srcId;
        const edgeTarget = fromHandleType === 'target' ? srcId : hitNodeId;
        const check = checkConnectionValid(edgeSource, edgeTarget);
        if (!check.valid) {
          if (check.reason && check.reason !== '这两个节点已经连过了') {
            pushToast('error', check.reason);
          }
          setSpawnMenu(null);
          return;
        }
        setEdges((eds) => {
          const next = addEdge(
            styleEdge({
              id: `e_${edgeSource}_${edgeTarget}_${Date.now().toString(36)}`,
              source: edgeSource,
              target: edgeTarget,
            }),
            eds
          );
          commitChange(nodesRef.current, next, true);
          return next;
        });
        setSelectedNodeId(edgeTarget);
        setSpawnMenu(null);
        return;
      }

      // 松手在节点自身身上或从左侧输入桩拖向空地，不误弹「引用该节点生成」菜单
      if (domNodeId === srcId || fromHandleType === 'target') return;

      // 松手在真正的画布空白处，弹出「引用该节点生成」菜单并保持虚线连接
      const handleScreen = getNodeRightHandleScreen(srcId);
      setSpawnMenu({
        screenX: clientX,
        screenY: clientY - 26,
        flowPos: reactFlow.screenToFlowPosition({ x: clientX, y: clientY }),
        sourceNodeId: srcId,
        sourceHandleScreen: handleScreen,
      });
    },
    [checkConnectionValid, commitChange, getNodeRightHandleScreen, pushToast, reactFlow]
  );

  const createNodeAt = (
    kind: CanvasNodeKind,
    pos?: { x: number; y: number },
    customData?: Partial<CanvasNodeData>,
    sourceNodeId?: string
  ) => {
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }
    const meta = NODE_KIND_META[kind];
    const countOfKind = nodesRef.current.filter((n) => n.data.kind === kind).length + 1;
    const id = `n_${kind}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const srcNode = sourceNodeId ? nodesRef.current.find((n) => n.id === sourceNodeId) : null;
    const inheritedImg = srcNode?.data.previewImageUrl || srcNode?.data.refImages?.[0];

    const inAutoBoard = activeBoardIdRef.current === AUTO_WORKFLOW_BOARD_ID;
    const node: CanvasFlowNode = {
      id,
      type: 'studioNode',
      position: pos ?? { x: 0, y: 0 },
      data: {
        kind,
        title: `${meta.label} ${countOfKind}`,
        prompt: '',
        status: 'idle',
        aspectRatio: projects.find((p) => p.name === activeProjectName)?.meta.aspectRatio || '9:16',
        clarity: kind === 'video_gen' ? '720P' : '2K',
        videoMode: kind === 'video_gen' ? 'omni_ref' : undefined,
        durationSec: kind === 'video_gen' ? 5 : undefined,
        generateAudio: kind === 'video_gen' ? true : undefined,
        generateCount: 1,
        audioDuration: undefined,
        zone: customData?.zone ?? (inAutoBoard ? 'auto_workflow' : 'manual'),
        ...(inheritedImg && kind === 'image_gen' ? { refImages: [inheritedImg] } : {}),
        ...customData,
      },
    };

    const plate = canvasStageRef.current;
    const rect = plate?.getBoundingClientRect();
    const reserved =
      rect &&
      !plate?.parentElement?.querySelector('.zi-inspector') &&
      !agentOpen &&
      ['asset', 'image_gen', 'video_gen', 'audio_voice', 'media'].includes(kind)
        ? Math.min(380, rect.width * 0.34)
        : 0;
    const center = rect
      ? reactFlow.screenToFlowPosition({
          x: rect.left + (rect.width - reserved) / 2,
          y: rect.top + rect.height / 2 + 12,
        })
      : { x: 300, y: 270 };
    node.position = placeOnBoard(
      nodesRef.current,
      node,
      center,
      sourceNodeId || (!pos && !customData?.isImportedMedia ? selectedNodeId || undefined : undefined),
      pos
    );
    const nextN = [
      ...nodesRef.current.map((n) => (n.selected ? { ...n, selected: false } : n)),
      ...attachRuntime([node]).map((n) => ({ ...n, selected: true })),
    ];
    let nextE = edgesRef.current;
    if (sourceNodeId) {
      nextE = [
        ...nextE,
        styleEdge({
          id: `e_${sourceNodeId}_${id}`,
          source: sourceNodeId,
          target: id,
        }),
      ];
    }
    nodesRef.current = nextN;
    edgesRef.current = nextE;
    setNodes(nextN);
    setEdges(nextE);
    setSelectedNodeId(id);
    setSpawnMenu(null);
    setLeftTab('none');
    commitChange(nextN, nextE, true);
  };

  const handleRunGraph = async () => {
    if (!activeProjectName || nodesRef.current.length === 0 || isGraphRunning) return;
    const cn = stripRuntime(nodesRef.current);
    const ce = toFlowEdges(edgesRef.current);
    const plan = computeCanvasDagPlan(cn, ce);
    if (plan.hasCycle) {
      pushToast('error', '画布存在循环连线，请先断开闭环');
      return;
    }

    stopRunRef.current = false;
    setIsGraphRunning(true);
    try {
      await runBatch(plan.layers, stopRunRef);
    } finally {
      setIsGraphRunning(false);
    }
  };

  const handleLoadExample = () => {
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }
    if (activeBoardIdRef.current === AUTO_WORKFLOW_BOARD_ID || nodesRef.current.length) handleAddBoard();
    const ex = buildZhiyingExampleGraph();
    const nextN = attachRuntime(ex.nodes);
    const nextE = ex.edges.map(styleEdge);
    setNodes(nextN);
    setEdges(nextE);
    setActiveTutorial(null);
    setLeftTab('none');
    setShowHelpMenu(false);
    commitChange(nextN, nextE, true);
    setTimeout(() => reactFlow.fitView({ padding: 0.25, duration: 280 }), 80);
    pushToast('success', '已打开教学示例：雨夜霓虹街头喝茶的熊猫');
  };

  const handleStartTutorial = (tut: PresetTutorial) => {
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }
    setLeftTab('none');
    setShowHelpMenu(false);
    if (activeBoardIdRef.current === AUTO_WORKFLOW_BOARD_ID || nodesRef.current.length) handleAddBoard();
    const firstHighlight = tut.steps[0]?.nodeId ?? null;
    const nextN = attachRuntime(tut.nodes, firstHighlight);
    const nextE = tut.edges.map(styleEdge);
    setNodes(nextN);
    setEdges(nextE);
    setActiveTutorial({ tutorial: tut, stepIdx: 0 });
    commitChange(nextN, nextE, true);
    setTimeout(() => reactFlow.fitView({ padding: 0.25, duration: 280 }), 80);
    pushToast('success', `已开启互动教程：${tut.name}`);
  };

  const importLocalMediaFiles = async (files: File[], baseFlowPos?: { x: number; y: number }) => {
    const valid = files
      .map((file) => ({ file, kind: detectMediaFileKind(file) }))
      .filter((item): item is { file: File; kind: 'image' | 'video' | 'audio' } => item.kind !== null);

    if (valid.length === 0) {
      pushToast('error', '暂不支持该文件格式，支持拖入图片 / MP4·MOV 视频 / MP3·WAV 音频');
      return;
    }
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }

    const project = activeProjectName,
      board = activeBoardIdRef.current;
    const here = () =>
      useStudioStore.getState().activeProjectName === project && activeBoardIdRef.current === board;
    let imported = 0;
    for (const { file, kind } of valid) {
      if (!here()) break;
      try {
        const cap = kind === 'image' ? 20 : kind === 'audio' ? 100 : 500;
        if (file.size > cap * 1024 * 1024) throw Error('文件超过 ' + cap + ' MB');
        const pos = baseFlowPos
          ? {
              x: Math.round(baseFlowPos.x + (imported % 4) * 340),
              y: Math.round(baseFlowPos.y + Math.floor(imported / 4) * 360),
            }
          : undefined;
        const saved = await importFile(project, file);
        const data: Partial<CanvasNodeData> = {
          title: file.name.replace(/\.[^.]+$/, '') || '导入素材',
          mediaRel: saved.rel,
          isImportedMedia: true,
          status: 'done',
        };
        if (kind === 'image') {
          const sz = await measureDataUrlSize(saved.url);
          if (here())
            createNodeAt('media', pos, {
              ...data,
              previewImageUrl: saved.url,
              mediaWidth: sz?.width,
              mediaHeight: sz?.height,
              resolutionLabel: sz ? sz.width + ' × ' + sz.height : undefined,
            });
        } else if (kind === 'video') {
          const info = await inspectLocalVideoFile(file);
          URL.revokeObjectURL(info.videoUrl);
          if (here())
            createNodeAt('video_gen', pos, {
              ...data,
              previewVideoUrl: saved.url,
              previewImageUrl: info.posterUrl,
              mediaWidth: info.width,
              mediaHeight: info.height,
              aspectRatio: info.aspectRatio,
              durationSec: info.durationSec,
              resolutionLabel: info.width && info.height ? info.width + ' × ' + info.height : undefined,
            });
        } else {
          const info = await inspectLocalAudioFile(file);
          URL.revokeObjectURL(info.audioUrl);
          if (here())
            createNodeAt('audio_voice', pos, {
              ...data,
              previewAudioUrl: saved.url,
              durationSec: info.durationSec,
              audioDuration: info.audioDuration,
            });
        }
        if (here()) imported++;
      } catch (e) {
        pushToast('error', file.name + ' 未导入。' + (e instanceof Error ? e.message : '请重试'));
      }
    }
    if (!here()) pushToast('info', '画布已切换，已停止继续导入。');
    else if (imported) pushToast('success', '已将 ' + imported + ' 份素材保存到项目并加入画布');
  };

  const handleUploadMediaFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    importLocalMediaFiles(files);
  };

  const handleImportJsonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        if (nodesRef.current.length > 0) {
          const ok = await studioConfirm({
            title: '导入工作流并替换当前画布？',
            message: '当前画布已有节点，继续导入将替换为新工作流（可按 Ctrl+Z 撤销恢复）。',
            confirmText: '确认导入',
          });
          if (!ok) return;
        }
        const imported = parseImportedCanvasJson(String(reader.result || ''));
        const curZone = activeBoardIdRef.current === AUTO_WORKFLOW_BOARD_ID ? 'auto_workflow' : 'manual';
        const normalizedNodes = imported.nodes.map((n) => ({
          ...n,
          data: { ...detachedCopy(n.data), zone: curZone as 'auto_workflow' | 'manual' },
        }));
        const nextN = attachRuntime(normalizedNodes);
        const nextE = imported.edges.map(styleEdge);
        setNodes(nextN);
        setEdges(nextE);
        commitChange(nextN, nextE, true);
        setTimeout(() => reactFlow.fitView({ padding: 0.24, duration: 280 }), 80);
        pushToast('success', imported.summary);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : '导入 JSON 失败');
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleExportJson = () => {
    setShowExportMenu(false);
    const cn = stripRuntime(nodesRef.current);
    const ce = toFlowEdges(edgesRef.current);
    const fullBoards = boardsRef.current.map((b) =>
      b.id === activeBoardIdRef.current ? { ...b, nodes: cn, edges: ce } : b
    );
    const payload = {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      project: activeProjectName || '未命名画布',
      activeBoardId: activeBoardIdRef.current,
      nodes: cn,
      edges: ce,
      boards: fullBoards,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProjectName || '智影画布'}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast('success', '已导出完整双画布 JSON');
  };

  const handleExportPng = () => {
    setShowExportMenu(false);
    const cn = stripRuntime(nodesRef.current);
    if (cn.length === 0) {
      pushToast('error', '画布暂无节点可导出');
      return;
    }
    const cards = cn.map((n, i) => ({ ...n, measured: nodesRef.current[i]?.measured }));
    showPrint({
      cards,
      edges: toFlowEdges(edgesRef.current),
      name: activeProjectName || '智影画布',
      board: activeBoard?.name || '画布',
      ratio: projectRatio,
    });
  };

  const handleSyncDocs = async () => {
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }
    const boardId = activeBoardIdRef.current;
    if (!(await flushPendingSaveNow())) {
      pushToast('error', '画布尚未保存，已暂停同步。请检查项目文件夹后重试。');
      return;
    }
    if (activeProjectRef.current !== activeProjectName || boardId !== activeBoardIdRef.current) return;
    const res = await window.studio.canvas.syncFromDocs(activeProjectName);
    if (activeProjectRef.current !== activeProjectName || boardId !== activeBoardIdRef.current) return;
    if (!res.ok || !res.data) {
      pushToast('error', res.error || '同步失败，已保留原画布。');
      return;
    }
    if (res.ok && res.data) {
      hydrateDoc(res.data, activeProjectName, true, AUTO_WORKFLOW_BOARD_ID);
      refreshProjects();
      setLeftTab('none');
      setTimeout(() => reactFlow.fitView({ padding: 0.24, duration: 280 }), 80);
      pushToast('success', `已同步至「分镜画布」（共 ${res.data.nodes.length} 个节点，自由画布不受影响）`);
    }
  };

  const resolveDifferences = () => {
    if (!activeProjectName || !activeBoardId) return;
    const rows = reviewRows(nodesRef.current);
    if (rows.length) setReview({ project: activeProjectName, board: activeBoardId, rows });
  };
  useEffect(() => {
    setReview(null);
  }, [activeProjectName, activeBoardId, activeTab]);
  const applyReview = (decisions: (Side | undefined)[]) => {
    if (!review || activeProjectRef.current !== review.project || activeBoardIdRef.current !== review.board) {
      setReview(null);
      return;
    }
    const current = nodesRef.current;
    const safeNodes = stripRuntime(current);
    const pureEdges = toFlowEdges(edgesRef.current);
    const patches = reviewChanges(current, review.rows, decisions, (id) =>
      getPureDownstreamIds(safeNodes, pureEdges, id)
    );
    if (!patches) {
      setReview(null);
      pushToast('info', '画布内容已变动，请再次核对。刚才的选择未写入。');
      return;
    }
    const history = historyByBoardRef.current.get(review.board);
    if (history) history.stack[history.idx] = { nodes: safeNodes, edges: pureEdges };
    else pushHistory(safeNodes, pureEdges, review.board, true);
    const updated = current.map((n) =>
      patches.has(n.id) ? { ...n, data: { ...n.data, ...patches.get(n.id) } } : n
    );
    nodesRef.current = updated;
    setNodes(updated);
    commitChange(updated, edgesRef.current, true);
    setReview(null);
    pushToast('success', '已核对 ' + review.rows.length + ' 项差异，可用 Ctrl + Z 撤销。');
  };
  const handleApplyTemplate = (tpl: CanvasTemplate) => {
    if (!activeProjectName) {
      launchStudio('canvas');
      return;
    }
    const stamp = Date.now().toString(36);
    const idMap = new Map<string, string>();
    const offsetY = nodesRef.current.length > 0 ? 440 : 60;
    const curZone = activeBoardIdRef.current === AUTO_WORKFLOW_BOARD_ID ? 'auto_workflow' : 'manual';
    tpl.nodes.forEach((n) => idMap.set(n.id, n.id + '_' + stamp));
    const clonedN: CanvasFlowNode[] = tpl.nodes.map((n) => {
      const nid = `${n.id}_${stamp}`;
      idMap.set(n.id, nid);
      return {
        ...n,
        id: nid,
        position: { x: n.position.x, y: n.position.y + offsetY },
        data: { ...detachedCopy(n.data, idMap), zone: curZone as 'auto_workflow' | 'manual' },
      };
    });
    const clonedE: CanvasFlowEdge[] = tpl.edges.map((e, i) => ({
      ...e,
      id: `e_${stamp}_${i}`,
      source: idMap.get(e.source) || e.source,
      target: idMap.get(e.target) || e.target,
    }));
    const nextN = [...nodesRef.current, ...attachRuntime(clonedN)];
    const nextE = [...edgesRef.current, ...clonedE.map(styleEdge)];
    setNodes(nextN);
    setEdges(nextE);
    setLeftTab('none');
    commitChange(nextN, nextE, true);
    setTimeout(() => reactFlow.fitView({ padding: 0.24, duration: 280 }), 80);
    pushToast('success', `已套用模板「${tpl.name}」`);
  };

  const handleSaveTemplate = async () => {
    const cn = stripRuntime(nodesRef.current);
    if (cn.length === 0) return;
    const name = await studioPrompt({
      title: '将当前画布保存为个人模板',
      message: '保存后可在素材广场/模板库随时一键套用：',
      defaultValue: `${activeProjectName || '我的'}画布模板`,
      placeholder: '请输入模板名称',
      confirmText: '保存模板',
    });
    if (!name?.trim()) return;
    const r = await window.studio.canvas.saveTemplate({
      name: name.trim(),
      nodes: cn,
      edges: toFlowEdges(edgesRef.current),
    });
    if (r.ok && r.data) {
      setTemplates(r.data);
      pushToast('success', '已保存到工作流模板库');
    }
  };

  const applyPlan = (plan: CanvasAgentGraphResult) => {
    const board = activeBoardIdRef.current;
    if (
      plan.board !== board ||
      !activeProjectName ||
      activeProjectName !== loadedProjectRef.current ||
      activeProjectName !== activeProjectRef.current
    )
      return;
    try {
      const added = planPosition(
        plan,
        stripRuntime(nodesRef.current),
        board === AUTO_WORKFLOW_BOARD_ID ? 'auto_workflow' : 'manual'
      );
      const nextNodes = [
        ...nodesRef.current.map((n) => (n.selected ? { ...n, selected: false } : n)),
        ...attachRuntime(added),
      ];
      const nextEdges = [...edgesRef.current, ...plan.edges.map(styleEdge)];
      nodesRef.current = nextNodes;
      edgesRef.current = nextEdges;
      setSelectedNodeId(null);
      setNodes(nextNodes);
      setEdges(nextEdges);
      commitChange(nextNodes, nextEdges, true);
      setTimeout(() => {
        if (activeProjectRef.current === activeProjectName && activeBoardIdRef.current === board)
          void reactFlow.fitView({
            nodes: added.map((n) => ({ id: n.id })),
            padding: 0.22,
            duration: 240,
            maxZoom: 1,
          });
      }, 120);
      pushToast('success', '已添加 ' + added.length + ' 个节点。可用 Ctrl + Z 整组撤销。');
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : '方案未能添加。');
    }
  };

  const focusNode = (nodeId: string) => {
    const nd = nodesRef.current.find((n) => n.id === nodeId);
    if (!nd) return;
    setSelectedNodeId(nodeId);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (activeTabRef.current !== 'canvas' || activeProjectRef.current !== activeProjectName) return;
        const target = reactFlow.getNode(nodeId);
        if (!target) return;
        const width = target.measured?.width || 260,
          height = target.measured?.height || 240;
        const base = canvasStageRef.current;
        const z = base
          ? Math.min(1.12, (base.clientHeight - 180) / height, (base.clientWidth - 100) / width)
          : 0.95;
        reactFlow.setCenter(target.position.x + width / 2, target.position.y + height / 2, {
          zoom: Math.max(0.25, z),
          duration: 240,
        });
      })
    );
  };

  // A preview jump belongs to one project. Restore the saved board first so viewport hydration cannot override it.
  useEffect(() => {
    if (activeTab !== 'canvas' || !activeProjectName || loadedProjectRef.current !== activeProjectName)
      return;
    let target: { name: string; time: number; node: string } | undefined;
    try {
      target = JSON.parse(sessionStorage.getItem('zs.reveal') || 'null');
    } catch {
      return;
    }
    if (!target) return;
    if (target.name !== activeProjectName || Date.now() - target.time > 30000) {
      sessionStorage.removeItem('zs.reveal');
      return;
    }
    const { node } = target;
    const board = boardsRef.current.find((b) => b.nodes.some((n) => n.id === node));
    if (!nodesRef.current.some((n) => n.id === node) && board && board.id !== activeBoardIdRef.current) {
      switchBoard(board.id);
      return;
    }
    let frame = 0;
    let attempts = 0;
    function check() {
      attempts++;
      if (activeTabRef.current !== 'canvas' || activeProjectName !== activeProjectRef.current) return;
      const current = activeBoardIdRef.current;
      if (
        attempts < 5 ||
        (attempts < 80 &&
          (!nodesRef.current.some((n) => n.id === node) ||
            stageReady.current !== viewportStorageKey(activeProjectName!, current)))
      ) {
        frame = requestAnimationFrame(check);
        return;
      }
      sessionStorage.removeItem('zs.reveal');
      if (!nodesRef.current.some((n) => n.id === node)) {
        pushToast('info', '该分镜已移动，已打开当前画布。');
        return;
      }
      focusNode(node);
      setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === node })));
    }
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  }, [activeProjectName, activeTab, activeBoardId, boards.length, nodes.length]);

  const handleOpenEditorTool = () => {
    setLeftTab('none');
    const existing = nodesRef.current.find((n) => n.data.kind === 'editor');
    if (existing) {
      setSelectedNodeId(existing.id);
      return;
    }
    createNodeAt('editor', undefined, {
      title: '剪辑预览 1',
      timelineClips: [],
    });
  };

  const activeBoard = boards.find((b) => b.id === activeBoardId) ?? boards[0];
  const autoBoard = useMemo(() => boards.find((b) => isAutoWorkflowBoard(b)) ?? boards[0], [boards]);
  const manualBoards = useMemo(() => boards.filter((b) => !isAutoWorkflowBoard(b)), [boards]);
  const isCurrentAutoBoard = isAutoWorkflowBoard(activeBoard);
  const currentManualBoard = !isCurrentAutoBoard
    ? activeBoard
    : (manualBoards.find((b) => b.id === lastManualBoardIdRef.current) ?? manualBoards[0]);

  const allFlowNodes = useMemo(() => stripRuntime(nodes), [nodes]);
  // 严格物理隔离：仅在「分镜画布」画布渲染自动化区域底纹与总控条，自由画布 100% 零遮挡
  const autoZoneBounds = useMemo(
    () => (isCurrentAutoBoard ? computeAutoWorkflowZoneBounds(allFlowNodes) : null),
    [allFlowNodes, isCurrentAutoBoard]
  );
  const autoBoardSummary = useMemo(() => {
    const srcNodes = isCurrentAutoBoard ? allFlowNodes : (autoBoard?.nodes ?? []);
    const imgCount = srcNodes.filter(
      (n) => n.data.kind === 'image_gen' || n.data.kind === 'asset' || n.data.kind === 'media'
    ).length;
    const vidCount = srcNodes.filter((n) => n.data.kind === 'video_gen').length;
    return { total: srcNodes.length, imgCount, vidCount };
  }, [allFlowNodes, autoBoard, isCurrentAutoBoard]);
  const selectedFlowNode = useMemo(
    () => (selectedNodeId ? (allFlowNodes.find((n) => n.id === selectedNodeId) ?? null) : null),
    [allFlowNodes, selectedNodeId]
  );

  // 当前选中节点的全部上游连线及勾选「画布参考」资产（视频/图片/音频/文本，全部纳入预览与 @ 引用体系）
  const upstreamAssets = useMemo<UpstreamAssetRef[]>(() => {
    if (!selectedFlowNode) return [];
    const orderedSrcIds: string[] = [];
    const seen = new Set<string>();
    for (const e of edges) {
      if (e.target === selectedFlowNode.id && !seen.has(e.source)) {
        seen.add(e.source);
        orderedSrcIds.push(e.source);
      }
    }
    for (const refId of selectedFlowNode.data.refNodeIds || []) {
      if (refId && refId !== selectedFlowNode.id && !seen.has(refId)) {
        seen.add(refId);
        orderedSrcIds.push(refId);
      }
    }
    const byId = new Map(allFlowNodes.map((n) => [n.id, n]));
    let imgIdx = 0;
    let vidIdx = 0;
    let audIdx = 0;
    let txtIdx = 0;

    const list: UpstreamAssetRef[] = [];
    for (const srcId of orderedSrcIds) {
      const n = byId.get(srcId);
      if (!n) continue;
      const url = n.data.previewImageUrl || n.data.refImages?.[0];
      if (n.data.kind === 'video_gen') {
        vidIdx += 1;
        list.push({
          id: `up_${n.id}`,
          nodeId: n.id,
          mediaType: 'video',
          tagLabel: `视频 ${vidIdx}`,
          mentionToken: `@视频${vidIdx}`,
          title: n.data.title || `视频节点 ${vidIdx}`,
          url,
          duration: n.data.durationSec ? `0:${String(n.data.durationSec).padStart(2, '0')}` : '0:05',
        });
      } else if (n.data.kind === 'audio_voice') {
        audIdx += 1;
        list.push({
          id: `up_${n.id}`,
          nodeId: n.id,
          mediaType: 'audio',
          tagLabel: `音频 ${audIdx}`,
          mentionToken: `@音频${audIdx}`,
          title: n.data.title || `音频节点 ${audIdx}`,
          duration: n.data.audioDuration || '0:12',
        });
      } else if (
        n.data.kind === 'text' ||
        n.data.kind === 'script' ||
        n.data.kind === 'llm' ||
        n.data.kind === 'refine'
      ) {
        txtIdx += 1;
        list.push({
          id: `up_${n.id}`,
          nodeId: n.id,
          mediaType: 'text',
          tagLabel: `文本 ${txtIdx}`,
          mentionToken: `@文本${txtIdx}`,
          title: n.data.title || `文本 ${txtIdx}`,
        });
      } else {
        imgIdx += 1;
        list.push({
          id: `up_${n.id}`,
          nodeId: n.id,
          mediaType: 'image',
          tagLabel: `图片 ${imgIdx}`,
          mentionToken: `@图片${imgIdx}`,
          title: n.data.title || `图片节点 ${imgIdx}`,
          url,
        });
      }
    }
    return list;
  }, [selectedFlowNode, allFlowNodes, edges]);

  // 当前剪辑器已连接的素材轨道（或画布中可一键导入轨道的媒体节点）
  const editorTrackClips = useMemo(() => {
    if (!selectedFlowNode || selectedFlowNode.data.kind !== 'editor') return [];
    const connectedIds = new Set(edges.filter((e) => e.target === selectedFlowNode.id).map((e) => e.source));
    const manual = selectedFlowNode.data.timelineClips || [];
    if (selectedFlowNode.data.timelineEdited || manual.length) return manual;
    return [...connectedIds]
      .map((id) => allFlowNodes.find((n) => n.id === id))
      .filter((n): n is CanvasFlowNode => !!n && visualNode(n))
      .map(toClip);
  }, [allFlowNodes, edges, selectedFlowNode]);

  const [exportStep, showStep] = useState('');
  useEffect(() => window.studio.media.onDelivery(showStep), []);
  const handleDelivery = async (mode: 'movie' | 'package') => {
    setShowExportMenu(false);
    if (!activeProjectName || exportStep) return;
    if (mode === 'movie' && !(await ensureVideoTools())) return;
    if (useStudioStore.getState().activeProjectName !== activeProjectName) return;
    const current =
      selectedFlowNode?.data.kind === 'editor'
        ? selectedFlowNode
        : allFlowNodes.find((n) => n.data.kind === 'editor');
    const clips =
      current?.id === selectedFlowNode?.id && current ? editorTrackClips : current?.data.timelineClips;
    const board = boardsRef.current.find((b) => b.id === activeBoardIdRef.current);
    showStep('正在准备本地文件…');
    try {
      const res = await window.studio.media.deliver({
        project: activeProjectName,
        boardName: board?.name || '画布',
        mode,
        nodes: allFlowNodes,
        clips,
        outputSize: current?.data.outputSize,
        soundtrackId: current?.data.soundtrackId,
        soundtrackGain: current?.data.soundtrackGain,
        muted: current?.data.muted,
      });
      if (!res.ok || !res.data) {
        pushToast('error', res.error || '导出未完成');
        return;
      }
      const { dir, missing, count, duration, reviewEmbedded, reviewWarning } = res.data;
      const open = await studioConfirm({
        title:
          mode === 'movie'
            ? '已导出 MP4 粗剪'
            : missing.length
              ? '素材包已导出，仍有 ' + missing.length + ' 项待补'
              : '已导出剪辑素材包',
        message:
          (mode === 'movie'
            ? count +
              ' 个片段 · ' +
              duration.toFixed(2) +
              ' 秒 · ' +
              (current?.data.outputSize || 720) +
              'p\n' +
              (reviewWarning ||
                (reviewEmbedded
                  ? '发送「审片单.html」即可逐镜收意见，样片已内嵌。'
                  : '请将「审片单.html」和「粗剪.mp4」一起发送，放在同一文件夹打开。'))
            : count + ' 份素材，含镜头清单、备选素材和项目文档，供内部交接。') +
          (missing.length
            ? '\n待补　' + missing.slice(0, 6).join('、') + (missing.length > 6 ? ' 等' : '')
            : '') +
          '\n\n' +
          dir,
        confirmText: '打开文件夹',
        cancelText: '知道了',
      });
      if (open) await window.studio.system.openFolder(dir);
    } catch {
      pushToast('error', '导出暂时不可用，请重试。');
    } finally {
      showStep('');
    }
  };

  const runningCount = useMemo(() => nodes.filter((n) => n.data.status === 'running').length, [nodes]);
  const multiSelectedCount = useMemo(() => nodes.filter((n) => n.selected).length, [nodes]);
  const selectedVideoNodes = useMemo(
    () =>
      stripRuntime(
        nodes.filter(
          (n) =>
            n.selected &&
            n.data.kind === 'video_gen' &&
            !n.data.isImportedMedia &&
            !n.data.receipt &&
            !n.data.detached
        )
      ),
    [nodes]
  );
  const selectedVideoKey = useMemo(() => selectedVideoNodes.map((n) => n.id).join(','), [selectedVideoNodes]);
  const [batchVideoBarOpen, setBatchVideoBarOpen] = useState(true);
  useEffect(() => {
    if (selectedVideoNodes.length >= 2) {
      setBatchVideoBarOpen(true);
    }
  }, [selectedVideoKey, selectedVideoNodes.length]);

  const handleBatchPatchVideos = useCallback(
    (patch: Partial<CanvasNodeData>, summaryLabel: string) => {
      const targetIds = new Set(
        nodesRef.current
          .filter(
            (n) =>
              n.selected &&
              n.data.kind === 'video_gen' &&
              !n.data.isImportedMedia &&
              !n.data.receipt &&
              !n.data.detached
          )
          .map((n) => n.id)
      );
      if (targetIds.size === 0) return;

      const cn = stripRuntime(nodesRef.current);
      const ce = toFlowEdges(edgesRef.current);
      const downstream = new Set<string>();
      for (const tid of targetIds) {
        for (const dId of getPureDownstreamIds(cn, ce, tid)) {
          if (!targetIds.has(dId)) downstream.add(dId);
        }
      }

      const nextN = nodesRef.current.map((n) => {
        if (targetIds.has(n.id)) {
          const change = classifyChange(n.data, patch);
          return {
            ...n,
            data: { ...n.data, ...patch, ...(change.stale ? { status: 'stale' as const } : {}) },
          };
        }
        if (downstream.has(n.id) && n.data.status === 'done') {
          return { ...n, data: { ...n.data, status: 'stale' as const } };
        }
        return n;
      });

      setNodes(nextN);
      commitChange(nextN, edgesRef.current, true);
      pushToast('success', `已统一修改 ${targetIds.size} 个视频节点：${summaryLabel}`);
    },
    [commitChange, pushToast]
  );

  const handleBatchRunVideos = useCallback(
    async (videoNodeIds: string[]) => {
      await runBatch([videoNodeIds], { current: false }, false);
    },
    [runBatch]
  );

  const selectedEdgeCount = useMemo(() => edges.filter((e) => e.selected).length, [edges]);

  const handleDeleteSelectedEdges = useCallback(() => {
    const selectedIds = new Set(edgesRef.current.filter((e) => e.selected).map((e) => e.id));
    if (selectedIds.size === 0) return;
    marqueeProtectedEdgesRef.current = null;
    const nextE = edgesRef.current.filter((e) => !selectedIds.has(e.id));
    setEdges(nextE);
    commitChange(nodesRef.current, nextE, true);
    pushToast('info', `已断开 ${selectedIds.size} 条连线（Ctrl+Z 可撤销）`);
  }, [commitChange, pushToast]);

  const handleClearSelectedEdges = useCallback(() => {
    marqueeProtectedEdgesRef.current = null;
    setEdges((prev) => prev.map((e) => (e.selected ? { ...e, selected: false } : e)));
  }, []);

  // 框选多个节点时，通过 hideToolbar 自动关闭所有单节点的悬浮工具条，杜绝重叠乱弹
  const renderedNodes = useMemo(() => {
    const hide = multiSelectedCount > 1;
    if (!hide) return nodes;
    return nodes.map((n) => (n.data.hideToolbar ? n : { ...n, data: { ...n.data, hideToolbar: true } }));
  }, [nodes, multiSelectedCount]);

  const [hoverNode, setHoverNode] = useState<string | null>(null);
  const obstacleMap = useMemo(() => measureCards(nodes), [nodes]);
  const renderedEdges = useMemo(() => {
    const lit = new Set<string>();
    if (selectedNodeId) lit.add(selectedNodeId);
    for (const n of nodes) if (n.selected) lit.add(n.id);
    if (!lit.size && hoverNode && nodes.some((n) => n.id === hoverNode)) lit.add(hoverNode);
    const active = new Set(
      edges.filter((e) => e.selected || lit.has(e.source) || lit.has(e.target)).map((e) => e.id)
    );
    const order = new Map<string, number>();
    const fanOut = new Map<string, number>();
    for (const e of edges) fanOut.set(e.source, (fanOut.get(e.source) || 0) + 1);
    return edges.map((e) => {
      const index = order.get(e.source) || 0;
      order.set(e.source, index + 1);
      const slot = (index - (Math.min(7, fanOut.get(e.source) ?? 1) - 1) / 2) % 7;
      const on = active.has(e.id);
      return {
        ...e,
        type: 'flowGlow',
        zIndex: on ? 2 : 0,
        data: {
          ...(e.data || {}),
          active: on,
          quiet: active.size > 0,
          slot,
          animated: active.size <= 10,
          boxes: obstacleMap,
        },
        markerEnd: undefined,
      };
    });
  }, [edges, nodes, selectedNodeId, hoverNode, obstacleMap]);

  const handleBatchDuplicateSelected = () => {
    const selectedNodes = nodesRef.current.filter((n) => n.selected);
    if (selectedNodes.length === 0) return;
    const stamp = Date.now().toString(36);
    const idMap = new Map<string, string>();
    const cleanSelected = stripRuntime(selectedNodes);
    cleanSelected.forEach((n, i) => idMap.set(n.id, 'dup_' + stamp + '_' + i));
    const clonedNodes: CanvasFlowNode[] = cleanSelected.map((n, idx) => {
      const nid = `dup_${stamp}_${idx}`;
      idMap.set(n.id, nid);
      return {
        ...n,
        id: nid,
        position: { x: n.position.x + 60, y: n.position.y + 60 },
        data: { ...detachedCopy(n.data, idMap), title: `${n.data.title} - 副本` },
      };
    });
    const clonedEdges: RFEdge[] = edgesRef.current
      .filter((e) => idMap.has(e.source) && idMap.has(e.target))
      .map((e, idx) =>
        styleEdge({
          id: `e_dup_${stamp}_${idx}`,
          source: idMap.get(e.source)!,
          target: idMap.get(e.target)!,
          label: typeof e.label === 'string' ? e.label : undefined,
        })
      );
    const nextN = [
      ...nodesRef.current.map((n) => ({ ...n, selected: false })),
      ...attachRuntime(clonedNodes).map((n) => ({ ...n, selected: true })),
    ];
    const nextE = [...edgesRef.current, ...clonedEdges];
    setNodes(nextN);
    setEdges(nextE);
    commitChange(nextN, nextE, true);
    pushToast('success', `已复制 ${clonedNodes.length} 个节点与 ${clonedEdges.length} 条连线`);
  };

  const handleSendSelectedToAgent = () => {
    const sel = nodesRef.current.filter((n) => n.selected);
    if (sel.length === 0) return;
    const names = sel.map((n) => `「${n.data.title}」`).join('、');
    setAgentOpen(true);
    setPlanSeed({ ids: sel.map((n) => n.id), text: '参考「' + names + '」，帮我设计后续分镜和过渡镜头。' });
  };

  const handleSendSelectedToEditor = () => {
    const sel = stripRuntime(nodesRef.current.filter((n) => n.selected));
    if (sel.length === 0) return;
    const clips = sel.filter(visualNode).map(toClip);
    if (!clips.length) {
      pushToast('info', '选择带画面的图片或视频节点。');
      return;
    }
    const existing = nodesRef.current.find((n) => n.data.kind === 'editor');
    if (existing) {
      patchNodeRef.current(existing.id, { timelineClips: clips });
      focusNode(existing.id);
      pushToast('success', `已将 ${clips.length} 个选中节点送入剪辑器轨道`);
      return;
    }
    const maxRightX = Math.max(...sel.map((n) => n.position.x)) + 340;
    const avgY = Math.round(sel.reduce((s, n) => s + n.position.y, 0) / sel.length);
    createNodeAt(
      'editor',
      { x: maxRightX, y: avgY },
      {
        title: '剪辑预览 1',
        timelineClips: clips,
      }
    );
    pushToast('success', `已创建剪辑器并导入 ${clips.length} 个选中节点`);
  };

  const handleSaveSelectedAsTemplate = async () => {
    const selNodes = stripRuntime(nodesRef.current.filter((n) => n.selected));
    if (selNodes.length === 0) return;
    const idSet = new Set(selNodes.map((n) => n.id));
    const selEdges = toFlowEdges(edgesRef.current).filter((e) => idSet.has(e.source) && idSet.has(e.target));
    const name = await studioPrompt({
      title: '将选中节点组存为模板',
      message: `包含 ${selNodes.length} 个节点与 ${selEdges.length} 条连线：`,
      defaultValue: `精选节点组_${selNodes.length}节点`,
      placeholder: '请输入模板名称',
      confirmText: '保存模板',
    });
    if (!name?.trim()) return;
    const r = await window.studio.canvas.saveTemplate({
      name: name.trim(),
      nodes: selNodes,
      edges: selEdges,
    });
    if (r.ok && r.data) {
      setTemplates(r.data);
      pushToast('success', `已将选中的 ${selNodes.length} 个节点保存为模板`);
    }
  };
  const curTutorialStep = activeTutorial ? activeTutorial.tutorial.steps[activeTutorial.stepIdx] : null;

  const showNodeComposer =
    multiSelectedCount <= 1 &&
    selectedFlowNode &&
    !selectedFlowNode.data.isImportedMedia &&
    (selectedFlowNode.data.kind === 'video_gen' ||
      selectedFlowNode.data.kind === 'asset' ||
      selectedFlowNode.data.kind === 'image_gen' ||
      selectedFlowNode.data.kind === 'audio_voice');

  const catalog = useMemo(() => shotCatalog(allFlowNodes, toFlowEdges(edges)), [allFlowNodes, edges]);
  const chosen =
    selectedFlowNode && multiSelectedCount <= 1 ? catalog.items.get(selectedFlowNode.id) : undefined;
  const advancedOpen = Boolean(showNodeComposer && chosen && advancedId === chosen.node.id);
  const hasShots = Boolean(catalog.videos.length || catalog.images.length);
  const inspect = !!chosen && !advancedOpen && !agentOpen;
  function clearInspector() {
    setSelectedNodeId(null);
    setAdvancedId(null);
    setNodes((prev) => prev.map((n) => (n.selected ? { ...n, selected: false } : n)));
  }
  function jumpToNode(id: string) {
    setMonitor(null);
    setAdvancedId(null);
    setLeftTab('none');
    setAgentOpen(false);
    focusNode(id);
    setNodes((prev) => prev.map((n) => (n.selected === (n.id === id) ? n : { ...n, selected: n.id === id })));
  }
  const inspectorActions = {
    recover: (id: string) => void recoverMovie(id),
    close: clearInspector,
    reveal: jumpToNode,
    edit: (id: string, text: string) => patchNodeRef.current(id, { prompt: text }),
    compare: () => {
      setMonitor(null);
      setAdvancedId(null);
      resolveDifferences();
    },
    advanced: (id: string) => {
      setMonitor(null);
      setSelectedNodeId(id);
      setLeftTab('none');
      setAgentOpen(false);
      setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id === id })));
      setAdvancedId(id);
    },
  };
  const startMonitor = () => {
    if (!hasShots) return;
    setMonitor(chosen?.node.id || catalog.videos[0]?.node.id || catalog.images[0]?.node.id || '');
  };
  useEffect(() => {
    if (advancedId && advancedId !== selectedNodeId) setAdvancedId(null);
  }, [advancedId, selectedNodeId]);
  useEffect(() => {
    setAdvancedId(null);
    setMonitor(null);
  }, [activeProjectName, activeBoardId, activeTab]);
  useEffect(() => {
    if (activeTab !== 'canvas' || !inspect || !selectedNodeId || monitor !== null) return;
    // If opening the inspector covers a node, move the smallest possible distance.
    // Keep the user's zoom and leave a fully visible node alone.
    const t = window.setTimeout(() => {
      const stage = canvasStageRef.current,
        n = reactFlow.getNode(selectedNodeId);
      if (!stage || !n || !n.measured?.width || !n.measured?.height) return;
      const { x, y, zoom: z } = reactFlow.getViewport();
      const left = n.position.x * z + x,
        top = n.position.y * z + y,
        w = n.measured.width * z,
        h = n.measured.height * z;
      const ox = Math.max(28, Math.min(left, stage.clientWidth - w - 33)) - left;
      const oy = Math.max(89, Math.min(top, stage.clientHeight - h - 60)) - top;
      if (Math.abs(ox) > 2 || Math.abs(oy) > 2)
        reactFlow.setViewport({ x: x + ox, y: y + oy, zoom: z }, { duration: 180 });
    }, 340);
    return () => clearTimeout(t);
  }, [inspect, selectedNodeId, reactFlow, monitor, activeTab]);
  useEffect(() => {
    if (activeTab !== 'canvas') return;
    function key(e: KeyboardEvent) {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector('dialog[open]') ||
        monitor !== null ||
        lightbox ||
        directorModal.open
      )
        return;
      const isTyping = (e.target as HTMLElement)?.closest?.('textarea,input,select,[contenteditable=true]');
      if (e.key === 'F6' && !advancedOpen && hasShots) {
        e.preventDefault();
        startMonitor();
        return;
      }
      if (e.key === 'Escape') {
        if (advancedOpen && !document.querySelector('.zi-advanced [data-popover=open],.zi-advanced-modal'))
          setAdvancedId(null);
        else if (inspect && !isTyping && !spawnMenu && leftTab === 'none') clearInspector();
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // If the whole board was visible, make room for the assistant. Do not take
  // control of a user's close-up, and keep any changes made while it is open.
  useEffect(() => {
    const stage = canvasStageRef.current;
    if (!stage || activeTab !== 'canvas' || !activeProjectName || !activeBoardId) return;
    let size = { width: stage.clientWidth, height: stage.clientHeight };
    let last: Reframe | undefined;
    let id = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(id);
      id = requestAnimationFrame(() => {
        const current = { width: stage.clientWidth, height: stage.clientHeight },
          previous = size;
        size = current;
        if (current.width === previous.width && current.height === previous.height) return;
        const assistant = stage.parentElement?.querySelector('.plan-shelf');
        if (
          (!assistant && !last) ||
          stageReady.current !== viewportStorageKey(activeProjectName, activeBoardId)
        )
          return;
        const cards = reactFlow.getNodes().filter((n) => !n.hidden);
        if (!cards.length || cards.some((n) => !n.measured?.width || !n.measured?.height)) {
          last = undefined;
          return;
        }
        const frame = reframeOverview(
          reactFlow.getViewport(),
          current,
          previous,
          reactFlow.getNodesBounds(cards),
          last
        );
        last = assistant ? frame : undefined;
        if (frame) void reactFlow.setViewport(frame.target, { duration: 0 });
      });
    });
    observer.observe(stage);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(id);
    };
  }, [activeTab, activeProjectName, activeBoardId, reactFlow]);
  const showEditorTimeline =
    multiSelectedCount <= 1 && selectedFlowNode && selectedFlowNode.data.kind === 'editor';

  return (
    <div
      className="zs-board relative flex h-full w-full select-none flex-col overflow-hidden bg-[#f5f6f8]"
      data-inspect={inspect || agentOpen}
      data-advanced={advancedOpen}
    >
      {monitor !== null && hasShots && activeTab === 'canvas' && (
        <ShotMonitor
          {...inspectorActions}
          catalog={catalog}
          initial={monitor}
          project={activeProjectName || ''}
          close={() => setMonitor(null)}
        />
      )}

      {printSource && <PrintDialog source={printSource} close={() => showPrint(undefined)} />}
      {review && <SyncReview rows={review.rows} close={() => setReview(null)} apply={applyReview} />}
      {localTask && (
        <div className="cut-progress" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          {localTask}
          <button onClick={() => void window.studio.media.stopTools()}>停止处理</button>
        </div>
      )}
      {exportStep && (
        <div className="cut-progress" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          {exportStep}
          <button onClick={() => void window.studio.media.stopDelivery()}>停止导出</button>
        </div>
      )}
      {/* 隐藏文件选择输入 */}
      <input
        ref={uploadMediaInputRef}
        type="file"
        accept="image/*,video/*,audio/*,.mp4,.mov,.webm,.mkv,.mp3,.wav,.m4a"
        multiple
        className="hidden"
        onChange={handleUploadMediaFiles}
      />
      <input
        ref={uploadNodeRefInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          const targetId = uploadNodeRefTargetId.current;
          if (!file || !targetId) return;
          if (file.size > 10 * 1024 * 1024) {
            pushToast('error', `「${file.name}」超过 10MB 限制`);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              const dataUrl = reader.result;
              void measureDataUrlSize(dataUrl).then((sz) => {
                const target = nodesRef.current.find((n) => n.id === targetId);
                const nextRefs = [...(target?.data.refImages ?? []), dataUrl].slice(-6);
                const isTargetVideo = target?.data.kind === 'video_gen';
                patchNodeRef.current(targetId, {
                  refImages: nextRefs,
                  ...(!isTargetVideo
                    ? {
                        previewImageUrl: target?.data.previewImageUrl || dataUrl,
                        ...(sz
                          ? {
                              mediaWidth: sz.width,
                              mediaHeight: sz.height,
                              resolutionLabel: `${sz.width} × ${sz.height}`,
                            }
                          : {}),
                      }
                    : {}),
                });
                setSelectedNodeId(targetId);
                pushToast('success', '已上传参考图到当前节点');
              });
            }
          };
          reader.readAsDataURL(file);
        }}
      />
      <input
        ref={importJsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={handleImportJsonFile}
      />

      {/* ==================== 1. 顶部极简多画布头栏（冷调珍珠白高级质感） ==================== */}
      <header className="zc-bar relative z-50 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[#e2e6ee] bg-white/95 px-3.5 backdrop-blur-md">
        {/* 左：≡ 菜单 | 项目名 | [画布 1 ⋯] + ≡ */}
        <div className="relative flex min-w-0 items-center gap-2 text-xs">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowAppMenu((v) => !v);
                setShowBoardMenu(false);
                setShowBoardList(false);
              }}
              title="项目与导航菜单"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#e2e6ee] bg-[#f8fafc] text-[#334155] transition hover:border-[#cbd5e1] hover:bg-white hover:text-[#0f172a]"
            >
              <Menu className="h-4 w-4" />
            </button>
            {showAppMenu && (
              <div className="absolute left-0 top-10 z-50 w-44 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.16)]">
                <button
                  type="button"
                  onClick={() => {
                    setShowAppMenu(false);
                    setActiveTab('home');
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[#1e293b] transition hover:bg-[#f1f5f9]"
                >
                  <Home className="h-3.5 w-3.5 text-[#64748b]" />
                  回到主页
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAppMenu(false);
                    setActiveTab('projects');
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[#1e293b] transition hover:bg-[#f1f5f9]"
                >
                  <FolderKanban className="h-3.5 w-3.5 text-[#64748b]" />
                  全部项目
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAppMenu(false);
                    launchStudio('canvas');
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[#1e293b] transition hover:bg-[#f1f5f9]"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-[#2563eb]" />
                  创建新项目
                </button>
              </div>
            )}
          </div>

          {projects.length > 0 ? (
            <select
              value={activeProjectName || ''}
              onChange={(e) => setActiveProjectName(e.target.value)}
              className="max-w-[150px] truncate rounded-lg bg-transparent px-1.5 py-1 text-xs font-semibold text-[#0f172a] outline-none transition hover:bg-[#f1f5f9]"
            >
              {projects.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-semibold text-[#0f172a]">未命名项目</span>
          )}

          <span className="text-[#cbd5e1]">/</span>

          <div className="board-chooser flex items-center gap-0.5">
            {/* 左舱：分镜画布（专属承接工作台自动同步） */}
            <button
              type="button"
              onClick={() => switchBoard(autoBoard?.id || AUTO_WORKFLOW_BOARD_ID)}
              aria-pressed={isCurrentAutoBoard}
              title="同步本集文档、素材和镜头"
              className={`inline-flex items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-xs font-semibold transition-all ${
                isCurrentAutoBoard
                  ? 'bg-white text-[#1d4ed8] shadow-[0_1px_4px_rgba(37,99,235,0.16)] ring-1 ring-blue-200/90'
                  : 'text-[#475569] hover:bg-white/70 hover:text-[#0f172a]'
              }`}
            >
              <Film size={13} />
              <span>分镜画布</span>
              {autoBoardSummary.total > 0 && (
                <span
                  className={`board-count rounded-full px-1.5 py-[1px] font-mono text-[10px] font-bold tabular-nums ${
                    isCurrentAutoBoard ? 'bg-blue-50 text-[#2563eb]' : 'bg-[#e2e8f0]/80 text-[#64748b]'
                  }`}
                >
                  {autoBoardSummary.imgCount} 图 · {autoBoardSummary.vidCount} 镜
                </span>
              )}
            </button>

            {/* 右舱：自由画布（100% 独立手动创作，支持多张自由画布） */}
            <div className="relative flex items-center">
              <button
                type="button"
                onClick={() => {
                  const targetId = currentManualBoard?.id || DEFAULT_MANUAL_BOARD_ID;
                  if (isCurrentAutoBoard) {
                    switchBoard(targetId);
                  } else {
                    setShowBoardList((v) => !v);
                    setShowBoardMenu(false);
                    setShowAppMenu(false);
                  }
                }}
                aria-pressed={!isCurrentAutoBoard}
                title="自由创作，不受文档同步影响"
                className={`inline-flex items-center gap-1.5 rounded-[12px] px-2.5 py-1 text-xs font-semibold transition-all ${
                  !isCurrentAutoBoard
                    ? 'bg-white text-[#0f172a] shadow-[0_1px_4px_rgba(15,23,42,0.10)] ring-1 ring-[#d5dce8]'
                    : 'text-[#475569] hover:bg-white/70 hover:text-[#0f172a]'
                }`}
              >
                <Layers size={13} />
                <span className="max-w-[92px] truncate font-medium text-[#334155]">
                  {currentManualBoard?.name || '自由画布 1'}
                </span>
                <ChevronDown className="h-3 w-3 text-[#94a3b8]" />
              </button>

              {showBoardList && (
                <div className="absolute left-0 top-9 z-50 w-56 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.16)]">
                  <div className="flex items-center justify-between px-2.5 py-1 text-[10px] font-semibold text-[#94a3b8]">
                    <span>自由画布 ({manualBoards.length})</span>
                    <button
                      type="button"
                      onClick={handleAddBoard}
                      className="inline-flex items-center gap-0.5 rounded-md bg-[#eff6ff] px-1.5 py-0.5 text-[10px] font-semibold text-[#2563eb] hover:bg-[#dbeafe]"
                    >
                      <Plus className="h-2.5 w-2.5" />
                      新建
                    </button>
                  </div>
                  <div className="mt-0.5 space-y-0.5">
                    {manualBoards.map((b) => {
                      const cnt = b.id === activeBoardId ? nodes.length : b.nodes.length;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => switchBoard(b.id)}
                          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                            b.id === activeBoardId
                              ? 'bg-[#111827] font-medium text-white'
                              : 'text-[#1e293b] hover:bg-[#f1f5f9]'
                          }`}
                        >
                          <span className="truncate">{b.name}</span>
                          <span className="font-mono text-[10px] tabular-nums opacity-70">{cnt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 新建自由画布 + 当前画布操作菜单 */}
          <button
            type="button"
            onClick={handleAddBoard}
            title="新建一张自由画布"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <Plus className="h-4 w-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowBoardMenu((v) => !v);
                setShowBoardList(false);
                setShowAppMenu(false);
              }}
              title="当前画布管理（重命名 / 克隆自由副本 / 清空 / 删除）"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>

            {showBoardMenu && (
              <div className="absolute left-0 top-9 z-50 w-44 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.16)]">
                <button
                  type="button"
                  disabled={isCurrentAutoBoard}
                  onClick={handleRenameBoard}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9] disabled:opacity-35"
                >
                  重命名自由画布
                </button>
                <button
                  type="button"
                  onClick={handleDuplicateBoard}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9]"
                >
                  {isCurrentAutoBoard ? '克隆为纯享自由副本' : '复制当前画布'}
                </button>
                <button
                  type="button"
                  disabled={nodes.length === 0}
                  onClick={handleClearCurrentBoard}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-amber-700 transition hover:bg-amber-50 disabled:opacity-35"
                >
                  清空当前画布
                </button>
                <div className="my-1 h-px bg-[#eef2f6]" />
                <button
                  type="button"
                  disabled={isCurrentAutoBoard || manualBoards.length <= 1}
                  onClick={handleDeleteBoard}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-rose-600 transition hover:bg-rose-50 disabled:opacity-35"
                >
                  删除自由画布
                </button>
              </div>
            )}
          </div>

          <span
            className="zc-save"
            title={savingHint}
            role="status"
            data-failed={savingHint.startsWith('保存失败')}
          >
            {savingHint.startsWith('保存失败') ? (
              '保存失败'
            ) : savingHint === '已自动保存' ? (
              <CheckCircle2 size={14} />
            ) : (
              savingHint && <Loader2 size={14} className="animate-spin" />
            )}
          </span>
        </div>

        {/* 右：并发状态 | 运行画布 | 撤销重做 | 导演台 | 导入 | 导出 */}
        <div className="zc-tray relative flex shrink-0 items-center gap-1.5">
          {hasShots && (
            <button className="zc-room-btn" onClick={startMonitor} title="搜索、连播并编辑镜头  F6">
              <Clapperboard size={15} />
              镜头浏览 <kbd>F6</kbd>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowConcurrencyDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1 text-[11px] font-medium tabular-nums text-[#334155] transition hover:border-[#cbd5e1] hover:bg-white"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                runningCount > 0 ? 'animate-pulse bg-[#2563eb]' : 'bg-emerald-500'
              }`}
            />
            任务 {runningCount}/{MAX_CONCURRENCY}
          </button>

          {!isGraphRunning ? (
            <button
              type="button"
              disabled={nodes.length === 0 || isAutoImageRunning || isAutoVideoRunning}
              onClick={handleRunGraph}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-[#e2e6ee] bg-white px-2.5 py-1 text-[11px] font-medium text-[#0f172a] shadow-2xs transition hover:border-[#cbd5e1] hover:bg-[#f8fafc] disabled:opacity-40"
            >
              <Play className="h-3 w-3 fill-current" />
              运行画布
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                stopRunRef.current = true;
                pushToast('info', '已停止后续提交，已提交任务仍将继续。');
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
            >
              <Square className="h-3 w-3 fill-current" />
              停止
            </button>
          )}

          <div className="flex items-center rounded-xl border border-[#e2e6ee] bg-white shadow-2xs">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title="撤销 (Ctrl+Z)"
              className="rounded-l-xl p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <div className="h-3.5 w-px bg-[#e2e8f0]" />
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="重做 (Ctrl+Shift+Z)"
              className="rounded-r-xl p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setDirectorModal({ open: true, targetNodeId: selectedNodeId, ready: false })}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-blue-200 bg-blue-50/75 px-2.5 py-1 text-[11px] font-medium text-[#2563eb] transition hover:bg-blue-100"
          >
            <Clapperboard className="h-3.5 w-3.5" />
            导演台
          </button>

          <button
            type="button"
            onClick={() => importJsonInputRef.current?.click()}
            title="支持导入画布 JSON 或 ComfyUI 工作流 JSON"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-[#e2e6ee] bg-white px-2.5 py-1 text-[11px] font-medium text-[#334155] shadow-2xs transition hover:border-[#cbd5e1] hover:bg-[#f8fafc]"
          >
            <Upload className="h-3.5 w-3.5" />
            导入
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#111827] px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-[0_2px_6px_rgba(15,23,42,0.16)] transition hover:bg-[#1e293b]"
            >
              <Download className="h-3.5 w-3.5" />
              导出
            </button>
            {showExportMenu && (
              <div className="absolute right-0 top-9 z-50 w-44 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.16)]">
                <button
                  type="button"
                  disabled={!!exportStep}
                  onClick={() => void handleDelivery('package')}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[#1e293b] transition hover:bg-[#f1f5f9]"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出剪辑素材包
                </button>
                <button
                  type="button"
                  onClick={handleExportPng}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[#1e293b] transition hover:bg-[#f1f5f9]"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-[#2563eb]" />
                  导出画布与分镜图
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[#1e293b] transition hover:bg-[#f1f5f9]"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" />
                  导出画布 JSON
                </button>
              </div>
            )}
          </div>

          {showConcurrencyDrawer && (
            <div className="absolute right-0 top-10 z-50 w-72 rounded-2xl border border-[#e2e6ee] bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.16)]">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#0f172a]">并发任务队列</span>
                <button
                  type="button"
                  onClick={() => setShowConcurrencyDrawer(false)}
                  className="rounded p-0.5 text-[#94a3b8] hover:bg-[#f1f5f9]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              {tasks.length === 0 ? (
                <p className="py-5 text-center text-xs text-[#94a3b8]">暂无运行中的任务</p>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto">
                  {tasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#eef2f6] bg-[#f8fafc] px-2.5 py-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[#0f172a]">{t.title}</div>
                        <div className="truncate text-[10px] text-[#64748b]">{t.message}</div>
                      </div>
                      {t.status === 'running' ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2563eb]" />
                      ) : t.status === 'done' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* ==================== 2. 主舞台：左侧 64px 导航 + 抽屉 + 无限画布 + 右侧 Agent ==================== */}
      <div className="zc-desk relative flex min-h-0 flex-1 overflow-hidden">
        {/* 最左侧 LibTV 64px 固定竖排导航条 */}
        <aside className="zc-tools relative z-30 flex w-[64px] shrink-0 flex-col items-center justify-between border-r border-[#e2e6ee] bg-white py-3">
          <div className="flex flex-col items-center gap-1.5">
            {(
              [
                { id: 'nodes', label: '节点列表', icon: Layers },
                { id: 'plaza', label: '素材广场', icon: Shapes },
                { id: 'assets', label: '资产库', icon: FolderOpen },
                { id: 'add', label: '添加节点', icon: GitFork },
                { id: 'functions', label: '全部功能', icon: LayoutGrid },
              ] as Array<{ id: LeftRailTab; label: string; icon: React.FC<{ className?: string }> }>
            ).map((item) => {
              const Icon = item.icon;
              const active = leftTab === item.id;
              return (
                <button
                  key={item.id}
                  aria-pressed={active}
                  type="button"
                  onClick={() => setLeftTab((cur) => (cur === item.id ? 'none' : item.id))}
                  className={`flex w-14 flex-col items-center gap-1 rounded-xl py-2 transition ${
                    active
                      ? 'bg-blue-50 text-[#2563eb] ring-1 ring-blue-200/70'
                      : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="text-[10px] font-medium">{item.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={handleOpenEditorTool}
              aria-pressed={!!showEditorTimeline}
              className={`flex w-14 flex-col items-center gap-1 rounded-xl py-2 transition ${
                showEditorTimeline
                  ? 'bg-blue-50 text-[#2563eb] ring-1 ring-blue-200/70'
                  : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
              }`}
            >
              <Film className="h-4 w-4" />
              <span className="text-[10px] font-medium">剪辑器</span>
            </button>
          </div>

          <div className="relative flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                launchStudio('shortcuts');
                setShowHelpMenu(false);
              }}
              title="快捷键一览"
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'}`}
            >
              <Keyboard className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowHelpMenu((v) => !v);
              }}
              title="使用教程与帮助"
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${
                showHelpMenu
                  ? 'bg-blue-50 text-[#2563eb]'
                  : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
              }`}
            >
              <HelpCircle className="h-4 w-4" />
            </button>

            {showHelpMenu && (
              <div className="absolute bottom-0 left-[68px] z-50 w-44 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.16)]">
                <button
                  type="button"
                  onClick={() => handleStartTutorial(tutorials[0])}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9]"
                >
                  新手互动教程
                </button>
                <button
                  type="button"
                  onClick={handleLoadExample}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9]"
                >
                  载入熊猫示例
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHelpMenu(false);
                    importJsonInputRef.current?.click();
                  }}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9]"
                >
                  导入 ComfyUI 工作流
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowHelpMenu(false);
                    launchStudio('shortcuts');
                  }}
                  className="block w-full rounded-xl px-3 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9]"
                >
                  查看快捷键
                </button>
              </div>
            )}
          </div>
        </aside>

        {/* 左侧滑出抽屉（节点列表 / 素材广场 / 资产库 / 添加节点 / 全部功能） */}
        <LibtvLeftDrawers
          activeTab={leftTab}
          plazaInitialTab={plazaTab}
          nodes={allFlowNodes}
          selectedNodeId={selectedNodeId}
          templates={templates}
          tutorials={tutorials}
          onClose={() => setLeftTab('none')}
          onFocusNode={jumpToNode}
          onDeleteNode={(id) => deleteNodeRef.current(id)}
          onAddNode={(kind, extra) => createNodeAt(kind, undefined, extra as Partial<CanvasNodeData>)}
          onOpenDirector={() => setDirectorModal({ open: true, targetNodeId: selectedNodeId, ready: false })}
          onUploadMedia={() => uploadMediaInputRef.current?.click()}
          onSyncProjectDocs={() => void handleSyncDocs()}
          onApplyStyleParam={(field, val) => {
            const motion = field === 'rhythmPreset';
            const target = selectedFlowNode?.data;
            const patch = { [field]: val === '不限' ? undefined : val };
            if (
              target &&
              !target.isImportedMedia &&
              selectedNodeId &&
              (target.kind === 'video_gen' || (!motion && ['asset', 'image_gen'].includes(target.kind)))
            ) {
              patchNodeRef.current(selectedNodeId, patch);
              pushToast(
                'success',
                '已更新「' +
                  target.title +
                  '」的' +
                  (motion
                    ? '节奏'
                    : field === 'compositionPreset'
                      ? '构图'
                      : field === 'stylePreset'
                        ? '画风'
                        : '配色') +
                  '。'
              );
            } else {
              createNodeAt(motion ? 'video_gen' : 'image_gen', undefined, patch);
              if (activeProjectName)
                pushToast('success', '已新建' + (motion ? '视频' : '图片') + '节点，填写提示词即可继续。');
            }
          }}
          onStartTutorial={handleStartTutorial}
          onLoadExample={handleLoadExample}
          onApplyTemplate={handleApplyTemplate}
          onSaveTemplate={() => void handleSaveTemplate()}
          onTriggerFunction={(action, label) => {
            if (action === 'add_grid4') {
              createNodeAt('grid_deduce', undefined, { gridMode: '2x2', title: '四宫格剧情推演' });
            } else if (action === 'add_grid9') {
              createNodeAt('grid_deduce', undefined, { gridMode: '3x3', title: '九宫格多角度' });
            } else if (action === 'add_bridge') {
              createNodeAt('frame_bridge', undefined, { bridgeDirection: 'after_3s', title: '前后帧衔接' });
            } else if (action === 'dubbing') {
              createNodeAt('audio_voice', undefined, { title: '新配音', prompt: '' });
            } else if (!selectedNodeId) {
              pushToast('info', '先点击一张图片或一个视频节点，再选择「' + label + '」。');
              return;
            } else {
              quickActionRef.current(
                selectedNodeId,
                action === 'capture' ? 'capture_current' : (action as CanvasQuickAction)
              );
            }
            setLeftTab('none');
          }}
        />

        {/* 中央 React Flow 无限画布舞台（支持从 Windows 文件夹直接拖拽图片进画布） */}
        <div
          ref={canvasStageRef}
          data-tier={zoom < 0.44 ? 'map' : zoom < 0.75 ? 'overview' : 'detail'}
          className="zc-stage relative min-w-0 flex-1 overflow-hidden"
          onDragOver={(e) => {
            if (e.dataTransfer?.types?.includes('Files')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              if (!isFileDraggingOver) setIsFileDraggingOver(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as HTMLElement | null)) {
              setIsFileDraggingOver(false);
            }
          }}
          onDrop={(e) => {
            setIsFileDraggingOver(false);
            const assetRaw = e.dataTransfer?.getData('application/x-zy-asset');
            if (assetRaw) {
              e.preventDefault();
              try {
                const asset = JSON.parse(assetRaw) as {
                  kind?: CanvasNodeKind;
                  title?: string;
                  url?: string;
                  durationSec?: number;
                };
                const basePos = reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
                const targetKind: CanvasNodeKind =
                  asset.kind === 'video_gen'
                    ? 'video_gen'
                    : asset.kind === 'audio_voice'
                      ? 'audio_voice'
                      : 'media';
                createNodeAt(targetKind, basePos, {
                  title: asset.title ? `${asset.title}（副本）` : '引用资产',
                  previewImageUrl: asset.url,
                  durationSec: asset.durationSec,
                  isImportedMedia: targetKind === 'media',
                  status: asset.url ? 'done' : 'idle',
                });
                pushToast('success', `已将资产「${asset.title || '素材'}」拖入画布`);
              } catch {
                // ignore
              }
              return;
            }
            const files = Array.from(e.dataTransfer?.files || []);
            if (files.length === 0) return;
            e.preventDefault();
            const basePos = reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY });
            importLocalMediaFiles(files, basePos);
          }}
          onMouseDown={(e) => {
            // 框选模式下按住鼠标中键可直接当抓手拖动画布，同时屏蔽系统默认中键滚动图标
            if (e.button === 1) {
              e.preventDefault();
              setIsMiddlePanning(true);
            }
          }}
          onContextMenu={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest('.react-flow__node, input, textarea, [data-no-pane-menu]')) return;
            e.preventDefault();
            setSpawnMenu({
              screenX: e.clientX,
              screenY: e.clientY,
              flowPos: reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
            });
          }}
        >
          <ReactFlow
            className={
              panMode === 'select'
                ? `relative z-10 canvas-mode-select ${isMiddlePanning ? 'canvas-middle-panning' : ''}`
                : 'relative z-10'
            }
            nodes={renderedNodes}
            edges={renderedEdges}
            nodeTypes={NODE_TYPES}
            edgeTypes={EDGE_TYPES}
            connectionLineComponent={FlowConnectionLine}
            onNodeMouseEnter={(_, node) => setHoverNode(node.id)}
            onNodeMouseLeave={() => setHoverNode(null)}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={(conn) =>
              Boolean(conn.source && conn.target && checkConnectionValid(conn.source, conn.target).valid)
            }
            onConnectStart={onConnectStart}
            onConnectEnd={onConnectEnd}
            onMoveStart={() => setSpawnMenu(null)}
            onMoveEnd={(_e, vp) => {
              if (activeProjectRef.current && activeBoardIdRef.current) {
                if (
                  stageReady.current ===
                  viewportStorageKey(activeProjectRef.current, activeBoardIdRef.current)
                )
                  saveViewportLocal(activeProjectRef.current, activeBoardIdRef.current, vp);
              }
            }}
            onNodeClick={(_e, node) => {
              setSelectedNodeId(node.id);
              setSpawnMenu(null);
            }}
            onPaneClick={(e) => {
              if (suppressNextPaneClickRef.current) {
                suppressNextPaneClickRef.current = false;
                return;
              }
              const now = Date.now();
              if (now - lastPaneClickRef.current < 300) {
                window.getSelection()?.removeAllRanges();
                setSpawnMenu({
                  screenX: e.clientX,
                  screenY: e.clientY,
                  flowPos: reactFlow.screenToFlowPosition({ x: e.clientX, y: e.clientY }),
                });
              } else {
                setSelectedNodeId(null);
                handleClearSelectedEdges();
                setSpawnMenu(null);
                setShowAppMenu(false);
                setShowBoardMenu(false);
                setShowBoardList(false);
                setShowExportMenu(false);
                setShowZoomMenu(false);
                setShowHelpMenu(false);
              }
              lastPaneClickRef.current = now;
            }}
            panOnDrag={panMode === 'hand' ? [0, 1] : [1]}
            selectionOnDrag={panMode === 'select'}
            selectionMode={SelectionMode.Partial}
            zoomOnDoubleClick={false}
            proOptions={{ hideAttribution: true }}
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.15}
            maxZoom={2.4}
          >
            {showGrid && (
              <Background
                variant={BackgroundVariant.Dots}
                gap={22}
                size={1.25}
                color={canvasThemeMeta.canvasDotColor}
              />
            )}
            {showMiniMap && (
              <MiniMap
                position="bottom-left"
                maskColor={canvasThemeMeta.minimapMask}
                style={{
                  marginBottom: 56,
                  backgroundColor: canvasThemeMeta.minimapBg,
                  border: `1px solid ${canvasThemeMeta.preview.border}`,
                  borderRadius: 14,
                  boxShadow: '0 8px 24px -4px rgba(15, 23, 42, 0.14)',
                }}
                nodeColor={(n) => {
                  const kind = (n.data as CanvasNodeData | undefined)?.kind ?? 'image_gen';
                  return NODE_KIND_META[kind]?.minimapColor ?? canvasThemeMeta.minimapNode;
                }}
              />
            )}
          </ReactFlow>

          {isCurrentAutoBoard && autoZoneBounds && (
            <div data-no-pane-menu className="scene-commands" role="toolbar" aria-label="分镜操作">
              <button
                onClick={() => void handleSyncDocs()}
                title="从创作工作台拉取最新剧本和提示词，保留手工修改"
              >
                <Layers />
                同步文档
              </button>
              <button onClick={handleAutoLayout} title="按剧本、素材、镜头重新排列节点">
                <LayoutGrid />
                整理
              </button>
              {autoBoardSummary.vidCount >= 2 && (
                <button onClick={handleSelectAllAutoVideos} title="选择所有视频节点，批量修改参数">
                  <Film />
                  全选镜头
                </button>
              )}
              {allFlowNodes.some((n) => n.data.syncConflict) && (
                <button className="warn" onClick={resolveDifferences}>
                  核对差异
                </button>
              )}
              <i />
              {autoBoardSummary.imgCount > 0 && (
                <button
                  disabled={isAutoVideoRunning || isGraphRunning}
                  onClick={() => {
                    if (isAutoImageRunning) {
                      stopAutoImageRef.current = true;
                      pushToast('info', '已暂停后续图片，已经提交的任务将继续。');
                    } else void handleRunAutoZoneImages();
                  }}
                  title="预览未完成的图片任务，确认后生成"
                >
                  {isAutoImageRunning ? <Square /> : <ImageIcon />}
                  {isAutoImageRunning ? '暂停提交' : '生成图片'}
                </button>
              )}
              {autoBoardSummary.vidCount > 0 && (
                <button
                  disabled={isAutoImageRunning || isGraphRunning}
                  onClick={
                    isAutoVideoRunning ? handleStopAutoZoneVideos : () => void handleRunAutoZoneVideos()
                  }
                  title="预览未完成的视频任务，确认后生成"
                >
                  {isAutoVideoRunning ? <Square /> : <Play />}
                  {isAutoVideoRunning ? '暂停提交' : '生成视频'}
                </button>
              )}
            </div>
          )}

          {/* 从桌面拖入图片 / 视频 / 音频文件时的视觉落点提示遮罩 */}
          {isFileDraggingOver && (
            <div className="pointer-events-none absolute inset-4 z-40 flex items-center justify-center rounded-3xl border-2 border-dashed border-[#2563eb] bg-blue-50/55 backdrop-blur-[1px]">
              <div className="rounded-2xl border border-[#e2e6ee] bg-white px-6 py-4 text-center shadow-xl">
                <Upload className="mx-auto mb-2 h-6 w-6 text-[#2563eb]" />
                <div className="text-sm font-semibold text-[#0f172a]">松手即可将素材放入当前位置</div>
                <div className="mt-0.5 text-xs text-[#64748b]">
                  支持一次拖入多张图片、MP4 / MOV 视频、MP3 / WAV 音频
                </div>
              </div>
            </div>
          )}

          {/* 拖动节点磁吸对齐 1px 锐利虚线叠加层（始终 1px，不随缩放变粗变糊） */}
          {snapGuides.length > 0 && (
            <svg className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible">
              {snapGuides.map((g, idx) => {
                if (g.kind === 'spacing') {
                  const y = Math.round(g.pos * zoom + vpY) + 0.5;
                  const x1 = Math.round(g.start * zoom + vpX);
                  const x2 = Math.round(g.end * zoom + vpX);
                  const midX = (x1 + x2) / 2;
                  return (
                    <g key={`sp_${idx}`}>
                      <line x1={x1} y1={y} x2={x2} y2={y} stroke="var(--zy-accent)" strokeWidth={1.2} />
                      <line
                        x1={x1}
                        y1={y - 5}
                        x2={x1}
                        y2={y + 5}
                        stroke="var(--zy-accent)"
                        strokeWidth={1.2}
                      />
                      <line
                        x1={x2}
                        y1={y - 5}
                        x2={x2}
                        y2={y + 5}
                        stroke="var(--zy-accent)"
                        strokeWidth={1.2}
                      />
                      {g.label && (
                        <g transform={`translate(${midX}, ${y - 14})`}>
                          <rect x={-20} y={-9} width={40} height={16} rx={4} fill="var(--zy-accent)" />
                          <text
                            x={0}
                            y={2.5}
                            textAnchor="middle"
                            fontSize={10}
                            fill="var(--zy-accent-contrast)"
                            fontFamily="monospace"
                          >
                            {g.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                }

                if (g.orientation === 'vertical') {
                  const sx = Math.round(g.pos * zoom + vpX) + 0.5;
                  return (
                    <line
                      key={`v_${idx}`}
                      x1={sx}
                      y1={0}
                      x2={sx}
                      y2="100%"
                      stroke="var(--zy-accent)"
                      strokeWidth={1}
                      strokeDasharray="4 4"
                      opacity={0.9}
                    />
                  );
                }

                const sy = Math.round(g.pos * zoom + vpY) + 0.5;
                return (
                  <line
                    key={`h_${idx}`}
                    x1={0}
                    y1={sy}
                    x2="100%"
                    y2={sy}
                    stroke="var(--zy-accent)"
                    strokeWidth={1}
                    strokeDasharray="4 4"
                    opacity={0.9}
                  />
                );
              })}
            </svg>
          )}

          {/* 框选 ≥2 个节点时，顶部居中浮出纤细利落的单行高级胶囊（自动化区自动错开至 top-14 绝不与左上总控条撞车） */}
          {multiSelectedCount >= 2 && !activeTutorial && (
            <div
              data-no-pane-menu
              className={`absolute left-1/2 z-20 flex h-10 -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full border border-[#e2e6ee] bg-white/95 px-2.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.05),0_12px_32px_-4px_rgba(15,23,42,0.12)] backdrop-blur-md ${
                isCurrentAutoBoard ? 'top-14' : 'top-3.5'
              }`}
            >
              <span className="shrink-0 whitespace-nowrap rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#334155]">
                已选 {multiSelectedCount} 个
              </span>
              <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />
              <button
                type="button"
                onClick={() => handleMultiAlign('left')}
                title="左对齐"
                className="shrink-0 rounded-full p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <AlignStartVertical className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMultiAlign('center_h')}
                title="水平居中对齐"
                className="shrink-0 rounded-full p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <AlignCenterVertical className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMultiAlign('right')}
                title="右对齐"
                className="shrink-0 rounded-full p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <AlignEndVertical className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMultiAlign('top')}
                title="顶对齐"
                className="shrink-0 rounded-full p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <AlignStartHorizontal className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMultiAlign('center_v')}
                title="垂直居中对齐"
                className="shrink-0 rounded-full p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <AlignCenterHorizontal className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMultiAlign('bottom')}
                title="底对齐"
                className="shrink-0 rounded-full p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <AlignEndHorizontal className="h-3.5 w-3.5" />
              </button>
              {multiSelectedCount >= 3 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleMultiAlign('distribute_h')}
                    title="水平等距分布"
                    className="shrink-0 rounded-full p-1.5 text-[#2563eb] transition hover:bg-blue-50"
                  >
                    <AlignHorizontalSpaceAround className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMultiAlign('distribute_v')}
                    title="垂直等距分布"
                    className="shrink-0 rounded-full p-1.5 text-[#2563eb] transition hover:bg-blue-50"
                  >
                    <AlignVerticalSpaceAround className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />

              <button
                type="button"
                onClick={() => void handleSaveSelectedAsTemplate()}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-[#334155] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-[#64748b]" />
                存为模板
              </button>
              <button
                type="button"
                onClick={handleBatchDuplicateSelected}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-[#334155] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <CopyPlus className="h-3.5 w-3.5 text-[#64748b]" />
                创建副本
              </button>
              <button
                type="button"
                onClick={handleSendSelectedToAgent}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium text-[#334155] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
              >
                <Bot className="h-3.5 w-3.5 text-[#2563eb]" />
                交给画布助手
              </button>
              <button
                type="button"
                onClick={handleSendSelectedToEditor}
                className="ml-0.5 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#111827] px-3 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-[#1e293b]"
              >
                <Film className="h-3.5 w-3.5" />
                去剪辑
              </button>
              {selectedVideoNodes.length >= 2 && (
                <>
                  <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />
                  <button
                    type="button"
                    onClick={() => setBatchVideoBarOpen((v) => !v)}
                    title="展开/收起底部批量视频参数控制条"
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      batchVideoBarOpen
                        ? 'bg-blue-50 text-[#2563eb] ring-1 ring-blue-200'
                        : 'bg-[#2563eb] text-white hover:bg-[#1d4ed8]'
                    }`}
                  >
                    <Video className="h-3.5 w-3.5" />
                    批量改视频 ({selectedVideoNodes.length})
                  </button>
                </>
              )}
              {selectedEdgeCount > 0 && (
                <>
                  <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />
                  <button
                    type="button"
                    onClick={handleDeleteSelectedEdges}
                    title="断开当前框选中的全部连线 (Delete / Backspace)"
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-600 transition hover:bg-rose-100"
                  >
                    <Unlink2 className="h-3.5 w-3.5" />
                    断开 {selectedEdgeCount} 条连线
                  </button>
                </>
              )}
            </div>
          )}

          {/* 批量框选或点选连线时，顶部居中浮出简洁「断开连线 (Delete)」操作胶囊 */}
          {selectedEdgeCount > 0 && multiSelectedCount < 2 && !activeTutorial && (
            <div
              data-no-pane-menu
              className="absolute left-1/2 top-3.5 z-20 flex h-10 -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-blue-200/80 bg-white/96 px-3 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.05),0_12px_32px_-4px_rgba(37,99,235,0.16)] backdrop-blur-md"
            >
              <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-[#2563eb] shadow-[0_0_8px_rgba(37,99,235,0.65)]" />
              <span className="shrink-0 whitespace-nowrap text-[11px] font-semibold tabular-nums text-[#0f172a]">
                已选 {selectedEdgeCount} 条连线
              </span>
              <div className="mx-0.5 h-3.5 w-px shrink-0 bg-[#e2e8f0]" />
              <button
                type="button"
                onClick={handleDeleteSelectedEdges}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-500 px-3 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-rose-600"
              >
                <Unlink2 className="h-3.5 w-3.5" />
                断开连线
                <span className="ml-0.5 rounded bg-white/20 px-1 py-0.5 font-mono text-[9px]">Delete</span>
              </button>
              <button
                type="button"
                onClick={handleClearSelectedEdges}
                title="取消选中"
                className="shrink-0 rounded-full p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#334155]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* 拉线松手 / 点击 `+` / 双击空白处弹出的「引用该节点生成」菜单 + 持续贝塞尔虚线连接 */}
          {spawnMenu &&
            (() => {
              const menuW = 208;
              const menuH = 368;
              const menuLeft = Math.max(12, Math.min(spawnMenu.screenX, window.innerWidth - menuW - 12));
              const menuTop = Math.max(12, Math.min(spawnMenu.screenY, window.innerHeight - menuH - 12));
              const srcPt = spawnMenu.sourceHandleScreen;

              // 计算从源节点右侧圆点连向弹窗边缘的优雅三次贝塞尔曲线
              let dashedPath: string | null = null;
              let endPt: { x: number; y: number } | null = null;
              if (spawnMenu.sourceNodeId && srcPt) {
                const connectToRightEdge = menuLeft + menuW < srcPt.x;
                const ex = connectToRightEdge ? menuLeft + menuW : menuLeft;
                const ey = Math.max(menuTop + 26, Math.min(menuTop + 96, spawnMenu.screenY + 26));
                const ctrl = Math.max(42, Math.abs(ex - srcPt.x) * 0.52);
                const c1x = srcPt.x + ctrl;
                const c2x = connectToRightEdge ? ex + ctrl : ex - ctrl;
                dashedPath = `M ${srcPt.x} ${srcPt.y} C ${c1x} ${srcPt.y}, ${c2x} ${ey}, ${ex} ${ey}`;
                endPt = { x: ex, y: ey };
              }

              return (
                <>
                  {dashedPath && srcPt && endPt && (
                    <svg className="pointer-events-none fixed inset-0 z-40 h-screen w-screen overflow-visible">
                      <path
                        d={dashedPath}
                        fill="none"
                        stroke="var(--zy-accent)"
                        strokeWidth={2}
                        strokeDasharray="6 5"
                        strokeLinecap="round"
                        className="zy-dash-march"
                        style={{ filter: 'drop-shadow(0 0 3px var(--zy-accent-ring))' }}
                      />
                      <circle
                        cx={srcPt.x}
                        cy={srcPt.y}
                        r={4.5}
                        fill="var(--zy-surface)"
                        stroke="var(--zy-accent)"
                        strokeWidth={2}
                      />
                      <circle cx={endPt.x} cy={endPt.y} r={3.5} fill="var(--zy-accent)" />
                    </svg>
                  )}

                  <div
                    style={{ left: menuLeft, top: menuTop }}
                    className="fixed z-50 w-52 select-none rounded-2xl border border-[#e2e6ee] bg-white/96 p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_42px_-6px_rgba(15,23,42,0.16)] backdrop-blur-md"
                  >
                    <div className="px-2.5 py-1.5 text-[10px] font-semibold text-[#94a3b8]">
                      {spawnMenu.sourceNodeId ? '引用该节点生成' : '在此处新建节点'}
                    </div>
                    {(
                      [
                        { kind: 'text' as const, label: '文本', icon: FileText },
                        { kind: 'image_gen' as const, label: '图片', icon: ImageIcon },
                        { kind: 'video_gen' as const, label: '视频', icon: Video },
                        { kind: 'editor' as const, label: '剪辑器', icon: Film },
                        { kind: 'director_3d' as const, label: '导演台', badge: 'NEW', icon: Clapperboard },
                        { kind: 'grid_deduce' as const, label: '逐帧拉片 / 宫格', icon: Sparkles },
                        { kind: 'audio_voice' as const, label: '音频', icon: AudioLines },
                        { kind: 'script' as const, label: '脚本', icon: BookOpen },
                        { kind: 'asset' as const, label: '参考节点', icon: Link2 },
                      ] as Array<{
                        kind: CanvasNodeKind;
                        label: string;
                        badge?: string;
                        icon: React.FC<{ className?: string }>;
                      }>
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.kind}
                          type="button"
                          onClick={() => {
                            createNodeAt(item.kind, spawnMenu.flowPos, undefined, spawnMenu.sourceNodeId);
                            if (item.kind === 'director_3d') {
                              setDirectorModal({
                                open: true,
                                targetNodeId: spawnMenu.sourceNodeId ?? null,
                                ready: false,
                              });
                            }
                          }}
                          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs text-[#0f172a] transition hover:bg-[#f1f5f9]"
                        >
                          <span className="inline-flex items-center gap-2.5">
                            <Icon className="h-3.5 w-3.5 text-[#64748b]" />
                            <span>{item.label}</span>
                          </span>
                          {item.badge && (
                            <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold text-[#2563eb] ring-1 ring-blue-200/70">
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </>
              );
            })()}

          {/* 顶部居中互动教程引导条（冷调珍珠白商业质感，自动化区错开高度防撞车） */}
          {activeTutorial && curTutorialStep && (
            <div
              className={`absolute left-1/2 z-20 flex w-[560px] max-w-[calc(100%-32px)] -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-white/98 px-4 py-2.5 shadow-[0_10px_28px_rgba(37,99,235,0.14)] backdrop-blur ${
                isCurrentAutoBoard ? 'top-14' : 'top-3'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#2563eb] px-2 py-0.5 text-[10px] font-semibold text-white">
                    教程 {activeTutorial.stepIdx + 1}/{activeTutorial.tutorial.steps.length}
                  </span>
                  <span className="truncate text-xs font-semibold text-[#0f172a]">
                    {curTutorialStep.title}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#64748b]">{curTutorialStep.tip}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={activeTutorial.stepIdx === 0}
                  onClick={() =>
                    setActiveTutorial((p) => (p ? { ...p, stepIdx: Math.max(0, p.stepIdx - 1) } : null))
                  }
                  className="rounded-lg border border-[#dce3ee] p-1 text-[#475569] hover:bg-[#f1f5f9] disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                {activeTutorial.stepIdx < activeTutorial.tutorial.steps.length - 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setActiveTutorial((p) =>
                        p ? { ...p, stepIdx: Math.min(p.tutorial.steps.length - 1, p.stepIdx + 1) } : null
                      )
                    }
                    className="inline-flex items-center rounded-lg bg-[#2563eb] px-2.5 py-1 text-[11px] font-medium text-white"
                  >
                    下一步
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveTutorial(null)}
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                  >
                    完成
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTutorial(null)}
                  className="rounded-lg px-1.5 py-1 text-[11px] text-[#64748b] hover:bg-[#f1f5f9]"
                >
                  退出
                </button>
              </div>
            </div>
          )}

          {nodes.length === 0 && !spawnMenu && !isFileDraggingOver && (
            <BoardStarter
              auto={isCurrentAutoBoard}
              hasProject={!!activeProjectName}
              docs={projects.find((p) => p.name === activeProjectName)?.stats.docsCount || 0}
              write={() => setActiveTab('workflow')}
              sync={() => void handleSyncDocs()}
              manual={() => switchBoard(currentManualBoard?.id || DEFAULT_MANUAL_BOARD_ID)}
              load={handleLoadExample}
              add={(kind) => createNodeAt(kind)}
              pick={() => uploadMediaInputRef.current?.click()}
            />
          )}
          {/* 独家能力：框选 ≥2 个视频节点时，底部居中自动浮现「批量视频参数控制条」 */}
          {multiSelectedCount >= 2 &&
            selectedVideoNodes.length >= 2 &&
            batchVideoBarOpen &&
            !activeTutorial && (
              <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 -translate-x-1/2">
                <BatchVideoParamsBar
                  videoNodes={selectedVideoNodes}
                  totalSelectedCount={multiSelectedCount}
                  onBatchPatch={handleBatchPatchVideos}
                  onBatchRun={(ids) => void handleBatchRunVideos(ids)}
                  onClose={() => setBatchVideoBarOpen(false)}
                />
              </div>
            )}

          {/* 选中视频 / 图片 / 音频节点时：底部居中浮现 LibTV 附着生成面板 */}
          {advancedOpen && selectedFlowNode && (
            <div
              className="zi-advanced"
              data-no-pane-menu
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setAdvancedId(null);
              }}
            >
              <div className="zi-deck">
                <header>
                  <Wand2 size={16} />
                  <b>生成设置</b>
                  <span>{selectedFlowNode.data.title}</span>
                  <button className="zs-tool" title="关闭生成设置" onClick={() => setAdvancedId(null)}>
                    <X size={16} />
                  </button>
                </header>
                <LibtvNodePanel
                  key={selectedFlowNode.id}
                  node={selectedFlowNode}
                  allNodes={allFlowNodes}
                  upstreamAssets={upstreamAssets}
                  onUpdate={(id, patch) => patchNodeRef.current(id, patch)}
                  onGenerate={(id) => void runSingleNode(id)}
                  onOpenDirector={(id) => setDirectorModal({ open: true, targetNodeId: id, ready: false })}
                  onOpenPlazaTab={(t) => {
                    setAdvancedId(null);
                    setPlazaTab(t);
                    setLeftTab('plaza');
                  }}
                  onPreviewAsset={(asset) => {
                    const srcNode = asset.nodeId
                      ? allFlowNodes.find((n) => n.id === asset.nodeId)
                      : undefined;
                    const videoUrl = srcNode?.data.previewVideoUrl;
                    if (asset.url || videoUrl) {
                      setLightbox({
                        nodeId: asset.nodeId || selectedFlowNode.id,
                        title: asset.title,
                        url: asset.url || '',
                        videoUrl,
                        prompt: `${asset.tagLabel} · ${asset.title}`,
                      });
                    } else if (asset.nodeId) {
                      focusNode(asset.nodeId);
                      pushToast('info', `「${asset.title}」暂无画面，已为你定位到该节点`);
                    }
                  }}
                  onFocusNode={(nid) => focusNode(nid)}
                  onDisconnectSource={(sourceNodeId, targetNodeId) => {
                    const nextE = edgesRef.current.filter(
                      (ed) => !(ed.source === sourceNodeId && ed.target === targetNodeId)
                    );
                    if (nextE.length === edgesRef.current.length) return;
                    setEdges(nextE);
                    commitChange(nodesRef.current, nextE, true);
                    pushToast('info', '已断开该上游节点的连线');
                  }}
                  onNotify={(type, text) => pushToast(type, text)}
                />
              </div>
            </div>
          )}

          {showEditorTimeline && selectedFlowNode && (
            <CutTimeline
              key={selectedFlowNode.id}
              node={selectedFlowNode}
              nodes={allFlowNodes}
              clips={editorTrackClips}
              patch={(d) => patchNodeRef.current(selectedFlowNode.id, d)}
              close={() => setSelectedNodeId(null)}
              undo={handleUndo}
              redo={handleRedo}
              deliver={(mode) => void handleDelivery(mode)}
              busy={!!exportStep}
            />
          )}

          {/* 左下角极简视口控制条 */}
          <div className="zc-zoom absolute bottom-4 left-4 z-20 flex items-center gap-1 rounded-xl border border-[#e2e6ee] bg-white/95 px-2 py-1 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_22px_-4px_rgba(15,23,42,0.10)] backdrop-blur-md">
            <button
              type="button"
              onClick={() => setPanMode((m) => (m === 'hand' ? 'select' : 'hand'))}
              title={
                panMode === 'hand'
                  ? '当前：抓手拖动 (按 V 切框选)'
                  : '当前：框选模式 · 鼠标中键可直接当抓手拖动 (按 H 切抓手)'
              }
              className="rounded-lg p-1.5 text-[#334155] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              {panMode === 'hand' ? (
                <Hand className="h-3.5 w-3.5" />
              ) : (
                <MousePointer2 className="h-3.5 w-3.5" />
              )}
            </button>
            <div className="h-3.5 w-px bg-[#e2e8f0]" />
            <button
              type="button"
              onClick={() => setSnapEnabled((v) => !v)}
              title={
                snapEnabled ? '磁吸对齐：已开启（拖动时按住 Alt 可临时微调）' : '磁吸对齐：已关闭（点击开启）'
              }
              className={`rounded-lg p-1.5 transition ${
                snapEnabled ? 'bg-blue-50 text-[#2563eb]' : 'text-[#94a3b8] hover:bg-[#f1f5f9]'
              }`}
            >
              <Magnet className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleAutoLayout}
              title="一键整理画布 (Alt+Shift+F)"
              className="rounded-lg p-1.5 text-[#475569] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <Wand2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowMiniMap((v) => !v)}
              title="切换实时小地图"
              className={`rounded-lg p-1.5 transition ${
                showMiniMap ? 'bg-blue-50 text-[#2563eb]' : 'text-[#475569] hover:bg-[#f1f5f9]'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowGrid((v) => !v)}
              title="切换点阵网格"
              className={`rounded-lg px-1.5 py-1 text-[10px] font-medium transition ${
                showGrid ? 'text-[#2563eb]' : 'text-[#94a3b8]'
              } hover:bg-[#f1f5f9]`}
            >
              网格
            </button>
            <div className="h-3.5 w-px bg-[#e2e8f0]" />

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowZoomMenu((v) => !v)}
                className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 font-mono text-[11px] font-medium tabular-nums text-[#0f172a] transition hover:bg-[#f1f5f9]"
              >
                <span>{Math.round(zoom * 100)}%</span>
                <ChevronDown className="h-3 w-3 text-[#94a3b8]" />
              </button>
              {showZoomMenu && (
                <div className="absolute bottom-9 left-0 z-40 w-32 rounded-xl border border-[#e2e6ee] bg-white p-1 shadow-[0_14px_34px_-4px_rgba(15,23,42,0.16)]">
                  <button
                    type="button"
                    onClick={() => {
                      reactFlow.fitView({ padding: 0.25, duration: 220 });
                      setShowZoomMenu(false);
                    }}
                    className="block w-full rounded-lg px-2.5 py-1.5 text-left text-xs text-[#0f172a] hover:bg-[#f1f5f9]"
                  >
                    适应画布
                  </button>
                  {[0.5, 1, 1.5].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => {
                        reactFlow.zoomTo(z, { duration: 200 });
                        setShowZoomMenu(false);
                      }}
                      className="block w-full rounded-lg px-2.5 py-1.5 text-left font-mono text-xs tabular-nums text-[#0f172a] hover:bg-[#f1f5f9]"
                    >
                      {Math.round(z * 100)}%
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 右下角「创作 Agent」渐变圆球悬浮按钮 */}
          {!agentOpen && (
            <button
              type="button"
              onClick={() => setAgentOpen(true)}
              className="scene-writer absolute bottom-4 right-4 z-20 inline-flex items-center gap-2.5 rounded-full border border-[#e2e6ee] bg-white/95 py-1.5 pl-4 pr-2 text-xs font-semibold text-[#0f172a] shadow-[0_1px_2px_rgba(15,23,42,0.05),0_12px_30px_-4px_rgba(15,23,42,0.12)] backdrop-blur-md transition hover:border-[#2563eb]/50 hover:shadow-[0_14px_34px_-4px_rgba(37,99,235,0.20)]"
            >
              <Sparkles size={15} />
              <span>创作助手</span>
            </button>
          )}
        </div>

        {inspect && chosen && (
          <ShotInspector
            key={chosen.node.id}
            {...inspectorActions}
            shot={chosen}
            catalog={catalog}
            monitor={setMonitor}
            playing={activeTab === 'canvas' && monitor === null}
          />
        )}
        {/* 右侧可自由收起 & 鼠标拖拽调宽的「创作 Agent」AI 导演对话栏 */}
        {agentOpen && (
          <>
            <ResizeDivider
              currentWidth={agentWidth}
              defaultWidth={360}
              minWidth={300}
              maxWidth={560}
              side="right"
              onResize={setAgentWidthPersist}
            />
            {activeProjectName && (
              <BoardAssistant
                key={JSON.stringify([activeProjectName, activeBoardId])}
                project={activeProjectName}
                board={activeBoardId}
                width={agentWidth}
                nodes={allFlowNodes}
                selected={nodes.filter((n) => n.selected || n.id === selectedNodeId).map((n) => n.id)}
                seed={planSeed}
                onConsume={() => setPlanSeed(null)}
                onClose={() => setAgentOpen(false)}
                onApply={applyPlan}
                onLocate={focusNode}
                before={flushPendingSaveNow}
              />
            )}
          </>
        )}
      </div>

      {/* 3. 快捷键一览弹窗（图 17） */}

      {/* 4. 全屏灯箱看大图 */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          onClick={() => setLightbox(null)}
        >
          <div
            className="flex max-h-[90vh] max-w-[90vw] flex-col overflow-hidden rounded-2xl border border-white/15 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-[#e4e8f0] px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-[#0f172a]">{lightbox.title}</div>
                {lightbox.prompt && (
                  <div className="truncate text-[11px] text-[#64748b]">{lightbox.prompt}</div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {!lightbox.videoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = lightbox.nodeId;
                      setLightbox(null);
                      quickActionRef.current(id, 'to_video');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#0f172a] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#2563eb]"
                  >
                    <Video className="h-3.5 w-3.5" />
                    图生视频
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (activeProjectName)
                      void window.studio.media
                        .saveAs({
                          project: activeProjectName,
                          source: lightbox.videoUrl || lightbox.url,
                          label: lightbox.title,
                        })
                        .then((r) => {
                          if (!r.ok) pushToast('error', r.error || '另存失败');
                          else if (r.data) pushToast('success', '已另存原始素材。');
                        });
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#dce3ee] bg-[#f8fafc] px-3 py-1.5 text-xs font-medium text-[#0f172a] transition hover:bg-[#f1f5f9]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {lightbox.videoUrl ? '另存视频' : '另存图片'}
                </button>
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  className="rounded-lg p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center bg-[#0f172a] p-4">
              {lightbox.videoUrl ? (
                <video
                  src={lightbox.videoUrl}
                  poster={lightbox.url || undefined}
                  controls
                  autoPlay
                  className="max-h-[76vh] max-w-[84vw] rounded-lg object-contain"
                />
              ) : (
                <img
                  src={lightbox.url}
                  alt={lightbox.title}
                  className="max-h-[76vh] max-w-[84vw] rounded-lg object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. 全屏 3D 导演台弹层 */}
      {directorModal.open && (
        <div className="fixed inset-0 z-[105] flex flex-col bg-[#0f172a]/55 p-3 backdrop-blur-sm">
          <div className="flex h-11 shrink-0 items-center justify-between rounded-t-2xl border-b border-[#e4e8f0] bg-white px-4">
            <div className="flex items-center gap-2">
              <Clapperboard className="h-4 w-4 text-[#2563eb]" />
              <span className="text-xs font-semibold text-[#0f172a]">
                智影 3D 导演台（摆好站位与机位后点击预览/发送，渲染图自动回传画布）
              </span>
              {!directorModal.ready && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] text-[#2563eb]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  加载 3D 引擎中…
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setDirectorModal({ open: false, targetNodeId: null, ready: false })}
              className="inline-flex items-center gap-1 rounded-lg border border-[#dce3ee] bg-[#f8fafc] px-3 py-1 text-xs font-medium text-[#0f172a] transition hover:bg-[#f1f5f9]"
            >
              <X className="h-3.5 w-3.5" />
              返回画布
            </button>
          </div>
          <iframe
            ref={directorIframeRef}
            title="智影 3D 导演台"
            src="zy-director://local/index.html"
            className="min-h-0 flex-1 rounded-b-2xl border-0 bg-[#111318]"
          />
        </div>
      )}
    </div>
  );
};

export const CanvasView: React.FC = () => (
  <ReactFlowProvider>
    <CanvasWorkspaceInner />
  </ReactFlowProvider>
);
