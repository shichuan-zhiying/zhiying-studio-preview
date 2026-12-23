// 生图（OpenAI 图像接口，使用与 Codex 相同的 OpenAI API 密钥）+ Codex 看图验收与重生成。
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { docByKey, IMG_DIR } from './layout.mjs';
import { parseImageEntries } from './autocheck.mjs';
import { runCodex } from './runners.mjs';
import { assetList, archiveVersion, retireSlot, migrateAssets, countVersions } from './assets.mjs';

export { IMG_DIR };
const safe = (s) => s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);

export async function collectImageJobs(dir) {
  const file = docByKey('image').file;
  const md = await fs.readFile(path.join(dir, file), 'utf8').catch(() => '');
  return parseImageEntries(md, file).sort((a, b) => a.n - b.n);
}

// 同时生成几张：系统设置里可调 1–20，改了立即对正在进行的生图生效
export const MAX_CONCURRENCY = 20;
export const concurrencyOf = (cfg) => Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(Number(cfg.images.concurrency)) || 3));
const pumps = new Set();
export function concurrencyChanged() { for (const p of pumps) p(); }

// 同时生成多张时，中转/官方接口可能限流（429）或临时出错（502/503/504）：等一会儿再试，最多 3 次。
// 这类报错接口不会出图、一般也不计费；其他错误（密钥错、被拒等）直接报出。
const RETRY_WAIT = [8000, 20000, 45000];
export async function callOpenAIRetry(cfg, args, { signal, log, tag = '' } = {}) {
  for (let i = 0; ; i++) {
    if (signal?.aborted) throw new Error('已手动停止');
    try { return await callOpenAI(cfg, { ...args, signal }); }
    catch (e) {
      const m = String(e.message);
      const transient = /报错 429：/.test(m) && !isSafetyReject(m);
      if (!transient || i >= RETRY_WAIT.length || signal?.aborted) throw e;
      log?.(`\n[生图] ${tag} 接口繁忙（${m.slice(0, 80)}），${RETRY_WAIT[i] / 1000} 秒后重试`);
      await new Promise((r) => { const t = setTimeout(r, cfg.mock ? 10 : RETRY_WAIT[i]); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
    }
  }
}

// opts（画布用，可选）：model、quality、format(png/jpeg/webp)、background(transparent/opaque)、compression(0-100)；'auto' 或空表示不传
export async function callOpenAI(cfg, { prompt, size, refFiles, model: m, quality: q, format, background, compression, signal }) {
  if (cfg.mock && cfg.mockDelay) await new Promise((r) => setTimeout(r, cfg.mockDelay));
  if (cfg.mock && prompt.includes('【演示：被拒】')) throw new Error('图像接口报错 400：Your request was rejected by the safety system. safety_violations=[violence].');
  if (cfg.mock) return Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D49444154789C6360000002000154A24F5D0000000049454E44AE426082', 'hex');
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('没有找到 OpenAI API 密钥：请在 secrets.json 里填写 openaiApiKey，或设置环境变量 OPENAI_API_KEY。');
  const model = m || cfg.images.model, quality = q || cfg.images.quality;
  const extra = {};
  if (format && format !== 'auto') extra.output_format = format;
  if (background && background !== 'auto') extra.background = background;
  if (compression !== undefined && compression !== '' && compression !== null && format && /jpe?g|webp/.test(format)) extra.output_compression = Number(compression);
  // 支持 OpenAI 兼容的中转服务（在工作台"生图设置"里填 Base URL）
  const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  // 即梦 Seedream（字节火山引擎）：参数和 OpenAI 不同，单独处理
  if (isSeedream(model)) return callSeedream({ base, key, model, prompt, size, refFiles, signal });
  let res;
  if (refFiles.length) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    form.append('size', size);
    form.append('quality', quality);
    for (const [k, v] of Object.entries(extra)) form.append(k, String(v));
    const mimeOf = (f) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[f.split('.').pop().toLowerCase()] || 'image/png');
    for (const f of refFiles) form.append('image[]', new Blob([await fs.readFile(f)], { type: mimeOf(f) }), path.basename(f));
    res = await fetch(`${base}/images/edits`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
  } else {
    res = await fetch(`${base}/images/generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, size, quality, n: 1, ...extra }),
      signal,
    });
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`图像接口报错 ${res.status}：${json?.error?.message || '未知错误'}`);
  const item = json.data?.[0];
  if (item?.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item?.url) return Buffer.from(await (await fetch(item.url, { signal })).arrayBuffer());
  throw new Error('图像接口没有返回图片。');
}

// ---------- 即梦 Seedream（补丁：经 OpenAI 兼容中转调用火山引擎 Seedream） ----------
// 和 OpenAI 的区别：参考图不走 /images/edits，而是在 /images/generations 的 image 字段里传 base64；
// 没有 quality / background 参数；要显式关水印；尺寸至少约 2K 像素（这里统一换算成约 2560×1440 的面积）。
export const isSeedream = (model) => /seedream|jimeng/i.test(String(model || ''));
export function seedreamSize(size) {
  const m = /^(\d+)\s*x\s*(\d+)$/i.exec(String(size || ''));
  if (!m) return '2K';
  const w = Number(m[1]), h = Number(m[2]);
  if (Math.abs(w / h - 1) < 0.02) return '2048x2048';
  const area = 2560 * 1440, ratio = w / h;
  const r16 = (v) => Math.round(v / 16) * 16;
  return `${r16(Math.sqrt(area * ratio))}x${r16(Math.sqrt(area / ratio))}`;
}
async function callSeedream({ base, key, model, prompt, size, refFiles = [], signal }) {
  const mimeOf = (f) => ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[f.split('.').pop().toLowerCase()] || 'image/png');
  const body = { model, prompt, size: seedreamSize(size), response_format: 'url', watermark: false };
  if (refFiles.length) {
    const imgs = [];
    for (const f of refFiles) imgs.push(`data:${mimeOf(f)};base64,${(await fs.readFile(f)).toString('base64')}`);
    body.image = imgs.length === 1 ? imgs[0] : imgs;
  }
  const res = await fetch(`${base}/images/generations`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`图像接口报错 ${res.status}：${json?.error?.message || '未知错误'}`);
  const item = json.data?.[0];
  if (item?.b64_json) return Buffer.from(item.b64_json, 'base64');
  if (item?.url) return Buffer.from(await (await fetch(item.url, { signal })).arrayBuffer());
  throw new Error(`图像接口没有返回图片。${json?.error?.message || ''}`);
}

function checkPrompt(job, refJobs, locks, assetRefs = []) {
  const lines = refJobs.map((r, i) => `图${i + 1}：@图片${r.n}（${r.name}），作为参考，已验收通过。`);
  assetRefs.forEach((a, i) => lines.push(`图${refJobs.length + i + 1}：用户上传的参考图 ${a}。`));
  lines.push(`图${refJobs.length + assetRefs.length + 1}（最后一张）：待验收的 @图片${job.n}（${job.name}）。`);
  return `你是 AI 漫剧工作台的图片一致性验收员，在无人值守模式下运行，不要提问，不要修改任何文件。
附带的图片依次为：
${lines.join('\n')}

待验收图片的生成提示词：
"""
${job.prompt}
"""
${locks.length ? `必须保持的连续性锁短语：${locks.join('；')}\n` : ''}
逐项检查待验收图片：
1. 人物：脸型五官、发型发色、服装款式颜色、配饰位置是否与人物参考图一致；三视图类图片中各视图是否为同一人同一服装。
2. 场景：固定锚点（门窗、灯具、通道）位置与朝向、主光方向与冷暖是否与场景参考图一致。
3. 站位：人物在画面中的位置、朝向、视线、双手与持物是否符合提示词。
4. 硬伤：多余人物或克隆人、肢体或手指错误、穿模、出现文字或水印、提示词要求不露脸却露脸。
5. 与提示词明显不符的其他内容。
只输出一个 \`\`\`json 代码块，格式：
{"pass":true,"problems":["……"],"regen_hint":"给重新生成用的一两句具体修正要求，通过时留空"}
小瑕疵不影响一致性时可以通过；任何身份、服装、场景布局、站位方向的不一致都判为不通过。`;
}

function parseJsonBlock(text) {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  const raw = blocks.length ? blocks.at(-1)[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try { return JSON.parse(raw); } catch { return null; }
}

// 图像接口的内容安全拒绝（OpenAI：safety system / content_policy / moderation_blocked）
export const isSafetyReject = (msg) => /safety system|safety_violations|content[_ ]policy|moderation|content_filter|sensitive|违规|安全审核/i.test(String(msg));
const REASON_ZH = { violence: '暴力', sexual: '色情', 'self-harm': '自残', hate: '仇恨', harassment: '骚扰', illicit: '违法', weapons: '武器' };
export function safetyReason(msg) {
  const cats = (String(msg).match(/safety_violations=\[([^\]]*)\]/)?.[1] || '').split(/[,\s]+/).filter(Boolean);
  return cats.length ? cats.map((c) => REASON_ZH[c] || c).join('、') : '内容安全';
}

// 一张图的"提示词指纹"：提示词、尺寸、参考关系不变，指纹就不变
export const jobKey = (j) => createHash('sha1').update(JSON.stringify([j.prompt, j.size, j.refs, j.assetRefs || []])).digest('hex').slice(0, 16);
const exists = (f) => fs.access(f).then(() => true, () => false);
const MANIFEST = (dir) => path.join(dir, IMG_DIR, '清单.json');
export async function readManifest(dir) {
  try { return JSON.parse((await fs.readFile(MANIFEST(dir), 'utf8')).replace(/^﻿/, '')); } catch { return []; }
}

// 每张图现在的状态，用于"继续生图"：
// done 已生成并验收（提示词没变）/ changed 已生成但提示词后来改过 / unverified 已生成但验收被打断 / new 还没生成
export async function imageStatus(dir, items = {}) {
  const jobs = await collectImageJobs(dir);
  const man = new Map((await readManifest(dir)).map((m) => [m.n, m]));
  const out = [];
  for (const j of jobs) {
    const key = jobKey(j), m = man.get(j.n), it = items[j.n];
    let status = 'new', rec = null;
    if (m && m.name === j.name && (await exists(m.file || path.join(dir, m.rel)))) {
      rec = m; status = !m.key || m.key === key ? 'done' : 'changed';
    }
    // 上次在验收中被打断：图已经画好了，只差验收
    if (it && it.state === '验收中' && it.ready && it.name === j.name && (!it.key || it.key === key) && (await exists(path.join(dir, it.rel)))) {
      const newer = !rec || (await fs.stat(path.join(dir, it.rel))).mtimeMs > (await fs.stat(rec.file || path.join(dir, rec.rel))).mtimeMs - 1000;
      if (newer) { status = 'unverified'; rec = { n: j.n, name: j.name, rel: it.rel, file: path.join(dir, it.rel), attempts: it.attempt || 1 }; }
    }
    // 清单里没有记录，但图片文件夹里已经有这张图（比如清单丢了、或上次中断）：只验收，不重画
    if (!rec) {
      const file = path.join(dir, IMG_DIR, `图片${j.n}_${safe(j.name)}.png`);
      if (await exists(file)) { status = 'unverified'; rec = { n: j.n, name: j.name, rel: path.relative(dir, file).replace(/\\/g, '/'), file, attempts: 1 }; }
    }
    out.push({ job: j, key, status, rec });
  }
  return out;
}

// 被替换下来的旧图（验收没通过 / 重画前的旧版）都放这里，从不删除
export const DRAFT_DIR = '历史图片';
const LEGACY_DRAFT_DIR = '废稿'; // 0.12.1 用过的名字，自动并入"历史图片"
const stamp = () => { const d = new Date(), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

async function migrateLegacyDrafts(dir) {
  const old = path.join(dir, IMG_DIR, LEGACY_DRAFT_DIR);
  const files = await fs.readdir(old).catch(() => null);
  if (!files) return;
  const to = path.join(dir, IMG_DIR, DRAFT_DIR);
  await fs.mkdir(to, { recursive: true });
  for (const f of files) {
    let t = path.join(to, f);
    if (await exists(t)) t = path.join(to, f.replace(/(\.\w+)$/, `_旧${Date.now()}$1`));
    await fs.rename(path.join(old, f), t).catch(() => {});
  }
  if (!(await fs.readdir(old).catch(() => [])).length) await fs.rmdir(old).catch(() => {});
}

// 要覆盖的图如果已存在：先存进它自己的资产文件夹（图片/角色/名称/ 等，补丁），验收报告复制一份同名 _验收.md
// 资产文件夹里已经有一模一样的（生成时就存过一份）就不重复存。
const TAG2VERDICT = { 旧版通过: '通过', 未通过: '未通过', 旧版: '未验收' };
export async function backupDraft(dir, file, tag, reportFile, log) {
  if (!(await fs.access(file).then(() => true, () => false))) return null;
  return retireSlot(dir, file, { verdict: TAG2VERDICT[tag] || '未验收', report: reportFile, log });
}

// 生成后把这一版存进资产文件夹（失败不影响生图）
async function archiveResult(dir, n, file, opts) {
  try { const a = (await assetList(dir)).find((x) => x.n === n); if (a) await archiveVersion(a.folder, file, opts); }
  catch (e) { console.error('存入资产文件夹失败', e.message); }
}

// "N 个版本"计数（旧项目第一次打开时，把 图片/历史图片 迁移进各资产文件夹）
export async function countDrafts(dir) {
  await migrateAssets(dir, await readManifest(dir)).catch((e) => console.error('迁移资产文件夹失败', e.message));
  return countVersions(dir);
}

// ---------- 从别的项目复用已经生成好的图（续集不用重画） ----------
const normName = (s) => String(s || '').replace(/[\s·・.\-—_:：()（）【】\[\]「」"'“”]/g, '').toLowerCase();
const normPrompt = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// 同一保存位置下的其他项目 + 参考文件夹里的工作台项目；只看已生成、文件还在的图
export async function imageSources(dir, extraDirs = []) {
  const root = path.dirname(dir);
  const dirs = new Set();
  for (const e of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) if (e.isDirectory() && !e.name.startsWith('.')) dirs.add(path.join(root, e.name));
  for (const d of extraDirs) dirs.add(path.resolve(d));
  dirs.delete(path.resolve(dir));
  const out = [];
  for (const d of [...dirs].slice(0, 60)) {
    const man = await readManifest(d);
    if (!man.length) continue;
    const prompts = new Map((await collectImageJobs(d)).map((j) => [j.n, j]));
    const recs = [];
    for (const m of man) {
      const file = m.rel ? path.join(d, m.rel) : m.file;
      if (!file || !(await exists(file))) continue;
      recs.push({ n: m.n, name: m.name, file, pass: m.pass !== false, problems: m.problems || [], prompt: prompts.get(m.n)?.prompt || '', mtime: (await fs.stat(file)).mtimeMs });
    }
    if (recs.length) out.push({ dir: d, project: path.basename(d), recs });
  }
  return out;
}

// 本项目里还没有图的条目，在别的项目里找能直接用的：
// 指定（提示词里写了"复用：项目 / 图片N"）> 相同提示词 > 同名（优先验收通过、最新的）
export async function findReusable(dir, extraDirs = []) {
  const need = (await imageStatus(dir, {})).filter((s) => s.status === 'new').map((s) => s.job);
  if (!need.length) return [];
  const sources = await imageSources(dir, extraDirs);
  if (!sources.length) return [];
  const all = sources.flatMap((s) => s.recs.map((r) => ({ ...r, project: s.project, srcDir: s.dir })));
  const best = (list) => list.sort((a, b) => (b.pass - a.pass) || (b.mtime - a.mtime))[0];
  const out = [];
  for (const j of need) {
    let hit = null, match = '';
    if (j.reuse) { hit = all.find((r) => r.project === j.reuse.project && r.n === j.reuse.n); match = '指定'; }
    if (!hit && j.prompt) { hit = best(all.filter((r) => r.prompt && normPrompt(r.prompt) === normPrompt(j.prompt))); match = '相同提示词'; }
    if (!hit) { hit = best(all.filter((r) => normName(r.name) === normName(j.name))); match = '同名'; }
    if (hit) out.push({ n: j.n, name: j.name, match, project: hit.project, fromN: hit.n, fromName: hit.name, file: hit.file, pass: hit.pass, problems: hit.problems });
  }
  return out;
}

// 把别的项目的图复制进本项目（原图不动），写进清单；不调用任何付费接口
export async function copyReused(dir, job, cand, log) {
  const outDir = path.join(dir, IMG_DIR);
  await fs.mkdir(outDir, { recursive: true });
  const file = path.join(outDir, `图片${job.n}_${safe(job.name)}.png`);
  await backupDraft(dir, file, '旧版', null, log);
  await fs.copyFile(cand.file, file);
  await archiveResult(dir, job.n, file, { kind: '复用' });
  log?.(`\n[生图] @图片${job.n} 复用 ${cand.project} 的 图片${cand.fromN}（${cand.match}），不重新生成`);
  return {
    n: job.n, name: job.name, file, rel: path.relative(dir, file).replace(/\\/g, '/'), attempts: 0,
    pass: cand.pass, problems: cand.problems || [], key: jobKey(job), reusedFrom: `${cand.project} / 图片${cand.fromN}`,
  };
}

// 直接复用（界面"从其他项目复用"按钮）：只复制，不生图
export async function applyReuse(dir, ns, extraDirs = [], log) {
  const want = new Set(ns.map(Number));
  const cands = (await findReusable(dir, extraDirs)).filter((c) => want.has(c.n));
  const jobs = new Map((await collectImageJobs(dir)).map((j) => [j.n, j]));
  const man = Object.fromEntries((await readManifest(dir)).map((m) => [m.n, m]));
  const done = [];
  for (const c of cands) { man[c.n] = await copyReused(dir, jobs.get(c.n), c, log); done.push(man[c.n]); }
  if (done.length) await fs.writeFile(MANIFEST(dir), JSON.stringify(Object.values(man).sort((a, b) => a.n - b.n), null, 2), 'utf8');
  return done;
}

// jobs 已按编号排序；refs 只会指向更小的编号
// onImage：每张图状态变化时回调 { n, name, rel, state: '生成中'|'验收中'|'通过'|'未通过', attempt, problems }
// resume：{ items: 上次的进度, redo: [要强制重新生成的编号] }；不传 = 全部重新生成
// 验收省钱（补丁）：给 Codex 看的图先缩小到长边 1024 像素的 JPEG。
// 原图 2K 左右时，图片按块计费，缩小后每张图的读图费用通常只剩几分之一；看一致性、站位、肢体错误足够。
// 只在桌面 App 里可用（借用 Electron 自带的图片缩放）；不可用时退回原图。
async function smallCopies(files, cacheDir) {
  let nativeImage;
  try { ({ nativeImage } = await import('electron')); } catch { return files; }
  if (!nativeImage?.createFromPath) return files;
  await fs.mkdir(cacheDir, { recursive: true });
  const out = [];
  for (const f of files) {
    try {
      const st = await fs.stat(f);
      const target = path.join(cacheDir, `${createHash('sha1').update(f + st.mtimeMs).digest('hex').slice(0, 16)}.jpg`);
      if (!(await exists(target))) {
        let img = nativeImage.createFromPath(f);
        if (img.isEmpty()) { out.push(f); continue; }
        const { width, height } = img.getSize();
        if (Math.max(width, height) > 1024) img = width >= height ? img.resize({ width: 1024, quality: 'good' }) : img.resize({ height: 1024, quality: 'good' });
        await fs.writeFile(target, img.toJPEG(85));
      }
      out.push(target);
    } catch { out.push(f); }
  }
  return out;
}

// model（补丁）：这一轮用哪个生图模型；不传 = 设置里的默认模型
// verify（补丁）：验收方式。'save' 省钱（缩小图片验收一次，不通过也不自动重画）/ 'strict' 严格（原来的做法：原图验收，不通过自动重画）/ 'off' 不验收
export async function runImagePhase(cfg, dir, { log, signal, onProgress, onImage, locks = [], resume = null, model = '', verify = 'strict' }) {
  // 0.17.2 的"设置 → 生图 → 图片验收"里关掉了自动验收：等同于"不验收"（画好就算通过，不调用 Codex）
  if (cfg.images.verify === false) verify = 'off';
  const outDir = path.join(dir, IMG_DIR);
  await fs.mkdir(path.join(outDir, '验收'), { recursive: true });
  const jobs = await collectImageJobs(dir);
  if (!jobs.length) throw new Error('图片提示词里没有找到"### @图片N · 名称"格式的图片条目。');
  const status = new Map((resume ? await imageStatus(dir, resume.items || {}) : []).map((s) => [s.job.n, s]));
  const redo = new Set((resume?.redo || []).map(Number));
  // 清单是累积的：其他图的记录不会因为这一轮只生成了几张而丢失
  const manifest = Object.fromEntries((await readManifest(dir)).filter((m) => jobs.some((j) => j.n === m.n)).map((m) => [m.n, m]));
  const saveManifest = () => fs.writeFile(MANIFEST(dir), JSON.stringify(Object.values(manifest).sort((a, b) => a.n - b.n), null, 2), 'utf8');
  const byN = new Map(jobs.map((j) => [j.n, j]));
  const oldRec = { ...manifest }; // 只用来给废稿起名（旧版通过 / 未通过）
  if (!resume) for (const k of Object.keys(manifest)) delete manifest[k];
  const rejected = [];
  // only：只处理勾选的这些编号（按需生图）；勾选了已有图的 = 重画
  const only = resume?.only?.length ? new Set(resume.only.map(Number)) : null;
  if (only) for (const n of only) { const s = status.get(n); if (s && (s.status === 'done' || s.status === 'changed')) redo.add(n); }
  // reuse：这些编号直接复制别的项目的图（续集），不生成
  const reuse = new Map((resume?.reuse || []).map((c) => [c.n, c]));
  const touched = [];
  const work = []; // 要生成或验收的图，下面并行处理

  // 第一遍（很快、不花钱）：保留已有的、跳过没勾选的、复制可复用的
  for (const job of jobs) {
    if (signal?.aborted) throw new Error('已手动停止');
    const s = status.get(job.n);
    const key = jobKey(job);
    // 继续生图：已完成的直接保留，不花钱
    if (s && !redo.has(job.n) && (s.status === 'done' || s.status === 'changed')) {
      manifest[job.n] = { ...s.rec, file: s.rec.file || path.join(dir, s.rec.rel) };
      onImage?.({ n: job.n, name: job.name, rel: s.rec.rel, state: s.rec.pass ? '通过' : '未通过', attempt: s.rec.attempts || 1, ready: true, problems: s.rec.problems || [], key: s.rec.key, kept: true, reusedFrom: s.rec.reusedFrom });
      continue;
    }
    // 没勾选的不动
    if (only && !only.has(job.n)) continue;
    touched.push(job.n);
    // 别的项目里已有这张图：直接复制过来
    const rc = reuse.get(job.n);
    if (rc && !redo.has(job.n) && (!s || s.status === 'new')) {
      manifest[job.n] = await copyReused(dir, job, rc, log);
      onImage?.({ n: job.n, name: job.name, rel: manifest[job.n].rel, state: rc.pass ? '通过' : '未通过', attempt: 0, ready: true, problems: rc.problems || [], key, reusedFrom: manifest[job.n].reusedFrom });
      await saveManifest();
      continue;
    }
    work.push(job);
  }

  // 第二遍：同时处理多张（cfg.images.concurrency，默认 3）。引用了别的图当参考的，要等那张先完成
  // 并发上限每次都现读设置：生图途中在设置里改了，马上按新数量来（调小时正在画的会画完，不会中断）
  const limit = () => concurrencyOf(cfg);
  const inWork = new Set(work.map((j) => j.n));
  const finished = new Map(work.map((j) => { let r; const p = new Promise((res) => (r = res)); return [j.n, { p, r }]; }));
  const active = new Map(); // n → 当前在做什么
  let doneCount = 0, fatal = null, inUse = 0;
  const waiters = [];
  const pump = () => { while (waiters.length && inUse < limit()) { inUse++; waiters.shift()(); } };
  const acquire = () => new Promise((r) => { waiters.push(r); pump(); });
  const release = () => { inUse--; pump(); };
  pumps.add(pump);
  const report = () => {
    const now = [...active.entries()].sort((a, b) => a[0] - b[0]).map(([n, t]) => `@图片${n} ${t}`).join('、');
    onProgress?.(`已完成 ${doneCount}/${work.length} 张${now ? ` · 正在处理：${now}` : ''}（同时最多 ${limit()} 张）`);
  };
  let manifestQueue = Promise.resolve();
  const saveManifestSafe = () => (manifestQueue = manifestQueue.then(saveManifest, saveManifest)); // 并行时依次写清单，避免写坏

  const runOne = async (job) => {
    // 先等参考图（同一批里的）完成
    for (const r of job.refs) if (inWork.has(r) && r < job.n) await finished.get(r).p; // 只等编号更小的，避免互相等待
    if (fatal || signal?.aborted) return;
    await acquire();
    try {
      if (fatal || signal?.aborted) return;
      await processJob(job);
    } catch (e) {
      if (!fatal) fatal = e;
    } finally {
      active.delete(job.n); doneCount++; report();
      release();
    }
  };

  const processJob = async (job) => {
    const s = status.get(job.n);
    const key = jobKey(job);
    const verifyOnly = s && !redo.has(job.n) && s.status === 'unverified';
    const file = verifyOnly ? s.rec.file : path.join(outDir, `图片${job.n}_${safe(job.name)}.png`);
    const rel = path.relative(dir, file).replace(/\\/g, '/');
    const refJobs = job.refs.map((r) => byN.get(r)).filter(Boolean);
    // 用户上传的素材参考图（存在才用）
    const assetRefs = [];
    for (const a of job.assetRefs || []) if (await fs.access(path.join(dir, a)).then(() => true, () => false)) assetRefs.push(a);
    const refFiles = [...refJobs.map((r) => manifest[r.n]?.file).filter(Boolean), ...assetRefs.map((a) => path.join(dir, a))].slice(0, 8);
    const size = cfg.images.sizes[job.size] || cfg.images.sizes['横版'];
    let prompt = job.prompt, attempt = verifyOnly ? (s.rec.attempts || 1) - 1 : 0, result = null, skipGen = verifyOnly;
    while (true) {
      attempt++;
      if (signal?.aborted) throw new Error('已手动停止');
      if (!skipGen) {
        active.set(job.n, `第 ${attempt} 次生成`); report();
        onImage?.({ n: job.n, name: job.name, rel, state: '生成中', attempt, key });
        log?.(`\n[生图] @图片${job.n} 第 ${attempt} 次（模型 ${model || cfg.images.model}）`);
        let buf;
        try { buf = await callOpenAIRetry(cfg, { prompt, size, refFiles, model: model || undefined }, { signal, log, tag: `@图片${job.n}` }); }
        catch (e) {
          if (signal?.aborted) throw new Error('已手动停止');
          if (!isSafetyReject(e.message)) throw e;
          // 被内容安全审核拒绝：这张跳过，接着画后面的
          log?.(`\n[生图] @图片${job.n} 被安全审核拒绝：${e.message}`);
          // 按验收意见重画时被拒：保留上一版（已画好、只是验收没过）
          if (result && !result.rejected) { attempt--; result = { ...result, problems: [...(result.problems || []), `按验收意见重画时被安全审核拒绝（${safetyReason(e.message)}），保留上一版`] }; break; }
          result = { rejected: true, reason: safetyReason(e.message) };
          break;
        }
        // 旧图不直接覆盖：先挪进 图片/废稿/（连同它的验收报告），方便以后翻出来对比
        const old = manifest[job.n] || oldRec[job.n];
        const prevAttempt = attempt > 1 ? attempt - 1 : old?.attempts;
        const prevTag = attempt > 1 ? '未通过' : (old ? (old.pass ? '旧版通过' : '未通过') : '旧版');
        await backupDraft(dir, file, prevTag, prevAttempt ? path.join(outDir, '验收', `图片${job.n}_第${prevAttempt}次.md`) : null, log);
        if (signal?.aborted) throw new Error('已手动停止'); // 停止后才回来的图不再存、不再验收
        await fs.writeFile(file, buf);
      }
      skipGen = false;
      if (verify === 'off') { result = { pass: true, problems: ['本轮没有做自动验收，请自己看图'], regen_hint: '' }; break; }
      active.set(job.n, '验收中'); report();
      onImage?.({ n: job.n, name: job.name, rel, state: '验收中', attempt, ready: true, key });
      const reportFile = path.join(outDir, '验收', `图片${job.n}_第${attempt}次.md`);
      // 只核对这张图自己提示词里写到的连续性锁（以前把全片所有锁都给验收员，导致张冠李戴，如把老葛的手腕紫纹要求到林野身上）
      const jobLocks = locks.filter((l) => l && job.prompt.includes(l));
      const seeImages = verify === 'save' ? await smallCopies([...refFiles, file], path.join(outDir, '验收', '_缩小图')) : [...refFiles, file];
      const text = await runCodex(cfg, checkPrompt(job, refJobs.filter((r) => manifest[r.n]?.file), jobLocks, assetRefs), dir, { images: seeImages, outFile: reportFile, log, signal });
      result = parseJsonBlock(text) || { pass: false, problems: ['验收结果无法解析'], regen_hint: '' };
      await fs.writeFile(reportFile, text, 'utf8');
      // 省钱模式：验收一次就停，不通过的留给用户决定要不要"让 AI 改提示词并重画"
      if (result.pass || attempt > (verify === 'save' ? 0 : cfg.images.maxRegenRounds)) break;
      prompt = `${job.prompt}\n\n修正要求（上一版验收未通过）：${result.regen_hint || (result.problems || []).join('；')}`;
    }
    if (result?.rejected) {
      // 若之前有旧图（重画时被拒），旧图仍保留可用
      const old = manifest[job.n];
      rejected.push({ n: job.n, name: job.name, reason: result.reason });
      onImage?.({ n: job.n, name: job.name, rel: old?.rel || rel, state: '被拒绝', attempt, ready: !!old, reason: result.reason, key, rejectedPrompt: true });
      return;
    }
    manifest[job.n] = { n: job.n, name: job.name, file, rel, attempts: attempt, pass: !!result.pass, problems: result.problems || [], key };
    await archiveResult(dir, job.n, file, { verdict: verify === 'off' ? '未验收' : result.pass ? '通过' : '未通过', report: verify === 'off' ? null : path.join(outDir, '验收', `图片${job.n}_第${attempt}次.md`) });
    onImage?.({ n: job.n, name: job.name, rel, state: result.pass ? '通过' : '未通过', attempt, ready: true, problems: result.problems || [], key });
    await saveManifestSafe();
  };

  if (work.length) {
    report();
    // 按编号顺序启动；每张完成（无论成败）都通知等它当参考的图
    try { await Promise.all(work.map((j) => runOne(j).finally(() => finished.get(j.n).r()))); }
    finally { pumps.delete(pump); }
    await manifestQueue;
  }
  if (signal?.aborted) throw new Error('已手动停止');
  if (fatal) throw fatal;
  return { manifest: Object.values(manifest), rejected, touched };
}
