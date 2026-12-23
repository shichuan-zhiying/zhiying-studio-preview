import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CanvasService } from '@main/services/canvas-service';
import { placeNewWorkflowNodes } from '@main/services/canvas-sync-layout';
import { layoutAutoWorkflowZone, computeAutoWorkflowZoneBounds, estimateNodeBoxSize } from '@shared/canvas-dag';
import { AUTO_WORKFLOW_BOARD_ID, type CanvasFlowNode, type CanvasNodeData } from '@shared/canvas-types';

const name = '临时组单';
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    expect(path.dirname(root)).toBe(path.resolve(os.tmpdir()));
    await fs.rm(root, { recursive: true, force: true });
  }
});

async function studio() {
  const root = await fs.mkdtemp(path.join(path.resolve(os.tmpdir()), 'zy-canvas-resync-'));
  roots.push(root);
  const dir = path.join(root, name), state = path.join(dir, '.workbench');
  await fs.mkdir(state, { recursive: true });
  await fs.mkdir(path.join(dir, '提示词'));
  const service = new CanvasService({
    settingsService: { getSettings: async () => ({ projectsDir: root }) },
  } as unknown as ConstructorParameters<typeof CanvasService>[0]);
  return {
    sync: () => service.syncFromProjectDocs(name),
    video: (text: string) => fs.writeFile(path.join(dir, '提示词', '视频提示词.md'), text),
    image: (text: string) => fs.writeFile(path.join(dir, '提示词', '图片提示词.md'), text),
    read: (file: string) => fs.readFile(path.join(state, file), 'utf8'),
    legacy: (nodes: CanvasFlowNode[]) =>
      fs.writeFile(path.join(state, 'canvas.json'), JSON.stringify({ nodes, edges: [], schemaVersion: 1 })),
    save: (nodes: CanvasFlowNode[], edges: { id: string; source: string; target: string }[] = []) =>
      service.saveCanvas(name, {
        schemaVersion: 2, nodes, edges, updatedAt: '', activeBoardId: AUTO_WORKFLOW_BOARD_ID,
        viewport: { x: -17, y: 31, zoom: 0.55 },
        boards: [
          { id: AUTO_WORKFLOW_BOARD_ID, role: 'auto_workflow', name: '自动化工作流区', nodes, edges },
          { id: 'sketch', role: 'manual', name: '自由草图', nodes: [manual], edges: [] },
        ],
      }),
  };
}
function card(id: string, data: Partial<CanvasNodeData>, x = 0, y = 0): CanvasFlowNode {
  return {
    id, type: 'studioNode', position: { x, y },
    data: { kind: 'image_gen', prompt: '', title: id, status: 'idle', zone: 'auto_workflow', ...data },
  };
}
const manual = card('sketch_abc', { zone: 'manual', kind: 'text', prompt: '手写' }, -113, 32);
const group = (n: number, start: number, end: number) => card('sync_vid_' + n, {
  kind: 'video_gen', stepBadge: '视频第 ' + n + ' 组', title: '第' + n + '组（' + start + '秒到' + end + '秒）',
  prompt: '镜头向前。', durationSec: 5, aspectRatio: '16:9', threeViewLock: false,
});
const videoText = (nodes: CanvasFlowNode[]) =>
  nodes.map(({ data }) => '## ' + data.title + '\n' + data.prompt + '\n').join('');
const byId = (nodes: CanvasFlowNode[], id: string) => nodes.find((n) => n.id === id)!;
const shape = (n: CanvasFlowNode) => n.data.previewImageUrl && n.data.kind === 'image_gen'
  ? { width: 420, height: 448 }
  : estimateNodeBoxSize(n);
function checkClear(nodes: CanvasFlowNode[]) {
  for (const [i, a] of nodes.entries()) {
    for (const b of nodes.slice(i + 1)) {
      const ax = a.position.x, ay = a.position.y, bx = b.position.x, by = b.position.y;
      const A = shape(a), B = shape(b);
      expect(ax + A.width <= bx || bx + B.width <= ax || ay + A.height <= by || by + B.height <= ay,
        a.id + ' and ' + b.id).toBe(true);
    }
  }
}

