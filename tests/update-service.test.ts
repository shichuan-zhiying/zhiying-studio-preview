import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { resolveAppPaths } from '@main/storage/paths';
import { RotatingLogger } from '@main/storage/atomic';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { UpdateService, compareVersions, assertSafeUpdateSourceUrl } from '@main/services/update-service';

const sha = (buf: Buffer | string) => crypto.createHash('sha256').update(buf).digest('hex');

let tmp: string;
let paths: ReturnType<typeof resolveAppPaths>;
let settings: SettingsService;
let logger: RotatingLogger;
let channelDir: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-update-test-'));
  const userDataDir = path.join(tmp, 'userData');
  const documentsDir = path.join(tmp, 'docs');
  const installResourcesDir = path.join(tmp, 'res');
  channelDir = path.join(tmp, 'update-channel');
  await fs.mkdir(path.join(installResourcesDir, 'skills-builtin', 'allowed-skill'), { recursive: true });
  await fs.writeFile(path.join(installResourcesDir, 'skills-builtin', 'allowed-skill', 'SKILL.md'), '# 旧版\n', 'utf8');
  await fs.mkdir(path.join(installResourcesDir, 'skills-builtin', 'other-skill'), { recursive: true });
  await fs.mkdir(path.join(documentsDir, '智影画布工作室 0.2 预览版'), { recursive: true });
  await fs.mkdir(channelDir, { recursive: true });

  paths = resolveAppPaths({ userDataDir, documentsDir, installResourcesDir });
  logger = new RotatingLogger(paths.logsDir);
  const vault = new CredentialVault(paths.credentialsFile, {
    isEncryptionAvailable: () => false,
    encryptString: (v) => Buffer.from(v),
    decryptString: (b) => b.toString(),
  });
  settings = new SettingsService(paths, vault);
});

afterEach(async () => {
  if (tmp) await fs.rm(tmp, { recursive: true, force: true });
});

test('语义版本号比较与更新 URL 安全校验', () => {
  expect(compareVersions('0.2.0-beta.4', '0.2.0-beta.3')).toBe(1);
  expect(compareVersions('0.2.0', '0.2.0-beta.9')).toBe(1);
  expect(compareVersions('0.2.0-beta.3', '0.2.0-beta.3')).toBe(0);
  expect(() => assertSafeUpdateSourceUrl('http://example.com/updates')).toThrow(/HTTPS/);
  expect(assertSafeUpdateSourceUrl('https://cdn.example.com/updates/')).toBe('https://cdn.example.com/updates');
  expect(assertSafeUpdateSourceUrl('http://127.0.0.1:8080/')).toBe('http://127.0.0.1:8080');
});

test('严禁将项目文件夹设为更新源', async () => {
  const s = await settings.getSettings();
  await settings.updateSettings({
    updateSourceMode: 'folder',
    updateSourcePath: s.projectsDir,
  });
  const updater = new UpdateService({ paths, settings, logger, currentVersion: '0.2.0-beta.3' });
  await expect(updater.checkForUpdates()).rejects.toThrow(/不能是项目文件夹/);
});

