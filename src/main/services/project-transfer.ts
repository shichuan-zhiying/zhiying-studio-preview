import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { ProjectMeta } from '@shared/types';
import { mediaPattern } from './project-media';

type Json = Record<string, unknown>;
const object = (x: unknown): x is Json => !!x && typeof x === 'object' && !Array.isArray(x);
const strings = (x: unknown) => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
const text = (x: unknown) => (typeof x === 'string' && x.trim() ? x : undefined);
const slash = (p: string) => p.replace(/\\/g, '/');
const active = (x: unknown) =>
  typeof x === 'string' &&
  /^(?:running|queued|pending|submitting|processing|generating|排队中|提交中|生成中|生图中|验收中)$/i.test(x);
const busy = () => new Error('项目还有生成任务，请等任务结束或停止后再重命名。');

interface MoveInfo {
  source: string;
  realSource: string;
  target: string;
  mode: 'rename' | 'copy' | 'import' | 'handoff';
  sidecars?: string[];
  schema: number;
}

const nodeLinks = /^(?:preview(?:Image|Video|Audio)Url|thumb|refImages)$/i;
const relativeField = /(?:Rel|Rels|RelPath|generatedFiles|lastFrame)$/i;
const pathField =
  /(?:paths?|dirs?|root|urls?|files?|attachments?|refs?|reusedFrom|src|sources?|posters?|video|audio|image|thumb|thumbnail|refImages|cover)$/i;
const ephemeral = [
  'receipt',
  'recoveryReceipt',
  'taskId',
  'providerTaskId',
  'remoteTaskId',
  'jobId',
  'requestId',
  'queueMessage',
  'generatingStartedAt',
  'progressPercent',
];

/**
 * Only transform structured fields. A line of dialogue, prompt or draft that happens
 * to contain the original name or an absolute path is still the author's writing.
 * No file referenced by a JSON value is ever opened here.
 */
