// 资产管理（补丁）：每个角色 / 场景 / 道具……一个独立文件夹，里面放这张图的所有版本。
//
//   图片/
//     图片N_名称.png              ← 正式使用的那一版（视频、画布、最终文档都用它；文件名不变，下游不受影响）
//     角色/无向阳三视图（校服）/   ← 这个资产的所有版本
//        生成_20261123-110557_通过.png   (+ 同名 _验收.md)
//        生成_20261123-112215_未通过.png
//        上传_我自己画的.png              ← 用户上传、或直接拖进文件夹的任何图片
//     场景/… 道具/… 站位图/… 分镜首帧/… 其他/…
//     资产.json                   ← 用户手动改过的分类
//
// "选用"某一版 = 把它复制成 图片N_名称.png，并在清单里记为通过（用户选定）。旧的正式图不会丢：一定先存进资产文件夹。
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { docByKey, IMG_DIR } from './layout.mjs';
import { parseImageEntries } from './autocheck.mjs';

export const ASSET_CATS = ['角色', '场景', '道具', '站位图', '分镜首帧', '其他'];
const IMG_EXT = /\.(png|jpe?g|webp|gif|bmp)$/i;
const safe = (s) => String(s).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40);
const safeFile = (n) => path.basename(String(n || '图片')).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').slice(-80) || '图片';
const exists = (f) => fs.access(f).then(() => true, () => false);
const rel = (dir, f) => path.relative(dir, f).replace(/\\/g, '/');
const stampOf = (ms) => { const d = new Date(ms), p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

// ---------- 分类 ----------
function catOfSection(sec) {
  if (/人物|角色|人设|妖兽|怪物|生物/.test(sec)) return '角色';
  if (/站位|机位|俯视/.test(sec)) return '站位图';
  if (/首帧|关键帧|分镜/.test(sec)) return '分镜首帧';
  if (/道具|物品/.test(sec)) return '道具';
  if (/场景|空镜|地点/.test(sec)) return '场景';
  return '';
}
function catOfName(name) {
  if (/首帧|关键帧/.test(name)) return '分镜首帧';
  if (/站位|俯视/.test(name)) return '站位图';
  if (/三视图|设定|群像|人设|造型|立绘/.test(name)) return '角色';
  if (/道具|单$|卡$|刀|剑|枪|手机|信|书|符|令牌|戒指|项链/.test(name)) return '道具';
  if (/教室|房|家|街|墓|室|路|楼|荒地|墙|城|山|河|据点|场景/.test(name)) return '场景';
  return '其他';
}
const META_FILE = (dir) => path.join(dir, IMG_DIR, '资产.json');
async function readMeta(dir) { try { return JSON.parse((await fs.readFile(META_FILE(dir), 'utf8')).replace(/^﻿/, '')); } catch { return {}; } }
async function writeMeta(dir, m) { await fs.mkdir(path.join(dir, IMG_DIR), { recursive: true }); await fs.writeFile(META_FILE(dir), JSON.stringify(m, null, 2), 'utf8'); }

// 图片提示词里的每个条目 = 一个资产：{ n, name, cat, folder(绝对路径), slot(正式图的绝对路径) }
export async function assetList(dir) {
  const file = docByKey('image').file;
  const md = await fs.readFile(path.join(dir, file), 'utf8').catch(() => '');
  const jobs = parseImageEntries(md, file).sort((a, b) => a.n - b.n);
  // 每个条目属于哪个"## 小节"
  const secOf = new Map();
  let sec = '';
  for (const line of md.split(/\r?\n/)) {
    const h2 = /^##\s+(.+)$/.exec(line); if (h2 && !/^###/.test(line)) { sec = h2[1]; continue; }
    const h3 = /^###\s*@图片(\d+)/.exec(line); if (h3) secOf.set(Number(h3[1]), sec);
  }
  const meta = await readMeta(dir);
  const over = meta.cats || {};
  return jobs.map((j) => {
    const cat = ASSET_CATS.includes(over[j.name]) ? over[j.name] : (catOfSection(secOf.get(j.n) || '') || catOfName(j.name));
    return { n: j.n, name: j.name, cat, folder: path.join(dir, IMG_DIR, cat, safe(j.name)), slot: path.join(dir, IMG_DIR, `图片${j.n}_${safe(j.name)}.png`), job: j };
  });
}

// ---------- 文件指纹（判断两张图是不是同一张）----------
const hashCache = new Map();
async function fileHash(f) {
  const st = await fs.stat(f);
  const k = `${f}|${st.size}|${st.mtimeMs}`;
  if (hashCache.has(k)) return hashCache.get(k);
  const h = createHash('sha1').update(await fs.readFile(f)).digest('hex');
  hashCache.set(k, h);
  if (hashCache.size > 5000) hashCache.clear();
  return h;
}
// 资产文件夹里有没有和 f 一模一样的图；有就返回那个文件
async function sameIn(folder, f) {
  const st = await fs.stat(f).catch(() => null); if (!st) return null;
  for (const x of await fs.readdir(folder).catch(() => [])) {
    if (!IMG_EXT.test(x)) continue;
    const g = path.join(folder, x);
    const s2 = await fs.stat(g).catch(() => null);
    if (s2?.isFile() && s2.size === st.size && (await fileHash(g)) === (await fileHash(f))) return g;
  }
  return null;
}
async function freeName(folder, base, ext) {
  let t = path.join(folder, `${base}${ext}`);
  for (let i = 2; await exists(t); i++) t = path.join(folder, `${base}_${i}${ext}`);
  return t;
}

// 把一张图存进资产文件夹，作为一个版本（已经有一模一样的就不重复存）。move=true 时挪过去而不是复制。
// verdict：通过 / 未通过 / 未验收；report：验收报告（复制成同名 _验收.md）
export async function archiveVersion(folder, f, { verdict = '未验收', kind = '生成', when, report, move = false } = {}) {
  if (!(await exists(f))) return null;
  await fs.mkdir(folder, { recursive: true });
  const dup = await sameIn(folder, f);
  if (dup) { if (move) await fs.rm(f, { force: true }); return dup; }
  const st = await fs.stat(f);
  const ext = path.extname(f).toLowerCase() || '.png';
  const target = await freeName(folder, `${kind}_${stampOf(when || st.mtimeMs)}${kind === '生成' ? `_${verdict}` : ''}`, ext);
  if (move) { try { await fs.rename(f, target); } catch { await fs.copyFile(f, target); await fs.rm(f, { force: true }); } }
  else await fs.copyFile(f, target);
  if (report && (await exists(report))) await fs.copyFile(report, target.replace(/\.\w+$/, '_验收.md')).catch(() => {});
  return target;
}

// 正式图（图片N_名称.png）要被覆盖前调用：先确保它在资产文件夹里有一份，然后删掉（马上会写新图）
export async function retireSlot(dir, slotFile, { verdict, report, log } = {}) {
  if (!(await exists(slotFile))) return null;
  const n = Number(/^图片(\d+)_/.exec(path.basename(slotFile))?.[1]);
  const a = (await assetList(dir)).find((x) => x.n === n);
  const folder = a ? a.folder : path.join(dir, IMG_DIR, '其他', path.basename(slotFile, path.extname(slotFile)));
  const t = await archiveVersion(folder, slotFile, { verdict, report, move: true });
  if (t) log?.(`\n[生图] 旧图已存进资产文件夹 ${rel(dir, t)}`);
  return t;
}

// ---------- 旧项目迁移：图片/历史图片 → 各资产文件夹；正式图也各存一份进去 ----------
const TAG2VERDICT = { 旧版通过: '通过', 未通过: '未通过', 旧版: '未验收' };
const migrating = new Map();
export function migrateAssets(dir, manifest = []) {
  if (!migrating.has(dir)) migrating.set(dir, doMigrate(dir, manifest).finally(() => migrating.delete(dir)));
  return migrating.get(dir);
}
async function doMigrate(dir, manifest) {
  const list = await assetList(dir);
  const byN = new Map(list.map((a) => [a.n, a]));
  let moved = 0;
  for (const old of ['历史图片', '废稿']) {
    const hist = path.join(dir, IMG_DIR, old);
    const files = await fs.readdir(hist).catch(() => null);
    if (!files) continue;
    for (const f of files) {
      if (!IMG_EXT.test(f)) continue;
      const m = /^图片(\d+)_.*?_(旧版通过|未通过|旧版)_(\d{8})-(\d{6})(?:_\d+)?\.\w+$/.exec(f);
      const a = m ? byN.get(Number(m[1])) : null;
      const folder = a ? a.folder : path.join(dir, IMG_DIR, '其他', '未归类的旧图');
      const src = path.join(hist, f);
      const report = src.replace(/\.\w+$/, '_验收.md');
      // 旧文件名里的时间是"被替换下来"的时间；新文件名用图片本身的生成时间（文件修改时间）
      await archiveVersion(folder, src, { verdict: m ? TAG2VERDICT[m[2]] : '未验收', report, move: true });
      await fs.rm(report, { force: true });
      moved++;
    }
    // 剩下的验收报告等也挪走，空文件夹删掉
    for (const f of await fs.readdir(hist).catch(() => [])) {
      const to = path.join(dir, IMG_DIR, '其他', '未归类的旧图');
      await fs.mkdir(to, { recursive: true });
      await fs.rename(path.join(hist, f), path.join(to, f)).catch(() => {});
    }
    await fs.rmdir(hist).catch(() => {});
  }
  // 现在的正式图也各存一份进资产文件夹（以后在这里随时能选回来）。只做一次：之后由生图 / 选用时存。
  const meta = await readMeta(dir);
  if (meta.migrated) return moved;
  const man = new Map(manifest.map((m) => [m.n, m]));
  for (const a of list) {
    const m = man.get(a.n);
    const slot = m?.rel ? path.join(dir, m.rel) : a.slot;
    if (!(await exists(slot))) continue;
    const verdict = m ? (m.pass === false ? '未通过' : m.userPicked ? '通过' : '通过') : '未验收';
    const report = m?.attempts ? path.join(dir, IMG_DIR, '验收', `图片${a.n}_第${m.attempts}次.md`) : null;
    await archiveVersion(a.folder, slot, { verdict, report });
  }
  await writeMeta(dir, { ...(await readMeta(dir)), migrated: Date.now() });
  return moved;
}

// ---------- 列表 ----------
// 版本文件名 → { kind: 生成/上传/复用, verdict, t }
function parseVersion(f, st) {
  const m = /^(生成|复用)_(\d{8})-(\d{6})(?:_(通过|未通过|未验收))?/.exec(f);
  if (m) {
    const [, kind, d, t, verdict] = m;
    return { kind, verdict: verdict || '', t: new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +t.slice(0, 2), +t.slice(2, 4), +t.slice(4, 6)).getTime() };
  }
  return { kind: '上传', verdict: '', t: st.mtimeMs };
}
async function problemsOf(report) {
  const text = await fs.readFile(report, 'utf8').catch(() => '');
  if (!text) return [];
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)];
  try { const j = JSON.parse(blocks.length ? blocks.at(-1)[1] : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); return Array.isArray(j.problems) ? j.problems : []; } catch { return []; }
}

