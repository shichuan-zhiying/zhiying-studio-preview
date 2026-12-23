import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  assertInsideDir,
  atomicWriteJson,
  atomicWriteText,
  pathExists,
  readJsonSafe,
  sanitizeSegmentName,
  RotatingLogger,
} from '@main/storage/atomic';
import { SettingsService } from '@main/services/settings-service';
import { SkillService } from '@main/services/skill-service';
import { CredentialVault } from '@main/security/vault';
import { syncDocxForMarkdown } from '@main/workflow/docx';
import { runMechanicalAutocheck } from '@main/workflow/autocheck';
import { runBrainTurn, BrainSessionState } from '@main/ai/brain-engine';
import type {
  AutocheckResult,
  ChatMessage,
  DocAnnotation,
  ProjectMeta,
  WorkflowDocInfo,
  WorkflowDocKey,
  WorkflowStageSpec,
  WorkflowStateSnapshot,
  WorkflowStreamEvent,
} from '@shared/types';

export const WORKFLOW_STAGES: WorkflowStageSpec[] = [
  { key: 'viral', title: '爆款拆解', relPath: '拆解/爆款拆解.md', description: '竞品拉片、钩子拆解与制作蓝图' },
  { key: 'story', title: '剧本', relPath: '剧本/剧本.md', description: '剧情大纲、对白、反转与情绪节拍' },
  { key: 'storyboard', title: '分镜与站位', relPath: '提示词/分镜.md', description: '空间圣经、俯视站位与镜头表' },
  { key: 'image', title: '图片提示词', relPath: '提示词/图片提示词.md', description: '连续性锁、@图片N 角色/场景/首帧提示词' },
  { key: 'video', title: '视频提示词', relPath: '提示词/视频提示词.md', description: 'Seedance 2.5 分组视频提示词与运镜' },
  { key: 'sound', title: '配音音乐', relPath: '提示词/配音音乐提示词.md', description: '逐镜音效、声线台词与 Suno 配乐' },
  { key: 'accept', title: '系统验收', relPath: '验收/验收报告.md', description: '商业潜力与一致性独立质检报告' },
];

export class WorkflowService {
  private readonly settingsService: SettingsService;
  private readonly skillService: SkillService;
  private readonly vault: CredentialVault;
  private readonly logger: RotatingLogger;
  private readonly emitEvent: (evt: WorkflowStreamEvent) => void;
  private readonly activeControllers = new Map<string, AbortController>();

  constructor(deps: {
    settingsService: SettingsService;
    skillService: SkillService;
    vault: CredentialVault;
    logger: RotatingLogger;
    emitEvent: (evt: WorkflowStreamEvent) => void;
  }) {
    this.settingsService = deps.settingsService;
    this.skillService = deps.skillService;
    this.vault = deps.vault;
    this.logger = deps.logger;
    this.emitEvent = deps.emitEvent;
  }

  private async resolveProjectDir(projectName: string): Promise<string> {
    const settings = await this.settingsService.getSettings();
    const safeName = sanitizeSegmentName(projectName, '项目名称');
    const dir = assertInsideDir(settings.projectsDir, path.join(settings.projectsDir, safeName));
    if (!(await pathExists(path.join(dir, '.workbench')))) {
      throw new Error(`项目「${safeName}」不存在或未初始化`);
    }
    return dir;
  }

  private stageOf(docKey: WorkflowDocKey): WorkflowStageSpec {
    const s = WORKFLOW_STAGES.find((x) => x.key === docKey);
    if (!s) throw new Error(`未知文档阶段：${docKey}`);
    return s;
  }

  async listDocs(projectDir: string): Promise<WorkflowDocInfo[]> {
    const infos: WorkflowDocInfo[] = [];
    for (const st of WORKFLOW_STAGES) {
      const full = path.join(projectDir, st.relPath);
      const docxPath = full.replace(/\.md$/i, '.docx');
      const exists = await pathExists(full);
      let charCount = 0;
      let updatedAt: string | undefined;
      if (exists) {
        const [raw, stat] = await Promise.all([
          fs.readFile(full, 'utf8').catch(() => ''),
          fs.stat(full).catch(() => null),
        ]);
        charCount = raw.length;
        updatedAt = stat?.mtime.toISOString();
      }
      infos.push({
        key: st.key,
        title: st.title,
        relPath: st.relPath,
        exists,
        charCount,
        updatedAt,
        docxExists: await pathExists(docxPath),
      });
    }
    return infos;
  }