function relocation(info: MoveInfo, saved: Json, projectId: string) {
  const roots = [...new Set([info.source, info.realSource, text(saved.dirPath), text(saved.projectDir)])]
    .filter((v): v is string => !!v)
    .map((p) => slash(p).replace(/\/+$/, ''))
    .filter((p) => p && !/^[a-z]:$/i.test(p));
  const equal = (a: string, b: string) =>
    process.platform === 'win32' || /^[a-z]:\//i.test(b) ? a.toLowerCase() === b.toLowerCase() : a === b;
  const names = [text(saved.name), path.basename(info.source)].filter((s): s is string => !!s);
  const to = path.basename(info.target);
  function localRelative(value: string, media: boolean): string | undefined {
    const s = slash(value);
    for (const root of roots) {
      if (!equal(s.slice(0, root.length), root) || (s.length !== root.length && s[root.length] !== '/'))
        continue;
      const rest = s.slice(root.length).replace(/^\/+/, '');
      if (!rest.split('/').includes('..') && !rest.includes(':')) return rest;
    }
    // Older exports already moved between disks can carry the previous absolute
    // preview path. Only recover recognized in-project media folders.
    if (media && !s.split('/').includes('..')) {
      const m = s.match(/\/((?:图片|素材|视频|画布|音频|配乐|配音|声线|声音|音效|资产|参考|交付)\/[^:]+)$/);
      if (m) return m[1];
    }
  }
  const portable = info.mode === 'handoff';
  const authored =
    /^(?:title|name|label|prompt|systemPrompt|negativePrompt|sharedPrompt|text|content|previewText|note|comment|quote|overall|description|message|script|body|markdown|draft)$/i;
  const credential = (key: string) =>
    /(?:apiKeys?|accessKeys?|clientSecret|secrets?|privateKeys?|password|passphrase|authorization|cookies?|tokens?|credentials?|vault|keychain|sessions?|sessionId|threadId|conversationId|receipt|taskId|jobId|requestId|baseUrl|endpoint|providerConfig|providerId|accountId|authHeaders?)$/i.test(
      key.replace(/[-_]/g, '')
    );
  const mediaLink = (relative: string) =>
    'zy-media://local?path=' + encodeURIComponent(path.join(info.target, relative));
  function valueFor(key: string, value: string, canvas: boolean) {
    if (key === 'projectName' && names.includes(value)) return to;
    if (key === 'projectId' && value === saved.id) return projectId;
    const relative = relativeField.test(key);
    const field = relative || pathField.test(key);
    if (!value || (!field && (!portable || authored.test(key)))) return value;
    if (/^data:/i.test(value)) return value;
    if (value.length > 32768) return portable && field ? undefined : value;
    const preview = canvas && nodeLinks.test(key);
    const media = canvas && (preview || relative);
    const zy = /^zy-media:/i.test(value),
      file = /^file:/i.test(value);
    let raw = value;
    if (zy || file) {
      try {
        raw = zy ? new URL(value).searchParams.get('path') || '' : fileURLToPath(value);
      } catch {
        return portable ? undefined : value;
      }
    }
    if (!path.isAbsolute(raw) && !path.win32.isAbsolute(raw)) {
      if (/^[a-z][\w+.-]*:/i.test(raw)) {
        const external = field || /^(?:[a-z][\w+.-]*:\/\/|blob:|mailto:)/i.test(raw);
        return portable && external ? undefined : value;
      }
      const clean = slash(raw);
      if (!raw || clean.split('/').includes('..')) return portable && field ? undefined : value;
      if (portable) return field ? clean : value;
      // Restore local links when a portable directory is brought back on another machine.
      if (key === 'refDirs') return path.join(info.target, clean);
      if (preview && mediaPattern.test(clean)) return mediaLink(clean);
      return media && relative ? clean : value;
    }
    const rel = localRelative(raw, media && !portable);
    if (portable) return rel || undefined;
    if (rel === undefined) return value;
    const destination = path.join(info.target, rel);
    if (relative) return rel;
    if (preview || zy) return mediaLink(rel);
    if (file) return pathToFileURL(destination).href;
    return destination;
  }
  return function rewrite(data: unknown, canvas = false) {
    let changed = false;
    function visit(value: unknown, field: string): unknown {
      if (typeof value === 'string') {
        const result = valueFor(field, value, canvas);
        if (result !== value) changed = true;
        return result;
      }
      if (Array.isArray(value)) {
        let write = 0;
        for (const item of value) {
          const next = visit(item, field);
          if (next !== undefined) value[write++] = next;
        }
        value.length = write;
      } else if (object(value)) {
        for (const key of Object.keys(value)) {
          const next = portable && credential(key) ? undefined : visit(value[key], key);
          if (next === undefined) {
            delete value[key];
            changed = true;
          } else value[key] = next;
        }
      }
      return value;
    }
    visit(data, '');
    return changed;
  };
}

function detachTask(record: Json) {
  for (const key of ephemeral) delete record[key];
}
function canvasData(doc: Json, copy: boolean, backup: boolean) {
  const boards = [doc, ...(Array.isArray(doc.boards) ? doc.boards : [])];
  let changed = false;
  for (const board of boards) {
    if (!object(board) || !Array.isArray(board.nodes))
      throw Error('画布文件无法读取，请先检查原项目中的画布和版本备份。');
    for (const node of board.nodes) {
      if (!object(node)) continue;
      // The legacy diagram stored task state on the node, the studio stores it on data.
      for (const d of object(node.data) ? [node, node.data] : [node]) {
        const pending = active(d.status) || active(d.state);
        if (!copy) {
          if (!backup && (pending || (d.receipt && d.status !== 'error' && d.status !== 'done')))
            throw busy();
          continue;
        }
        if (!pending && !ephemeral.some((k) => k in d)) continue;
        changed = true;
        detachTask(d);
        if (pending) {
          const hasTake = !!(
            d.mediaRel ||
            d.previewVideoUrl ||
            d.previewAudioUrl ||
            (d.kind !== 'video_gen' && d.previewImageUrl)
          );
          if (active(d.status)) d.status = hasTake ? 'done' : 'idle';
          if (active(d.state)) d.state = '未开始';
          delete d.errorMessage;
        }
      }
    }
  }
  return changed;
}

