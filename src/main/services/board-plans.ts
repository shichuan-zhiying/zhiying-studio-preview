import path from 'node:path';
import { createHash } from 'node:crypto';
import { atomicWriteJson, readJsonSafe, withFileLock } from '@main/storage/atomic';
import { proposalFromText, type CanvasPlanRequest } from '@shared/canvas-plan';
import type { CanvasAgentGraphResult } from '@shared/canvas-types';

export function validateRequest(q: CanvasPlanRequest) {
  if (
    !q ||
    typeof q.id !== 'string' ||
    !/^[\da-f]{32}$/.test(q.id) ||
    typeof q.instruction !== 'string' ||
    !q.instruction.trim() ||
    q.instruction.length > 8000 ||
    typeof q.board !== 'string' ||
    !q.board ||
    q.board.length > 200 ||
    typeof q.reference !== 'string' ||
    q.reference.length > 12500
  )
    throw Error('请检查当前画布和要求，单次输入最多 8000 字。');
}
type Record = { request: CanvasPlanRequest; response: string; ratio: string; when: string };
function toPlan(item: Record): CanvasAgentGraphResult {
  return { ...proposalFromText(item.response, item.request, item.ratio), when: item.when };
}
function planFile(dir: string, board: string) {
  if (typeof board !== 'string' || !board || board.length > 200) throw Error('未选择画布。');
  return path.join(
    dir,
    '.workbench',
    '画布助手',
    createHash('sha256').update(board).digest('hex').slice(0, 28) + '.json'
  );
}
async function read(dir: string, board: string) {
  const entries = await readJsonSafe<Record[]>(planFile(dir, board), []);
  if (!Array.isArray(entries)) throw Error('无法读取历史方案，请检查项目文件。');
  return entries
    .filter((r) => {
      try {
        validateRequest(r?.request);
        return (
          r.request.board === board &&
          typeof r.response === 'string' &&
          r.response.length <= 100000 &&
          typeof r.when === 'string' &&
          Number.isFinite(Date.parse(r.when))
        );
      } catch {
        return false;
      }
    })
    .slice(-24);
}
export async function listBoardPlans(dir: string, board: string) {
  return (await read(dir, board)).map(toPlan);
}
export async function storeBoardPlan(dir: string, request: CanvasPlanRequest, ratio: string, reply: string) {
  validateRequest(request);
  if (!reply?.trim()) throw Error('写作模型没有返回文字，请重试。');
  if (reply.length > 100000) throw Error('模型回复过长，请按场景拆分需求。');
  const file = planFile(dir, request.board);
  return withFileLock(file + '.history', async () => {
    const records = await read(dir, request.board);
    const prior = records.find((item) => item.request.id === request.id);
    if (prior) return toPlan(prior);
    const entry: Record = {
      request: { board: request.board, id: request.id, instruction: request.instruction, reference: '' },
      ratio,
      response: reply,
      when: new Date().toISOString(),
    };
    await atomicWriteJson(file, [...records.slice(-23), entry]);
    return toPlan(entry);
  });
}
export async function forgetBoardPlan(dir: string, board: string, id: string) {
  const file = planFile(dir, board);
  return withFileLock(file + '.history', async () => {
    const remaining = (await read(dir, board)).filter((item) => item.request.id !== id);
    await atomicWriteJson(file, remaining);
    return remaining.map(toPlan);
  });
}
