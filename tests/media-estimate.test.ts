import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { calculateEstimate, estimateGroups } from '@shared/media-estimate';
import type { CanvasFlowNode, CanvasNodeData } from '@shared/canvas-types';
import type { MediaConfig } from '@shared/production';
import { renderPlan } from '@shared/video-length';
import { confirmProduction, signature } from '@renderer/views/media-actions';
import { studioConfirm } from '@renderer/components/StudioDialogModal';

const prefs = vi.hoisted(() => ({ confirmBeforePaidMedia: true }));
vi.mock('@renderer/store/useStudioStore', () => ({
  useStudioStore: { getState: () => ({ settings: prefs }) },
}));
vi.mock('@renderer/components/StudioDialogModal', () => ({ studioConfirm: vi.fn() }));

const config: MediaConfig = {
  image: true,
  video: true,
  imageModel: 'image-test',
  videoModel: 'video-test',
  mock: false,
};

function node(
  id: string,
  kind: CanvasNodeData['kind'],
  fields: Partial<CanvasNodeData> = {},
): CanvasFlowNode {
  return {
    id,
    type: 'studioNode',
    position: { x: 0, y: 0 },
    data: { kind, title: '镜头 ' + id, status: 'idle', prompt: '一盏灯', ...fields },
  };
}

describe('按实际画布任务分组', () => {
  test('逐镜整秒补足后乘候选数，保留手动延长和小数剪辑时长', () => {
    const clips = [
      node('1', 'video_gen', { durationSec: 1.2, generateCount: 3 }),
      node('2', 'video_gen', { durationSec: 4.001, generateCount: 2 }),
      node('3', 'video_gen', { durationSec: 5, generationSec: 8 }),
      node('4', 'video_gen', { durationSec: 6.0001, generateCount: 8 }),
    ];
    const groups = estimateGroups(clips, config);
    expect(groups).toMatchObject([{ model: 'video-test', count: 10, units: 54 }]);
    expect(groups[0].units).toBe(renderPlan(clips).requested);
    expect(clips[0].data.durationSec).toBe(1.2);
  });

  test('生图与角色素材候选数使用提交上下限，过滤导入素材和写作任务', () => {
    const inputs = [
      node('1', 'image_gen', { modelId: 'auto', generateCount: 0 }),
      node('2', 'asset', { generateCount: 7, modelId: 'default' }),
      node('3', 'image_gen', { generateCount: 2.75, modelId: ' other-image ' }),
      node('4', 'asset', { isImportedMedia: true }),
      node('5', 'text'),
    ];
    expect(estimateGroups(inputs, config)).toMatchObject([
      { kind: 'image', model: 'image-test', count: 5, units: 5 },
      { kind: 'image', model: 'other-image', count: 2, units: 2 },
    ]);
  });

  test('同名模型按媒体种类、清晰度、模式、声音和画幅区分', () => {
    const id = 'same-model';
    const groups = estimateGroups(
      [
        node('1', 'image_gen', { modelId: id }),
        node('2', 'asset', { modelId: id, clarity: '4K' }),
        node('3', 'video_gen', { modelId: id }),
        node('4', 'video_gen', { modelId: id, clarity: '1080P' }),
        node('5', 'video_gen', { modelId: id, generateAudio: false }),
        node('6', 'video_gen', { modelId: id, videoMode: 'text2vid' }),
        node('7', 'video_gen', { modelId: id, aspectRatio: '9:16' }),
        node('8', 'video_gen', { modelId: id, videoMode: 'first_last', aspectRatio: '9:16' }),
        node('9', 'video_gen', { modelId: id, videoMode: 'first_last', aspectRatio: '16:9' }),
      ],
      config,
    );
    expect(groups).toHaveLength(8);
    expect(groups[1].specification).toContain('高质量');
    expect(groups[7]).toMatchObject({ count: 2, units: 10 });
    expect(groups[7].specification).toContain('跟随首图');
  });
});

