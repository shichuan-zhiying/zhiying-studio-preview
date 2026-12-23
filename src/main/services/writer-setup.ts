import { dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { runCliCommand } from '@main/ai/runner';
import type { WriterKind } from '@shared/types';

const apps = {
  ffmpeg: { id: 'Gyan.FFmpeg', label: 'FFmpeg 与 FFprobe' },
  agy: { id: 'Google.AntigravityCLI', label: 'Google Antigravity CLI' },
  codex: { id: 'OpenAI.Codex', label: 'OpenAI Codex CLI' },
} as const;
export async function findPackageManager() {
  const local = process.env.LOCALAPPDATA;
  if (process.platform !== 'win32' || !local || !path.isAbsolute(local)) return '';
  const exe = path.join(local, 'Microsoft', 'WindowsApps', 'winget.exe');
  try {
    await fs.access(exe);
    return exe;
  } catch {
    return '';
  }
}
export class WriterSetup {
  private running = false;
  constructor(private locate: () => Promise<string> = findPackageManager) {}
  async supported() {
    return !!(await this.locate());
  }
  async install(kind: WriterKind | 'ffmpeg', cwd: string) {
    if (kind !== 'agy' && kind !== 'codex' && kind !== 'ffmpeg') throw Error('请选择官方客户端。');
    if (this.running) throw Error('正在准备客户端，请稍候。');
    this.running = true;
    try {
      const exe = await this.locate();
      if (!exe) throw Error('未检测到 Windows 程序包管理器，请使用下方的官方说明安装。');
      const app = apps[kind];
      // The user must confirm a specific allowlisted package in a native dialog.
      const choice = await dialog.showMessageBox({
        type: 'question',
        title: kind === 'ffmpeg' ? '准备本机剪辑工具' : '连接写作账号',
        message: '在这台电脑上安装 ' + app.label + '？',
        detail:
          '由 Windows 程序包管理器从 winget 源下载并安装 ' +
          app.id +
          '。安装过程需要联网，可能出现系统确认。' +
          (kind === 'ffmpeg' ? '完成后可以在本机处理和导出视频。' : '完成后需要你自行登录。') +
          '智影不会代你接受软件许可或订阅付费服务。',
        buttons: ['取消', '确认安装'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (choice.response !== 1) return false;
      try {
        await runCliCommand(
          exe,
          ['install', '--id', app.id, '--exact', '--source', 'winget', '--disable-interactivity'],
          { cwd, timeoutMs: 5 * 60_000 }
        );
      } catch {
        throw Error('Windows 未能完成安装。请先重新检测，或展开「手动安装」按官方说明操作。');
      }
      return true;
    } finally {
      this.running = false;
    }
  }
}
