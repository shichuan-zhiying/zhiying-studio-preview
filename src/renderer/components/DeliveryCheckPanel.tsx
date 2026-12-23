import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ListChecks,
  Check,
  Copy,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  Info,
  LoaderCircle,
  Image as Photo,
  Video,
  RefreshCw,
  Download,
  Film,
} from 'lucide-react';
import type { DeliveryInput } from '@shared/delivery';
import type { DeliveryCheck, DeliveryIssue, DeliveryClipCheck } from '@shared/delivery-check';
import { Sheet } from './StudioLaunch';
import { checkText, checkTitle, stamp, kindText, inspectionLabel, clipLevel, seq } from './delivery-summary';
import './delivery-check.css';

type Props = {
  input: DeliveryInput;
  close: () => void;
  jump: (index: number) => void;
  movie: () => void;
};
type Filter = 'error' | 'warning' | 'stills' | 'all';
const symbols = { error: CircleX, warning: CircleAlert, info: Info, clear: CircleCheck };
function Issue({ item }: { item: DeliveryIssue }) {
  const Icon = symbols[item.level];
  return (
    <div className="dc-issue" data-severity={item.level}>
      <Icon size={15} />
      <p>
        <b>{item.title}</b> {item.message}
      </p>
    </div>
  );
}

function CheckResult({
  data,
  input,
  refresh,
  close,
  jump,
  movie,
}: Props & { data: DeliveryCheck; refresh: () => void }) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [hover, over] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => new Map(input.nodes.map((n) => [n.id, n.data])), [input]);
  const errors = data.clips.filter((c) => clipLevel(c) === 'error');
  const warnings = data.clips.filter((c) => clipLevel(c) === 'warning');
  const [filter, change] = useState<Filter>(() =>
    errors.length ? 'error' : warnings.length ? 'warning' : 'all'
  );
  const shown =
    filter === 'error'
      ? errors
      : filter === 'warning'
        ? warnings
        : filter === 'stills'
          ? data.clips.filter((c) => c.kind === 'still')
          : data.clips;
  const highest = data.errorCount
    ? 'error'
    : data.warningCount
      ? 'warning'
      : data.stillCount || data.infoCount
        ? 'info'
        : 'clear';
  const Icon = highest === 'info' ? Film : symbols[highest];
  const filters = [
    ['all', '全部片段', data.clips.length],
    ['error', '待处理', errors.length],
    ['warning', '需核对', warnings.length],
    ['stills', '静帧', data.stillCount],
  ] as const;
  function focus(c: DeliveryClipCheck) {
    jump(c.index);
  }
  const thumb = (c: DeliveryClipCheck) => {
    if (c.kind === 'unknown') return undefined;
    const value = refs.get(c.sourceNodeId)?.previewImageUrl;
    return /^(?:zy-media:|data:image\/)/i.test(value || '') ? value : undefined;
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(checkText(data));
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
  }
  useEffect(() => {
    if (copied === 'no') return;
    const h = window.setTimeout(() => setCopied('no'), 2400);
    return () => clearTimeout(h);
  }, [copied]);
  return (
    <>
      <div className="dc-summary" data-severity={highest}>
        <span>
          <Icon size={20} />
        </span>
        <div>
          <h3>{checkTitle(data)}</h3>
          <p>
            {data.width > 0 && data.height > 0 ? data.width + ' × ' + data.height + '　·　' : ''}
            {data.fps} 帧/秒　·　{data.videoCount} 段视频　·　{data.stillCount} 段静帧
            {data.clips.length > data.videoCount + data.stillCount
              ? '　·　' + (data.clips.length - data.videoCount - data.stillCount) + ' 段待确认'
              : ''}
          </p>
        </div>
        <time>{stamp(data.duration)}</time>
      </div>
      {data.clips.length > 0 && data.clips.length <= 64 && (
        <div className="dc-strip" aria-label="点击片段回到时间线">
          {data.clips.map((c) => {
            const src = thumb(c);
            return (
              <button
                key={c.index}
                aria-label={'定位到片段 ' + seq(c)}
                title={seq(c) + '　' + (c.title || '未命名片段') + '　' + stamp(c.startSec)}
                type="button"
                data-severity={clipLevel(c)}
                data-active={hover === c.index}
                onMouseEnter={() => over(c.index)}
                onMouseLeave={() => over(-1)}
                style={{ flex: Math.max(0.5, c.durationSec) + ' 1 0px' }}
                onClick={() => focus(c)}
              >
                {src ? (
                  <img alt="" src={src} />
                ) : c.kind === 'unknown' ? (
                  <CircleX size={17} />
                ) : (
                  <Video size={16} />
                )}
                <i />
              </button>
            );
          })}
        </div>
      )}
      <div className="dc-switch" role="group" aria-label="筛选片段">
        {filters.map(([value, label, total]) => (
          <button
            data-tab={value}
            type="button"
            key={value}
            disabled={total === 0 && value !== 'all'}
            aria-pressed={value === filter}
            onClick={() => {
              change(value);
              if (list.current) list.current.scrollTop = 0;
            }}
          >
            {label}
            <span>{total}</span>
          </button>
        ))}
        <button type="button" className="zs-quiet" onClick={refresh} title="重新检查本机文件">
          <RefreshCw size={13} />
          重新检查
        </button>
      </div>
      <div ref={list} className="dc-list" aria-label="检查结果">
        {!!data.issues.length && (
          <section className="dc-general">
            <h4>整片</h4>
            {data.issues.map((issue, i) => (
              <Issue item={issue} key={i} />
            ))}
          </section>
        )}
        {shown.map((c) => {
          const level = clipLevel(c),
            State = symbols[level],
            src = thumb(c),
            details = c.issues.filter((x) => x.code !== 'poster'),
            Kind = c.kind === 'still' ? Photo : c.kind === 'video' ? Video : CircleAlert;
          return (
            <button
              key={c.index}
              data-index={c.index}
              title={'定位到 ' + stamp(c.startSec)}
              type="button"
              onClick={() => focus(c)}
              onMouseEnter={() => over(c.index)}
              onMouseLeave={() => over(-1)}
              onFocus={() => over(c.index)}
              onBlur={() => over(-1)}
              className="dc-clips"
              data-severity={level}
              data-active={hover === c.index}
            >
              <span className="dc-cell">
                <b>{seq(c)}</b>
                <span className="dc-frame">
                  {src && (
                    <img loading="lazy" src={src} onError={(e) => (e.currentTarget.hidden = true)} alt="" />
                  )}
                  <Kind size={14} />
                </span>
                <span className="dc-title">
                  <b>{c.title || '未命名片段'}</b>
                  <span>
                    {kindText[c.kind]}
                    {c.width && c.height ? ' · ' + c.width + ' × ' + c.height : ''}　
                    {c.durationSec.toFixed(2)} 秒
                  </span>
                </span>
                <time>{stamp(c.startSec)}</time>
                <span className="dc-badge">
                  <State size={14} />
                  {inspectionLabel[level]}
                </span>
                <ArrowUpRight size={14} />
              </span>
              {!!details.length && (
                <span className="dc-desc">
                  {details.map((issue, i) => (
                    <span key={i}>
                      <b>{issue.title}</b>　{issue.message}
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <footer className="zs-foot">
        <button className="zs-quiet dc-copy" type="button" onClick={() => void copy()}>
          <span aria-live="polite">
            {copied === 'yes' ? <Check size={14} /> : <Copy size={14} />}
            {copied === 'yes' ? '已复制' : copied === 'failed' ? '复制失败，请重试' : '复制清单'}
          </span>
        </button>
        <small>
          {data.stillCount ? '静帧将保持静止，动态镜头请先换成视频。' : '导出前请复看画面、声音和文案。'}
        </small>
        <button className={data.errorCount ? 'zs-primary' : 'zs-quiet'} type="button" onClick={close}>
          返回剪辑
        </button>
        {!data.errorCount && !!data.clips.length && (
          <button type="button" className="zs-primary" onClick={movie}>
            <Download size={15} />
            导出 MP4
          </button>
        )}
      </footer>
    </>
  );
}

export function DeliveryCheckPanel(props: Props) {
  const { input, close } = props;
  const [data, set] = useState<DeliveryCheck>(),
    [error, fail] = useState(''),
    [version, next] = useState(0);
  useEffect(() => {
    let active = true;
    set(undefined);
    fail('');
    // Let Strict Mode complete its setup/cleanup before starting a single scan.
    const h = setTimeout(() => {
      if (!active) return;
      void window.studio.media
        .checkDelivery(input)
        .then((r) => {
          if (!active) return;
          if (r.ok && r.data) set(r.data);
          else fail(r.error || '检查没有完成。');
        })
        .catch(() => {
          if (active) fail('检查没有完成，请稍后重试。');
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(h);
    };
  }, [input, version]);
  function refresh() {
    next((n) => n + 1);
  }
  return createPortal(
    <div
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <Sheet title="交付检查" style="zs-check-delivery" close={close}>
        <div className="zs-sheet-pad">
          <h2>
            <ListChecks size={21} />
            交付检查
          </h2>
          <p className="dc-headnote">只读取本机素材，不调用模型。点击片段可回到对应的播放位置。</p>
          {data ? (
            <CheckResult key={version} data={data} refresh={refresh} {...props} />
          ) : (
            <div className="dc-wait" role="status">
              {error ? (
                <>
                  <CircleAlert size={27} />
                  <span>{error}</span>
                  <button className="zs-neutral" type="button" onClick={refresh}>
                    重新检查
                  </button>
                </>
              ) : (
                <>
                  <LoaderCircle size={27} className="animate-spin" />
                  <span>正在核对 {input.clips?.length || 0} 个片段和音轨…</span>
                </>
              )}
            </div>
          )}
        </div>
      </Sheet>
    </div>,
    document.body
  );
}
