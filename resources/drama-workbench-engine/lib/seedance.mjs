import { atomicDocument } from './document-desk.mjs';
import { createHash } from 'node:crypto';
import { videoFile, storeMovie, storeLastFrame } from './video-result.mjs';
// 视频生成：火山方舟 Seedance（异步任务：创建 → 轮询 → 下载）。
// 接口：POST {base}/contents/generations/tasks，GET {base}/contents/generations/tasks/{id}
// 参考图在提示词里按上传顺序叫"图片1、图片2…"，所以要把工作台的 @图片N 换成上传顺序的编号。
import fs from 'node:fs/promises';
import path from 'node:path';

export const VIDEO_DIR = '视频';
export const VIDEO_HISTORY = '历史视频';
export const DEFAULT_ARK_BASE = 'https://ark.cn-beijing.volces.com/api/v3';
export const DEFAULT_VIDEO_MODEL = 'doubao-seedance-2-5-260628';
export const MAX_VIDEO_CONCURRENCY = 10;

const arkBase = () => (process.env.ARK_BASE_URL || DEFAULT_ARK_BASE).replace(/\/+$/, '');
export const hasArkKey = () => !!process.env.ARK_API_KEY;
const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
  gif: 'image/gif',
};

// ---------- 提示词转换 ----------
// refs：[{ n, name }]（按上传顺序）；names：全部图片编号 → 名称（没上传的图只保留名称）
export function toSeedancePrompt(text, refs, names = new Map()) {
  const order = new Map(refs.map((r, i) => [r.n, i + 1]));
  let body = String(text || '')
    .replace(/^【需要上传的图片】[^\n]*\n*/m, '')
    .replace(/^【第\d+组】[^\n]*\n*/m, '');
  body = body.replace(/@图片(\d+)/g, (m, n) => {
    n = Number(n);
    if (order.has(n)) return `图片${order.get(n)}`;
    const nm = names.get(n);
    return nm ? `（${nm}）` : m;
  });
  const head = refs.length
    ? `【参考图】${refs.map((r, i) => `图片${i + 1}：${r.name || `参考图${i + 1}`}`).join('；')}\n\n`
    : '';
  return (head + body).trim();
}

// 画布里自由节点的提示词：{{img:N}} 或 @图片N 都按连上的参考图顺序换
export function customPrompt(text, refs, names = new Map()) {
  return toSeedancePrompt(String(text || '').replace(/\{\{img:(\d+)\}\}/g, '@图片$1'), refs, names);
}

// ---------- 接口调用 ----------
async function arkFetch(cfg, url, init = {}) {
  const key = process.env.ARK_API_KEY;
  if (!key) throw new Error('还没有配置火山方舟（Seedance）的 API Key：点顶栏"视频生成 ⚙"填写。');
  const create = init.method === 'POST';
  let res, json;
  try {
    res = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(create ? 120000 : 30000),
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    json = await res.json().catch(() => ({}));
  } catch {
    throw Error(
      create ? '未收到提交回执，请核对服务商任务和账单。未自动重提。' : '暂时无法查询原任务，请检查网络。'
    );
  }
  if (!res.ok) {
    const note = create && res.status >= 500 ? ' 请先核对服务商任务和账单，未自动重提。' : '';
    throw Error(
      ('视频接口报错 ' + res.status + '，' + errText(json, res.status) + note).split(key).join('…')
    );
  }
  return json;
}
// 参考图压缩（补丁）：原图 2–3MB 的 PNG，8 张转成 base64 后一次请求近 30MB，公司网关容易 504 超时。
// 发送前把长边缩到 2048 以内、转成质量 90 的 JPEG（每张约几百 KB）；视频是 720p，参考图这个清晰度足够。
// 借用 Electron 自带的图片处理（桌面 App 里可用）；不可用或处理失败就按原图发送。
const REF_MAX = 2048;
async function refImageData(f) {
  const ext = path.extname(f).slice(1).toLowerCase();
  const raw = async () =>
    `data:${MIME[ext] || 'image/png'};base64,${(await fs.readFile(f)).toString('base64')}`;
  try {
    const st = await fs.stat(f);
    if (st.size < 600 * 1024) return raw(); // 本来就小，不动
    const { nativeImage } = await import('electron');
    let img = nativeImage?.createFromPath?.(f);
    if (!img || img.isEmpty()) return raw();
    const { width, height } = img.getSize();
    if (Math.max(width, height) > REF_MAX)
      img =
        width >= height
          ? img.resize({ width: REF_MAX, quality: 'best' })
          : img.resize({ height: REF_MAX, quality: 'best' });
    const jpg = img.toJPEG(90);
    if (!jpg?.length || jpg.length >= st.size) return raw();
    return `data:image/jpeg;base64,${jpg.toString('base64')}`;
  } catch {
    return raw();
  }
}

