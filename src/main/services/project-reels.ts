import fs from 'node:fs/promises';
import path from 'node:path';
import {readReelPlan} from './reel-plan';
import { createHash } from 'node:crypto';
import { BRAND } from '@shared/brand';
import type { CanvasBoardTab, CanvasDocument, CanvasFlowNode, TimelineClipItem } from '@shared/canvas-types';
import type { ProjectReel, ProjectReelOptions } from '@shared/types';
import { assertInsideDir, sanitizeSegmentName } from '@main/storage/atomic';

const FRAME_LIMIT = 8;
const DETAIL_LIMIT = 60;
const MAX_ENTRIES = 384;
const JSON_LIMIT = 4 * 1024 * 1024;
const imageExt = /\.(png|webp|jpe?g|gif|bmp|avif)$/i;
const garbage =
  /(?:^|[\/_\s.-])(?:icon|logo|thumbs?|thumbnails?|favicon|mask|watermark|sprite)(?:[\/_\s.-]|\d|$)|图标|缩略图|二维码|水印|遮罩|验收报告/i;
const shotName = /首帧|关键帧|分镜|镜头|(?:^|[\/_. -])(?:shot|frame)[_ .-]*\d/i;
const collate = new Intl.Collator('zh-CN', { numeric: true });
type Source = { files: unknown[]; label?: string; nodeId?: string };
type ImageEntry = { n?: number; name?: string; rel?: string };
type State = { previews?: Record<string, ImageEntry>; images?: { items?: Record<string, ImageEntry> } };

const empty = (name: string): ProjectReel => ({
  name,
  frames: [],
  frameLabels: [],
  frameNodeIds: [],
  shotCount: 0,
});

// Inspect only bounded headers. Decoding full images on the Electron main thread
// would pause input while switching projects.
function dimensions(b: Buffer): [number, number] | undefined {
  if (b.length < 26) return;
  if (
    b.length > 33 &&
    b.readUInt32BE(0) === 0x89504e47 &&
    b.readUInt32BE(4) === 0x0d0a1a0a &&
    b.readUInt32BE(8) === 13 &&
    b.toString('latin1', 12, 16) === 'IHDR'
  )
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (['GIF87a', 'GIF89a'].includes(b.toString('latin1', 0, 6)))
    return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.toString('latin1', 0, 2) === 'BM') return [b.readUInt32LE(18), Math.abs(b.readInt32LE(22))];
  if (b.length >= 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    switch (b.toString('latin1', 12, 16)) {
      case 'VP8X':
        return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
      case 'VP8 ':
        return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
      case 'VP8L': {
        const sizes = b.readUInt32LE(21);
        return [(sizes & 0x3fff) + 1, ((sizes >>> 14) & 0x3fff) + 1];
      }
    }
  }
  if (b.toString('latin1', 4, 8) === 'ftyp') {
    const at = b.indexOf('ispe');
    if (at > 0 && at + 16 <= b.length) return [b.readUInt32BE(at + 8), b.readUInt32BE(at + 12)];
  }
  if (b.readUInt16BE(0) !== 0xffd8) return;
  for (let i = 2; i + 8 < b.length && b[i] === 0xff;) {
    while (b[i] === 0xff) i++;
    if (i + 7 >= b.length) return;
    const marker = b[i++];
    if (marker === 0xda || marker === 0xd9) return;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [b.readUInt16BE(i + 5), b.readUInt16BE(i + 3)];
    const skip = b.readUInt16BE(i);
    if (skip < 2) return;
    i += skip;
  }
}

// Verify every directory once, including junctions. Never follow a file link or
// read a metadata file via a project's external folder.
class ProjectFiles {
  private dirs = new Map<string, Promise<boolean>>();
  private seen = new Set<string>();
  private prints = new Set<string>();
  private probes = 0;
  private entries = 0;

