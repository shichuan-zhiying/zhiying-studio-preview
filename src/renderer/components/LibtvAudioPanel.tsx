import React, { useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Mic,
  Languages,
  Maximize2,
  Minimize2,
  RefreshCw,
  FileText,
  Upload,
  Square,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData } from '@shared/canvas-types';
import type { Voice } from '@shared/desk-tools';
import { useStudioStore } from '@renderer/store/useStudioStore';
import './speech-panel.css';

export interface LibtvAudioPanelProps {
  node: CanvasFlowNode;
  expandedBox: boolean;
  onToggleExpand: () => void;
  onUpdate: (id: string, data: Partial<CanvasNodeData>) => void;
  onGenerate: (id: string) => void;
  onUploadClick: () => void;
  onTranslateToggle: () => void;
  onNotify: (type: 'info' | 'success' | 'error', text: string) => void;
}
export function LibtvAudioPanel(props: LibtvAudioPanelProps) {
  const {
    node,
    expandedBox,
    onToggleExpand,
    onUpdate,
    onGenerate,
    onUploadClick,
    onTranslateToggle,
    onNotify,
  } = props;
  const d = node.data;
  const project = useStudioStore((s) => s.activeProjectName);
  const [list, voices] = useState<Voice[]>([]),
    [loading, checking] = useState(true);
  const [active, setActive] = useState(false),
    [warning, report] = useState('');
  const dirty = useRef(false);
  const mounted = useRef(true);
  const inspect = async (force: boolean) => {
    checking(true);
    report('');
    const result = await window.studio.media.inspect(force);
    if (!mounted.current) return;
    const options = result.data?.voices || [];
    voices(options);
    if (!options.length) report('未检测到本机声音。可在 Windows 语音设置里添加语音包，或导入已有的录音。');
    checking(false);
  };
  useEffect(() => {
    mounted.current = true;
    void inspect(false);
    return () => {
      mounted.current = false;
    };
  }, []);
  const voice =
    list.find((v) => v.name === d.audioTimbre) || list.find((v) => v.culture.startsWith('zh')) || list[0];
  const patch = (p: Partial<CanvasNodeData>) => {
    onUpdate(node.id, p);
    report('');
  };
  const content = d.prompt || '',
    rate = Math.max(-6, Math.min(6, Math.round(d.audioSpeed || 0)));
  const busy = active || d.status === 'running';
  const produce = async () => {
    if (!project || !voice || !content.trim() || busy) return;
    setActive(true);
    report('');
    dirty.current = false;
    try {
      const r = await window.studio.media.voice({ project, voice: voice.name, text: content.trim(), rate });
      if (!r.ok || !r.data) {
        report(r.error || '试音失败，未修改现有录音。');
        return;
      }
      if (!mounted.current || dirty.current || useStudioStore.getState().activeProjectName !== project) {
        onNotify('info', '已保存到原来的项目中，见素材文件夹内的本机试音。');
        return;
      }
      const f = r.data;
      patch({
        previewAudioUrl: f.url,
        mediaRel: f.rel,
        status: 'done',
        audioTimbre: voice.name,
        durationSec: f.duration,
        audioDuration: undefined,
        localSpeech: true,
        lastRunAt: new Date().toISOString(),
        errorMessage: undefined,
      });
      onNotify('success', '已生成本机试音，文件保存在项目素材目录。');
    } finally {
      if (mounted.current) setActive(false);
    }
  };
  return (
    <section
      data-local-voice
      className={'speech-panel nodrag nowheel pointer-events-auto ' + (expandedBox ? 'speech-full' : '')}
    >
      <header>
        <Mic size={16} />
        <strong>配音与试音</strong>
        <span>仅在本机合成</span>
        <button title="导入录音" onClick={onUploadClick} disabled={busy}>
          <Upload />
          导入录音
        </button>
        <button title={expandedBox ? '收起' : '展开'} onClick={onToggleExpand}>
          {expandedBox ? <Minimize2 /> : <Maximize2 />}
        </button>
      </header>
      {d.previewAudioUrl && <audio controls preload="metadata" src={d.previewAudioUrl} />}
      <textarea
        aria-label="配音台词"
        disabled={busy}
        value={content}
        onChange={(e) => {
          dirty.current = true;
          patch({ prompt: e.target.value });
        }}
        maxLength={2000}
        placeholder="输入要朗读的台词。也可以写一句剧情，先让写作账号起草配音文案。"
      />
      {d.previewText && d.previewText.trim() !== content.trim() && (
        <div className="speech-copy">
          <p>{d.previewText}</p>
          <button onClick={() => patch({ prompt: d.previewText!.slice(0, 2000) })} disabled={busy}>
            将文案填入台词
          </button>
        </div>
      )}
      <div className="speech-line">
        <select
          disabled={!voice || busy}
          aria-label="Windows 系统语音"
          value={voice?.name || ''}
          onChange={(e) => patch({ audioTimbre: e.target.value })}
        >
          {loading || !voice ? (
            <option value="">{loading ? '检测本机声音…' : '没有可用声音'}</option>
          ) : (
            list.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name.replace(/^Microsoft /, '').replace(/ Desktop$/, '')} · {v.culture}
              </option>
            ))
          )}
        </select>
        <button title="刷新本机声音" disabled={loading || busy} onClick={() => void inspect(true)}>
          <RefreshCw />
        </button>
        <label>
          语速{' '}
          <input
            type="range"
            disabled={busy}
            value={rate}
            onChange={(e) => patch({ audioSpeed: Number(e.target.value) })}
            min={-6}
            max={6}
          />
          {rate > 0 ? '+' : ''}
          {rate}
        </label>
        <span>{content.length} / 2000</span>
      </div>
      <footer>
        <button title="发送到写作账号翻译" disabled={!content.trim() || busy} onClick={onTranslateToggle}>
          <Languages />
          翻译
        </button>
        <button
          title="写作账号将处理台词与上游剧情，可能消耗额度"
          disabled={busy}
          onClick={() => onGenerate(node.id)}
        >
          <FileText />
          {d.status === 'running' ? '创作中…' : 'AI 写文案'}
        </button>
        {active ? (
          <button className="speech-go" onClick={() => void window.studio.media.stopTools()}>
            <Square />
            停止试音
          </button>
        ) : (
          <button
            className="speech-go"
            onClick={() => void produce()}
            disabled={!voice || loading || !content.trim() || busy || content.length > 2000}
          >
            <Volume2 />
            {d.localSpeech ? '重新试音' : '生成试音'}
          </button>
        )}
      </footer>
      {warning && <p role="alert">{warning}</p>}
    </section>
  );
}
