import { expect, it } from 'vitest';
import type { CanvasFlowNode, CanvasNodeKind } from '@shared/canvas-types';
import { shotCatalog, matchingShots, timeLabel } from '@shared/canvas-shots';
const make = (
  id: string,
  kind: CanvasNodeKind,
  patch: Partial<CanvasFlowNode['data']> = {}
): CanvasFlowNode => ({
  id,
  position: { x: 20, y: 20 },
  type: 'studioNode',
  data: { kind, title: id, prompt: '', status: 'idle', ...patch },
});
it('orders synchronized shots but leaves manual edits in their original position', () => {
  const nodes = [
    make('sync_vid_10', 'video_gen', { durationSec: 1.88 }),
    make('m', 'video_gen', { durationSec: 3 }),
    make('sync_vid_2', 'video_gen', { durationSec: 3.88 }),
  ];
  const { videos } = shotCatalog(nodes, []);
  expect(videos.map((x) => x.node.id)).toEqual(['sync_vid_2', 'm', 'sync_vid_10']);
  expect(videos.map((x) => x.time)).toEqual([0, 3.88, 6.88]);
  expect(nodes[0].id).toBe('sync_vid_10');
});
it('does not mistake upstream artwork or a silent timeline for a generated movie', () => {
  const image = make('art', 'asset', { previewImageUrl: 'art.png' });
  const n = make('clip', 'video_gen', { refNodeIds: ['art', 'art', 'missing'] });
  const cat = shotCatalog(
    [image, n, make('editor', 'editor'), make('audio', 'audio_voice', { previewAudioUrl: 'word.wav' })],
    [{ source: 'art', target: 'clip' }]
  );
  expect(cat.videos[0]).toMatchObject({ thumb: 'art.png', reference: true });
  expect(cat.videos[0].movie).toBeUndefined();
  expect(cat.videos[0].upstream).toEqual([image]);
  expect(cat.images.length).toBe(1);
  expect(cat.items.get('audio')?.sound).toBe('word.wav');
  expect(cat.items.has('editor')).toBe(false);
});
it('finds Chinese and Latin text, episode numbers and references inside a prompt', () => {
  const { videos } = shotCatalog(
    [
      make('v', 'video_gen', { title: '第一场', prompt: '他说“到”', stepBadge: 'S1 / A' }),
      make('m', 'video_gen', { title: '风向标' }),
    ],
    []
  );
  expect(matchingShots(videos, ' 到 ')).toEqual(videos.slice(0, 1));
  expect(matchingShots(videos, '02')).toEqual(videos.slice(1));
  expect(matchingShots(videos, 's1')).toEqual(videos.slice(0, 1));
  expect(matchingShots(videos, '第三场')).toEqual([]);
});
it('displays planned centiseconds without carrying 60 into the seconds field', () => {
  expect(timeLabel(59.999)).toBe('01:00.00');
  expect(timeLabel(257.09)).toBe('04:17.09');
  expect(timeLabel(-1)).toBe('00:00.00');
});

it('成片可用时不会把角色图或参考图作为视频封面', () => {
  const n = make('clip', 'video_gen', { refImages: ['story.png'], previewVideoUrl: 'clip.mp4' });
  const c = shotCatalog(
    [make('art', 'asset', { previewImageUrl: 'hero.png' }), n],
    [{ source: 'art', target: 'clip' }]
  );
  expect(c.videos[0].movie).toBe('clip.mp4');
  expect(c.videos[0].thumb).toBeUndefined();
  expect(c.videos[0].reference).toBe(false);
  expect(c.videos[0].upstream).toHaveLength(1);
});
