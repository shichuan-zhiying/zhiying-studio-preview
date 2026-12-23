import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { dialog } from 'electron';
import type { EditRequest, MediaCopy, VoiceRequest, WorkshopFile } from '@shared/desk-tools';
import { assertInsideDir } from '@main/storage/atomic';
import { findLocalTool, ff, imageExt, videoExt, probeSource } from './local-edit';
import { listVoices, localSpeech } from './local-speech';
import type { ProjectMedia } from './project-media';

export function scaledDimensions(width: number, height: number) {
  if (!(width > 0 && height > 0)) throw Error('未能取得源画面尺寸。');
  const factor = Math.min(2, 3840 / Math.max(width, height), 2160 / Math.min(width, height));
  if (factor <= 1) throw Error('已经达到本机缩放的尺寸上限。');
  const even = (v: number) => Math.max(2, Math.floor((v * factor) / 2) * 2);
  return { width: even(width), height: even(height) };
}
const nameOf = (x: string) =>
  String(x || '画布素材')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .slice(0, 68)
    .replace(/[ .]+$/, '') || '画布素材';
const params = (file: string) => ['-protocol_whitelist', 'file,pipe', '-i', file];
export class MediaWorkshop {
  private work?: AbortController;
  constructor(private media: ProjectMedia) {}
  async inspect(refresh = false) {
    const [ffmpeg, ffprobe, voices] = await Promise.all([
      findLocalTool('ffmpeg')
        .then(Boolean)
        .catch(() => false),
      findLocalTool('ffprobe')
        .then(Boolean)
        .catch(() => false),
      listVoices(refresh),
    ]);
    return { ffmpeg, ffprobe, voices };
  }
  stop() {
    if (!this.work) return false;
    this.work.abort();
    return true;
  }
  private async guarded<T>(f: (signal: AbortSignal) => Promise<T>) {
    if (this.work) throw Error('还有一项本地处理正在进行，请等待或停止后再试。');
    this.work = new AbortController();
    try {
      return await f(this.work.signal);
    } finally {
      this.work = undefined;
    }
  }
  voice(request: VoiceRequest) {
    return this.guarded((signal) => localSpeech(this.media, request, signal));
  }
  private async resolve(project: string, raw: string) {
    const dir = await this.media.projectDir(project);
    if (!raw || typeof raw !== 'string') throw Error('请先选择本机素材。');
    let rel = raw;
    if (raw.startsWith('zy-media:')) {
      rel = path.relative(dir, assertInsideDir(dir, new URL(raw).searchParams.get('path') || ''));
    } else if (raw.startsWith('data:image/')) {
      const m = /^data:image\/(png|jpeg|webp);base64,/i.exec(raw);
      if (!m || raw.length > 42 * 1024 * 1024) throw Error('图片过大，请先从文件导入。');
      rel = '素材/截帧/' + randomUUID() + '.' + m[1].toLowerCase();
      const f = path.join(dir, rel);
      await fs.mkdir(path.dirname(f), { recursive: true });
      await fs.writeFile(f, Buffer.from(raw.slice(m[0].length), 'base64'), { flag: 'wx' });
    } else if (path.isAbsolute(raw) || raw.includes(':')) throw Error('请先把素材导入本项目。');
    await this.media.local(project, rel);
    return { dir, file: assertInsideDir(dir, path.resolve(dir, rel)) };
  }
  async saveAs({ project, source, label }: MediaCopy) {
    const { file } = await this.resolve(project, source);
    const ext = path.extname(file).toLowerCase().slice(1);
    const result = await dialog.showSaveDialog({
      title: '另存素材',
      defaultPath: nameOf(label) + '.' + ext,
      filters: [{ name: ext.toUpperCase() + ' 原始文件', extensions: [ext] }],
    });
    if (!result.filePath || result.canceled) return false;
    const out = result.filePath;
    if (path.extname(out).toLowerCase() !== '.' + ext) throw Error('请保留原文件的扩展名 .' + ext + '。');
    if (path.resolve(file).toLowerCase() === path.resolve(out).toLowerCase()) return false;
    await fs.copyFile(file, out);
    return true;
  }
  edit(request: EditRequest) {
    return this.guarded(async (signal) => {
      const { project, action, source } = request;
      const { dir, file } = await this.resolve(project, source);
      const isImage = imageExt.test(file);
      if (!(videoExt.test(file) || (isImage && action === 'upscale')))
        throw Error('请选中有本地视频的镜头。');
      const meta = await probeSource(file, signal);
      if (!meta.video) throw Error('这份素材没有可用画面。');
      if (action === 'desub' && !meta.subtitle)
        throw Error('没有找到独立的字幕轨。画面里已经压制的文字无法用此功能移除。');
      if (action === 'split_av' && !meta.audio) throw Error('这段视频没有音轨。');
      const subdir = '素材/本机处理/' + randomUUID();
      const folder = path.join(dir, subdir);
      await fs.mkdir(folder, { recursive: true });
      const results: WorkshopFile[] = [];
      const emit = async (name: string, kind: WorkshopFile['kind'], label: string, args: string[]) => {
        const rel = subdir + '/' + name,
          out = path.join(dir, rel);
        const temp = out + '.partial' + path.extname(out);
        try {
          await ff([...args, temp], signal);
          const valid = await probeSource(temp, signal);
          if (kind === 'audio' ? !valid.audio : !valid.video) throw Error('本地输出未通过检查。');
          if (action === 'desub' && valid.subtitle) throw Error('仍然含有字幕轨，未保存。');
          if (signal.aborted) throw Error('操作已停止。');
          await fs.rename(temp, out);
          results.push({
            ...(await this.media.local(project, rel)),
            kind,
            label,
            duration: valid.duration || undefined,
            width: valid.width || undefined,
            height: valid.height || undefined,
          });
        } finally {
          await fs.unlink(temp).catch(() => {});
        }
      };
      if (action === 'upscale') {
        const size = scaledDimensions(meta.width, meta.height);
        const common = [
          ...params(file),
          '-map',
          '0:v:0',
          '-vf',
          'scale=' + size.width + ':' + size.height + ':flags=lanczos,setsar=1',
        ];
        if (isImage) await emit('放大.png', 'image', '本地放大', [...common, '-frames:v', '1']);
        else
          await emit('放大.mp4', 'video', '本地放大', [
            ...common,
            '-map',
            '0:a?',
            '-c:v',
            'libx264',
            '-crf',
            '18',
            '-preset',
            'veryfast',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-movflags',
            '+faststart',
          ]);
      } else if (action === 'desub' || action === 'split_av') {
        const keep = action === 'desub';
        const name = keep ? '无字幕轨' : '无声画面';
        const ext = path.extname(file).toLowerCase();
        await emit(name + ext, 'video', name, [
          ...params(file),
          '-map',
          '0:v:0',
          ...(keep ? ['-map', '0:a?'] : ['-an']),
          '-sn',
          '-c',
          'copy',
        ]);
        if (!keep)
          await emit('原片音轨.wav', 'audio', '原片音轨', [
            ...params(file),
            '-map',
            '0:a:0',
            '-vn',
            '-ar',
            '48000',
            '-c:a',
            'pcm_s16le',
          ]);
      } else if (['frame_cut', 'first', 'last', 'frame'].includes(action)) {
        if (!Number.isFinite(meta.duration) || meta.duration <= 0) throw Error('未能读取视频时长。');
        const duration = meta.duration;
        const last = Math.max(0, duration - 0.12);
        const times =
          action === 'frame_cut'
            ? [0, duration * 0.33, duration * 0.66, last]
            : [
                action === 'first'
                  ? 0
                  : action === 'last'
                    ? last
                    : Math.max(0, Math.min(last, Number(request.seconds) || 0)),
              ];
        for (const [i, time] of times.entries()) {
          await emit('画面' + (i + 1) + '.png', 'image', time.toFixed(2) + ' 秒', [
            '-ss',
            time.toFixed(3),
            ...params(file),
            '-map',
            '0:v:0',
            '-frames:v',
            '1',
            '-an',
          ]);
        }
      } else throw Error('未选择有效的本机操作。');
      return results;
    });
  }
}
