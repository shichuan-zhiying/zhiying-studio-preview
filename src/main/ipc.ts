import { checkDelivery } from './services/delivery-check';
import { savePicture } from './services/save-picture';
import { startProject } from './services/story-starter';
import { allowWindowChange, ProjectOperations } from './services/session-save';
import { MediaWorkshop } from '@main/services/media-workshop';
import { openExample } from '@main/services/example-project';
import { DeliveryService } from '@main/services/delivery';
import { WriterSetup } from '@main/services/writer-setup';
import { findLocalTool, splitRecording } from '@main/services/local-edit';
import { MediaTasks } from '@main/services/media-tasks';
import { ProjectMedia } from '@main/services/project-media';
import { WritingAccounts } from '@main/services/writing-accounts';
import { ipcMain, dialog, shell, BrowserWindow } from 'electron';
import path from 'node:path';
import { ResolvedAppPaths } from '@main/storage/paths';
import { RotatingLogger, pathExists } from '@main/storage/atomic';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { WorkflowService } from '@main/services/workflow-service';
import { CanvasService } from '@main/services/canvas-service';
import { DramaEngineHost } from '@main/services/drama-engine-host';
import { UpdateService } from '@main/services/update-service';
import { detectAllLocalAccounts } from '@main/ai/account-detector';
import { probeProviderConnection } from '@main/ai/brain-engine';
import { BRAND } from '@shared/brand';
import type {
  AppSettings,
  CanvasDocument,
  CanvasFlowEdge,
  CanvasFlowNode,
  CustomWorkflowStage,
  DocAnnotation,
  IpcResult,
  ProjectReelOptions,
  ProviderProfile,
  SystemPathsInfo,
  WindowStateSnapshot,
  WorkflowDocKey,
} from '@shared/types';

export interface MainServices {
  paths: ResolvedAppPaths;
  logger: RotatingLogger;
  vault: CredentialVault;
  settings: SettingsService;
  projects: ProjectService;
  skills: SkillService;
  workflow: WorkflowService;
  canvas: CanvasService;
  dramaEngine: DramaEngineHost;
  updates: UpdateService;
}

async function wrap<T>(logger: RotatingLogger, channel: string, fn: () => Promise<T>): Promise<IpcResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await logger.log('ERROR', `ipc:${channel}`, message);
    return { ok: false, error: message };
  }
}

