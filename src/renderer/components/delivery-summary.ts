import type { DeliveryCheck, DeliveryClipCheck, DeliveryIssue } from '@shared/delivery-check';
import { clockFrame, nearestFrame } from './cutFrames';
export type DeliveryLevel = DeliveryIssue['level'] | 'clear';
export const kindText = { video: '视频', still: '静帧', unknown: '待确认' };
export const inspectionLabel = { error: '待处理', warning: '需核对', info: '提示', clear: '无异常' };
export const stamp = (sec: number) => clockFrame(nearestFrame(Number.isFinite(sec) ? sec : 0));
export const seq = (c: DeliveryClipCheck) => String(c.index + 1).padStart(2, '0');
export const clipLevel = (c: DeliveryClipCheck): DeliveryLevel =>
  c.issues.some((issue) => issue.level === 'error')
    ? 'error'
    : c.issues.some((issue) => issue.level === 'warning')
      ? 'warning'
      : c.issues.length
        ? 'info'
        : 'clear';
export function checkTitle(c: DeliveryCheck) {
  if (c.errorCount) return '先处理 ' + c.errorCount + ' 个问题';
  if (c.warningCount) return '有 ' + c.warningCount + ' 处需要核对';
  if (c.stillCount === c.clips.length && c.clips.length > 0) return '这是一条静帧预演';
  if (c.stillCount) return '有 ' + c.stillCount + ' 段使用静帧';
  return '未发现阻碍导出的问题';
}
export function checkText(c: DeliveryCheck) {
  const clean = (s: string) =>
    String(s || '')
      .replace(/\s+/g, ' ')
      .trim();
  const title = (d: DeliveryIssue) =>
    '【' + inspectionLabel[d.level] + '】' + clean(d.title) + '　' + clean(d.message);
  const rows = [
    '智影画布 · 交付检查',
    checkTitle(c),
    [
      c.width + ' × ' + c.height,
      c.fps + ' 帧/秒',
      stamp(c.duration),
      c.videoCount + ' 段视频',
      c.stillCount + ' 段静帧',
    ].join('　·　'),
    '',
  ];
  if (c.issues.length) rows.push('整片', ...c.issues.map(title), '');
  for (const clip of c.clips) {
    rows.push(
      [
        seq(clip),
        stamp(clip.startSec),
        kindText[clip.kind],
        clean(clip.title) || '未命名片段',
        clip.durationSec.toFixed(2) + ' 秒',
      ].join('　')
    );
    for (const issue of clip.issues) rows.push('  ' + title(issue));
  }
  return rows.concat('', '本次仅检查本机素材与时间线。交付前还要逐镜核对画面、声音、文案和授权。').join('\n');
}
