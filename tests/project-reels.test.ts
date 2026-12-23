import { afterEach, beforeEach, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { crc32, deflateSync } from 'node:zlib';
import { ProjectService } from '@main/services/project-service';
import { localMediaResponse } from '@main/services/local-media-response';
import { projectReels } from '@main/services/project-reels';
import type { SettingsService } from '@main/services/settings-service';
import type { ResolvedAppPaths } from '@main/storage/paths';

const tmp = path.resolve(os.tmpdir());
let root: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(tmp, 'zy-test-reels-'));
});
afterEach(async () => {
  if (path.dirname(root) === tmp && path.basename(root).startsWith('zy-test-reels-'))
    await fs.rm(root, { recursive: true, force: true });
});
const save = async (file: string, content: unknown) => {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.isBuffer(content) ? content : JSON.stringify(content));
};
const project = async (name: string, canvas: unknown) => {
  const dir = path.join(root, name);
  await save(path.join(dir, '.workbench', 'canvas.json'), canvas);
  return dir;
};
const poster = (i: number) => '图片/分镜首帧/镜头' + i + '.png';
const shot = (i: number, extra = {}) => ({
  id: 'video' + i,
  data: { kind: 'video_gen', title: '镜头 ' + i, posterRel: poster(i), durationSec: 3, ...extra },
});
const editor = (ids: number[], durationSec = 1.25) => ({
  id: 'edit' + ids.length,
  data: {
    kind: 'editor',
    timelineClips: ids.map((n, j) => ({
      sourceNodeId: 'video' + n,
      id: 'cut' + j,
      durationSec,
      title: String(n).padStart(2, '0') + ' · 灯光',
    })),
  },
});
const local = (p: string) => 'zy-media://local?path=' + encodeURIComponent(p);