  private readonly root: string;
  readonly limit: number;
  readonly probeBudget: number;
  constructor(root: string, limit: number) {
    this.root = root;
    this.limit = limit;
    this.probeBudget = Math.max(48, limit * 3);
  }
  directory(dir: string): Promise<boolean> {
    const hit = this.dirs.get(dir);
    if (hit) return hit;
    const check = (async () => {
      if (dir !== this.root && (dir === path.dirname(dir) || !(await this.directory(path.dirname(dir)))))
        return false;
      return (await fs.lstat(dir)).isDirectory();
    })().catch(() => false);
    this.dirs.set(dir, check);
    return check;
  }
  private async open(file: string, maxBytes: number) {
    if (!(await this.directory(path.dirname(file)))) return;
    const stat = await fs.lstat(file);
    if (!stat.isFile() || !stat.size || stat.size > maxBytes) return;
    const h = await fs.open(file, 'r');
    return { h, size: stat.size };
  }
  async readText(rel:string) {
    try {
      const file=await this.open(path.join(this.root,rel),1024*1024);
      if(!file)return '';
      try{return (await file.h.readFile('utf8')).replace(/^\uFEFF/,'')}finally{await file.h.close()}
    }catch{return ''}
  }
  async json<T>(rel: string): Promise<T | undefined> {
    try {
      const f = await this.open(path.join(this.root, rel), JSON_LIMIT);
      if (!f) return;
      try {
        return JSON.parse((await f.h.readFile('utf8')).replace(/^\uFEFF/, '')) as T;
      } finally {
        await f.h.close();
      }
    } catch {
      return;
    }
  }
  async list(rel: string): Promise<string[]> {
    const dir = path.join(this.root, rel);
    if (this.entries >= MAX_ENTRIES || !(await this.directory(dir))) return [];
    const result: string[] = [];
    try {
      const entries = await fs.opendir(dir);
      for await (const e of entries) {
        this.entries++;
        if (e.isFile() && !e.name.startsWith('.') && imageExt.test(e.name)) result.push(rel + '/' + e.name);
        if (this.entries >= MAX_ENTRIES) break;
      }
    } catch {
      /* A folder may be renamed while its tile is onscreen. */
    }
    return result.sort(collate.compare);
  }
  private resolve(input: unknown) {
    if (typeof input !== 'string' || !input || input.length > 4096) return;
    let text = input;
    if (text.startsWith(BRAND.mediaProtocol + '://local?')) {
      const u = new URL(text);
      text = u.searchParams.get('path') || '';
    }
    if (!imageExt.test(text) || /^[\\/]{2}|[\x00-\x1f<>|?*"]/.test(text)) return;
    if (text.split(/[\\/]/).includes('..')) return;
    if (!path.isAbsolute(text) && (path.win32.isAbsolute(text) || text.includes(':'))) return;
    const file = assertInsideDir(this.root, path.resolve(this.root, text.replace(/\\/g, path.sep)));
    const rel = path.relative(this.root, file).replace(/\\/g, '/');
    if (!rel || rel.includes(':') || rel.split('/').some((x) => x.startsWith('.')) || garbage.test(rel))
      return;
    return path.join(this.root, rel);
  }
  async preview(input: unknown) {
    try {
      if (this.probes >= this.probeBudget) return;
      const file = this.resolve(input);
      if (!file || this.seen.has(file)) return;
      this.seen.add(file);
      this.probes++;
      const f = await this.open(file, 64 * 1024 * 1024);
      if (!f) return;
      try {
        const prefix = Buffer.allocUnsafe(Math.min(f.size, 32 * 1024));
        const { bytesRead } = await f.h.read(prefix, 0, prefix.length, 0);
        const header = prefix.subarray(0, bytesRead);
        const sz = dimensions(header);
        if (!sz) return;
        const [w, h] = sz;
        if (
          Math.min(w, h) < 100 ||
          Math.max(w, h) < 180 ||
          w * h > 64_000_000 ||
          Math.max(w, h) > Math.min(w, h) * 5
        )
          return;
        // Duplicate files can be stored in both the image library and the edit.
        const digest = createHash('sha256').update(String(f.size)).update(header);
        if (f.size > header.length) {
          const end = Buffer.allocUnsafe(2048);
          const tail = await f.h.read(end, 0, end.length, f.size - end.length);
          digest.update(end.subarray(0, tail.bytesRead));
        }
        const key = digest.digest('hex');
        if (this.prints.has(key)) return;
        this.prints.add(key);
        return BRAND.mediaProtocol + '://local?path=' + encodeURIComponent(file);
      } finally {
        await f.h.close();
      }
    } catch {
      return;
    }
  }
}

function orderedBoards(doc: CanvasDocument | undefined) {
  const tabs = Array.isArray(doc?.boards) ? doc.boards.filter((b) => Array.isArray(b?.nodes)) : [];
  const active = tabs.find((b) => b.id === doc?.activeBoardId);
  if (active) tabs.unshift(...tabs.splice(tabs.indexOf(active), 1));
  if (!tabs.some((tab) => tab.nodes.length) && Array.isArray(doc?.nodes))
    tabs.push({ id: '', name: '', nodes: doc.nodes, edges: doc.edges || [] });
  return tabs;
}
function labelFor(title: unknown, n: number) {
  const t = typeof title === 'string' ? title.trim().replace(/\s+/g, ' ').slice(0, 65) : '';
  if (
    !t ||
    /^(?:(?:视频|分镜|镜头|预演|片段|素材|第|shot|clip)\s*)*[\d零一二三四五六七八九十]+(?:\s*[组镜段])?(?:\s*[（(].*?[）)])?$/i.test(
      t
    )
  )
    return '第 ' + n + ' 镜';
  return /^(?:\d+\s*[·.、|：:-]|(?:镜头|分镜|第|shot|clip)\s*\d+)/i.test(t)
    ? t
    : String(n).padStart(2, '0') + ' · ' + t;
}
function nodeSource(
  node: CanvasFlowNode | undefined,
  i: number,
  item?: TimelineClipItem,
  linked?: CanvasFlowNode
): Source {
  const d = node?.data;
  return {
    files: [
      d?.posterRel,
      item?.thumb,
      d?.previewImageUrl,
      d?.mediaRel,
      linked?.data.mediaRel,
      linked?.data.previewImageUrl,
    ],
    label: labelFor(item?.title || d?.title, i + 1),
    nodeId: d?.kind === 'video_gen' ? node?.id : '',
  };
}
function timeline(tabs: CanvasBoardTab[], reel: ProjectReel): Source[] {
  let videos: CanvasFlowNode[] = [];
  let clips: TimelineClipItem[] = [];
  let nodes: CanvasFlowNode[] = [];
  let edges: CanvasBoardTab['edges'] = [];
  for (const tab of tabs) {
    const current = tab.nodes.filter((n) => n?.data && typeof n.id === 'string' && !n.data.detached);
    const editor = current.find(
      (n) =>
        n.data.kind === 'editor' &&
        Array.isArray(n.data.timelineClips) &&
        n.data.timelineClips.some((c) => c?.id || c?.sourceNodeId || c?.thumb)
    );
    if (editor) {
      clips = editor.data.timelineClips!.filter((c) => c && (c.id || c.sourceNodeId || c.thumb));
      nodes = current;
      edges = tab.edges;
      break;
    }
    if (!videos.length) {
      videos = current.filter((n) => n.data.kind === 'video_gen');
      nodes = current;
      edges = tab.edges;
    }
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const linked = new Map<string, CanvasFlowNode>();
  for (const edge of Array.isArray(edges) ? edges : []) {
    const from = byId.get(edge?.source),
      to = byId.get(edge?.target);
    if (!from || !to || linked.has(to.id) || to.data.kind !== 'video_gen') continue;
    if (!['image_gen', 'asset', 'media'].includes(from.data.kind)) continue;
    // A character sheet or a style reference is not necessarily a shot.
    if (
      to.data.videoMode === 'img2vid' ||
      to.data.videoMode === 'first_last' ||
      shotName.test(from.data.title)
    )
      linked.set(to.id, from);
  }
  if (!clips.length && videos.every((n) => /^sync_vid_\d+$/.test(n.id)))
    videos.sort((a, b) => collate.compare(a.id, b.id));
  const sources = clips.length
    ? clips.map((c, i) => {
        const id = c.sourceNodeId || c.id;
        return nodeSource(byId.get(id), i, c, linked.get(id));
      })
    : videos.map((v, i) => nodeSource(v, i, undefined, linked.get(v.id)));
  const lengths = clips.length ? clips.map((c) => c.durationSec) : videos.map((n) => n.data.durationSec);
  reel.shotCount = sources.length;
  if (
    lengths.length &&
    lengths.every((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
  ) {
    const total = lengths.reduce((a, b) => a + b, 0);
    if (Number.isFinite(total)) reel.durationSec = Math.round(total * 1000) / 1000;
  }
  return sources;
}
function sample<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  if (count <= 1) return items.slice(0, count);
  return Array.from({ length: count }, (_, i) => items[Math.round((i * (items.length - 1)) / (count - 1))]);
}
// First try an even spread including the first and last shot. Missing files,
// duplicate takes and split clips can be filled from the rest of the sequence.
async function addFrames(files: ProjectFiles, reel: ProjectReel, sources: Source[], limit = files.limit) {
  const available = limit - reel.frames.length;
  if (available <= 0 || !sources.length) return;
  const order = sources.map((_, i) => i);
  const picks = new Map<number, string>();
  const known = new Set<number>();
  for (const count of [available, files.probeBudget]) {
    for (const i of sample(order, count)) {
      if (picks.size >= available) break;
      if (known.has(i)) continue;
      known.add(i);
      for (const source of sources[i].files) {
        const url = await files.preview(source);
        if (url) {
          picks.set(i, url);
          break;
        }
      }
    }
  }
  for (const i of [...picks.keys()].sort((a, b) => a - b)) {
    reel.frames.push(picks.get(i)!);
    reel.frameLabels!.push(sources[i].label || '预览图 ' + reel.frames.length);
    reel.frameNodeIds!.push(sources[i].nodeId || '');
  }
}
function fromFiles(paths: string[]): Source[] {
  return [...new Set(paths)]
    .filter((p) => typeof p === 'string' && imageExt.test(p) && !garbage.test(p))
    .map((file) => ({ files: [file] }));
}
function shotIndex(s: string) {
  const m = path.basename(s).match(/(?:镜头|分镜|shot|frame)\s*[_-]?(\d+)/i);
  return m ? Number(m[1]) : undefined;
}
async function oneProject(root: string, name: string, limit: number) {
  const reel = empty(name);
  if (!name || name.startsWith('.') || name === '_系列' || sanitizeSegmentName(name) !== name) return reel;
  const folder = assertInsideDir(root, path.join(root, name));
  const files = new ProjectFiles(folder, limit);
  if (!(await files.directory(path.join(folder, '.workbench')))) return reel;
  const doc =
    (await files.json<CanvasDocument>('.workbench/canvas.json')) ||
    (await files.json<CanvasDocument>('.workbench/画布.json'));
  const boards = orderedBoards(doc);
  const sequence = timeline(boards, reel);
  const [boardText,videoText]=await Promise.all([files.readText('提示词/分镜.md'),files.readText('提示词/视频提示词.md')]);
  const {plan,lookup}=readReelPlan(boardText,videoText,boards);
  if(plan)reel.plan=plan;
  await addFrames(files, reel, sequence);
  if (reel.frames.length && reel.frames.length === Math.min(limit, sequence.length)) return reel;

  // Older projects can have finished artwork before their first canvas sync.
  const manifest = await files.json<ImageEntry[]>('图片/清单.json');
  const st = await files.json<State>('.workbench/状态.json');
  const assets =
    Array.isArray(manifest) && manifest.length ? manifest : Object.values(st?.images?.items || {});
  const ordered = assets
    .filter((a): a is ImageEntry & { rel: string } => typeof a?.rel === 'string')
    .sort((a, b) => (a.n || 0) - (b.n || 0));
  const raw = await files.list('图片/分镜首帧');
  const inOrder = raw.filter((f) => !garbage.test(f)).map(shotIndex);
  const inferred = inOrder.length < MAX_ENTRIES && inOrder.every(Boolean) ? new Set(inOrder).size : 0;
  const main = await files.list('图片');
  const boardsOnly = [
    ...raw,
    ...ordered.filter((a) => shotName.test(a.rel) || shotName.test(a.name || '')).map((a) => a.rel),
    ...main.filter((r) => shotName.test(r)),
    ...Object.values(st?.previews || {}).flatMap((a) => (typeof a?.rel === 'string' ? [a.rel] : [])),
  ];
  if (!boardsOnly.length) boardsOnly.push(...(await files.list('图片/预览')));
  const frameFiles = fromFiles(boardsOnly);
  for (const row of frameFiles) {
    const index = shotIndex(row.files[0] as string);
    if (index) {
      const caption=path.parse(row.files[0] as string).name.match(/(?:画面参考|分镜参考|首帧)[_ ]*[·_-][_ ]*([^/\\]{1,35})$/)?.[1]?.replace(/_/g,' ');
      row.label=caption?'分镜 '+index+' · '+caption:'第 '+index+' 镜';
      row.nodeId=lookup.get(index);
    }
  }
  await addFrames(files, reel, frameFiles, Math.min(limit, sequence.length || limit));
  if (reel.frames.length) {
    if (!reel.shotCount && inferred) reel.shotCount = inferred;
    return reel;
  }

  const nodes = boards.flatMap((b) => b.nodes.filter((n) => n?.data && !n.data.detached));
  const generated = nodes.filter((n) => n.data.kind === 'image_gen');
  const extras = nodes.filter((n) => ['asset', 'media', 'director_3d', 'grid_deduce'].includes(n.data.kind));
  const asArt = (n: CanvasFlowNode): Source => ({ files: [n.data.mediaRel, n.data.previewImageUrl] });
  await addFrames(files, reel, generated.map(asArt));
  await addFrames(files, reel, fromFiles(ordered.map((a) => a.rel)));
  await addFrames(files, reel, fromFiles(main.filter((s) => /^图片\/图片\s*\d+/.test(s))));
  const promoted = (s: string) => /封面|主视觉|海报|(?:^|[\s_/-])(?:cover|poster)\b/i.test(s);
  await addFrames(files, reel, fromFiles(main.filter(promoted)));
  await addFrames(
    files,
    reel,
    extras
      .sort((a, b) => Number(b.data.assetRole === 'scene') - Number(a.data.assetRole === 'scene'))
      .map(asArt)
  );
  if (reel.frames.length < limit) await addFrames(files, reel, fromFiles(await files.list('图片/场景')));
  await addFrames(files, reel, fromFiles(main));
  for (const sub of ['图片/角色', '图片/其他', '图片/道具', '素材/画布导入']) {
    if (reel.frames.length >= limit) break;
    await addFrames(files, reel, fromFiles(await files.list(sub)));
  }
  return reel;
}

/** Reads only named projects, never creates or migrates any workspace on disk. */
export async function projectReels(
  projectsDir: string,
  names: string[],
  options?: ProjectReelOptions
): Promise<ProjectReel[]> {
  if (!Array.isArray(names) || names.some((name) => typeof name !== 'string'))
    throw Error('项目列表格式不正确。');
  if (!names.length) return [];
  const limit = names.length === 1 && options?.detail === true ? DETAIL_LIMIT : FRAME_LIMIT;
  const todo = [...new Set(names)];
  const results = new Map<string, ProjectReel>();
  let cursor = 0;
  async function worker() {
    while (cursor < todo.length) {
      const name = todo[cursor++];
      const row = await oneProject(projectsDir, name, limit).catch(() => empty(name));
      results.set(name, row);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, worker));
  return names.map((name) => results.get(name)!);
}
