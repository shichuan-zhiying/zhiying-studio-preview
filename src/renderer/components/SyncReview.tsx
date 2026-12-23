import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleCheck,
  Columns2,
  FileText,
  Layers3,
} from 'lucide-react';
import { appendedText, changedRegion, type ReviewRow, type Side } from '@shared/sync-review';
import { Sheet } from './StudioLaunch';
import './sync-review.css';

export function SyncReview({
  rows,
  close,
  apply,
}: {
  rows: ReviewRow[];
  close: () => void;
  apply: (choices: (Side | undefined)[]) => void;
}) {
  const [selections, set] = useState<(Side | undefined)[]>(() => rows.map(() => undefined));
  const [at, go] = useState(0);
  const row = rows[at];
  const list = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLElement>(null),
    right = useRef<HTMLElement>(null);
  const [start, end] = useMemo(
    () => changedRegion(String(row.local ?? ''), String(row.incoming ?? '')),
    [row]
  );
  const count = selections.filter(Boolean).length;
  const extra = appendedText(row);
  const extendedCount = rows.filter(appendedText).length;
  const completeExcerpts = () =>
    set((values) => values.map((side, i) => (appendedText(rows[i]) ? 'incoming' : side)));
  const pending = selections.findIndex((v) => !v);
  const setAll = (side: Side) => set(rows.map(() => side));
  const choose = (side: Side) => set((s) => s.map((v, i) => (at === i ? side : v)));
  useEffect(() => {
    list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
    for (const el of [left.current, right.current])
      if (el) {
        el.scrollTop = 0;
        const focus = el.querySelector('mark');
        if (focus) {
          el.scrollTop = Math.max(0, focus.getBoundingClientRect().top - el.getBoundingClientRect().top - 52);
        }
      }
  }, [row]);
  return (
    <Sheet title="核对画布与文档" style="zs-rev" close={close}>
      <header>
        <Columns2 size={18} />
        <strong>核对同步差异</strong>
        <span>
          已选 {count} / {rows.length}
        </span>
      </header>
      <div className="zr-layout">
        {rows.length > 1 && (
          <div className="zr-list" ref={list} aria-label="待核对清单">
            {rows.map((r, i) => (
              <button
                key={r.nodeId + ':' + r.field}
                onClick={() => go(i)}
                aria-current={at === i}
                title={r.title}
              >
                {selections[i] ? <CircleCheck size={14} /> : <Circle size={12} />}
                <span>
                  <b>{r.title}</b>
                  <small>
                    {r.label}
                    {selections[i]
                      ? selections[i] === 'local'
                        ? ' · 用画布'
                        : ' · 用文档'
                      : appendedText(r)
                        ? ' · 可补全'
                        : ''}
                  </small>
                </span>
              </button>
            ))}
          </div>
        )}
        <div className="zr-merge">
          <div className="zr-title">
            <div>
              <small>{row.label}</small>
              <h3 title={row.title}>{row.title}</h3>
            </div>
            {rows.length > 1 && (
              <div>
                <button className="zs-tool" title="上一项" disabled={!at} onClick={() => go(at - 1)}>
                  <ChevronLeft size={16} />
                </button>
                <span>
                  {at + 1} / {rows.length}
                </span>
                <button
                  className="zs-tool"
                  title="下一项"
                  disabled={at === rows.length - 1}
                  onClick={() => go(at + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
          {extra > 0 && <p className="zr-added">画布文字与文档开头完全一致，文档后面还有 {extra} 个字符。</p>}
          <div className="zr-pair">
            {(['local', 'incoming'] as const).map((side) => {
              const local = side === 'local',
                val = row[side];
              const text = String(val ?? ''),
                picked = selections[at] === side,
                disabled = !local && val === undefined;
              return (
                <section key={side} data-chosen={picked}>
                  <div>
                    {local ? <Layers3 size={15} /> : <FileText size={15} />}{' '}
                    {local ? '当前画布' : '同步的文档'}
                    {text.length > 18 && <small>{text.length} 字符</small>}
                  </div>
                  <article tabIndex={0} ref={local ? left : right}>
                    {disabled ? (
                      '旧记录缺少原文，请重新同步文档。'
                    ) : text === '' ? (
                      '（空）'
                    ) : (
                      <>
                        {text.slice(0, start)}
                        <mark>{text.slice(start, text.length - end)}</mark>
                        {end ? text.slice(-end) : ''}
                        {row.field === 'durationSec' ? ' 秒' : ''}
                      </>
                    )}
                  </article>
                  <button aria-pressed={picked} disabled={disabled} onClick={() => choose(side)}>
                    {picked && <Check size={15} />}{' '}
                    {extra ? (local ? '保留短版' : '补全文字') : local ? '保留画布' : '采用文档'}
                  </button>
                </section>
              );
            })}
          </div>
          {rows.length > 1 ? (
            <div className="zr-bulk">
              批量选择
              <button onClick={() => setAll('local')}>全部保留画布</button>
              <button
                disabled={rows.some((r) => r.incoming === undefined)}
                onClick={() => setAll('incoming')}
              >
                {extendedCount === rows.length ? '全部补全 · ' + extendedCount : '全部采用文档'}
              </button>
              {extendedCount > 0 && extendedCount < rows.length && (
                <button className="zr-auto" onClick={completeExcerpts}>
                  只补全文字 · {extendedCount}
                </button>
              )}
            </div>
          ) : (
            <div className="zr-bulk">只修改画布，原文档不变。应用后可撤销。</div>
          )}
        </div>
      </div>
      <footer>
        <span>{rows.length > 1 ? '应用到当前画布，可一次撤销。' : '未应用的选择不会保存。'}</span>
        <button className="zs-quiet" onClick={close}>
          稍后核对
        </button>
        {pending >= 0 && rows.length > 1 ? (
          <button
            className="zs-ink"
            disabled={!selections[at]}
            onClick={() =>
              go(
                selections.findIndex((v, i) => i > at && !v) === -1
                  ? pending
                  : selections.findIndex((v, i) => i > at && !v)
              )
            }
          >
            下一项待选 <ChevronRight size={15} />
          </button>
        ) : (
          <button className="zs-primary" disabled={pending >= 0} onClick={() => apply(selections)}>
            <Check size={15} />
            应用选择{rows.length > 1 ? ' · ' + rows.length : ''}
          </button>
        )}
      </footer>
    </Sheet>
  );
}