function jobsData(table: unknown, copy: boolean) {
  let changed = false;
  function visit(v: unknown) {
    if (Array.isArray(v)) {
      v.forEach(visit);
      return;
    }
    if (!object(v)) return;
    const pending = active(v.state) || active(v.status);
    if (pending && !copy) throw busy();
    if (copy && (pending || ephemeral.some((key) => key in v))) {
      changed = true;
      detachTask(v);
      if (pending) {
        if (active(v.state)) v.state = /[\u4e00-\u9fff]/.test(String(v.state)) ? '未开始' : 'error';
        if (active(v.status)) v.status = 'error';
        v.error = '原项目的任务未在副本中续接。';
      }
    }
    Object.values(v).forEach(visit);
  }
  visit(table);
  return changed;
}

// CLI threads remember their working directory. Both a duplicate and a rename need
// fresh threads. The user-visible messages and unsent writing stay in their files.
function resetWriters(state: Json, makeSession: boolean) {
  let changed = false;
  if (makeSession && !state.session) {
    state.session = { id: null, started: false };
    changed = true;
  }
  for (const key of Object.keys(state)) {
    if (/Session$/i.test(key)) {
      state[key] = { id: null, started: false };
      changed = true;
    }
    if (/^(?:sessions|(?:[a-z]*Session|thread|conversation)Id)$/i.test(key)) {
      delete state[key];
      changed = true;
    }
  }
  return changed;
}
function detachState(state: Json) {
  for (const key of ['activeTask', 'pendingTask', 'running', 'busy']) delete state[key];
  detachTask(state);
  const pending = active(state.phase);
  if (pending) state.phase = '对话';
  if (object(state.images)) {
    const images = state.images;
    detachTask(images);
    const inFlight =
      object(images.items) && Object.values(images.items).some((v) => object(v) && active(v.state));
    if (pending || inFlight) {
      images.progress = '';
      delete images.startedAt;
    }
    if (object(images.items)) {
      for (const item of Object.values(images.items)) {
        if (!object(item)) continue;
        detachTask(item);
        if (active(item.state)) item.state = item.ready ? '待验收' : '未开始';
      }
    }
  }
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
async function plainEntry(file: string, dir: boolean) {
  const stat = await fs.lstat(file).catch((e) => {
    if (!missing(e)) throw e;
    return null;
  });
  if (!stat) return false;
  if (dir ? !stat.isDirectory() : !stat.isFile())
    throw Error('迁移不支持链接或异常项目文件，请检查「' + path.basename(file) + '」。');
  return true;
}
async function json(dir: string, name: string, optional = false) {
  const file = path.join(dir, name);
  if (!(await plainEntry(file, false))) return;
  const raw = await fs.readFile(file, 'utf8');
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown;
  } catch {
    if (optional) return;
    const label = /画布|canvas/i.test(name) ? '画布文件' : '项目文件';
    const base = path.basename(dir) === '.workbench' ? '.workbench/' : '';
    throw Error(label + '无法读取，请检查 ' + base + slash(name) + ' 后重试。');
  }
}
async function record(dir: string, name: string) {
  const value = await json(dir, name);
  if (value === undefined) return {};
  if (!object(value)) throw Error('项目文件格式有误，请检查 .workbench/' + name + '。');
  return value;
}

type Save = (file: string, data: unknown) => Promise<void>;

/**
 * Copy and rename share the same path mapping. Each call writes either a hidden
 * import staging directory or a replacement plan, never the live source tree.
 */
