import { afterEach, beforeEach, test, expect } from 'vitest';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CredentialVault } from '@main/security/vault';
import { buildEnhancedEnv } from '@main/ai/runner';
// @ts-expect-error The embedded workbench is a standalone ESM app.
import * as engine from '../resources/drama-workbench-engine/lib/private-config.mjs';
const {
  readConfig,
  writeConfig,
  editMediaConfig,
  verifyDestination,
}=engine;

const testStore = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (s: string) => Buffer.from(s).reverse(),
  decryptStringAsync: async (b: Buffer) => ({
    result: Buffer.from(b).reverse().toString('utf8'),
    shouldReEncrypt: false,
  }),
};
let dir: string, file: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'local-setup '));
  file = path.join(dir, 'test.json');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});
test('没有系统加密时只保存官方客户端的选项，不能把可选密钥降级存盘', async () => {
  const pref = { current: { providerId: 'codex-official', model: '' } };
  await writeConfig(file, pref, null);
  await expect(writeConfig(file, { providers: [{ apiKey: 'example' }] }, null)).rejects.toThrow('未保存');
  expect(await readConfig(file, null)).toEqual(pref);
  const store = new CredentialVault(path.join(dir, 'other.json'));
  await expect(store.setSecret('provider', 'example')).rejects.toThrow('未保存');
  expect(await store.hasSecret('provider')).toBe(false);
});
test('存盘和重新加载、移除其中一个服务不影响其他服务', async () => {
  const old = editMediaConfig({}, 'openai', 'demo-image', 'https://example.invalid');
  const both = editMediaConfig(old, 'ark', 'demo-video', '');
  await writeConfig(file, both, testStore);
  expect(await readFile(file, 'utf8')).not.toContain('demo-image');
  const result = await readConfig(file, testStore);
  expect(result).toEqual(both);
  expect(editMediaConfig(result, 'openai', '', '', true)).toEqual({ arkApiKey: 'demo-video' });
  expect(editMediaConfig(result, 'ark', '', '', true)).toEqual(old);
  expect(() => verifyDestination('https://a.invalid', 'https://b.invalid', '')).toThrow('重新填写');
  expect(() => verifyDestination('https://a.invalid', 'https://a.invalid/', '')).not.toThrow();
});
test('配置损坏时不使用空配置覆盖原文件', async () => {
  await writeFile(file, '损坏的内容');
  await expect(readConfig(file, testStore)).rejects.toThrow('原文件已保留');
  await expect(writeConfig(file, {}, testStore)).rejects.toThrow('停止覆盖');
  expect(await readFile(file, 'utf8')).toBe('损坏的内容');
});
test('写作客户端的环境排除生图和视频配置，仅传递所选写作通道配置', () => {
  const before = process.env;
  try {
    process.env = { ...process.env, OPENAI_API_KEY: 'dummy', ARK_API_KEY: 'dummy', GEMINI_API_KEY: 'dummy' };
    const env = buildEnhancedEnv({ GEMINI_API_KEY: 'selected' });
    expect(env.ARK_API_KEY).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.GEMINI_API_KEY).toBe('selected');
  } finally {
    process.env = before;
  }
});
test('并发保存后，重开密钥库能找到两个写作服务的配置，移除后持久失效', async () => {
  const store = new CredentialVault(file, testStore);
  await Promise.all([store.setSecret('A', 'local-a'), store.setSecret('B', 'local-b')]);
  const fresh = new CredentialVault(file, testStore);
  expect(await fresh.getSecret('A')).toBe('local-a');
  expect(await fresh.getSecret('B')).toBe('local-b');
  await fresh.deleteSecret('A');
  expect(await new CredentialVault(file, testStore).hasSecret('A')).toBe(false);
});
