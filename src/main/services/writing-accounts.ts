import fs from 'node:fs/promises';
import path from 'node:path';
import { WriterSetup } from './writer-setup';
import { shell } from 'electron';
import { resolveCliExecutable } from '@main/ai/account-detector';
import { runCliCommand } from '@main/ai/runner';
import type { DramaEngineHost } from './drama-engine-host';
import type { SettingsService } from './settings-service';
import type { WriterKind, WriterAction, WriterInfo } from '@shared/types';

// Only the official clients own the login flow. Never return CLI output or tokens to the UI.
const providers = {
  agy: {
    login: ['login'],
    status: ['login', '--status'],
    page: 'https://antigravity.google/docs/getting-started/?tab=cli',
  },
  codex: { login: ['login'], status: ['login', 'status'], page: 'https://learn.chatgpt.com/docs/codex/cli' },
};
export function selectableModels(raw: string) {
  return Array.from(
    new Set(
      raw
        .split(/\r?\n/)
        .map((s) => s.trim().split(/\s+/)[0])
        .filter((s) => /^(?:gemini|claude)-[a-zA-Z0-9_.-]{1,70}$/.test(s))
    )
  ).slice(0, 60);
}
const isVirtualAgyPreset = (m: string) => m === 'studio-auto' || m === 'gemini-auto';
const isValidAgyModel = (m: string) =>
  isVirtualAgyPreset(m) || /^(?:gemini|claude)-[a-z0-9_.-]{1,70}$/i.test(m);
