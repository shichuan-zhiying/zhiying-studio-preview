import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Check, Clapperboard, ExternalLink, RefreshCw } from 'lucide-react';
import type { VideoTools, VideoToolAction } from '@shared/desk-tools';
import './video-tools.css';

let pending: Promise<boolean> | undefined;
async function showPreparation(force: boolean): Promise<boolean> {
  const result = await window.studio.media.videoTools('check');
  if (!force && result.data?.ready) return true;
  return new Promise<boolean>((resolve) => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    function done(value: boolean) {
      resolve(value);
      queueMicrotask(() => {
        root.unmount();
        el.remove();
      });
    }
    root.render(
      <VideoToolsDialog
        initial={result.data || { ready: false, canInstall: false }}
        error={result.error}
        done={done}
      />
    );
  });
}
export function ensureVideoTools(force = false): Promise<boolean> {
  if (!pending)
    pending = showPreparation(force).finally(() => {
      pending = undefined;
    });
  return pending;
}
export function VideoToolsRow() {
  const [ready, setReady] = useState<boolean>();
  const refresh = () => window.studio.media.videoTools('check').then((r) => setReady(!!r.data?.ready));
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <section className="zy-media-row">
      <Clapperboard size={19} />
      <div>
        <b>本机剪辑工具</b>
        <p>
          {ready === undefined
            ? '正在检查 FFmpeg 和 FFprobe…'
            : ready
              ? '已就绪，可导出 MP4、提取画面和切分录音。'
              : '导出 MP4 或处理视频时需要 FFmpeg 和 FFprobe。'}
        </p>
      </div>
      <button
        onClick={async () => {
          await ensureVideoTools(true);
          void refresh();
        }}
      >
        {ready ? '查看状态' : '准备工具'}
      </button>
    </section>
  );
}
function VideoToolsDialog({
  initial,
  error,
  done,
}: {
  initial: VideoTools;
  error?: string;
  done: (value: boolean) => void;
}) {
  const [state, set] = useState(initial),
    [warning, warn] = useState(error || ''),
    [running, run] = useState('');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function act(action: VideoToolAction) {
    if (running) return;
    run(action);
    warn('');
    try {
      const result = await window.studio.media.videoTools(action);
      if (!result.ok || !result.data) {
        warn(result.error || '暂时无法完成，请重新检测。');
        return;
      }
      set(result.data);
      if (!result.data.ready && !result.data.cancelled && action !== 'help')
        warn(
          action === 'install'
            ? '安装完成后，请重启工作台再试。'
            : '还没检测到完整的组件。已安装的话，可重启工作台再试。'
        );
    } finally {
      run('');
    }
  }
  return (
    <dialog
      className="zy-video-setup"
      ref={ref}
      aria-labelledby="zy-video-setup-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!running) done(false);
      }}
    >
      <div className="zy-tool-mark">{state.ready ? <Check /> : <Clapperboard />}</div>
      <h2 id="zy-video-setup-title">{state.ready ? '本机剪辑工具已就绪' : '准备本机剪辑工具'}</h2>
      <p>
        {state.ready
          ? '已检测到 FFmpeg 和 FFprobe。可以在本机提取画面、处理音视频和导出 MP4。'
          : '导出 MP4、提取画面和切分录音需要 FFmpeg 与 FFprobe。安装后直接在本机处理，素材无需上传。'}
      </p>
      {!state.ready && (
        <>
          <div className="zy-tools-option">
            {state.canInstall ? (
              <>
                <strong>通过 Windows 安装</strong>
                <p>系统将请求确认安装 Gyan.FFmpeg，包含两个组件。</p>
                <button disabled={!!running} className="zy-v-primary" onClick={() => void act('install')}>
                  {running === 'install' ? '正在准备工具…' : '使用 Windows 安装'}
                </button>
              </>
            ) : (
              <>
                <b>从 Windows 发行页安装</b>
                <p>下载 FFmpeg，解压后将其中的 bin 文件夹加入系统 PATH，再重启工作台。</p>
              </>
            )}
            <button disabled={!!running} onClick={() => void act('help')}>
              查看下载说明
              <ExternalLink size={14} />
            </button>
          </div>
          <p>也可以先导出素材包，保留镜头顺序、时长和项目文件。</p>
        </>
      )}
      {warning && <p role="alert">{warning}</p>}
      <footer>
        <button disabled={!!running} onClick={() => void act('check')}>
          <RefreshCw size={14} />
          重新检测
        </button>
        <button
          disabled={!!running}
          className={state.ready ? 'zy-v-primary' : ''}
          onClick={() => done(state.ready)}
        >
          {state.ready ? '完成' : '稍后再说'}
        </button>
      </footer>
    </dialog>
  );
}
