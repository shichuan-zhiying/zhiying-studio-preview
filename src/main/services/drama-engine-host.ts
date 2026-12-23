import { resolveCliExecutable } from '@main/ai/account-detector';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { ResolvedAppPaths } from '@main/storage/paths';
import { RotatingLogger, pathExists } from '@main/storage/atomic';
import { SettingsService } from '@main/services/settings-service';
import type { DramaEngineStatus } from '@shared/types';

interface EmbeddedServerModule {
  ready: Promise<number>;
  bindAutoSyncDocx: (read: () => Promise<boolean>) => void;
  close?: () => void;
}

// 使用原生运行时 ESM import，避免 esbuild CJS 打包将其转译为 require()
const dynamicImportEsm = new Function('u', 'return import(u)') as (
  url: string
) => Promise<EmbeddedServerModule>;

/**
 * 托管内嵌版「AI 漫剧工作台」完整后端引擎：
 * - 运行在主进程内部随机本机回环端口（127.0.0.1:0），退出自动释放端口
 * - 完整保留全部工业级能力（工作清单、折叠操作时间线、AGY防卡死、多引擎自动兜底、
 *   实时额度、爆款拆解、资产生图质检、角色声线库、Seedance视频生成、系统独立验收、续集与系列规范）
 * - 数据目录独立存放在 %APPDATA%\智影画布综合工作台\drama-engine，不修改原软件目录
 * - 项目根目录始终跟随新软件 settings.projectsDir（默认 Documents\智影画布综合工作台）
 */
export class DramaEngineHost {
  private readonly paths: ResolvedAppPaths;
  private readonly settingsService: SettingsService;
  private readonly logger: RotatingLogger;

  private port: number | null = null;
  private serverMod: EmbeddedServerModule | null = null;
  private startPromise: Promise<DramaEngineStatus> | null = null;
  private lastError: string | undefined;

  constructor(
    deps: { paths: ResolvedAppPaths; settingsService: SettingsService; logger: RotatingLogger },
    private readonly loadServer: typeof dynamicImportEsm = dynamicImportEsm
  ) {
    this.paths = deps.paths;
    this.settingsService = deps.settingsService;
    this.logger = deps.logger;
  }

  private get engineDataDir(): string {
    return path.join(this.paths.userDataDir, 'drama-engine');
  }

  // A preview profile never imports credentials from older installations.
  private async bootstrapInitialEngineConfig(projectsDir: string): Promise<void> {
    await fs.mkdir(this.engineDataDir, { recursive: true });
    const file = path.join(this.engineDataDir, 'settings.json');
    const current = await fs.readFile(file, 'utf8').catch(() => '{}');
    const parsed = JSON.parse(current.replace(/^\uFEFF/, ''));
    if (parsed.projectsDir !== projectsDir)
      await fs.writeFile(file, JSON.stringify({ ...parsed, projectsDir }, null, 2), 'utf8');
  }

  async ensureStarted(): Promise<DramaEngineStatus> {
    const currentSettings = await this.settingsService.getSettings();
    if (this.port !== null) {
      return {
        ready: true,
        port: this.port,
        url: `http://127.0.0.1:${this.port}`,
        projectsDir: currentSettings.projectsDir,
      };
    }

    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = (async () => {
      try {
        const engineRoot = path.join(this.paths.installResourcesDir, 'drama-workbench-engine');
        const serverEntry = path.join(engineRoot, 'server.mjs');
        if (!(await pathExists(serverEntry))) {
          throw new Error(`未找到内置创作者工作台引擎：${serverEntry}`);
        }

        await fs.mkdir(currentSettings.projectsDir, { recursive: true }).catch(() => {});
        await this.bootstrapInitialEngineConfig(currentSettings.projectsDir);

        // 补齐 Windows npm 全局 bin 到 PATH，确保打包/快捷方式启动时可正常调用 claude/codex/gemini/agy
        if (process.platform === 'win32') {
          const npmBin = path.join(app.getPath('appData'), 'npm');
          const pathKey = process.env.Path !== undefined ? 'Path' : 'PATH';
          const curPath = String(process.env[pathKey] || '');
          if (!curPath.toLowerCase().includes(npmBin.toLowerCase())) {
            process.env[pathKey] = curPath ? `${curPath};${npmBin}` : npmBin;
          }
        }

        const agy = await resolveCliExecutable('agy');
        const codex = await resolveCliExecutable('codex');
        if (agy) process.env.ZY_WRITER_AGY = agy;
        if (codex) process.env.ZY_WRITER_CODEX = codex;
        process.env.WB_EMBEDDED = '1';
        process.env.WB_PORT = '0';
        process.env.WB_USER_DIR = this.engineDataDir;
        process.env.WB_SETTINGS = path.join(this.engineDataDir, 'settings.json');
        process.env.WB_SECRETS = path.join(this.engineDataDir, 'secrets.json');
        process.env.WB_DEFAULT_PROJECTS = currentSettings.projectsDir;
        process.env.WB_BUILTIN_SKILLS_DIR = this.paths.builtinSkillsDir;

        const mod = await this.loadServer(pathToFileURL(serverEntry).href);
        mod.bindAutoSyncDocx(async () => (await this.settingsService.getSettings()).autoSyncDocx !== false);
        const port = await mod.ready;
        this.serverMod = mod;
        this.port = port;
        this.lastError = undefined;

        await this.logger.log('INFO', 'drama-engine', '内嵌创作者工作台引擎启动就绪', {
          port,
          projectsDir: currentSettings.projectsDir,
        });

        return {
          ready: true,
          port,
          url: `http://127.0.0.1:${port}`,
          projectsDir: currentSettings.projectsDir,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.lastError = msg;
        this.startPromise = null;
        await this.logger.log('ERROR', 'drama-engine', '内嵌创作者工作台引擎启动失败', {
          error: msg,
        });
        return {
          ready: false,
          port: 0,
          url: '',
          projectsDir: currentSettings.projectsDir,
          error: msg,
        };
      }
    })();

    return this.startPromise;
  }

  async syncProjectsDir(projectsDir: string): Promise<void> {
    if (!this.port) return;
    try {
      await fetch(`http://127.0.0.1:${this.port}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectsDir }),
      });
    } catch (err) {
      await this.logger.log('WARN', 'drama-engine', '同步项目目录至内嵌引擎失败', {
        error: String(err),
      });
    }
  }

  getStatusSnapshot(projectsDir: string): DramaEngineStatus {
    if (this.port) {
      return {
        ready: true,
        port: this.port,
        url: `http://127.0.0.1:${this.port}`,
        projectsDir,
      };
    }
    return {
      ready: false,
      port: 0,
      url: '',
      projectsDir,
      error: this.lastError,
    };
  }

  stop(): void {
    try {
      this.serverMod?.close?.();
    } catch {
      // ignore
    }
    this.serverMod = null;
    this.port = null;
    this.startPromise = null;
  }
}
