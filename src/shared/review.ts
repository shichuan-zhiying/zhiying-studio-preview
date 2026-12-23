import type { CanvasFlowNode, TimelineClipItem } from './canvas-types';
import { gainForSound } from './delivery';

export type ReelShot = { key: string; revision: string; start: number; duration: number; ordinal: number };
export type ReelInfo = { projectHash: string; shots: ReelShot[] };
export type CheckedShot = ReelShot & {
  accepted: boolean;
  notes: Array<{ at: number; note: string; resolved?: boolean }>;
};
export type ReviewSheet = {
  kind: 'zhiying-review';
  version: 1;
  token: string;
  reviewer: string;
  sent: string;
  projectHash: string;
  shots: CheckedShot[];
};
export type ReviewSetup = {
  project: string;
  clips: TimelineClipItem[];
  nodes: CanvasFlowNode[];
  aspectRatio: string;
  soundtrackId?: string;
  muted?: boolean;
  soundtrackGain?: number;
};
const hash = async (data: unknown) => {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
};
// Export only opaque identifiers. Keep the clip identity independent of the current timeline order.
export async function describeReel(setup: ReviewSetup): Promise<ReelInfo> {
  const map = new Map(setup.nodes.map((n) => [n.id, n.data]));
  const projectHash = await hash(['review', setup.project]);
  const source = (id: string) => {
    const d = map.get(id);
    return [
      d?.mediaRel || d?.posterRel || d?.previewVideoUrl || d?.previewImageUrl || d?.previewAudioUrl || '',
      d?.lastRunAt || '',
    ];
  };
  const common = [
    setup.aspectRatio,
    !!setup.muted,
    setup.soundtrackId ? source(setup.soundtrackId) : null,
    setup.soundtrackId ? gainForSound(setup.soundtrackGain) : 0,
  ];
  let elapsed = 0;
  const shots = await Promise.all(
    setup.clips.map(async (c, i) => {
      const origin = c.sourceNodeId || c.id;
      const start = +elapsed.toFixed(3);
      elapsed += c.durationSec;
      const key = await hash([projectHash, c.id, origin]);
      const revision = await hash([
        source(origin),
        +c.durationSec.toFixed(3),
        +(c.startSec || 0).toFixed(3),
        c.fit || 'contain',
        common,
        setup.soundtrackId ? start : 0,
      ]);
      return { key, revision, duration: +c.durationSec.toFixed(3), start, ordinal: i + 1 };
    })
  );
  return { projectHash, shots };
}
const validHash = (v: unknown): v is string => typeof v === 'string' && /^[\da-f]{32}$/.test(v);
const finite = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 864000;
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('这份反馈缺少镜头记录。');
  return v as Record<string, unknown>;
}
function clean(s: unknown, max: number) {
  if (typeof s !== 'string' || s.length > max) throw Error('审片意见过长或格式错误。');
  return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/g, '').trim();
}
export function readReview(text: string, reel: ReelInfo): ReviewSheet {
  if (text.length > 2_000_000) throw Error('反馈文件过大，请选用审片单导出的 JSON。');
  let value: unknown;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw Error('请使用审片单导出的 JSON 反馈文件。');
  }
  const src = object(value);
  if (
    src.kind !== 'zhiying-review' ||
    src.version !== 1 ||
    !validHash(src.projectHash) ||
    !validHash(src.token) ||
    !Array.isArray(src.shots) ||
    !src.shots.length ||
    src.shots.length > 1500
  )
    throw Error('请使用智影审片单导出的 JSON 反馈文件。');
  if (src.projectHash !== reel.projectHash) throw Error('这是另一个项目的审片意见，请先切换到原项目。');
  const sent = clean(src.sent, 40);
  if (!Number.isFinite(Date.parse(sent))) throw Error('缺少有效的审片日期。');
  const reviewer = clean(src.reviewer, 48) || '未署名';
  const seen = new Set<string>();
  let notes = 0;
  const shots = src.shots.map((raw, i): CheckedShot => {
    const s = object(raw),
      duration = s.duration;
    if (
      !validHash(s.key) ||
      seen.has(s.key) ||
      !validHash(s.revision) ||
      s.ordinal !== i + 1 ||
      !finite(s.start) ||
      !finite(duration) ||
      duration <= 0 ||
      !Array.isArray(s.notes) ||
      s.notes.length > 50 ||
      typeof s.accepted !== 'boolean'
    )
      throw Error('第 ' + (i + 1) + ' 个镜头的记录不完整或重复。');
    seen.add(s.key);
    const items = s.notes.map((item) => {
      const n = object(item);
      const note = clean(n.note, 600);
      if (!finite(n.at) || n.at > duration + 0.05 || !note || ++notes > 1250)
        throw Error('请检查镜头 ' + (i + 1) + ' 的时间和文字。');
      return { at: Math.min(n.at, duration), note };
    });
    return {
      key: s.key,
      revision: s.revision,
      ordinal: i + 1,
      start: s.start,
      duration,
      accepted: !items.length && s.accepted,
      notes: items,
    };
  });
  if (!reel.shots.some((s) => seen.has(s.key)))
    throw Error('当前时间线上找不到对应片段，请切换到导出这份样片的剪辑器。');
  if (!shots.some((s) => s.accepted || s.notes.length)) throw Error('审片人还没有确认镜头或写下意见。');
  return {
    kind: 'zhiying-review',
    version: 1,
    token: src.token,
    projectHash: src.projectHash,
    sent,
    reviewer,
    shots,
  };
}
export function reviewRows(sheet: ReviewSheet, reel: ReelInfo) {
  const current = new Map(reel.shots.map((s) => [s.key, s]));
  return sheet.shots.map((s) => {
    const clip = current.get(s.key);
    const jump = (at = 0) =>
      clip ? clip.start + Math.max(0, Math.min(at, clip.duration - 0.05)) : undefined;
    return { ...s, clip, jump, changed: !!clip && clip.revision !== s.revision };
  });
}
export function countOpen(sheets: ReviewSheet[] = []) {
  return sheets.reduce(
    (total, s) =>
      total + s.shots.reduce((sum, shot) => sum + shot.notes.filter((n) => !n.resolved).length, 0),
    0
  );
}
export function feedbackKey(sheet: ReviewSheet) {
  return [sheet.token, sheet.sent, sheet.reviewer].join('|');
}
export function resolveComment(sheet: ReviewSheet, shot: string, idx: number) {
  return {
    ...sheet,
    shots: sheet.shots.map((s) =>
      s.key !== shot
        ? s
        : { ...s, notes: s.notes.map((n, i) => (i === idx ? { ...n, resolved: !n.resolved } : n)) }
    ),
  };
}
