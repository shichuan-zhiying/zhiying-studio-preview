import { atomicWriteJson, readJsonSafe } from '@main/storage/atomic';
import { ResolvedAppPaths } from '@main/storage/paths';
import { CredentialVault } from '@main/security/vault';
import { DEFAULT_THEME_PRESET, resolveThemePreset } from '@shared/theme';
import { AppSettings, CustomWorkflowStage, ProviderProfile } from '@shared/types';

export const SETTINGS_SCHEMA_VERSION = 2;

export function createDefaultWorkflowStages(): CustomWorkflowStage[] {
  return [
    { id: 'st-viral', key: 'viral', title: '爆款拆解', relPath: '拆解/爆款拆解.md', description: '竞品拉片、前3秒钩子拆解与制作蓝图', checkpoint: false, enabled: true },
    { id: 'st-story', key: 'story', title: '剧本', relPath: '剧本/剧本.md', description: '剧情大纲、对白、反转与情绪节拍', checkpoint: true, enabled: true },
    { id: 'st-storyboard', key: 'storyboard', title: '分镜与站位', relPath: '提示词/分镜.md', description: '空间圣经、俯视站位与镜头表', checkpoint: true, enabled: true },
    { id: 'st-image', key: 'image', title: '图片提示词', relPath: '提示词/图片提示词.md', description: '连续性锁、@图片N 角色/场景/首帧提示词', checkpoint: false, enabled: true },
    { id: 'st-video', key: 'video', title: '视频提示词', relPath: '提示词/视频提示词.md', description: '分组视频提示词与运镜动作设计', checkpoint: false, enabled: true },
    { id: 'st-sound', key: 'sound', title: '配音音乐', relPath: '提示词/配音音乐提示词.md', description: '逐镜音效、声线台词与 Suno 配乐', checkpoint: false, enabled: true },
    { id: 'st-accept', key: 'accept', title: '系统验收', relPath: '验收/验收报告.md', description: '商业潜力与一致性独立只读验收', checkpoint: false, enabled: true },
  ];
}

export function createDefaultProviders(): ProviderProfile[] {
  return [
    {
      id: 'official-relay-writing',
      name: '官方预置写作中转站（开箱即用）',
      mode: 'official_relay',
      protocol: 'openai',
      capabilities: ['writing', 'review'],
      baseUrl: '',
      models: ['gemini-2.5-pro', 'claude-sonnet-4-5', 'gpt-4.1'],
      selectedModel: 'gemini-2.5-pro',
      enabled: true,
      isBuiltin: true,
      description: '由软件官方预置的 Gemini / Claude / GPT 写作与审稿通道（后期可直接接入官方积分计费网关）',
    },
    {
      id: 'official-relay-media',
      name: '官方预置生图与视频通道',
      mode: 'official_relay',
      protocol: 'openai',
      capabilities: ['image', 'video'],
      baseUrl: '',
      models: ['gpt-image-1', 'seedream-3.0', 'seedance-2.5'],
      selectedModel: 'gpt-image-1',
      enabled: true,
      isBuiltin: true,
      description: '官方预置图像生成、九宫格推演与视频生成聚合通道',
    },
    {
      id: 'user-account-agy',
      name: '自有账号 · Google 订阅（Gemini 4 / Antigravity）',
      mode: 'user_account',
      protocol: 'cli_bridge',
      capabilities: ['writing', 'review'],
      baseUrl: '',
      models: [],
      selectedModel: '',
      cliKind: 'agy',
      enabled: true,
      isBuiltin: true,
      description: '直接复用你本机已登录的 Google AI 订阅额度（无需填写 API Key，支持查看实时剩余额度）',
    },
    {
      id: 'user-account-gemini',
      name: '自有账号 · Google Gemini CLI（个人 OAuth）',
      mode: 'user_account',
      protocol: 'cli_bridge',
      capabilities: ['writing', 'review'],
      baseUrl: '',
      models: ['gemini-2.5-pro', 'gemini-2.5-flash'],
      selectedModel: 'gemini-2.5-pro',
      cliKind: 'gemini',
      enabled: true,
      isBuiltin: true,
      description: '复用你本机 Gemini CLI 个人 OAuth 登录态作为写作模型大脑',
    },
    {
      id: 'user-account-claude',
      name: '自有账号 · Claude 订阅',
      mode: 'user_account',
      protocol: 'cli_bridge',
      capabilities: ['writing', 'review'],
      baseUrl: '',
      models: ['claude-sonnet-4-5', 'claude-opus-4-1'],
      selectedModel: 'claude-sonnet-4-5',
      cliKind: 'claude',
      enabled: true,
      isBuiltin: true,
      description: '使用你自己的 Claude 订阅账号额度（自动桥接本机登录态）',
    },
    {
      id: 'user-account-codex',
      name: '自有账号 · OpenAI / Codex',
      mode: 'user_account',
      protocol: 'cli_bridge',
      capabilities: ['writing', 'review'],
      baseUrl: '',
      models: [],
      selectedModel: '',
      cliKind: 'codex',
      enabled: true,
      isBuiltin: true,
      description: '使用你自己的 OpenAI / Codex 账号额度用于写作与视觉验收',
    },
    {
      id: 'custom-api-default',
      name: '自定义中转站 API（OpenAI / Gemini / Claude 兼容）',
      mode: 'custom_api',
      protocol: 'openai',
      capabilities: ['writing', 'image', 'video', 'review'],
      baseUrl: 'https://api.openai.com/v1',
      models: ['gemini-2.5-pro', 'claude-sonnet-4-5', 'gpt-4.1', 'gpt-image-1'],
      selectedModel: 'gemini-2.5-pro',
      enabled: true,
      isBuiltin: true,
      description: '填写任意第三方中转站地址与加密 API Key，支持自由切换模型',
    },
    {
      id: 'local-comfyui',
      name: '本地 ComfyUI 算力引擎',
      mode: 'custom_api',
      protocol: 'comfyui',
      capabilities: ['image', 'video'],
      baseUrl: 'http://127.0.0.1:8188',
      models: ['sdxl', 'flux', 'local-workflow'],
      selectedModel: 'flux',
      enabled: true,
      isBuiltin: true,
      description: '直连本机 ComfyUI 工作流，零 API 算力成本',
    },
  ];
}

