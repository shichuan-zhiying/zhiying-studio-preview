import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  BUILTIN_CANVAS_TEMPLATES,
  autoLayoutCanvasNodes,
  computeAutoWorkflowZoneBounds,
  computeCanvasDagPlan,
  getPureDownstreamIds,
  isAutoWorkflowBoard,
  isAutoWorkflowNode,
  isSinkOnlyCanvasNode,
  isSourceOnlyCanvasNode,
  layoutAutoWorkflowZone,
  normalizeDualBoards,
  validateCanvasConnection,
} from '@shared/canvas-dag';
import { AUTO_WORKFLOW_BOARD_ID, DEFAULT_MANUAL_BOARD_ID } from '@shared/canvas-types';
import {
  buildPresetTutorials,
  buildZhiyingExampleGraph,
  parseImportedCanvasJson,
} from '@shared/zhiying-canvas-utils';
import { alignSelectedNodes, computeSmartSnap } from '@shared/canvas-snap';
import { resolveAppPaths } from '@main/storage/paths';
import { CredentialVault } from '@main/security/vault';
import { SettingsService } from '@main/services/settings-service';
import { ProjectService } from '@main/services/project-service';
import { SkillService } from '@main/services/skill-service';
import { CanvasService } from '@main/services/canvas-service';
import { RotatingLogger } from '@main/storage/atomic';

const REAL_RESOURCES = path.resolve(__dirname, '../resources');