  async runAutocheckForDir(projectDir: string): Promise<AutocheckResult> {
    const readOrEmpty = (rel: string) =>
      fs.readFile(path.join(projectDir, rel), 'utf8').catch(() => '');
    const [image, storyboard, video, sound] = await Promise.all([
      readOrEmpty('提示词/图片提示词.md'),
      readOrEmpty('提示词/分镜.md'),
      readOrEmpty('提示词/视频提示词.md'),
      readOrEmpty('提示词/配音音乐提示词.md'),
    ]);
    return runMechanicalAutocheck({ image, storyboard, video, sound });
  }

  async runAutocheck(projectName: string): Promise<AutocheckResult> {
    const dir = await this.resolveProjectDir(projectName);
    return this.runAutocheckForDir(dir);
  }

  private async loadChatMessages(projectDir: string): Promise<ChatMessage[]> {
    const chatPath = path.join(projectDir, '.workbench', 'chat.json');
    if (await pathExists(chatPath)) {
      return readJsonSafe<ChatMessage[]>(chatPath, []);
    }
    // 兼容导入旧 AI漫剧工作台的 对话.json
    const legacyPath = path.join(projectDir, '.workbench', '对话.json');
    const legacy = await readJsonSafe<Array<{ role?: string; text?: string; content?: string; at?: string }>>(
      legacyPath,
      []
    );
    if (legacy.length > 0) {
      return legacy.map((m, idx) => ({
        id: `legacy_${idx}`,
        role: m.role === 'user' ? 'user' : 'assistant',
        content: m.content || m.text || '',
        timestamp: m.at || new Date().toISOString(),
      }));
    }
    return [];
  }

  private async saveChatMessages(projectDir: string, messages: ChatMessage[]): Promise<void> {
    await atomicWriteJson(path.join(projectDir, '.workbench', 'chat.json'), messages);
  }

  async getState(projectName: string): Promise<WorkflowStateSnapshot> {
    const dir = await this.resolveProjectDir(projectName);
    const meta = await readJsonSafe<Partial<ProjectMeta>>(path.join(dir, '.workbench', 'project.json'), {});
    const [docs, messages, autocheck] = await Promise.all([
      this.listDocs(dir),
      this.loadChatMessages(dir),
      this.runAutocheckForDir(dir),
    ]);
    return {
      projectName,
      phase: meta.phase || 'story',
      running: this.activeControllers.has(projectName),
      docs,
      messages,
      autocheck,
    };
  }

  private async findLatestSnapshotContent(projectDir: string, relPath: string): Promise<string | undefined> {
    const versionsRoot = path.join(projectDir, '.workbench', 'versions');
    if (!(await pathExists(versionsRoot))) return undefined;
    const dirs = (await fs.readdir(versionsRoot).catch(() => [])).sort().reverse();
    for (const d of dirs) {
      const candidate = path.join(versionsRoot, d, relPath);
      if (await pathExists(candidate)) {
        return fs.readFile(candidate, 'utf8').catch(() => undefined);
      }
    }
    return undefined;
  }

  async readDoc(
    projectName: string,
    docKey: WorkflowDocKey
  ): Promise<{ content: string; previousContent?: string; info: WorkflowDocInfo }> {
    const dir = await this.resolveProjectDir(projectName);
    const stage = this.stageOf(docKey);
    const full = path.join(dir, stage.relPath);
    const content = (await pathExists(full)) ? await fs.readFile(full, 'utf8') : '';
    const previousContent = await this.findLatestSnapshotContent(dir, stage.relPath);
    const docs = await this.listDocs(dir);
    const info = docs.find((d) => d.key === docKey)!;
    return { content, previousContent, info };
  }

