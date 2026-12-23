import React, { useId, useState } from 'react';
import { Calculator, ChevronDown, Image as ImageIcon, Video } from 'lucide-react';
import { calculateEstimate, type EstimateGroup } from '@shared/media-estimate';

export interface GenerationReview {
  offline: boolean;
  items: { kind: 'image' | 'video'; models: string; quantity: string }[];
  notes: string[];
  estimates?: EstimateGroup[];
}

export function GenerationDetails({ review }: { review: GenerationReview }) {
  return (
    <>
      <ul className="sd-deliverables">
        {review.items.map(({ kind, quantity, models }) => {
          const image = kind === 'image';
          const Icon = image ? ImageIcon : Video;
          return (
            <li key={kind}>
              <Icon aria-hidden size={16} />
              <strong>{image ? '图片' : '视频'}</strong>
              <span>{models}</span>
              <b>{quantity}</b>
            </li>
          );
        })}
      </ul>
      {review.notes.length > 0 && (
        <ul className="sd-notes">
          {review.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {!!review.estimates?.length && <CostEstimate groups={review.estimates} />}
    </>
  );
}

function CostEstimate({ groups }: { groups: EstimateGroup[] }) {
  // No persisted rates. This component is remounted for each queued confirmation.
  const [rates, setRates] = useState(() => groups.map(() => ''));
  const { lines, filled, total } = calculateEstimate(groups, rates);
  const invalid = lines.some((line) => line.status === 'invalid');
  const prefix = useId();

  return (
    <details className="sd-estimate">
      <summary>
        <Calculator size={16} aria-hidden />
        <strong>费用估算</strong>
        <span role="status" className={total ? 'sd-total' : undefined}>
          {total
            ? '合计 ' + total
            : invalid
              ? '请检查单价'
              : filled
                ? '还差 ' + (groups.length - filled) + ' 项单价'
                : '选填单价'}
        </span>
        <ChevronDown size={15} aria-hidden />
      </summary>
      <div className="sd-prices">
        <p>按公司接口报价填写图片和视频单价（人民币），仅本次使用，不保存、不上传。</p>
        <div className="sd-price-line sd-price-head" aria-hidden>
          <span>模型与规格</span>
          <span>用量</span>
          <span>参考单价</span>
          <span>小计</span>
        </div>
        {groups.map((group, index) => {
          const { model, specification, kind, units, count } = group;
          const { status, subtotal } = lines[index];
          const unit = kind === 'video' ? '秒' : '张';
          const id = prefix + index;
          return (
            <div className="sd-price-line" key={id}>
              <label htmlFor={id}>
                <b>{model}</b>
                <span>{specification}</span>
              </label>
              <div className="sd-usage">
                {units} {unit}
                {kind === 'video' && <span>{count} 段</span>}
              </div>
              <label className="sd-price-input">
                <input
                  id={id}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`${model} ${specification} 每${unit}单价（元）`}
                  aria-invalid={status === 'invalid'}
                  aria-describedby={status === 'invalid' ? prefix + 'error' : undefined}
                  placeholder="单价"
                  value={rates[index]}
                  onChange={(e) => {
                    const raw = e.currentTarget.value;
                    setRates((current) => current.map((v, i) => (i === index ? raw : v)));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                />
                <span>元/{unit}</span>
              </label>
              <span className="sd-subtotal">
                {subtotal ?? (
                  <span className="sd-unpriced" aria-label="暂无法估算">
                    —
                  </span>
                )}
              </span>
            </div>
          );
        })}
        <p className="sd-rate-note">
          {invalid && (
            <span id={prefix + 'error'} role="alert" className="sd-rate-error">
              单价须大于 0，最多 8 位整数、6 位小数。
            </span>
          )}
          <span>参考估算，实际按服务商结算。</span>
        </p>
      </div>
    </details>
  );
}