export async function listAssetLib(dir, manifest = []) {
  await migrateAssets(dir, manifest);
  const man = new Map(manifest.map((m) => [m.n, m]));
  const out = [];
  for (const a of await assetList(dir)) {
    const m = man.get(a.n);
    const slot = m?.rel ? path.join(dir, m.rel) : a.slot;
    const slotSt = await fs.stat(slot).catch(() => null);
    const slotHash = slotSt ? await fileHash(slot) : null;
    const versions = [];
    for (const f of await fs.readdir(a.folder).catch(() => [])) {
      if (!IMG_EXT.test(f)) continue;
      const full = path.join(a.folder, f);
      const st = await fs.stat(full).catch(() => null);
      if (!st?.isFile()) continue;
      const v = parseVersion(f, st);
      const report = full.replace(/\.\w+$/, '_验收.md');
      versions.push({
        rel: rel(dir, full), file: f, ...v, size: st.size, mt: st.mtimeMs,
        current: !!slotHash && st.size === slotSt.size && (await fileHash(full)) === slotHash,
        problems: v.verdict === '未通过' ? await problemsOf(report) : [],
      });
    }
    // 正式图在资产文件夹里没有对应的版本（比如手动替换过）：单独列出来
    if (slotSt && !versions.some((v) => v.current)) versions.push({ rel: rel(dir, slot), file: path.basename(slot), kind: '正式图', verdict: m ? (m.pass === false ? '未通过' : '通过') : '', t: slotSt.mtimeMs, size: slotSt.size, mt: slotSt.mtimeMs, current: true, problems: m?.problems || [] });
    versions.sort((x, y) => (y.current - x.current) || (y.t - x.t));
    out.push({
      n: a.n, name: a.name, cat: a.cat, folderRel: rel(dir, a.folder),
      slotRel: slotSt ? rel(dir, slot) : null, slotT: slotSt?.mtimeMs || 0,
      pass: m ? m.pass !== false : null, userPicked: m?.userPicked || null, problems: m?.problems || [],
      versions,
    });
  }
  return { cats: ASSET_CATS, assets: out };
}

