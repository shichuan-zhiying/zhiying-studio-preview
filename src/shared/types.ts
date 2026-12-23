export type {
  CanvasNodeKind,
  CanvasNodeStatus,
  CanvasNodeData,
  CanvasFlowNode,
  CanvasFlowEdge,
  CanvasDocument,
  CanvasTemplate,
  CanvasDagPlan,
  CanvasAgentGraphResult,
} from './canvas-types';
export type { ThemePreset } from './theme';
import type { ThemePreset } from './theme';
import type {
  CanvasAgentGraphResult,
  CanvasDocument,
  CanvasFlowEdge,
  CanvasFlowNode,
  CanvasTemplate,
} from './canvas-types';

export type BrainMode = 'official_relay' | 'user_account' | 'custom_api';

export type ProviderProtocol = 'openai' | 'anthropic' | 'gemini' | 'comfyui' | 'cli_bridge';

export type CliAccountKind = 'agy' | 'gemini' | 'claude' | 'codex';

export type CapabilityKind = 'writing' | 'image' | 'video' | 'review';

export interface ProviderProfile {
  id: string;
  name: string;
  mode: BrainMode;
  protocol: ProviderProtocol;
  capabilities: CapabilityKind[];
  baseUrl: string;
  models: string[];
  selectedModel: string;
  cliKind?: CliAccountKind;
  enabled: boolean;
  isBuiltin?: boolean;
  description?: string;
  hasSecret?: boolean;
}

export interface QuotaBucket {
  window: string;
  remaining: number; // 0 ~ 1
  resetTime?: string | null;
}

export interface QuotaGroup {
  name: string;
  description?: string;
  buckets: QuotaBucket[];
}

export interface LocalAccountStatus {
  kind: CliAccountKind;
  label: string;
  installed: boolean;
  executablePath?: string;
  loggedIn: boolean;
  detail: string;
  quotaGroups?: QuotaGroup[];
}

export interface ProviderProbeResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  detectedModels?: string[];
}

export interface CustomWorkflowStage {
  id: string;
  key: string;
  title: string;
  relPath: string;
  description: string;
  checkpoint: boolean;
  enabled: boolean;
}

export interface AppSettings {
  schemaVersion: number;
  /** 默认使用 studio_dark，保留已保存的配色偏好 */
  themePreset: ThemePreset;
  projectsDir: string;
  /** 正式模式 vs 演示演练模式（演示模式不消耗真实算力费用） */
  runMode: 'production' | 'demo';
  confirmBeforePaidMedia: boolean;
  activeBrainMode: BrainMode;
  activeWritingProviderId: string;
  writerChoice?: 'agy' | 'codex';
  /** 写作双档位策略：新写用高思考、改稿用中思考（开发者自定义） */
  writingAutoTier: boolean;
  writingDraftModel: string;
  writingReviseModel: string;
  activeImageProviderId: string;
  imageModel: string;
  imageConcurrency: number;
  imageQuality: 'standard' | 'high';
  /** 图片视觉自动验收配置 */
  imageReviewMode: 'off' | 'budget' | 'strict';
  imageReviewEngine: 'codex' | 'agy' | 'api';
  imageReviewModel: string;
  imageReviewEffort: 'minimal' | 'low' | 'medium' | 'high';
  activeVideoProviderId: string;
  videoChannelType: 'ark_v3' | 'openai_videos' | 'custom';
  videoModel: string;
  videoResolution: '480p' | '720p' | '1080p';
  videoDurationSec: number;
  videoAutoTailFrame: boolean;
  defaultAspectRatio: '9:16' | '16:9' | '1:1' | '3:4';
  autoSyncDocx: boolean;
  maxSnapshotVersions: number;
  /** 创作者全局自定义附加铁律提示词（自动注入到所有写作对话中） */
  customSystemAddon: string;
  recentSeries: string[];
  /** 双模式自动更新配置（绝不包含项目文件夹） */
  updateSourceMode: UpdateSourceMode;
  updateSourcePath: string;
  updateSourceUrl: string;
  updateAutoCheck: boolean;
}