export class WritingAccounts {
  private running = new Map<WriterKind, AbortController>();
  private selecting = false;
  constructor(
    private userDir: string,
    private engine: DramaEngineHost,
    private settings: SettingsService,
    private setup = new WriterSetup()
  ) {}
  private async callEngine(url: string, data?: object) {
    const service = await this.engine.ensureStarted();
    if (!service.ready) throw Error('创作服务尚未就绪，请稍后重试。');
    const resp = await fetch(service.url + '/api/providers' + url, {
      method: data ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) throw Error('工作台暂时无法切换写作模型，请稍后重试。');
    return (await resp.json()) as { current: { providerId: string; model: string } };
  }
  async act(kind: WriterKind, action: WriterAction, model = ''): Promise<WriterInfo> {
    if (kind !== 'agy' && kind !== 'codex') throw Error('不支持这个账号类型');
    const spec = providers[kind];
    if (
      typeof model !== 'string' ||
      (model !== '' && (kind !== 'agy' || !isValidAgyModel(model)))
    )
      throw Error('请选择列表中的模型');
    if (action === 'guide') await shell.openExternal(spec.page);
    if (action === 'cancel') this.running.get(kind)?.abort();
    let exe = await resolveCliExecutable(kind);
    const result: WriterInfo = {
      kind,
      installed: !!exe,
      signedIn: false,
      models: [],
      active: false,
      model: '',
      apiKeyMode: false,
    };
    const cwd = path.join(this.userDir, 'writer-check');
    await fs.mkdir(cwd, { recursive: true });
    if (!exe) {
      result.installer = await this.setup.supported();
      if (action !== 'install') return result;
      const installed = await this.setup.install(kind, cwd);
      if (!installed) {
        result.hint = '安装已取消。';
        return result;
      }
      exe = await resolveCliExecutable(kind);
      if (!exe) {
        result.hint = 'Windows 已完成安装。请重新打开智影，点击「重新检测」。';
        return result;
      }
      result.installed = true;
    }
    if (kind === 'agy') process.env.ZY_WRITER_AGY = exe;
    else process.env.ZY_WRITER_CODEX = exe;
    if (action === 'login') {
      if (this.running.has(kind)) throw Error('登录窗口已打开，请在浏览器完成授权。');
      const controller = new AbortController();
      this.running.set(kind, controller);
      try {
        await runCliCommand(exe, spec.login, { cwd, timeoutMs: 180000, signal: controller.signal });
      } catch {
        throw Error(
          controller.signal.aborted
            ? '登录已取消。'
            : '登录未完成。请检查默认浏览器和网络，完成后点“重新检测”。'
        );
      } finally {
        this.running.delete(kind);
      }
    }
    try {
      const probe = await runCliCommand(exe, spec.status, { cwd, timeoutMs: 12000 });
      const status = (probe.stdout + ' ' + probe.stderr).replace(/\x1b\[[0-9;]+m/g, '');
      result.signedIn =
        /(?:signed|logged) in|authenticated|已登录/i.test(status) &&
        !/not (?:signed|logged) in|unauthenticated|not authenticated|please log in|login required|未登录/i.test(
          status
        );
      if (!result.signedIn) result.hint = '请在浏览器中完成官方登录。';
      result.apiKeyMode = kind === 'codex' && /api[ _-]?key/i.test(probe.stdout + ' ' + probe.stderr);
    } catch {
      result.hint = '暂未确认登录，请登录或更新官方客户端后重试。';
    }
    if (result.signedIn && kind === 'agy' && action !== 'cancel') {
      try {
        result.models = selectableModels(
          (await runCliCommand(exe, ['models'], { cwd, timeoutMs: 12000 })).stdout
        );
      } catch {
        result.hint = '暂时未取到模型列表，可以重新检测。';
      }
    }
    const providerId = kind + '-official';
    const previous = (await this.callEngine('')).current;
    result.active =
      result.signedIn &&
      previous.providerId === providerId &&
      (kind !== 'agy' || isVirtualAgyPreset(previous.model) || result.models.includes(previous.model));
    result.model = result.active ? previous.model : '';
    const chosen =
      kind === 'agy'
        ? model || result.models.find((m) => m.endsWith('-medium')) || result.models[0] || ''
        : '';
    if (action === 'select' || action === 'test') {
      if (!result.signedIn) throw Error('请先完成官方账号登录，再继续。');
      const allowedChoice =
        isVirtualAgyPreset(chosen) ? result.models.length > 0 : result.models.includes(chosen);
      if (kind === 'agy' && (!chosen || !allowedChoice))
        throw Error('没有取到此账号可用的 Gemini 模型。请刷新模型列表。');
      if (action === 'test') {
        const probeModel =
          kind === 'agy' && isVirtualAgyPreset(chosen)
            ? result.models.find((m) => m === 'gemini-4-neon-xhigh') ||
              result.models.find((m) => m.startsWith('gemini-')) ||
              result.models[0]
            : chosen;
        const ask = '只回复 ZY_OK。不要访问文件，不要调用任何工具。';
        const args =
          kind === 'agy'
            ? ['--mode', 'plan', '--model', probeModel, '-p', ask]
            : ['exec', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-'];
        try {
          const r = await runCliCommand(exe, args, {
            cwd,
            timeoutMs: 70000,
            input: kind === 'codex' ? ask : undefined,
          });
          if (!r.stdout.includes('ZY_OK')) throw Error('unexpected');
          result.verified = true;
        } catch {
          throw Error('写作测试未通过。请检查网络、账号额度和模型权限，或更换模型。');
        }
      } else {
        if (this.selecting) throw Error('正在保存上次选择，请稍候。');
        this.selecting = true;
        try {
          const p = (await this.settings.listProviders()).find((v) => v.id === 'user-account-' + kind);
          if (!p) throw Error('找不到写作配置');
          const old = await this.settings.getSettings();
          await this.callEngine('/select', { providerId, model: chosen });
          try {
            await this.settings.saveProvider({
              ...p,
              models: kind === 'agy' ? result.models : p.models,
              selectedModel: chosen,
              enabled: true,
            });
            await this.settings.updateSettings({
              activeBrainMode: 'user_account',
              activeWritingProviderId: p.id,
              writerChoice: kind,
            });
          } catch (err) {
            await this.callEngine('/select', previous).catch(() => {});
            await this.settings.saveProvider(p).catch(() => {});
            await this.settings
              .updateSettings({
                activeBrainMode: old.activeBrainMode,
                activeWritingProviderId: old.activeWritingProviderId,
                writerChoice: old.writerChoice,
              })
              .catch(() => {});
            throw Error('保存失败，请检查本地磁盘空间和权限。');
          }
          result.model = chosen;
          result.active = true;
        } finally {
          this.selecting = false;
        }
      }
    }
    return result;
  }
}