  private async snapshotAllDocs(projectDir: string, maxKeep = 30): Promise<void> {
    const versionsRoot = path.join(projectDir, '.workbench', 'versions');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const snapDir = path.join(versionsRoot, stamp);
    let copiedAny = false;

    for (const st of WORKFLOW_STAGES) {
      const full = path.join(projectDir, st.relPath);
      if (await pathExists(full)) {
        const target = path.join(snapDir, st.relPath);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.copyFile(full, target);
        copiedAny = true;
      }
    }

    if (copiedAny) {
      const dirs = (await fs.readdir(versionsRoot).catch(() => [])).sort();
      if (dirs.length > maxKeep) {
        const toDelete = dirs.slice(0, dirs.length - maxKeep);
        for (const old of toDelete) {
          await fs.rm(path.join(versionsRoot, old), { recursive: true, force: true }).catch(() => {});
        }
      }
    }
  }

  async saveDoc(
    projectName: string,
    docKey: WorkflowDocKey,
    content: string
  ): Promise<{ info: WorkflowDocInfo; autocheck: AutocheckResult }> {
    const dir = await this.resolveProjectDir(projectName);
    const settings = await this.settingsService.getSettings();
    const stage = this.stageOf(docKey);
    const full = assertInsideDir(dir, path.join(dir, stage.relPath));

    await this.snapshotAllDocs(dir, settings.maxSnapshotVersions);
    await atomicWriteText(full, content);

    if (settings.autoSyncDocx) {
      await syncDocxForMarkdown(full).catch(() => {});
    }

    const [docs, autocheck] = await Promise.all([
      this.listDocs(dir),
      this.runAutocheckForDir(dir),
    ]);
    const info = docs.find((d) => d.key === docKey)!;

    this.emitEvent({
      projectName,
      type: 'docs_updated',
      docs,
      autocheck,
    });

    return { info, autocheck };
  }

  /**
   * 按哈希增量同步已启用的 Skill 到项目 .workbench/skills（比旧版每轮全量删除重拷快 10 倍）
   */
  private async syncEnabledSkillsIncremental(projectDir: string): Promise<string> {
    const targetRoot = path.join(projectDir, '.workbench', 'skills');
    const manifestPath = path.join(targetRoot, '.sync-hash.json');
    const enabled = (await this.skillService.listSkills()).filter((s) => s.enabled);

    const digest = crypto
      .createHash('sha1')
      .update(enabled.map((s) => `${s.name}:${s.updatedAt}:${s.source}`).join('|'))
      .digest('hex');

    const prev = await readJsonSafe<{ hash?: string }>(manifestPath, {});
    if (prev.hash === digest && (await pathExists(targetRoot))) {
      return targetRoot;
    }

    await fs.rm(targetRoot, { recursive: true, force: true });
    await fs.mkdir(targetRoot, { recursive: true });

    for (const s of enabled) {
      const detail = await this.skillService.getSkill(s.name);
      const dstDir = path.join(targetRoot, s.name);
      await fs.mkdir(dstDir, { recursive: true });
      await atomicWriteText(path.join(dstDir, 'SKILL.md'), detail.content);
    }

    await atomicWriteJson(manifestPath, { hash: digest, updatedAt: new Date().toISOString() });
    return targetRoot;
  }

  private async buildProjectGuide(
    projectDir: string,
    projectName: string,
    stageHint?: WorkflowDocKey
  ): Promise<string> {
    const enabled = (await this.skillService.listSkills()).filter((s) => s.enabled);
    const docs = await this.listDocs(projectDir);
    const existingList = docs
      .filter((d) => d.exists)
      .map((d) => `- ${d.title}：\`${d.relPath}\`（${d.charCount} 字）`)
      .join('\n');

    const skillLines = enabled
      .map(
        (s) =>
          `- \`${s.name}\`（${s.title}）→ \`.workbench/skills/${s.name}/SKILL.md\`${s.boundStages.length ? ` [阶段: ${s.boundStages.join(',')}]` : ''}`
      )
      .join('\n');

    const hintLine = stageHint
      ? `\n当前用户聚焦阶段：**${this.stageOf(stageHint).title}**（目标文件：\`${this.stageOf(stageHint).relPath}\`）。`
      : '';

    const appSettings = await this.settingsService.getSettings();
    const customAddonBlock = appSettings.customSystemAddon?.trim()
      ? `\n## 创作者全局自定义附加规范（务必优先遵守）\n${appSettings.customSystemAddon.trim()}`
      : '';

    return [
      `你是「智影画布综合工作台」内置的资深 AI 漫剧导演与编剧助手，正在协作制作项目《${projectName}》。`,
      `当前工作目录即为项目根目录，所有读写操作严格限定在当前目录内。`,
      hintLine,
      appSettings.autoSyncDocx
        ? `\n## 标准文档落盘路径（写入 Markdown 后系统会自动同步 Word 文档）`
        : `\n## 标准文档落盘路径（只写入 Markdown，保留原有 Word 文件）`,
      WORKFLOW_STAGES.map((s) => `- ${s.title}：\`${s.relPath}\`（${s.description}）`).join('\n'),
      `\n## 本项目已有文档`,
      existingList || '- （尚无文档，可按需求直接新建）',
      `\n## 已启用的工作流 Skill（按需读取对应 SKILL.md 严格遵循其中规范）`,
      skillLines || '- （当前未启用任何 Skill）',
      customAddonBlock,
      `\n## 输出与协作要求`,
      `- 全程使用中文沟通，干脆利落、少废话。`,
      `- 写完或改完文档后，必须直接落盘到对应的项目 Markdown 文件中（不要只贴在聊天框里不保存），并在回复中简明汇报改动要点与下一步建议。`,
    ].join('\n');
  }