test('仅热更新开发者白名单指定的 Skill，双端同步且保护本地已改 Skill', async () => {
  const allowedContent = '# 指定 Skill\n新版内容 v2\n';
  const conflictContent = '# 冲突 Skill\n官方新内容\n';
  const localCustom = '# 冲突 Skill\n用户自己改的内容\n';

  await fs.mkdir(path.join(channelDir, 'skills', 'allowed-skill'), { recursive: true });
  await fs.writeFile(path.join(channelDir, 'skills', 'allowed-skill', 'SKILL.md'), allowedContent, 'utf8');
  await fs.mkdir(path.join(channelDir, 'skills', 'conflict-skill'), { recursive: true });
  await fs.writeFile(path.join(channelDir, 'skills', 'conflict-skill', 'SKILL.md'), conflictContent, 'utf8');

  // 模拟用户本地改过 conflict-skill
  await fs.mkdir(path.join(paths.userSkillsDir, 'conflict-skill'), { recursive: true });
  await fs.writeFile(path.join(paths.userSkillsDir, 'conflict-skill', 'SKILL.md'), localCustom, 'utf8');
  // 放一个未在白名单里的 Skill，确认不会被碰
  await fs.mkdir(path.join(paths.userSkillsDir, 'other-skill'), { recursive: true });
  await fs.writeFile(path.join(paths.userSkillsDir, 'other-skill', 'SKILL.md'), 'KEEP_ME', 'utf8');

  await fs.writeFile(
    path.join(channelDir, 'skills-manifest.json'),
    JSON.stringify({
      schemaVersion: 1,
      skills: [
        {
          name: 'allowed-skill',
          title: '指定 Skill',
          version: '2.0.0',
          notes: '优化提示词',
          files: [{ relPath: 'SKILL.md', sha256: sha(allowedContent), size: Buffer.byteLength(allowedContent) }],
        },
        {
          name: 'conflict-skill',
          title: '冲突 Skill',
          version: '2.0.0',
          files: [{ relPath: 'SKILL.md', sha256: sha(conflictContent), size: Buffer.byteLength(conflictContent) }],
        },
      ],
    }),
    'utf8'
  );

  await settings.updateSettings({ updateSourceMode: 'folder', updateSourcePath: channelDir });
  const updater = new UpdateService({ paths, settings, logger, currentVersion: '0.2.0-beta.3' });
  const check = await updater.checkForUpdates();

  expect(check.skills.map((x) => [x.name, x.status])).toEqual([
    ['allowed-skill', 'update'],
    ['conflict-skill', 'conflict'],
  ]);

  // 默认不覆盖冲突 Skill
  const res1 = await updater.applySkillUpdates(['allowed-skill', 'conflict-skill', 'other-skill'], false);
  expect(res1.applied).toEqual(['allowed-skill']);
  expect(res1.skipped.map((x) => x.name)).toContain('conflict-skill');

  expect(await fs.readFile(path.join(paths.userSkillsDir, 'allowed-skill', 'SKILL.md'), 'utf8')).toBe(
    allowedContent
  );
  expect(
    await fs.readFile(path.join(paths.userDataDir, 'drama-engine', 'skills', 'allowed-skill', 'SKILL.md'), 'utf8')
  ).toBe(allowedContent);
  expect(await fs.readFile(path.join(paths.userSkillsDir, 'conflict-skill', 'SKILL.md'), 'utf8')).toBe(
    localCustom
  );
  expect(await fs.readFile(path.join(paths.userSkillsDir, 'other-skill', 'SKILL.md'), 'utf8')).toBe(
    'KEEP_ME'
  );

  // 下次检查时 allowed-skill 已是最新
  const check2 = await updater.checkForUpdates();
  expect(check2.skills.find((x) => x.name === 'allowed-skill')?.status).toBe('latest');

  // 显式确认允许覆盖冲突项后，先备份再覆盖
  const res2 = await updater.applySkillUpdates(['conflict-skill'], true);
  expect(res2.applied).toEqual(['conflict-skill']);
  expect(await fs.readFile(path.join(paths.userSkillsDir, 'conflict-skill', 'SKILL.md'), 'utf8')).toBe(
    conflictContent
  );
  const hist = await fs.readdir(path.join(paths.userSkillsHistoryDir, 'conflict-skill'));
  expect(hist.length).toBe(1);
});

test('安装包更新：校验 SHA256，支持本地目录和远程 HTTP 源，损坏包自动丢弃', async () => {
  const payload = Buffer.from('FAKE_NSIS_INSTALLER_V4');
  const installerName = 'Zhiying-Studio-0.2.0-beta.4-Setup.exe';
  await fs.writeFile(path.join(channelDir, installerName), payload);
  await fs.writeFile(
    path.join(channelDir, 'latest.json'),
    JSON.stringify({
      schemaVersion: 1,
      appId: 'com.zhiying.studio.preview02',
      version: '0.2.0-beta.4',
      installer: installerName,
      size: payload.length,
      sha256: sha(payload),
      notes: ['接入多模型智能分工'],
    })
  );

  const launch = vi.fn();
  await settings.updateSettings({ updateSourceMode: 'folder', updateSourcePath: channelDir });
  const updater = new UpdateService({
    paths,
    settings,
    logger,
    currentVersion: '0.2.0-beta.3',
    launchInstaller: launch,
  });

  const installed = await updater.downloadAndInstallApp();
  expect(installed.started).toBe(true);
  expect(launch).toHaveBeenCalledTimes(1);
  expect(await fs.readFile(installed.installerPath)).toEqual(payload);

  // 测试远程源（损坏哈希必须拦截）
  const server = http.createServer((req, res) => {
    if (req.url === '/skills-manifest.json') {
      res.statusCode = 404;
      res.end();
      return;
    }
    if (req.url === '/latest.json') {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          appId: 'com.zhiying.studio.preview02',
          version: '0.2.0-beta.5',
          installer: 'Zhiying-Studio-0.2.0-beta.5-Setup.exe',
          size: payload.length,
          sha256: sha('WRONG_HASH'),
        })
      );
      return;
    }
    res.end(payload);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  try {
    const addr = server.address() as { port: number };
    await settings.updateSettings({
      updateSourceMode: 'https',
      updateSourceUrl: `http://127.0.0.1:${addr.port}`,
    });
    await expect(updater.downloadAndInstallApp()).rejects.toThrow(/SHA256/);
  } finally {
    server.close();
  }
});
