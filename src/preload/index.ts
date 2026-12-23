import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { StudioApi, UpdateProgressEvent, WindowStateSnapshot, WorkflowStreamEvent } from '@shared/types';

const studioApi: StudioApi = {
  media: {
    resolveTake: (project, rel) => ipcRenderer.invoke('media:take', project, rel),
    videoTools: (action) => ipcRenderer.invoke('media:tools:video', action),
    checkDelivery: (request) => ipcRenderer.invoke('media:delivery-check', request),
    deliver: (request) => ipcRenderer.invoke('media:delivery', request),
    inspect: (refresh) => ipcRenderer.invoke('media:tools:inspect', refresh),
    localEdit: (request) => ipcRenderer.invoke('media:tools:edit', request),
    saveAs: (request) => ipcRenderer.invoke('media:tools:saveAs', request),
    voice: (request) => ipcRenderer.invoke('media:tools:voice', request),
    stopTools: () => ipcRenderer.invoke('media:tools:stop'),
    stopDelivery: () => ipcRenderer.invoke('media:stopDelivery'),
    onDelivery: (cb) => {
      const receive = (_ev: unknown, step: string) => cb(step);
      ipcRenderer.on('media:delivery-progress', receive);
      return () => {
        ipcRenderer.removeListener('media:delivery-progress', receive);
      };
    },
    splitAudio: (request) => ipcRenderer.invoke('media:splitAudio', request),
    config: () => ipcRenderer.invoke('media:config'),
    submit: (request) => ipcRenderer.invoke('media:submit', request),
    recover: (project, receipt) => ipcRenderer.invoke('media:recover', project, receipt),
    status: (project, receipt) => ipcRenderer.invoke('media:status', project, receipt),
    begin: (project, name, size) => ipcRenderer.invoke('media:begin', project, name, size),
    write: (ticket, data) => ipcRenderer.invoke('media:write', ticket, data),
    abort: (ticket) => ipcRenderer.invoke('media:abort', ticket),
  },
  writer: { act: (kind, action, model) => ipcRenderer.invoke('writer:act', kind, action, model) },
  system: {
    getInfo: () => ipcRenderer.invoke('system:getInfo'),
    droppedFolder: (file) => webUtils.getPathForFile(file),
    pickFolder: (title?: string) => ipcRenderer.invoke('system:pickFolder', title),
    openFolder: (targetPath: string) => ipcRenderer.invoke('system:openFolder', targetPath),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch) => ipcRenderer.invoke('settings:update', patch),
    listProviders: () => ipcRenderer.invoke('settings:listProviders'),
    saveProvider: (provider, apiKey) => ipcRenderer.invoke('settings:saveProvider', provider, apiKey),
    deleteProvider: (providerId) => ipcRenderer.invoke('settings:deleteProvider', providerId),
    clearProviderSecret: (providerId) => ipcRenderer.invoke('settings:clearProviderSecret', providerId),
    detectLocalAccounts: () => ipcRenderer.invoke('settings:detectLocalAccounts'),
    probeProvider: (providerId) => ipcRenderer.invoke('settings:probeProvider', providerId),
    getWorkflowStages: () => ipcRenderer.invoke('settings:getWorkflowStages'),
    saveWorkflowStages: (stages) => ipcRenderer.invoke('settings:saveWorkflowStages', stages),
    resetWorkflowStages: () => ipcRenderer.invoke('settings:resetWorkflowStages'),
  },
  projects: {
    example: () => ipcRenderer.invoke('projects:example'),
    list: () => ipcRenderer.invoke('projects:list'),
    reels: (names, options) => ipcRenderer.invoke('projects:reels', names, options),
    create: (input) => ipcRenderer.invoke('projects:create', input),
    rename: (oldName, newName) => ipcRenderer.invoke('projects:rename', oldName, newName),
    trash: (name) => ipcRenderer.invoke('projects:trash', name),
    scanLegacy: () => ipcRenderer.invoke('projects:scanLegacy'),
    handoff: (name) => ipcRenderer.invoke('projects:handoff', name),
    importLegacy: (sourceDir, targetName) =>
      ipcRenderer.invoke('projects:importLegacy', sourceDir, targetName),
  },
  skills: {
    list: () => ipcRenderer.invoke('skills:list'),
    get: (name) => ipcRenderer.invoke('skills:get', name),
    save: (input) => ipcRenderer.invoke('skills:save', input),
    setEnabled: (name, enabled) => ipcRenderer.invoke('skills:setEnabled', name, enabled),
    setBoundStages: (name, stages) => ipcRenderer.invoke('skills:setBoundStages', name, stages),
    resetToBuiltin: (name) => ipcRenderer.invoke('skills:resetToBuiltin', name),
    remove: (name) => ipcRenderer.invoke('skills:remove', name),
    importFolder: (sourceDir) => ipcRenderer.invoke('skills:importFolder', sourceDir),
    listHistory: (name) => ipcRenderer.invoke('skills:listHistory', name),
    restoreHistory: (name, historyId) => ipcRenderer.invoke('skills:restoreHistory', name, historyId),
  },
  workflow: {
    getState: (projectName) => ipcRenderer.invoke('workflow:getState', projectName),
    readDoc: (projectName, docKey) => ipcRenderer.invoke('workflow:readDoc', projectName, docKey),
    saveDoc: (projectName, docKey, content) =>
      ipcRenderer.invoke('workflow:saveDoc', projectName, docKey, content),
    runAutocheck: (projectName) => ipcRenderer.invoke('workflow:runAutocheck', projectName),
    sendMessage: (input) => ipcRenderer.invoke('workflow:sendMessage', input),
    sendAnnotations: (input) => ipcRenderer.invoke('workflow:sendAnnotations', input),
    stopRun: (projectName) => ipcRenderer.invoke('workflow:stopRun', projectName),
    clearChat: (projectName) => ipcRenderer.invoke('workflow:clearChat', projectName),
    onStreamEvent: (handler: (event: WorkflowStreamEvent) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: WorkflowStreamEvent) => {
        handler(payload);
      };
      ipcRenderer.on('workflow:event', listener);
      return () => {
        ipcRenderer.removeListener('workflow:event', listener);
      };
    },
  },
  canvas: {
    print: (name, data) => ipcRenderer.invoke('canvas:print', name, data),
    editPrompt: (project, action, original, style) =>
      ipcRenderer.invoke('canvas:editPrompt', project, action, original, style),
    load: (projectName) => ipcRenderer.invoke('canvas:load', projectName),
    save: (projectName, doc) => ipcRenderer.invoke('canvas:save', projectName, doc),
    syncFromDocs: (projectName) => ipcRenderer.invoke('canvas:syncFromDocs', projectName),
    listTemplates: () => ipcRenderer.invoke('canvas:listTemplates'),
    saveTemplate: (input) => ipcRenderer.invoke('canvas:saveTemplate', input),
    deleteTemplate: (templateId) => ipcRenderer.invoke('canvas:deleteTemplate', templateId),
    listPlans: (project, board) => ipcRenderer.invoke('canvas:plans', project, board),
    removePlan: (project, board, id) => ipcRenderer.invoke('canvas:removePlan', project, board, id),
    stopPlan: (id) => ipcRenderer.invoke('canvas:stopPlan', id),
    generateGraph: (projectName, instruction) =>
      ipcRenderer.invoke('canvas:generateGraph', projectName, instruction),
    deduceNode: (projectName, nodeId, boardId) =>
      ipcRenderer.invoke('canvas:deduceNode', projectName, nodeId, boardId),
  },
  dramaEngine: {
    getStatus: () => ipcRenderer.invoke('dramaEngine:getStatus'),
    syncProjectsDir: (projectsDir) => ipcRenderer.invoke('dramaEngine:syncProjectsDir', projectsDir),
  },
  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
    applySkills: (names, allowOverwriteConflicts) =>
      ipcRenderer.invoke('updates:applySkills', names, allowOverwriteConflicts),
    installApp: () => ipcRenderer.invoke('updates:installApp'),
    onProgress: (handler: (event: UpdateProgressEvent) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: UpdateProgressEvent) => {
        handler(payload);
      };
      ipcRenderer.on('updates:progress', listener);
      return () => {
        ipcRenderer.removeListener('updates:progress', listener);
      };
    },
  },
  window: {
    getState: () => ipcRenderer.invoke('window:getState'),
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggleMaximize'),
    toggleFullscreen: () => ipcRenderer.invoke('window:toggleFullscreen'),
    setAlwaysOnTop: (flag) => ipcRenderer.invoke('window:setAlwaysOnTop', flag),
    setZoomFactor: (factor) => ipcRenderer.invoke('window:setZoomFactor', factor),
    reload: () => ipcRenderer.invoke('window:reload'),
    close: () => ipcRenderer.invoke('window:close'),
    beforeLeave: (save) => {
      const listener = async (_event: Electron.IpcRendererEvent, id: string) => {
        let ok = false;
        try {
          ok = await save();
        } finally {
          ipcRenderer.send('session:ready', id, ok);
        }
      };
      ipcRenderer.on('session:prepare', listener);
      return () => {
        ipcRenderer.removeListener('session:prepare', listener);
      };
    },
    onStateChange: (handler: (state: WindowStateSnapshot) => void) => {
      const listener = (_e: Electron.IpcRendererEvent, payload: WindowStateSnapshot) => {
        handler(payload);
      };
      ipcRenderer.on('window:state', listener);
      return () => {
        ipcRenderer.removeListener('window:state', listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('studio', studioApi);