// 报错原因：公司网关会把火山的原始报错包成字符串放在 message 里，这里拆出来显示真正的原因（补丁）
const GATEWAY_MSG = {
  502: '公司网关暂时连不上后面的服务（502）',
  503: '公司网关或火山那边暂时忙（503）',
  504: '网关响应超时。该任务有可能已经扣费，请先到服务商后台核实状态，避免重复提交。',
};
function errText(json, status) {
  if (!json || !Object.keys(json).length) return GATEWAY_MSG[status] || '未知错误';
  return errTextOf(json);
}
export const REF_URL_ERR = /references require public HTTP/i;
function errTextOf(json) {
  let m = json?.error?.message || json?.message || '';
  try {
    const inner = JSON.parse(m);
    m = inner?.error?.message || inner?.message || m;
  } catch {
    /* 不是 JSON */
  }
  m = String(m || '未知错误')
    .replace(/\s*Request id:.*$/i, '')
    .slice(0, 300);
  if (REF_URL_ERR.test(m))
    m += '（当前服务不接受内嵌参考图。为避免重复计费，已停止提交。请先核对服务商任务记录和素材传输方式。）';
  return m;
}

// ---------- 公司网关（new-api）的 wy 渠道（补丁） ----------
// 模型名以 -wy 结尾（如 doubao-seedance-2.5-wy）时走网关自己的视频接口：
//   提交 POST {网关}/v1/videos  { model, prompt, duration, metadata: { content: [火山原生格式], ratio, resolution, ... } }
//   查询 GET  {网关}/v1/videos/{task_xxx} → { status: queued | in_progress | completed | failed, content: { video_url }, error }
// metadata 会原样转给火山，所以参考图、声音参考、比例、分辨率等沿用火山原生写法。2026-11-25 实测可用。
export const isNewApiModel = (m) => /-wy$/i.test(String(m || ''));
const isNewApiTask = (id) => /^task_/.test(String(id || ''));
// 接口地址填 https://example.com/api/v3 或 .../v1 都可以：统一换成 /v1
const newApiBase = () => {
  const b = arkBase();
  return /\/api\/v3$/.test(b)
    ? b.replace(/\/api\/v3$/, '/v1')
    : /\/v1$/.test(b)
      ? b
      : `${b.replace(/\/+$/, '')}/v1`;
};
function fromNewApi(j) {
  const map = {
    queued: 'queued',
    running: 'running',
    pending: 'queued',
    in_progress: 'running',
    processing: 'running',
    submitted: 'queued',
    canceled: 'cancelled',
    completed: 'succeeded',
    succeeded: 'succeeded',
    failed: 'failed',
    cancelled: 'cancelled',
    expired: 'expired',
  };
  const err = j?.error
    ? { message: typeof j.error === 'string' ? j.error : j.error.message || JSON.stringify(j.error) }
    : null;
  return {
    ...j,
    status: map[j?.status] || 'unknown',
    error: err,
    content: j?.content || (j?.video_url ? { video_url: j.video_url } : {}),
  };
}