describe('Sprint 3 无限画布 DAG 引擎、新手模板与项目分镜同步验证', () => {
  let tmpRoot: string;

  beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-s3-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  });

  it('Kahn 拓扑分层准确排序、精确计算纯下游受影响节点并检测闭环', () => {
    const starter = BUILTIN_CANVAS_TEMPLATES[0];
    const plan = computeCanvasDagPlan(starter.nodes, starter.edges);
    expect(plan.hasCycle).toBe(false);
    expect(plan.layers.length).toBeGreaterThanOrEqual(3);
    expect(plan.affectedNodeIds.length).toBe(starter.nodes.length);

    // 改第 2 步「主角锁定」时，只影响首帧图和视频节点，不影响第 1 步剧本和配音
    const downstream = getPureDownstreamIds(starter.nodes, starter.edges, 'n_asset_1');
    expect(downstream).toContain('n_img_1');
    expect(downstream).toContain('n_vid_1');
    expect(downstream).not.toContain('n_script_1');

    // 人为制造闭环 n_vid_1 -> n_script_1，必须被拦截
    const cyclic = computeCanvasDagPlan(starter.nodes, [
      ...starter.edges,
      { id: 'bad_cycle', source: 'n_vid_1', target: 'n_script_1' },
    ]);
    expect(cyclic.hasCycle).toBe(true);

    // 一键排版输出不重叠坐标
    const laid = autoLayoutCanvasNodes(starter.nodes, starter.edges);
    expect(laid.length).toBe(starter.nodes.length);
  });

  it('CanvasService 支持从项目文档一键同步节点画布并支持保存/删除我的模板', async () => {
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
    const canvasService = new CanvasService({
      paths,
      settingsService,
      skillService,
      vault,
      logger,
    });

    const proj = await projectService.createProject({ name: '画布测试剧', kind: 'drama' });
    await fs.writeFile(path.join(proj.dirPath, '剧本', '剧本.md'), '# 仙侠短剧\n雨夜拔剑', 'utf8');
    await fs.writeFile(
      path.join(proj.dirPath, '提示词', '图片提示词.md'),
      `### @图片1 · 主角三视图\n\`\`\`text\n白衣剑客三视图\n\`\`\`\n### @图片2 · 开场首帧\n参考：@图片1\n\`\`\`text\n雨夜古巷拔剑\n\`\`\`\n`,
      'utf8'
    );
    await fs.writeFile(
      path.join(proj.dirPath, '提示词', '视频提示词.md'),
      `## 第1组（0秒到5秒）\n参考图：@图片1、@图片2\n拔剑挥砍动作。\n`,
      'utf8'
    );

    const synced = await canvasService.syncFromProjectDocs('画布测试剧');
    expect(synced.nodes.length).toBe(4); // 剧本 + @图片1 + @图片2 + 视频第1组
    expect(synced.edges.length).toBeGreaterThanOrEqual(2);

    // 保存并删除自定义模板
    const afterSave = await canvasService.saveCustomTemplate({
      name: '我的仙侠模板',
      nodes: synced.nodes,
      edges: synced.edges,
    });
    expect(afterSave.length).toBe(BUILTIN_CANVAS_TEMPLATES.length + 1);
    const customTpl = afterSave.find((t) => t.name === '我的仙侠模板')!;
    expect(customTpl.isBuiltin).toBe(false);

    const afterDel = await canvasService.deleteCustomTemplate(customTpl.id);
    expect(afterDel.length).toBe(BUILTIN_CANVAS_TEMPLATES.length);
  });

  it('智影画布预设教程、经典示例及 ComfyUI 工作流 JSON 语义导入全部准确可用', () => {
    const tutorials = buildPresetTutorials();
    expect(tutorials.length).toBe(3);
    for (const tut of tutorials) {
      expect(tut.nodes.length).toBeGreaterThanOrEqual(3);
      expect(tut.steps.length).toBeGreaterThanOrEqual(3);
    }

    const example = buildZhiyingExampleGraph();
    expect(example.nodes.map((n) => n.data.kind)).toEqual(['text', 'llm', 'image_gen']);
    expect(example.edges.length).toBe(2);

    // 验证 ComfyUI UI 工作流 JSON 语义映射（修复原版无法读文本和丢失参数问题）
    const comfyUiJson = JSON.stringify({
      nodes: [
        { id: 1, type: 'CheckpointLoaderSimple', pos: [10, 20], widgets_values: ['flux1-dev.safetensors'] },
        {
          id: 2,
          type: 'CLIPTextEncode',
          title: 'Positive',
          pos: [200, 20],
          widgets_values: ['雨夜熊猫喝茶'],
        },
        { id: 3, type: 'EmptyLatentImage', pos: [200, 180], widgets_values: [1280, 720, 1] },
        {
          id: 4,
          type: 'KSampler',
          pos: [500, 80],
          widgets_values: [42, 'fixed', 28, 7.5, 'dpmpp_2m', 'karras', 0.9],
        },
      ],
      links: [
        [1, 1, 0, 4, 0, 'MODEL'],
        [2, 2, 0, 4, 1, 'CONDITIONING'],
        [3, 3, 0, 4, 3, 'LATENT'],
      ],
    });
    const parsedUi = parseImportedCanvasJson(comfyUiJson);
    expect(parsedUi.sourceFormat).toBe('comfy_ui');
    expect(parsedUi.nodes.length).toBe(4);
    expect(parsedUi.edges.length).toBe(3);
    const samplerNode = parsedUi.nodes.find((n) => n.data.kind === 'image_gen')!;
    expect(samplerNode.data.modelId).toBe('flux1-dev.safetensors');
    expect(samplerNode.data.aspectRatio).toBe('16:9');
    expect(samplerNode.data.comfySteps).toBe(28);
    expect(samplerNode.data.comfyCfg).toBe(7.5);
    expect(samplerNode.data.comfySampler).toBe('dpmpp_2m');

    // 验证 ComfyUI API Prompt JSON 导入
    const comfyApiJson = JSON.stringify({
      '1': { class_type: 'CLIPTextEncode', inputs: { text: '仙侠剑客' } },
      '2': {
        class_type: 'KSampler',
        inputs: { positive: ['1', 0], steps: 30, cfg: 6, sampler_name: 'euler' },
      },
    });
    const parsedApi = parseImportedCanvasJson(comfyApiJson);
    expect(parsedApi.sourceFormat).toBe('comfy_api');
    expect(parsedApi.nodes.length).toBe(2);
    expect(parsedApi.edges.length).toBe(1);
  });

  it('智能磁吸对齐支持边缘吸附、缩放补偿阈值脱扣、等间距吸附及多选一键对齐', () => {
    const nodeA = {
      id: 'a',
      position: { x: 100, y: 100 },
      data: {
        kind: 'image_gen' as const,
        title: 'A',
        prompt: '',
        status: 'idle' as const,
        aspectRatio: '16:9',
      },
    };
    const nodeB = {
      id: 'b',
      position: { x: 432, y: 100 }, // 100 + 292 + 40 = 432（与 A 水平间距恰好 40px）
      data: {
        kind: 'image_gen' as const,
        title: 'B',
        prompt: '',
        status: 'idle' as const,
        aspectRatio: '16:9',
      },
    };
    const nodeC = {
      id: 'c',
      position: { x: 105, y: 360 },
      data: {
        kind: 'image_gen' as const,
        title: 'C',
        prompt: '',
        status: 'idle' as const,
        aspectRatio: '16:9',
      },
    };

    // 1. 靠近 5px 内触发左对齐磁吸并亮出垂直虚线
    const snapped = computeSmartSnap(nodeC, { x: 105, y: 360 }, [nodeA, nodeB, nodeC], 1.0);
    expect(snapped.didSnapX).toBe(true);
    expect(snapped.snappedX).toBe(100);
    expect(snapped.guides.some((g) => g.orientation === 'vertical' && g.pos === 100)).toBe(true);

    // 2. 拖出阈值外（14px > 7px）立刻脱扣，不黏连、无残余辅助线
    const released = computeSmartSnap(nodeC, { x: 114, y: 360 }, [nodeA, nodeB, nodeC], 1.0);
    expect(released.didSnapX).toBe(false);
    expect(released.snappedX).toBe(114);
    expect(released.guides.length).toBe(0);

    // 3. 缩放到 50% 时阈值自动放大补偿（12px 画布距离 = 6px 屏幕距离，依然能顺滑吸住）
    const zoomedOut = computeSmartSnap(nodeC, { x: 112, y: 360 }, [nodeA, nodeB, nodeC], 0.5);
    expect(zoomedOut.didSnapX).toBe(true);
    expect(zoomedOut.snappedX).toBe(100);

    // 4. 水平等间距吸附：把 C 拖到 B 右侧约 40px 附近（432 + 292 + 40 = 764，拖动在 760）
    const spaced = computeSmartSnap(nodeC, { x: 760, y: 100 }, [nodeA, nodeB, nodeC], 1.0);
    expect(spaced.snappedX).toBe(764);
    expect(spaced.guides.some((g) => g.kind === 'spacing' && g.label === '40px')).toBe(true);

    // 5. 多选一键左对齐
    const aligned = alignSelectedNodes([nodeA, nodeB, nodeC], ['a', 'b', 'c'], 'left');
    expect(aligned.every((n) => n.position.x === 100)).toBe(true);
  });

  it('节点连线合法性校验严格拦截成品素材被连入、剪辑器往外连、类型不兼容及闭环', () => {
    const importedVideo = {
      id: 'v_imp',
      type: 'studioNode' as const,
      position: { x: 0, y: 0 },
      data: {
        kind: 'video_gen' as const,
        title: '第1组',
        prompt: '',
        previewVideoUrl: 'blob:demo',
        status: 'done' as const,
      },
    };
    const importedImage = {
      id: 'm_imp',
      type: 'studioNode' as const,
      position: { x: 0, y: 0 },
      data: {
        kind: 'media' as const,
        title: '导入图',
        prompt: '',
        isImportedMedia: true,
        status: 'done' as const,
      },
    };
    const genVideo = {
      id: 'v_gen',
      type: 'studioNode' as const,
      position: { x: 300, y: 0 },
      data: {
        kind: 'video_gen' as const,
        title: '视频节点 6',
        prompt: '生成一段武打动作',
        status: 'idle' as const,
      },
    };
    const textNode = {
      id: 't_1',
      type: 'studioNode' as const,
      position: { x: 0, y: 200 },
      data: { kind: 'text' as const, title: '文本 1', prompt: '旁白', status: 'idle' as const },
    };
    const audioNode = {
      id: 'a_1',
      type: 'studioNode' as const,
      position: { x: 300, y: 200 },
      data: { kind: 'audio_voice' as const, title: '音频 1', prompt: '', status: 'idle' as const },
    };
    const editorNode = {
      id: 'ed_1',
      type: 'studioNode' as const,
      position: { x: 600, y: 0 },
      data: { kind: 'editor' as const, title: '剪辑预览 1', prompt: '', status: 'idle' as const },
    };

    // 成品素材仅作源头输出，剪辑器仅作终端接收
    expect(isSourceOnlyCanvasNode(importedVideo.data)).toBe(true);
    expect(isSourceOnlyCanvasNode(importedImage.data)).toBe(true);
    expect(isSourceOnlyCanvasNode(genVideo.data)).toBe(false);
    expect(isSinkOnlyCanvasNode(editorNode.data)).toBe(true);

    // 非法：生成视频 -> 成品导入视频（用户反馈的核心 Bug）
    expect(validateCanvasConnection(genVideo, importedVideo, []).valid).toBe(false);
    // 非法：生成视频 -> 导入图片素材
    expect(validateCanvasConnection(genVideo, importedImage, []).valid).toBe(false);
    // 非法：剪辑器往外连
    expect(validateCanvasConnection(editorNode, genVideo, []).valid).toBe(false);
    // 非法：纯文本连剪辑器
    expect(validateCanvasConnection(textNode, editorNode, []).valid).toBe(false);
    // 非法：纯图片素材连音频节点
    expect(validateCanvasConnection(importedImage, audioNode, []).valid).toBe(false);
    // 非法：图片/视频连纯文本节点
    expect(validateCanvasConnection(importedVideo, textNode, []).valid).toBe(false);
    // 非法：形成闭环
    expect(validateCanvasConnection(genVideo, textNode, [{ source: 't_1', target: 'v_gen' }]).valid).toBe(
      false
    );

    // 合法：成品视频 -> 生成视频节点（作为参考视频）、文本 -> 音频、成品视频 -> 剪辑器
    expect(validateCanvasConnection(importedVideo, genVideo, []).valid).toBe(true);
    expect(validateCanvasConnection(textNode, audioNode, []).valid).toBe(true);
    expect(validateCanvasConnection(importedVideo, editorNode, []).valid).toBe(true);
  });

  it('自动化工作流区按双子区（图片/视频）工整排版且图片与视频子区清晰隔开不重叠', () => {
    const autoScript = {
      id: 'sync_script',
      type: 'studioNode' as const,
      position: { x: 0, y: 0 },
      data: {
        kind: 'script' as const,
        title: '剧本',
        prompt: '',
        status: 'done' as const,
        zone: 'auto_workflow' as const,
      },
    };
    const autoImgs = Array.from({ length: 5 }, (_, i) => ({
      id: `sync_img_${i + 1}`,
      type: 'studioNode' as const,
      position: { x: 200, y: i * 100 },
      data: {
        kind: 'asset' as const,
        title: `图片${i + 1}`,
        prompt: '',
        status: 'idle' as const,
        aspectRatio: '16:9',
        zone: 'auto_workflow' as const,
      },
    }));
    const autoVids = Array.from({ length: 6 }, (_, i) => ({
      id: `sync_vid_${i + 1}`,
      type: 'studioNode' as const,
      position: { x: 500 + i * 400, y: 0 },
      data: {
        kind: 'video_gen' as const,
        title: `第${i + 1}组`,
        prompt: '',
        status: 'idle' as const,
        aspectRatio: '16:9',
        zone: 'auto_workflow' as const,
      },
    }));
    const manualNode = {
      id: 'n_manual_1',
      type: 'studioNode' as const,
      position: { x: 200, y: 120 }, // 原本落在自动化区范围内
      data: {
        kind: 'video_gen' as const,
        title: '手动视频',
        prompt: '',
        status: 'idle' as const,
        zone: 'manual' as const,
      },
    };

    expect(isAutoWorkflowNode(autoScript)).toBe(true);
    expect(isAutoWorkflowNode(manualNode)).toBe(false);

    const { nodes: laid, autoBounds } = layoutAutoWorkflowZone([
      autoScript,
      ...autoImgs,
      ...autoVids,
      manualNode,
    ]);
    expect(autoBounds).not.toBeNull();
    expect(autoBounds!.nodeCount).toBe(12);
    expect(autoBounds!.imageCount).toBe(5);
    expect(autoBounds!.videoCount).toBe(6);

    // 图片子工作流区 与 视频子工作流区 必须各自存在且严格隔开（零重叠、留有清晰通道）
    expect(autoBounds!.imageZone).not.toBeNull();
    expect(autoBounds!.videoZone).not.toBeNull();
    const imgRight = autoBounds!.imageZone!.x + autoBounds!.imageZone!.width;
    const vidLeft = autoBounds!.videoZone!.x;
    expect(vidLeft - imgRight).toBeGreaterThanOrEqual(80);

    // 6 个视频应整齐折成 2 列（4+2），而不是 6 列横拉长龙
    const vidXs = new Set(laid.filter((n) => n.id.startsWith('sync_vid_')).map((n) => n.position.x));
    expect(vidXs.size).toBe(2);

    // 手动节点应被保护并自动平滑右移到自动化区右边界 + 220px 隔离带之外
    const laidManual = laid.find((n) => n.id === 'n_manual_1')!;
    expect(laidManual.position.x).toBeGreaterThanOrEqual(autoBounds!.x + autoBounds!.width + 200);

    // 动态外包盒精准统计
    const recomputed = computeAutoWorkflowZoneBounds(laid)!;
    expect(recomputed.nodeCount).toBe(12);
    expect(recomputed.imageZone!.nodeCount).toBe(5);
    expect(recomputed.videoZone!.nodeCount).toBe(6);
  });

  it('双画布物理隔离：老版混放画布无损自动分流，同步文档只更新自动化工作流区、绝不干扰纯享自由画布', async () => {
    // 1. 模拟老版本单画布混放自动节点与手动节点
    const legacyNormalized = normalizeDualBoards({
      nodes: [
        {
          id: 'sync_script',
          type: 'studioNode',
          position: { x: 80, y: 80 },
          data: { kind: 'script', title: '剧本', prompt: '', status: 'done', zone: 'auto_workflow' },
        },
        {
          id: 'sync_img_1',
          type: 'studioNode',
          position: { x: 400, y: 80 },
          data: { kind: 'image_gen', title: '图1', prompt: '', status: 'done', zone: 'auto_workflow' },
        },
        {
          id: 'manual_node_1',
          type: 'studioNode',
          position: { x: 1200, y: 120 },
          data: {
            kind: 'video_gen',
            title: '手动实验视频',
            prompt: '自由创作',
            status: 'idle',
            zone: 'manual',
          },
        },
      ],
      edges: [{ id: 'e_auto', source: 'sync_script', target: 'sync_img_1' }],
    });

    expect(legacyNormalized.migratedFromLegacy).toBe(true);
    expect(legacyNormalized.boards.length).toBe(2);
    expect(isAutoWorkflowBoard(legacyNormalized.boards[0])).toBe(true);
    expect(legacyNormalized.boards[0].id).toBe(AUTO_WORKFLOW_BOARD_ID);
    expect(legacyNormalized.boards[0].nodes.map((n) => n.id)).toEqual(['sync_script', 'sync_img_1']);
    expect(legacyNormalized.boards[0].edges.length).toBe(1);

    const manualBoard = legacyNormalized.boards[1];
    expect(manualBoard.id).toBe(DEFAULT_MANUAL_BOARD_ID);
    expect(manualBoard.role).toBe('manual');
    expect(manualBoard.nodes.map((n) => n.id)).toEqual(['manual_node_1']);

    // 2. 实测 CanvasService 同步文档时 100% 物理保留手动纯享画布
    const paths = resolveAppPaths({
      userDataDir: path.join(tmpRoot, 'userData2'),
      documentsDir: path.join(tmpRoot, 'Documents2'),
      installResourcesDir: REAL_RESOURCES,
    });
    const vault = new CredentialVault(paths.credentialsFile);
    const settingsService = new SettingsService(paths, vault);
    const projectService = new ProjectService(paths, settingsService);
    const skillService = new SkillService(paths);
    const logger = new RotatingLogger(paths.logsDir);
    const canvasService = new CanvasService({
      paths,
      settingsService,
      skillService,
      vault,
      logger,
    });

    const proj = await projectService.createProject({ name: '双画布隔离测试', kind: 'drama' });
    await fs.writeFile(path.join(proj.dirPath, '剧本', '剧本.md'), '# 测试剧', 'utf8');
    await canvasService.saveCanvas('双画布隔离测试', {
      schemaVersion: 2,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: manualBoard.nodes,
      edges: [],
      boards: legacyNormalized.boards,
      activeBoardId: DEFAULT_MANUAL_BOARD_ID,
      updatedAt: new Date().toISOString(),
    });

    const synced = await canvasService.syncFromProjectDocs('双画布隔离测试');
    expect(synced.boards?.length).toBe(2);
    const autoAfter = synced.boards!.find((b) => b.id === AUTO_WORKFLOW_BOARD_ID)!;
    const manualAfter = synced.boards!.find((b) => b.id === DEFAULT_MANUAL_BOARD_ID)!;
    expect(autoAfter.nodes.some((n) => n.id === 'sync_script')).toBe(true);
    expect(manualAfter.nodes.map((n) => n.id)).toEqual(['manual_node_1']);
  });
});