  async sendMessage(input: {
    projectName: string;
    prompt: string;
    readOnly?: boolean;
    stageHint?: WorkflowDocKey;
    resetSession?: boolean;
  }): Promise<{ started: boolean }> {
    const projectName = input.projectName;
    if (this.activeControllers.has(projectName)) {
      throw new Error('当前项目正在运行 AI 任务，请等待完成或先点击「停止」');
    }

    const projectDir = await this.resolveProjectDir(projectName);
    const settings = await this.settingsService.getSettings();
    const providers = await this.settingsService.listProviders();
    const activeProvider =
      providers.find((p) => p.id === settings.activeWritingProviderId) ||
      providers.find((p) => p.mode === settings.activeBrainMode && p.capabilities.includes('writing')) ||
      providers[0];

    if (!activeProvider) {
      throw new Error('未找到可用的写作模型大脑通道，请先前往「设置与大脑」配置');
    }

    const apiKey = await this.vault.getSecret(`provider:${activeProvider.id}`);
    const messages = await this.loadChatMessages(projectDir);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: input.prompt.trim(),
      timestamp: new Date().toISOString(),
    };
    messages.push(userMsg);
    await this.saveChatMessages(projectDir, messages);

    const controller = new AbortController();
    this.activeControllers.set(projectName, controller);
    this.emitEvent({ projectName, type: 'start', text: activeProvider.name });

