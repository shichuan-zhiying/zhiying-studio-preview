import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveAppPaths } from '@main/storage/paths';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { CanvasService } from '@main/services/canvas-service';
import { RotatingLogger } from '@main/storage/atomic';
import { ProjectOperations } from '@main/services/session-save';
import { classifyChange, detachedCopy } from '@shared/canvas-change';
import type { CanvasNodeData } from '@shared/canvas-types';
vi.mock('electron', () => ({}));
let root: string, projects: ProjectService, canvas: CanvasService, docs: string;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'project copy '));
  docs = path.join(root, 'Docs');
  const paths = resolveAppPaths({
    userDataDir: path.join(root, 'data'),
    documentsDir: docs,
    installResourcesDir: path.resolve('resources'),
  });
  const vault = new CredentialVault(paths.credentialsFile);
  const settingsService = new SettingsService(paths, vault);
  projects = new ProjectService(paths, settingsService);
  canvas = new CanvasService({
    paths,
    vault,
    settingsService,
    skillService: new SkillService(paths),
    logger: new RotatingLogger(paths.logsDir),
  });
});
afterEach(() => fs.rm(root, { recursive: true, force: true }));
test('从原智影目录复制画布，保留画幅和素材，但不续接原有账号会话或生成任务', async () => {
  const title = '海边的风';
  const original = path.join(docs, '智影画布综合工作台', title);
  const wb = path.join(original, '.workbench'),
    rel = '素材/测试文件.png';
  await fs.mkdir(wb, { recursive: true });
  await fs.mkdir(path.join(original, '素材'), { recursive: true });
  await fs.writeFile(path.join(original, rel), 'test-png');
  const originalUrl = 'zy-media://local?path=' + encodeURIComponent(path.join(original, rel));
  const clip = {
    id: 'edit',
    type: 'studioNode',
    data: { kind: 'editor', timelineClips: [{ id: 'image', thumb: originalUrl }] },
  };
  const input = {
    nodes: [
      {
        id: 'image',
        type: 'studioNode',
        data: {
          title: '测试素材',
          kind: 'image_gen',
          status: 'done',
          mediaRel: rel,
          previewImageUrl: originalUrl,
        },
      },
      clip,
      {
        id: 'progress',
        type: 'studioNode',
        data: { kind: 'video_gen', title: '镜头', status: 'running', receipt: { provider: 'test' } },
      },
    ],
    edges: [],
  };
  const save = (file: string, value: unknown) => fs.writeFile(path.join(wb, file), JSON.stringify(value));
  await save('project.json', { name: title, kind: 'canvas', aspectRatio: '3:4', seriesName: '短片' });
  await save('状态.json', { agySession: { id: 'example', started: true } });
  await save('canvas.json', input);
  await save('视频任务.json', { k: { state: 'running', taskId: 'example' } });
  const found = await projects.scanLegacyWorkbenchProjects();
  expect(found).toHaveLength(1);
  const copy = await projects.importLegacyProject(found[0].dirPath);
  expect(copy.project.meta).toMatchObject({ kind: 'canvas', seriesName: '短片', aspectRatio: '3:4' });
  const read = async (file: string) =>
    JSON.parse(await fs.readFile(path.join(copy.project.dirPath, '.workbench', file), 'utf8'));
  expect((await read('状态.json')).agySession).toEqual({ id: null, started: false });
  expect((await read('视频任务.json')).k.taskId).toBeUndefined();
  expect(JSON.parse(await fs.readFile(path.join(wb, '状态.json'), 'utf8')).agySession.id).toBe('example');
  const renamed = await projects.renameProject(title, title + ' 新剪');
  const nodes = (await canvas.loadCanvas(renamed.name)).boards!.flatMap((b) => b.nodes);
  const image = nodes.find((n) => n.id === 'image')!.data;
  expect(new URL(image.previewImageUrl!).searchParams.get('path')).toBe(path.join(renamed.dirPath, rel));
  expect(nodes.find((n) => n.id === 'edit')!.data.timelineClips![0].thumb).toBe(image.previewImageUrl);
  expect(nodes.find((n) => n.id === 'progress')!.data.receipt).toBeUndefined();
  expect(JSON.parse(await fs.readFile(path.join(wb, 'canvas.json'), 'utf8'))).toEqual(input);
  await fs.unlink(path.join(renamed.dirPath, rel));
  const after = (await canvas.loadCanvas(renamed.name)).boards!.flatMap((b) => b.nodes);
  expect(after.find((n) => n.id === 'image')?.data.status).toBe('error');
  expect(after.find((n) => n.id === 'image')?.data.previewImageUrl).toBeUndefined();
});
test('防止递归导入项目库，损坏的画布副本不会留在项目列表', async () => {
  await projects.createProject({ name: '已有项目', kind: 'canvas' });
  await expect(projects.importLegacyProject(docs)).rejects.toThrow('项目库');
  const legacy = path.join(root, '旧稿', '.workbench');
  await fs.mkdir(legacy, { recursive: true });
  await fs.writeFile(path.join(legacy, 'canvas.json'), 'bad');
  await expect(projects.importLegacyProject(path.dirname(legacy))).rejects.toThrow('画布文件');
  expect((await projects.listProjects()).map((p) => p.name)).toEqual(['已有项目']);
});
test('复制剪辑节点后替换内部引用，记录不重复接收账单和生成结果', () => {
  const data = {
    title: '剪辑',
    kind: 'editor',
    status: 'running',
    receipt: { id: 'pending' },
    timelineClips: [{ sourceNodeId: 'video', id: 'clip' }],
    soundtrackId: 'sound',
  } as unknown as CanvasNodeData;
  const copy = detachedCopy(
    data,
    new Map([
      ['video', 'v-copy'],
      ['sound', 's-copy'],
    ])
  );
  expect(copy.soundtrackId).toBe('s-copy');
  expect(copy.timelineClips![0].sourceNodeId).toBe('v-copy');
  expect(data.timelineClips![0].sourceNodeId).toBe('video');
  expect(copy.status).toBe('idle');
  expect(copy.receipt).toBeUndefined();
});
test('编辑标题和读取素材信息不使后续结果失效，实际更改提示词才重新标记', () => {
  const data: CanvasNodeData = { title: '镜头', kind: 'image_gen', status: 'done', prompt: '雨天' };
  expect(classifyChange(data, { title: '街道' }).downstream).toBe(false);
  expect(classifyChange(data, { mediaWidth: 1920, mediaHeight: 1080, aspectRatio: '16:9' }).history).toBe(
    false
  );
  expect(classifyChange(data, { prompt: '晴天' })).toMatchObject({
    stale: true,
    downstream: true,
    editKey: 'prompt',
  });
});
test('同步必须排在同项目待写内容之后，其他项目可以继续操作', async () => {
  const ops = new ProjectOperations(),
    trace: string[] = [];
  const save = ops.run('项目', async () => {
    await new Promise((r) => setTimeout(r, 20));
    trace.push('已保存');
  });
  const sync = ops.run('项目', async () => {
    trace.push('同步');
  });
  const other = ops.run('下一集', async () => {
    trace.push('读取下一集');
  });
  await Promise.all([save, sync, other]);
  expect(trace).toEqual(['读取下一集', '已保存', '同步']);
});