// req：{ prompt, images:[文件路径], duration, ratio, resolution, generateAudio, model }
export async function createTask(cfg, req0) {
  let req = req0;
  if (cfg.mock) return `mock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const content = [{ type: 'text', text: req.prompt }];
  // 生成模式：omni 全能参考（默认，参考图 reference_image）/ t2v 文生视频（不带图）/ first 首帧 / firstlast 首尾帧
  const mode = req.mode || 'omni';
  const nImages = req.images?.length ?? 0;
  if (
    (mode === 'first' && nImages !== 1) ||
    (mode === 'firstlast' && nImages !== 2) ||
    (mode === 't2v' && nImages)
  )
    throw new Error('生成模式和参考图数量不一致，请核对首尾帧。');
  const model = req.model || cfg.video?.model || DEFAULT_VIDEO_MODEL;
  if (/seedance[-_.]?2[-_.]?5[-_.]?flash/i.test(model)) {
    if (
      (req.duration ?? -1) > 15 ||
      ['1080p', '4k'].includes(String(req.resolution || '').toLowerCase()) ||
      nImages > 10 ||
      req.draft
    )
      throw new Error('Seedance 2.5 Flash 最长 15 秒、最高 720P，最多 10 张参考图。请关闭样片模式。');
  }
  const imgs =
    mode === 't2v'
      ? []
      : mode === 'first'
        ? req.images.slice(0, 1)
        : mode === 'firstlast'
          ? req.images.slice(0, 2)
          : req.images;
  const role = (i) =>
    mode === 'first'
      ? 'first_frame'
      : mode === 'firstlast'
        ? i === 0
          ? 'first_frame'
          : 'last_frame'
        : 'reference_image';
  for (const [i, f] of imgs.entries()) {
    content.push({ type: 'image_url', image_url: { url: await refImageData(f) }, role: role(i) });
  }
  if (mode === 'first' || mode === 'firstlast') req = { ...req, audios: [] }; // 首帧 / 首尾帧模式不能和声音参考混用
  // 声音参考（比如角色声线 mp3），Seedance 2.5 支持 reference_audio
  const AMIME = {
    mp3: 'audio/mp3',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    flac: 'audio/flac',
  };
  for (const f of req.audios || []) {
    const ext = path.extname(f).slice(1).toLowerCase();
    content.push({
      type: 'audio_url',
      audio_url: {
        url: `data:${AMIME[ext] || 'audio/mp3'};base64,${(await fs.readFile(f)).toString('base64')}`,
      },
      role: 'reference_audio',
    });
  }
  const bodyObj = {
    model: req.model || cfg.video?.model || DEFAULT_VIDEO_MODEL,
    content,
    ratio: mode === 'first' || mode === 'firstlast' ? 'adaptive' : req.ratio || '16:9',
    resolution: req.resolution || cfg.video?.resolution || '720p',
    duration: req.duration || -1,
    generate_audio: req.generateAudio ?? cfg.video?.generateAudio ?? true,
    watermark: !!req.watermark,
  };
  if (req.draft) bodyObj.draft = true; // 样片模式：先出便宜的预览
  if (req.cameraFixed) bodyObj.camera_fixed = true; // 固定镜头
  if (req.returnLastFrame) bodyObj.return_last_frame = true; // 返回尾帧（可当下一段的首帧）
  if (isNewApiModel(bodyObj.model)) {
    const { model, ...meta } = bodyObj;
    const body = JSON.stringify({ model, prompt: req.prompt, duration: bodyObj.duration, metadata: meta });
    // Task creation is billable. Never auto-repeat a POST on a provider or transport error.
    const json = await arkFetch(cfg, newApiBase() + '/videos', { method: 'POST', body });
    return confirmedId(json);
  }
  const json = await arkFetch(cfg, `${arkBase()}/contents/generations/tasks`, {
    method: 'POST',
    body: JSON.stringify(bodyObj),
  });
  return confirmedId(json);
}

function confirmedId(json) {
  const id = typeof json?.id === 'string' ? json.id.trim() : '';
  if (!id || id.length > 256 || !/^[a-z0-9][a-z0-9:_-]*$/i.test(id))
    throw Error('未收到有效任务编号，请先核对服务商任务和账单。未自动重提。');
  return id;
}
const routeOf = (cfg, req) =>
  cfg.mock ? 'demo' : isNewApiModel(req.model || cfg.video?.model) ? 'gateway' : 'ark';
const routeTag = (route) =>
  createHash('sha256')
    .update(route === 'gateway' ? newApiBase() : arkBase())
    .digest('hex')
    .slice(0, 20);
const cleanError = (err) => {
  let msg = String(err?.message || err || '任务未完成');
  if (process.env.ARK_API_KEY) msg = msg.split(process.env.ARK_API_KEY).join('…');
  return msg
    .replace(/https?:\/\/[^\s，。]+/gi, '下载地址')
    .replace(/(?:Bearer\s+)?[\w-]{24,}/gi, '…')
    .slice(0, 240);
};
export async function queryTask(cfg, id, route) {
  if (cfg.mock) {
    const t = Number(id.split('-')[1]) || 0;
    if (Date.now() - t < (cfg.mockVideoDelay ?? 300)) return { status: 'running' };
    return { status: 'succeeded', content: { video_url: 'mock' } };
  }
  if (route === 'gateway' || (!route && isNewApiTask(id)))
    return fromNewApi(await arkFetch(cfg, `${newApiBase()}/videos/${encodeURIComponent(id)}`));
  return arkFetch(cfg, `${arkBase()}/contents/generations/tasks/${encodeURIComponent(id)}`);
}

// ---------- 任务调度 ----------
// 每个项目一份任务表 .workbench/视频任务.json：{ [key]: { state, taskId, rel, error, t, seconds, label } }
// key：'clip:3'（视频提示词第 3 组）或 'node:<画布节点id>'。单独一个文件，不和生图进度互相覆盖。
const active = new Map(); // `${dir}|${key}` → true（避免同一个任务轮询两次）
export const videoConcurrency = (cfg) =>
  Math.max(1, Math.min(MAX_VIDEO_CONCURRENCY, Math.floor(Number(cfg.video?.concurrency)) || 3));
const TASKS = (dir) => path.join(dir, '.workbench', '视频任务.json');
export async function readVideoTasks(dir) {
  try {
    const table = JSON.parse((await fs.readFile(TASKS(dir), 'utf8')).replace(/^\uFEFF/, ''));
    if (!table || typeof table !== 'object' || Array.isArray(table)) throw Error();
    return table;
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw Error('任务记录读取失败。已保留原记录，请检查项目文件后重试。');
  }
}
const locks = new Map(); // dir → 写入队列，保证依次读改写
function mutate(dir, fn) {
  const prev = locks.get(dir) || Promise.resolve();
  const next = prev.then(async () => {
    const t = await readVideoTasks(dir);
    fn(t);
    await fs.mkdir(path.dirname(TASKS(dir)), { recursive: true });
    await atomicDocument(TASKS(dir), JSON.stringify(t, null, 2));
    return t;
  });
  locks.set(
    dir,
    next.catch(() => {})
  );
  return next;
}

// Reserve a complete batch before the first await. This covers both the
// canvas and the writing desk, even if two windows confirm at the same time.
function reserve(dir, keys) {
  const ids = keys.map((key) => dir + '|' + key);
  if (
    !keys.length ||
    keys.some(
      (key) => typeof key !== 'string' || !key || key.length > 128 || Object.hasOwn(Object.prototype, key)
    )
  ) {
    throw Error('请选择有效的视频镜头。');
  }
  if (new Set(ids).size !== ids.length) throw Error('同一镜头重复出现，请每个镜头只选一次。');
  if (ids.some((id) => active.has(id))) throw Error('镜头已有任务在处理。本次未重复提交。');
  ids.forEach((id) => active.set(id, true));
  return () => ids.forEach((id) => active.delete(id));
}

const notify = (io, table) => {
  try {
    io.emit?.(table);
  } catch {}
};
const note = (io, msg) => {
  try {
    io.log?.(msg);
  } catch {}
};

export async function startVideoJobs(cfg, dir, jobs, io) {
  const keys = jobs.map((job) => job.key);
  const outputs = jobs.map((job) => videoFile(dir, job.rel).toLowerCase());
  if (new Set(outputs).size !== outputs.length) throw Error('多个镜头将写入同一个文件，请检查选择。');
  const release = reserve(dir, keys);
  try {
    const table = await mutate(dir, (t) => {
      if (keys.some((key) => ['生成中', '排队中'].includes(t[key]?.state)))
        throw Error('已存在尚未结束的任务。请先刷新状态，未重复提交。');
      for (const j of jobs) {
        // Never associate an old task ID with a new, unacknowledged request.
        t[j.key] = {
          state: '排队中',
          error: null,
          label: j.label,
          seconds: j.req.duration,
          rel: j.rel,
          t: Date.now(),
          mock: !!cfg.mock,
          action: 'waiting',
        };
      }
    });
    notify(io, table);
  } catch (error) {
    release();
    throw error;
  }
  const queue = [...jobs];
  async function worker() {
    while (queue.length) {
      const job = queue.shift();
      try {
        await runJob(cfg, dir, job, io);
      } catch {
        note(io, '视频任务记录未保存，请核对项目目录和服务商记录。');
      }
    }
  }
  const count = Math.min(queue.length, videoConcurrency(cfg));
  for (let i = 0; i < count; i++) void worker();
}

// 画布生图等其他生成任务也记在同一张任务表里（key 'img:<节点id>'）
export function watchLocalGeneration(dir, key) {
  const id = dir + '|' + key;
  if (active.has(id)) throw Error('这项任务正在运行，请查看已有记录。');
  active.set(id, true);
  return () => active.delete(id);
}
export const updateTask = (dir, key, patch, io) => update(dir, key, patch, io);
async function update(dir, key, patch, io) {
  const t = await mutate(dir, (t) => {
    t[key] = { ...(t[key] || {}), ...patch, t: Date.now() };
  });
  notify(io, t);
  return t[key];
}

const pollFailure = (message) => Object.assign(Error(message), { recoverable: true });

function verifySource(cfg, task) {
  const demo = task.route === 'demo' || task.mock === true || (!task.route && /^mock-/.test(task.taskId));
  if (!!cfg.mock !== demo) throw pollFailure('当前模式与原任务不一致。请先切回原服务。');
  if (!cfg.mock && !hasArkKey()) throw pollFailure('请先在设置中连接原视频服务。');
  if (!cfg.mock && task.service && task.service !== routeTag(task.route))
    throw pollFailure('视频服务地址已变更，请切回原服务后取回。');
}

async function failure(dir, key, io, e, taskId) {
  const recoverable = !!taskId && !!e?.recoverable;
  const error = cleanError(e);
  note(io, '视频任务未完成，' + error);
  await update(dir, key, { state: '失败', action: null, error, recoverable }, io);
}

async function runJob(cfg, dir, j, io) {
  const id = dir + '|' + j.key;
  let taskId;
  try {
    // Persist "submitting" first. A crash between POST and the acknowledgement
    // has an unknown billing outcome. Never mark that job as unsent on restart.
    const route = routeOf(cfg, j.req);
    const service = route === 'demo' ? undefined : routeTag(route);
    await update(dir, j.key, { action: 'submitting', route, service }, io);
    if (service && service !== routeTag(route)) throw Error('视频服务已变更，请再次确认。');
    note(io, '视频任务开始提交，' + j.label);
    taskId = await createTask(cfg, j.req);
    const job = await update(
      dir,
      j.key,
      {
        state: '生成中',
        action: 'polling',
        taskId,
        rel: j.rel,
        error: null,
        startedAt: Date.now(),
        recoverable: false,
      },
      io
    );
    await pollUntilDone(cfg, dir, j.key, job, io, false);
  } catch (e) {
    await failure(dir, j.key, io, e, taskId);
  } finally {
    active.delete(id);
  }
}

async function pollUntilDone(cfg, dir, key, task, io, immediate) {
  const { taskId, rel, route } = task;
  const every = cfg.mock ? 100 : 10000;
  const deadline = Date.now() + 2 * 3600 * 1000;
  let fails = 0;
  while (Date.now() < deadline) {
    if (!immediate) await new Promise((resolve) => setTimeout(resolve, every));
    immediate = false;
    verifySource(cfg, task);
    let t;
    try {
      t = await queryTask(cfg, taskId, route);
      if (!t || !['queued', 'running', 'succeeded', 'failed', 'expired', 'cancelled'].includes(t.status))
        throw Error('服务商没有返回有效的任务状态。');
      if (t.id && String(t.id) !== taskId) throw Error('服务商返回了其他任务的结果。');
      fails = 0;
    } catch (e) {
      if (++fails >= 6) throw pollFailure(cleanError(e));
      continue;
    }
    if (t.status === 'succeeded') {
      const url = t.content?.video_url;
      if (!url) throw pollFailure('服务商标记为完成，暂未返回视频地址。');
      await update(dir, key, { action: 'downloading' }, io);
      if (cfg.mock) {
        // Keep the fixture separate even if this project already has a real shot.
        const marker = rel.replace(/\.mp4$/i, '_演示.txt');
        await atomicDocument(
          videoFile(dir, rel).replace(/\.mp4$/i, '_演示.txt'),
          '本地测试没有调用视频生成服务。'
        );
        await update(
          dir,
          key,
          {
            state: '完成',
            action: null,
            rel: marker,
            lastFrame: null,
            error: null,
            doneAt: Date.now(),
            mock: true,
            recoverable: false,
          },
          io
        );
        return;
      }
      try {
        await storeMovie(dir, rel, url);
      } catch (e) {
        throw pollFailure(cleanError(e));
      }
      let lastFrame = null;
      if (t.content?.last_frame_url) {
        try {
          lastFrame = await storeLastFrame(dir, rel, t.content.last_frame_url);
        } catch {
          note(io, '视频已保存，未收到可用尾帧。可从剪辑器截取。');
        }
      }
      await update(
        dir,
        key,
        {
          state: '完成',
          action: null,
          rel,
          lastFrame,
          error: null,
          doneAt: Date.now(),
          mock: false,
          draft: !!t.draft,
          recoverable: false,
        },
        io
      );
      note(io, '视频已保存至 ' + rel);
      return;
    }
    if (['failed', 'expired', 'cancelled'].includes(t.status))
      throw Error(
        t.error?.message ||
          { failed: '生成失败', expired: '服务商任务已过期。', cancelled: '服务商已取消任务。' }[t.status]
      );
  }
  throw pollFailure('等待已超过两小时。稍后可继续查询原任务。');
}

function follow(cfg, dir, key, task, io) {
  const id = dir + '|' + key;
  // This code path only queries an existing ID and downloads its result.
  void pollUntilDone(cfg, dir, key, task, io, true)
    .catch((e) => failure(dir, key, io, e, task.taskId))
    .catch(() => note(io, '任务记录未能更新，请检查项目文件夹。'))
    .finally(() => active.delete(id));
}

export async function recoverVideoJobs(cfg, dir, keys, io) {
  if (!Array.isArray(keys) || !keys.length || keys.length > 4) throw Error('请选择需要取回的原任务。');
  const release = reserve(dir, keys);
  const recovering = [];
  try {
    const table = await mutate(dir, (tasks) => {
      for (const key of keys) {
        const task = tasks[key];
        if (
          !task ||
          task.state !== '失败' ||
          task.recoverable !== true ||
          !task.taskId ||
          task.kind === 'image'
        )
          continue;
        verifySource(cfg, task);
        videoFile(dir, task.rel);
        Object.assign(task, {
          state: '生成中',
          action: 'recovering',
          error: null,
          recoverable: false,
          t: Date.now(),
        });
        recovering.push(key);
      }
      if (!recovering.length) throw Error('任务记录已更新，请刷新查看。未提交新生成。');
    });
    notify(io, table);
    for (const key of keys) {
      if (recovering.includes(key)) follow(cfg, dir, key, table[key], io);
      else active.delete(dir + '|' + key);
    }
  } catch (e) {
    release();
    throw e;
  }
  return recovering.length;
}

export async function resumeVideoJobs(cfg, dir, io) {
  const tasks = await readVideoTasks(dir);
  for (const [key, v] of Object.entries(tasks)) {
    const id = dir + '|' + key;
    if (active.has(id) || !v) continue;
    if (v.state === '排队中') {
      const uncertain = v.action === 'submitting';
      await mutate(dir, (table) => {
        if (active.has(id) || table[key]?.state !== '排队中' || table[key]?.t !== v.t) return;
        Object.assign(
          table[key],
          uncertain
            ? {
                state: '失败',
                action: null,
                error: '提交时中断，可能已经计费。请先核对服务商记录，未自动重提。',
              }
            : { state: '未开始', action: null }
        );
      }).then((table) => notify(io, table));
      continue;
    }
    if (v.state === '生成中' && !v.taskId && v.kind === 'image') {
      await update(
        dir,
        key,
        {
          state: v.rels?.length ? '完成' : '失败',
          partial: true,
          error: '上次图片任务已中断。请先核对服务商记录，未自动重新提交。',
        },
        io
      );
      continue;
    }
    if (v.state !== '生成中' || !v.taskId) continue;
    active.set(id, true);
    follow(cfg, dir, key, v, io);
  }
}

export function videoBusy(dir) {
  for (const k of active.keys()) if (k.startsWith(dir + '|')) return true;
  return false;
}
