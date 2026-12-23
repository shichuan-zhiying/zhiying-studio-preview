import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runBrainTurn, type BrainTurnParams } from '@main/ai/brain-engine';
// @ts-expect-error The embedded workbench is a standalone ESM app.
import { codexTurn, agyTurn } from '../resources/drama-workbench-engine/lib/chat.mjs';
const mocks = vi.hoisted(() => ({ run: vi.fn(), exec: vi.fn() }));
vi.mock('@main/ai/runner', () => ({ runCliCommand: mocks.exec }));
vi.mock('@main/ai/account-detector', () => ({
  resolveCliExecutable: async (kind: string) => kind + '.cmd',
  fetchAgyQuota: vi.fn(),
}));
vi.mock('../resources/drama-workbench-engine/lib/runners.mjs', () => ({ run: mocks.run }));

type Options = { cwd: string; input: string; onLine: (text: string) => void };
const cfg = {
  mock: false,
  claude: { timeoutMinutes: 1 },
  codex: { command: 'codex.cmd' },
  agyWriter: { model: 'gemini-example' },
  writer: { engine: 'codex' },
};
let cwd: string;
const make = (kind: 'agy' | 'codex' = 'codex') =>
  ({
    cwd,
    session: { started: false, id: '' },
    prompt: '让雨停下',
    guide: '制作说明',
    readOnly: false,
    provider: {
      protocol: 'cli_bridge',
      cliKind: kind,
      selectedModel: kind === 'agy' ? 'gemini-example' : '',
    },
    enabledSkills: [],
    skillsDir: cwd,
  }) as unknown as BrainTurnParams;
beforeEach(async () => {
  cwd = await fs.mkdtemp(path.join(os.tmpdir(), '制片 试写 '));
});
afterEach(async () => {
  vi.resetAllMocks();
  await fs.rm(cwd, { recursive: true, force: true });
});
const answer = async (_exe: string, args: string[], opt: Options) => {
  expect(opt.cwd).toBe(cwd);
  opt.onLine(JSON.stringify({ type: 'thread.started', thread_id: 'episode-1' }));
  opt.onLine(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '写入文档' } }));
  await fs.writeFile(args[args.indexOf('-o') + 1], '雨停了。', 'utf8');
};
test('对话区 Codex 首次写作、同会话只读复核和临时输出清理', async () => {
  const params = make();
  mocks.run.mockImplementation(answer);
  expect(await codexTurn(cfg, params)).toBe('雨停了。');
  let [exe, args, opt] = mocks.run.mock.calls[0];
  expect(exe).toBe('codex.cmd');
  expect(args).toEqual(
    expect.arrayContaining([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '-C',
      cwd,
      '-s',
      'workspace-write',
      '-',
    ])
  );
  expect(opt.input).toContain(params.guide);
  expect(params.session).toEqual({ started: true, id: 'episode-1' });
  expect(await codexTurn(cfg, { ...params, readOnly: true })).toBe('雨停了。');
  [, args, opt] = mocks.run.mock.calls[1];
  expect(args.slice(0, 2)).toEqual(['exec', 'resume']);
  expect(args.slice(-4)).toEqual(['-c', 'sandbox_mode=read-only', 'episode-1', '-']);
  expect(opt.input).toBe(params.prompt);
  expect(await fs.readdir(path.join(cwd, '.workbench'))).toEqual([]);
});
test('画布写作节点也读取最终回复，并在任务失败时清理输出', async () => {
  mocks.exec
    .mockImplementationOnce(answer)
    .mockImplementationOnce(async (e: string, a: string[], o: Options) => {
      await answer(e, a, o);
      throw new Error('连接中断');
    });
  const params = make();
  params.readOnly = true;
  expect(await runBrainTurn(params)).toBe('雨停了。');
  expect(mocks.exec.mock.calls[0][1]).toContain('read-only');
  await expect(runBrainTurn(params)).rejects.toThrow('连接中断');
  expect(mocks.exec).toHaveBeenCalledTimes(2);
  expect(await fs.readdir(path.join(cwd, '.workbench'))).toEqual([]);
});
test('Codex 只读检查不能把空结果当作完成，也不能掩盖额度错误', async () => {
  mocks.exec.mockResolvedValue({});
  mocks.run.mockResolvedValue({});
  const read = { ...make(), readOnly: true };
  await expect(codexTurn(cfg, read)).rejects.toThrow('没有返回');
  await expect(runBrainTurn(read)).rejects.toThrow('没有返回');
  mocks.run.mockImplementationOnce(async (_e: string, _a: string[], o: Options) => {
    o.onLine(JSON.stringify({ type: 'turn.failed', error: { message: '额度不足' } }));
  });
  await expect(codexTurn(cfg, read)).rejects.toThrow('额度不足');
});
test('Antigravity 只在选择模型后发起，首轮写入项目、复核只读、续接同一会话', async () => {
  const params = make('agy');
  await expect(agyTurn({ ...cfg, agyWriter: { model: '' } }, params)).rejects.toThrow('请先选择');
  expect(mocks.run).not.toHaveBeenCalled();
  mocks.run.mockImplementation(async (_e: string, _a: string[], o: Options) => {
    o.onLine(JSON.stringify({ conversation_id: 'agy-episode-1' }));
    o.onLine(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: '雨停了。' } }));
  });
  expect(await agyTurn(cfg, params)).toBe('雨停了。');
  expect(mocks.run.mock.calls[0][1]).toEqual(
    expect.arrayContaining(['--model', 'gemini-example', '--mode', 'accept-edits'])
  );
  expect(params.session.id).toBe('agy-episode-1');
  expect(await agyTurn(cfg, { ...params, readOnly: true })).toBe('雨停了。');
  expect(mocks.run.mock.calls[1][1]).toEqual(
    expect.arrayContaining(['--conversation', 'agy-episode-1', '--mode', 'plan'])
  );
});
test('两条写作路径收到中断时不暗中重复提交，也不切换其他模型', async () => {
  mocks.run.mockRejectedValue(new Error('ECONNRESET'));
  mocks.exec.mockRejectedValue(new Error('ETIMEDOUT'));
  await expect(agyTurn(cfg, make('agy'))).rejects.toThrow('ECONNRESET');
  await expect(runBrainTurn(make('agy'))).rejects.toThrow('ETIMEDOUT');
  expect(mocks.run).toHaveBeenCalledTimes(1);
  expect(mocks.exec).toHaveBeenCalledTimes(1);
});
