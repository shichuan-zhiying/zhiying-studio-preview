import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import type { SettingsService } from '@main/services/settings-service';
import type { DramaEngineHost } from '@main/services/drama-engine-host';
import { WritingAccounts, selectableModels } from '@main/services/writing-accounts';

const mocks = vi.hoisted(() => ({ cli: vi.fn(), resolve: vi.fn(), external: vi.fn() }));
vi.mock('electron', () => ({ shell: { openExternal: mocks.external } }));
vi.mock('@main/ai/runner', () => ({ runCliCommand: mocks.cli }));
vi.mock('@main/ai/account-detector', () => ({ resolveCliExecutable: mocks.resolve }));

let temporary: string, service: WritingAccounts, current: { providerId: string; model: string };
const update = vi.fn(async () => {}),
  save = vi.fn(async () => {});
beforeEach(async () => {
  temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-writer-'));
  vi.clearAllMocks();
  vi.stubEnv('ZY_WRITER_AGY', 'test');
  vi.stubEnv('ZY_WRITER_CODEX', 'test');
  current = { providerId: 'agy-official', model: '' };
  const engine = {
    ensureStarted: async () => ({ ready: true, url: 'http://local.invalid' }),
  } as unknown as DramaEngineHost;
  const settings = {
    listProviders: async () => [{ id: 'user-account-agy' }, { id: 'user-account-codex', models: [] }],
    getSettings: async () => ({
      activeBrainMode: 'user_account',
      activeWritingProviderId: 'user-account-agy',
    }),
    saveProvider: save,
    updateSettings: update,
  } as unknown as SettingsService;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: { body?: string }) => {
      if (!url.startsWith('http://local.invalid/api/providers'))
        throw Error('Only fake provider settings are allowed');
      if (options.body) current = JSON.parse(options.body);
      return Response.json({ current });
    })
  );
  mocks.resolve.mockImplementation(async (k: string) => k + '.exe');
  mocks.cli.mockImplementation(async (_: string, args: string[]) => ({
    stdout:
      args[0] === 'models' ? 'gemini-a-medium\ngemini-a-high' : args[0] === 'login' ? 'Signed in' : 'ZY_OK',
    stderr: '',
  }));
  service = new WritingAccounts(temporary, engine, settings);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  if (temporary) await fs.rm(temporary, { recursive: true, force: true });
});
test('没有安装工具时只展示指南，不执行登录、安装或模型请求', async () => {
  mocks.resolve.mockResolvedValue(null);
  const info = await service.act('agy', 'status');
  expect(info.installed || info.signedIn).toBe(false);
  expect(mocks.cli).not.toHaveBeenCalled();
  await service.act('codex', 'guide');
  expect(mocks.external).toHaveBeenCalledWith('https://learn.chatgpt.com/docs/codex/cli');
  expect(mocks.cli).not.toHaveBeenCalled();
});
test('只选择实际枚举的 Gemini 模型，两处选择同步且不自动试写', async () => {
  expect(selectableModels('gemini-a-medium\ngemini-a-medium\nother\ngemini-b-low\n')).toEqual([
    'gemini-a-medium',
    'gemini-b-low',
  ]);
  const check = await service.act('agy', 'status');
  expect(check.active).toBe(false);
  await expect(service.act('agy', 'select', 'gemini-unknown')).rejects.toThrow(/可用/);
  const selected = await service.act('agy', 'select');
  expect(selected.model).toBe('gemini-a-medium');
  expect(current.model).toBe('gemini-a-medium');
  expect(update).toHaveBeenCalledWith(
    expect.objectContaining({ activeWritingProviderId: 'user-account-agy', writerChoice: 'agy' })
  );
  expect(mocks.cli.mock.calls.every((c) => ['login', 'models'].includes(c[1][0]))).toBe(true);
});
test('ChatGPT 切换使用 Codex 默认模型，测试只发送固定文本', async () => {
  const selected = await service.act('codex', 'select');
  expect(selected.model).toBe('');
  expect(current.providerId).toBe('codex-official');
  expect(mocks.cli.mock.calls).toHaveLength(1);
  expect(mocks.cli.mock.calls[0][1]).toEqual(['login', 'status']);
  expect((await service.act('codex', 'test')).verified).toBe(true);
  const last = mocks.cli.mock.calls.at(-1)!;
  expect(last[1]).toContain('read-only');
  expect(last[2].input).toContain('ZY_OK');
  expect(last[2].cwd.startsWith(temporary)).toBe(true);
});
test('未登录时不覆盖当前选择，不返回账号输出', async () => {
  mocks.cli.mockResolvedValue({ stdout: 'not logged in test-profile', stderr: '' });
  const response = await service.act('codex', 'status');
  expect(response.signedIn).toBe(false);
  expect(JSON.stringify(response)).not.toContain('test-profile');
  await expect(service.act('codex', 'select')).rejects.toThrow(/登录/);
  expect(update).not.toHaveBeenCalled();
});
test('一端写入失败时，工作台和画布回到之前的选择', async () => {
  update.mockRejectedValueOnce(new Error('disk'));
  await expect(service.act('codex', 'select')).rejects.toThrow(/保存失败/);
  expect(current.providerId).toBe('agy-official');
  expect(save).toHaveBeenCalledTimes(2);
});
