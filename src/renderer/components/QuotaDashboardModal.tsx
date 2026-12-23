import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Clock3, Gauge, Info, RefreshCw, X } from 'lucide-react';
import './studio-settings.css';
import './studio-quota.css';

export interface QuotaRingItem {
  key: string;
  group?: string;
  provider: string;
  title?: string;
  window: string;
  windowKind?: '5h' | '7d';
  shortLabel: string;
  usedPct: number | null;
  remainingPct: number | null;
  resetTs?: number;
  resetText: string;
  active?: boolean;
}
interface Props {
  open: boolean;
  items: QuotaRingItem[];
  writerLabel: string;
  updatedAt: number;
  refreshing: boolean;
  calibrated?: boolean;
  onRefresh: () => void;
  onClose: () => void;
}
type Style = 'tier' | 'stepped';

const segments = 16;
const minute = 60_000;
const hour = 60 * minute;
function stamp(ts?: number) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return null;
  const value = ts < 1e12 ? ts * 1000 : ts;
  return Number.isFinite(new Date(value).getTime()) ? value : null;
}
function dateTime(ts: number) {
  const date = new Date(ts);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}
function duration(ms: number) {
  if (ms < minute) return '不到 1 分钟';
  const h = Math.floor(ms / hour),
    m = Math.floor(ms / minute) % 60;
  if (h >= 24) return Math.floor(h / 24) + ' 天' + (h % 24 ? ' ' + (h % 24) + ' 小时' : '');
  return (h ? h + ' 小时' : '') + (m ? ' ' + m + ' 分钟' : '');
}
const validPct = (num: unknown): num is number =>
  typeof num === 'number' && Number.isFinite(num) && num >= 0 && num <= 100;
