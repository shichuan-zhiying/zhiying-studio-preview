import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  assertInsideDir,
  atomicWriteJson,
  pathExists,
  readJsonSafe,
  sanitizeSegmentName,
} from '@main/storage/atomic';
import { resolveAppPaths } from '@main/storage/paths';
import { CredentialVault, SafeStorageLike } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { DEFAULT_THEME_PRESET, THEME_PRESETS, getThemeMeta, resolveThemePreset } from '@shared/theme';

const REAL_BUILTIN_SKILLS_ROOT = path.resolve(__dirname, '../resources');

function createMockSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (plainText: string) =>
      Buffer.from(`ENC_DPAPI::${Buffer.from(plainText, 'utf8').toString('hex')}`, 'utf8'),
    decryptString: (buf: Buffer) => {
      const s = buf.toString('utf8');
      if (!s.startsWith('ENC_DPAPI::')) throw new Error('bad cipher');
      return Buffer.from(s.slice('ENC_DPAPI::'.length), 'hex').toString('utf8');
    },
  };
}

describe('Sprint 1 商业级安全底座、三层文件系统与 22 套 Skill 验证', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-studio-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('原子写盘 + 文件锁在 30 次高并发写入下零损坏', async () => {
    const target = path.join(tmpRoot, 'state.json');
    await Promise.all(
      Array.from({ length: 30 }, (_, i) => atomicWriteJson(target, { seq: i, payload: 'x'.repeat(200) }))
    );
    const finalData = await readJsonSafe<{ seq: number; payload: string } | null>(target, null);
    expect(finalData).not.toBeNull();
    expect(finalData?.payload.length).toBe(200);
    expect(finalData?.seq).toBe(29);
  });

  it('严格路径边界与 Windows 非法名称拦截', () => {
    const base = path.join(tmpRoot, 'projects');
    expect(() => assertInsideDir(base, path.join(base, '..', 'secret.txt'))).toThrow();
    expect(assertInsideDir(base, path.join(base, 'demo', 'a.md'))).toContain('demo');
    expect(() => sanitizeSegmentName('../hack')).toThrow();
    expect(() => sanitizeSegmentName('CON')).toThrow();
    expect(() => sanitizeSegmentName('bad:name')).toThrow();
    expect(sanitizeSegmentName('修仙逆袭_第01集')).toBe('修仙逆袭_第01集');
  });

  it('CredentialVault 使用系统加密且绝不明文落盘，删除后立即失效', async () => {
    const credFile = path.join(tmpRoot, 'credentials.enc');
    const vault = new CredentialVault(credFile, createMockSafeStorage());
    const secret = 'sk-test-super-secret-998877';

    await vault.setSecret('provider:custom', secret);
    const rawOnDisk = await fs.readFile(credFile, 'utf8');
    expect(rawOnDisk).not.toContain(secret);
    expect(rawOnDisk).toContain('dpapi_safeStorage');
    expect(await vault.getSecret('provider:custom')).toBe(secret);

    await vault.deleteSecret('provider:custom');
    expect(await vault.getSecret('provider:custom')).toBeUndefined();
    expect(await vault.hasSecret('provider:custom')).toBe(false);
  });

  it('项目新建生成完整参照 AI漫剧工作台目录，并支持一键无损导入旧项目', async () => {
    const paths = resolveAppPaths({
      userDataDir: path.join(tmpRoot, 'userData'),
      documentsDir: path.join(tmpRoot, 'Documents'),
      installResourcesDir: REAL_BUILTIN_SKILLS_ROOT,
    });
    const vault = new CredentialVault(paths.credentialsFile, createMockSafeStorage());
    const settingsService = new SettingsService(paths, vault);
    const projectService = new ProjectService(paths, settingsService);

    const created = await projectService.createProject({
      name: '都市异能_第01集',
      kind: 'drama',
      seriesName: '都市异能',
      aspectRatio: '9:16',
    });

    expect(created.name).toBe('都市异能_第01集');
    expect(await pathExists(path.join(created.dirPath, '剧本'))).toBe(true);
    expect(await pathExists(path.join(created.dirPath, '提示词'))).toBe(true);
    expect(await pathExists(path.join(created.dirPath, '图片/角色'))).toBe(true);
    expect(await pathExists(path.join(created.dirPath, '声线/原始'))).toBe(true);
    expect(await pathExists(path.join(created.dirPath, '最终文档'))).toBe(true);
    expect(await pathExists(path.join(created.dirPath, '.workbench/project.json'))).toBe(true);
    expect(await pathExists(path.join(paths.defaultProjectsDir, '_系列', '都市异能', '制作规范.md'))).toBe(
      true
    );

    // 模拟旧 AI漫剧工作台项目目录
    const legacyProj = path.join(paths.legacyWorkbenchProjectsDir, '旧爆款漫剧');
    await fs.mkdir(path.join(legacyProj, '.workbench'), { recursive: true });
    await fs.mkdir(path.join(legacyProj, '剧本'), { recursive: true });
    await fs.writeFile(path.join(legacyProj, '剧本', '剧本.md'), '# 第一集剧本\n主角登场', 'utf8');
    await fs.writeFile(
      path.join(legacyProj, '.workbench', '状态.json'),
      JSON.stringify({ phase: 'video', videoModel: 'seedance-2.5' }),
      'utf8'
    );
    await fs.writeFile(
      path.join(legacyProj, '.workbench', '画布.json'),
      JSON.stringify({ nodes: [{ id: 'n1' }], edges: [] }),
      'utf8'
    );

    const scanned = await projectService.scanLegacyWorkbenchProjects();
    expect(scanned.length).toBe(1);
    expect(scanned[0].name).toBe('旧爆款漫剧');

    const imported = await projectService.importLegacyProject(scanned[0].dirPath);
    expect(imported.project.name).toBe('旧爆款漫剧');
    expect(imported.project.stats.docsCount).toBe(1);
    expect(imported.project.stats.canvasNodesCount).toBe(1);
    // 确认原项目完好无损
    expect(await pathExists(path.join(legacyProj, '剧本', '剧本.md'))).toBe(true);
  });

  it('22 套默认内置 Skill 全量加载，并支持编辑备份、历史回滚、启停与还原默认', async () => {
    const paths = resolveAppPaths({
      userDataDir: path.join(tmpRoot, 'userData'),
      documentsDir: path.join(tmpRoot, 'Documents'),
      installResourcesDir: REAL_BUILTIN_SKILLS_ROOT,
    });
    const skillService = new SkillService(paths);

    const list = await skillService.listSkills();
    expect(list.length).toBe(22);
    expect(list.some((s) => s.name === 'short-drama-director')).toBe(true);
    expect(list.some((s) => s.name === 'seedance-storyboard-s1')).toBe(true);
    expect(list.some((s) => s.name === 'anime-2d-style-layer')).toBe(true);
    expect(list.some((s) => s.name === 'suno-engineer')).toBe(true);

    // 停用与重新启用
    await skillService.setEnabled('suno-engineer', false);
    expect((await skillService.getSkill('suno-engineer')).enabled).toBe(false);
    await skillService.setEnabled('suno-engineer', true);
    expect((await skillService.getSkill('suno-engineer')).enabled).toBe(true);

    // 编辑内置 Skill（应触发覆盖并自动创建 .history 备份且保留 references）
    const orig = await skillService.getSkill('drama-evaluator');
    expect(orig.referenceFiles.length).toBeGreaterThan(0);

    const edited = await skillService.saveSkill({
      name: 'drama-evaluator',
      content: `${orig.content}\n\n## 测试自定义补充规则\n- 严格检查节奏\n`,
      reason: '单测编辑',
    });
    expect(edited.source).toBe('override');
    expect(edited.content).toContain('测试自定义补充规则');
    expect(edited.referenceFiles.length).toBe(orig.referenceFiles.length);

    const history = await skillService.listHistory('drama-evaluator');
    expect(history.length).toBeGreaterThanOrEqual(1);

    // 还原默认
    const restored = await skillService.resetToBuiltin('drama-evaluator');
    expect(restored.source).toBe('builtin');
    expect(restored.content).not.toContain('测试自定义补充规则');

    // 新建与删除自定义 Skill
    const custom = await skillService.saveSkill({
      name: 'my-custom-style',
      content: '# 我的自定义画风\n水墨赛博朋克',
      isNew: true,
    });
    expect(custom.source).toBe('user');
    expect((await skillService.listSkills()).length).toBe(23);

    await skillService.removeSkill('my-custom-style');
    expect((await skillService.listSkills()).length).toBe(22);
  });

  it('SettingsService 支持全维度自定义参数与自定义制作流程阶段持久化及重置', async () => {
    const paths = resolveAppPaths({
      userDataDir: path.join(tmpRoot, 'userData'),
      documentsDir: path.join(tmpRoot, 'Documents'),
      installResourcesDir: REAL_BUILTIN_SKILLS_ROOT,
    });
    const vault = new CredentialVault(paths.credentialsFile, createMockSafeStorage());
    const settingsService = new SettingsService(paths, vault);

    const updated = await settingsService.updateSettings({
      runMode: 'demo',
      imageConcurrency: 8,
      imageReviewMode: 'strict',
      imageReviewEffort: 'high',
      videoModel: 'doubao-seedance-2.5',
      videoResolution: '1080p',
      customSystemAddon: '每集结尾留强反转',
    });
    expect(updated.runMode).toBe('demo');
    expect(updated.imageConcurrency).toBe(8);
    expect(updated.videoResolution).toBe('1080p');
    expect(updated.customSystemAddon).toBe('每集结尾留强反转');

    const defaultStages = await settingsService.getWorkflowStages();
    expect(defaultStages.length).toBe(7);

    const saved = await settingsService.saveWorkflowStages([
      ...defaultStages,
      {
        id: 'st-custom-1',
        key: 'hook',
        title: '黄金3秒钩子打磨',
        relPath: '提示词/钩子.md',
        description: '专打前3秒留存',
        checkpoint: true,
        enabled: true,
      },
    ]);
    expect(saved.length).toBe(8);
    expect((await settingsService.getWorkflowStages()).length).toBe(8);

    const reset = await settingsService.resetWorkflowStages();
    expect(reset.length).toBe(7);
  });

  it('10 套配色默认摄影棚深色，保留旧版暖白偏好，非法值回到默认配色', async () => {
    expect(DEFAULT_THEME_PRESET).toBe('studio_dark');
    expect(THEME_PRESETS.length).toBe(10);
    expect(THEME_PRESETS.map((t) => t.id)).toEqual([
      'studio_dark',
      'warm_light',
      'rose_pine_dawn',
      'everforest_light',
      'pure_light',
      'cool_light',
      'catppuccin_latte',
      'dark',
      'linear_dark',
      'catppuccin_mocha',
    ]);
    expect(resolveThemePreset(undefined)).toBe('studio_dark');
    expect(resolveThemePreset('invalid_theme')).toBe('studio_dark');
    expect(getThemeMeta('studio_dark').isDark).toBe(true);
    expect(resolveThemePreset('warm_light')).toBe('warm_light');
    expect(getThemeMeta('dark').isDark).toBe(true);
    expect(getThemeMeta('linear_dark').isDark).toBe(true);
    expect(getThemeMeta('catppuccin_mocha').isDark).toBe(true);
    expect(getThemeMeta('warm_light').isDark).toBe(false);
    expect(getThemeMeta('everforest_light').isDark).toBe(false);

    const paths = resolveAppPaths({
      userDataDir: path.join(tmpRoot, 'userData'),
      documentsDir: path.join(tmpRoot, 'Documents'),
      installResourcesDir: REAL_BUILTIN_SKILLS_ROOT,
    });
    const vault = new CredentialVault(paths.credentialsFile, createMockSafeStorage());
    const settingsService = new SettingsService(paths, vault);

    const initial = await settingsService.getSettings();
    expect(initial.themePreset).toBe('studio_dark');
    await settingsService.updateSettings({ themePreset: 'warm_light' });
    const upgrade = new SettingsService(paths, vault);
    expect((await upgrade.getSettings()).themePreset).toBe('warm_light');

    await settingsService.updateSettings({ themePreset: 'dark' });
    expect((await settingsService.getSettings()).themePreset).toBe('dark');

    await settingsService.updateSettings({ themePreset: 'pure_light' });
    expect((await settingsService.getSettings()).themePreset).toBe('pure_light');
  });
});
