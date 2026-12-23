import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { DramaEngineHost } from '@main/services/drama-engine-host';
import type { ResolvedAppPaths } from '@main/storage/paths';
import type { SettingsService } from '@main/services/settings-service';
import type { RotatingLogger } from '@main/storage/atomic';

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }));
vi.mock('@main/ai/account-detector', () => ({ resolveCliExecutable: async () => null }));
// @ts-expect-error The embedded workbench is native JavaScript.
import * as engine from '../resources/drama-workbench-engine/lib/project.mjs';
// @ts-expect-error The embedded workbench is native JavaScript.
import * as word from '../resources/drama-workbench-engine/lib/word-sync.mjs';
// @ts-expect-error Native reader used for the actual document content, not just the extension.
import { docxToText } from '../resources/drama-workbench-engine/lib/docx.mjs';
// @ts-expect-error Same optimistic save path used by the editor in the embedded server.
import { saveEditedDocument, openDesk } from '../resources/drama-workbench-engine/lib/document-desk.mjs';

const tmp = path.resolve(os.tmpdir());
let root: string, dir: string;
const script = '剧本/剧本.md',
  doc = { file: script, key: 'story' };
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const write = async (rel: string, s: string | Buffer) => {
  const file = path.join(dir, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, s);
};
const read = (rel: string) => fs.readFile(path.join(dir, rel));
const extract = async (rel: string) => docxToText(await read(rel));
const companion = '剧本/剧本.docx';
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(tmp, 'zy-word-test-'));
  dir = path.join(root, '离线项目');
  await write('.workbench/状态.json', JSON.stringify({ phase: '对话', finalRel: '最终文档/汇总.md' }));
  await write(script, '# 原稿');
  word.bindAutoSyncDocx(null);
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('本地文档测试不允许请求外部服务'));
});
afterEach(async () => {
  word.bindAutoSyncDocx(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  if (path.dirname(root) === tmp && path.basename(root).startsWith('zy-word-test-')) {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
});
test('默认开启。关闭后打开工程、保存正文、同步和报告都保留既有 Word，重新开启后再补齐', async () => {
  await engine.overview(dir, '离线项目');
  expect(await extract(companion)).toContain('原稿');
  let enabled = false;
  word.bindAutoSyncDocx(async () => enabled);
  await write(companion, '已有的个人 Word 版本');
  await fs.utimes(path.join(dir, companion), new Date(0), new Date(0));
  await write('最终文档/汇总.md', '# 最终文档');
  await write('提示词/分镜.md', '# 分镜');
  await write('验收/报告.md', '# 报告');
  const current = await openDesk(dir, doc);
  await saveEditedDocument(dir, doc, { base: current.base, text: '# 新稿' }, (text: string) =>
    engine.saveDoc(dir, doc.key, text)
  );
  await engine.overview(dir, '离线项目');
  expect(await engine.syncDocx(dir)).toEqual([]);
  await word.automaticWord(dir, '验收/报告.md');
  expect(String(await read(script))).toBe('# 新稿');
  expect(String(await read(companion))).toBe('已有的个人 Word 版本');
  for (const file of ['提示词/分镜.docx', '最终文档/汇总.docx', '验收/报告.docx'])
    await expect(read(file)).rejects.toMatchObject({ code: 'ENOENT' });
  enabled = true;
  await engine.overview(dir, '离线项目');
  expect(await extract(companion)).toContain('新稿');
  expect(await extract('提示词/分镜.docx')).toContain('分镜');
  expect(await extract('最终文档/汇总.docx')).toContain('最终文档');
  expect(globalThis.fetch).not.toHaveBeenCalled();
});
test('转换中途关闭、偏好读取失败和写盘冲突均不覆盖已有 Word', async () => {
  await write(companion, '保留');
  let reads = 0;
  word.bindAutoSyncDocx(() => ++reads === 1);
  await word.automaticWord(dir, script);
  expect(reads).toBe(2);
  expect(String(await read(companion))).toBe('保留');
  word.bindAutoSyncDocx(() => Promise.reject(Error('设置不可用')));
  await engine.saveDoc(dir, 'story', '## 仍可编辑');
  expect(String(await read(companion))).toBe('保留');
  word.bindAutoSyncDocx(() => true);
  const rename = fs.rename;
  vi.spyOn(fs, 'rename').mockImplementation(async (from, to) => {
    if (String(to) === path.join(dir, companion)) throw Object.assign(Error('文件被占用'), { code: 'EBUSY' });
    return rename(from, to);
  });
  expect(await word.automaticWord(dir, script)).toBe(false);
  expect(String(await read(companion))).toBe('保留');
  expect((await fs.readdir(path.join(dir, '剧本'))).filter((name) => name.endsWith('.tmp'))).toEqual([]);
});
test('关闭自动同步仍能手动导出已保存的正文，版本校验防止错稿，连续操作避开同名文件', async () => {
  word.bindAutoSyncDocx(() => false);
  const text = '# 候车室\n\n第一句对白。';
  await write(script, text);
  await write(companion, '保留');
  await write('最终文档/剧本.docx', '旧版本');
  await expect(word.exportSavedWord(dir, 'story', hash('旧正文'))).rejects.toThrow('正文已更新');
  await expect(word.exportSavedWord(dir, '../任意文件', hash(text))).rejects.toThrow('未知文档');
  const revision = (await openDesk(dir, doc)).base;
  const outputs = await Promise.all([
    word.exportSavedWord(dir, 'story', revision),
    word.exportSavedWord(dir, 'story', revision),
  ]);
  expect(outputs.map((x: { name: string }) => x.name).sort()).toEqual(['剧本_2.docx', '剧本_3.docx']);
  for (const out of outputs) expect(await extract(out.rel)).toContain('第一句对白');
  expect(String(await read('最终文档/剧本.docx'))).toBe('旧版本');
  expect(String(await read(companion))).toBe('保留');
  expect(globalThis.fetch).not.toHaveBeenCalled();
});
test('不写入非 Markdown 路径，不把工作区外的图片嵌进手动导出或自动副本', async () => {
  const outside = path.join(root, '外部.png');
  await fs.writeFile(outside, '外部原始资料');
  await write('图片/内页.png', Buffer.alloc(64, 1));
  const text =
    '# 文档\n\n![参考](../../外部.png)\n\n![插画](../图片/内页.png)\n\n![网络](https://example.invalid/remote.png)';
  await write(script, text);
  await write('.workbench/状态.json', JSON.stringify({ finalRel: '../外部.png' }));
  await engine.syncDocx(dir);
  expect(String(await fs.readFile(outside))).toBe('外部原始资料');
  const result = await word.exportSavedWord(dir, 'story', hash(text));
  for (const rel of [companion, result.rel]) {
    const bytes = await read(rel);
    expect(bytes.includes('word/media/image1.png')).toBe(true);
    expect(bytes.includes('word/media/image2.png')).toBe(false);
    expect(bytes.includes('外部原始资料')).toBe(false);
  }
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test('主进程只注入实时开关，切换时不必重启引擎或复制工作台账号设置', async () => {
  for (const key of [
    'WB_EMBEDDED',
    'WB_PORT',
    'WB_USER_DIR',
    'WB_SETTINGS',
    'WB_SECRETS',
    'WB_DEFAULT_PROJECTS',
    'WB_BUILTIN_SKILLS_DIR',
  ])
    vi.stubEnv(key, undefined);
  if (process.platform === 'win32') vi.stubEnv('Path', path.dirname(process.execPath));
  const installation = path.join(dir, 'fixture');
  await write('fixture/drama-workbench-engine/server.mjs', '// synthetic fixture');
  let enabled = false;
  const settingsService = {
    getSettings: async () => ({ projectsDir: dir, autoSyncDocx: enabled }),
  } as SettingsService;
  const paths = {
    installResourcesDir: installation,
    userDataDir: path.join(root, 'profile'),
    builtinSkillsDir: path.join(root, 'empty'),
  } as ResolvedAppPaths;
  const logger = { log: async () => {} } as unknown as RotatingLogger;
  const loadServer = vi.fn(async () => ({
    ready: Promise.resolve(31001),
    bindAutoSyncDocx: word.bindAutoSyncDocx,
  }));
  const host = new DramaEngineHost({ paths, settingsService, logger }, loadServer);
  try {
    const status = await host.ensureStarted();
    expect(status.error).toBeUndefined();
    expect(status.port).toBe(31001);
    await engine.overview(dir, '离线项目');
    await expect(read(companion)).rejects.toMatchObject({ code: 'ENOENT' });
    enabled = true;
    await engine.overview(dir, '离线项目');
    expect(await extract(companion)).toContain('原稿');
    enabled = false;
    await engine.saveDoc(dir, 'story', '# 暂停同步后的修订');
    expect(await extract(companion)).toContain('原稿');
    expect(loadServer).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    const settingsFile = path.join(paths.userDataDir, 'drama-engine/settings.json');
    expect(JSON.parse(await fs.readFile(settingsFile, 'utf8'))).toEqual({ projectsDir: dir });
  } finally {
    host.stop();
  }
});
