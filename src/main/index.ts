import { verifySampleUI } from './verify-startup';
import { allowWindowChange } from '@main/services/session-save';
import { app, BrowserWindow, Menu, safeStorage, screen, shell, protocol, net } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { localMediaResponse } from '@main/services/local-media-response';
import { BRAND } from '@shared/brand';
import { getThemeMeta } from '@shared/theme';
import { resolveAppPaths } from '@main/storage/paths';
import { RotatingLogger, atomicWriteJson, readJsonSafe, assertInsideDir } from '@main/storage/atomic';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { WorkflowService } from '@main/services/workflow-service';
import { CanvasService } from '@main/services/canvas-service';
import { DramaEngineHost } from '@main/services/drama-engine-host';
import { UpdateService } from '@main/services/update-service';
import { abortAllChildProcesses } from '@main/ai/runner';
import { registerIpcHandlers } from '@main/ipc';
import type { UpdateProgressEvent, WindowStateSnapshot, WorkflowStreamEvent } from '@shared/types';

// 1. 强制单实例锁，失败即刻退出并阻断后续初始化
app.setName(BRAND.dataDirName);
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: BRAND.mediaProtocol,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
  {
    scheme: 'zy-director',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

interface WindowBounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
}

let mainWindow: BrowserWindow | null = null;
const cleanupCallbacks: Array<() => Promise<void> | void> = [];

function resolveResourcesRoot(): string {
  if (app.isPackaged) {
    return process.resourcesPath;
  }
  return path.resolve(app.getAppPath(), 'resources');
}

function broadcastWorkflowEvent(evt: WorkflowStreamEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('workflow:event', evt);
    }
  }
}

function broadcastUpdateProgress(evt: UpdateProgressEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send('updates:progress', evt);
    }
  }
}

function resolveSafeWindowBounds(saved: WindowBounds): WindowBounds {
  const width = Math.max(1080, saved.width || 1440);
  const height = Math.max(700, saved.height || 900);
  if (typeof saved.x !== 'number' || typeof saved.y !== 'number') {
    return { width, height, maximized: saved.maximized };
  }
  const displays = screen.getAllDisplays();
  const visible = displays.some((d) => {
    const wa = d.workArea;
    const overlapX = Math.min(saved.x! + width, wa.x + wa.width) - Math.max(saved.x!, wa.x);
    const overlapY = Math.min(saved.y! + height, wa.y + wa.height) - Math.max(saved.y!, wa.y);
    return overlapX >= 180 && overlapY >= 120;
  });
  if (!visible) {
    const primary = screen.getPrimaryDisplay().workArea;
    const safeW = Math.min(width, primary.width);
    const safeH = Math.min(height, primary.height);
    return {
      x: Math.round(primary.x + (primary.width - safeW) / 2),
      y: Math.round(primary.y + (primary.height - safeH) / 2),
      width: safeW,
      height: safeH,
      maximized: saved.maximized,
    };
  }
  return { x: saved.x, y: saved.y, width, height, maximized: saved.maximized };
}

async function createMainWindow(
  windowStateFile: string,
  iconPath: string,
  logger: RotatingLogger,
  windowBg: string
): Promise<BrowserWindow> {
  const saved = await readJsonSafe<WindowBounds>(windowStateFile, {
    width: 1440,
    height: 900,
  });
  const safeBounds = resolveSafeWindowBounds(saved);

  const win = new BrowserWindow({
    title: BRAND.displayName,
    width: safeBounds.width,
    height: safeBounds.height,
    x: safeBounds.x,
    y: safeBounds.y,
    minWidth: 1080,
    minHeight: 700,
    frame: false,
    thickFrame: true,
    backgroundColor: windowBg,
    icon: iconPath,
    show: false,
    webPreferences: {
      ...(process.env.ZY_SMOKE_TEST === '1' ? { backgroundThrottling: false } : {}),
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    void logger.log('ERROR', 'renderer', '渲染进程异常退出，准备自动重载恢复', details);
    if (!win.isDestroyed() && details.reason !== 'clean-exit') {
      setTimeout(() => {
        if (!win.isDestroyed()) win.webContents.reload();
      }, 600);
    }
  });

  Menu.setApplicationMenu(null);

  const emitWindowState = () => {
    if (win.isDestroyed()) return;
    const payload: WindowStateSnapshot = {
      maximized: win.isMaximized(),
      fullscreen: win.isFullScreen(),
      focused: win.isFocused(),
      alwaysOnTop: win.isAlwaysOnTop(),
      zoomFactor: Number(win.webContents.getZoomFactor().toFixed(2)),
    };
    win.webContents.send('window:state', payload);
  };

  win.on('maximize', emitWindowState);
  win.on('unmaximize', emitWindowState);
  win.on('enter-full-screen', emitWindowState);
  win.on('leave-full-screen', emitWindowState);
  win.on('focus', emitWindowState);
  win.on('blur', emitWindowState);
  win.on('always-on-top-changed', emitWindowState);

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  win.once('ready-to-show', () => {
    if (process.env.ZY_SMOKE_TEST === '1') return;
    if (saved.maximized) win.maximize();
    win.show();
  });

  let saveTimer: NodeJS.Timeout | null = null;
  const persistBounds = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const maximized = win.isMaximized();
      const bounds = maximized ? win.getNormalBounds() : win.getBounds();
      atomicWriteJson(windowStateFile, { ...bounds, maximized }).catch(() => {});
    }, 300);
  };

  win.on('resize', persistBounds);
  win.on('move', persistBounds);
  let canLeave = false,
    requestingSave = false;
  win.on('close', (event) => {
    if (!canLeave) {
      event.preventDefault();
      if (requestingSave) return;
      requestingSave = true;
      void allowWindowChange(win, 'close')
        .then((ok) => {
          if (ok && !win.isDestroyed()) {
            canLeave = true;
            win.close();
          }
        })
        .finally(() => {
          requestingSave = false;
        });
      return;
    }
    if (saveTimer) clearTimeout(saveTimer);
    if (!win.isDestroyed()) {
      const maximized = win.isMaximized();
      const bounds = maximized ? win.getNormalBounds() : win.getBounds();
      atomicWriteJson(windowStateFile, { ...bounds, maximized }).catch(() => {});
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await win.loadURL(devUrl);
  } else {
    const indexHtml = path.join(app.getAppPath(), 'dist-renderer', 'index.html');
    await win.loadFile(indexHtml);
  }

  return win;
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
});

