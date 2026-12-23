import { validateVideo, isKeyframeMode, renderPlan } from '@shared/video-length';
import type { CanvasFlowNode } from '@shared/canvas-types';
import { countFor, isProductionNode, mediaModel } from '@shared/production';
import { studioConfirm } from '@renderer/components/StudioDialogModal';
import type { GenerationReview } from '@renderer/components/GenerationDetails';
import { estimateGroups } from '@shared/media-estimate';
import { useStudioStore } from '@renderer/store/useStudioStore';

export type Consent = Map<string, { model: string; signature: string }>;
export const signature = (n: CanvasFlowNode) => {
  const d = n.data;
  return JSON.stringify([
    d.prompt,
    d.sharedPrompt,
    d.kind,
    d.modelId,
    d.generateCount,
    d.durationSec,
    d.generationSec,
    d.aspectRatio,
    d.clarity,
    d.generateAudio,
    d.videoMode,
    d.refNodeIds,
    d.refImages,
    d.negativePrompt,
    d.stylePreset,
    d.colorPreset,
    d.movePreset,
    d.cameraPreset,
    d.lightingPreset,
    d.compositionPreset,
    d.rhythmPreset,
  ]);
};
export async function confirmProduction(nodes: CanvasFlowNode[]): Promise<Consent | null> {
  const media = nodes.filter(isProductionNode);
  const consent: Consent = new Map();
  if (!media.length) return consent;
  const cfg = await window.studio.media.config();
  if (!cfg.ok || !cfg.data) throw Error(cfg.error || '暂时无法读取生成服务。');
  const settings = cfg.data;
  const images = media.filter((n) => n.data.kind !== 'video_gen'),
    videos = media.filter((n) => n.data.kind === 'video_gen');
  const setup = images.length && !settings.image ? 'image' : videos.length && !settings.video ? 'video' : '';
  if (setup) {
    window.dispatchEvent(
      new CustomEvent('zy:open-unified-settings', {
        detail: {
          tab: setup,
          reason:
            '写作账号只负责创作文案。请先连接' +
            (setup === 'image' ? '图片' : '视频') +
            '服务，保存后再生成。',
        },
      })
    );
    return null;
  }
  const items: GenerationReview['items'] = [];
  const notes: string[] = [];
  if (videos.some((n) => n.data.recoveryReceipt))
    notes.push(
      '已有任务可取回。此处会重新生成并可能再次计费。要沿用原任务，请取消并点击镜头上的「取回视频」。'
    );
  for (const n of media) {
    const model = mediaModel(n, settings);
    if (!model) throw Error('需要先在设置中选择生成模型。');
    if (n.data.kind === 'video_gen') validateVideo(n.data, model);
    consent.set(n.id, { model, signature: signature(n) });
  }
  const total = (list: CanvasFlowNode[]) => list.reduce((s, n) => s + countFor(n), 0);
  const models = (list: CanvasFlowNode[]) =>
    [...new Set(list.map((n) => mediaModel(n, settings)))].join('、');
  if (images.length) items.push({ kind: 'image', models: models(images), quantity: total(images) + ' 张' });
  if (videos.length) {
    const { variants, planned, requested } = renderPlan(videos);
    items.push({
      kind: 'video',
      models: models(videos),
      quantity: variants + ' 段，共生成 ' + requested + ' 秒',
    });
    if (requested !== planned)
      notes.push('分镜计划 ' + planned + ' 秒。已计入整秒补足和多版生成，原剪辑时长保留。');
    if (videos.some((n) => isKeyframeMode(n.data)))
      notes.push('首帧与首尾帧模式自动跟随首图比例。请在提交前核对构图。');
  }
  if (nodes.length > media.length)
    notes.push('另有 ' + (nodes.length - media.length) + ' 个写作任务将使用当前写作账号。');
  if (media.some((x) => x.data.mediaRel)) notes.push('已生成的文件会保留，新结果会替换节点预览。');
  const offerEstimate =
    !settings.mock && useStudioStore.getState().settings?.confirmBeforePaidMedia !== false;
  const ok = await studioConfirm({
    title:
      media.length === 1 ? '生成「' + media[0].data.title + '」？' : '确认生成 ' + media.length + ' 个节点？',
    review: {
      offline: settings.mock,
      items,
      notes,
      estimates: offerEstimate ? estimateGroups(media, settings) : undefined,
    },
    message: settings.mock
      ? '当前是离线测试，不调用付费服务。'
      : '提示词及关联素材会发送到已配置的服务。实际费用以服务商为准，已提交的任务可能无法撤销。',
    confirmText: settings.mock ? '仅测试' : '确认并提交',
  });
  return ok ? consent : null;
}
