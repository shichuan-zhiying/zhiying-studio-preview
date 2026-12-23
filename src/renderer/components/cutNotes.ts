import { feedbackKey, reviewRows, type ReelInfo, type ReviewSheet } from '@shared/review';
import { frameIn, frameTime, shotAt, type CutScale } from './cutFrames';

export type CutMarker = {
  id: string;
  key: string;
  shot: string;
  frame: number;
  index: number;
  note: string;
  by: string;
  changed: boolean;
};

// readReview imports only known fields. An imported sheet cannot overwrite a local draft.
type LocalSheet = ReviewSheet & { local?: boolean };
export const isLocalSheet = (sheet: ReviewSheet) => (sheet as LocalSheet).local === true;

export function collectMarkers(sheets: ReviewSheet[], reel: ReelInfo, scale: CutScale) {
  const pins: CutMarker[] = [];
  for (const sheet of sheets) {
    for (const row of reviewRows(sheet, reel)) {
      const span = row.clip && scale.spans[row.clip.ordinal - 1];
      if (!span) continue;
      row.notes.forEach((n, i) => {
        if (n.resolved) return;
        const key = feedbackKey(sheet);
        pins.push({
          key,
          shot: row.key,
          index: i,
          id: key + ':' + row.key + ':' + i,
          frame: frameIn(span, n.at),
          note: n.note,
          by: sheet.reviewer,
          changed: row.changed,
        });
      });
    }
  }
  return pins.sort((a, b) => a.frame - b.frame);
}

export function addCutNote(
  sheets: ReviewSheet[],
  reel: ReelInfo,
  scale: CutScale,
  frame: number,
  body: string
) {
  const note = body.trim();
  if (!note || body.length > 600) throw Error('请输入 1 至 600 个字。');
  const i = shotAt(scale, frame);
  const span = scale.spans[i];
  if (!span || !reel.shots[i]) throw Error('请选择要批注的镜头。');
  const at = Math.min(
    reel.shots[i].duration,
    frameTime(Math.max(0, Math.min(frame - span.from, span.length - 1)))
  );
  // Never attach a new comment to an older approval after a clip changed.
  const current = sheets.find(
    (s) =>
      isLocalSheet(s) &&
      s.projectHash === reel.projectHash &&
      s.shots.length === reel.shots.length &&
      reel.shots.every((part, j) => s.shots[j].key === part.key && s.shots[j].revision === part.revision)
  );
  if (!current && sheets.length >= 30) throw Error('已收录 30 份反馈，请先移除不再需要的记录。');
  if (
    current &&
    (current.shots[i].notes.length >= 50 ||
      current.shots.reduce((n, shot) => n + shot.notes.length, 0) >= 1250)
  ) {
    throw Error('这份记录的批注已达上限，请先整理旧记录。');
  }
  const next: LocalSheet = {
    kind: 'zhiying-review',
    version: 1,
    local: true,
    token: current?.token || crypto.randomUUID().replace(/-/g, ''),
    projectHash: reel.projectHash,
    reviewer: '我的批注',
    sent: new Date().toISOString(),
    shots: reel.shots.map((shot, j) => {
      const notes = current?.shots[j]?.notes || [];
      return { ...shot, accepted: false, notes: i === j ? [...notes, { at, note }] : notes };
    }),
  };
  return [next, ...sheets.filter((s) => s !== current)];
}