// ---------- 选用 ----------
// 返回新的清单记录；调用方负责写清单和界面状态
export async function pickVersion(dir, n, versionRel, oldRec, keyOf) {
  const a = (await assetList(dir)).find((x) => x.n === Number(n));
  if (!a) throw new Error(`图片提示词里没有 @图片${n}`);
  const src = path.resolve(dir, String(versionRel || ''));
  if (!src.startsWith(path.resolve(dir) + path.sep) || !IMG_EXT.test(src) || !(await exists(src))) throw new Error('要选用的图片不存在');
  await fs.mkdir(path.dirname(a.slot), { recursive: true });
  // 旧正式图先存进资产文件夹（已有就不重复）
  const oldSlot = oldRec?.rel ? path.join(dir, oldRec.rel) : a.slot;
  if (await exists(oldSlot)) await archiveVersion(a.folder, oldSlot, { verdict: oldRec ? (oldRec.pass === false ? '未通过' : '通过') : '未验收' });
  // 选的图不在资产文件夹里（比如素材/、画布/里的）：也存一份进来
  if (path.dirname(src) !== a.folder) await archiveVersion(a.folder, src, { kind: '上传' });
  // 正式图统一是 PNG（生图接口按扩展名判断格式）；JPG/WebP 等转成 PNG
  if (path.resolve(src) === path.resolve(a.slot)) { /* 选的就是现在的正式图：只改状态 */ }
  else if (/\.png$/i.test(src)) await fs.copyFile(src, a.slot);
  else {
    let png = null;
    try { const { nativeImage } = await import('electron'); const img = nativeImage?.createFromPath?.(src); if (img && !img.isEmpty()) png = img.toPNG(); } catch { /* 非桌面环境 */ }
    if (png) await fs.writeFile(a.slot, png); else await fs.copyFile(src, a.slot);
  }
  if (oldSlot !== a.slot && (await exists(oldSlot))) await fs.rm(oldSlot, { force: true }).catch(() => {});
  const v = parseVersion(path.basename(src), await fs.stat(src));
  return {
    n: a.n, name: a.name, file: a.slot, rel: rel(dir, a.slot), attempts: oldRec?.attempts || 1,
    pass: true, problems: [], key: keyOf(a.job),
    userPicked: { from: rel(dir, src), kind: v.kind, verdict: v.verdict, at: Date.now() },
  };
}