describe('人民币单价只用于临时估算', () => {
  const groups = estimateGroups(
    [node('1', 'image_gen', { generateCount: 3 }), node('2', 'video_gen', { durationSec: 4.1 })],
    config,
  );
  test('逐项精确相加，支持全角输入、微小单价及千位分隔', () => {
    expect(calculateEstimate(groups, ['０．１', '.20'])).toEqual({
      lines: [
        { status: 'valid', subtotal: '¥0.30' },
        { status: 'valid', subtotal: '¥1.00' },
      ],
      filled: 2,
      total: '¥1.30',
    });
    expect(calculateEstimate(groups, ['0.000001', '200.123456']).total).toBe('¥1,000.617283');
    expect(calculateEstimate(groups, ['0.010000', '0.10']).total).toBe('¥0.53');
  });

  test('无任务、未填和只填一行都不显示完整合计', () => {
    expect(calculateEstimate([], []).total).toBeNull();
    expect(calculateEstimate(groups, ['0.01'])).toEqual({
      lines: [
        { status: 'valid', subtotal: '¥0.03' },
        { status: 'missing', subtotal: null },
      ],
      filled: 1,
      total: null,
    });
    expect(calculateEstimate(groups, [' ', '']).filled).toBe(0);
  });

  test.each([
    '0',
    '0.000000',
    '-0.1',
    '0.0000009',
    '123456789',
    '0..8',
    '1e2',
    'NaN',
    'Infinity',
    '1,2',
    '1元',
  ])('无效报价 %s 保留空缺，不默认为零', (bad) => {
    const invalid = calculateEstimate(groups, ['1.2', bad]);
    expect(invalid.lines[1]).toEqual({ status: 'invalid', subtotal: null });
    expect(invalid.total).toBeNull();
  });
});

describe('画布提交确认', () => {
  const ask = vi.mocked(studioConfirm);
  const configure = vi.fn();
  const dispatch = vi.fn();
  const clip = node('v', 'video_gen', {
    durationSec: 3.4,
    generateCount: 2,
    videoMode: 'img2vid',
    mediaRel: 'old.mp4',
  });
  beforeEach(() => {
    prefs.confirmBeforePaidMedia = true;
    configure.mockResolvedValue({ ok: true, data: config });
    ask.mockResolvedValue(false);
    vi.stubGlobal('window', { studio: { media: { config: configure } }, dispatchEvent: dispatch });
  });
  afterEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
  });

  test.each([true, false])('估算偏好为 %s 时仍须同意才提供提交凭据', async (enabled) => {
    prefs.confirmBeforePaidMedia = enabled;
    const inputs = [clip, node('t', 'text')];
    expect(await confirmProduction(inputs)).toBeNull();
    const dialog = ask.mock.calls[0][0];
    expect(dialog.confirmText).toBe('确认并提交');
    expect(dialog.message).toMatch(/关联素材.*费用以服务商.*无法撤销/);
    expect(dialog.review?.items).toMatchObject([{ kind: 'video', quantity: '2 段，共生成 8 秒' }]);
    expect(dialog.review?.notes.join(' ')).toMatch(/3.4 秒.*首图.*写作.*预览/);
    expect(dialog.review?.estimates).toEqual(enabled ? estimateGroups(inputs, config) : undefined);
    ask.mockResolvedValueOnce(true);
    const consent = await confirmProduction(inputs);
    expect([...(consent ?? [])]).toEqual([['v', { model: 'video-test', signature: signature(clip) }]]);
    expect(configure.mock.calls).toEqual([[], []]);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  test('离线演练保留测试提示，纯文字任务不需要媒体确认', async () => {
    configure.mockResolvedValue({ ok: true, data: { ...config, mock: true } });
    expect(await confirmProduction([node('t', 'text')])).toEqual(new Map());
    expect(configure).not.toHaveBeenCalled();
    expect(await confirmProduction([clip])).toBeNull();
    expect(ask.mock.calls[0][0]).toMatchObject({
      message: '当前是离线测试，不调用付费服务。',
      confirmText: '仅测试',
      review: { offline: true, estimates: undefined },
    });
  });

  test('未连接时转入正确的设置页，不展示可提交按钮', async () => {
    configure.mockResolvedValue({ ok: true, data: { ...config, video: false } });
    expect(await confirmProduction([clip])).toBeNull();
    expect(dispatch.mock.calls[0][0]).toMatchObject({
      type: 'zy:open-unified-settings',
      detail: { tab: 'video' },
    });
    expect(ask).not.toHaveBeenCalled();
  });

  test.each([true, false])('开启或关闭估算 (%s) 均保留原校验和异常', async (enabled) => {
    prefs.confirmBeforePaidMedia = enabled;
    await expect(confirmProduction([node('1', 'video_gen', { durationSec: 31 })])).rejects.toThrow(/30 秒/);
    await expect(
      confirmProduction([node('2', 'video_gen', { modelId: 'seedance-2-5-flash', clarity: '1080P' })]),
    ).rejects.toThrow(/720P/);
    configure.mockResolvedValueOnce({ ok: true, data: { ...config, videoModel: '' } });
    await expect(confirmProduction([clip])).rejects.toThrow(/选择生成模型/);
    configure.mockResolvedValueOnce({ ok: false, error: '模拟服务暂不可用' });
    await expect(confirmProduction([clip])).rejects.toThrow(/模拟服务暂不可用/);
    expect(ask).not.toHaveBeenCalled();
  });
});