let isQuittingCleanly = false;
app.on('before-quit', (event) => {
  if (isQuittingCleanly) return;
  if (mainWindow && !mainWindow.isDestroyed()) {
    event.preventDefault();
    mainWindow.close();
    return;
  }
  isQuittingCleanly = true;
  event.preventDefault();
  abortAllChildProcesses();
  Promise.allSettled(cleanupCallbacks.map((fn) => Promise.resolve().then(() => fn()))).finally(() => {
    app.exit(0);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.whenReady().then(async () => {
  const paths = resolveAppPaths({
    userDataDir: app.getPath('userData'),
    documentsDir: process.env.ZY_SMOKE_TEST === '1' ? app.getPath('userData') : app.getPath('documents'),
    installResourcesDir: resolveResourcesRoot(),
  });

  const logger = new RotatingLogger(paths.logsDir);
  process.on('uncaughtException', (err) => {
    void logger.log('ERROR', 'main:uncaughtException', err?.stack || String(err));
  });
  process.on('unhandledRejection', (reason) => {
    void logger.log('ERROR', 'main:unhandledRejection', String(reason));
  });
  app.on('child-process-gone', (_e, details) => {
    void logger.log('WARN', 'main:child-process-gone', '子进程退出', details);
  });
  const vault = new CredentialVault(paths.credentialsFile, safeStorage);
  const settings = new SettingsService(paths, vault);
  const projects = new ProjectService(paths, settings, async (targetPath) => {
    await shell.trashItem(targetPath);
  });
  const skills = new SkillService(paths);
  const workflow = new WorkflowService({
    settingsService: settings,
    skillService: skills,
    vault,
    logger,
    emitEvent: broadcastWorkflowEvent,
  });
  const canvas = new CanvasService({
    paths,
    settingsService: settings,
    skillService: skills,
    vault,
    logger,
  });
  const dramaEngine = new DramaEngineHost({
    paths,
    settingsService: settings,
    logger,
  });

  cleanupCallbacks.push(() => {
    workflow.abortAll();
    canvas.stopAllPlans();
    dramaEngine.stop();
  });

  protocol.handle(BRAND.mediaProtocol, async (request) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get('path');
      if (!filePath) return new Response('Missing path', { status: 400 });
      const currentSettings = await settings.getSettings();
      const devOrigin =
        !app.isPackaged && process.env.VITE_DEV_SERVER_URL
          ? new URL(process.env.VITE_DEV_SERVER_URL).origin
          : undefined;
      return await localMediaResponse(currentSettings.projectsDir, filePath, request, devOrigin);
    } catch {
      return new Response('Forbidden', { status: 403 });
    }
  });

  // 受控 3D 导演台本地协议（完整补齐 .mjs / .wasm / .glb / .task / .tflite MIME，修复旧版静态服务缺陷）
  const directorRoot = path.join(paths.installResourcesDir, 'director-workbench');
  const DIRECTOR_MIME: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.wasm': 'application/wasm',
    '.glb': 'model/gltf-binary',
    '.bin': 'application/octet-stream',
    '.task': 'application/octet-stream',
    '.tflite': 'application/octet-stream',
    '.woff2': 'font/woff2',
  };
  protocol.handle('zy-director', async (request) => {
    try {
      const url = new URL(request.url);
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
      const safePath = assertInsideDir(directorRoot, path.join(directorRoot, rel));
      const resp = await net.fetch(pathToFileURL(safePath).toString());
      const ext = path.extname(safePath).toLowerCase();
      const mime = DIRECTOR_MIME[ext];
      if (!mime) return resp;
      const headers = new Headers(resp.headers);
      headers.set('content-type', mime);
      return new Response(resp.body, { status: resp.status, headers });
    } catch {
      return new Response('Not Found', { status: 404 });
    }
  });

  const updates = new UpdateService({
    paths,
    settings,
    logger,
    emitProgress: broadcastUpdateProgress,
    onBeforeQuit: () => app.quit(),
  });
  registerIpcHandlers({ paths, logger, vault, settings, projects, skills, workflow, canvas, dramaEngine, updates });

  // 后台异步预热内嵌创作者工作台引擎，不阻塞主窗口秒开
  void dramaEngine.ensureStarted();

  await logger.log('INFO', 'app', `${BRAND.displayName} v${BRAND.version} 启动`, {
    userDataDir: paths.userDataDir,
    vaultEncrypted: await vault.isSystemEncrypted(),
  });

  const iconPath = path.join(paths.assetsDir, 'icon.ico');
  if (process.env.ZY_SMOKE_TEST === '1') {
    setTimeout(
      async () => {
        await logger.log('WARN', 'smoke', '冒烟测试超时强制退出');
        app.exit(2);
      },
      process.env.ZY_VERIFY_SAMPLE === '1' ? 60000 : 28000
    );
  }

  const bootSettings = await settings.getSettings();
  const bootWindowBg = getThemeMeta(bootSettings.themePreset).windowBg;
  mainWindow = await createMainWindow(paths.windowStateFile, iconPath, logger, bootWindowBg);

  if (process.env.ZY_SMOKE_TEST === '1') {
    const finishSmoke = async () => {
      try {
        const contents = mainWindow!.webContents;
        const host = await dramaEngine.ensureStarted();
        if (!host.ready) throw Error('创作引擎未能启动');
        const read = async (route: string) => {
          const response = await fetch(host.url + route, { signal: AbortSignal.timeout(5500) });
          if (!response.ok) throw Error('工作台资源不可用 ' + route);
          return response.text();
        };
        const [info, html, script, css, ...desk] = await Promise.all(
          [
            '/api/info',
            '/?embed=studio',
            '/creator.js',
            '/creator.css',
            '/studio-desk.js',
            '/studio-desk.css',
            '/shot-wall.js',
            '/direct-import.js',
          ].map(read)
        );
        const data = JSON.parse(info);
        const skillsCount = await contents.executeJavaScript(
          'window.studio.skills.list().then(r=>r.ok?r.data.length:-1)'
        );
        let home = false;
        for (let retry = 0; retry < 24 && !home; retry++) {
          home = await contents.executeJavaScript(
            '!!document.querySelector(".zs-home [data-example]") && document.querySelector(".zs-focus-art")?.naturalWidth>0 && document.querySelectorAll(".zs-quick").length===4'
          );
          if (!home) await new Promise((resolve) => setTimeout(resolve, 300));
        }
        if (
          !home ||
          skillsCount < 22 ||
          data.mock ||
          !data.writer ||
          !html.includes('creator.js') ||
          script.length < 200 ||
          css.length < 200 ||
          desk.some((asset) => asset.length < 200)
        ) {
          throw Error(
            JSON.stringify({
              home,
              skillsCount,
              mock: data.mock,
              writer: !!data.writer,
              html: html.length,
              script: script.length,
              css: css.length,
            })
          );
        }

        if (process.env.ZY_VERIFY_SAMPLE === '1') {
          const base = path.resolve(paths.userDataDir);
          const projectDir = assertInsideDir(base, path.resolve(bootSettings.projectsDir));
          if (
            projectDir === base ||
            !process.argv.some((s) => s.startsWith('--user-data-dir=')) ||
            (await projects.listProjects()).length
          ) {
            throw Error('需要独立配置和空的测试项目库');
          }
          const sample = await verifySampleUI(contents);
          await logger.log('INFO', 'smoke', '示例、时间线与交付检查通过', sample);
        }
        await logger.log('INFO', 'smoke', '首页、写作引擎、工作台资源及技能加载通过', {
          skillsCount,
          home,
          electron: process.versions.electron,
        });
        app.exit(0);
      } catch (e) {
        await logger.log('ERROR', 'smoke', '冒烟检查异常', { err: String(e) });
        app.exit(1);
      }
    };
    setTimeout(finishSmoke, 1000);
  }
});
