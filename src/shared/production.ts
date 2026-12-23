import type { CanvasFlowNode } from './canvas-types';
export interface MediaConfig {
  image: boolean;
  video: boolean;
  imageModels?: string[];
  imageModel: string;
  videoModel: string;
  mock: boolean;
}
export type MediaRequest = {
  project: string;
  board: string;
  node: CanvasFlowNode;
  upstream: CanvasFlowNode[];
  confirmed: boolean;
  model: string;
  id: string;
};
export type MediaReceipt = {
  id: string;
  type: 'image' | 'video';
  count: number;
  startedAt: number;
};
export interface MediaState {
  state: 'running' | 'queued' | 'done' | 'error' | 'mock';
  message: string;
  partial?: boolean;
  recoverable?: boolean;
  files?: Array<{ rel: string; url: string }>;
}
export const isProductionNode = (n: CanvasFlowNode) =>
  !n.data.isImportedMedia && ['image_gen', 'asset', 'video_gen'].includes(n.data.kind);
export const countFor = (n: CanvasFlowNode) =>
  Math.max(1, Math.min(4, Math.trunc(Number(n.data.generateCount) || 1)));
export const isModelId = (id: string) => /^[\w.\-]{2,60}$/.test(id) && !['default', 'auto'].includes(id);
export const mediaModel = (n: CanvasFlowNode, config: MediaConfig) => {
  const id = n.data.modelId?.trim();
  return id && isModelId(id) ? id : n.data.kind === 'video_gen' ? config.videoModel : config.imageModel;
};
export const receiptFor = (n: CanvasFlowNode, id: string): MediaReceipt => ({
  id,
  type: n.data.kind === 'video_gen' ? 'video' : 'image',
  count: countFor(n),
  startedAt: Date.now(),
});
