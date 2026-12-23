import type { CanvasFlowNode, CanvasNodeData, VideoGenMode } from './canvas-types';
import { countFor, isProductionNode, mediaModel, type MediaConfig } from './production';
import { isKeyframeMode, validateVideo } from './video-length';

export interface EstimateGroup {
  kind: 'image' | 'video';
  model: string;
  specification: string;
  /** Number of outputs including alternate takes. */
  count: number;
  /** Billable pictures or rendered seconds, never the cut length. */
  units: number;
}

const videoModes: Record<VideoGenMode, string> = {
  text2vid: '文生视频',
  omni_ref: '全能参考',
  img2vid: '首帧',
  first_last: '首尾帧',
  img_ref: '图片参考',
  vid_edit: '视频编辑',
  vid_extend: '视频延长',
};

function specification(d: CanvasNodeData) {
  const ratio = d.aspectRatio === 'adaptive' ? '自适应' : d.aspectRatio || '16:9';
  if (d.kind !== 'video_gen') {
    // The canvas sends a quality tier, not a guaranteed pixel size.
    const quality = d.clarity === '4K' ? '高质量' : d.clarity === '1080P' ? '低质量' : '中质量';
    return [quality, (d.clarity || '2K') + ' 档', ratio].join(' · ');
  }
  return [
    (d.clarity || '720P').toUpperCase(),
    videoModes[d.videoMode || 'omni_ref'] || '全能参考',
    d.generateAudio === false ? '无声' : '有声',
    isKeyframeMode(d) ? '跟随首图' : ratio,
  ].join(' · ');
}

/** Use the same model, duration validation and take limits as MediaTasks.submit. */
export function estimateGroups(nodes: readonly CanvasFlowNode[], config: MediaConfig): EstimateGroup[] {
  const groups = new Map<string, EstimateGroup>();
  for (const n of nodes) {
    if (!isProductionNode(n)) continue;
    const model = mediaModel(n, config);
    if (!model) throw Error('需要先在设置中选择生成模型。');
    const kind = n.data.kind === 'video_gen' ? 'video' : 'image';
    const spec = specification(n.data);
    const key = JSON.stringify([kind, model, spec]);
    const count = countFor(n);
    const units = kind === 'video' ? validateVideo(n.data, model) * count : count;
    const group = groups.get(key);
    if (group) {
      group.count += count;
      group.units += units;
    } else {
      groups.set(key, { kind, model, specification: spec, count, units });
    }
  }
  return [...groups.values()];
}

// Millionths of a yuan. Parse the literal decimal, never a rounded JS float.
const scale = 1_000_000n;

function parseRate(raw: string) {
  const value = raw.trim().replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!value) return { status: 'missing' as const, amount: null };
  if (/^(?:\d{1,8}(?:\.\d{1,6})?|\.\d{1,6})$/.test(value)) {
    const [whole, decimal = ''] = value.split('.');
    const amount = BigInt(whole || '0') * scale + BigInt(decimal.padEnd(6, '0'));
    if (amount > 0n) return { status: 'valid' as const, amount };
  }
  return { status: 'invalid' as const, amount: null };
}

function yuan(amount: bigint): string {
  const whole = (amount / scale).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const fraction = (amount % scale).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  return '¥' + whole + '.' + fraction;
}

/** Rates are supplied by the dialog only. Never treat missing lines as zero. */
export function calculateEstimate(groups: readonly EstimateGroup[], rates: readonly string[]) {
  let total = 0n;
  let filled = 0;
  const lines = groups.map(({ units }, i) => {
    const rate = parseRate(rates[i] ?? '');
    if (rate.amount === null) return { status: rate.status, subtotal: null };
    const amount = rate.amount * BigInt(units);
    total += amount;
    filled++;
    return { status: rate.status, subtotal: yuan(amount) };
  });
  return { lines, filled, total: filled > 0 && filled === groups.length ? yuan(total) : null };
}
