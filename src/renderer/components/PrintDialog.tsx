import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Check, Download, Maximize, ZoomIn, Loader2, Network, Film, Images } from 'lucide-react';
import { Sheet } from './StudioLaunch';
import { paintSheet, type PrintSource } from './paint-board';
import { shotCatalog } from '@shared/canvas-shots';
import type { BoardPrintMode } from '@shared/print-layout';
import { useStudioStore } from '@renderer/store/useStudioStore';
import './print-dialog.css';

type PrintResult = Awaited<ReturnType<typeof paintSheet>>;
export function PrintDialog({ source, close }: { source: PrintSource; close: () => void }) {
  const [mode, choose] = useState<BoardPrintMode>('board'),
    [light, tone] = useState(false);
  const [busy, start] = useState(''),
    [copied, success] = useState(false),
    [progress, step] = useState(0);
  const [words, excerpt] = useState(false),
    [large, zoom] = useState(false);
  const [result, set] = useState<PrintResult>(),
    [error, fail] = useState('');
  const area = useRef<HTMLDivElement>(null),
    drawing = useRef<HTMLCanvasElement | null>(null);
  const pushToast = useStudioStore((s) => s.pushToast);
  const catalog = useMemo(() => shotCatalog(source.cards, source.edges), [source]);
  const modes = [
    { key: 'board', icon: Network, name: '画布总览', count: source.cards.length },
    { key: 'frames', icon: Film, name: '分镜一览', count: catalog.videos.length },
    { key: 'assets', icon: Images, name: '图像资产', count: catalog.images.length },
  ] as const;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const canvas = document.createElement('canvas');
    drawing.current = null;
    set(undefined);
    step(0);
    fail('');
    success(false);
    zoom(false);
    void paintSheet(canvas, source, { mode, light, words }, signal, (n) => {
      if (!signal.aborted) step(Math.floor(n * 100));
    })
      .then((info) => {
        if (signal.aborted) return;
        area.current?.replaceChildren(canvas);
        drawing.current = canvas;
        set(info);
      })
      .catch((e) => {
        if (!signal.aborted) fail(e.message || '无法准备预览。');
      });
    return () => {
      controller.abort();
      drawing.current = null;
      canvas.remove();
      canvas.width = 1;
      canvas.height = 1;
    };
  }, [source, mode, light, words]);
  const deliver = async (copy: boolean) => {
    const view = drawing.current;
    if (busy || !result || !view) return;
    start(copy ? 'copy' : 'file');
    fail('');
    try {
      const blob = await new Promise<Blob>((resolve, reject) =>
        view.toBlob((v) => (v ? resolve(v) : reject(Error('无法编码图片。'))), 'image/png')
      );
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        success(true);
        setTimeout(() => success(false), 2300);
      } else {
        const saved = await window.studio.canvas.print(
          source.name + ' - ' + result.channel,
          new Uint8Array(await blob.arrayBuffer())
        );
        if (!saved.ok) throw Error(saved.error || '保存未完成。');
        if (saved.data) {
          close();
          pushToast(
            'success',
            '已保存「' + result.channel + '」 · ' + result.pixelsW + ' × ' + result.pixelsH + ' PNG'
          );
        }
      }
    } catch (e) {
      fail(
        copy
          ? '无法复制到剪贴板，请改为保存 PNG。'
          : e instanceof Error && !/SecurityError|tainted/.test(e.message)
            ? e.message
            : '画面引用了无法读取的资源，请先把素材导入项目。'
      );
    } finally {
      start('');
    }
  };
  return (
    <Sheet style="zprint" title="导出图片" close={close} busy={!!busy}>
      <div className="zprint-body">
        <header>
          <h2>导出图片</h2>
          <span>{source.name}</span>
        </header>
        <nav>
          <div role="group" aria-label="导出内容">
            {modes
              .filter((m) => !!m.count)
              .map(({ key, icon: I, name, count }) => (
                <button
                  key={key}
                  data-mode={key}
                  aria-pressed={mode === key}
                  disabled={!!busy}
                  onClick={() => choose(key)}
                >
                  <I size={15} />
                  {name}
                  <span>{count}</span>
                </button>
              ))}
          </div>
          <label title="图片上附加各节点的原文或提示词片段">
            <input
              type="checkbox"
              checked={words}
              onChange={(e) => excerpt(e.target.checked)}
              disabled={!!busy}
            />
            文字摘要
          </label>
          <div className="zprint-tones">
            {[false, true].map((t) => (
              <button
                key={String(t)}
                disabled={!!busy}
                aria-label={t ? '浅底' : '深底'}
                title={t ? '浅底' : '深底'}
                onClick={() => tone(t)}
                aria-pressed={light === t}
              >
                <i />
              </button>
            ))}
          </div>
          <button
            className="zs-tool"
            title={large ? '适应窗口' : '原始大小'}
            aria-label={large ? '适应窗口' : '原始大小'}
            disabled={!result}
            onClick={() => zoom(!large)}
          >
            {large ? <Maximize size={16} /> : <ZoomIn size={16} />}
          </button>
        </nav>
        <div className="zprint-viewport" data-large={large}>
          <div ref={area} className="zprint-view" onDoubleClick={() => zoom(!large)} aria-label="图片预览" />
          {!result && (
            <div role="status">
              {error ? (
                <span>{error}</span>
              ) : (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  正在排版　{progress}%
                </>
              )}
            </div>
          )}
        </div>
        <footer>
          <div aria-live="polite">
            {result && (
              <>
                <strong>
                  {result.pixelsW} × {result.pixelsH}　PNG
                </strong>
                <span data-warning={!!(error || result.missed || result.small)}>
                  {error ||
                    (result.missed
                      ? result.missed + ' 个预览不可用，已保留位置。'
                      : result.small
                        ? '内容较多，建议用分镜一览或图像资产导出。'
                        : words
                          ? '含文字摘要，外发前请核对内容。'
                          : '未附提示词。双击可查看原始大小。')}
                </span>
              </>
            )}
          </div>
          <button className="zs-neutral" disabled={!!busy || !result} onClick={() => void deliver(true)}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? '已复制' : '复制图片'}
          </button>
          <button className="zs-primary" disabled={!!busy || !result} onClick={() => void deliver(false)}>
            {busy === 'file' ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}保存
            PNG
          </button>
        </footer>
      </div>
    </Sheet>
  );
}
