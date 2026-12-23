import type { CanvasNodeData } from './canvas-types';
const changesGeneration = new Set([
  'prompt',
  'sharedPrompt',
  'aspectRatio',
  'durationSec',
  'refImages',
  'refNodeIds',
  'stylePreset',
  'colorPreset',
  'movePreset',
  'modelId',
  'videoMode',
  'generateAudio',
  'clarity',
  'negativePrompt',
  'audioSpeed',
  'audioTimbre',
  'systemPrompt',
  'cameraPreset',
  'lightingPreset',
  'threeViewLock',
]);
const changesResult = new Set([
  'previewAudioUrl',
  'previewImageUrl',
  'previewVideoUrl',
  'previewText',
  'mediaRel',
  'posterRel',
  'generatedFiles',
]);
export function classifyChange(before: CanvasNodeData, delta: Partial<CanvasNodeData>) {
  const fields = Object.keys(delta).filter((k) => before[k] !== delta[k]);
  const inputs = fields.some((k) => changesGeneration.has(k));
  const output = fields.some((k) => changesResult.has(k));
  const metadataOnly =
    fields.length > 0 &&
    fields.every((k) =>
      [
        'mediaWidth',
        'mediaHeight',
        'resolutionLabel',
        'audioDuration',
        'durationSec',
        'aspectRatio',
      ].includes(k)
    ) &&
    (before.isImportedMedia || fields.includes('mediaWidth') || fields.includes('audioDuration'));
  return {
    changed: fields.length > 0,
    history: !metadataOnly,
    stale:
      inputs &&
      !metadataOnly &&
      !output &&
      !before.isImportedMedia &&
      before.status === 'done' &&
      delta.status === undefined,
    downstream: output || !!(inputs && !metadataOnly),
    editKey:
      fields.length === 1 &&
      ['prompt', 'title', 'negativePrompt', 'systemPrompt', 'previewText'].includes(fields[0])
        ? fields[0]
        : '',
  };
}
export function detachedCopy(source: CanvasNodeData, idMap?: Map<string, string>): CanvasNodeData {
  const ret = structuredClone(source);
  const running = !!ret.receipt || ret.status === 'queued' || ret.status === 'running';
  for (const field of [
    'receipt',
    'recoveryReceipt',
    'queueMessage',
    'generatingStartedAt',
    'syncConflict',
    'detached',
    'importedBase',
    'errorMessage',
  ])
    delete ret[field];
  if (running || ret.status === 'error')
    ret.status =
      ret.previewVideoUrl || ret.previewAudioUrl || (ret.kind !== 'video_gen' && ret.previewImageUrl)
        ? 'done'
        : 'idle';
  if (idMap) {
    if (ret.refNodeIds) ret.refNodeIds = ret.refNodeIds.map((k) => idMap.get(k) || k);
    if (ret.timelineClips)
      ret.timelineClips = ret.timelineClips.map((c) => ({
        ...c,
        sourceNodeId: idMap.get(c.sourceNodeId || c.id) || c.sourceNodeId || c.id,
      }));
    if (ret.soundtrackId) ret.soundtrackId = idMap.get(ret.soundtrackId) || ret.soundtrackId;
  }
  return ret;
}