it('扩充分镜时固定旧图、旧视频和剪辑器，保留手排轨道并从旧版标题恢复时长', async () => {
  const s = await studio();
  const images = Array.from({ length: 14 }, (_, i) => card('sync_img_' + (i + 1), {
    title: '参考' + (i + 1), prompt: '红纸扇', aspectRatio: '16:9', stepBadge: '@图片' + (i + 1),
  }));
  let t = 0;
  const shots = [8, 11, 13, 7, 6.5, 6, 12, 9, 17, 8.5, 14, 10, 1.25, 2.75]
    .map((d, i) => {
      const start = t;
      t += d;
      return group(i + 1, start, t);
    });
  const old = layoutAutoWorkflowZone([...images.slice(0, 8), ...shots.slice(0, 12)]).nodes;
  const x = byId(old, 'sync_vid_9').position.x + 374;
  const editor = card('my_edit', {
    kind: 'editor', timelineEdited: true,
    timelineClips: [{ id: 'segment', sourceNodeId: 'sync_vid_1', startSec: 1.2, durationSec: 2.7, title: '选段' }],
  }, x, 144);
  old.push(editor);
  const edges = [{ id: 'e_v_edit_link', source: 'sync_vid_1', target: editor.id }];
  const previous = await s.save(old, edges);
  const original = await s.read('canvas.json');
  await s.image(images.map((n) => '### ' + n.data.stepBadge + ' · ' + n.data.title + '\n红纸扇\n').join(''));
  await s.video(videoText(shots));
  const result = await s.sync();
  expect(result.viewport).toEqual(previous.viewport);
  expect(result.boards?.[1].nodes).toEqual([manual]);
  expect(result.edges).toContainEqual(edges[0]);
  expect(byId(result.nodes, editor.id)).toEqual(editor);
  for (const n of old) expect(byId(result.nodes, n.id).position).toEqual(n.position);
  checkClear(result.nodes);
  const zone = computeAutoWorkflowZoneBounds(result.nodes)!;
  expect(zone.videoZone!.x - zone.imageZone!.x - zone.imageZone!.width).toBeGreaterThanOrEqual(80);
  const lengths = result.nodes.filter((n) => n.data.kind === 'video_gen').map((n) => n.data.durationSec!);
  expect(lengths.reduce((a, b) => a + b, 0)).toBe(t);
  expect(result.nodes.some((n) => n.data.syncConflict)).toBe(false);
  const again = await s.sync();
  expect(again.nodes.map((n) => n.position)).toEqual(result.nodes.map((n) => n.position));
  expect(await s.read('versions/旧版同步前画布.json')).toBe(original);
  expect(JSON.parse(await s.read('versions/同步前画布.json')).nodes).toHaveLength(29);
});

it('旧版自定义时长、标题、画幅与提示分别保留，冲突可单独处理且不会反复出现', async () => {
  const s = await studio();
  const a = group(1, 0, 10), b = group(3, 10, 16), c = group(7, 16, 20);
  await s.video(videoText([a, b, c]));
  Object.assign(a.data, { durationSec: 2.3, title: '自定义版本', prompt: '向左', aspectRatio: '9:16' });
  Object.assign(b.data, { generationSec: 9, modelId: 'demo' });
  Object.assign(c.data, { status: 'done', generatedFiles: ['视频/已选.mp4'] });
  await s.save(layoutAutoWorkflowZone([a, b, c]).nodes);
  const first = await s.sync();
  expect(first.nodes[0].data).toMatchObject({
    ...a.data, syncConflict: true,
    importedBase: {
      durationSec: 10, title: '第1组（0秒到10秒）', aspectRatio: '16:9', prompt: '镜头向前。',
      conflictFields: ['prompt', 'title', 'durationSec', 'aspectRatio'],
    },
  });
  for (const node of first.nodes.slice(1)) {
    expect(node.data).toMatchObject({ durationSec: 5, syncConflict: true, importedBase: { conflictFields: ['durationSec'] } });
  }
  const waiting = (await s.sync()).nodes;
  expect(waiting[0].data.importedBase).toEqual(first.nodes[0].data.importedBase);
  waiting[0].data.syncConflict = false;
  Object.assign(waiting[1].data, { durationSec: 6, syncConflict: false });
  await s.save(waiting);
  const next = await s.sync();
  expect(next.nodes[0].data).toMatchObject({ durationSec: 2.3, prompt: '向左', syncConflict: false });
  expect(next.nodes[1].data).toMatchObject({ durationSec: 6, generationSec: 9, syncConflict: false });
  expect(next.nodes[2].data.syncConflict).toBe(true);
});

it('旧版单画布按原坐标分流，文档缺时长时不从动作秒数推测剪辑长度', async () => {
  const s = await studio();
  const legacy = group(1, 0, 8.25);
  legacy.position = { x: -218, y: 114 };
  await s.legacy([legacy, manual]);
  const original = await s.read('canvas.json');
  await s.video(videoText([legacy]));
  const first = await s.sync();
  expect(first.nodes[0].position).toEqual(legacy.position);
  expect(first.nodes[0].data.durationSec).toBe(8.25);
  expect(first.boards?.[1].nodes[0].position).toEqual(manual.position);
  await s.video('## 第1组 侧面\n0.2 秒抬头，8 秒收住。');
  expect((await s.sync()).nodes[0].data.durationSec).toBe(8.25);
  expect(await s.read('versions/旧版同步前画布.json')).toBe(original);
});

