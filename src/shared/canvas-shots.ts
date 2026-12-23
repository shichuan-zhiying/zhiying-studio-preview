import type { CanvasFlowNode as N, CanvasFlowEdge as E } from './canvas-types';

export interface Shot {
  node: N;
  title: string;
  thumb?: string;
  movie?: string;
  sound?: string;
  reference?: boolean;
  upstream: N[];
  duration: number;
  time: number;
}
function visual(n?: N) {
  return n?.data.previewImageUrl || n?.data.refImages?.find(Boolean) || undefined;
}

export function shotCatalog(nodes: N[], edges: Pick<E, 'source' | 'target'>[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inputs = new Map<string, Set<string>>();
  const link = (from: string, to: string) => {
    const set = inputs.get(to) ?? new Set<string>();
    if (from !== to && byId.has(from)) set.add(from);
    inputs.set(to, set);
  };
  for (const e of edges) link(e.source, e.target);
  const items = new Map<string, Shot>();
  const videos: Shot[] = [],
    images: Shot[] = [];
  for (const node of nodes) {
    const d = node.data;
    const isVideo = d.kind === 'video_gen' || !!d.previewVideoUrl;
    const isImage =
      !isVideo && (d.kind === 'image_gen' || d.kind === 'asset' || (d.kind === 'media' && !!visual(node)));
    if (!isVideo && !isImage && d.kind !== 'audio_voice' && !d.previewAudioUrl) continue;
    for (const ref of d.refNodeIds ?? []) link(ref, node.id);
    const upstream = Array.from(inputs.get(node.id) ?? [])
      .map((id) => byId.get(id)!)
      .filter(Boolean);
    // A reference is useful until a film exists. It is never a poster for the
    // generated video in the inspector, review room or storyboard export.
    const thumb = d.previewVideoUrl
      ? d.previewImageUrl
      : visual(node) || (isVideo ? upstream.map(visual).find(Boolean) : undefined);
    const duration = Number(d.durationSec ?? d.audioDuration);
    const item: Shot = {
      node,
      title: d.title || d.stepBadge || (isImage ? '图片' : isVideo ? '镜头' : '声音'),
      upstream,
      thumb,
      movie: d.previewVideoUrl,
      sound: d.previewAudioUrl,
      reference: !d.previewImageUrl && !d.previewVideoUrl && !!thumb,
      duration: Number.isFinite(duration) && duration > 0 ? duration : isVideo ? 5 : 3,
      time: 0,
    };
    items.set(node.id, item);
    if (isVideo) videos.push(item);
    else if (isImage) images.push(item);
  }
  for (const set of [videos, images]) {
    // Sort synchronized shots by the document sequence while leaving manual nodes in their own slots.
    const group = (s: Shot) => Number(/^sync_(?:img|vid)_(\d+)$/.exec(s.node.id)?.[1]);
    const ordered = set.filter((n) => Number.isFinite(group(n))).sort((a, b) => group(a) - group(b));
    let start = 0,
      next = 0;
    for (let i = 0; i < set.length; i++) {
      if (Number.isFinite(group(set[i]))) set[i] = ordered[next++];
      set[i].time = Math.round(start * 1000) / 1000;
      start += set[i].duration;
    }
  }
  return { items, videos, images };
}
export type ShotCatalog = ReturnType<typeof shotCatalog>;
export const sec = (d: number) => Math.round(d * 1000) / 1000 + ' 秒';

export function timeLabel(time: number) {
  const seconds = Math.max(0, Math.round(time * 100) / 100);
  const part = (v: number) => String(Math.floor(v)).padStart(2, '0');
  return (
    part(seconds / 60) +
    ':' +
    part(seconds % 60) +
    '.' +
    String(Math.round(seconds * 100) % 100).padStart(2, '0')
  );
}

export function matchingShots(shots: Shot[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return shots;
  return shots.filter(({ node, title }, i) =>
    [title, node.data.prompt, node.data.stepBadge, String(i + 1).padStart(2, '0')]
      .join(' ')
      .toLowerCase()
      .includes(term)
  );
}
