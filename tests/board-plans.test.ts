import { expect, test } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { contextForPlan, planPosition, proposalFromText } from '@shared/canvas-plan';
import { forgetBoardPlan, listBoardPlans, storeBoardPlan } from '@main/services/board-plans';

const request = {
  id: 'a'.repeat(32),
  board: 'board_1',
  instruction: '写一段雨夜',
  reference: '引用的保密段落',
};
const nodes = [
  {
    id: 'a',
    title: '信封',
    kind: 'image_gen',
    prompt: '光斑',
    modelId: 'abc',
    generateCount: 4,
    mediaRel: 'forged.png',
  },
  { id: 'b', title: '合信', kind: 'video_gen', prompt: '合上信件', durationSec: 5 },
];
const edges = [{ source: 'a', target: 'b' }];
const plan = proposalFromText('先看预览。\n' + JSON.stringify({ nodes, edges }), request, '16:9');
test('方案引用项目画幅，过滤模型附加的计费、状态和文件参数', () => {
  expect(plan.reply).toBe('先看预览。');
  expect(plan.nodes).toHaveLength(2);
  expect(plan.nodes[0].data).toMatchObject({ aspectRatio: '16:9', status: 'idle', generateCount: 1 });
  expect(plan.nodes[0].data).not.toHaveProperty('mediaRel');
  expect(plan.nodes[0].data).not.toHaveProperty('modelId');
  expect(plan.edges[0].source).toBe(plan.nodes[0].id);
});
test('用最新画布的下沿排布，不能重复叠加', () => {
  const existing = { ...plan.nodes[0], id: 'manual', position: { x: -20, y: 3800 } };
  const positioned = planPosition(plan, [existing], 'manual');
  expect(positioned[0].position.y).toBeGreaterThan(4200);
  expect(positioned[1].position.x).toBeGreaterThan(positioned[0].position.x);
  expect(() => planPosition(plan, positioned, 'manual')).toThrow(/已有/);
});
test('重复、成环和错误节点从不落板', () => {
  for (const graph of [
    { nodes, edges: [...edges, { source: 'b', target: 'a' }] },
    { nodes, edges: [{ source: 'ghost', target: 'a' }] },
    { nodes: [...nodes, nodes[1]], edges },
    { nodes: [{ id: 'a', kind: 'unrecognized' }], edges: [] },
    { nodes: [nodes[0], { ...nodes[1], durationSec: 60 }], edges },
  ]) {
    const out = proposalFromText(JSON.stringify(graph), request);
    expect(out.reply).toContain('没有改动画布');
    expect(out.nodes).toHaveLength(0);
  }
});
test('引用重点遵守选区，长摘要如实反馈', () => {
  const array = Array.from({ length: 25 }, (_, i) => ({
    ...plan.nodes[0],
    id: String(i),
    data: { ...plan.nodes[0].data, title: '道具 ' + i, prompt: '字'.repeat(1000) },
  }));
  const sel = new Set(['21']);
  expect(contextForPlan(array, sel, 'selection')).toMatchObject({
    used: 1,
    reference: expect.stringContaining('道具 21'),
    trimmed: true,
  });
  const all = contextForPlan(array, sel, 'all');
  expect(all.reference.startsWith('1. 道具 21')).toBe(true);
  expect(all.used).toBeLessThan(all.available);
  expect(all.reference.length).toBeLessThan(12500);
  expect(contextForPlan(array, sel, 'none').reference).toBe('');
});
test('每板独立，重开读取，历史不保存整段输入参考或写入画布文件', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zhiying-plan-'));
  try {
    const q = { ...request, board: 'board-2' };
    await Promise.all([
      storeBoardPlan(tmp, request, '16:9', JSON.stringify({ nodes, edges })),
      storeBoardPlan(tmp, request, '16:9', '重复提交'),
      storeBoardPlan(tmp, q, '9:16', '另一张画布'),
    ]);
    const list = await listBoardPlans(tmp, request.board);
    expect(list.length).toBe(1);
    expect(list[0].nodes[0].data.aspectRatio).toBe('16:9');
    expect((await listBoardPlans(tmp, q.board))[0].reply).toBe('另一张画布');
    const dir = path.join(tmp, '.workbench', '画布助手');
    for (const file of await fs.readdir(dir))
      expect(await fs.readFile(path.join(dir, file), 'utf8')).not.toContain('引用的保密段落');
    expect(await fs.readdir(path.join(tmp, '.workbench'))).toEqual(['画布助手']);
    expect(await forgetBoardPlan(tmp, request.board, request.id)).toEqual([]);
    expect(await listBoardPlans(tmp, q.board)).toHaveLength(1);
  } finally {
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