function remaining(it: QuotaRingItem) {
  const value = validPct(it.remainingPct) ? it.remainingPct : validPct(it.usedPct) ? 100 - it.usedPct : null;
  if (value === null) return null;
  return Number(value.toFixed(1));
}
function Meter({
  name,
  style,
  left,
  baseline,
}: {
  name: string;
  style: Style;
  left: number;
  baseline: number | null;
}) {
  return (
    <div
      className="sq-meter"
      role="meter"
      aria-label={name + ' 剩余额度'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={left}
      aria-valuetext={left + '%'}
      data-style={style}
    >
      {Array.from({ length: segments }, (_, i) => {
        const width = 100 * Math.max(0, Math.min(1, (left * segments) / 100 - i));
        return (
          <span key={i}>
            <i
              style={{
                width: width + '%',
                opacity: style === 'tier' ? 1 : 0.57 + 0.43 * (i / (segments - 1)),
              }}
            />
          </span>
        );
      })}
      {baseline !== null && (
        <b
          className="sq-marker"
          style={{ left: baseline + '%' }}
          title={'本周期剩余时间 ' + Math.round(baseline) + '%'}
        />
      )}
    </div>
  );
}
function TimeRing({ percent }: { percent: number | null }) {
  return (
    <svg className="sq-ring" viewBox="0 0 42 42" width={41} height={41} fill="none" aria-hidden="true">
      <circle cx={21} cy={21} r={17} stroke="var(--ss-line)" strokeWidth="3.5" />
      {percent !== null && percent > 0 && (
        <circle
          cx={21}
          cy={21}
          r={17}
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={percent + ' 100'}
          transform="rotate(-90 21 21)"
        />
      )}
      <path
        d="M21 12v9l5 3"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}
function UsageWindow({ item, now, style }: { item: QuotaRingItem; now: number; style: Style }) {
  const reset = stamp(item.resetTs);
  const passed = !!reset && reset <= now;
  const span = item.windowKind === '5h' ? 5 * hour : item.windowKind === '7d' ? 168 * hour : null;
  const time = reset && !passed && span && reset - now <= span ? (100 * (reset - now)) / span : null;
  const left = remaining(item);
  const delta = left !== null && time !== null ? Math.round(left - time) : null;
  const tone = passed || left === null ? 'unknown' : left < 20 ? 'low' : left < 50 ? 'mid' : 'high';
  const label =
    item.windowKind === '5h'
      ? '5 小时额度'
      : item.windowKind === '7d'
        ? '每周额度'
        : item.title || item.window || '使用额度';
  const name = item.title || [item.provider, label].filter(Boolean).join(' · ');
  return (
    <article className="sq-window" data-band={tone} title={name}>
      <div className="sq-values">
        <div className="sq-head">
          <b>{label}</b>
          <span>
            {passed ? '上次剩余' : '剩余'} <strong>{left === null ? '—' : left + '%'}</strong>
          </span>
        </div>
        {left === null ? (
          <div className="sq-unset">尚未返回额度比例</div>
        ) : (
          <Meter name={name} style={style} left={left} baseline={time} />
        )}
        <div className="sq-delta">
          <span>{time === null ? '时间进度未知' : '本周期剩余时间 ' + Math.round(time) + '%'}</span>
          {delta !== null && (
            <span>
              {delta === 0 ? '与时间进度持平' : `额度${delta > 0 ? '高' : '低'} ${Math.abs(delta)} 个百分点`}
            </span>
          )}
        </div>
      </div>
      <div className="sq-time">
        <TimeRing percent={time} />
        <div>
          <b>
            {passed ? '已到重置时间' : reset ? dateTime(reset) + ' 重置' : item.resetText || '重置时间未知'}
          </b>
          <span>
            {passed ? '请刷新查看新额度' : reset ? '还有 ' + duration(reset - now) : '以服务商为准'}
          </span>
        </div>
      </div>
    </article>
  );
}
function groups(items: QuotaRingItem[]) {
  const map = new Map<string, QuotaRingItem[]>();
  for (const row of items) {
    const key = (row.group || row.provider || '写作服务').trim() || '写作服务';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(row);
  }
  for (const list of map.values())
    list.sort((a, b) => Number(b.windowKind === '7d') - Number(a.windowKind === '7d'));
  return [...map];
}

export const QuotaDashboardModal: React.FC<Props> = ({
  open,
  items,
  writerLabel,
  updatedAt,
  refreshing,
  calibrated = true,
  onRefresh,
  onClose,
}) => {
  const [style, setStyle] = useState<Style>('stepped');
  const [now, time] = useState(() => Date.now());
  const box = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const down = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!open || !el) return;
    el.showModal();
    heading.current?.focus({ preventScroll: true });
    time(Date.now());
    return () => el.close();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => time(Date.now()), 15000);
    const sync = () => time(Date.now());
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [open]);
  useEffect(() => {
    if (open) time(Date.now());
  }, [open, updatedAt, refreshing]);
  if (!open) return null;
  const rows = groups(items);
  const last = stamp(updatedAt);
  const empty = !rows.length;
  const hasReading = items.some((item) => remaining(item) !== null);
  const waiting = refreshing
    ? '正在刷新…'
    : !hasReading
      ? '服务商未返回额度比例'
      : !calibrated
        ? '暂未收到新的额度数据'
        : !empty && last
          ? '最近读取 ' + dateTime(last)
          : '读取时间未知';
  return (
    <dialog
      ref={box}
      className="ss sq-shell"
      aria-labelledby="sq-label"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') e.stopPropagation();
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (down.current && e.target === e.currentTarget) onClose();
        down.current = false;
      }}
    >
      <div className="sq-panel">
        <header className="ss-top">
          <h2 id="sq-label" tabIndex={-1} ref={heading}>
            模型额度
          </h2>
          <span className="sq-status" role="status">
            {waiting}
          </span>
          <button
            type="button"
            className="ss-btn"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="刷新额度"
          >
            <RefreshCw size={14} className={refreshing ? 'ss-spin' : ''} />
            刷新
          </button>
          <button
            type="button"
            className="ss-icon"
            title="关闭 (Esc)"
            aria-label="关闭额度"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>
        <div className="sq-content" aria-busy={refreshing}>
          <div className="sq-summary">
            <span>
              当前写作模型 <strong>{writerLabel?.trim() || '暂未选择'}</strong>
            </span>
            {!empty && (
              <div className="ss-options" role="group" aria-label="进度条样式">
                {(['tier', 'stepped'] as const).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    aria-pressed={style === mode}
                    onClick={() => setStyle(mode)}
                  >
                    {mode === 'tier' ? '单色' : '渐变'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {empty ? (
            <section className="sq-empty">
              <Gauge size={34} />
              <h3>{refreshing ? '正在读取额度' : '暂无额度数据'}</h3>
              <p>部分模型不提供用量信息。可以稍后刷新，或在服务商的账号页面查看。</p>
            </section>
          ) : (
            rows.map(([name, list]) => {
              const matches = !!writerLabel && writerLabel.toLowerCase().includes(name.toLowerCase());
              const primary = list.some((i) => i.active) && matches;
              return (
                <section key={name} className="sq-group">
                  <h3>
                    {name}
                    {primary && (
                      <span className="ss-flag" data-tone="good">
                        当前模型
                      </span>
                    )}
                  </h3>
                  <div className="ss-list">
                    {list.map((it, i) => (
                      <UsageWindow key={it.key + '-' + i} item={it} style={style} now={now} />
                    ))}
                  </div>
                </section>
              );
            })
          )}
        </div>
        <footer className="sq-foot">
          {empty ? (
            <>
              <Info size={15} />
              没有数据不代表额度已用完。
            </>
          ) : (
            <>
              <Clock3 size={15} />
              <span>色条表示剩余额度，竖线表示周期剩余时间。这里只显示服务商返回的数据，可能有延迟。</span>
            </>
          )}
        </footer>
      </div>
    </dialog>
  );
};