export class SettingsService {
  private readonly paths: ResolvedAppPaths;
  private readonly vault: CredentialVault;

  constructor(paths: ResolvedAppPaths, vault: CredentialVault) {
    this.paths = paths;
    this.vault = vault;
  }

  private defaultSettings(): AppSettings {
    return {
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      themePreset: DEFAULT_THEME_PRESET,
      projectsDir: this.paths.defaultProjectsDir,
      runMode: 'production',
      confirmBeforePaidMedia: true,
      activeBrainMode: 'user_account',
      activeWritingProviderId: 'user-account-agy',
      writingAutoTier: true,
      writingDraftModel: 'Gemini 4 Neon (High)',
      writingReviseModel: 'Gemini 4 Neon (Medium)',
      activeImageProviderId: 'official-relay-media',
      imageModel: 'gpt-image-1',
      imageConcurrency: 5,
      imageQuality: 'high',
      imageReviewMode: 'budget',
      imageReviewEngine: 'codex',
      imageReviewModel: 'gpt-5',
      imageReviewEffort: 'minimal',
      activeVideoProviderId: 'official-relay-media',
      videoChannelType: 'ark_v3',
      videoModel: 'seedance-2.5',
      videoResolution: '720p',
      videoDurationSec: 5,
      videoAutoTailFrame: true,
      defaultAspectRatio: '9:16',
      autoSyncDocx: true,
      maxSnapshotVersions: 30,
      customSystemAddon: '',
      recentSeries: [],
      updateSourceMode: 'none',
      updateSourcePath: '',
      updateSourceUrl: '',
      updateAutoCheck: true,
    };
  }

  async getSettings(): Promise<AppSettings> {
    const defaults = this.defaultSettings();
    const stored = await readJsonSafe<Partial<AppSettings>>(this.paths.settingsFile, {});
    return {
      ...defaults,
      ...stored,
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      themePreset: resolveThemePreset(stored.themePreset),
      projectsDir: stored.projectsDir?.trim() || defaults.projectsDir,
      imageConcurrency: Math.min(20, Math.max(1, Number(stored.imageConcurrency ?? defaults.imageConcurrency))),
    };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const current = await this.getSettings();
    const next: AppSettings = {
      ...current,
      ...patch,
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      themePreset: resolveThemePreset(patch.themePreset ?? current.themePreset),
    };
    if (!next.projectsDir || !next.projectsDir.trim()) {
      next.projectsDir = this.paths.defaultProjectsDir;
    }
    next.imageConcurrency = Math.min(20, Math.max(1, Number(next.imageConcurrency || 4)));
    if (!['none', 'folder', 'https'].includes(next.updateSourceMode)) {
      next.updateSourceMode = 'none';
    }
    next.updateSourcePath = String(next.updateSourcePath || '').trim();
    next.updateSourceUrl = String(next.updateSourceUrl || '').trim().replace(/\/+$/, '');
    next.updateAutoCheck = next.updateAutoCheck !== false;
    await atomicWriteJson(this.paths.settingsFile, next);
    return next;
  }

