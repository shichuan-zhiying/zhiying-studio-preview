import { validateVideo, isKeyframeMode, localShotPrompt } from '@shared/video-length';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { assertInsideDir, atomicWriteJson, readJsonSafe, withFileLock } from '@main/storage/atomic';
import type { DramaEngineHost } from './drama-engine-host';
import type { ProjectMedia } from './project-media';
import type { MediaConfig, MediaReceipt, MediaRequest, MediaState } from '@shared/production';
import { isProductionNode, mediaModel, receiptFor } from '@shared/production';

type Job = {
  recoverable?: boolean;
  action?: string;
  state: string;
  partial?: boolean;
  error?: string;
  mock?: boolean;
  rel?: string;
  rels?: string[];
  kind?: string;
};
type Table = Record<string, Job>;
type Source = { rel: string };
const imagePattern = /\.(png|jpg|jpeg|webp|bmp|gif|avif)$/i;
const audioPattern = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;
const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex').slice(0, 32);
const idFormat = /^[0-9a-f]{32}$/;
const safeMsg = (msg: string) =>
  String(msg)
    .replace(/(?:Bearer\s+)?[\w-]{24,}/gi, '…')
    .slice(0, 280);
export class MediaTasks {
  constructor(
    private host: DramaEngineHost,
    private media: ProjectMedia
  ) {}
  private async call<T>(route: string, input?: unknown): Promise<T> {
    const ready = await this.host.ensureStarted();
    if (!ready.ready) throw Error('创作引擎尚未就绪，请稍后重试。');
    const response = await fetch(ready.url + '/api/' + route, {
      method: input ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: input ? JSON.stringify(input) : undefined,
      signal: AbortSignal.timeout(30000),
    });
    const result = (await response.json()) as T & { error?: string };
    if (!response.ok || result.error) throw Error(safeMsg(result.error || '服务暂时不可用'));
    return result;
  }
  async config(): Promise<MediaConfig> {
    const v = await this.call<{
      mock: boolean;
      hasOpenAIKey: boolean;
      hasArkKey: boolean;
      imageModels?: string[];
      imageModel: string;
      video: { model: string };
    }>('info');
    return {
      image: v.hasOpenAIKey || v.mock,
      video: v.hasArkKey || v.mock,
      imageModels: v.imageModels,
      imageModel: v.imageModel,
      videoModel: v.video.model,
      mock: v.mock,
    };
  }
  private async ref(name: string, dir: string, raw: string, audio = false): Promise<Source> {
    let rel = raw;
    if (raw.startsWith('data:')) {
      if (audio || raw.length > 30 * 1024 * 1024) throw Error('请通过导入素材添加参考文件。');
      const header = /^data:image\/(png|jpeg|webp);base64,/i.exec(raw);
      if (!header) throw Error('请使用 PNG、JPG 或 WebP 参考图。');
      const data = Buffer.from(raw.slice(header[0].length), 'base64');
      if (!data.length || data.length > 20 * 1024 * 1024) throw Error('参考图为空或超过 20 MB。');
      rel = '素材/画布导入/' + hash(data) + '.' + header[1].toLowerCase();
      const file = assertInsideDir(dir, path.join(dir, rel));
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, data, { flag: 'wx' }).catch((e) => {
        if (e.code !== 'EEXIST') throw e;
      });
    } else if (raw.startsWith('zy-media:')) {
      const url = new URL(raw);
      rel = path.relative(dir, assertInsideDir(dir, url.searchParams.get('path') || ''));
    } else if (/^(?:[a-z]+:|\/|\\)/i.test(raw)) throw Error('请把参考素材导入当前项目。');
    rel = rel.replace(/\\/g, '/');
    if (!(audio ? audioPattern : imagePattern).test(rel)) throw Error('参考文件格式不匹配，请重新导入。');
    await this.media.local(name, rel).catch(() => {
      throw Error('找不到参考文件，请重新导入后再生成。');
    });
    return { rel };
  }
  private base(name: string) {
    return 'projects/' + encodeURIComponent(name) + '/';
  }
  async submit(q: MediaRequest): Promise<MediaReceipt> {
    const { project, board, node, upstream, id } = q;
    if (q.confirmed !== true || !idFormat.test(id) || !isProductionNode(node) || node.data.detached)
      throw Error('请确认要生成的镜头和费用。');
    const dir = await this.media.projectDir(project);
    const slot = path.join(dir, '.workbench', '媒体任务', hash(JSON.stringify([board, node.id])) + '.json');
    return withFileLock(slot + '.submit', async () => {
      const previous = await readJsonSafe<MediaReceipt | null>(slot, null);
      if (previous) {
        if (previous.id === id) return previous;
        const last = await this.status(project, previous);
        if (last.state === 'running' || last.state === 'queued')
          throw Error('此节点已有生成任务，稍后可查看结果。');
      }
      const cfg = await this.config(),
        d = node.data,
        r = receiptFor(node, id);
      const video = r.type === 'video';
      if (!(video ? cfg.video : cfg.image))
        throw Error('请先在设置中连接' + (video ? '视频' : '生图') + '服务。');
      if (!q.model || q.model !== mediaModel(node, cfg)) throw Error('模型已变更，请重新确认。');
      const images: Source[] = [],
        audios: Source[] = [];
      const aliases = new Map<number, number>();
      const manual = new Set<number>();
      const texts: string[] = [];
      const add = async (s: string, isAudio = false) => {
        const ref = await this.ref(project, dir, s, isAudio);
        const refs = isAudio ? audios : images;
        if (!refs.some((i) => i.rel === ref.rel)) refs.push(ref);
        return refs.findIndex((i) => i.rel === ref.rel) + 1;
      };
      for (const n of upstream) {
        const x = n.data;
        if (x.kind === 'audio_voice' && x.previewAudioUrl) {
          if (!video) throw Error('生图节点不支持音频连线。');
          await add(x.mediaRel || x.previewAudioUrl, true);
        } else if (['image_gen', 'asset', 'media', 'director_3d'].includes(x.kind) || x.previewImageUrl) {
          if (!x.previewImageUrl && !x.mediaRel) throw Error('请先完成参考图「' + x.title + '」。');
          const index = await add(x.previewImageUrl || x.mediaRel!);
          const key = /^sync_img_(\d+)$/.exec(n.id);
          if (key) aliases.set(Number(key[1]), index);
          else manual.add(index);
        } else if (x.previewVideoUrl) throw Error('请先从视频截取参考帧后再连接。');
        else if (x.previewText || x.prompt) texts.push(x.title + ' · ' + (x.previewText || x.prompt));
      }
      for (const x of d.refImages || []) manual.add(await add(x));
      for (const id of d.docRefs || [])
        if (!aliases.has(id) && !manual.has(id))
          throw Error('文档引用的 @图片' + id + ' 未连接，请先补齐参考素材。');
      if (images.length > 16) throw Error('单次最多可传 16 张参考图。');
      const own = String(d.prompt || '').trim();
      if (!own && !texts.length) throw Error('请先写镜头提示词或连接上游文字节点。');
      const prompt = [
        [d.sharedPrompt, video ? localShotPrompt(own) : own]
          .filter(Boolean)
          .join('\n')
          .replace(/@图片(\d+)/g, (_, s) => {
            const n = aliases.get(Number(s)) || (manual.has(Number(s)) ? Number(s) : 0);
            if (!n) throw Error('请连接 @图片' + s + ' 对应的素材。');
            return '图片' + n;
          }),
        ...texts,
        d.threeViewLock ? '保持同一主体，输出正面、侧面和背面三视图。' : '',
        ...[
          d.stylePreset,
          d.colorPreset,
          d.movePreset,
          d.cameraPreset,
          d.lightingPreset,
          d.compositionPreset,
          d.rhythmPreset,
          d.mokeCat,
        ].filter((value) => value && value !== '不限'),
        d.negativePrompt ? '避免出现 ' + d.negativePrompt : '',
      ]
        .filter(Boolean)
        .join('\n');
      const count = r.count,
        ratio = d.aspectRatio || '16:9';
      const endpoint = this.base(project);
      let route = 'canvas-image',
        body: object;
      if (video) {
        const duration = validateVideo(d, q.model);
        if (!['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'].includes(ratio))
          throw Error('当前视频服务不支持此比例，请重新选择。');
        if (['vid_edit', 'vid_extend'].includes(d.videoMode || ''))
          throw Error('当前视频服务支持文字、参考图和首尾帧。请先选择其中一种模式。');
        const mode =
          d.videoMode === 'text2vid'
            ? 't2v'
            : d.videoMode === 'first_last'
              ? 'firstlast'
              : d.videoMode === 'img2vid'
                ? 'first'
                : 'omni';
        if (
          (mode === 'firstlast' && images.length !== 2) ||
          (mode === 'first' && images.length !== 1) ||
          (mode === 't2v' && images.length > 0)
        )
          throw Error('当前参考图数量与生成模式不符。请检查图片连线或选择全能参考。');
        if (audios.length && mode !== 'omni') throw Error('带声音参考时请选择全能参考模式。');
        const resolution = d.clarity?.toLowerCase() || '720p';
        if (!['480p', '720p', '1080p', '4k'].includes(resolution))
          throw Error('请选择视频服务支持的分辨率。');
        const payload = {
          id,
          title: d.title,
          prompt,
          images,
          audios,
          duration,
          ratio: isKeyframeMode(d) ? 'adaptive' : ratio,
          resolution,
          count,
          model: q.model,
          mode,
          generateAudio: d.generateAudio !== false,
        };
        route = 'video-gen';
        body = { nodes: [payload], params: { ['node:' + id]: { noVoice: true } }, confirm: true };
      } else {
        const [w, h] = ratio.split(':').map(Number);
        body = {
          id,
          prompt,
          refs: images,
          quality: d.clarity === '4K' ? 'high' : d.clarity === '1080P' ? 'low' : 'medium',
          size: w === h ? '方形' : w < h ? '竖版' : '横版',
          count,
          model: q.model,
          confirm: true,
        };
      }
      // Commit the receipt before crossing the network boundary. Never auto-repeat a submission.
      await atomicWriteJson(slot, r);
      try {
        await this.call(endpoint + route, body);
      } catch (e) {
        if (e instanceof Error && e.name !== 'TimeoutError' && e.name !== 'TypeError') throw e;
        throw Error('暂未收到提交回执。请先刷新任务状态，避免重复计费。');
      }
      return r;
    });
  }
  async recover(project: string, r: MediaReceipt): Promise<number> {
    if (
      !r ||
      r.type !== 'video' ||
      !idFormat.test(r.id) ||
      !Number.isInteger(r.count) ||
      r.count < 1 ||
      r.count > 4
    )
      throw Error('原视频任务记录无效。');
    await this.media.projectDir(project);
    const keys = Array.from({ length: r.count }, (_, i) => 'node:' + r.id + (i ? '~' + (i + 1) : ''));
    const result = await this.call<{ count: number }>(this.base(project) + 'video-recover', { keys });
    if (!Number.isInteger(result.count) || result.count < 1 || result.count > keys.length)
      throw Error('请刷新查看原任务。');
    return result.count;
  }
  async status(project: string, r: MediaReceipt): Promise<MediaState> {
    if (!idFormat.test(r.id) || !Number.isInteger(r.count) || r.count < 1 || r.count > 4)
      throw Error('任务记录无效。');
    await this.media.projectDir(project);
    const table = await this.call<Table>(this.base(project) + 'videos');
    const isImage = r.type === 'image';
    const jobs = isImage
      ? [table['img:' + r.id]]
      : Array.from({ length: r.count }, (_, i) => table['node:' + r.id + (i ? '~' + (i + 1) : '')]);
    if (jobs.some((j) => !j)) {
      if (Date.now() - r.startedAt < 35000) return { state: 'queued', message: '正在核对提交记录' };
      return { state: 'error', message: '未找到提交记录，请先核对服务商账单。' };
    }
    const done = jobs.filter((j) => j.state === '完成');
    const recoverable = !isImage && jobs.some((j) => j.state === '失败' && j.recoverable === true);
    if (jobs.some((j) => j.state === '生成中'))
      return {
        state: 'running',
        message: jobs.some((j) => j.action === 'downloading')
          ? '正在下载并检查视频'
          : jobs.some((j) => j.action === 'recovering')
            ? '正在取回原任务'
            : jobs.length > 1
              ? '生成中 · 已完成 ' + done.length + '/' + jobs.length
              : '服务商处理中',
      };
    if (jobs.some((j) => j.state === '排队中')) return { state: 'queued', message: '等待服务商处理' };
    const failed = jobs.find((j) => j.state !== '完成');
    if (failed && !done.length)
      return {
        state: 'error',
        ...(recoverable ? { recoverable: true } : {}),
        message: safeMsg(failed.error || '上次任务已中断，未自动重试。'),
      };
    if (jobs.some((j) => j.mock)) return { state: 'mock', message: '离线测试已结束，没有实际出片。' };
    const partial = !!failed || done.some((j) => j.partial);
    const rels = done.flatMap((j) => (j.rels?.length ? j.rels : j.rel ? [j.rel] : []));
    if (
      !rels.length ||
      rels.length > r.count ||
      (!partial && rels.length !== r.count) ||
      new Set(rels).size !== rels.length ||
      !rels.every((s) => (isImage ? imagePattern : /\.mp4$/i).test(s))
    )
      return { state: 'error', message: '输出文件数量或格式有误，请检查项目文件夹。' };
    const files = await Promise.all(rels.map((x) => this.media.local(project, x))).catch(() => null);
    if (!files)
      return {
        state: 'error',
        message: '服务已返回，但本机缺少输出文件。请核对项目文件和服务记录，必要时再生成。',
      };
    if (partial) {
      const reason = safeMsg((failed || done.find((j) => j.partial))?.error || '部分任务未完成。');
      return {
        state: 'done',
        partial: true,
        ...(recoverable ? { recoverable: true } : {}),
        message: '已保存 ' + files.length + ' / ' + r.count + ' 份，未重提失败项。' + reason,
        files,
      };
    }
    return { state: 'done', message: '已保存 ' + files.length + ' 份素材', files };
  }
}
