import { beforeEach, afterEach, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
// @ts-expect-error The embedded workbench is a standalone ESM app.
import * as engine from '../resources/drama-workbench-engine/lib/document-desk.mjs';
const {
  atomicDocument,
  storeDesk,
  openDesk,
  saveEditedDocument,
  readSnapshot,
}=engine;
const story = { file: '剧本/剧本.md' },
  board = { file: '提示词/分镜.md' };
let dir: string, source: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio read '));
  source = path.join(dir, story.file);
  await atomicDocument(source, '剧本 A');
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));
test('手动草稿、总批注、划词批注只存到当前文档，能独立取回和清除', async () => {
  const { base } = await openDesk(dir, story);
  const d = { base, overall: '更改开场', notes: [{ quote: '剧本', note: '改成室内' }], text: '' };
  await storeDesk(dir, story, d);
  expect((await openDesk(dir, story)).draft).toMatchObject(d);
  expect((await openDesk(dir, board)).draft).toBeNull();
  expect(await fs.readFile(source, 'utf8')).toBe('剧本 A');
  await storeDesk(dir, story, { text: null });
  expect((await openDesk(dir, story)).draft).toBeNull();
});
test('更新过的正文不能被旧草稿覆盖，并发写入只有一份获准', async () => {
  const { base } = await openDesk(dir, story);
  const save = (text: string) => atomicDocument(source, text);
  const results: { ok?: boolean; conflict?: boolean }[] = await Promise.all(
    ['剧本 B', '剧本 C'].map((text) => saveEditedDocument(dir, story, { text, base }, save))
  );
  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.filter((r) => r.conflict)).toHaveLength(1);
  const current = (await openDesk(dir, story)).text;
  expect(['剧本 B', '剧本 C']).toContain(current);
  expect(await saveEditedDocument(dir, story, { base, text: current }, save)).toMatchObject({ ok: true });
});
test('历史仅列出内容各异的旧版本，按本机快照规则读取原文', async () => {
  const versions = path.join(dir, '.workbench', '版本');
  for (const [i, text] of ['旧稿一', '旧稿一', '旧稿二', '剧本 A'].entries()) {
    await atomicDocument(path.join(versions, '2026-01-02T03-04-0' + i + '-012Z', story.file), text);
  }
  const { history } = await openDesk(dir, story);
  expect(history).toHaveLength(2);
  expect(await readSnapshot(dir, story, history[0].id)).toBe('旧稿二');
  expect(await readSnapshot(dir, story, history[1].id)).toBe('旧稿一');
  await expect(readSnapshot(dir, story, '无效的版本')).rejects.toThrow('版本');
});
test('快速切换页面时依照编辑先后顺序落盘，草稿与正文相同就不提示恢复', async () => {
  const { base } = await openDesk(dir, story);
  await Promise.all(['1', '12', '123', '1234'].map((text) => storeDesk(dir, story, { base, text })));
  expect((await openDesk(dir, story)).draft.text).toBe('1234');
  await atomicDocument(source, '1234');
  expect((await openDesk(dir, story)).draft.text).toBeNull();
});
