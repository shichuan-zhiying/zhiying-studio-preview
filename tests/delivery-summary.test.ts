import { describe, it, expect } from 'vitest';
import { checkTitle, checkText, stamp, clipLevel } from '@renderer/components/delivery-summary';
import type { DeliveryCheck, DeliveryClipCheck, DeliveryIssue } from '@shared/delivery-check';
const issue = (level: DeliveryIssue['level']): DeliveryIssue => ({
  code: level,
  level,
  title: '缺少文件',
  message: '请重新导入。',
});
const clip: DeliveryClipCheck = {
  index: 0,
  id: 'test',
  sourceNodeId: 'n1',
  title: '雨夜',
  kind: 'still',
  startSec: 0,
  durationSec: 5,
  issues: [],
};
const info: DeliveryCheck = {
  width: 1080,
  height: 1920,
  aspectRatio: '9:16',
  duration: 5,
  fps: 25,
  videoCount: 0,
  stillCount: 1,
  infoCount: 0,
  errorCount: 0,
  warningCount: 0,
  issues: [],
  clips: [clip],
};
describe('交付检查的结果与清单', () => {
  it('区分静帧预演和含有部分静帧的成片', () => {
    expect(checkTitle(info)).toContain('静帧预演');
    expect(checkTitle({ ...info, videoCount: 1, clips: [clip, { ...clip, kind: 'video' }] })).toContain(
      '1 段使用静帧'
    );
    expect(checkTitle({ ...info, videoCount: 1, stillCount: 0 })).toContain('未发现');
  });
  it('按照待处理、需核对、提示的顺序标注', () => {
    expect(clipLevel(clip)).toEqual('clear');
    expect(clipLevel({ ...clip, issues: [issue('info')] })).toEqual('info');
    expect(clipLevel({ ...clip, issues: [issue('info'), issue('warning')] })).toEqual('warning');
    expect(clipLevel({ ...clip, issues: [issue('info'), issue('warning'), issue('error')] })).toEqual(
      'error'
    );
    expect(checkTitle({ ...info, errorCount: 2, warningCount: 3 })).toContain('先处理 2 个');
    expect(checkTitle({ ...info, warningCount: 3 })).toContain('3 处');
  });
  it('复制片段的时间码和检查结果，不带媒体路径或内部节点 ID', () => {
    const s = checkText({
      ...info,
      issues: [issue('warning')],
      clips: [{ ...clip, title: '镜头\n第二行', index: 2, startSec: 3.36, issues: [issue('error')] }],
    });
    expect(s).toContain('03　00:03.36　静帧　镜头 第二行');
    expect(s).not.toContain('n1');
    expect(s).toContain('【待处理】缺少文件');
    expect(s).toContain('【需核对】缺少文件');
  });
  it('时间码在 25 fps 下按实际帧计，不截断到整秒', () => {
    expect(stamp(1.16)).toBe('00:01.16');
    expect(stamp(15)).toBe('00:15.00');
    expect(stamp(119.9998)).toBe('02:00.00');
  });
});
