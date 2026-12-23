import { createReviewFile } from './offline-review';
import { gainForSound, renderDurations } from '@shared/delivery';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { assertInsideDir, atomicWriteJson, atomicWriteText, readJsonSafe } from '@main/storage/atomic';
import type { CanvasFlowNode, TimelineClipItem } from '@shared/canvas-types';
import type { DeliveryInput, DeliveryResult } from '@shared/delivery';
import { toClip, totalDuration } from '@shared/delivery';
import { imageExt, videoExt, audioExt, joinClips, renderClip } from './local-edit';
import type { ProjectMedia } from './project-media';

const fileLabel = (name: string) =>
  name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .slice(0, 42)
    .replace(/[ .]+$/, '') || '镜头';
const quote = (x: unknown) => {
  const cell = String(x ?? '').replace(/"/g, '""');
  return '"' + (/^\s*[-+=@]/.test(cell) ? "'" : '') + cell + '"';
};
const pad = (n: number) => String(n).padStart(3, '0');
const skipped = (n: CanvasFlowNode) => n.data.detached || n.data.kind === 'editor';
export class DeliveryService {
  private active?: AbortController;
  constructor(
    private media: ProjectMedia,
    private assetsDir = path.resolve('resources/assets')
  ) {}
  async stop() {
    if (!this.active) return false;
    this.active.abort();
    return true;
  }
  async deliver(input: DeliveryInput, progress: (step: string) => void = () => {}): Promise<DeliveryResult> {
    if (this.active) throw Error('另一个项目正在导出，请稍后再试。');
    const { project, boardName, nodes, mode } = input;
    if (!Array.isArray(nodes) || !nodes.length || !['movie', 'package'].includes(mode))
      throw Error('没有可以导出的内容。');
    const dir = await this.media.projectDir(project);
    const { aspectRatio = '9:16' } = await readJsonSafe<{ aspectRatio?: string }>(
      path.join(dir, '.workbench', 'project.json'),
      {}
    );
    const uid = randomUUID();
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const out = path.join(
      dir,
      '交付',
      (mode === 'movie' ? '粗剪' : '剪辑素材') + '_' + stamp + '_' + uid.slice(0, 6)
    );
    const tmp = path.join(dir, '.workbench', '导出中', uid);
    const work = path.join(tmp, '成品');
    const draft = path.join(tmp, '来源');
    if (this.active) throw Error('已有导出任务在运行。');
    this.active = new AbortController();
    const { signal } = this.active;
    const check = () => {
      if (signal.aborted) throw Error('已停止导出。');
    };
    const srcCache = new Map<string, string>();
    const source = async (n: CanvasFlowNode, extra?: string): Promise<string> => {
      const d = n.data,
        raw =
          extra ||
          d.mediaRel ||
          d.previewVideoUrl ||
          d.previewAudioUrl ||
          d.posterRel ||
          d.previewImageUrl ||
          '';
      if (!raw || raw.startsWith('blob:')) throw Error('素材尚未保存。');
      const cached = srcCache.get(raw);
      if (cached) return cached;
      let file: string;
      if (raw.startsWith('data:')) {
        const m = /^data:image\/(png|jpeg|webp);base64,/i.exec(raw);
        if (!m || raw.length > 50 * 1024 * 1024) throw Error('请选择有效的本机图片。');
        file = path.join(draft, randomUUID() + '.' + m[1]);
        await fs.writeFile(file, Buffer.from(raw.slice(m[0].length), 'base64'));
      } else {
        const rel = raw.startsWith('zy-media:')
          ? path.relative(dir, new URL(raw).searchParams.get('path') || '')
          : raw;
        await this.media.local(project, rel);
        file = assertInsideDir(dir, path.resolve(dir, rel));
      }
      srcCache.set(raw, file);
      return file;
    };
    try {
      await fs.mkdir(work, { recursive: true });
      await fs.mkdir(draft, { recursive: true });
      const activeNodes = nodes.filter((n) => !skipped(n));
      const byId = new Map(activeNodes.map((n) => [n.id, n]));
      const clips: TimelineClipItem[] = input.clips?.length
        ? input.clips
        : activeNodes.filter((n) => n.data.kind === 'video_gen').map(toClip);
      const duration = totalDuration(clips);
      if (
        !Number.isFinite(duration) ||
        clips.some(
          (c) =>
            !Number.isFinite(c.durationSec) ||
            c.durationSec <= 0 ||
            !Number.isFinite(c.startSec ?? 0) ||
            (c.startSec ?? 0) < 0
        )
      )
        throw Error('轨道包含无效的时长，请重新选择片段。');
      const result: DeliveryResult = { dir: out, count: 0, missing: [], duration };
      const index = new Map<string, string>();
      const edits: Array<Record<string, unknown>> = [];
      if (mode === 'movie') {
        if (!input.clips?.length) throw Error('请先在剪辑器加入图片或视频。');
        const rendered: string[] = [];
        const timings = renderDurations(clips);
        const cutSeconds = Number(timings.reduce((a, b) => a + b, 0).toFixed(3));
        const quality = input.outputSize === 1080 ? 1080 : 720;
        for (const [i, c] of clips.entries()) {
          check();
          const n = byId.get(c.sourceNodeId || c.id);
          if (!n) throw Error('找不到「' + c.title + '」的源节点，请移除或替换该片段。');
          if (n.data.receipt) throw Error('请等「' + c.title + '」生成结束。');
          const file = await source(n).catch(() => {
            throw Error('缺少「' + c.title + '」的本地素材。');
          });
          if (!imageExt.test(file) && !videoExt.test(file)) throw Error('「' + c.title + '」没有可用画面。');
          const name = 'shot' + pad(i + 1) + '.mov';
          progress('合成镜头 ' + (i + 1) + ' / ' + clips.length);
          await renderClip(
            file,
            c.startSec || 0,
            timings[i],
            path.join(draft, name),
            aspectRatio,
            !!input.muted,
            signal,
            c.fit,
            quality
          );
          rendered.push("file '" + name + "'", 'duration ' + String(timings[i]));
          result.count++;
        }
        const list = path.join(draft, 'cuts.txt');
        await fs.writeFile(list, rendered.join('\n') + '\n', 'utf8');
        let music: string | undefined;
        if (input.soundtrackId) {
          const track = byId.get(input.soundtrackId);
          if (!track) throw Error('找不到配乐，请重新选择。');
          music = await source(track);
          if (!audioExt.test(music)) throw Error('请选择音频文件作为配乐。');
        }
        check();
        progress('合并画面与声音，核对成片时长');
        const name = '粗剪.mp4';
        result.duration = await joinClips(
          list,
          path.join(work, name),
          music,
          cutSeconds,
          signal,
          gainForSound(input.soundtrackGain)
        );
        result.file = path.join(out, name);
        check();
        progress('准备离线审片单…');
        try {
          result.reviewEmbedded = await createReviewFile(this.assetsDir, work, {
            project,
            clips,
            nodes: activeNodes,
            aspectRatio,
            soundtrackId: input.soundtrackId,
            muted: input.muted,
            soundtrackGain: input.soundtrackGain,
          });
        } catch {
          result.reviewWarning = '审片单未能写入。已保留 MP4，请检查磁盘及软件资源。';
        }
      } else {
        const files = path.join(work, '素材');
        await fs.mkdir(files, { recursive: true });
        const included = new Map<string, string>();
        const assets: Record<string, unknown>[] = [];
        for (const [i, n] of activeNodes.entries()) {
          check();
          const d = n.data;
          if (!(
            d.previewImageUrl ||
            d.previewAudioUrl ||
            d.previewVideoUrl ||
            d.mediaRel ||
            ['asset', 'image_gen', 'video_gen'].includes(d.kind)
          ))
            continue;
          progress('整理素材 ' + (i + 1) + ' / ' + activeNodes.length);
          const takes: string[] = [];
          const all = Array.from(
            new Set([d.mediaRel, ...(d.generatedFiles || []), d.posterRel].filter((x): x is string => !!x))
          );
          for (const [k, take] of (all.length ? all : [undefined]).entries()) {
            const file = await source(n, take).catch(() => null);
            if (!file) {
              result.missing.push(d.title + (k ? ' 备选 ' + (k + 1) : ''));
              continue;
            }
            let rel = included.get(file);
            if (!rel) {
              rel =
                '素材/' +
                pad(i + 1) +
                '_' +
                fileLabel(d.title) +
                (k ? '_备选' + (k + 1) : '') +
                path.extname(file);
              await fs.copyFile(file, path.join(work, rel));
              included.set(file, rel);
              result.count++;
            }
            takes.push(rel);
            if (!index.has(n.id)) index.set(n.id, rel);
          }
          assets.push({
            id: n.id,
            title: d.title,
            type: d.kind,
            stillOnly: !!d.posterRel && !d.previewVideoUrl,
            files: takes,
            prompt: d.prompt,
          });
        }
        for (const rel of [
          '剧本/剧本.md',
          '提示词/分镜.md',
          '提示词/视频提示词.md',
          '提示词/图片提示词.md',
          '提示词/配音音乐提示词.md',
        ]) {
          const from = path.join(dir, rel);
          if (!(await fs.stat(from).catch(() => null))?.isFile()) continue;
          await fs.mkdir(path.dirname(path.join(work, rel)), { recursive: true });
          await fs.copyFile(from, path.join(work, rel));
        }
        let t = 0;
        const lines = [
          ['顺序', '镜头', '时间线起点（秒）', '素材入点（秒）', '时长（秒）', '画面适配', '文件', '提示词'],
        ];
        for (const [i, c] of clips.entries()) {
          const id = c.sourceNodeId || c.id;
          const file = index.get(id) || '';
          if (!file && !result.missing.includes(c.title)) result.missing.push(c.title);
          lines.push([
            String(i + 1),
            c.title,
            t.toFixed(3),
            String(c.startSec || 0),
            String(c.durationSec),
            c.fit === 'cover' ? '裁切铺满' : '完整显示',
            file || '待补',
            byId.get(id)?.data.prompt || '',
          ]);
          t += c.durationSec;
        }
        await atomicWriteText(
          path.join(work, '剪辑清单.csv'),
          '\ufeff' + lines.map((row) => row.map(quote).join(',')).join('\r\n')
        );
        await atomicWriteJson(path.join(work, '素材索引.json'), assets);
        await atomicWriteText(
          path.join(work, '交付说明.txt'),
          [
            project + ' · ' + boardName,
            '',
            '已收集 ' +
              result.count +
              ' 份素材，轨道 ' +
              clips.length +
              ' 段，计划时长 ' +
              duration.toFixed(2) +
              ' 秒。',
            '顺序、入点和时长见剪辑清单。素材索引包含备选版本。',
            ...(activeNodes.some((n) => n.data.posterRel && !n.data.previewVideoUrl)
              ? ['部分镜头使用分镜静帧，视频尚未生成。']
              : []),
            '',
            result.missing.length ? '待补素材\n' + result.missing.join('\n') : '清单所列素材已齐备。',
          ].join('\r\n')
        );
      }
      for (const c of clips) {
        const id = c.sourceNodeId || c.id;
        edits.push({
          source: id,
          title: c.title,
          file: index.get(id),
          start: c.startSec || 0,
          duration: c.durationSec,
          fit: c.fit || 'contain',
        });
      }
      await atomicWriteJson(path.join(work, '时间线.json'), {
        version: 1,
        project,
        boardName,
        aspectRatio,
        outputSize: input.outputSize === 1080 ? 1080 : 720,
        clips: edits,
        missing: result.missing,
        muted: !!input.muted,
        soundtrackGain: gainForSound(input.soundtrackGain),
        soundtrack: index.get(input.soundtrackId || ''),
        soundtrackId: input.soundtrackId || undefined,
      });
      check();
      await fs.mkdir(path.dirname(out), { recursive: true });
      await fs.rename(work, out);
      return result;
    } finally {
      this.active = undefined;
      await fs
        .rm(assertInsideDir(path.join(dir, '.workbench', '导出中'), tmp), { recursive: true, force: true })
        .catch(() => {});
    }
  }
}