it('现代组单保持三方合并，已独立调整成 5 秒的节点不适用旧版修补', async () => {
  const s = await studio();
  const a = group(1, 0, 9), b = group(2, 9, 17);
  await s.video(videoText([a, b]));
  const first = await s.sync();
  first.nodes[0].data.durationSec = 5;
  Object.assign(first.nodes[1].data, { status: 'done', generationSec: 12 });
  await s.save(first.nodes);
  expect((await s.sync()).nodes[0].data).toMatchObject({ durationSec: 5, syncConflict: false });
  await s.video(videoText([group(1, 0, 7), group(2, 7, 18)]));
  const revised = await s.sync();
  expect(revised.nodes[0].data).toMatchObject({
    durationSec: 5, title: '第1组（0秒到7秒）', syncConflict: true,
    importedBase: { durationSec: 7, conflictFields: ['durationSec'] },
  });
  expect(revised.nodes[1].data).toMatchObject({ durationSec: 11, generationSec: 12, status: 'stale' });
  const [n] = revised.nodes;
  n.data.prompt = '保留的手动提示';
  n.data.importedBase = { prompt: '镜头向前。', durationSec: 7, title: n.data.title, aspectRatio: '16:9' };
  await s.save(revised.nodes);
  expect((await s.sync()).nodes[0].data).toMatchObject({
    syncConflict: true, prompt: '保留的手动提示', importedBase: { conflictFields: ['prompt'] },
  });
});

it('稀疏编号、毫秒时长、原节点恢复和用户复制的节点均能重新同步', async () => {
  const s = await studio();
  const text = '## 第2组（3.125s）\n屋外\n## 第 9 组（3.125–6.25 秒）\n屋内\n' +
    '## 第11组（6.25 到 7.5）\n关门\n## 第17组 镜头 3-9\n推镜';
  await s.video(text);
  const first = await s.sync();
  expect(first.nodes.map((n) => n.data.durationSec)).toEqual([3.125, 3.125, 1.25, 5]);
  expect(first.nodes[2].data.stepBadge).toBe('视频第 11 组');
  const copy = card('sync_vid_11_duplicated', { kind: 'video_gen', title: '平行版本' }, -700, -80);
  await s.save([...first.nodes, copy]);
  await s.video('## 第2组（3.125s）\n屋外');
  const removed = await s.sync();
  expect(byId(removed.nodes, 'sync_vid_11').data.detached).toBe(true);
  expect(byId(removed.nodes, copy.id)).toEqual(copy);
  await s.video(text);
  expect(byId((await s.sync()).nodes, 'sync_vid_11').data).toMatchObject({ detached: false, stepBadge: '视频第 11 组' });
});

it('无名称图片不吞首行引用，组单更新能撤掉旧引用并保留用户标记', async () => {
  const s = await studio();
  await s.image('### @图片1\n参考物\n### @图片2\n参考图：@图片1\n转身');
  await s.video('## 第1组 镜头 3-9（1.25s 到 4.85s）\n参考图：@图片1');
  const first = await s.sync();
  expect(byId(first.nodes, 'sync_img_1').data).toMatchObject({ title: '图片1', prompt: '参考物' });
  expect(byId(first.nodes, 'sync_vid_1').data.durationSec).toBe(3.6);
  expect(first.edges).toEqual(expect.arrayContaining([
    expect.objectContaining({ source: 'sync_img_1', target: 'sync_img_2' }),
    expect.objectContaining({ source: 'sync_img_1', target: 'sync_vid_1' }),
  ]));
  byId(first.nodes, 'sync_img_2').data.stepBadge = '重画一次';
  await s.save(first.nodes, first.edges);
  await s.image('### @图片1\n参考物');
  await s.video('## 第1组 镜头 3-9（1.25s 到 4.85s）\n无参考');
  const next = await s.sync();
  expect(next.edges).toHaveLength(0);
  expect(byId(next.nodes, 'sync_img_2').data).toMatchObject({ detached: true, stepBadge: '重画一次' });
});

it('真实图片初次测量前为宽图、竖图留位，新增图列不会遮住已有视频或剪辑器', () => {
  const pictures = Array.from({ length: 10 }, (_, i) =>
    card('sync_img_' + (i + 1), { previewImageUrl: 'blob:preview', aspectRatio: i % 2 ? '16:9' : '9:16' }));
  const shot = group(1, 0, 3);
  const editor = card('cut', { kind: 'editor' }, -305, 225);
  const pinned = new Map([[shot.id, shot], [editor.id, editor]]);
  const { nodes } = layoutAutoWorkflowZone([...pictures, shot, group(2, 3, 9)]);
  nodes.push(editor);
  placeNewWorkflowNodes(nodes, pinned);
  checkClear(nodes);
  expect(byId(nodes, shot.id).position).toEqual({ x: 0, y: 0 });
  expect(byId(nodes, editor.id).position).toEqual({ x: -305, y: 225 });
});
