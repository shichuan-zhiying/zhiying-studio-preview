import { beforeEach, expect, it, vi } from 'vitest';
import { WriterSetup } from '@main/services/writer-setup';
const m = vi.hoisted(() => ({ showMessageBox: vi.fn(), cli: vi.fn() }));
vi.mock('electron', () => ({ dialog: { showMessageBox: m.showMessageBox } }));
vi.mock('@main/ai/runner', () => ({ runCliCommand: m.cli }));
const manager = new WriterSetup(async () => '/fake/winget.exe');
beforeEach(() => {
  vi.clearAllMocks();
  m.showMessageBox.mockResolvedValue({ response: 0 });
  m.cli.mockResolvedValue({ exitCode: 0 });
});
it('系统不支持一键安装时提供手动替代，取消或状态检测不安装', async () => {
  const offline = new WriterSetup(async () => '');
  expect(await offline.supported()).toBe(false);
  await expect(offline.install('agy', 'test')).rejects.toThrow(/官方说明/);
  expect(await manager.supported()).toBe(true);
  expect(await manager.install('codex', 'test')).toBe(false);
  expect(m.showMessageBox).toHaveBeenCalledTimes(1);
  expect(m.cli).not.toHaveBeenCalled();
});
it.each([
  ['agy', 'Google.AntigravityCLI'],
  ['codex', 'OpenAI.Codex'],
] as const)('确认后仅请求选定的 %s 官方软件包', async (kind, id) => {
  m.showMessageBox.mockResolvedValue({ response: 1 });
  expect(await manager.install(kind, 'test')).toBe(true);
  expect(m.showMessageBox).toHaveBeenCalledWith(
    expect.objectContaining({ detail: expect.stringContaining(id), defaultId: 0, cancelId: 0 })
  );
  expect(m.cli).toHaveBeenCalledWith(
    '/fake/winget.exe',
    ['install', '--id', id, '--exact', '--source', 'winget', '--disable-interactivity'],
    expect.objectContaining({ cwd: 'test' })
  );
});
it('安装遇阻可重试，保持退出详情只在底层', async () => {
  m.showMessageBox.mockResolvedValue({ response: 1 });
  m.cli.mockRejectedValueOnce(Error('private'));
  await expect(manager.install('agy', 'test')).rejects.toThrow(/手动安装/);
  expect(await manager.install('agy', 'test')).toBe(true);
});
