import { useEffect, useRef, useState } from 'react';
import { FileUp, Image, LoaderCircle } from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData } from '@shared/canvas-types';
import { importFile } from '../views/import-media';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { studioConfirm } from './StudioDialogModal';

async function inspect(
  file: File,
  video: boolean
): Promise<{ width: number; height: number; duration?: number }> {
  if (!file.size) throw Error('文件为空。');
  const limit = video ? 500 : 20;
  if (file.size > limit * 1024 * 1024)
    throw Error('请选择小于 ' + limit + ' MB 的' + (video ? '视频' : '图片') + '。');
  const url = URL.createObjectURL(file);
  try {
    if (!video) {
      const photo = document.createElement('img');
      photo.src = url;
      await photo.decode().catch(() => {
        throw Error('无法读取这张图片，请尝试 PNG 或 JPG。');
      });
      if (!photo.naturalHeight || !photo.naturalWidth) throw Error('无法读取图片尺寸。');
      return { width: photo.naturalWidth, height: photo.naturalHeight };
    }
    const clip = document.createElement('video');
    clip.muted = true;
    clip.preload = 'auto';
    return await new Promise<{ width: number; height: number; duration?: number }>((resolve, reject) => {
      const error = () => {
        clearTimeout(timeout);
        reject(Error('无法解码视频，请使用 H.264 编码的 MP4 或 WebM 文件。'));
      };
      const timeout = window.setTimeout(error, 13000);
      clip.onerror = error;
      clip.onloadeddata = () => {
        clearTimeout(timeout);
        if (!clip.videoWidth || !clip.videoHeight || !Number.isFinite(clip.duration) || clip.duration <= 0)
          return error();
        resolve({ width: clip.videoWidth, height: clip.videoHeight, duration: clip.duration });
      };
      clip.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
type Props = {
  node: CanvasFlowNode;
  project: string;
  disabled: boolean;
  onUpdate: (id: string, patch: Partial<CanvasNodeData>) => void;
  onNotify: (kind: 'success' | 'error' | 'info', msg: string) => void;
};
export function AttachShot({ node, project, disabled, onUpdate, onNotify }: Props) {
  const input = useRef<HTMLInputElement>(null),
    alive = useRef(true),
    latest = useRef(node.data);
  latest.current = node.data;
  const [busy, busyNow] = useState(false);
  const video = node.data.kind === 'video_gen';
  const d = node.data;
  const source = d.mediaRel;
  const here = () =>
    alive.current &&
    project === useStudioStore.getState().activeProjectName &&
    source === latest.current.mediaRel &&
    !latest.current.receipt;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  function previous() {
    return [...new Set([...(latest.current.generatedFiles || []), ...(source ? [source] : [])])];
  }
  const replace = async (file?: File) => {
    if (!file || busy || disabled) return;
    busyNow(true);
    try {
      if (!(video ? /\.(mp4|webm|m4v|mov)$/i : /\.(png|jpe?g|webp|avif)$/i).test(file.name))
        throw Error(video ? '请选择 MP4、MOV 或 WebM 视频。' : '请选择 PNG、JPG 或 WebP 图片。');
      const info = await inspect(file, video);
      if (!here()) return;
      const [w, h] = (d.aspectRatio || '').split(':').map(Number);
      const mismatch = !!w && !!h && Math.abs(w / h - info.width / info.height) > 0.032;
      const duration = info.duration || 0,
        planned = d.durationSec || 5;
      let hint = '保留节点、连线、提示词和剪辑顺序。原文件不会被移动。';
      if (video && duration + 0.05 < planned)
        hint += ' 视频比计划短，导出时会保持末帧到切点。可以在剪辑器缩短这一段。';
      if (video && duration > planned + 0.05) hint += ' 视频比计划长，剪辑器沿用原片段时长。';
      if (mismatch) hint += ' 文件与计划画幅不一致，请在剪辑器检查裁切。';
      const ok = await studioConfirm({
        title: '用于「' + d.title + '」？',
        message:
          file.name +
          '　' +
          info.width +
          ' × ' +
          info.height +
          (video ? ' · ' + duration.toFixed(2) + ' 秒' : '') +
          '\n\n' +
          hint,
        confirmText: '复制并使用',
        cancelText: '取消',
      });
      if (!ok || !here()) return;
      const saved = await importFile(project, file);
      if (!here()) {
        onNotify('info', '节点已切换，文件已存到原项目的素材目录。');
        return;
      }
      const generatedFiles = [saved.rel, ...previous()];
      onUpdate(node.id, {
        mediaRel: saved.rel,
        generatedFiles,
        mediaWidth: info.width,
        mediaHeight: info.height,
        resolutionLabel: info.width + ' × ' + info.height,
        previewVideoUrl: video ? saved.url : undefined,
        previewImageUrl: video ? undefined : saved.url,
        mediaDurationSec: info.duration,
        takeHint: undefined,
        status: 'done',
        lastRunAt: new Date().toISOString(),
        errorMessage: undefined,
      });
      onNotify('success', video ? '镜头已换成新视频，剪辑顺序保留。' : '已应用本地图片。');
    } catch (e) {
      if (alive.current) onNotify('error', e instanceof Error ? e.message : '未能读取素材。');
    } finally {
      if (alive.current) busyNow(false);
    }
  };
  const usePoster = async () => {
    if (!d.posterRel || busy || disabled) return;
    const result = await window.studio.media.resolveTake(project, d.posterRel);
    if (!here()) return;
    if (!result.ok || !result.data) {
      onNotify('error', '本机找不到原分镜图。');
      return;
    }
    onUpdate(node.id, {
      generatedFiles: previous(),
      mediaRel: undefined,
      previewVideoUrl: undefined,
      previewImageUrl: result.data.url,
      status: 'idle',
      errorMessage: undefined,
      mediaWidth: undefined,
      mediaHeight: undefined,
      mediaDurationSec: undefined,
      resolutionLabel: undefined,
    });
    onNotify('info', '已切回静帧，视频仍在版本列表。');
  };
  return (
    <>
      <input
        hidden
        type="file"
        ref={input}
        data-attach-shot
        accept={video ? '.mp4,.m4v,.webm,.mov' : '.png,.jpg,.jpeg,.webp,.avif'}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          void replace(file);
        }}
      />
      <button
        type="button"
        className="takes-import"
        disabled={disabled || busy}
        onClick={() => input.current?.click()}
        title={video ? '将外部生成的视频放回这个镜头' : '将本地图片用于这个节点'}
      >
        {busy ? <LoaderCircle size={14} className="animate-spin" /> : <FileUp size={14} />}
        {busy ? '正在导入…' : video ? '导入成片' : '使用本地图片'}
      </button>
      {video && d.posterRel && d.mediaRel && (
        <button
          type="button"
          disabled={busy || disabled}
          className="takes-poster"
          onClick={() => void usePoster()}
        >
          <Image size={14} />
          切回静帧
        </button>
      )}
    </>
  );
}