export type UpdateSourceMode = 'none' | 'folder' | 'https';

export interface AppUpdateInfo {
  appId: string;
  version: string;
  currentVersion: string;
  hasUpdate: boolean;
  publishedAt?: string;
  installer: string;
  size: number;
  sha256: string;
  notes: string[];
}

export type SkillUpdateStatus = 'update' | 'new' | 'latest' | 'conflict';

export interface SkillUpdateItem {
  name: string;
  title: string;
  version: string;
  sha256: string;
  notes: string;
  status: SkillUpdateStatus;
  fileCount: number;
  conflictReason?: string;
}

export interface UpdateCheckResult {
  checkedAt: string;
  mode: UpdateSourceMode;
  sourceLabel: string;
  app: AppUpdateInfo | null;
  skills: SkillUpdateItem[];
  message?: string;
}

export interface UpdateProgressEvent {
  phase: 'checking' | 'downloading' | 'verifying' | 'installing' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface ApplySkillsResult {
  applied: string[];
  skipped: Array<{ name: string; reason: string }>;
}

export interface ProjectMeta {
  schemaVersion: number;
  id: string;
  name: string;
  kind: 'drama' | 'canvas';
  seriesName?: string;
  episodeNumber?: number;
  sequelOf?: string;
  phase: string;
  createdAt: string;
  updatedAt: string;
  importedFrom?: string;
  aspectRatio: '9:16' | '16:9' | '1:1' | '3:4';
  videoModel: string;
  refDirs: string[];
  sessions?: Partial<Record<CliAccountKind | 'api', { id: string; started: boolean }>>;
}

export interface ProjectSummary {
  name: string;
  dirPath: string;
  meta: ProjectMeta;
  stats: {
    docsCount: number;
    imagesCount: number;
    videosCount: number;
    voicesCount: number;
    canvasNodesCount: number;
  };
  coverPath?: string;
}

/** Album previews are read-only. Labels and video node IDs use the same indices as frames. */
export interface ProjectReel {
  /** Storyboard and video documents are a plan, not measured editing duration. */
  plan?: {
    shots: number;
    groups: number;
    canvasGroups: number;
    needsSync: boolean;
    durationSec?: number;
    aspectRatio?: string;
  };
  name: string;
  frames: string[];
  frameLabels?: string[];
  frameNodeIds?: string[];
  durationSec?: number;
  shotCount: number;
}

export interface ProjectReelOptions {
  /** Single-project viewer only. Multi-project galleries always sample at most eight frames each. */
  detail?: boolean;
}

export type WorkflowDocKey = 'viral' | 'story' | 'storyboard' | 'image' | 'video' | 'sound' | 'accept';

export interface WorkflowStageSpec {
  key: WorkflowDocKey;
  title: string;
  relPath: string;
  description: string;
}

export interface WorkflowDocInfo {
  key: WorkflowDocKey;
  title: string;
  relPath: string;
  exists: boolean;
  charCount: number;
  updatedAt?: string;
  docxExists: boolean;
}

export interface AutocheckIssue {
  level: 'error' | 'warning';
  file: string;
  message: string;
}

export interface AutocheckResult {
  ok: boolean;
  errors: number;
  warnings: number;
  issues: AutocheckIssue[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  providerName?: string;
  model?: string;
  tools?: string[];
  error?: boolean;
}

export interface DocAnnotation {
  quote: string;
  comment: string;
}

export interface WorkflowStateSnapshot {
  projectName: string;
  phase: string;
  running: boolean;
  docs: WorkflowDocInfo[];
  messages: ChatMessage[];
  autocheck: AutocheckResult;
}

export interface WorkflowStreamEvent {
  projectName: string;
  type: 'start' | 'delta' | 'tool' | 'focus' | 'done' | 'error' | 'docs_updated';
  text?: string;
  message?: ChatMessage;
  docs?: WorkflowDocInfo[];
  autocheck?: AutocheckResult;
}

export type SkillCategory = 'director_suite' | 'pipeline_style' | 'review_qc' | 'viral_analysis' | 'custom';

export interface SkillSummary {
  name: string;
  title: string;
  description: string;
  version?: string;
  category: SkillCategory;
  source: 'builtin' | 'override' | 'user';
  enabled: boolean;
  fileCount: number;
  boundStages: string[];
  updatedAt: string;
}

export interface SkillDetail extends SkillSummary {
  content: string;
  referenceFiles: string[];
}

export interface SkillHistoryEntry {
  id: string;
  timestamp: string;
  reason: string;
}

export interface SystemPathsInfo {
  appName: string;
  version: string;
  installResourcesDir: string;
  userDataDir: string;
  projectsDir: string;
  builtinSkillsDir: string;
  userSkillsDir: string;
  logsDir: string;
  vaultEncrypted: boolean;
  legacyWorkbenchDir?: string;
}

export interface LegacyProjectCandidate {
  name: string;
  dirPath: string;
  updatedAt: string;
  hasWorkbenchMeta: boolean;
}

export interface ImportProjectResult {
  project: ProjectSummary;
  copiedFiles: number;
}

export interface DramaEngineStatus {
  ready: boolean;
  port: number;
  url: string;
  projectsDir: string;
  error?: string;
}

export interface WindowStateSnapshot {
  maximized: boolean;
  fullscreen: boolean;
  focused: boolean;
  alwaysOnTop: boolean;
  zoomFactor: number;
}

export interface IpcResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface StudioApi {
  media: {
    resolveTake: (project: string, rel: string) => Promise<IpcResult<{ rel: string; url: string }>>;
    videoTools: (
      action: import('./desk-tools').VideoToolAction
    ) => Promise<IpcResult<import('./desk-tools').VideoTools>>;
    inspect: (refresh?: boolean) => Promise<IpcResult<import('./desk-tools').MediaInspection>>;
    localEdit: (
      request: import('./desk-tools').EditRequest
    ) => Promise<IpcResult<import('./desk-tools').WorkshopFile[]>>;
    saveAs: (request: import('./desk-tools').MediaCopy) => Promise<IpcResult<boolean>>;
    voice: (
      request: import('./desk-tools').VoiceRequest
    ) => Promise<IpcResult<import('./desk-tools').WorkshopFile>>;
    stopTools: () => Promise<IpcResult<boolean>>;
    checkDelivery: (
      request: import('./delivery').DeliveryInput
    ) => Promise<IpcResult<import('./delivery-check').DeliveryCheck>>;
    deliver: (
      request: import('./delivery').DeliveryInput
    ) => Promise<IpcResult<import('./delivery').DeliveryResult>>;
    stopDelivery: () => Promise<IpcResult<boolean>>;
    onDelivery: (listener: (step: string) => void) => () => void;
    splitAudio: (
      request: import('./delivery').AudioEdit
    ) => Promise<IpcResult<import('./delivery').AudioPiece[]>>;
    config: () => Promise<IpcResult<import('./production').MediaConfig>>;
    submit: (
      request: import('./production').MediaRequest
    ) => Promise<IpcResult<import('./production').MediaReceipt>>;
    recover: (
      project: string,
      receipt: import('./production').MediaReceipt
    ) => Promise<IpcResult<number>>;
    status: (
      project: string,
      receipt: import('./production').MediaReceipt
    ) => Promise<IpcResult<import('./production').MediaState>>;
    begin: (project: string, name: string, size: number) => Promise<IpcResult<string>>;
    write: (ticket: string, data: Uint8Array) => Promise<IpcResult<{ rel: string; url: string } | null>>;
    abort: (ticket: string) => Promise<IpcResult<boolean>>;
  };
  writer: { act: (kind: WriterKind, action: WriterAction, model?: string) => Promise<IpcResult<WriterInfo>> };
  system: {
    getInfo: () => Promise<IpcResult<SystemPathsInfo>>;
    droppedFolder: (file: File) => string;
    pickFolder: (title?: string) => Promise<IpcResult<string | null>>;
    openFolder: (targetPath: string) => Promise<IpcResult<boolean>>;
  };
  settings: {
    get: () => Promise<IpcResult<AppSettings>>;
    update: (patch: Partial<AppSettings>) => Promise<IpcResult<AppSettings>>;
    listProviders: () => Promise<IpcResult<ProviderProfile[]>>;
    saveProvider: (
      provider: ProviderProfile,
      apiKey?: string | null
    ) => Promise<IpcResult<ProviderProfile[]>>;
    deleteProvider: (providerId: string) => Promise<IpcResult<ProviderProfile[]>>;
    clearProviderSecret: (providerId: string) => Promise<IpcResult<boolean>>;
    detectLocalAccounts: () => Promise<IpcResult<LocalAccountStatus[]>>;
    probeProvider: (providerId: string) => Promise<IpcResult<ProviderProbeResult>>;
    getWorkflowStages: () => Promise<IpcResult<CustomWorkflowStage[]>>;
    saveWorkflowStages: (stages: CustomWorkflowStage[]) => Promise<IpcResult<CustomWorkflowStage[]>>;
    resetWorkflowStages: () => Promise<IpcResult<CustomWorkflowStage[]>>;
  };
  projects: {
    example: () => Promise<IpcResult<string>>;
    list: () => Promise<IpcResult<ProjectSummary[]>>;
    reels: (names: string[], options?: ProjectReelOptions) => Promise<IpcResult<ProjectReel[]>>;
    create: (input: {
      starter?: 'crane' | 'bird';
      importedScript?: string;
      name: string;
      kind: 'drama' | 'canvas';
      seriesName?: string;
      aspectRatio?: '9:16' | '16:9' | '1:1' | '3:4';
    }) => Promise<IpcResult<ProjectSummary>>;
    rename: (oldName: string, newName: string) => Promise<IpcResult<ProjectSummary>>;
    trash: (name: string) => Promise<IpcResult<boolean>>;
    scanLegacy: () => Promise<IpcResult<LegacyProjectCandidate[]>>;
    handoff: (
      name: string
    ) => Promise<IpcResult<{ name: string; dirPath: string; copiedFiles: number } | null>>;
    importLegacy: (sourceDir: string, targetName?: string) => Promise<IpcResult<ImportProjectResult>>;
  };
  skills: {
    list: () => Promise<IpcResult<SkillSummary[]>>;
    get: (name: string) => Promise<IpcResult<SkillDetail>>;
    save: (input: {
      name: string;
      content: string;
      reason?: string;
      isNew?: boolean;
    }) => Promise<IpcResult<SkillDetail>>;
    setEnabled: (name: string, enabled: boolean) => Promise<IpcResult<SkillSummary>>;
    setBoundStages: (name: string, stages: string[]) => Promise<IpcResult<SkillSummary>>;
    resetToBuiltin: (name: string) => Promise<IpcResult<SkillDetail>>;
    remove: (name: string) => Promise<IpcResult<boolean>>;
    importFolder: (sourceDir: string) => Promise<IpcResult<SkillDetail>>;
    listHistory: (name: string) => Promise<IpcResult<SkillHistoryEntry[]>>;
    restoreHistory: (name: string, historyId: string) => Promise<IpcResult<SkillDetail>>;
  };
  workflow: {
    getState: (projectName: string) => Promise<IpcResult<WorkflowStateSnapshot>>;
    readDoc: (
      projectName: string,
      docKey: WorkflowDocKey
    ) => Promise<IpcResult<{ content: string; previousContent?: string; info: WorkflowDocInfo }>>;
    saveDoc: (
      projectName: string,
      docKey: WorkflowDocKey,
      content: string
    ) => Promise<IpcResult<{ info: WorkflowDocInfo; autocheck: AutocheckResult }>>;
    runAutocheck: (projectName: string) => Promise<IpcResult<AutocheckResult>>;
    sendMessage: (input: {
      projectName: string;
      prompt: string;
      readOnly?: boolean;
      stageHint?: WorkflowDocKey;
      resetSession?: boolean;
    }) => Promise<IpcResult<{ started: boolean }>>;
    sendAnnotations: (input: {
      projectName: string;
      docKey: WorkflowDocKey;
      annotations: DocAnnotation[];
      overallNote?: string;
    }) => Promise<IpcResult<{ started: boolean }>>;
    stopRun: (projectName: string) => Promise<IpcResult<boolean>>;
    clearChat: (projectName: string) => Promise<IpcResult<boolean>>;
    onStreamEvent: (handler: (event: WorkflowStreamEvent) => void) => () => void;
  };
  canvas: {
    print: (name: string, data: Uint8Array) => Promise<IpcResult<boolean>>;
    editPrompt: (
      project: string,
      action: 'translate' | 'polish',
      original: string,
      style: string
    ) => Promise<IpcResult<string>>;
    load: (projectName: string) => Promise<IpcResult<CanvasDocument>>;
    save: (projectName: string, doc: CanvasDocument) => Promise<IpcResult<CanvasDocument>>;
    syncFromDocs: (projectName: string) => Promise<IpcResult<CanvasDocument>>;
    listTemplates: () => Promise<IpcResult<CanvasTemplate[]>>;
    saveTemplate: (input: {
      name: string;
      description?: string;
      nodes: CanvasFlowNode[];
      edges: CanvasFlowEdge[];
    }) => Promise<IpcResult<CanvasTemplate[]>>;
    deleteTemplate: (templateId: string) => Promise<IpcResult<CanvasTemplate[]>>;
    listPlans: (project: string, board: string) => Promise<IpcResult<CanvasAgentGraphResult[]>>;
    removePlan: (project: string, board: string, id: string) => Promise<IpcResult<CanvasAgentGraphResult[]>>;
    stopPlan: (id: string) => Promise<IpcResult<boolean>>;
    generateGraph: (
      projectName: string,
      instruction: import('./canvas-plan').CanvasPlanRequest
    ) => Promise<IpcResult<CanvasAgentGraphResult>>;
    deduceNode: (
      projectName: string,
      nodeId: string,
      boardId?: string
    ) => Promise<IpcResult<{ node: CanvasFlowNode; canvas: CanvasDocument }>>;
  };
  dramaEngine: {
    getStatus: () => Promise<IpcResult<DramaEngineStatus>>;
    syncProjectsDir: (projectsDir: string) => Promise<IpcResult<boolean>>;
  };
  updates: {
    check: () => Promise<IpcResult<UpdateCheckResult>>;
    applySkills: (names: string[], allowOverwriteConflicts?: boolean) => Promise<IpcResult<ApplySkillsResult>>;
    installApp: () => Promise<IpcResult<{ started: boolean; installerPath: string }>>;
    onProgress: (handler: (event: UpdateProgressEvent) => void) => () => void;
  };
  window: {
    getState: () => Promise<IpcResult<WindowStateSnapshot>>;
    minimize: () => Promise<IpcResult<boolean>>;
    toggleMaximize: () => Promise<IpcResult<WindowStateSnapshot>>;
    toggleFullscreen: () => Promise<IpcResult<WindowStateSnapshot>>;
    setAlwaysOnTop: (flag: boolean) => Promise<IpcResult<WindowStateSnapshot>>;
    setZoomFactor: (factor: number) => Promise<IpcResult<WindowStateSnapshot>>;
    reload: () => Promise<IpcResult<boolean>>;
    close: () => Promise<IpcResult<boolean>>;
    beforeLeave: (save: () => Promise<boolean>) => () => void;
    onStateChange: (handler: (state: WindowStateSnapshot) => void) => () => void;
  };
}

export type WriterKind = 'agy' | 'codex';
export type WriterAction = 'install' | 'status' | 'login' | 'cancel' | 'guide' | 'select' | 'test';
export interface WriterInfo {
  installer?: boolean;
  kind: WriterKind;
  installed: boolean;
  signedIn: boolean;
  models: string[];
  active: boolean;
  model: string;
  apiKeyMode: boolean;
  verified?: boolean;
  hint?: string;
}