export function registerIpcHandlers(services: MainServices): void {
  const { paths, logger, vault, settings, projects, skills, workflow, canvas, dramaEngine, updates } = services;

  const media = new ProjectMedia(settings);
  const generation = new MediaTasks(dramaEngine, media);
  const delivery = new DeliveryService(media, paths.assetsDir);
  const tools = new MediaWorkshop(media);
  ipcMain.handle('media:take', (event, project, rel) =>
    wrap(logger, 'media:take', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('请从主窗口查看素材');
      return media.local(project, rel);
    })
  );
  const setup = new WriterSetup();
  ipcMain.handle('media:tools:video', (event, action) =>
    wrap(logger, 'media:tools:video', async () => {
      if (event.senderFrame !== event.sender.mainFrame || !['check', 'install', 'help'].includes(action))
        throw Error('请从主窗口操作。');
      const detection = () =>
        Promise.all([findLocalTool('ffmpeg'), findLocalTool('ffprobe')])
          .then(() => true)
          .catch(() => false);
      const canInstall = await setup.supported();
      if (action === 'help') await shell.openExternal('https://www.gyan.dev/ffmpeg/builds/');
      if (action === 'install' && !(await detection())) {
        if (!(await setup.install('ffmpeg', paths.userDataDir)))
          return { ready: false, canInstall, cancelled: true };
      }
      return { ready: await detection(), canInstall };
    })
  );
  for (const action of ['edit', 'saveAs', 'voice', 'inspect', 'stop'] as const) {
    const channel = 'media:tools:' + action;
    ipcMain.handle(channel, (event, arg) =>
      wrap<unknown>(logger, channel, async () => {
        if (event.senderFrame !== event.sender.mainFrame) throw Error('请从主窗口操作本机工具。');
        switch (action) {
          case 'edit':
            return tools.edit(arg);
          case 'voice':
            return tools.voice(arg);
          case 'saveAs':
            return tools.saveAs(arg);
          case 'inspect':
            return tools.inspect(arg === true);
          case 'stop':
            return tools.stop();
        }
      })
    );
  }

  let checking = false;
  ipcMain.handle('media:delivery-check', (event, request) =>
    wrap(logger, 'media:delivery-check', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('请从主窗口检查当前时间线。');
      if (checking) throw Error('前一项检查还在运行，请稍后重试。');
      checking = true;
      try {
        return await checkDelivery(media, request);
      } finally {
        checking = false;
      }
    })
  );
  ipcMain.handle('media:delivery', (event, request) =>
    wrap(logger, 'media:delivery', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('请从主窗口导出');
      return delivery.deliver(request, (step) => {
        if (!event.sender.isDestroyed()) event.sender.send('media:delivery-progress', step);
      });
    })
  );
  ipcMain.handle('media:stopDelivery', () => wrap(logger, 'media:stopDelivery', () => delivery.stop()));
  ipcMain.handle('media:splitAudio', (_, r) =>
    wrap(logger, 'media:splitAudio', () => splitRecording(media, r))
  );
  ipcMain.handle('media:config', () => wrap(logger, 'media:config', () => generation.config()));
  ipcMain.handle('media:submit', (e, request) =>
    wrap(logger, 'media:submit', async () => {
      if (e.senderFrame !== e.sender.mainFrame) throw Error('请从主窗口提交');
      return generation.submit(request);
    })
  );
  ipcMain.handle('media:recover', (e, project, r) =>
    wrap(logger, 'media:recover', async () => {
      if (e.senderFrame !== e.sender.mainFrame) throw Error('请从主窗口取回视频。');
      return generation.recover(project, r);
    })
  );
  ipcMain.handle('media:status', (_, project, r) =>
    wrap(logger, 'media:status', () => generation.status(project, r))
  );
  ipcMain.handle('media:begin', (_, p, n, s) => wrap(logger, 'media:begin', () => media.begin(p, n, s)));
  ipcMain.handle('media:write', (_, id, buf) => wrap(logger, 'media:write', () => media.write(id, buf)));
  ipcMain.handle('media:abort', (_, id) => wrap(logger, 'media:abort', () => media.abort(id)));
  const writing = new WritingAccounts(paths.userDataDir, dramaEngine, settings);
  ipcMain.handle('writer:act', (event, kind, action, model) =>
    wrap(logger, 'writer:act', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('仅支持主窗口操作');
      return writing.act(kind, action, model);
    })
  );
  ipcMain.handle('system:getInfo', () =>
    wrap<SystemPathsInfo>(logger, 'system:getInfo', async () => {
      const currentSettings = await settings.getSettings();
      const hasLegacy = await pathExists(paths.legacyWorkbenchProjectsDir);
      return {
        appName: BRAND.displayName,
        version: BRAND.version,
        installResourcesDir: paths.installResourcesDir,
        userDataDir: paths.userDataDir,
        projectsDir: currentSettings.projectsDir,
        builtinSkillsDir: paths.builtinSkillsDir,
        userSkillsDir: paths.userSkillsDir,
        logsDir: paths.logsDir,
        vaultEncrypted: await vault.isSystemEncrypted(),
        legacyWorkbenchDir: hasLegacy ? paths.legacyWorkbenchProjectsDir : undefined,
      };
    })
  );

  ipcMain.handle('system:pickFolder', (event, title?: string) =>
    wrap<string | null>(logger, 'system:pickFolder', async () => {
      const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow();
      const result = await dialog.showOpenDialog(win ?? undefined!, {
        title: title || '选择文件夹',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      return result.filePaths[0];
    })
  );

  ipcMain.handle('system:openFolder', (_event, targetPath: string) =>
    wrap<boolean>(logger, 'system:openFolder', async () => {
      const resolved = path.resolve(targetPath);
      const errMsg = await shell.openPath(resolved);
      if (errMsg) throw new Error(errMsg);
      return true;
    })
  );

  // Settings & Three-Track Providers
  ipcMain.handle('settings:get', () => wrap(logger, 'settings:get', () => settings.getSettings()));

  ipcMain.handle('settings:update', (_event, patch: Partial<AppSettings>) =>
    wrap(logger, 'settings:update', async () => {
      const updated = await settings.updateSettings(patch);
      if (patch.projectsDir) {
        await dramaEngine.syncProjectsDir(updated.projectsDir);
      }
      return updated;
    })
  );

  ipcMain.handle('settings:listProviders', () =>
    wrap(logger, 'settings:listProviders', () => settings.listProviders())
  );

  ipcMain.handle('settings:saveProvider', (_event, provider: ProviderProfile, apiKey?: string | null) =>
    wrap(logger, 'settings:saveProvider', () => settings.saveProvider(provider, apiKey))
  );

  ipcMain.handle('settings:deleteProvider', (_event, providerId: string) =>
    wrap(logger, 'settings:deleteProvider', () => settings.deleteProvider(providerId))
  );

  ipcMain.handle('settings:clearProviderSecret', (_event, providerId: string) =>
    wrap(logger, 'settings:clearProviderSecret', () => settings.clearProviderSecret(providerId))
  );

  ipcMain.handle('settings:detectLocalAccounts', () =>
    wrap(logger, 'settings:detectLocalAccounts', () => detectAllLocalAccounts())
  );

  ipcMain.handle('settings:probeProvider', (_event, providerId: string) =>
    wrap(logger, 'settings:probeProvider', async () => {
      const list = await settings.listProviders();
      const provider = list.find((p) => p.id === providerId);
      if (!provider) throw new Error(`找不到通道：${providerId}`);
      const apiKey = await vault.getSecret(`provider:${provider.id}`);
      return probeProviderConnection(provider, apiKey);
    })
  );

  ipcMain.handle('settings:getWorkflowStages', () =>
    wrap(logger, 'settings:getWorkflowStages', () => settings.getWorkflowStages())
  );

  ipcMain.handle('settings:saveWorkflowStages', (_event, stages: CustomWorkflowStage[]) =>
    wrap(logger, 'settings:saveWorkflowStages', () => settings.saveWorkflowStages(stages))
  );

  ipcMain.handle('settings:resetWorkflowStages', () =>
    wrap(logger, 'settings:resetWorkflowStages', () => settings.resetWorkflowStages())
  );

  // Projects
  ipcMain.handle('projects:example', () =>
    wrap(logger, 'projects:example', () => openExample(projects, canvas, paths.installResourcesDir))
  );
  ipcMain.handle('projects:list', () => wrap(logger, 'projects:list', () => projects.listProjects()));
  ipcMain.handle('projects:reels', (_event, names: string[], options?: ProjectReelOptions) =>
    wrap(logger, 'projects:reels', () => projects.reels(names, options))
  );

  ipcMain.handle(
    'projects:create',
    (
      _event,
      input: {
        starter?: 'crane' | 'bird';
        importedScript?: string;
        name: string;
        kind: 'drama' | 'canvas';
        seriesName?: string;
        aspectRatio?: '9:16' | '16:9' | '1:1' | '3:4';
      }
    ) =>
      wrap(logger, 'projects:create', () => startProject(projects, canvas, paths.installResourcesDir, input))
  );

  ipcMain.handle('projects:rename', (_event, oldName: string, newName: string) =>
    wrap(logger, 'projects:rename', () => projects.renameProject(oldName, newName))
  );

  ipcMain.handle('projects:trash', (_event, name: string) =>
    wrap(logger, 'projects:trash', () => projects.trashProject(name))
  );

  ipcMain.handle('projects:scanLegacy', () =>
    wrap(logger, 'projects:scanLegacy', () => projects.scanLegacyWorkbenchProjects())
  );

  ipcMain.handle('projects:handoff', (event, name: string) =>
    wrap(logger, 'projects:handoff', async () => {
      const owner = BrowserWindow.fromWebContents(event.sender);
      if (!owner) throw new Error('主窗口已关闭，请重新打开后再试。');
      const picked = await dialog.showOpenDialog(owner, {
        title: '将「' + name + '」的迁移副本保存到',
        buttonLabel: '保存到这里',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !picked.filePaths.length) return null;
      return projects.createHandoff(name, picked.filePaths[0]);
    })
  );
  ipcMain.handle('projects:importLegacy', (_event, sourceDir: string, targetName?: string) =>
    wrap(logger, 'projects:importLegacy', () => projects.importLegacyProject(sourceDir, targetName))
  );

  // Skills
  ipcMain.handle('skills:list', () => wrap(logger, 'skills:list', () => skills.listSkills()));

  ipcMain.handle('skills:get', (_event, name: string) =>
    wrap(logger, 'skills:get', () => skills.getSkill(name))
  );

  ipcMain.handle(
    'skills:save',
    (_event, input: { name: string; content: string; reason?: string; isNew?: boolean }) =>
      wrap(logger, 'skills:save', () => skills.saveSkill(input))
  );

  ipcMain.handle('skills:setEnabled', (_event, name: string, enabled: boolean) =>
    wrap(logger, 'skills:setEnabled', () => skills.setEnabled(name, enabled))
  );

  ipcMain.handle('skills:setBoundStages', (_event, name: string, stages: string[]) =>
    wrap(logger, 'skills:setBoundStages', () => skills.setBoundStages(name, stages))
  );

  ipcMain.handle('skills:resetToBuiltin', (_event, name: string) =>
    wrap(logger, 'skills:resetToBuiltin', () => skills.resetToBuiltin(name))
  );

  ipcMain.handle('skills:remove', (_event, name: string) =>
    wrap(logger, 'skills:remove', () => skills.removeSkill(name))
  );

  ipcMain.handle('skills:importFolder', (_event, sourceDir: string) =>
    wrap(logger, 'skills:importFolder', () => skills.importSkillFolder(sourceDir))
  );

  ipcMain.handle('skills:listHistory', (_event, name: string) =>
    wrap(logger, 'skills:listHistory', () => skills.listHistory(name))
  );

  ipcMain.handle('skills:restoreHistory', (_event, name: string, historyId: string) =>
    wrap(logger, 'skills:restoreHistory', () => skills.restoreHistory(name, historyId))
  );

  // Workflow
  ipcMain.handle('workflow:getState', (_event, projectName: string) =>
    wrap(logger, 'workflow:getState', () => workflow.getState(projectName))
  );

  ipcMain.handle('workflow:readDoc', (_event, projectName: string, docKey: WorkflowDocKey) =>
    wrap(logger, 'workflow:readDoc', () => workflow.readDoc(projectName, docKey))
  );

  ipcMain.handle('workflow:saveDoc', (_event, projectName: string, docKey: WorkflowDocKey, content: string) =>
    wrap(logger, 'workflow:saveDoc', () => workflow.saveDoc(projectName, docKey, content))
  );

  ipcMain.handle('workflow:runAutocheck', (_event, projectName: string) =>
    wrap(logger, 'workflow:runAutocheck', () => workflow.runAutocheck(projectName))
  );

  ipcMain.handle(
    'workflow:sendMessage',
    (
      _event,
      input: {
        projectName: string;
        prompt: string;
        readOnly?: boolean;
        stageHint?: WorkflowDocKey;
        resetSession?: boolean;
      }
    ) => wrap(logger, 'workflow:sendMessage', () => workflow.sendMessage(input))
  );

  ipcMain.handle(
    'workflow:sendAnnotations',
    (
      _event,
      input: {
        projectName: string;
        docKey: WorkflowDocKey;
        annotations: DocAnnotation[];
        overallNote?: string;
      }
    ) => wrap(logger, 'workflow:sendAnnotations', () => workflow.sendAnnotations(input))
  );

  ipcMain.handle('workflow:stopRun', (_event, projectName: string) =>
    wrap(logger, 'workflow:stopRun', async () => workflow.stopRun(projectName))
  );

  ipcMain.handle('workflow:clearChat', (_event, projectName: string) =>
    wrap(logger, 'workflow:clearChat', () => workflow.clearChat(projectName))
  );

  // Serialize document sync, autosave and reload per project, preserving event order.
  const sequence = new ProjectOperations();
  ipcMain.handle('canvas:print', (event, name: string, bytes: Uint8Array) =>
    wrap(logger, 'canvas:print', async () => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) throw Error('窗口已关闭。');
      const file = String(name || '画布')
        .replace(/[\\\/:"<>|?*\x00-\x1F]/g, '-')
        .slice(0, 114);
      const picked = await dialog.showSaveDialog(win, {
        title: '导出图片',
        defaultPath: file + '.png',
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      });
      if (!picked.filePath || picked.canceled) return false;
      return savePicture(picked.filePath, bytes);
    })
  );
  ipcMain.handle('canvas:load', (_event, projectName: string) =>
    wrap(logger, 'canvas:load', () => sequence.run(projectName, () => canvas.loadCanvas(projectName)))
  );

  ipcMain.handle('canvas:save', (_event, projectName: string, doc: CanvasDocument) =>
    wrap(logger, 'canvas:save', () => sequence.run(projectName, () => canvas.saveCanvas(projectName, doc)))
  );

  ipcMain.handle('canvas:syncFromDocs', (_event, projectName: string) =>
    wrap(logger, 'canvas:syncFromDocs', () =>
      sequence.run(projectName, () => canvas.syncFromProjectDocs(projectName))
    )
  );

  ipcMain.handle('canvas:listTemplates', () =>
    wrap(logger, 'canvas:listTemplates', () => canvas.listTemplates())
  );

  ipcMain.handle(
    'canvas:saveTemplate',
    (
      _event,
      input: {
        name: string;
        description?: string;
        nodes: CanvasFlowNode[];
        edges: CanvasFlowEdge[];
      }
    ) => wrap(logger, 'canvas:saveTemplate', () => canvas.saveCustomTemplate(input))
  );

  ipcMain.handle('canvas:deleteTemplate', (_event, templateId: string) =>
    wrap(logger, 'canvas:deleteTemplate', () => canvas.deleteCustomTemplate(templateId))
  );

  ipcMain.handle('canvas:plans', (_event, p, b) =>
    wrap(logger, 'canvas:plans', () => canvas.listPlans(p, b))
  );
  ipcMain.handle('canvas:removePlan', (_event, p, b, id) =>
    wrap(logger, 'canvas:removePlan', () => canvas.removePlan(p, b, id))
  );
  ipcMain.handle('canvas:stopPlan', (_event, id) =>
    wrap(logger, 'canvas:stopPlan', async () => canvas.stopPlan(id))
  );
  ipcMain.handle('canvas:generateGraph', (event, p, q) =>
    wrap(logger, 'canvas:generateGraph', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('请从画布中发起请求。');
      return canvas.generateGraphWithBrain(p, q);
    })
  );

  ipcMain.handle('canvas:editPrompt', (_, p, a, o, s) =>
    wrap(logger, 'canvas:editPrompt', () => canvas.editPrompt(p, a, o, s))
  );
  ipcMain.handle('canvas:deduceNode', (_event, projectName: string, nodeId: string, boardId?: string) =>
    wrap(logger, 'canvas:deduceNode', () => canvas.deduceNodeWithBrain(projectName, nodeId, boardId))
  );

  // 内嵌「AI 漫剧工作台」完整引擎托管
  ipcMain.handle('dramaEngine:getStatus', () =>
    wrap(logger, 'dramaEngine:getStatus', () => dramaEngine.ensureStarted())
  );

  ipcMain.handle('dramaEngine:syncProjectsDir', (_event, projectsDir: string) =>
    wrap(logger, 'dramaEngine:syncProjectsDir', async () => {
      await dramaEngine.syncProjectsDir(projectsDir);
      return true;
    })
  );

  // 软件自动更新与开发者指定 Skill 热更新（严格主窗口触发）
  ipcMain.handle('updates:check', (event) =>
    wrap(logger, 'updates:check', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('仅支持主窗口检查更新');
      return updates.checkForUpdates();
    })
  );

  ipcMain.handle('updates:applySkills', (event, names: string[], allowOverwriteConflicts?: boolean) =>
    wrap(logger, 'updates:applySkills', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('仅支持主窗口更新 Skill');
      if (!Array.isArray(names)) throw Error('Skill 列表参数无效');
      return updates.applySkillUpdates(names, allowOverwriteConflicts === true);
    })
  );

  ipcMain.handle('updates:installApp', (event) =>
    wrap(logger, 'updates:installApp', async () => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error('仅支持主窗口启动安装');
      return updates.downloadAndInstallApp();
    })
  );

  // 商业定制顶栏窗口控制与实时状态同步
  const snapshotWindow = (win: BrowserWindow): WindowStateSnapshot => ({
    maximized: win.isMaximized(),
    fullscreen: win.isFullScreen(),
    focused: win.isFocused(),
    alwaysOnTop: win.isAlwaysOnTop(),
    zoomFactor: Number(win.webContents.getZoomFactor().toFixed(2)),
  });

  const resolveSenderWindow = (event: Electron.IpcMainInvokeEvent): BrowserWindow => {
    const win = BrowserWindow.fromWebContents(event.sender) ?? BrowserWindow.getFocusedWindow();
    if (!win || win.isDestroyed()) {
      throw new Error('找不到当前窗口实例');
    }
    return win;
  };

  ipcMain.handle('window:getState', (event) =>
    wrap<WindowStateSnapshot>(logger, 'window:getState', async () => {
      return snapshotWindow(resolveSenderWindow(event));
    })
  );

  ipcMain.handle('window:minimize', (event) =>
    wrap<boolean>(logger, 'window:minimize', async () => {
      resolveSenderWindow(event).minimize();
      return true;
    })
  );

  ipcMain.handle('window:toggleMaximize', (event) =>
    wrap<WindowStateSnapshot>(logger, 'window:toggleMaximize', async () => {
      const win = resolveSenderWindow(event);
      if (win.isFullScreen()) {
        win.setFullScreen(false);
      } else if (win.isMaximized()) {
        win.unmaximize();
      } else {
        win.maximize();
      }
      return snapshotWindow(win);
    })
  );

  ipcMain.handle('window:toggleFullscreen', (event) =>
    wrap<WindowStateSnapshot>(logger, 'window:toggleFullscreen', async () => {
      const win = resolveSenderWindow(event);
      win.setFullScreen(!win.isFullScreen());
      return snapshotWindow(win);
    })
  );

  ipcMain.handle('window:setAlwaysOnTop', (event, flag: boolean) =>
    wrap<WindowStateSnapshot>(logger, 'window:setAlwaysOnTop', async () => {
      const win = resolveSenderWindow(event);
      win.setAlwaysOnTop(Boolean(flag));
      return snapshotWindow(win);
    })
  );

  ipcMain.handle('window:setZoomFactor', (event, factor: number) =>
    wrap<WindowStateSnapshot>(logger, 'window:setZoomFactor', async () => {
      const win = resolveSenderWindow(event);
      const clamped = Math.min(1.5, Math.max(0.75, Number(factor) || 1));
      win.webContents.setZoomFactor(clamped);
      const snap = snapshotWindow(win);
      win.webContents.send('window:state', snap);
      return snap;
    })
  );

  ipcMain.handle('window:reload', (event) =>
    wrap<boolean>(logger, 'window:reload', async () => {
      const win = resolveSenderWindow(event);
      if (!(await allowWindowChange(win, 'reload'))) return false;
      if (!win.isDestroyed()) win.webContents.reload();
      return true;
    })
  );

  ipcMain.handle('window:close', (event) =>
    wrap<boolean>(logger, 'window:close', async () => {
      resolveSenderWindow(event).close();
      return true;
    })
  );
}
