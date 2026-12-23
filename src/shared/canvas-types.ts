export type CanvasNodeKind =
  | 'text' // 文本输入 / 提示词
  | 'script' // 脚本节点
  | 'image_gen' // 图片节点
  | 'video_gen' // 视频节点
  | 'audio_voice' // 音频节点
  | 'director_3d' // 导演台节点
  | 'editor' // LibTV 剪辑器预览节点
  | 'llm' // LLM 扩写节点
  | 'refine' // 提示词精炼节点
  | 'media' // 自由上传图片素材卡
  | 'asset' // 角色/场景三视图锁定
  | 'grid_deduce' // 四宫格/九宫格分镜
  | 'frame_bridge' // 前后帧衔接
  | 'comfy'; // ComfyUI 只读导入节点

export type CanvasNodeStatus = 'idle' | 'queued' | 'running' | 'done' | 'stale' | 'error';

export type VideoGenMode =
  'text2vid' | 'omni_ref' | 'img2vid' | 'first_last' | 'img_ref' | 'vid_edit' | 'vid_extend';

export type AudioGenMode = 'dubbing' | 'music' | 'sfx' | 'voice_clone';

export interface TimelineClipItem {
  id: string;
  sourceNodeId?: string;
  startSec?: number;
  fit?: 'contain' | 'cover';
  title: string;
  durationSec: number;
  thumb?: string;
}

export interface CanvasNodeData extends Record<string, unknown> {
  kind: CanvasNodeKind;
  title: string;
  stepBadge?: string;
  prompt: string;
  systemPrompt?: string;
  status: CanvasNodeStatus;
  aspectRatio?: string;
  mediaWidth?: number; // 原图/原视频真实像素宽度（用于节点自适应比例）
  mediaHeight?: number; // 原图/原视频真实像素高度（用于节点自适应比例）
  resolutionLabel?: string; // 如 720 × 1280 / 1920 × 1080
  clarity?: '480P' | '720P' | '1080P' | '2K' | '4K';
  videoMode?: VideoGenMode;
  generateAudio?: boolean;
  generateCount?: number;
  complianceCheck?: boolean;
  stylePreset?: string;
  colorPreset?: string;
  compositionPreset?: string; // 构图
  rhythmPreset?: string; // 节奏
  movePreset?: string; // 运镜 / 相机
  mokeCat?: string;
  lightingPreset?: string;
  cameraPreset?: string;
  modelId?: string;
  refImages?: string[];
  refNodeIds?: string[];
  negativePrompt?: string;
  comfySteps?: number;
  comfyCfg?: number;
  comfySampler?: string;
  comfyScheduler?: string;
  comfyDenoise?: number;
  comfySeed?: number;
  comfySummary?: string;
  directorScene?: unknown;
  gridMode?: '2x2' | '3x3';
  bridgeDirection?: 'before_3s' | 'after_3s' | 'after_5s';
  assetRole?: 'character' | 'scene' | 'prop';
  threeViewLock?: boolean;
  voiceRole?: string;
  audioMode?: AudioGenMode;
  audioTimbre?: string;
  localSpeech?: boolean;
  soundtrackGain?: number;
  audioExpressive?: string;
  audioLanguage?: string;
  audioSampleRate?: '8k' | '16k' | '24k' | '48k';
  audioFormat?: 'wav' | 'mp3' | 'ogg_opus';
  audioSpeed?: number;
  audioPitch?: number;
  audioMusicStyles?: string[];
  audioInputForm?: 'instrumental' | 'vocal';
  audioCloneMethod?: 'text' | 'audio_ref';
  audioDuration?: string;
  durationSec?: number;
  /** Optional render length in whole seconds. durationSec remains the editorial length. */
  generationSec?: number;
  previewText?: string;
  previewImageUrl?: string;
  mediaRel?: string;
  mediaDurationSec?: number;
  /** A planned still can be played in a rough cut without marking a video as generated. */
  posterRel?: string;
  docRefs?: number[];
  sharedPrompt?: string;
  generatedFiles?: string[];
  takeHint?: string;
  receipt?: import('./production').MediaReceipt;
  recoveryReceipt?: import('./production').MediaReceipt;
  queueMessage?: string;
  syncConflict?: boolean;
  detached?: boolean;
  previewVideoUrl?: string;
  previewAudioUrl?: string;
  isImportedMedia?: boolean; // 本地拖入/上传的成品图片、视频、音频素材（纯输出源，不可作为下游被连入）
  zone?: 'auto_workflow' | 'manual'; // 画布区域归属：auto_workflow 为工作台/工作流智能自动产出区，manual 为手动创作区
  timelineClips?: TimelineClipItem[];
  outputSize?: 720 | 1080;
  reviews?: import('./review').ReviewSheet[];
  soundtrackId?: string;
  muted?: boolean;
  timelineEdited?: boolean;
  docRelPath?: string;
  lastRunAt?: string;
  progressPercent?: number; // 0~100 生成进度百分比（驱动液态蔓延进度特效）
  generatingStartedAt?: number; // 开始生成时间戳 ms（用于显示「已等 X 分钟」）
  errorMessage?: string;
}

export interface CanvasFlowNode {
  id: string;
  type: 'studioNode';
  position: { x: number; y: number };
  data: CanvasNodeData;
}

export interface CanvasFlowEdge {
  id: string;
  source: string;
  target: string;
  animated?: boolean;
  label?: string;
}

export type CanvasBoardRole = 'auto_workflow' | 'manual';

export const AUTO_WORKFLOW_BOARD_ID = 'board_auto_workflow';
export const DEFAULT_MANUAL_BOARD_ID = 'board_manual_1';

export interface CanvasBoardTab {
  id: string;
  name: string;
  role?: CanvasBoardRole;
  nodes: CanvasFlowNode[];
  edges: CanvasFlowEdge[];
}

export interface CanvasDocument {
  schemaVersion: number;
  viewport: { x: number; y: number; zoom: number };
  nodes: CanvasFlowNode[];
  edges: CanvasFlowEdge[];
  /** 单项目下多画布标签页（LibTV 画布 1 / 画布 2 / + 新建画布） */
  boards?: CanvasBoardTab[];
  activeBoardId?: string;
  updatedAt: string;
}

export interface CanvasTemplate {
  id: string;
  name: string;
  description: string;
  badge: string;
  isBuiltin: boolean;
  nodes: CanvasFlowNode[];
  edges: CanvasFlowEdge[];
}

export interface CanvasDagPlan {
  hasCycle: boolean;
  layers: string[][];
  affectedNodeIds: string[];
}

export interface CanvasAgentGraphResult {
  id: string;
  board: string;
  instruction: string;
  when: string;
  reply: string;
  nodes: CanvasFlowNode[];
  edges: CanvasFlowEdge[];
}