  async listProviders(): Promise<ProviderProfile[]> {
    const defaults = createDefaultProviders();
    const stored = await readJsonSafe<ProviderProfile[] | null>(this.paths.providersFile, null);
    let list: ProviderProfile[];
    if (stored && stored.length > 0) {
      // 自动补齐新增的内置通道（例如 user-account-agy）
      const existingIds = new Set(stored.map((p) => p.id));
      const missingBuiltins = defaults.filter((d) => !existingIds.has(d.id));
      list = [...missingBuiltins, ...stored];
    } else {
      list = defaults;
    }

    const hydrated: ProviderProfile[] = [];
    for (const item of list) {
      const hasSecret = await this.vault.hasSecret(`provider:${item.id}`);
      hydrated.push({ ...item, hasSecret });
    }
    return hydrated;
  }

  async saveProvider(provider: ProviderProfile, apiKey?: string | null): Promise<ProviderProfile[]> {
    const list = await this.listProviders();
    const cleanProvider: ProviderProfile = {
      ...provider,
      id: provider.id.trim(),
      name: provider.name.trim() || '未命名通道',
      baseUrl: provider.baseUrl.trim(),
      models: Array.from(new Set(provider.models.map((m) => m.trim()).filter(Boolean))),
      selectedModel: provider.selectedModel.trim(),
    };
    delete cleanProvider.hasSecret;

    if (!cleanProvider.id) {
      throw new Error('通道 ID 不能为空');
    }

    const idx = list.findIndex((p) => p.id === cleanProvider.id);
    const nextList = list.map(({ hasSecret: _ignored, ...rest }) => rest);
    if (idx >= 0) {
      nextList[idx] = cleanProvider;
    } else {
      nextList.push(cleanProvider);
    }

    await atomicWriteJson(this.paths.providersFile, nextList);

    if (apiKey !== undefined) {
      if (apiKey === null || apiKey.trim() === '') {
        await this.vault.deleteSecret(`provider:${cleanProvider.id}`);
      } else {
        await this.vault.setSecret(`provider:${cleanProvider.id}`, apiKey);
      }
    }

    return this.listProviders();
  }

  async deleteProvider(providerId: string): Promise<ProviderProfile[]> {
    const list = await this.listProviders();
    const target = list.find((p) => p.id === providerId);
    if (target?.isBuiltin) {
      throw new Error('官方预置通道不可删除，可选择停用或切换其他通道');
    }
    const nextList = list
      .filter((p) => p.id !== providerId)
      .map(({ hasSecret: _ignored, ...rest }) => rest);
    await atomicWriteJson(this.paths.providersFile, nextList);
    await this.vault.deleteSecret(`provider:${providerId}`);
    return this.listProviders();
  }

  async clearProviderSecret(providerId: string): Promise<boolean> {
    await this.vault.deleteSecret(`provider:${providerId}`);
    return true;
  }

  async getWorkflowStages(): Promise<CustomWorkflowStage[]> {
    const stored = await readJsonSafe<CustomWorkflowStage[] | null>(this.paths.workflowFile, null);
    if (stored && stored.length > 0) return stored;
    return createDefaultWorkflowStages();
  }

  async saveWorkflowStages(stages: CustomWorkflowStage[]): Promise<CustomWorkflowStage[]> {
    const cleaned = stages
      .map((s, i) => ({
        id: s.id?.trim() || `st-custom-${Date.now()}-${i}`,
        key: s.key?.trim() || `stage_${i + 1}`,
        title: s.title?.trim() || `阶段 ${i + 1}`,
        relPath: s.relPath?.trim() || `提示词/自定义阶段${i + 1}.md`,
        description: s.description?.trim() || '',
        checkpoint: Boolean(s.checkpoint),
        enabled: s.enabled !== false,
      }))
      .filter((s) => s.title.length > 0);
    await atomicWriteJson(this.paths.workflowFile, cleaned);
    return cleaned;
  }

  async resetWorkflowStages(): Promise<CustomWorkflowStage[]> {
    const defaults = createDefaultWorkflowStages();
    await atomicWriteJson(this.paths.workflowFile, defaults);
    return defaults;
  }
}