    // 异步后台执行，流式推送事件给渲染进程
    void (async () => {
      const toolsUsed: string[] = [];
      try {
        await this.snapshotAllDocs(projectDir, settings.maxSnapshotVersions);
        const skillsDir = await this.syncEnabledSkillsIncremental(projectDir);
        const guide = await this.buildProjectGuide(projectDir, projectName, input.stageHint);
        const enabledSkills = (await this.skillService.listSkills()).filter((s) => s.enabled);

        const metaPath = path.join(projectDir, '.workbench', 'project.json');
        const meta = await readJsonSafe<ProjectMeta>(metaPath, {
          schemaVersion: 1,
          id: crypto.randomUUID(),
          name: projectName,
          kind: 'drama',
          phase: input.stageHint || 'story',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          aspectRatio: '9:16',
          videoModel: 'seedance-2.5',
          refDirs: [],
        });

        const sessionKey =
          activeProvider.protocol === 'cli_bridge'
            ? activeProvider.cliKind || 'agy'
            : 'api';
        const sessions = meta.sessions ?? {};
        const session: BrainSessionState =
          input.resetSession || !sessions[sessionKey]
            ? { id: '', started: false }
            : { ...sessions[sessionKey]! };

        const reply = await runBrainTurn({
          provider: activeProvider,
          apiKey,
          cwd: projectDir,
          prompt: input.prompt.trim(),
          guide,
          session,
          readOnly: input.readOnly,
          signal: controller.signal,
          enabledSkills,
          skillsDir,
          onEvent: (evt) => {
            if (evt.type === 'tool') toolsUsed.push(evt.text);
            this.emitEvent({ projectName, type: evt.type, text: evt.text });
          },
          onDocWritten: async (relPath) => {
            if (settings.autoSyncDocx && relPath.endsWith('.md')) {
              await syncDocxForMarkdown(path.join(projectDir, relPath)).catch(() => {});
            }
          },
        });

        // 写回会话 ID 与时间戳
        sessions[sessionKey] = session;
        meta.sessions = sessions;
        if (input.stageHint) meta.phase = input.stageHint;
        meta.updatedAt = new Date().toISOString();
        await atomicWriteJson(metaPath, meta);

        // 对所有已存在的 Markdown 同步 .docx
        if (settings.autoSyncDocx) {
          for (const st of WORKFLOW_STAGES) {
            const full = path.join(projectDir, st.relPath);
            if (await pathExists(full)) {
              await syncDocxForMarkdown(full).catch(() => {});
            }
          }
        }

        const assistantMsg: ChatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: reply,
          timestamp: new Date().toISOString(),
          providerName: activeProvider.name,
          model: activeProvider.selectedModel,
          tools: Array.from(new Set(toolsUsed)),
        };

        const latestMsgs = await this.loadChatMessages(projectDir);
        latestMsgs.push(assistantMsg);
        await this.saveChatMessages(projectDir, latestMsgs);

        const [docs, autocheck] = await Promise.all([
          this.listDocs(projectDir),
          this.runAutocheckForDir(projectDir),
        ]);

        this.emitEvent({
          projectName,
          type: 'done',
          message: assistantMsg,
          docs,
          autocheck,
        });
      } catch (err) {
        const errText = err instanceof Error ? err.message : String(err);
        await this.logger.log('ERROR', 'workflow:sendMessage', errText, { projectName });
        const errMsg: ChatMessage = {
          id: `e_${Date.now()}`,
          role: 'assistant',
          content: `执行中止或报错：${errText}`,
          timestamp: new Date().toISOString(),
          providerName: activeProvider.name,
          model: activeProvider.selectedModel,
          error: true,
        };
        const latestMsgs = await this.loadChatMessages(projectDir);
        latestMsgs.push(errMsg);
        await this.saveChatMessages(projectDir, latestMsgs);

        this.emitEvent({
          projectName,
          type: 'error',
          text: errText,
          message: errMsg,
        });
      } finally {
        this.activeControllers.delete(projectName);
      }
    })();

    return { started: true };
  }

  async sendAnnotations(input: {
    projectName: string;
    docKey: WorkflowDocKey;
    annotations: DocAnnotation[];
    overallNote?: string;
  }): Promise<{ started: boolean }> {
    const stage = this.stageOf(input.docKey);
    const lines = [
      `【文档划词修改意见】`,
      `目标文档：${stage.title}（${stage.relPath}）`,
      `请先阅读该文档，逐条落实以下修改意见并直接写回 \`${stage.relPath}\`（未提及部分尽量保持原样）：`,
    ];
    input.annotations.forEach((a, idx) => {
      lines.push(`\n${idx + 1}. 针对原文：「${a.quote}」\n   修改意见：${a.comment}`);
    });
    if (input.overallNote?.trim()) {
      lines.push(`\n【整体补充要求】\n${input.overallNote.trim()}`);
    }
    return this.sendMessage({
      projectName: input.projectName,
      prompt: lines.join('\n'),
      stageHint: input.docKey,
    });
  }

  stopRun(projectName: string): boolean {
    const ctrl = this.activeControllers.get(projectName);
    if (!ctrl) return false;
    ctrl.abort();
    this.activeControllers.delete(projectName);
    return true;
  }

  abortAll(): void {
    for (const ctrl of this.activeControllers.values()) {
      ctrl.abort();
    }
    this.activeControllers.clear();
  }

  async clearChat(projectName: string): Promise<boolean> {
    const dir = await this.resolveProjectDir(projectName);
    await this.saveChatMessages(dir, []);
    const metaPath = path.join(dir, '.workbench', 'project.json');
    const meta = await readJsonSafe<ProjectMeta | null>(metaPath, null);
    if (meta) {
      meta.sessions = {};
      await atomicWriteJson(metaPath, meta);
    }
    return true;
  }
}
