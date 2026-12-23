import type { CanvasNodeData } from './canvas-types';
import { classifyChange } from './canvas-change';

export const reviewLabels = {
  title: '标题',
  durationSec: '时长',
  aspectRatio: '画幅',
  prompt: '提示词',
};
type Field = keyof typeof reviewLabels;
export type Side = 'local' | 'incoming';
type ReviewNode = { id: string; data: CanvasNodeData };
export type ReviewRow = {
  nodeId: string;
  title: string;
  field: Field;
  label: string;
  local?: string | number;
  incoming?: string | number;
};
export function reviewRows(nodes: ReviewNode[]): ReviewRow[] {
  const out: ReviewRow[] = [];
  for (const { id, data } of nodes) {
    if (!data.syncConflict) continue;
    const base = data.importedBase as Record<string, unknown> | undefined;
    const fields = (Object.keys(reviewLabels) as Field[]).filter(
      (field) => Array.isArray(base?.conflictFields) && base.conflictFields.includes(field)
    );
    if (!fields.length) fields.push('prompt');
    for (const field of fields) {
      const value = base?.[field];
      const incoming = (
        field === 'durationSec'
          ? typeof value === 'number' && value > 0 && Number.isFinite(value)
          : typeof value === 'string'
      )
        ? (value as string | number)
        : undefined;
      out.push({
        nodeId: id,
        title: String(data.title || data.stepBadge || id),
        field,
        label: field === 'prompt' && data.kind === 'script' ? '剧本' : reviewLabels[field],
        local: data[field],
        incoming,
      });
    }
  }
  return out;
}

// Accept a complete review in one transaction. Background tasks may update media, never replace it
// with a snapshot taken when the dialog was opened.
export function reviewChanges(
  nodes: ReviewNode[],
  rows: ReviewRow[],
  decisions: (Side | undefined)[],
  downstream: (nodeId: string) => string[]
) {
  if (!rows.length || JSON.stringify(rows) !== JSON.stringify(reviewRows(nodes))) return null;
  const changes = new Map<string, Partial<CanvasNodeData>>();
  for (const [i, row] of rows.entries()) {
    const choice = decisions[i];
    if (choice !== 'local' && choice !== 'incoming') return null;
    if (choice === 'incoming' && row.incoming === undefined) return null;
    const patch = changes.get(row.nodeId) || { syncConflict: false };
    if (choice === 'incoming') Object.assign(patch, { [row.field]: row.incoming });
    changes.set(row.nodeId, patch);
  }
  const stale = new Set<string>();
  for (const node of nodes) {
    const patch = changes.get(node.id);
    if (!patch) continue;
    if (node.data.importedBase && typeof node.data.importedBase === 'object') {
      const { conflictFields: _resolved, ...base } = node.data.importedBase as Record<string, unknown>;
      patch.importedBase = base;
    }
    const change = classifyChange(node.data, patch);
    if (change.stale && node.data.kind !== 'script') stale.add(node.id);
    if (change.downstream) for (const id of downstream(node.id)) stale.add(id);
  }
  for (const { id, data } of nodes) {
    if (stale.has(id) && data.status === 'done' && !data.isImportedMedia) {
      changes.set(id, { ...changes.get(id), status: 'stale' });
    }
  }
  return changes;
}

export function changedRegion(a: string, b: string) {
  let start = 0,
    end = 0;
  const max = Math.min(a.length, b.length);
  while (start < max && a[start] === b[start]) start++;
  // Do not separate surrogate pairs at the highlighted boundary.
  if (start > 0 && /[\uD800-\uDBFF]/.test(a[start - 1])) start--;
  while (start + end < max && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  if (end > 0 && /[\uDC00-\uDFFF]/.test(a[a.length - end])) end--;
  return [start, end] as const;
}

// Appending a paragraph is still a choice. Never silently replace an intentional shorter cut.
export function appendedText(row: ReviewRow) {
  if (row.field!=='prompt' || typeof row.local!=='string' || !row.local.trim() ||
      typeof row.incoming!=='string' || !row.incoming.startsWith(row.local)) return 0;
  return row.incoming.length-row.local.length;
}
