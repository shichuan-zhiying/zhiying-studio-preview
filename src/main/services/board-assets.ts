import fs from 'node:fs/promises';
import path from 'node:path';
import { assertInsideDir } from '@main/storage/atomic';
import type { CanvasBoardTab } from '@shared/canvas-types';
import { mediaPattern } from './project-media';

const missing = '文件不在当前项目中，请恢复原素材或重新导入。';
const localUrl = (value: unknown) => typeof value === 'string' && /^(zy-media:|blob:|file:)/i.test(value);
function relativeMedia(input: unknown) {
  if (typeof input !== 'string' || !input || !mediaPattern.test(input)) return;
  let rel = input.replace(/\\/g, '/');
  if (path.isAbsolute(input) || path.win32.isAbsolute(input)) {
    const match = rel.match(/\/((?:图片|画布|素材|视频|音频|参考|音效|配音|配乐|声音|资产|交付)\/.+)$/);
    if (!match) return;
    rel = match[1];
  }
  if (rel.split('/').includes('..') || rel.startsWith('/')) return;
  return rel;
}
function fromPreview(link: unknown) {
  if (typeof link !== 'string' || !link.startsWith('zy-media:')) return;
  try {
    return relativeMedia(new URL(link).searchParams.get('path'));
  } catch {
    return;
  }
}
// Derive URLs only from files under the current project. The .workbench JSON may
// have been copied to another computer or renamed since the last save.
export async function resolveBoardAssets(dir: string, boards: CanvasBoardTab[]) {
  const cache = new Map<string, Promise<string | undefined>>();
  const root = await fs.realpath(dir);
  const lookup = (rel: string): Promise<string | undefined> => {
    const found = cache.get(rel);
    if (found) return found;
    const pending = (async () => {
      try {
        const source = assertInsideDir(dir, path.resolve(dir, rel));
        assertInsideDir(root, await fs.realpath(source));
        const info = await fs.stat(source);
        if (info.isFile() && info.size > 0) return 'zy-media://local?path=' + encodeURIComponent(source);
      } catch {
        /* Expose a missing-file state on this node. Other boards are still usable. */
      }
    })();
    cache.set(rel, pending);
    return pending;
  };
  for (const board of boards) {
    const byId = new Map(board.nodes.map((n) => [n.id, n]));
    for (const node of board.nodes) {
      const data = node.data;
      const field =
        data.kind === 'video_gen'
          ? 'previewVideoUrl'
          : data.kind === 'audio_voice'
            ? 'previewAudioUrl'
            : 'previewImageUrl';
      let lost = false;
      if (data.kind === 'video_gen' && (data.posterRel || localUrl(data.previewImageUrl))) {
        const rel = relativeMedia(data.posterRel) || fromPreview(data.previewImageUrl);
        data.previewImageUrl = rel ? await lookup(rel) : undefined;
        if (rel) data.posterRel = rel;
      }
      if (data.mediaRel || localUrl(data[field])) {
        const rel = relativeMedia(data.mediaRel) || fromPreview(data[field]);
        const target = rel ? await lookup(rel) : undefined;
        data[field] = target;
        if (rel) data.mediaRel = rel;
        lost = !target;
      }
      if (data.kind === 'video_gen' && data.posterRel && !data.previewImageUrl && !data.previewVideoUrl)
        lost = true;
      if (data.refImages?.length) {
        const refs: string[] = [];
        for (const url of data.refImages) {
          const rel = fromPreview(url);
          const resolved = rel ? await lookup(rel) : localUrl(url) ? undefined : url;
          if (resolved) refs.push(resolved);
        }
        data.refImages = refs;
      }
      if (lost && !data.receipt) {
        data.status = 'error';
        data.errorMessage = missing;
      } else if (!lost && data.errorMessage === missing && data.status === 'error') {
        data.status = data[field] ? 'done' : 'idle';
        data.errorMessage = undefined;
      }
    }
    for (const node of board.nodes)
      if (node.data.timelineClips) {
        node.data.timelineClips = node.data.timelineClips.map((clip) => {
          const source = byId.get(clip.sourceNodeId || clip.id);
          return {
            ...clip,
            thumb: source?.data.previewImageUrl || (!localUrl(clip.thumb) ? clip.thumb : undefined),
          };
        });
      }
  }
}