// Small, distinct, valid PNGs keep tests independent of artists' work and codecs.
function image(ink: number, w = 320, h = 180) {
  function chunk(id: string, data: Buffer) {
    const block = Buffer.concat([Buffer.alloc(4), Buffer.from(id), data, Buffer.alloc(4)]);
    block.writeUInt32BE(data.length);
    block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);
    return block;
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  const pixels = Buffer.alloc((w + 1) * h, ink);
  for (let row = 0; row < h; row++) pixels[row * (w + 1)] = 0;
  return Buffer.concat([
    Buffer.from('89504E470D0A1A0A', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('以首条有效时间线为准，保留剪辑次序、原镜号和视频节点，长片首尾都能预览', async () => {
  const ids = Array.from({ length: 14 }, (_, i) => 14 - i);
  const nodes = [editor([]), editor(ids), editor([1, 2]), ...ids.map((n) => shot(n))];
  const dir = await project('春江', {
    activeBoardId: 'edit',
    nodes,
    boards: [
      { id: 'spare', nodes: [shot(3), editor([3])] },
      { id: 'edit', nodes },
    ],
  });
  await Promise.all(ids.map((n) => save(path.join(dir, poster(n)), image(n))));
  const before = await fs.readFile(path.join(dir, '.workbench/canvas.json'));
  const service = new ProjectService(
    {} as ResolvedAppPaths,
    { getSettings: async () => ({ projectsDir: root }) } as SettingsService
  );
  const [out] = await service.reels(['春江']);
  const chosen = [14, 12, 10, 8, 7, 5, 3, 1];
  expect(out).toMatchObject({ name: '春江', shotCount: 14, durationSec: 17.5 });
  expect(out.frames).toEqual(chosen.map((n) => local(path.join(dir, poster(n)))));
  const [detail] = await service.reels(['春江'], { detail: true });
  expect(detail.frames).toEqual(ids.map((n) => local(path.join(dir, poster(n)))));
  expect(detail.frameNodeIds).toEqual(ids.map((n) => 'video' + n));
  expect(detail.frameLabels).toHaveLength(14);
  const [batch] = await service.reels(['春江', '春江'], { detail: true });
  expect(batch.frames).toEqual(out.frames);
  expect(out.frameNodeIds).toEqual(chosen.map((n) => 'video' + n));
  expect(out.frameLabels).toEqual(chosen.map((n) => String(n).padStart(2, '0') + ' · 灯光'));
  const file = new URL(out.frames[0]).searchParams.get('path')!;
  const res = await localMediaResponse(root, file, new Request(out.frames[0]));
  expect(res.status).toBe(200);
  expect(Buffer.from(await res.arrayBuffer())).toEqual(image(14));
  expect(await fs.readFile(path.join(dir, '.workbench/canvas.json'))).toEqual(before);
  expect(await fs.readdir(path.join(dir, '.workbench'))).toEqual(['canvas.json']);
});
test('拆分镜头保留剪辑时长，重复文件只展示一次，缺封面时使用本地缩略图', async () => {
  const folder = path.join(root, '短片');
  const clips = [
    { id: 'video1', durationSec: 0.28 },
    { id: 'clip-b', sourceNodeId: 'video1', durationSec: 0.68 },
    { id: 'video2', durationSec: 1.24, thumb: local(path.join(folder, '素材', '夜景.png')) },
  ];
  const dir = await project('短片', {
    nodes: [shot(1), shot(2), { id: 'edit', data: { kind: 'editor', timelineClips: clips } }],
  });
  await save(path.join(dir, poster(1)), image(1));
  await save(path.join(dir, '素材', '夜景.png'), image(3));
  await save(path.join(dir, '图片', '镜头1备份.png'), image(1));
  await save(path.join(dir, '图片', '场景', '别处.png'), image(40));
  const [r] = await projectReels(root, ['短片']);
  expect(r).toMatchObject({ shotCount: 3, durationSec: 2.2, frameNodeIds: ['video1', 'video2'] });
  expect(r.frames).toEqual([local(path.join(dir, poster(1))), local(path.join(dir, '素材', '夜景.png'))]);
});
test('没有剪辑器时统计视频节点，优先首帧，缺失时读取连接的首图', async () => {
  const dir = await project('夜戏', {
    nodes: [
      shot(1, { videoMode: 'img2vid' }),
      shot(2),
      { id: 'note', data: { kind: 'image_gen', mediaRel: '图片/原图.png' } },
    ],
    edges: [{ source: 'note', target: 'video1' }],
  });
  await save(path.join(dir, poster(2)), image(10));
  await save(path.join(dir, '图片/原图.png'), image(11));
  const [r] = await projectReels(root, ['夜戏']);
  expect(r).toMatchObject({
    shotCount: 2,
    durationSec: 6,
    frameNodeIds: ['video1', 'video2'],
    frameLabels: ['第 1 镜', '第 2 镜'],
  });
  expect(r.frames).toEqual([local(path.join(dir, '图片/原图.png')), local(path.join(dir, poster(2)))]);
});
test('旧项目优先分镜，按镜号而不是文件名字典序排列，缺字段不推测时长', async () => {
  const dir = await project('旧项目', {});
  await fs.writeFile(path.join(dir, '.workbench/canvas.json'), '{');
  await save(path.join(dir, '.workbench/画布.json'), { nodes: [shot(2, { durationSec: null }), shot(10)] });
  for (const n of [10, 2]) await save(path.join(dir, poster(n)), image(n));
  await save(path.join(dir, '图片/角色.png'), image(3));
  const [r] = await projectReels(root, ['旧项目']);
  expect(r.frames).toEqual([2, 10].map((i) => local(path.join(dir, poster(i)))));
  expect(r.durationSec).toBeUndefined();
});
test('只有资产的工程排除缩略图、无效图片及图标，保留真实生成图和场景并去重', async () => {
  const dir = await project('画面', {
    nodes: [{ id: 'a', data: { kind: 'image_gen', mediaRel: '素材/想法.png' } }],
  });
  const entries = [
    ['图片/icon_256.png', image(140)],
    ['图片/小印.png', image(3, 32, 32)],
    ['图片/不是图片.jpg', Buffer.from('text')],
    ['图片/说明.txt', image(3)],
    ['图片/图片2_门.png', image(7)],
    ['图片/门的海报.png', image(22)],
    ['图片/损坏.png', image(23).subarray(0, 33)],
    ['图片/场景/门拷贝.png', image(7)],
    ['图片/场景/塔.png', image(5)],
    ['素材/想法.png', image(8)],
  ] as const;
  await Promise.all(entries.map(([p, b]) => save(path.join(dir, p), b)));
  const [r] = await projectReels(root, ['画面']);
  expect(r.frames).toEqual(
    ['素材/想法.png', '图片/图片2_门.png', '图片/门的海报.png', '图片/场景/塔.png'].map((rel) =>
      local(path.join(dir, rel))
    )
  );
  expect(r.shotCount).toBe(0);
  expect(r.durationSec).toBeUndefined();
  expect(r.frameNodeIds).toEqual(['', '', '', '']);
  expect(r.frameLabels).toEqual(['预览图 1', '预览图 2', '预览图 3', '预览图 4']);
});
test('不访问工程之外的路径、网络资源、目录链接或伪装的项目', async () => {
  const other = await project('相邻', { nodes: [] });
  const outside = path.join(other, '图片/纸张.png');
  await save(outside, image(11));
  const entries = [
    '../相邻/图片/纸张.png',
    local(outside),
    'https://example.invalid/file.png',
    'file://localhost/纸张.png',
    '素材/链接/纸张.png',
    outside,
  ];
  const dir = await project('本项目', { nodes: entries.map((x, i) => shot(i, { posterRel: x })) });
  await fs.mkdir(path.join(dir, '素材'));
  await fs.symlink(path.join(other, '图片'), path.join(dir, '素材/链接'), 'junction');
  await fs.symlink(other, path.join(root, '转接'), 'junction');
  const reels = await projectReels(root, ['本项目', '相邻/图片', '..', '转接', '不存在']);
  for (const r of reels) expect(r.frames).toEqual([]);
  expect(await fs.readdir(root)).not.toContain('不存在');
});
test('批量浏览 40 个工程保持请求顺序，个别损坏不会阻塞其余项目', async () => {
  const names = Array.from({ length: 40 }, (_, i) => '单元' + i);
  await Promise.all(
    names.map(async (name, i) => {
      const dir = await project(name, { nodes: [shot(1)] });
      await save(path.join(dir, poster(1)), image(80 + i));
    })
  );
  const requests = ['找不到', ...names.reverse(), names[5]];
  const reels = await projectReels(root, requests);
  expect(reels.map((r) => r.name)).toEqual(requests);
  expect(
    reels
      .slice(1)
      .every(
        (r) =>
          r.frames.length === 1 &&
          r.shotCount === 1 &&
          r.frames[0] === local(path.join(root, r.name, poster(1)))
      )
  ).toBe(true);
  expect(reels[0].frames).toHaveLength(0);
  expect(await projectReels(root, [])).toEqual([]);
});
test('大体积工程描述从分镜目录降级读取，不写入原工程且忽略无关缓存', async () => {
  const dir = await project('长片', { nodes: [] });
  const doc = path.join(dir, '.workbench/canvas.json');
  await fs.truncate(doc, 6 * 1024 * 1024);
  await save(path.join(dir, '图片/验收/镜头5.png'), image(21));
  await save(path.join(dir, '图片/分镜首帧/镜头08.png'), image(7));
  const [r] = await projectReels(root, ['长片']);
  expect(r.frames).toEqual([local(path.join(dir, '图片/分镜首帧/镜头08.png'))]);
  expect(r.frameLabels).toEqual(['第 8 镜']);
  expect((await fs.stat(doc)).size).toBe(6 * 1024 * 1024);
});

test('单项目逐镜浏览最多六十张，长时间线均匀覆盖开头、中段及结尾', async () => {
  const ids = Array.from({ length: 121 }, (_, i) => i + 1);
  const dir = await project('长镜头表', { nodes: [...ids.map((n) => shot(n)), editor(ids, 1)] });
  await Promise.all(ids.map((n) => save(path.join(dir, poster(n)), image(n))));
  const [row] = await projectReels(root, ['长镜头表'], { detail: true });
  const selected = Array.from({ length: 60 }, (_, i) => 1 + Math.round((120 * i) / 59));
  expect(row.frames).toEqual(selected.map((i) => local(path.join(dir, poster(i)))));
  expect(row.frameLabels).toHaveLength(60);
  expect(row.frameNodeIds).toEqual(selected.map((i) => 'video' + i));
  expect(row.shotCount).toBe(121);
  expect(row.durationSec).toBe(121);
  await save(path.join(dir, '.workbench/canvas.json'), { nodes: [] });
  const [fallback] = await projectReels(root, ['长镜头表']);
  expect(fallback.shotCount).toBe(121);
  expect(fallback.frames).toHaveLength(8);
  expect(fallback.frameLabels?.at(-1)).toBe('第 121 镜');
  expect(fallback.durationSec).toBeUndefined();
});
