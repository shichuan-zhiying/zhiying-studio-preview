import { BrowserWindow, dialog, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';

export async function allowWindowChange(win: BrowserWindow, action: 'close' | 'reload') {
  if (
    win.isDestroyed() ||
    win.webContents.isDestroyed() ||
    win.webContents.isCrashed() ||
    win.webContents.isLoadingMainFrame()
  )
    return true;
  const id = randomUUID(),
    sender = win.webContents;
  const saved = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ipcMain.removeListener('session:ready', ready);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 8000);
    function ready(event: Electron.IpcMainEvent, key: string, ok: boolean) {
      if (event.sender === sender && event.senderFrame === sender.mainFrame && id === key)
        finish(ok === true);
    }
    ipcMain.on('session:ready', ready);
    try {
      sender.send('session:prepare', id);
    } catch {
      finish(false);
    }
  });
  if (saved || win.isDestroyed()) return true;
  const choice = await dialog.showMessageBox(win, {
    type: 'warning',
    title: '还有修改未确认保存',
    message: '有草稿或画布未能确认保存。',
    detail: '建议返回工作台检查磁盘和项目目录，再尝试保存。立即离开可能丢失本次修改。',
    buttons: ['继续编辑', action === 'close' ? '仍然关闭' : '仍然重新加载'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  return choice.response === 1;
}

export class ProjectOperations {
  private queue = new Map<string, Promise<unknown>>();
  run<T>(project: string, work: () => Promise<T>): Promise<T> {
    const key = project.toLowerCase();
    const task = (this.queue.get(key) || Promise.resolve()).catch(() => {}).then(work);
    this.queue.set(key, task);
    const release = () => {
      if (this.queue.get(key) === task) this.queue.delete(key);
    };
    task.then(release, release);
    return task;
  }
}