export async function migrateProjectFiles(dir: string, info: MoveInfo, write: Save) {
  const save: Save = (file, data) => write(path.join('.workbench', file), data);
  const portable = info.mode === 'handoff';
  const wb = path.join(dir, '.workbench');
  if (!(await plainEntry(wb, true))) throw Error('项目不存在或缺少 .workbench 文件夹。');
  const copy = info.mode !== 'rename';
  const now = new Date().toISOString();
  const saved = await record(wb, 'project.json');
  const state = await record(wb, '状态.json');
  const sequel = object(state.sequelOf) ? state.sequelOf : {};
  const ratio = saved.aspectRatio || state.aspectRatio;
  const episode = saved.episodeNumber ?? state.episodeNumber ?? sequel.episode;
  const series = text(saved.seriesName) || text(state.series) || text(state.seriesName);
  const phase = text(saved.phase) || text(state.phase) || 'story';
  const meta: ProjectMeta = {
    ...saved,
    schemaVersion: typeof saved.schemaVersion === 'number' ? saved.schemaVersion : info.schema,
    name: path.basename(info.target),
    id: copy ? randomUUID() : text(saved.id) || randomUUID(),
    kind: saved.kind === 'canvas' || state.kind === 'canvas' ? 'canvas' : 'drama',
    seriesName: series,
    episodeNumber: typeof episode === 'number' ? episode : undefined,
    sequelOf: text(saved.sequelOf) || text(sequel.name) || text(state.sequelOf),
    phase: copy && active(phase) ? 'story' : phase,
    createdAt: info.mode === 'copy' ? now : text(saved.createdAt) || text(state.created) || now,
    updatedAt: now,
    aspectRatio: ratio === '16:9' || ratio === '1:1' || ratio === '3:4' ? ratio : '9:16',
    videoModel: text(saved.videoModel) || text(state.videoModel) || 'seedance-2.5',
    refDirs: strings(saved.refDirs).length ? strings(saved.refDirs) : strings(state.refDirs),
  };
  const metaRecord = meta as unknown as Json;
  resetWriters(metaRecord, false);
  const reset = resetWriters(state, copy);
  if (copy) {
    detachTask(metaRecord);
    if (info.mode === 'import') meta.importedFrom = info.source;
    else delete meta.importedFrom;
    detachState(state);
    if (info.mode === 'copy' || !state.created) state.created = meta.createdAt;
    if (!state.phase) state.phase = '对话';
    if (!state.kind) state.kind = meta.kind === 'canvas' ? 'canvas' : 'workbench';
    if (!state.images) state.images = { items: {}, progress: '' };
    if (!Array.isArray(state.refDirs) && meta.refDirs.length) state.refDirs = meta.refDirs;
    if (series && !state.series) state.series = series;
  } else if (active(state.phase)) throw busy();
  if (portable) {
    // References inside the project travel with the files, not as mounted folders.
    // checkRefDir rejects a project's own directory and any of its descendants.
    state.refDirs = [];
    meta.refDirs = [];
    if (object(state.sequelOf)) delete state.sequelOf.dir;
  }
  const relocate = relocation(info, saved, meta.id);
  relocate(meta);
  await save('project.json', meta);
  let changed = relocate(state);
  if ('name' in state && (state.name === path.basename(info.source) || state.name === saved.name)) {
    state.name = meta.name;
    changed = true;
  }
  if (copy || changed || reset) await save('状态.json', state);

  for (const name of ['视频任务.json', 'video-jobs.json']) {
    const doc = await json(wb, name);
    if (doc === undefined) continue;
    const changed = jobsData(doc, copy);
    if (relocate(doc) || changed) await save(name, doc);
  }
  if (copy && (await plainEntry(path.join(wb, 'ledger.json'), false))) {
    await save('ledger.json', { schemaVersion: 1, events: [] });
  }

  let canonical = false;
  async function board(name: string, backup = false) {
    const doc = await json(wb, name, backup && !portable);
    if (doc === undefined) return;
    if (!object(doc) || !Array.isArray(doc.nodes)) {
      if (backup && !portable) return;
      throw Error('画布文件无法读取，请检查原项目中的 ' + name + '。');
    }
    const changed = canvasData(doc, copy, backup);
    if (relocate(doc, true) || changed) await save(name, doc);
    if (name === 'canvas.json') canonical = true;
    if (copy && !canonical && name === '画布.json') await save('canvas.json', { schemaVersion: 1, ...doc });
  }
  await board('canvas.json');
  await board('画布.json');
  const versions = path.join(wb, 'versions');
  if (await plainEntry(versions, true)) {
    for (const file of await fs.readdir(versions)) {
      if (/(?:canvas|画布).*\.json$/i.test(file)) await board(path.join('versions', file), true);
    }
  }
  // These records contain user text and may also contain structured local attachments.
  for (const name of ['对话.json', 'chat.json', '创作草稿.json']) {
    const doc = await json(wb, name, !portable);
    if (doc !== undefined && relocate(doc)) await save(name, doc);
  }
  if (portable)
    for (const file of info.sidecars ?? []) {
      const doc = await json(dir, file);
      const boardFile =
        /(?:canvas|画布).*\.json$/i.test(path.basename(file)) && object(doc) && Array.isArray(doc.nodes);
      const detached = boardFile && object(doc) && canvasData(doc, true, true);
      if (relocate(doc, boardFile) || detached) await write(file, doc);
    }
}