// ---------- 上传 ----------
export async function saveAssetUpload(dir, n, filename, stream, maxBytes = 60 * 1024 * 1024) {
  const a = (await assetList(dir)).find((x) => x.n === Number(n));
  if (!a) throw new Error(`图片提示词里没有 @图片${n}`);
  if (!IMG_EXT.test(String(filename))) throw new Error('只能上传图片（png / jpg / webp / gif / bmp）');
  await fs.mkdir(a.folder, { recursive: true });
  let name = safeFile(filename);
  if (!/^上传_/.test(name)) name = `上传_${name}`;
  const dot = name.lastIndexOf('.');
  const target = await freeName(a.folder, name.slice(0, dot), name.slice(dot).toLowerCase());
  const { createWriteStream } = await import('node:fs');
  await new Promise((resolve, reject) => {
    let size = 0;
    const out = createWriteStream(target);
    stream.on('data', (c) => { size += c.length; if (size > maxBytes) { stream.destroy(); out.destroy(); reject(new Error('图片太大（上限 60 MB）')); } });
    stream.on('error', reject); out.on('error', reject); out.on('finish', resolve);
    stream.pipe(out);
  }).catch(async (e) => { await fs.rm(target, { force: true }); throw e; });
  // 和已有版本一模一样：删掉新的，返回旧的
  const folderFiles = (await fs.readdir(a.folder)).filter((f) => IMG_EXT.test(f) && path.join(a.folder, f) !== target);
  for (const f of folderFiles) {
    const g = path.join(a.folder, f);
    if ((await fs.stat(g)).size === (await fs.stat(target)).size && (await fileHash(g)) === (await fileHash(target))) { await fs.rm(target, { force: true }); return { rel: rel(dir, g), dup: true }; }
  }
  return { rel: rel(dir, target), dup: false };
}

// ---------- 改分类：整个文件夹挪过去 ----------
export async function setAssetCat(dir, n, cat) {
  if (!ASSET_CATS.includes(cat)) throw new Error('分类不对');
  const a = (await assetList(dir)).find((x) => x.n === Number(n));
  if (!a) throw new Error(`图片提示词里没有 @图片${n}`);
  if (a.cat === cat) return;
  const to = path.join(dir, IMG_DIR, cat, safe(a.name));
  if (await exists(a.folder)) {
    await fs.mkdir(path.dirname(to), { recursive: true });
    if (await exists(to)) { for (const f of await fs.readdir(a.folder)) await fs.rename(path.join(a.folder, f), await freeName(to, path.parse(f).name, path.extname(f))); await fs.rmdir(a.folder).catch(() => {}); }
    else await fs.rename(a.folder, to);
  }
  const meta = await readMeta(dir);
  meta.cats = { ...(meta.cats || {}), [a.name]: cat };
  await writeMeta(dir, meta);
}

// 生图进度页上"N 个版本"的计数
export async function countVersions(dir) {
  const by = {}; let total = 0;
  for (const a of await assetList(dir)) {
    const k = (await fs.readdir(a.folder).catch(() => [])).filter((f) => IMG_EXT.test(f)).length;
    if (k) { by[a.n] = k; total += k; }
  }
  return { total, by };
}
