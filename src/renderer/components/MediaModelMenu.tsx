import { useEffect, useState } from 'react';
import { Check, Settings2 } from 'lucide-react';
import { isModelId, type MediaConfig } from '@shared/production';

type Props = {
  video: boolean;
  selected?: string;
  choose: (value: string | undefined) => void;
  close: () => void;
};
export function MediaModelMenu({ video, selected, choose, close }: Props) {
  const [text, setText] = useState('');
  const [modelConfig, setModelConfig] = useState<MediaConfig>();
  const [error, setError] = useState(''),
    [validation, setValidation] = useState('');
  useEffect(() => {
    let disposed = false;
    window.studio.media
      .config()
      .then((r) => {
        if (disposed) return;
        if (!r.ok || !r.data) setError(r.error || '无法读取配置，请检查生成服务。');
        else setModelConfig(r.data);
      })
      .catch(() => {
        if (!disposed) setError('暂时无法读取服务设置。');
      });
    return () => {
      disposed = true;
    };
  }, []);
  const linked = video ? modelConfig?.video : modelConfig?.image;
  const effective = video ? modelConfig?.videoModel : modelConfig?.imageModel;
  const own = !!selected && isModelId(selected);
  const options = [
    ...new Set([...(own ? [selected] : []), ...((!video && modelConfig?.imageModels) || [])]),
  ].filter((item) => isModelId(item));
  return (
    <div
      className="model-real"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation();
      }}
    >
      <button type="button" onClick={() => choose(undefined)}>
        跟随{video ? '视频' : '生图'}设置 {!own && <Check size={14} />}
      </button>
      <p>
        {error ||
          (!modelConfig
            ? '正在读取…'
            : !linked
              ? '还没连接服务，设置后才能生成。'
              : effective
                ? '当前模型　' + effective
                : '还没有选择默认模型')}
      </p>
      {options.map((id) => (
        <button type="button" key={id} onClick={() => choose(id)}>
          {id}
          {selected === id && <Check size={14} />}
        </button>
      ))}
      <button
        type="button"
        onClick={() => {
          close();
          window.dispatchEvent(
            new CustomEvent('zy:open-unified-settings', { detail: { tab: video ? 'video' : 'image' } })
          );
        }}
      >
        <span>
          {linked ? '管理' : '连接'}
          {video ? '视频' : '图片'}服务
        </span>
        <Settings2 size={14} />
      </button>
      <details>
        <summary>手动指定此节点的模型</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const id = text.trim();
            if (!isModelId(id)) {
              setValidation('请使用 2 到 60 位字母、数字、点、短横线或下划线。');
              return;
            }
            choose(id);
          }}
        >
          <input
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setValidation('');
            }}
            placeholder="输入服务商提供的模型 ID"
            aria-label="模型 ID"
            maxLength={61}
          />
          <button type="submit">应用</button>
        </form>
        {validation && <small role="alert">{validation}</small>}
        <p>仅限已连接服务支持的模型。更换模型可能改变费用。</p>
      </details>
    </div>
  );
}
