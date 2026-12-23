import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { markdownToDocxBuffer } from '@main/workflow/docx';
import { runMechanicalAutocheck } from '@main/workflow/autocheck';
import { resolveAppPaths } from '@main/storage/paths';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { WorkflowService } from '@main/services/workflow-service';
import { RotatingLogger, pathExists } from '@main/storage/atomic';

const REAL_RESOURCES = path.resolve(__dirname, '../resources');

describe('Sprint 2 漫剧工作流文档协同、Word 生成与机械核对验证', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-s2-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('markdownToDocxBuffer 输出合法 ZIP/DOCX 二进制头且不依赖外部库', () => {
    const buf = markdownToDocxBuffer(
      '# 第一集剧本\n\n**林夏**在雨巷中奔跑。\n\n| 镜号 | 内容 |\n|---|---|\n| 1 | 远景 |\n\n```text\n测试提示词\n```\n'
    );
    expect(buf.length).toBeGreaterThan(500);
    // ZIP Magic PK\x03\x04
    expect(buf.readUInt32LE(0)).toBe(0x04034b50);
  });

  it('零费用机械核对准确识别连续性锁缺失、禁用空洞词、未定义@图片与时间断层', () => {
    const bad = runMechanicalAutocheck({
      image: `## 连续性锁
| 锁ID | 对象 | 锁面短语 |
|---|---|---|
| L1 | 主角外套 | 墨绿色立领风衣 |

### @图片1 · 林夏
\`\`\`text
人物设定，电影感，墨绿色立领风衣
\`\`\`
`,
      video: `## 第1组
### 分镜一（0秒到4秒）
远景，主角跑过街道。@图片1 @图片9
### 分镜二（6秒到10秒）
近景，回头。
`,
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors).toBeGreaterThanOrEqual(4);
    expect(bad.issues.some((i) => i.message.includes('墨绿色立领风衣'))).toBe(true);
    expect(bad.issues.some((i) => i.message.includes('电影感'))).toBe(true);
    expect(bad.issues.some((i) => i.message.includes('@图片9'))).toBe(true);
    expect(bad.issues.some((i) => i.message.includes('时间断层'))).toBe(true);
  });

  it('WorkflowService 保存文档自动备份快照、同步 .docx 并刷新状态', async () => {
    const paths = resolveAppPaths({
      userDataDir: path.join(tmpRoot, 'userData'),
      documentsDir: path.join(tmpRoot, 'Documents'),
      installResourcesDir: REAL_RESOURCES,
    });
    const vault = new CredentialVault(paths.credentialsFile);
    const settingsService = new SettingsService(paths, vault);
    const projectService = new ProjectService(paths, settingsService);
    const skillService = new SkillService(paths);
    const logger = new RotatingLogger(paths.logsDir);
    const workflow = new WorkflowService({
      settingsService,
      skillService,
      vault,
      logger,
      emitEvent: () => {},
    });

    const proj = await projectService.createProject({ name: '测试剧集', kind: 'drama' });
    await workflow.saveDoc('测试剧集', 'story', '# 测试剧本 v1\n雨夜开场');
    await workflow.saveDoc('测试剧集', 'story', '# 测试剧本 v2\n雨夜开场 + 强钩子反转');

    const read = await workflow.readDoc('测试剧集', 'story');
    expect(read.content).toContain('强钩子反转');
    expect(read.previousContent).toContain('v1');
    expect(read.info.docxExists).toBe(true);
    expect(await pathExists(path.join(proj.dirPath, '剧本', '剧本.docx'))).toBe(true);
  });
});
