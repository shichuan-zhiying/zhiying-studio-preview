import {gatherTakes} from './media-batch.mjs';
import { atomicDocument } from './document-desk.mjs';
// 项目：对话记录、文档、生图、最终文档。所有状态存在 <项目>/.workbench/ 下。
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DOCS, docByKey, GUIDE, IMG_DIR, FINAL_DIR, META, SKILLS, CORE } from './layout.mjs';
import { claudeTurn, codexTurn, geminiTurn, agyTurn, agySessionBloat } from './chat.mjs';
import { syncSkillsTo, readSkill, saveSkill, createSkill, skillDir, parseFrontmatter } from './skills.mjs';
import { autocheck, parseLocks } from './autocheck.mjs';
import { runImagePhase, collectImageJobs, callOpenAI, callOpenAIRetry, concurrencyOf, imageStatus, isSafetyReject, safetyReason, readManifest, backupDraft, countDrafts, findReusable, applyReuse, imageSources, jobKey } from './images.mjs';
import { listAssetLib, pickVersion, saveAssetUpload, setAssetCat } from './assets.mjs';
import { docxToText } from './docx.mjs';
import { automaticWord, autoSyncDocxEnabled } from './word-sync.mjs';
import * as V from './video.mjs';
import { checkRefDir, prepareRefs, refGuide, prepareProjectOffice } from './refdirs.mjs';
import { DEFAULT_TEAM, formatAgyModelLabel } from './providers.mjs';
import { VIDEO_DIR, toSeedancePrompt, startVideoJobs, resumeVideoJobs, updateTask, watchLocalGeneration } from './seedance.mjs';

export const bus = new EventEmitter(); // 事件：'evt'(name, data)
bus.setMaxListeners(100);
const emit = (name, data) => bus.emit('evt', name, data);

const running = new Map(); // 项目名 → { kind: 'chat'|'images', ac }
export const isRunning = (name) => running.get(name)?.kind || null;
export function stop(name) { running.get(name)?.ac.abort(); }

const p = (dir, ...x) => path.join(dir, ...x);
const readJson = async (f, dflt) => { try { return JSON.parse((await fs.readFile(f, 'utf8')).replace(/^﻿/, '')); } catch { return dflt; } };
const writeJson = (f, v) => fs.writeFile(f, JSON.stringify(v, null, 2), 'utf8');
const now = () => new Date().toISOString();

export const validName = (n) => typeof n === 'string' && n===n.trim() && n.length>0 && n.length<=80 && !/[\\/<>:\x22|?*\x00-\x1f]/.test(n) && !n.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(n);
export const isProject = (dir) => fs.access(p(dir, META)).then(() => true, () => false);

export async function createProject(root, name, skillsSrc) {
  if (!validName(name)) throw new Error('项目名需符合 Windows 文件夹命名规则，最多 80 个字符。');
  const dir = p(root, name);
  if (await fs.access(dir).then(() => true, () => false)) throw new Error('这个位置已经有同名文件夹了，换个名字吧。');
  for (const d of ['剧本', '提示词', IMG_DIR, FINAL_DIR, META, '.claude']) await fs.mkdir(p(dir, d), { recursive: true });
  await syncSkillsTo(p(dir, SKILLS));
  await fs.writeFile(p(dir, '.claude', 'CLAUDE.md'), GUIDE, 'utf8');
  await writeJson(p(dir, META, '状态.json'), { created: now(), session: { id: null, started: false }, phase: '对话', images: { items: {}, progress: '' }, finalRel: null });
  await writeJson(p(dir, META, 'project.json'), { name, kind: 'drama', aspectRatio: '9:16', createdAt: now(), updatedAt: now() });
  await writeJson(p(dir, META, '对话.json'), []);
  return dir;
}

// ---------- 续集 ----------
// 续集名：结尾是数字就 +1（阿瑞斯同人1 → 阿瑞斯同人2，已存在就继续往后），否则加"第2集"
export async function sequelName(root, from) {
  const names = new Set(await fs.readdir(root).catch(() => []));
  const m = from.match(/^(.*?)(\d+)(集?)$/);
  const mk = (k) => (m ? `${m[1]}${k}${m[3]}` : `${from} 第${k}集`);
  let k = m ? Number(m[2]) + 1 : 2;
  while (names.has(mk(k))) k++;
  return mk(k);
}

// 新建续集：上一集整个项目挂成只读参考文件夹（连同它挂的参考文件夹），沿用视频模型；
// 工作说明里要求先读上一集的规范与结尾状态，人物/场景图同名复用
export async function createSequel(root, from, to, skillsSrc) {
  const prevDir = p(root, from);
  if (!(await isProject(prevDir))) throw new Error('找不到上一集的项目');
  const dir = await createProject(root, to, skillsSrc);
  const prev = await readState(prevDir);
  const st = await readState(dir);
  const refs = [prevDir, ...(prev.refDirs || [])];
  st.refDirs = [];
  for (const d of refs) { try { const c = await checkRefDir(d, dir); if (!st.refDirs.includes(c)) st.refDirs.push(c); } catch {} }
  st.refDirs = st.refDirs.slice(0, 10);
  st.sequelOf = { name: from, dir: prevDir, episode: (prev.sequelOf?.episode || 1) + 1 };
  if (prev.videoModel) st.videoModel = prev.videoModel;
  await writeState(dir, st);
  return dir;
}

// ---------- 系列（补丁 2026-12-02）----------
// 同一系列的各集（沿着"做续集"的上一集关系追到第一集）共用一个系列文件夹：<项目总目录>/_系列/<系列名>/
//   制作规范.md   每集做完总结出的错误、经验、原则、规则（合并去重后的总规范），每一轮写作都会带上
//   各集总结/     每一集单独的经验总结
//   历史/         制作规范的旧版本
//   声线/         系列共用的角色声线（任何一集上传的声线都会同步到这里，其他集自动沿用）
export async function seriesOf(dir) {
  const st = await readState(dir).catch(() => ({}));
  let root = dir, cur = st, guard = 0;
  while (cur?.sequelOf?.dir && guard++ < 50) { root = cur.sequelOf.dir; cur = await readState(root).catch(() => null); }
  const rootName = path.basename(root);
  const name = (st.series || cur?.series || rootName.replace(/\s*(第[一二三四五六七八九十百\d]+[集季部]|[\d]+|op|OP)$/, '').trim() || rootName).replace(/[\\/:*?"<>|]/g, '');
  const sdir = path.join(path.dirname(dir), '_系列', name);
  return { name, dir: sdir, rules: path.join(sdir, '制作规范.md'), episode: st.sequelOf?.episode || 1 };
}
const SERIES_MAX = 24000; // 系列规范太长时只放前面这么多字进工作说明，其余让模型自己去读
async function seriesGuide(dir) {
  const s = await seriesOf(dir);
  const txt = await fs.readFile(s.rules, 'utf8').catch(() => '');
  if (!txt.trim()) return '';
  const body = txt.length > SERIES_MAX ? `${txt.slice(0, SERIES_MAX)}\n\n……（后面还有，全文在 ${s.rules}，需要时去读）` : txt;
  return `

## 本系列《${s.name}》的制作规范（每一集都必须遵守）

下面是这个系列前几集做完后总结的错误、经验、原则和规则。写任何文档都要遵守；和用户这次明确提出的要求冲突时，以用户为准，并提醒用户这和系列规范不一致。

${body.trim()}
`;
}
// "本集完成 · 总结经验"：让写作模型总结本集，并把新经验合并进系列制作规范
export async function seriesSummaryPrompt(dir) {
  const s = await seriesOf(dir);
  const old = await fs.readFile(s.rules, 'utf8').catch(() => '');
  return `【本集完成 · 总结经验】这一集做完了。请认真复盘整个制作过程，把经验沉淀成本系列《${s.name}》以后每一集都要遵守的规范。

先回顾：我们这一轮又一轮的对话（尤其是我提的修改意见、指出的错误、反复强调的要求）、项目里的剧本、分镜、图片提示词、视频提示词、配音音乐提示词、最终文档。

然后写两个文件：

1. 最终文档/本集经验总结.md：
   - 一、本集犯过的错：每条写「问题 → 原因 → 以后怎么做」，具体到哪一组 / 哪个镜头 / 哪类提示词；
   - 二、我（用户）反复强调的要求和偏好；
   - 三、做得好、以后要沿用的写法和经验；
   - 四、制作流程上的经验（生图、视频生成、声线、返工等）。

2. 最终文档/系列制作规范_更新稿.md：完整的系列总规范（不是只写新增的部分）。在下面的「现有系列规范」基础上，把本集的新经验合并进去：
   - 固定分成这几节：一、硬性规则（必须遵守）；二、常见错误与避免方法；三、人物、世界观与连续性约定；四、画面、站位与分镜规范；五、提示词写法规范（图片 / 视频 / 声音配乐）；六、制作流程经验；七、各集要点记录（每集几行）。
   - 每条一两句话、可以直接照做；同类的合并去重；新旧冲突时以新的为准，并注明「（第${s.episode}集起改为……）」；新增的条目末尾标【第${s.episode}集】。
   - 只写通用的规范和经验，不要大段复述剧情。

两个文件都写完后，用几句话告诉我：本集最重要的 3 条教训，以及系列规范新增或修改了哪些条目。

${old.trim() ? `【现有系列规范】（来自 ${s.rules}）\n\n${old.trim()}` : '【现有系列规范】还没有，这是第一次总结，请从本集经验开始建立。'}`;
}
// 总结那一轮结束后：把更新稿装进系列文件夹（旧版放进 历史/），本集总结放进 各集总结/
export async function applySeriesSummary(dir, before) {
  const s = await seriesOf(dir);
  const draft = p(dir, FINAL_DIR, '系列制作规范_更新稿.md'), sum = p(dir, FINAL_DIR, '本集经验总结.md');
  const st = await fs.stat(draft).catch(() => null);
  if (!st || st.mtimeMs < before) return { ok: false, reason: '写作模型没有写出「系列制作规范_更新稿.md」' };
  await fs.mkdir(path.join(s.dir, '历史'), { recursive: true });
  await fs.mkdir(path.join(s.dir, '各集总结'), { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13).replace('T', '-');
  if (await fs.access(s.rules).then(() => true, () => false)) await fs.copyFile(s.rules, path.join(s.dir, '历史', `制作规范_${stamp}.md`));
  await fs.copyFile(draft, s.rules);
  if (await fs.access(sum).then(() => true, () => false)) await fs.copyFile(sum, path.join(s.dir, '各集总结', `${path.basename(dir)}.md`));
  const st2 = await readState(dir); st2.seriesSummarizedAt = Date.now(); await writeState(dir, st2);
  return { ok: true, series: s.name, rules: s.rules };
}
export async function seriesInfo(dir) {
  const s = await seriesOf(dir);
  const st = await readState(dir).catch(() => ({}));
  const txt = await fs.readFile(s.rules, 'utf8').catch(() => '');
  const stat = await fs.stat(s.rules).catch(() => null);
  const eps = await fs.readdir(path.join(s.dir, '各集总结')).catch(() => []);
  return { name: s.name, dir: s.dir, rules: s.rules, content: txt, updatedAt: stat?.mtimeMs || 0, summarizedAt: st.seriesSummarizedAt || 0, episodes: eps.filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')) };
}

export function sequelGuide(st) {
  const s = st.sequelOf;
  if (!s) return '';
  const title = typeof s === 'string' ? s : s.name;
  if (!title) return '';
  // Portable projects retain continuity, but never discover a previous episode
  // from a coincidentally matching directory. Only use an explicitly added ref.
  const picked = Array.isArray(st.refDirs) && st.refDirs.find((d) =>
    typeof d === 'string' && path.isAbsolute(d) && path.basename(d) === title);
  const dir = s.dir || picked;
  if (!dir) return `
## 本集承接《${title}》

上一集尚未关联本机文件夹。请依据本集已有文档、对话和用户明确提供的参考资料创作，别自行搜索或猜测旧目录。
确实需要核对上一集时，请提醒用户在创作对话中点击「＋」→「添加参考文件夹」，选择上一集项目目录。
`;
  return `
## 本项目是续集（上一集：《${title}》，文件夹 ${dir}，只读）

开始写任何文档之前，先读上一集，保证连续性：
1. 上一集的 \`剧本/剧本.md\`、\`提示词/\` 下全部文档、\`最终文档/\` 里的记录与规范类文档（比如剧本记录、制作规范、返工记录）。
2. 从中整理并沿用：世界观与规则、人物设定与外形、上一集结尾时每个人物的状态（伤势、装备、所在位置、关系）、未解决的线索、画风与镜头规范、提示词写法、连续性锁短语。
3. 本集的连续性锁短语、人物名称与上一集保持完全一致；新增的才新写。
4. 第一次回复时，先用几句话告诉用户你承接了哪些内容（上一集结尾状态、沿用的规范），再按用户给的本集内容开始写。
5. 不要擅自改动上一集已经确定的设定；需要改时先问用户。
`;
}

function reuseGuide(sources, refDirs, sequelOf) {
  const keep = new Set([...(refDirs || []), sequelOf?.dir].filter(Boolean).map((d) => path.resolve(d).toLowerCase()));
  const list = sources.filter((s) => keep.has(path.resolve(s.dir).toLowerCase()));
  if (!list.length) return '';
  const lines = list.flatMap((s) => s.recs.sort((a, b) => a.n - b.n).map((r) => `- ${s.project} / 图片${r.n} · ${r.name}${r.pass ? '' : '（验收未通过）'}`)).slice(0, 120);
  return `
## 已经生成好的图片（可直接复用，不用再花钱生成）

${lines.join('\n')}

- 本项目需要的人物、场景、道具，如果外观与上面某张图**完全相同**（同一造型、同一状态），在《图片提示词》里照常写这个条目（名称尽量与原图一致），并在条目里加一行 \`复用：项目名 / 图片N\`（例：\`复用：${list[0].project} / 图片${list[0].recs[0].n}\`），工作台生图时会直接复制那张图，不重新生成。
- 造型或状态变了（受伤、换装、换季等）就不要写"复用："，按新状态写提示词，可以在"参考："里写明参照哪张旧图的外观。
- 复用的图在本项目里有自己的 @图片N 编号，其他文档照常引用本项目的编号。
`;
}

// 下一个"新项目N"的名字
export async function nextName(root) {
  const names = await fs.readdir(root).catch(() => []);
  const nums = names.map((n) => n.match(/^新项目(\d+)$/)?.[1]).filter(Boolean).map(Number);
  return `新项目${nums.length ? Math.max(...nums) + 1 : 1}`;
}

export async function renameProject(root, from, to) {
  if (running.has(from)) throw new Error('这个项目正在运行，等它结束或先停止再改名。');
  if (!validName(to)) throw new Error('项目名需符合 Windows 文件夹命名规则，最多 80 个字符。');
  if (from === to) return;
  const src = p(root, from), dest = p(root, to);
  if (await fs.access(dest).then(() => true, () => false)) throw new Error('已经有同名项目了，换个名字吧。');
  try { await fs.rename(src, dest); }
  catch (e) { throw new Error(/EPERM|EBUSY|EACCES/.test(e.code) ? '改名失败：项目文件夹或里面的文件正被其他程序打开（比如资源管理器、Word），关掉后再试。' : e.message); }
  // 文件夹路径变了，模型的会话记录对不上新路径：下一轮新开会话，并把最近对话带过去
  const st = await readState(dest);
  st.session = { id: null, started: false };
  st.codexSession = { id: null, started: false };
  st.geminiSession = { id: null, started: false };
  st.agySession = { id: null, started: false };
  st.agySessions = {};
  await writeState(dest, st);
}

// 删除 = 移到回收站（可恢复）
export async function deleteProject(root, name) {
  if (running.has(name)) throw new Error('这个项目正在运行，先停止再删除。');
  const dir = p(root, name);
  if (process.platform === 'win32') {
    const { spawn } = await import('node:child_process');
    const ps = `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory('${dir.replace(/'/g, "''")}', 'OnlyErrorDialogs', 'SendToRecycleBin')`;
    await new Promise((resolve, reject) => {
      const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
      let err = '';
      c.stderr.on('data', (d) => (err += d));
      c.on('error', reject);
      c.on('close', (code) => (code === 0 ? resolve() : reject(new Error('删除失败：文件夹可能正被其他程序打开。' + err.slice(0, 200)))));
    });
  } else {
    await fs.rm(dir, { recursive: true, force: true });
  }
  if (await fs.access(dir).then(() => true, () => false)) throw new Error('删除失败：文件夹可能正被其他程序打开，关掉后再试。');
}

export const readState = (dir) => readJson(p(dir, META, '状态.json'), { session: { id: null, started: false }, phase: '对话', images: { items: {}, progress: '' }, finalRel: null });
const writeState = (dir, st) => writeJson(p(dir, META, '状态.json'), st);
export const readMessages = (dir) => readJson(p(dir, META, '对话.json'), []);
const writeMessages = (dir, m) => writeJson(p(dir, META, '对话.json'), m);

async function docStats(dir) {
  const out = {};
  for (const d of DOCS) {
    const s = await fs.stat(p(dir, d.file)).catch(() => null);
    out[d.key] = s && s.size > 0 ? s.mtimeMs : 0;
  }
  return out;
}

// 每份 .md 旁边同步一份 Word（.docx）：没有或比 .md 旧就重新生成。返回因 Word 正打开而没更新的文档名
export async function syncDocx(dir) {
  if (!await autoSyncDocxEnabled()) return [];
  const st = await readState(dir);
  const items = DOCS.map((d) => ({ title: d.title, file: d.file }));
  if (st.finalRel) items.push({ title: '最终文档', file: st.finalRel });
  const locked = [];
  for (const it of items) {
    try { if (!(await automaticWord(dir, it.file, true))) locked.push(it.title); } catch (e) { console.error('生成 Word 失败', it.file, e.message); }
  }
  return locked;
}

export async function readDocs(dir) {
  const o = {};
  for (const d of DOCS) o[d.key] = await fs.readFile(p(dir, d.file), 'utf8').catch(() => '');
  return o;
}

export async function check(dir) {
  const t = await readDocs(dir);
  const r = autocheck({ assets: t.image, blocking: t.storyboard, storyboard: t.video, sound: t.sound });
  // 流程里停用的文档不核对
  const files = new Set(DOCS.map((d) => d.file));
  r.issues = r.issues.filter((i) => files.has(i.file));
  r.errors = r.issues.filter((i) => i.level === 'error').length;
  r.ok = r.errors === 0;
  return r;
}

export async function overview(dir, name) {
  if (!isRunning(name)) await syncDocx(dir).catch(() => {});
  const st = await readState(dir);
  const stats = await docStats(dir);
  return {
    name, dir,
    running: isRunning(name),
    live: running.get(name)?.kind === 'chat' ? running.get(name).live : null,
    phase: st.phase,
    messages: await readMessages(dir),
    docs: DOCS.map((d) => ({ key: d.key, title: d.title, file: d.file, mtime: stats[d.key] })),
    images: st.images,
    finalRel: st.finalRel,
    viral: await fs.access(p(dir, '拆解', '爆款拆解.md')).then(() => true, () => false),
    videoModel: V.modelOf(st.videoModel),
    refDirs: st.refDirs || [],
    sequelOf: st.sequelOf ? { name: st.sequelOf.name, episode: st.sequelOf.episode } : null,
    acceptance: st.acceptance ? { total: st.acceptance.total, grade: st.acceptance.grade, verdict: st.acceptance.verdict, at: st.acceptance.at } : null,
    check: await check(dir),
  };
}

async function logger(dir) {
  const file = p(dir, META, '运行日志.txt');
  return (text) => fs.appendFile(file, text, 'utf8').catch(() => {});
}

async function snapshot(dir) {
  const dest = p(dir, META, '版本', new Date().toISOString().replace(/[:.]/g, '-'));
  for (const d of DOCS) {
    const src = p(dir, d.file);
    if (await fs.access(src).then(() => true, () => false)) {
      await fs.mkdir(path.dirname(p(dest, d.file)), { recursive: true });
      await fs.copyFile(src, p(dest, d.file));
    }
  }
}

// 本项目的视频模型与"生成组"格式要求（附加在工作说明末尾）
function videoGuide(m) {
  return `
## 本项目的视频模型：${m.name}（每组 ${m.min}–${m.max} 秒）

视频提示词按"生成组"组织：一组就是在视频模型里生成一次的一段视频，组内包含若干分镜。
- 每组总时长必须在 ${m.min}–${m.max} 秒之间；按剧情节拍和场景切分，尽量让一组讲完一个完整的小段落，不要把连续动作拆到两组之间。
- 视频提示词文档格式：
  - "# 视频提示词"之后先写公共设定（风格、画幅、声音规则等，所有组共用）；
  - 每组一个二级标题"## 第N组（a秒到b秒）"，紧接一行"参考图：@图片1、@图片2"写明这一组要上传的图，可再写几句本组说明（场景、连续性交接）；
  - 组内每个分镜一个三级标题"### 分镜X（a秒到b秒）"，分镜编号和时间全片连续；
  - 分镜正文里的时间写全片时间，工作台复制时会自动换算成组内从 0 开始的时间。
  - 每句台词写成「角色名（画内/画外，语气）："台词"」，角色名用剧本里的名字。工作台靠这个格式识别这一组谁在说话，自动带上该角色的声线参考（项目的 声线/ 文件夹），所以不要省略角色名。
`;
}

// Gemini 健康状况（补丁）：连续失败两次后，30 分钟内直接用 Opus，免得每次都先等 Gemini 重试失败
const geminiHealth = { fails: 0, skipUntil: 0 };
// Claude 额度状况（补丁）：5 小时 / 每周额度用完后，到恢复时间之前直接用备用的 Gemini，不再先撞一次额度墙
const claudeHealth = { limitedUntil: 0, resetText: '' };
const CLAUDE_LIMIT = /usage.?limit|hit your .{0,20}limit|limit reached|rate.?limit|429|overloaded|529|额度/i;
// 从 "You've hit your 5-hour limit · resets 2:10pm (Asia/Shanghai)" 里算出恢复时间；算不出就按 1 小时后再试
function claudeResetAt(msg) {
  const m = /resets\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(String(msg));
  if (!m) return { at: Date.now() + 60 * 60_000, text: '约 1 小时后再试' };
  let h = Number(m[1]) % 12; if ((m[3] || '').toLowerCase() === 'pm') h += 12; if (!m[3] && Number(m[1]) === 12) h = 12;
  const d = new Date(); d.setHours(h, Number(m[2] || 0), 0, 0);
  if (d.getTime() < Date.now() - 60_000) d.setDate(d.getDate() + 1);
  return { at: d.getTime() + 60_000, text: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} 恢复` };
}

// ---------- 省额度的工作习惯（写进 CLAUDE.md）----------
// 只管"怎么读写文件"，不管内容怎么写：读写的文字会一直留在对话里，之后每次调用都重发一遍
const SAVE_GUIDE = `

## 省额度的工作习惯（只影响读写文件的方式，不影响内容质量）

对话里出现过的文字，之后每一步都会重新发送一遍，所以：
1. 修改已有文档用 Edit，不要用 Write 整份重写。只有新建文档，或改动超过全文一半时，才整份 Write。
2. Edit 的 old_string 只取能唯一定位的最短原文（通常一两行）。要换掉一大段时，按小节分几次 Edit，每次只替换真正要改的句子，不要把整节原文塞进 old_string。
3. 读文件先用 Grep 找到位置，再用 Read 的 offset/limit 只读需要的段落。本次对话里已经读过、之后没被改过的文件不要再整份读一遍。
4. 写完文档后，给用户的回复只说改了哪些地方、为什么改，不要把文档内容再贴一遍。
5. 需要核对全文一致性（比如台词有没有被改动）时可以整份读，这一条以质量优先。
6. 新建很长的文档（分镜、视频提示词这类几万字的）时，分几次写入：先写前面的部分（如空间站位、镜头表）保存，再分 2–3 次把后面的内容追加进去。不要试图一次输出全部内容，否则可能超出单次输出上限而失败。
`;

// ---------- 写作模型"自动"：创作用 Opus，杂活用 Sonnet ----------
// 每切换一次模型，Claude 要把对话重新读一遍（缓存按模型分开），所以说不清的短消息沿用上一轮的模型，不来回切
const CREATIVE = /(写|创作|重写|改写|润色|续写|扩写|构思|设计|台词|对白|剧本|剧情|情节|故事|人物|角色|世界观|钩子|开头|结尾|反转|分镜|提示词|配乐|音乐|风格|画风|审美|气质|形象|服装|服饰|造型|外观)/;
// 台词、剧情这类核心内容，哪怕只是"改一下"也用 Opus；纯机械的活（错别字、编号、格式）除外
const AUTO_CORE = /(台词|对白|剧本|剧情|情节|世界观|钩子|反转|口音|方言)/;
const MECH = /(错别字|标点|格式|排版|编号|文件名|路径|重命名|导出|复制)/;
const CHORE = /(检查|核对|对照|对一下|整理|排版|格式|列出|列一下|统计|汇总|查一下|查找|找一下|看看|是什么|为什么|什么意思|怎么用|删掉|删除|去掉|替换|改成|换成|编号|错别字|标点|路径|文件名|重命名|导出|复制)/;
const FOLLOW = /^(继续|接着|好的?|可以|行|ok|嗯|对|是的?|没问题|就这样|按你说的|照做|同意)[\s，。！!,.]*$/i;
export function pickAutoModel(prompt, meta = {}, prevModel = '') {
  if (meta.seriesSummary) return { model: 'opus', why: '本集复盘总结' };
  if (meta.fixImages || meta.acceptRework) return { model: 'sonnet', why: '按验收意见返工' };
  if (meta.viral) return { model: 'sonnet', why: '视频拆解分析' };
  const text = String(prompt || '');
  if (meta.annotate) {
    const whole = /【整体修改意见】/.test(text);
    return CREATIVE.test(text.replace(/【[^】]*】|选中的原文：「[^」]*」/g, '')) || whole ? { model: 'opus', why: '按意见改写文档' } : { model: 'sonnet', why: '局部小改' };
  }
  const t = text.trim();
  if (FOLLOW.test(t) && prevModel) return { model: prevModel, why: '接着上一轮' };
  const creative = CREATIVE.test(t), chore = CHORE.test(t);
  if (creative && !chore) return { model: 'opus', why: '创作类' };
  if (chore && !creative) return { model: 'sonnet', why: '整理检查类' };
  if (creative && chore && MECH.test(t)) return { model: 'sonnet', why: '机械性修改' };
  if (creative && chore && AUTO_CORE.test(t)) return { model: 'opus', why: '改台词/剧情' };
  if (creative && chore) return t.length > 120 ? { model: 'opus', why: '创作类（要求较多）' } : { model: 'sonnet', why: '小改动' };
  if (t.length > 300) return { model: 'opus', why: '长要求' };
  return { model: prevModel || 'sonnet', why: prevModel ? '沿用上一轮' : '一般问题' };
}

// ---------- 智影工作室智能分工（品质优先）：按创作阶段路由到主笔 / 副手 / 拆解 / 机械杂活 ----------
const GEM_NEW = /(写|生成|创作|续写|新建|做一份|出一版|拆解|规划|设计|构思)/;
const GEM_BIG = /(重写|重做|重置|推翻|从头|整场|整集|全部重|完全不行|重新设计|整体)/;
const GEM_CORE_VIDEO = /(剧本|大纲|剧情|情节|世界观|台词|对白|钩子|反转|分镜|站位|空间圣经|连续性锁|运镜|光影|动作逻辑|穿帮|人物设定|角色设定|复盘|总结)/;
const GEM_MECH_ONLY = /(错别字|标点|格式|排版|编号|文件名|路径|重命名|导出|复制)/;
const GEM_EDIT = /(改|修改|调整|删|去掉|替换|换成|补充|加一|添加|润色|优化|微调|扩写|核对|检查|对照|整理|格式|错别字|编号|为什么|怎么|吗|？|\?)/;

const ROLE_TITLES = {
  director: '主笔 / 导演',
  executor: '副手 / 执行',
  decomposer: '参考片拆解',
  inspector: '作品检查',
  chore: '机械整理',
};

export function pickStudioRole(prompt, meta = {}, prevRole = '', team = DEFAULT_TEAM) {
  const cfgTeam = { ...DEFAULT_TEAM, ...(team || {}) };
  const make = (role, why) => ({
    role,
    roleTitle: ROLE_TITLES[role] || role,
    model: cfgTeam[role] || cfgTeam.director,
    why,
  });
  const t = String(prompt || '').trim();
  const stripped = t.replace(/【[^】]*】|选中的原文：「[^」]*」/g, '').trim();
  if (meta.seriesSummary) return make('director', '本集复盘总结');
  if (meta.viral) return make('decomposer', '参考片拆解');
  if (meta.fixImages || meta.acceptRework) return make('executor', '按验收意见返工');
  if (GEM_BIG.test(t)) return make('director', '整体重写');
  if (meta.annotate) {
    const whole = /【整体修改意见】/.test(t);
    if (whole || GEM_CORE_VIDEO.test(stripped)) return make('director', '核心逻辑 / 剧情改稿');
    if (GEM_MECH_ONLY.test(stripped) && cfgTeam.choreFast !== false) return make('chore', '纯格式 / 编号微调');
    return make('executor', '划词精修');
  }
  if (FOLLOW.test(t) && prevRole && cfgTeam[prevRole]) return make(prevRole, '接着上一轮');
  if (GEM_MECH_ONLY.test(t) && !GEM_CORE_VIDEO.test(t) && !GEM_NEW.test(t) && cfgTeam.choreFast !== false) {
    return make('chore', '纯错别字 / 格式整理');
  }
  const isNew = GEM_NEW.test(t), isEdit = GEM_EDIT.test(t);
  if (isNew && !isEdit) return make('director', '新写文档');
  if (GEM_CORE_VIDEO.test(t) && (isNew || t.length > 160)) return make('director', '核心剧本 / 分镜逻辑');
  if (isNew && isEdit) return t.length > 260 ? make('director', '多处创作修改') : make('executor', '扩写与局部修改');
  if (isEdit) return make('executor', '局部修改 / 核对');
  return t.length > 240 ? make('director', '长要求规划') : make('executor', '常规协作');
}

// 兼容旧导出名
export function pickGeminiLevel(prompt, meta = {}, prevLevel = '') {
  const mapped = prevLevel === 'high' ? 'director' : prevLevel === 'medium' ? 'executor' : '';
  const r = pickStudioRole(prompt, meta, mapped);
  return { level: r.role === 'director' || r.role === 'decomposer' ? 'high' : 'medium', why: r.why };
}
// 给 Gemini 的补充说明：它每改一处都要先长考，所以修改时一次改一整节，减少来回次数
const AGY_NOTE = `

## 给 Gemini 的补充（优先于上面"省额度的工作习惯"第 2 条）
修改文档时，一次替换一整节（比如整个"## 第N组"或整张镜头表），不要拆成很多次小改动；每改一次都要重新思考一遍，次数越多越慢。
`;

// 一轮对话。display：显示在对话里的用户消息；prompt：实际发给 Claude 的内容
export async function chat(cfg, name, dir, { display, prompt, meta, tools }) {
  if (running.has(name)) throw new Error('模型正在处理上一条，请稍等或先点"停止"。');
  const st = await readState(dir);
  if (st.phase === '生图中') throw new Error('正在生图，暂时不能对话。');
  const ac = new AbortController();
  const liveSnap = { focus: '', checklist: null, timeline: [], streaming: '' };
  running.set(name, { kind: 'chat', ac, live: liveSnap });
  const pushLive = (ev) => {
    if (ev.type === 'delta') {
      liveSnap.streaming += ev.text || '';
    } else if (ev.type === 'text') {
      liveSnap.streaming = '';
      const t = String(ev.text || '').trim();
      if (t) liveSnap.timeline.push({ kind: 'say', text: t, at: Date.now() });
    } else if (ev.type === 'tool') {
      liveSnap.focus = ev.text || liveSnap.focus;
      liveSnap.timeline.push({ kind: 'tool', text: ev.text, at: Date.now() });
    } else if (ev.type === 'focus') {
      liveSnap.focus = ev.text || '';
    } else if (ev.type === 'checklist') {
      liveSnap.checklist = ev.items || null;
    }
    emit('stream', { name, ...ev });
  };
  const startedAt = Date.now(); // 补丁：系列总结用来判断更新稿是不是这一轮写的
  const messages = await readMessages(dir);
  const userMsg = { role: 'user', text: display, time: now(), ...(meta || {}) };
  messages.push(userMsg);
  await writeMessages(dir, messages);
  emit('message', { name, msg: userMsg });
  emit('running', { name, running: 'chat' });

  const before = await docStats(dir);
  await snapshot(dir);
  // 每轮都写入最新的工作说明，老项目也能用上改进后的规则
  await fs.mkdir(p(dir, '.claude'), { recursive: true });
  // 参考文件夹：扫描、Office 转文字、写索引（失败不影响对话）
  const refDirs = st.refDirs || [];
  let refText = '';
  if (refDirs.length) {
    try {
      const r = await prepareRefs(dir, refDirs, META);
      refText = refGuide(refDirs.filter((d, i) => !r.folders[i]?.missing), r.indexRel);
      const miss = r.folders.filter((f) => f.missing).map((f) => f.dir);
      if (miss.length) pushLive({ type: 'tool', text: `参考文件夹找不到了：${miss.join('、')}` });
    } catch (e) { console.error('参考文件夹', e.message); }
  }
  // 补丁：项目文件夹里直接放的 Word / Excel / PPT 也转成文字版，并告诉模型去哪里读
  try { refText += await prepareProjectOffice(dir, META); } catch (e) { console.error('项目内 Office 文件', e.message); }
  // 续集 / 参考文件夹里的项目已经生成过的图：告诉模型沿用名称、写"复用："，工作台直接复制，不重画
  let reuseText = '';
  try { reuseText = sequelGuide(st) + reuseGuide(await imageSources(dir, refDirs), refDirs, st.sequelOf); } catch (e) { console.error('复用图片清单', e.message); }
  let seriesText = ''; try { seriesText = await seriesGuide(dir); } catch (e) { console.error('系列规范', e.message); } // 补丁：系列制作规范
  const projectMeta=await readJson(p(dir,META,'project.json'),{});
  const formatHint=['9:16','16:9','1:1','3:4'].includes(projectMeta.aspectRatio)?'\n此项目的默认画幅为 '+projectMeta.aspectRatio+'，后续按用户指定的画幅调整。\n':'';
  const fullGuide = GUIDE + formatHint + videoGuide(V.modelOf(st.videoModel)) + SAVE_GUIDE + seriesText + refText + reuseText;
  await fs.writeFile(p(dir, '.claude', 'CLAUDE.md'), fullGuide, 'utf8');
  await syncSkillsTo(p(dir, SKILLS)).catch((e) => console.error('同步 skill 失败', e.message)); // 技能库改动立即生效
  // 写作模型：Claude（默认）、Codex 或 Gemini。各自保留会话；切换后把最近几轮对话带给新模型，保证接得上
  const engine = ['codex', 'gemini', 'agy'].includes(cfg.writer?.engine) ? cfg.writer.engine : 'claude';
  if (!st.codexSession) st.codexSession = { id: null, started: false };
  if (!st.geminiSession) st.geminiSession = { id: null, started: false };
  // 先确定本轮实际要用的 agy 模型（智能分工提前路由，才能按模型系列分桶保留会话！）
  const prevBots = messages.filter((m) => m.role === 'assistant');
  let turnCfg = cfg, autoPick = null, rolePick = null;
  if (engine === 'agy' && cfg.agyWriter?.auto) {
    const prevRole = prevBots.at(-1)?.roleKey || '';
    rolePick = pickStudioRole(meta?.annotate ? prompt : display, meta || {}, prevRole, cfg.agyWriter.team);
    turnCfg = { ...cfg, agyWriter: { ...cfg.agyWriter, model: rolePick.model } };
  }
  const activeAgyModel = engine === 'agy' ? turnCfg.agyWriter?.model : '';
  const fam = (m) => String(m || '').replace(/-(low|medium|high|xhigh)$/, '');
  const activeAgyFam = fam(activeAgyModel);
  if (!st.agySessions || typeof st.agySessions !== 'object') st.agySessions = {};
  if (st.agySession?.id && st.agySession.model && !st.agySessions[fam(st.agySession.model)]) {
    st.agySessions[fam(st.agySession.model)] = st.agySession;
  }
  if (engine === 'agy') {
    const bucket = st.agySessions[activeAgyFam];
    st.agySession = bucket ? { ...bucket, model: activeAgyModel } : { id: null, started: false, model: activeAgyModel };
  } else if (!st.agySession) {
    st.agySession = { id: null, started: false, model: cfg.agyWriter?.model };
  }
  // 防卡死：发消息前自动检查 Antigravity 会话体积（如读入多个大视频导致会话超过 40 MB），超标则自动换新轻量会话并衔接最近对话
  let bloatNote = '';
  if (engine === 'agy' && st.agySession?.started && st.agySession?.id) {
    const bloat = await agySessionBloat(st.agySession.id);
    if (bloat.bloated) {
      st.agySession = { id: null, started: false, model: activeAgyModel };
      st.agySessions[activeAgyFam] = st.agySession;
      bloatNote = `当前对话记忆过大（${bloat.totalMB} MB），已自动开启轻量新会话并衔接最近进度`;
    }
  }
  const session = engine === 'codex' ? st.codexSession : engine === 'gemini' ? st.geminiSession : engine === 'agy' ? st.agySession : st.session;
  const recentPrompt = prevBots.length
    ? `【说明】这是一个进行中的项目，下面是最近的对话，供你接上进度（已有文档以项目里的文件为准）：\n${messages.slice(0, -1).slice(-8).map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.text || '').slice(0, 600)}`).join('\n')}\n\n【用户这次的消息】\n${prompt}`
    : prompt;
  let fullPrompt = prompt;
  // 换了模型系列，或会话是新开的（如项目改过名、或记忆过大自动换新）但之前聊过 → 带上最近对话
  const prevEngine = prevBots.at(-1)?.engine || 'claude';
  const switchedFam = engine === 'agy' && prevBots.length && prevEngine === 'agy' && fam(prevBots.at(-1)?.model) !== activeAgyFam;
  if (prevBots.length && (prevEngine !== engine || switchedFam || !session.started)) {
    fullPrompt = recentPrompt;
  }
  // Codex 不读 CLAUDE.md：每轮在提示词前带上参考文件夹说明
  if (engine === 'codex' && refText) fullPrompt = `${refText.trim()}\n\n---\n\n${fullPrompt}`;
  // Gemini 也不读 CLAUDE.md：新会话第一轮带完整工作说明（含参考文件夹），之后每轮带参考文件夹说明
  if ((engine === 'gemini' || engine === 'agy') && session.started && refText) fullPrompt = `${refText.trim()}\n\n---\n\n${fullPrompt}`;
  // 已经开着的 Gemini / Codex 对话只在开头收过一次工作说明：系列规范更新后（或这个对话还没见过它），把规范补发一次
  if ((engine === 'agy' || engine === 'gemini' || engine === 'codex') && seriesText) {
    const ver = (await fs.stat((await seriesOf(dir)).rules).catch(() => null))?.mtimeMs || 0;
    if (!session.started && engine !== 'codex') session.seriesVer = ver; // 新对话：第一轮的工作说明里已经带了
    else if (session.seriesVer !== ver) { fullPrompt = `${seriesText.trim()}\n\n---\n\n${fullPrompt}`; session.seriesVer = ver; }
  }
  // 已经开着的非 Claude 对话收不到新版工作说明，每轮补一句极简提醒（不占多少额度）
  if (engine === 'agy' && session.started) {
    fullPrompt += '\n\n（工作方式提醒：① 修改时一次替换一整节，新写长文档分 2–3 次写入；② 动手前先用一句中文说明要做什么，阶段切换或连续操作多步时同步进展；③ 2 步及以上任务用 update_steps 实时维护并打勾工作清单，完成后自检无误再回复。）';
  } else if ((engine === 'gemini' || engine === 'codex') && session.started) {
    fullPrompt += '\n\n（工作方式提醒：动手前用一句中文说明要做什么，关键进展主动播报；2 步及以上任务先用清单工具或在独立一行用 [[STEPS: in_progress|步骤1; pending|步骤2]] 实时更新工作清单，完成后自检再回复。）';
  }
  const log = await logger(dir);
  log(`\n\n===== ${new Date().toLocaleString()} 用户 =====\n${fullPrompt}\n===== ${{ codex: 'Codex', gemini: 'Gemini', agy: 'Antigravity' }[engine] || 'Claude'} =====\n`);
  const steps = [];
  if (bloatNote) { steps.push(bloatNote); pushLive({ type: 'tool', text: bloatNote }); log(`[${bloatNote}]\n`); }
  let reply = '', error = null, usage = null;
  // 自动选模型播报（Claude 自动 或 智影智能分工）
  if (engine === 'claude' && cfg.writer?.auto) {
    const prevModel = prevBots.at(-1)?.model || '';
    autoPick = pickAutoModel(meta?.annotate ? prompt : display, meta || {}, prevModel);
    turnCfg = { ...cfg, claude: { ...cfg.claude, model: autoPick.model } };
    const label = `自动选择：${autoPick.model === 'opus' ? 'Opus' : 'Sonnet'}（${autoPick.why}）`;
    steps.push(label);
    pushLive({ type: 'tool', text: label });
    log(`[${label}]\n`);
  }
  if (engine === 'agy' && rolePick) {
    const label = `自动选择：${rolePick.roleTitle} · ${formatAgyModelLabel(rolePick.model)}（${rolePick.why}）`;
    steps.push(label);
    pushLive({ type: 'tool', text: label });
    log(`[${label}]\n`);
  }
  const images = [
    ...(meta?.attachments || []).filter((r) => assetKind(r) === 'image').map((r) => p(dir, r)),
    ...(meta?.videoSheets || []).map((r) => p(dir, r)), // 视频附件的关键帧联系表
  ];
  const onEvent = (ev) => {
    if (ev.type === 'tool') steps.push(ev.text);
    if (ev.type === 'usage') usage = ev;
    pushLive(ev);
  };
  let usedEngine = engine, usedModel = autoPick?.model;
  // Gemini 连续出故障时，接下来一段时间直接用 Opus，不再每次先等 Gemini 失败
  const canSwitchWriter=cfg.writer?.allowFallback===true;
  const geminiDown = canSwitchWriter && (engine === 'gemini' || engine === 'agy') && Date.now() < geminiHealth.skipUntil;
  // Gemini 出故障（不是用户手动停止）→ 自动改用 Claude Opus 接着做这一轮
  const fallbackToOpus = async (why) => {
    const note = why;
    steps.push(note); pushLive({ type: 'tool', text: note }); log(`\n[${note}]\n`);
    const recent = messages.slice(0, -1).slice(-8).map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.text || '').slice(0, 600)}`).join('\n');
    const fbPrompt = `【说明】这是一个进行中的项目。这一轮本来由另一个模型（Gemini）处理，它出了故障，可能已经改了一半文件：请先检查相关文档的当前内容，再接着完成。下面是最近的对话（已有文档以项目里的文件为准）：\n${recent}\n\n【用户这次的消息】\n${prompt}`;
    const fbCfg = { ...cfg, writer: { ...cfg.writer, env: { ANTHROPIC_BASE_URL: '', ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_API_KEY: '', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' } }, claude: { ...cfg.claude, model: 'opus' } };
    reply = await claudeTurn(fbCfg, { cwd: dir, session: st.session, prompt: fbPrompt, signal: ac.signal, log, images, tools, addDirs: refText ? refDirs : [], onEvent });
    usedEngine = 'claude'; usedModel = 'opus'; error = null;
  };
  // Claude 当主力时：额度用完或出故障 → 按备胎链接力（Google 订阅的 Opus 5.5 → Gemini 4 Neon → 公司 Gemini）
  const chain = canSwitchWriter && engine === 'claude' ? (cfg.backups || []) : [];
  const backup = chain.length ? { label: chain[0].label } : null;
  const claudeDown = !!backup && Date.now() < claudeHealth.limitedUntil;
  const fallbackToGemini = async (why) => {
    steps.push(why); pushLive({ type: 'tool', text: why }); log(`\n[${why}]\n`);
    const recent = messages.slice(0, -1).slice(-8).map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.text || '').slice(0, 600)}`).join('\n');
    const bPrompt = `【说明】这是一个进行中的项目，平时由 Claude 处理，它的额度暂时用完了，这一轮由你接手。可能有文件改到一半：请先检查相关文档的当前内容，再接着完成。下面是最近的对话（已有文档以项目里的文件为准）：\n${recent}\n\n【用户这次的消息】\n${prompt}`;
    let prev = null;
    for (const [i, b] of chain.entries()) {
      const last = i === chain.length - 1;
      const key = b.engine === 'agy' ? 'agySession' : 'geminiSession';
      // 换了引擎或模型就新开会话；同一个备胎连续顶班时续接
      if (!st[key] || st[key].model !== b.model) st[key] = { id: null, started: false, model: b.model };
      const sess = st[key];
      const p2 = sess.started && refText ? `${refText.trim()}\n\n---\n\n${bPrompt}` : bPrompt;
      const bCfg = { ...cfg, claude: { ...cfg.claude, timeoutMinutes: last ? cfg.claude.timeoutMinutes : 10 }, writer: { ...cfg.writer, engine: b.engine, env: b.env }, geminiWriter: { model: b.model }, agyWriter: { model: b.model } };
      try {
        if (prev) { const t = `${prev} 没接上，换 ${b.label} 接着做`; steps.push(t); pushLive({ type: 'tool', text: t }); log(`\n[${t}]\n`); }
        const fn = b.engine === 'agy' ? agyTurn : geminiTurn;
        reply = await fn(bCfg, { cwd: dir, session: sess, prompt: p2, signal: ac.signal, log, guide: fullGuide, images, addDirs: refText ? refDirs : [], onEvent });
        usedEngine = b.engine; usedModel = b.model; error = null;
        return;
      } catch (e) { if (last || ac.signal.aborted) throw e; prev = b.label; }
    }
  };
  try {
    if (geminiDown) {
      await fallbackToOpus(`Gemini 刚才连续出故障，这一轮直接用 Claude Opus（${Math.ceil((geminiHealth.skipUntil - Date.now()) / 60000)} 分钟后再试 Gemini）`);
    } else if (claudeDown) {
      await fallbackToGemini(`Claude 额度用完了（${claudeHealth.resetText}），这一轮由 ${backup.label} 顶上`);
    } else {
      const turn = engine === 'codex' ? codexTurn : engine === 'gemini' ? geminiTurn : engine === 'agy' ? agyTurn : claudeTurn;
      reply = await turn(turnCfg, { cwd: dir, session, prompt: fullPrompt, freshPrompt: recentPrompt, signal: ac.signal, log, guide: engine === 'agy' ? fullGuide + AGY_NOTE : engine === 'gemini' ? fullGuide : GUIDE, images, tools, addDirs: refText ? refDirs : [], onEvent });
      if (engine === 'gemini' || engine === 'agy') geminiHealth.fails = 0;
      if (engine === 'agy') usedModel = turnCfg.agyWriter?.model;
    }
  } catch (e) {
    error = e.message;
    if (canSwitchWriter && (engine === 'gemini' || engine === 'agy') && !ac.signal.aborted && !geminiDown) {
      geminiHealth.fails++;
      if (geminiHealth.fails >= 2) geminiHealth.skipUntil = Date.now() + 30 * 60_000; // 连续两次失败：30 分钟内直接用 Opus
      try { await fallbackToOpus(`Gemini 出故障（${String(e.message).replace(/\s+/g, ' ').slice(0, 80)}），已自动改用 Claude Opus 接着做`); }
      catch (e2) { error = `Gemini 出故障：${error}\n改用 Claude Opus 也失败了：${e2.message}`; }
    } else if (backup && !ac.signal.aborted && !claudeDown) {
      const limited = CLAUDE_LIMIT.test(e.message);
      if (limited) { const r = claudeResetAt(e.message); claudeHealth.limitedUntil = r.at; claudeHealth.resetText = r.text; }
      const why = limited ? `Claude 额度用完了（${claudeHealth.resetText}），已自动改用 ${backup.label} 接着做；恢复前都由它顶上` : `Claude 出故障（${String(e.message).replace(/\s+/g, ' ').slice(0, 80)}），已自动改用 ${backup.label} 接着做`;
      try { await fallbackToGemini(why); }
      catch (e2) { error = `Claude：${error}\n改用 Gemini 也失败了：${e2.message}`; }
    }
  } finally {
    running.delete(name);
  }
  // 会话 ID 无论成败都要保存（失败的首轮也可能已建立会话）
  const st2 = await readState(dir);
  st2.session = st.session;
  st2.codexSession = st.codexSession;
  st2.geminiSession = st.geminiSession;
  st2.agySession = st.agySession;
  if (engine === 'agy') {
    st2.agySessions = { ...(st.agySessions || {}), [activeAgyFam]: st.agySession };
  }
  await writeState(dir, st2);

  const after = await docStats(dir);
  const changed = DOCS.filter((d) => after[d.key] && after[d.key] !== before[d.key]).map((d) => d.key);
  if (changed.length) {
    const locked = await syncDocx(dir).catch(() => []);
    if (locked.length) steps.push(`Word 版《${locked.join('》《')}》正在被打开，没能更新；关掉 Word 后会自动补上`);
  }
  // 补丁：「本集完成 · 总结经验」这一轮结束后，把系列制作规范更新稿装进系列文件夹
  if (meta?.seriesSummary && !error) { try { const r = await applySeriesSummary(dir, startedAt - 1000); steps.push(r.ok ? `已更新系列《${r.series}》制作规范（${r.rules}）` : r.reason); } catch (e) { steps.push('更新系列规范失败：' + e.message); } }
  if(!error&&!String(reply||'').trim()){
    if(changed.length)reply='已更新'+changed.map(key=>'《'+(docByKey(key)?.title||key)+'》').join('、')+'，请查看正文。';
    else error='本轮未收到写作内容，项目文档也没有更新。请检查写作账号及剩余额度后再决定是否重试。';
  }
  const botMsg = {
    role: 'assistant', engine: usedEngine, text: reply || '', time: now(), changed, steps, error, cost: usage?.cost,
    ...(usedModel ? { model: usedModel } : {}),
    ...(usedEngine === 'agy' && rolePick ? { roleKey: rolePick.role, roleLabel: rolePick.roleTitle, roleWhy: rolePick.why } : {}),
    ...(liveSnap.checklist?.length ? { checklist: liveSnap.checklist } : {}),
    ...(liveSnap.timeline.length ? { timeline: liveSnap.timeline } : {}),
  };
  const all = await readMessages(dir);
  all.push(botMsg);
  await writeMessages(dir, all);
  emit('message', { name, msg: botMsg });
  emit('running', { name, running: null });
  if (changed.length) emit('docs', { name, changed });
  return botMsg;
}

// items：划词意见；overall：对整份文档的修改意见（可二者都有）
export function annotatePrompt(docKey, items = [], overall = '') {
  const d = docByKey(docKey);
  const list = items.map((it, i) => `${i + 1}. 选中的原文：「${it.quote}」\n   修改意见：${it.note}`).join('\n');
  const parts = [`【修改意见】用户对文档给出了修改意见。\n文档：${d.title}（${d.file}）`];
  if (overall) parts.push(`【整体修改意见】（针对整份文档，可以大幅改写、调整结构，必要时整篇重写）\n${overall}`);
  if (list) parts.push(`【划词意见】（针对选中的文字）\n${list}`);
  parts.push(overall
    ? `请按以上意见修改 ${d.file}。整体意见优先：该重写的部分就重写，不必拘泥原文；划词意见同时落实。若影响其他文档（人物外观、锁面短语、@图片N 编号、镜头时间、站位等），同步修改，保持一致。完成后用两三句话说明改了什么。`
    : `请按这些意见修改 ${d.file}：只改相关部分，其余保持不变；若影响其他文档（人物外观、锁面短语、@图片N 编号、镜头时间、站位等），同步修改，保持一致。完成后用一两句话说明改了什么。`);
  return parts.join('\n\n');
}

export async function saveDoc(dir, key, text) {
  const d = docByKey(key);
  if (!d) throw new Error('未知文档');
  await snapshot(dir);
  await fs.mkdir(path.dirname(p(dir, d.file)), { recursive: true });
  await atomicDocument(p(dir, d.file), text);
  await automaticWord(dir, d.file).catch(() => {});
}

// 生图计划：每次都实时查看图片文件夹，告诉界面哪些图已经有了（继续生图时跳过）
export async function imagePlan(cfg, dir) {
  const st = await readState(dir);
  const list = await imageStatus(dir, st.images?.items || {});
  const jobs = list.map((s) => ({ n: s.job.n, name: s.job.name, size: s.job.size, refs: s.job.refs, status: s.status, pass: s.rec?.pass, rel: s.rec?.rel, reusedFrom: s.rec?.reusedFrom, userPicked: s.rec?.userPicked || null }));
  const count = (st) => jobs.filter((j) => j.status === st).length;
  const per = 1 + cfg.images.maxRegenRounds;
  return {
    count: jobs.length, done: count('done'), changed: count('changed'), unverified: count('unverified'), fresh: count('new'),
    maxCalls: jobs.length * per, perImage: per,
    model: cfg.images.model, quality: cfg.images.quality, jobs,
    drafts: await countDrafts(dir),
    // 别的项目里已经有、可以直接用的图（续集）；file 不发给界面，缩略图走 reuse-thumb
    reusable: (await findReusable(dir, st.refDirs || []).catch(() => [])).map(({ file, ...c }) => c),
  };
}

// 界面"从其他项目复用"：只复制，不花钱
export async function reuseImages(name, dir, ns) {
  if (running.has(name)) throw new Error('这个项目正在运行，请等它完成。');
  const st = await readState(dir);
  const log = await logger(dir);
  const done = await applyReuse(dir, ns, st.refDirs || [], log);
  st.images = st.images || { items: {} };
  st.images.items = st.images.items || {};
  for (const m of done) st.images.items[m.n] = { n: m.n, name: m.name, rel: m.rel, state: m.pass ? '通过' : '未通过', attempt: 0, ready: true, problems: m.problems, key: m.key, reusedFrom: m.reusedFrom, t: Date.now() };
  await writeState(dir, st);
  emit('images', { name, images: st.images, phase: st.phase });
  return done.length;
}
// ---------- 资产管理（补丁）：每张图的所有版本，用户自己选正式用哪一张 ----------
export async function assetLib(dir) { return listAssetLib(dir, await readManifest(dir)); }
export async function pickAsset(name, dir, n, versionRel) {
  if (running.get(name)?.kind === 'images') throw new Error('正在生图，等生图停下再换图。');
  n = Number(n);
  const man = Object.fromEntries((await readManifest(dir)).map((m) => [m.n, m]));
  const rec = await pickVersion(dir, n, versionRel, man[n], jobKey);
  man[n] = rec;
  await fs.writeFile(p(dir, IMG_DIR, '清单.json'), JSON.stringify(Object.values(man).sort((a, b) => a.n - b.n), null, 2), 'utf8');
  const st = await readState(dir);
  st.images = st.images || { items: {} };
  st.images.items = st.images.items || {};
  const old = st.images.items[n] || {};
  st.images.items[n] = { ...old, n, name: rec.name, rel: rec.rel, state: '通过', ready: true, problems: [], key: rec.key, userPicked: rec.userPicked, attempt: old.attempt || rec.attempts, t: Date.now() };
  if (st.images.rejected) st.images.rejected = st.images.rejected.filter((r) => r.n !== n);
  await writeState(dir, st);
  emit('images', { name, images: st.images, phase: st.phase });
  return rec;
}
export async function uploadAsset(dir, n, filename, stream) { return saveAssetUpload(dir, n, filename, stream); }
export async function changeAssetCat(dir, n, cat) { await setAssetCat(dir, n, cat); }

export async function reuseThumb(dir, n) {
  const st = await readState(dir);
  return (await findReusable(dir, st.refDirs || [])).find((c) => c.n === Number(n))?.file || null;
}

// 有问题的图（被安全审核拒绝 / 验收未通过），供界面列出
export async function problemImages(dir) {
  const st = await readState(dir);
  const items = st.images?.items || {};
  const out = new Map();
  for (const m of await readManifest(dir)) if (m.pass === false) out.set(m.n, { n: m.n, name: m.name, kind: '未通过', reason: (m.problems || []).join('；') || '验收未通过' });
  for (const it of Object.values(items)) {
    if (it.state === '未通过') out.set(it.n, { n: it.n, name: it.name, kind: '未通过', reason: (it.problems || []).join('；') || '验收未通过' });
    if (it.state === '被拒绝') out.set(it.n, { n: it.n, name: it.name, kind: '被拒绝', reason: it.reason || '内容安全' });
  }
  for (const r of st.images?.rejected || []) out.set(r.n, { n: r.n, name: r.name, kind: '被拒绝', reason: r.reason });
  // 旧版本：被拒时整轮停下，只记了一条错误；停在"生成中"的那张就是被拒的
  if (isSafetyReject(st.images?.error || '')) {
    const it = Object.values(items).find((i) => i.state === '生成中');
    if (it) out.set(it.n, { n: it.n, name: it.name, kind: '被拒绝', reason: safetyReason(st.images.error) });
  }
  return [...out.values()].sort((a, b) => a.n - b.n);
}

// 让写作模型修改指定图片的提示词（被拒 → 换含蓄说法；未通过 → 按验收意见改），然后可选自动重画这几张
export async function fixImages(cfg, name, dir, ns, { generate = false, verify = '' } = {}) {
  const probs = new Map((await problemImages(dir)).map((p) => [p.n, p]));
  const jobs = new Map((await collectImageJobs(dir)).map((j) => [j.n, j]));
  const list = [...new Set(ns.map(Number))].filter((n) => jobs.has(n)).map((n) => probs.get(n) || { n, name: jobs.get(n).name, kind: '用户要求', reason: '' });
  if (!list.length) throw new Error('没有选中要修改的图片。');
  const lines = list.map((r) => `- @图片${r.n} · ${r.name}：${r.kind === '被拒绝' ? `被图像接口的内容安全审核拒绝（类别：${r.reason}）` : r.kind === '未通过' ? `生成了但验收没通过，问题：${r.reason}` : '用户要求重新调整'}`).join('\n');
  const anyRej = list.some((r) => r.kind === '被拒绝');
  const prompt = `【修改图片提示词后重画】下面这些图片需要你修改《图片提示词》里对应条目的提示词，之后工作台会按新提示词重新生成：
${lines}

要求：
1. 只改这几张图的提示词条目；剧情、人物身份、站位、连续性锁不变。不要改其他文档，不要改其他已经生成好的图片的提示词。
${anyRej ? `2. 被安全审核拒绝的：只换说法让它能通过审核——避免直白的暴力、武器、爆炸物、血腥、伤害字眼，改用含蓄、电影化的描述（例如"炸药包"→"缠着红色指示灯的金属装置"，"鲜血"→"深色痕迹"），必要时把最刺激的元素移出画面或只留暗示；如果引用的参考图（尤其燃烧、爆炸、伤亡画面）可能是触发原因，换成更中性的参考或去掉，并说明。顺带检查后面还没生成的图片里有没有同类写法，有就一并改含蓄，并列出改了哪些编号。\n` : ''}${list.some((r) => r.kind === '未通过') ? `${anyRej ? 3 : 2}. 验收未通过的：先判断验收意见是否合理（验收员也可能弄错，比如要求了不属于这个人物的特征）；合理的就在提示词里写得更明确、更具体，避免同样的问题再出现；不合理的就在提示词里写明正确要求，并告诉我为什么不采纳。\n` : ''}改完用两三句话告诉我每张改了什么。`;
  const display = `请修改这些图片的提示词${generate ? '，改完自动重画' : ''}：${list.map((r) => `@图片${r.n}`).join('、')}`;
  const msg = await chat(cfg, name, dir, { display, prompt, meta: { fixImages: list.map((r) => r.n) } });
  if (!generate) return msg;
  if (msg.error) return msg;
  if (!msg.changed?.includes('image')) {
    emit('images', { name, images: { ...(await readState(dir)).images, progress: '模型这次没有改图片提示词，所以没有自动重画。可以在对话里再说明一下要怎么改。' }, phase: '对话' });
    return msg;
  }
  await submit(cfg, name, dir, { mode: 'continue', redo: list.map((r) => r.n), verify });
  return msg;
}

// 完成提交 → 自动生图 + Codex 验收 → 最终文档
// opts.mode：'continue'（默认，已有的图保留，只补缺的）| 'all'（全部重新生成）；opts.redo：继续模式下额外要重画的编号
export async function submit(cfg, name, dir, opts = {}) {
  const mode = opts.mode === 'all' ? 'all' : 'continue';
  if (running.has(name)) throw new Error('Claude 还在处理，请等它完成。');
  const stats = await docStats(dir);
  const missing = DOCS.filter((d) => !stats[d.key]).map((d) => d.title);
  if (missing.length) throw new Error(`还缺：${missing.join('、')}`);
  if (!(await collectImageJobs(dir)).length) throw new Error('图片提示词里没有找到"### @图片N · 名称"格式的图片条目，请让 Claude 按格式补上。');
  const ac = new AbortController();
  running.set(name, { kind: 'images', ac });
  const st = await readState(dir);
  const prevItems = st.images?.items || {};
  const prevRejected = st.images?.rejected || [];
  const only = Array.isArray(opts.only) && opts.only.length ? opts.only.map(Number) : null;
  // 复用别的项目里已有的图："指定""相同提示词"默认复用（界面取消勾选 → noReuse）；"同名"要界面勾上才复用（reuseYes）
  const noReuse = new Set((opts.noReuse || []).map(Number)), yes = new Set((opts.reuseYes || []).map(Number));
  const reuse = mode === 'all' || opts.reuse === false ? [] : (await findReusable(dir, st.refDirs || []).catch(() => []))
    .filter((c) => yes.has(c.n) || (c.match !== '同名' && !noReuse.has(c.n)));
  st.phase = '生图中'; st.images = { items: {}, progress: mode === 'all' ? '准备生图…' : only ? `准备生成勾选的 ${only.length} 张…` : '正在查看图片文件夹，已有的图会保留…', startedAt: now() }; st.finalRel = null;
  await writeState(dir, st);
  emit('running', { name, running: 'images' });
  emit('images', { name, images: st.images, phase: st.phase });

  (async () => {
    const log = await logger(dir);
    const save = async () => { await writeState(dir, st); emit('images', { name, images: st.images, phase: st.phase, finalRel: st.finalRel }); };
    try {
      const locks = parseLocks((await readDocs(dir)).image).map((l) => l.phrase);
      const { rejected: rej, touched } = await runImagePhase(cfg, dir, {
        log, signal: ac.signal, locks, model: opts.imageModel || '', verify: ['save', 'strict', 'off'].includes(opts.verify) ? opts.verify : 'save',
        resume: mode === 'all' ? null : { items: prevItems, redo: opts.redo || [], only, reuse },
        onProgress: (t) => { st.images.progress = t; save(); },
        onImage: (it) => { st.images.items[it.n] = { ...it, t: Date.now() }; save(); },
      });
      // 这次没碰到的图，之前被拒的记录保留（还没生成）
      const rejected = [...rej, ...prevRejected.filter((r) => !touched.includes(r.n) && !rej.some((x) => x.n === r.n))];
      const left = (await imageStatus(dir, {})).filter((s) => (s.status === 'new' || s.status === 'unverified') && !rejected.some((r) => r.n === s.job.n)).length;
      if (rejected.length) {
        // 有图被安全审核拒绝：其余都画完了，但不算全部完成；等改写提示词后"继续生图"补上
        st.phase = '对话';
        st.images.rejected = rejected;
        st.images.error = `${rejected.length} 张被安全审核拒绝`;
        st.images.progress = `${only ? '勾选的图已处理' : '其余图片已完成'}；${rejected.map((r) => `@图片${r.n}`).join('、')} 被图像接口的安全审核拒绝（${[...new Set(rejected.map((r) => r.reason))].join('、')}）。可以让 AI 改写这几张的提示词，再点"继续生图"补上。${left ? `另有 ${left} 张还没生成。` : ''}`;
      } else if (left) {
        // 按需生图：还有没勾选、没生成的图，先不汇总最终文档
        st.phase = '对话';
        st.images.progress = `勾选的 ${touched.length} 张已处理完；还有 ${left} 张没生成。可以继续勾选生成，或点"继续生图"把剩下的都补上。`;
      } else {
        st.images.progress = '生图与验收完成，正在汇总最终文档…';
        await save();
        st.finalRel = await exportFinal(dir, name, st);
        st.phase = '已完成';
        st.images.progress = '全部完成';
      }
    } catch (e) {
      st.phase = '对话';
      st.images.progress = `已停止：${e.message}`;
      st.images.error = e.message;
    } finally {
      running.delete(name);
      await save();
      emit('running', { name, running: null });
    }
  })();
}

export async function exportFinal(dir, name, st) {
  const t = await readDocs(dir);
  // 去掉各文档自带的一级标题，其余标题降一级，挂在"一、剧本"等章节下面
  const strip = (md) => md.replace(/^#\s.*\n+/, '').replace(/^(#{1,5})\s/gm, '#$1 ');
  const items = Object.values(st?.images?.items || {}).sort((a, b) => a.n - b.n);
  const NUM = '一二三四五六七八九十'.split('');
  const imgSection = items.length
    ? `## ${NUM[DOCS.length] || DOCS.length + 1}、图片\n\n| 编号 | 名称 | 生成次数 | 验收 |\n| --- | --- | --- | --- |\n${items.map((i) => `| @图片${i.n} | ${i.name} | ${i.attempt} | ${i.state === '通过' ? '通过' : '未通过：' + (i.problems || []).join('；')} |`).join('\n')}\n\n${items.map((i) => `### @图片${i.n} · ${i.name}\n\n![${i.name}](../${i.rel})`).join('\n\n')}`
    : '';
  const parts = [
    `# ${name} · 最终文档`,
    `生成时间：${new Date().toLocaleString()}`,
    ...DOCS.map((d, i) => `## ${NUM[i] || i + 1}、${d.title}\n\n${strip(t[d.key] || '')}`),
    imgSection,
    await fs.readFile(p(dir, '拆解', '爆款拆解.md'), 'utf8').then((md) => `## 附录：爆款拆解\n\n${strip(md)}`, () => ''),
  ].filter(Boolean);
  await fs.mkdir(p(dir, FINAL_DIR), { recursive: true });
  const rel = `${FINAL_DIR}/${name}_最终文档.md`;
  await fs.writeFile(p(dir, rel), parts.join('\n\n'), 'utf8');
  await automaticWord(dir, rel).catch(() => {}); // Word 版最终文档，图片直接嵌在文档里
  return rel;
}

// ---------- 让 AI 修改 / 新建 skill ----------
// 在临时文件夹里放一份 skill，让写作模型（Claude 或 Codex）改 SKILL.md，成功后存回技能库（旧版本进历史）
const skillRun = { ac: null, name: null };
export const skillBusy = () => skillRun.name;
export function stopSkillAI() { skillRun.ac?.abort(); }

export async function aiSkill(cfg, workRoot, { name, instruction, create = false, description = '' }) {
  if (skillRun.ac) throw new Error(`正在处理 skill「${skillRun.name}」，请等它完成或先停止。`);
  const ac = new AbortController();
  skillRun.ac = ac; skillRun.name = name;
  const work = path.join(workRoot, '.work', `${name}-${Date.now()}`);
  const ev = (e) => emit('skill-stream', { name, ...e });
  try {
    await fs.mkdir(path.join(work, META), { recursive: true });
    let before = '';
    if (create) {
      before = `---\nname: "${name}"\ndescription: "${String(description).replace(/"/g, '\\"')}"\n---\n\n`;
      await fs.writeFile(path.join(work, 'SKILL.md'), before, 'utf8');
    } else {
      const src = await skillDir(name);
      if (!src) throw new Error('没有这个 skill');
      await fs.cp(src, work, { recursive: true });
      before = await fs.readFile(path.join(work, 'SKILL.md'), 'utf8');
    }
    const rules = `规则：
1. 只读写当前文件夹里的文件（主要是 SKILL.md），不要动文件夹外的任何东西。
2. 保留开头用 --- 包裹的 name 和 description 两行格式；如果用途变了，同步更新 description（一段话说明做什么、什么时候用）。
3. 这个 skill 由「AI 漫剧工作台」自动调用，读者是 AI 模型：写清楚步骤、规则和输出格式，少写空话。
4. 不要削弱工作台依赖的机器可读格式（如"### @图片N · 名称 / 尺寸 / 参考 / \`\`\`text"、连续性锁表"锁 ID | 对象 | 锁面短语 | 生效镜头"、"分镜X（a秒到b秒）"）。
5. 完成后用两三句中文说明改了什么。`;
    const prompt = create
      ? `请在当前文件夹的 SKILL.md 里写一个新的 skill，给 AI 漫剧（AI 短片）创作流程使用。\nskill 名：${name}\n用途：${description}\n${instruction ? `具体要求：${instruction}\n` : ''}\n建议结构：用途与适用场景 → 需要的输入 → 工作步骤 → 输出格式（给出模板）→ 自检清单。\n\n${rules}`
      : `请修改当前文件夹里的 skill（SKILL.md），它是「AI 漫剧工作台」流程中使用的规则文件。\n\n用户的修改要求：\n${instruction}\n\n没有被要求修改的部分保持原样。\n\n${rules}`;
    let reply;
    if (cfg.mock) {
      ev({ type: 'tool', text: '正在修改 SKILL.md（演示）' });
      await new Promise((r) => setTimeout(r, 600));
      await fs.appendFile(path.join(work, 'SKILL.md'), create ? `# ${name}\n\n（演示：按用途"${description}"生成的新 skill）\n` : `\n\n（演示：已按要求修改——${instruction}）\n`, 'utf8');
      reply = create ? '已生成新 skill（演示模式）。' : '已按你的要求修改（演示模式）。';
    } else {
      const turn = cfg.writer?.engine === 'codex' ? codexTurn : cfg.writer?.engine === 'gemini' ? geminiTurn : cfg.writer?.engine === 'agy' ? agyTurn : claudeTurn;
      reply = await turn(cfg, { cwd: work, session: { id: null, started: false }, prompt, signal: ac.signal, guide: '你在帮用户维护 AI 漫剧工作台的 skill 文件。', onEvent: (e) => { if (e.type !== 'usage') ev(e); } });
    }
    const after = await fs.readFile(path.join(work, 'SKILL.md'), 'utf8');
    if (after.trim() === before.trim()) throw new Error(`模型没有改动 SKILL.md。它的回复：${reply || '（无）'}`);
    if (create) { await createSkill(name, description); await saveSkill(name, after, 'AI生成前'); }
    else await saveSkill(name, after, 'AI修改前');
    // 参考文件若有改动也一并存回
    const dest = await skillDir(name);
    for (const f of await fs.readdir(work, { withFileTypes: true })) {
      if (f.isFile() && f.name !== 'SKILL.md' && dest) await fs.copyFile(path.join(work, f.name), path.join(dest, f.name)).catch(() => {});
    }
    ev({ type: 'done', text: reply });
    return { before, after, reply };
  } catch (e) {
    ev({ type: 'error', text: e.message });
    throw e;
  } finally {
    skillRun.ac = null; skillRun.name = null;
    await fs.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- 视频提示词专栏：生成组 → 分镜，按组一键复制，分镜预览图 ----------
// 文档解析与重组在 lib/video.mjs；这里负责读写文件、拼界面数据、预览图跟着分镜走
const PREVIEW_DIR = `${IMG_DIR}/预览`;
const refNums = (text) => [...new Set([...String(text).matchAll(/@图片(\d+)/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

export async function videoModelOf(dir) { return V.modelOf((await readState(dir)).videoModel); }
export async function setVideoModel(dir, vm) {
  const st = await readState(dir);
  st.videoModel = V.modelOf(vm);
  await writeState(dir, st);
  return st.videoModel;
}

async function readVideoDoc(dir) {
  return V.parseDoc(await fs.readFile(p(dir, CORE.video.file), 'utf8').catch(() => ''));
}
async function writeVideoDoc(dir, doc) { await saveDoc(dir, 'video', V.buildDoc(V.normalize(doc))); }

// 预览图按分镜编号存放：重排后把文件改名、状态挪到新编号（order = 原分镜号的新顺序）
async function remapPreviews(dir, order) {
  const st = await readState(dir);
  const old = st.previews || {}, next = {}, tmp = [];
  for (const [i, o] of order.entries()) {
    const pv = old[o]; if (!pv) continue;
    const newRel = `${PREVIEW_DIR}/分镜${i + 1}.png`;
    if (pv.rel && pv.rel !== newRel) {
      const t = `${PREVIEW_DIR}/.tmp_${i + 1}_${Date.now()}.png`;
      await fs.rename(p(dir, pv.rel), p(dir, t)).catch(() => {});
      tmp.push([t, newRel]);
    }
    next[i + 1] = { ...pv, rel: newRel, t: Date.now() };
  }
  for (const [t, r] of tmp) await fs.rename(p(dir, t), p(dir, r)).catch(() => {});
  st.previews = next;
  await writeState(dir, st);
}

export async function videoView(dir) {
  const md = await fs.readFile(p(dir, CORE.video.file), 'utf8').catch(() => '');
  const doc = V.parseDoc(md);
  const model = await videoModelOf(dir);
  const grouped = doc.grouped;
  V.ensureClips(doc, model);
  if (!grouped) V.normalize(doc); // 旧文档：只在显示时自动分组（不写回）
  const jobs = await collectImageJobs(dir);
  const st = await readState(dir);
  const made = st.images?.items || {};
  const byN = new Map(jobs.map((j) => [j.n, j]));
  const pre = doc.preamble;
  const refObj = (n) => ({ n, name: byN.get(n)?.name || '', rel: made[n]?.rel || null, ready: !!made[n]?.ready });
  const shots = doc.shots.map((s, i) => {
    const body0 = V.shotBody(s.raw);
    const refLine = body0.match(V.REF_LINE)?.[0];
    const body = body0.replace(V.REF_LINE, '').replace(/^\n+/, '');
    const t = V.timeOf(s.title);
    return { idx: i + 1, title: s.title, body, refNums: refLine ? refNums(refLine) : refNums(body), manualRefs: !!refLine, time: t ? { start: t[0], end: t[1] } : null, preview: st.previews?.[i + 1] || null };
  });
  const preRefs = refNums(pre);
  const clips = doc.clips.map((c, k) => {
    const ss = c.shots.map((i) => shots[i]);
    ss.forEach((s) => (s.clip = k + 1));
    const introRef = c.intro.match(V.REF_LINE)?.[0];
    const intro = c.intro.replace(V.REF_LINE, '').replace(/^\n+/, '').trim();
    // 本组要上传的图：组里写了"参考图："就用它；否则合并组内各分镜引用的图；都没有就用公共设定里提到的
    let nums = introRef ? refNums(introRef) : [...new Set(ss.flatMap((s) => s.refNums))].sort((a, b) => a - b);
    if (!nums.length && !introRef) nums = preRefs;
    const refs = nums.map(refObj);
    const { start, end, dur, warn, generationSec, lengthNote } = V.clipPlan(ss, model);
    const upload = refs.length ? `【需要上传的图片】${refs.map((r) => `@图片${r.n}${r.name ? `（${r.name}）` : ''}`).join('、')}` : '【需要上传的图片】无';
    const head = `【第${k + 1}组】${model.name} · ${lengthNote || ('时长 ' + V.fmtS(dur) + ' 秒')} · ${ss.length} 个分镜`;
    const shotText = ss.map((s, j) => {
      const rel = s.time && !(ss.length === 1 && lengthNote) ? `（${V.fmtS(s.time.start - start)}秒到${V.fmtS(s.time.end - start)}秒）` : '';
      const name = s.title.replace(/[（(][^）)]*秒[^）)]*[）)]/, '').trim();
      return `${name}${rel}\n${V.toClipTime(s.body, start)}`;
    }).join('\n\n');
    const copyText = [upload, head, pre, intro, shotText].filter(Boolean).join('\n\n');
    return { idx: k + 1, title: c.title, intro, introRaw: c.intro, refs, manualRefs: !!introRef, start, end, dur, warn, generationSec, lengthNote, shots: ss.map((s) => s.idx), copyText };
  });
  const images = jobs.map((j) => refObj(j.n));
  shots.forEach((s) => { s.refs = s.refNums.map(refObj); });
  const total = shots.reduce((m, s) => Math.max(m, s.time?.end || 0), 0);
  return { exists: !!md.trim(), grouped, model, preamble: pre, clips, groups: shots, images, total };
}

// 手动编辑公共设定（idx=0）或某个分镜（idx 为全片分镜号）
export async function saveVideoSection(dir, idx, text, { title, refs = null, retimeFollowing = true } = {}) {
  const doc = V.ensureClips(await readVideoDoc(dir), await videoModelOf(dir));
  if (idx === 0) { doc.preamble = String(text).replace(/\r\n/g, '\n').trim(); return writeVideoDoc(dir, doc); }
  const s = doc.shots[idx - 1];
  if (!s) throw new Error('没有找到这个分镜');
  const body = (refs ? V.setRefLine(text, refs) : String(text)).replace(/\r\n/g, '\n').trim();
  s.raw = /```/.test(s.raw) ? s.raw.replace(/(```[a-zA-Z]*[ \t]*\r?\n)[\s\S]*?(```)/, (m, a, b) => `${a}${body}\n${b}`) : body;
  if (title !== undefined) {
    const newT = String(title).replace(/[\r\n]+/g, ' ').trim() || s.title;
    if (!retimeFollowing) {
      // 不顺延：后面的分镜保持原来的时间（normalize 会按时长接续，所以把后面分镜的时长按原起止反推保留）
      s.title = newT;
      await saveDoc(dir, 'video', V.buildDoc(doc));
      return;
    }
    s.title = newT;
  }
  await writeVideoDoc(dir, doc);
}

// 编辑某一组的说明与参考图
export async function saveVideoClip(dir, clipIdx, { text = '', refs = null } = {}) {
  const doc = V.ensureClips(await readVideoDoc(dir), await videoModelOf(dir));
  const c = doc.clips[clipIdx - 1];
  if (!c) throw new Error('没有找到这一组');
  c.intro = refs ? V.setRefLine(text, refs) : String(text).trim();
  await writeVideoDoc(dir, doc);
}

// 重新排列：layout = [{ clip: 原组号|null, shots: [原分镜号…] }]，覆盖移动分镜、跨组拖动、拆分合并、组排序
export async function layoutVideo(dir, layout) {
  const doc = V.ensureClips(await readVideoDoc(dir), await videoModelOf(dir));
  const order = V.applyLayout(doc, layout);
  await writeVideoDoc(dir, doc);
  await remapPreviews(dir, order);
}

// 按视频模型时长自动分组（分镜顺序不变）
export async function autoGroupVideo(dir) {
  const doc = await readVideoDoc(dir);
  const model = await videoModelOf(dir);
  const intros = doc.clips || [];
  doc.clips = V.autoGroup(doc.shots, model).map((c, k) => ({ ...c, intro: intros[k]?.intro || '' }));
  await writeVideoDoc(dir, doc);
}

// 兼容旧接口：只调整分镜顺序（保持当前分组的组数与每组分镜个数不变时，按新顺序依次装入）
export async function reorderVideo(dir, order) {
  const doc = V.ensureClips(await readVideoDoc(dir), await videoModelOf(dir));
  let k = 0;
  const layout = doc.clips.map((c, ci) => ({ clip: ci + 1, shots: c.shots.map(() => order[k++]) }));
  await layoutVideo(dir, layout);
}

// 生成分镜预览图：用这一组的提示词 + 它引用的已生成图片作参考，出一张静帧（不做 Codex 验收）
export async function generatePreviews(cfg, name, dir, idxList) {
  if (running.has(name)) throw new Error('这个项目正在运行，请等它完成。');
  const view = await videoView(dir);
  const targets = view.groups.filter((g) => idxList.includes(g.idx));
  if (!targets.length) throw new Error('没有找到要生成预览的分镜');
  const ac = new AbortController();
  running.set(name, { kind: 'images', ac });
  emit('running', { name, running: 'images' });
  const st = await readState(dir);
  st.previews = st.previews || {};
  const portrait = /9\s*[:：]\s*16|竖屏|竖版/.test(view.preamble);
  const size = cfg.images.sizes[portrait ? '竖版' : '横版'];
  const save = async () => { await writeState(dir, st); emit('preview', { name, previews: st.previews }); };
  (async () => {
    await fs.mkdir(p(dir, PREVIEW_DIR), { recursive: true });
    // 预览图之间没有依赖：同时生成几张（与生图并发数相同）
    const queue = [...targets];
    let saving = Promise.resolve();
    const saveQ = () => (saving = saving.then(save, save));
    const worker = async () => { for (let g; (g = queue.shift()) && !ac.signal.aborted;) await one(g); };
    const one = async (g) => {
      st.previews[g.idx] = { ...(st.previews[g.idx] || {}), state: '生成中', error: null };
      await saveQ();
      try {
        const refFiles = g.refs.filter((r) => r.ready && r.rel).map((r) => p(dir, r.rel)).slice(0, 4);
        const prompt = `分镜预览静帧（用于提前查看这一组视频分镜的大致效果，取这一组最有代表性的一个瞬间，画面中不要出现任何文字、字幕、编号或分镜格子）。\n${view.preamble ? `【公共设定】\n${view.preamble}\n` : ''}【${g.title}】\n${g.body}${refFiles.length ? '\n参考图只用于保持人物外观、服装和场景布局一致。' : ''}`;
        const buf = await callOpenAIRetry(cfg, { prompt, size, refFiles }, { signal: ac.signal, tag: `分镜${g.idx}预览` });
        const rel = `${PREVIEW_DIR}/分镜${g.idx}.png`;
        await backupDraft(dir, p(dir, rel), '旧版预览', null);
        await fs.writeFile(p(dir, rel), buf);
        st.previews[g.idx] = { rel, t: Date.now(), state: '完成', refs: refFiles.length };
      } catch (e) {
        st.previews[g.idx] = { ...(st.previews[g.idx] || {}), state: '失败', error: e.message.replace(/sk-[\w*-]+/g, 'sk-…') };
      }
      await saveQ();
    };
    const n = concurrencyOf(cfg);
    await Promise.all(Array.from({ length: Math.min(n, targets.length) }, worker));
    await saving;
    running.delete(name);
    emit('running', { name, running: null });
  })();
}

// ---------- 聊天附件：上传到 素材/，交给模型 ----------
export const ASSET_DIR = '素材';
const EXT = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'],
  video: ['mp4', 'mov', 'avi', 'mkv', 'webm', 'm4v'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'],
  pdf: ['pdf'],
  word: ['docx'],
  text: ['txt', 'md', 'csv', 'json', 'srt', 'ass', 'vtt', 'html', 'xml', 'yaml', 'yml'],
};
export function assetKind(name) {
  const e = String(name).split('.').pop().toLowerCase();
  return Object.keys(EXT).find((k) => EXT[k].includes(e)) || 'other';
}
const safeFile = (n) => {
  const base = path.basename(String(n || '文件')).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').slice(-80) || '文件';
  return base;
};

// stream：上传的数据流；返回项目内相对路径
export async function saveUpload(dir, filename, stream, maxBytes = 500 * 1024 * 1024) {
  await fs.mkdir(p(dir, ASSET_DIR), { recursive: true });
  let name = safeFile(filename);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; await fs.access(p(dir, ASSET_DIR, name)).then(() => true, () => false); i++) name = `${stem}(${i})${ext}`;
  const full = p(dir, ASSET_DIR, name);
  const { createWriteStream } = await import('node:fs');
  await new Promise((resolve, reject) => {
    let size = 0;
    const out = createWriteStream(full);
    stream.on('data', (c) => { size += c.length; if (size > maxBytes) { stream.destroy(); out.destroy(); reject(new Error('文件太大（上限 500 MB）')); } });
    stream.on('error', reject); out.on('error', reject); out.on('finish', resolve);
    stream.pipe(out);
  }).catch(async (e) => { await fs.rm(full, { force: true }); throw e; });
  const rel = `${ASSET_DIR}/${name}`;
  // Word 文件：另存一份纯文字，模型才能读
  if (assetKind(name) === 'word') {
    try { await fs.writeFile(full + '.txt', docxToText(await fs.readFile(full)), 'utf8'); } catch (e) { console.error('读取 Word 失败', e.message); }
  }
  return rel;
}

// 校验附件路径（只能是本项目 素材/ 下已存在的文件）
export async function checkAttachments(dir, rels) {
  const out = [];
  for (const r of (Array.isArray(rels) ? rels : []).slice(0, 20)) {
    const rel = String(r).replace(/\\/g, '/');
    if (!rel.startsWith(ASSET_DIR + '/') || rel.includes('..')) continue;
    if (await fs.access(p(dir, rel)).then(() => true, () => false)) out.push(rel);
  }
  return out;
}

// 视频附件抽好的关键帧（界面上传后自动抽取，存在 拆解/<名>-visual/）
export async function videoFramesOf(dir, rel) {
  const slug = slugOf(rel), base = `${VIRAL_DIR}/${slug}-visual`;
  const info = await readJson(p(dir, base, 'frames.json'), null);
  if (!info?.frames?.length || info.video !== rel) return null;
  return { base, sheet: `${base}/contact_sheet.jpg`, duration: info.duration, width: info.width, height: info.height, frames: info.frames };
}
export async function attachmentPrompt(rels, dir) {
  if (!rels.length) return '';
  const fr = {};
  if (dir) for (const r of rels) if (assetKind(r) === 'video') fr[r] = await videoFramesOf(dir, r);
  const tcs = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const vdesc = (rel) => {
    const f = fr[rel];
    if (!f) return '视频：这个视频没能抽出关键帧，你看不到画面，请结合用户的文字说明理解；关键画面不清楚时请用户描述，不要编造视频内容';
    return `视频（${f.width}×${f.height}，时长 ${tcs(f.duration)}）：你不能直接播放视频，但工作台已经按画面变化抽好了 ${f.frames.length} 张关键帧——`
      + `先用 Read 看联系表 ${f.sheet}（每格下方标了编号和时间，橙色 = 切镜），需要细看时再 Read 单帧 ${f.base}/S001.jpg 这样的文件（时间：${f.frames.map((x, i) => `S${String(i + 1).padStart(3, '0')}=${tcs(x.t)}`).join('、')}）。`
      + '据此理解画面、节奏和剪辑点；声音你听不到，配乐、对白、音效请按用户说明和项目文档来';
  };
  const desc = (rel) => ({
    image: '图片：请用 Read 工具查看。如果要把它当作生图参考，在图片提示词的"参考："行里直接写这个路径',
    video: vdesc(rel),
    audio: '音频：你无法直接收听，请结合用户的说明理解',
    pdf: 'PDF：请用 Read 工具读取',
    word: `Word 文档：文字内容已提取到 ${rel}.txt，请读取那个文件`,
    text: '文本文件：请用 Read 工具读取',
    other: '其他格式文件：能读就读，读不了请告诉用户',
  }[assetKind(rel)]);
  return `\n\n【用户上传的附件】（在项目的 ${ASSET_DIR}/ 文件夹里）\n${rels.map((r) => `- ${r}（${desc(r)}）`).join('\n')}`;
}

// ---------- 爆款拆解工作台 ----------
// 视频预处理（关键帧、联系表）在界面里用浏览器自带的解码器完成，结果传到这里保存；文字稿走 OpenAI 兼容的转写接口
export const VIRAL_DIR = '拆解';
export const VIRAL_REPORT = `${VIRAL_DIR}/爆款拆解.md`;
const slugOf = (rel) => path.basename(rel).replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || 'video';

export async function listAssets(dir) {
  const files = await fs.readdir(p(dir, ASSET_DIR)).catch(() => []);
  const out = [];
  for (const f of files) {
    if (f.endsWith('.docx.txt')) continue;
    const rel = `${ASSET_DIR}/${f}`, kind = assetKind(f), slug = slugOf(rel);
    const st = await fs.stat(p(dir, rel)).catch(() => null);
    if (!st?.isFile()) continue;
    const info = kind === 'video' ? await readJson(p(dir, VIRAL_DIR, `${slug}-visual`, 'frames.json'), null) : null;
    const transcript = kind === 'video' && await fs.access(p(dir, VIRAL_DIR, `${slug}_文字稿.md`)).then(() => true, () => false);
    out.push({ rel, name: f, kind, size: st.size, slug, frames: info?.frames?.length || 0, duration: info?.duration || null, sheet: info ? `${VIRAL_DIR}/${slug}-visual/contact_sheet.jpg` : null, transcript });
  }
  return out;
}

// 保存界面抽好的关键帧：frames=[{ t, cut, data(base64 jpeg) }]，sheet=base64 jpeg
export async function saveFrames(dir, { video, duration, width, height, frames, sheet }) {
  const ok = (await checkAttachments(dir, [video]))[0];
  if (!ok) throw new Error('找不到这个视频');
  const slug = slugOf(ok), vdir = p(dir, VIRAL_DIR, `${slug}-visual`);
  await fs.rm(vdir, { recursive: true, force: true });
  await fs.mkdir(vdir, { recursive: true });
  const list = [];
  for (const [i, f] of (frames || []).slice(0, 48).entries()) {
    const name = `S${String(i + 1).padStart(3, '0')}.jpg`;
    await fs.writeFile(path.join(vdir, name), Buffer.from(String(f.data).replace(/^data:image\/\w+;base64,/, ''), 'base64'));
    list.push({ file: name, t: Number(f.t) || 0, cut: !!f.cut });
  }
  if (sheet) await fs.writeFile(path.join(vdir, 'contact_sheet.jpg'), Buffer.from(String(sheet).replace(/^data:image\/\w+;base64,/, ''), 'base64'));
  await writeJson(path.join(vdir, 'frames.json'), { video: ok, duration, width, height, frames: list });
  return { slug, frames: list.length };
}

const tc = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// 语音转文字（按用量计费，由界面在用户勾选后调用）
export async function transcribe(cfg, dir, video) {
  const ok = (await checkAttachments(dir, [video]))[0];
  if (!ok) throw new Error('找不到这个视频');
  const slug = slugOf(ok), out = p(dir, VIRAL_DIR, `${slug}_文字稿.md`);
  await fs.mkdir(p(dir, VIRAL_DIR), { recursive: true });
  let text;
  if (cfg.mock) text = '[00:00–00:03] （演示文字稿）这是一段演示用的台词。\n[00:03–00:06] （演示）第二句。';
  else {
    const st = await fs.stat(p(dir, ok));
    if (st.size > 25 * 1024 * 1024) throw new Error('视频超过 25 MB，转写接口不接收。可以把字幕或文字稿作为附件上传。');
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error('还没有配置 OpenAI 密钥');
    const base = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const buf = await fs.readFile(p(dir, ok));
    const tryOnce = async (model, format) => {
      const form = new FormData();
      form.append('file', new Blob([buf]), path.basename(ok));
      form.append('model', model);
      form.append('response_format', format);
      const r = await fetch(`${base}/audio/transcriptions`, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
      const raw = await r.text();
      if (!r.ok) throw new Error(`转写接口报错 ${r.status}：${(raw.match(/"message"\s*:\s*"([^"]+)/)?.[1] || raw).slice(0, 200).replace(/sk-[\w*-]+/g, 'sk-…')}`);
      if (format === 'verbose_json') {
        const j = JSON.parse(raw);
        return (j.segments || []).length ? j.segments.map((s) => `[${tc(s.start)}–${tc(s.end)}] ${String(s.text).trim()}`).join('\n') : String(j.text || '').trim();
      }
      return raw.trim();
    };
    const model = cfg.transcribeModel || 'whisper-1';
    try { text = await tryOnce(model, 'verbose_json'); }
    catch (e) { if (/401|403|密钥/.test(e.message)) throw e; text = await tryOnce(model, 'text'); }
  }
  await fs.writeFile(out, `# ${path.basename(ok)} · 文字稿\n\n（自动识别，可能有错字；时间码为 分:秒）\n\n${text || '（没有识别到语音）'}\n`, 'utf8');
  return { slug, chars: (text || '').length };
}

// 爆款拆解：在项目同一会话里进行，拆解结论会自然带进后续的剧本、分镜、提示词
export async function viralAnalyze(cfg, name, dir, { videos = [], links = [], need = '', research = true }) {
  const assets = await listAssets(dir);
  const vids = assets.filter((a) => a.kind === 'video' && videos.includes(a.rel));
  const lines = [];
  for (const v of vids) {
    const info = await readJson(p(dir, VIRAL_DIR, `${v.slug}-visual`, 'frames.json'), null);
    lines.push(`- 视频：${v.rel}${info ? `（时长约 ${Math.round(info.duration)} 秒，${info.width}×${info.height}）` : '（没有抽帧）'}`);
    if (info) {
      lines.push(`  - 联系表（全部关键帧缩略图，带时间码）：${VIRAL_DIR}/${v.slug}-visual/contact_sheet.jpg`);
      lines.push(`  - 关键帧：${info.frames.map((f) => `${VIRAL_DIR}/${v.slug}-visual/${f.file}（${tc(f.t)}${f.cut ? '，切镜' : ''}）`).join('；')}`);
    }
    lines.push(v.transcript ? `  - 文字稿（自动识别，可能有错字）：${VIRAL_DIR}/${v.slug}_文字稿.md` : '  - 没有文字稿（可能没开转写或没有人声）');
  }
  const linkList = links.map((l) => String(l).trim()).filter(Boolean).slice(0, 10);
  const prompt = `【爆款拆解任务】
用户的需求：${need || '（没有额外说明，按通用爆款拆解做）'}

${vids.length ? `参考视频（工作台已预处理好）：\n${lines.join('\n')}` : '用户这次没有提供视频文件。'}
${linkList.length ? `\n用户提供的链接（你不能下载视频，只能用网页搜索/抓取了解公开信息；抓不到就如实说明）：\n${linkList.map((l) => `- ${l}`).join('\n')}` : ''}

请按下面步骤做：
1. 先读两个 skill（各读一次即可）：${SKILLS}/viral-video-decomposer/SKILL.md 与 ${SKILLS}/viral-video-deconstructor/SKILL.md。在本工作台中的适配：视频已由工作台预处理，不要尝试下载视频、安装软件或运行任何脚本；报告只写 Markdown，不要生成 HTML、JSON、TXT 文件；敏感词对照 ${SKILLS}/viral-video-deconstructor/references/sensitive_words.txt 与 compliance.md 自查。
2. ${vids.length ? '用 Read 工具先看联系表，再挑关键帧细看（不必每张都看）；读文字稿。镜头时间以关键帧时间码为准，拿不准的标注"约"。' : '没有视频时，根据用户需求和调研结果做拆解。'}
3. ${research ? '用网页搜索调研同类爆款：在抖音、B站、小红书、YouTube、视频号等平台找同主题或同类型的近期爆款 3–6 个，记录标题、平台、链接和能公开看到的数据；拿不到数据就写"未公开"，绝对不要编造播放量或点赞数。总结它们的共性。' : '本次不联网调研，跳过同类爆款调研那一节。'}
4. 把拆解报告写入 ${VIRAL_REPORT}（覆盖原文件），结构：
   # 爆款拆解报告
   ## 一、素材概况与可信度（素材来源、提取方式、哪些是推测）
   ## 二、一句话核心判断
   ## 三、爆点摘要（核心钩子 / 情绪类型 / 传播动力）
   ## 四、黄金 3 秒（钩子模式、前 3 秒画面与台词）
   ## 五、镜头级拉片表（表格：镜号 | 时间码 | 画面 | 景别 | 内容/动作 | 台词/字幕 | 声音 | 镜头运动 | 情绪功能 | 叙事功能）
   ## 六、段落结构与情绪曲线
   ## 七、爆款机制归纳
   ## 八、同类爆款调研${research ? '' : '（本次未调研）'}
   ## 九、可复用的制作蓝图（结构模板、节奏规则、字幕/声音/视觉规则、可替换的变量槽）
   ## 十、融入本项目的建议（怎么用到接下来的剧本、分镜、图片和视频提示词；哪些可以借鉴、哪些必须改，原创护栏）
   ## 十一、合规自查
5. 这一步只写拆解报告，不要改剧本和提示词文档。回复里用两三句话总结最关键的发现，并问用户是否按拆解结果开始写（或改写）剧本。`;
  const display = `🔥 爆款拆解${need ? `：${need}` : ''}${vids.length ? `\n参考视频：${vids.map((v) => v.name).join('、')}` : ''}${linkList.length ? `\n链接：${linkList.length} 个` : ''}${research ? '\n（联网调研同类爆款）' : ''}`;
  return chat(cfg, name, dir, { display, prompt, meta: { viral: true }, tools: research ? ['WebSearch', 'WebFetch'] : [] });
}

// ---------- 系统验收：独立、只读的 AI 会话综合打分，低于门槛就打回 ----------
export const ACCEPT_DIR = '验收';
export const ACCEPT_DIMS = [
  ['爆款潜力', '钩子与前 3 秒、情绪强度、反差与记忆点、完播与传播动力（参考 drama-evaluator 的核心爽点、情节桥段）'],
  ['商业化价值', '题材与受众匹配、平台适配、可系列化、变现与投放空间、制作成本与产出比'],
  ['剧本与叙事', '结构完整、节奏、起承转合、信息差与悬念、台词或无台词表达'],
  ['人物与情绪', '人设反差、欲望明确、人物关系张力、情绪曲线是否到位（参考 drama-evaluator 的人物设定、人物关系）'],
  ['视觉与一致性', '人物/场景/道具一致、站位与轴线、首帧与参考图可用性；已生成图片的实际效果（参考 drama-quality-review）'],
  ['提示词可执行性', '图片与视频提示词能否直接生成、格式是否规范、镜头时长与动作量是否匹配（参考 drama-quality-review、short-drama-review）'],
  ['声音设计', '音效与配乐是否贴合画面、时间码是否对齐、能否直接用于制作'],
  ['合规与风险', '平台红线、敏感内容、版权与肖像风险、虚假宣称（风险越低分越高）'],
];
const ACCEPT_KEYS = ['story', 'storyboard', 'image', 'video', 'sound', 'viral', 'other'];

export async function readAcceptance(dir) {
  const st = await readState(dir);
  return { current: st.acceptance || null, history: st.acceptHistory || [] };
}

function acceptPrompt(dir, docsInfo, imgs, previews, hasViral) {
  const skill = (n) => `${SKILLS}/${n}/SKILL.md`;
  return `【系统验收】你是这个 AI 漫剧项目的独立验收员，没有参与创作。这一轮只读：不要修改、创建或删除任何文件，结论全部写在回复里。

一、先读三个 skill（各读一次即可，references 按需查与本项目相关的部分）：
- ${skill('drama-evaluator')}：爆款与商业化维度、S/A/B/C 评级口径、对标与优化建议的写法
- ${skill('short-drama-review')}：问题要带证据、分严重程度，并打回给负责的环节；禁止"AI 味""不够电影感"这类无证据评价
- ${skill('drama-quality-review')}：图片提示词、首帧、Seedance 视频提示词与成片的制作质量与致命问题
适配说明：drama-evaluator 原本评估竖屏长短剧，本项目可能只是单集短片，请按项目实际片长调整标准（例如单集不要求"每集结尾强悬念"）；short-drama-review 里的规则编号和文件结构属于它的原合集，打回对象请改用下面的文档键。不得编造市场数据、播放量或案例；对标只能引用项目里的爆款拆解报告或你确定的公开常识，并标注"推测"。

二、受验收内容（都在当前项目文件夹里）：
${docsInfo.map((d) => `- ${d.title}：${d.file}（文档键 ${d.key}）${d.exists ? '' : ' ——还没有写'}`).join('\n')}
${hasViral ? `- 爆款拆解报告：${VIRAL_REPORT}（文档键 viral）` : '- 没有爆款拆解报告'}
${imgs.length ? `- 已生成图片（可用 Read 看图，抽查关键的几张即可）：${imgs.join('、')}` : '- 还没有生成图片'}
${previews.length ? `- 分镜预览图：${previews.join('、')}` : ''}

三、按下面 ${ACCEPT_DIMS.length} 个维度打分（1–10 分，保留一位小数，高分从严，8.5 分以上必须有充分依据；没有材料可评的维度按现有文档推断并在依据里说明）：
${ACCEPT_DIMS.map(([n, d]) => `- ${n}：${d}`).join('\n')}

四、问题清单：每条写清 严重程度（阻断 / 重要 / 次要 / 建议）、打回对象（文档键：${ACCEPT_KEYS.join(' / ')}）、位置、证据（短引文或冲突事实）、影响、修改要求（具体到能直接照着改）。只打回真正需要重做的地方，同一问题不要重复列。

五、输出：先写一份 Markdown 验收报告，结构为
# 系统验收报告
## 一、总评（评级 S/A/B/C、结论、一句话判断）
## 二、分项评分（表格：维度 | 分数 | 依据）
## 三、主要优点
## 四、问题清单（按严重程度排序）
## 五、打回建议（按文档分组：哪份需要重做、重做到什么程度）
## 六、爆款与商业化提升建议
报告最后附一个 \`\`\`json 代码块，格式如下（分数为数字）：
{"scores":{${ACCEPT_DIMS.map(([n]) => `"${n}":0`).join(',')}},"grade":"S|A|B|C","verdict":"通过|附带建议通过|打回","summary":"一句话总评","issues":[{"severity":"阻断","doc":"story","where":"……","problem":"……","fix":"……"}],"strengths":["……"]}`;
}

function parseAccept(text) {
  const blocks = [...String(text).matchAll(/```json\s*([\s\S]*?)```/g)];
  if (!blocks.length) return null;
  try { return JSON.parse(blocks.at(-1)[1]); } catch { return null; }
}

// thresholds：{ passTotal, passDim }
export async function runAcceptance(cfg, name, dir, thresholds = {}) {
  if (running.has(name)) throw new Error('这个项目正在运行，请等它完成。');
  const passTotal = Number(thresholds.passTotal) || 7.5, passDim = Number(thresholds.passDim) || 7;
  const ac = new AbortController();
  running.set(name, { kind: 'accept', ac });
  emit('running', { name, running: 'accept' });
  const log = await logger(dir);
  const steps = [];
  try {
    await syncSkillsTo(p(dir, SKILLS)).catch(() => {});
    const stats = await docStats(dir);
    const docsInfo = DOCS.map((d) => ({ ...d, exists: !!stats[d.key] }));
    if (!docsInfo.some((d) => d.exists)) throw new Error('项目里还没有文档，先写剧本再验收。');
    const st = await readState(dir);
    const imgs = Object.values(st.images?.items || {}).filter((i) => i.ready && i.rel).map((i) => i.rel);
    const previews = Object.values(st.previews || {}).filter((x) => x.rel && x.state === '完成').map((x) => x.rel);
    const hasViral = await fs.access(p(dir, VIRAL_REPORT)).then(() => true, () => false);
    const prompt = acceptPrompt(dir, docsInfo, imgs, previews, hasViral);
    log(`\n\n===== ${new Date().toLocaleString()} 系统验收 =====\n`);
    const onEvent = (ev) => { if (ev.type === 'tool') steps.push(ev.text); if (ev.type !== 'usage') emit('accept-stream', { name, ...ev }); };
    const session = { id: null, started: false }; // 全新会话：不带写作过程的上下文
    const acceptModel = cfg.writer?.engine === 'agy' && cfg.agyWriter?.auto
      ? (cfg.agyWriter.team?.inspector || DEFAULT_TEAM.inspector)
      : cfg.agyWriter?.model;
    const acceptCfg = cfg.writer?.engine === 'agy' && acceptModel
      ? { ...cfg, agyWriter: { ...cfg.agyWriter, model: acceptModel } }
      : cfg;
    const acceptEngineLabel = cfg.writer?.engine === 'agy' && cfg.agyWriter?.auto
      ? `智能分工 · 作品检查 · ${formatAgyModelLabel(acceptModel)}`
      : (cfg.writer?.label || '');
    if (cfg.writer?.engine === 'agy' && cfg.agyWriter?.auto) {
      emit('accept-stream', { name, type: 'tool', text: `独立质检模型：${formatAgyModelLabel(acceptModel)}（全新只读会话）` });
      log(`[独立质检模型：${acceptModel}]\n`);
    }
    const reply = cfg.mock
      ? mockAcceptReply()
      : cfg.writer?.engine === 'codex'
        ? await codexTurn(acceptCfg, { cwd: dir, session, prompt, signal: ac.signal, log, guide: '你是独立的项目验收员，只读不写。', readOnly: true, onEvent })
        : cfg.writer?.engine === 'agy'
        ? await agyTurn(acceptCfg, { cwd: dir, session, prompt, signal: ac.signal, log, guide: '你是独立的项目验收员，只读不写。', readOnly: true, onEvent })
        : cfg.writer?.engine === 'gemini'
        ? await geminiTurn(acceptCfg, { cwd: dir, session, prompt, signal: ac.signal, log, guide: '你是独立的项目验收员，只读不写。', readOnly: true, onEvent })
        : await claudeTurn(acceptCfg, { cwd: dir, session, prompt, signal: ac.signal, log, onlyTools: ['Read', 'Glob', 'Grep'], onEvent });
    const j = parseAccept(reply);
    if (!j?.scores) throw new Error('验收结果里没有找到评分（模型没有按格式输出 json）。可以再验收一次。');
    const scores = Object.fromEntries(ACCEPT_DIMS.map(([n]) => [n, Math.max(0, Math.min(10, Number(j.scores[n]) || 0))]));
    const vals = Object.values(scores);
    const total = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
    const grade = total >= 8.5 ? 'S' : total >= 8 ? 'A' : total >= 7.5 ? 'B' : 'C';
    const issues = (Array.isArray(j.issues) ? j.issues : []).slice(0, 40).map((x, i) => ({
      id: i + 1, severity: ['阻断', '重要', '次要', '建议'].includes(x.severity) ? x.severity : '重要',
      doc: ACCEPT_KEYS.includes(x.doc) ? x.doc : 'other', where: String(x.where || ''), problem: String(x.problem || ''), fix: String(x.fix || ''),
    }));
    const lowDims = Object.entries(scores).filter(([, v]) => v < passDim).map(([k]) => k);
    const blockers = issues.filter((x) => x.severity === '阻断').length;
    const reasons = [];
    if (blockers) reasons.push(`有 ${blockers} 个阻断问题`);
    if (total < passTotal) reasons.push(`总分 ${total} 低于门槛 ${passTotal}`);
    if (lowDims.length) reasons.push(`${lowDims.join('、')} 低于 ${passDim} 分`);
    const verdict = reasons.length ? '打回' : issues.some((x) => x.severity === '重要') ? '附带建议通过' : '通过';
    // 报告存档（md + Word）
    await fs.mkdir(p(dir, ACCEPT_DIR), { recursive: true });
    const stamp = new Date().toLocaleString('zh-CN', { hour12: false }).replace(/[\/:]/g, '-').replace(/\s+/g, '_');
    const reportRel = `${ACCEPT_DIR}/验收报告_${stamp}.md`;
    const reportMd = String(reply).replace(/```json[\s\S]*?```\s*$/, '').trim();
    const head = `> 工作台判定：**${verdict}**（总分 ${total} · 评级 ${grade}；门槛：总分 ≥ ${passTotal}，每项 ≥ ${passDim}，且没有阻断问题）${reasons.length ? `\n> 打回原因：${reasons.join('；')}` : ''}\n\n`;
    await fs.writeFile(p(dir, reportRel), reportMd.replace(/^(# .*\n)/, `$1\n${head}`) || head, 'utf8');
    await automaticWord(dir, reportRel).catch(() => {});
    const result = { at: now(), scores, total, grade, verdict, aiVerdict: j.verdict || '', reasons, summary: String(j.summary || ''), issues, strengths: Array.isArray(j.strengths) ? j.strengths.slice(0, 10) : [], reportRel, passTotal, passDim, engine: acceptEngineLabel, ...(cfg.writer?.engine === 'agy' && acceptModel ? { inspectorModel: acceptModel } : {}) };
    const st2 = await readState(dir);
    st2.acceptance = result;
    st2.acceptHistory = [{ at: result.at, total, grade, verdict, reportRel }, ...(st2.acceptHistory || [])].slice(0, 20);
    await writeState(dir, st2);
    emit('accept', { name, acceptance: result });
    return result;
  } catch (e) {
    emit('accept', { name, error: e.message });
    throw e;
  } finally {
    running.delete(name);
    emit('running', { name, running: null });
  }
}

function mockAcceptReply() {
  return `# 系统验收报告（演示）

## 一、总评
评级 B，结论：打回。画面与提示词扎实，但钩子偏弱。

## 二、分项评分
| 维度 | 分数 | 依据 |
|---|---|---|
| 爆款潜力 | 6.5 | 前 3 秒缺少反差（演示） |

## 四、问题清单
1. 【阻断】剧本开场没有钩子（演示）

\`\`\`json
{"scores":{"爆款潜力":6.5,"商业化价值":7.2,"剧本与叙事":7.8,"人物与情绪":7.5,"视觉与一致性":8.6,"提示词可执行性":8.4,"声音设计":8.0,"合规与风险":9.0},"grade":"B","verdict":"打回","summary":"制作扎实，但开场钩子太弱（演示）","issues":[{"severity":"阻断","doc":"story","where":"剧本 开场","problem":"前 3 秒没有冲突或反差，观众容易划走","fix":"开场直接给出小女孩撑伞护猫的反差瞬间，再倒叙"},{"severity":"重要","doc":"video","where":"分镜一","problem":"0–2 秒动作过多","fix":"拆成两个镜头"},{"severity":"次要","doc":"sound","where":"3.5 秒","problem":"猫叫时机与画面不同步","fix":"改到 3.8 秒"}],"strengths":["人物一致性好","光影统一"]}
\`\`\``;
}

// 按验收意见重做：把选中的问题按文档分组，交给写作模型在项目会话里修改
export async function acceptRework(cfg, name, dir, ids) {
  const st = await readState(dir);
  const a = st.acceptance;
  if (!a) throw new Error('还没有验收结果');
  const list = a.issues.filter((x) => !ids?.length || ids.includes(x.id));
  if (!list.length) throw new Error('没有选中要重做的问题');
  const title = (k) => (k === 'viral' ? '爆款拆解报告' : k === 'other' ? '其他' : docByKey(k)?.title || k);
  const groups = {};
  for (const x of list) (groups[x.doc] = groups[x.doc] || []).push(x);
  const body = Object.entries(groups).map(([k, xs]) => `### ${title(k)}${docByKey(k) ? `（${docByKey(k).file}）` : ''}\n${xs.map((x) => `- 【${x.severity}】${x.where}：${x.problem}\n  修改要求：${x.fix}`).join('\n')}`).join('\n\n');
  const prompt = `【验收打回】独立验收给出的结论是"${a.verdict}"（总分 ${a.total}，评级 ${a.grade}）。请按下面的验收意见修改对应文档：

${body}

要求：逐条落实；有更好的改法可以替换，但要说明理由；不得退化验收里列出的优点（${(a.strengths || []).join('；') || '无'}）。如果改动影响其他文档（人物外观、锁面短语、@图片N 编号、镜头时间、站位等），同步修改，保持一致。完成后用几句话说明每份文档改了什么，并提醒用户可以再验收一次。`;
  const display = `✅ 按验收意见重做（${list.length} 条）：\n${list.map((x) => `· 【${x.severity}】${title(x.doc)} · ${x.where}：${x.problem}`).join('\n')}`;
  return chat(cfg, name, dir, { display, prompt, meta: { acceptRework: true } });
}

// ---------- 参考文件夹 ----------
export async function setRefDirs(dir, name, list) {
  if (running.has(name)) throw new Error('模型正在工作，等这一轮结束再改参考文件夹。');
  const out = [];
  for (const d of list || []) { const c = await checkRefDir(d, dir); if (!out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c); }
  if (out.length > 10) throw new Error('最多挂 10 个参考文件夹');
  const st = await readState(dir);
  st.refDirs = out;
  await writeState(dir, st);
  return refStatus(dir);
}
// 每个参考文件夹的文件数，供界面显示
export async function refStatus(dir) {
  const st = await readState(dir);
  const dirs = st.refDirs || [];
  if (!dirs.length) return { dirs: [] };
  const r = await prepareRefs(dir, dirs, META);
  return { dirs: r.folders };
}

// ---------- 视频生成（Seedance） ----------
const clampDur = (d) => (d > 0 ? Math.min(30, Math.max(4, Math.ceil(Math.round(d*1000)/1000))) : -1);
const videoRatios = new Set(['16:9', '9:16', '1:1', '3:4', '4:3', '21:9']);
// Resolve explicit directions before the project default. A scene object such as
// “方形钟楼” or a time code such as 00:09:16 is not a framing instruction.
function ratioOf(source, fallback = '16:9', taggedOnly = false) {
  const text = String(source || '').replaceAll('：', ':').replace(/\*/g, '');
  const format = /(?:画面比例|视频比例|画幅(?:比例)?|画面尺寸|宽高比|长宽比|纵横比|比例|尺寸|--ratio|aspect\s*ratio)\s*(?:为|是|采用|设为)?\s*[:=]?\s*$/i;
  const terms = /(?<!\d)(?<!\d:)(?:16\s*:\s*9|9\s*:\s*16|1\s*:\s*1|3\s*:\s*4|4\s*:\s*3|21\s*:\s*9)(?!\d|:\d)|(?:横版|横屏|竖版|竖屏|正方形|方形)(?=$|[\s，。、；:（）(),;]|画幅|构图|比例|视频|成片|画面|格式|镜头|拍摄)/gu;
  let best = videoRatios.has(fallback) ? fallback : '16:9', rank = 0;
  for (const match of text.matchAll(terms)) {
    const word = match[0].replace(/\s/g, '');
    const exact = videoRatios.has(word);
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    const anchor = before.replace(/(?:(?:横版|横屏|竖版|竖屏|正方形|方形)\s*)?[（(]?\s*$/, '');
    const tag = format.test(anchor);
    const offset = match.index + match[0].length;
    const framing = /^\s*(?:画幅|构图|比例|拍摄|成片|画面|格式|镜头)/.test(text.slice(offset, offset + 10));
    if (!tag && !framing) {
      if (taggedOnly || /(?:时间(?:码)?|时钟|钟表|报时|时刻)(?:为|是)?\s*:?\s*$/.test(before)) continue;
      if (word.endsWith('方形') && before.trim()) continue;
      if (!/(?:^|[\s，。、；:（）(),;]|采用|使用|改为|设为|输出|按|为|以|做成|横版|横屏|竖版|竖屏)$/.test(before)) continue;
    }
    // A labeled output format takes precedence over a prop's aspect ratio.
    const output = tag && /(?:视频|成片|画幅|画面|--ratio|aspect\s*ratio)[^，。\n]{0,10}$/i.test(anchor);
    const score = (output ? 6 : tag ? 4 : framing ? 2 : 0) + (exact ? 2 : 1);
    if (score <= rank) continue;
    rank = score;
    best = exact ? word : word.startsWith('横') ? '16:9' : word.startsWith('竖') ? '9:16' : '1:1';
  }
  return best;
}

// 已经生成好的图：编号 → 文件（以清单为准，文件要真的在）
async function readyImages(dir) {
  const out = new Map();
  for (const m of await readManifest(dir)) {
    const f = m.rel ? p(dir, m.rel) : m.file;
    if (f && (await fs.access(f).then(() => true, () => false))) out.set(m.n, f);
  }
  return out;
}

// 组装要提交的视频任务。keys：['clip:3', …]；nodes：画布里的自由视频节点 [{ id, title, prompt, refs:[n], duration }]
// ---------- 角色声线库（补丁 2026-12-02）----------
// 项目里的 声线/ 文件夹：一个角色一段声音样本，文件名就是角色名（可写别名：王磊、胖子.mp3）。
// 生成视频时，工作台看这一组提示词里谁有台词（"王磊【画内】：…""无勉（四川话）：…"），
// 自动带上对应声线当 Seedance 2.5 的声音参考（reference_audio），并在提示词末尾写明"某某的声音参考音频N"。
// 续集 / 参考文件夹里的项目如果也有 声线/，本项目没有的角色会沿用那边的（本项目的优先）。
export const VOICE_DIR = '声线';
const VOICE_EXT = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;
const VOICE_OFF = '停用_'; // 文件名以它开头 = 这个角色不参考声线（靠文字描述定音色）
// 声线净化（2026-12-03）：参考声音里的环境音、底噪会被视频模型学进去，导致新视频的说话声发闷不通透。
// 上传时自动处理：立体声人声增强（压掉两侧的环境声 / 音乐）→ 切掉 90Hz 以下轰鸣 → 频谱降噪 → 句间噪声门 → 响度统一。
// 和人声完全叠在一起的背景音乐去不掉（那需要 AI 人声分离）。原始文件留在 声线/原始/。
const VOICE_CLEAN = 'aformat=channel_layouts=stereo,dialoguenhance=original=0:enhance=1:voice=4,pan=mono|c0=FC,highpass=f=90,afftdn=nr=18:nf=-38:tn=1,agate=threshold=0.02:ratio=4:attack=5:release=180:range=0.05,loudnorm=I=-18:TP=-2,afade=t=in:d=0.05';
function ffmpegPath() {
  const cands = [process.env.WB_FFMPEG, path.join(process.env.LOCALAPPDATA || '', 'AI Studio', 'ffmpeg.exe')].filter(Boolean);
  for (const c of cands) { try { if (fsSync.existsSync(c)) return c; } catch {} }
  return 'ffmpeg';
}
export async function cleanVoiceFile(input, output) {
  const { spawn } = await import('node:child_process');
  await new Promise((resolve, reject) => {
    const c = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-vn', '-af', VOICE_CLEAN, '-ar', '44100', '-b:a', '192k', output], { windowsHide: true });
    let err = ''; c.stderr.on('data', (d) => { err += d; });
    c.on('error', reject); c.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-300) || `ffmpeg 退出码 ${code}`))));
  });
}
const MAX_VOICES = 3; // Seedance 一次最多带几段声音参考（保守取 3）
export async function voiceLib(dir) {
  const st = await readState(dir).catch(() => ({}));
  const s = await seriesOf(dir).catch(() => null);
  const roots = [{ root: dir, from: '' }, ...(st.refDirs || []).map((d) => ({ root: d, from: path.basename(d) })), ...(s ? [{ root: s.dir, from: `系列《${s.name}》` }] : [])];
  const out = [], seen = new Set();
  for (const { root, from } of roots) {
    for (const f of await fs.readdir(path.join(root, VOICE_DIR)).catch(() => [])) {
      if (!VOICE_EXT.test(f)) continue;
      const disabled = f.startsWith(VOICE_OFF);
      const names = f.replace(VOICE_EXT, '').replace(VOICE_OFF, '').split(/[、,，\s]+/).map((s) => s.trim()).filter(Boolean);
      if (!names.length || names.every((n) => seen.has(n))) continue;
      names.forEach((n) => seen.add(n));
      const file = path.join(root, VOICE_DIR, f);
      const size = (await fs.stat(file).catch(() => null))?.size || 0;
      out.push({ names, file, size, from, disabled, rel: from ? null : `${VOICE_DIR}/${f}` });
    }
  }
  return out;
}
// 找出一段提示词里有台词的角色（按第一次开口的先后）
function speakersIn(text, lib) {
  const hits = [];
  for (const v of lib) {
    let first = Infinity;
    for (const n of v.names) {
      const re = new RegExp(`${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:（[^）\\n]{0,30}）|【[^】\\n]{0,30}】|\\([^)\\n]{0,30}\\))*\\s*[：:]\\s*[“"「『]`);
      const m = re.exec(text); if (m && m.index < first) first = m.index;
    }
    if (first < Infinity) hits.push({ v, at: first });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.v);
}
// 这一组里所有开口的角色（不管有没有声线）
function allSpeakersIn(text, lib) {
  const known = lib.flatMap((v) => v.names);
  const out = new Set();
  for (const m of String(text).matchAll(/([一-龥·]{1,6})(?:（[^）\n]{0,30}）|【[^】\n]{0,30}】|\([^)\n]{0,30}\))+\s*[：:]\s*[“"「『]/g)) {
    let n = m[1];
    const k = known.find((x) => n.endsWith(x)); if (k) n = lib.find((v) => v.names.includes(k)).names[0]; // "然后王磊（…）" → 王磊
    if (!NOT_SPEAKER.test(n) && !/^(切到|切回|转到|回到|闪回|镜头|画面)/.test(n)) out.add(n);
  }
  return [...out];
}
// 判断一组该不该带声线：Seedance 分不清一段参考声音属于画面里哪个人，只给部分角色声线时，
// 会把这个音色套到这一组所有开口的人身上（2026-12-02 用户实测：王磊、无向阳都变成胖子的声音）。
// 所以只有这一组每个开口的角色都有声线时才带；否则整组都不带，并说明缺谁。
function voicePlan(text, lib, have = [], allowPartial = false) {
  const voiced = speakersIn(text, lib.filter((v) => !v.disabled)).filter((v) => !have.includes(v.file));
  const names = new Set(voiced.flatMap((v) => v.names));
  const missing = allSpeakersIn(text, lib).filter((n) => !names.has(n));
  if (!voiced.length) return { voices: [], missing: [] };
  if (missing.length && !allowPartial) return { voices: [], missing };
  if (have.length + voiced.length > MAX_VOICES) return { voices: [], missing: [], tooMany: voiced.map((v) => v.names[0]) };
  return { voices: voiced, missing: [], textOnly: allowPartial ? missing : [] };
}
async function attachVoices(dir, jobs) {
  const lib = await voiceLib(dir);
  if (!lib.length) return;
  for (const j of jobs) {
    if (j.req.mode === 'first' || j.req.mode === 'firstlast' || j.noVoice) continue; // 首帧 / 首尾帧模式不能带声音参考
    const have = j.req.audios || [];
    // 这一组在画布上手动关掉的角色：当作没有声线（同组其他人的声线也不带，避免串音）
    const jlib = j.voiceOff?.length ? lib.map((v) => (v.names.some((n) => j.voiceOff.includes(n)) ? { ...v, disabled: true } : v)) : lib;
    const plan = voicePlan(j.req.prompt, jlib, have, !!j.voicePartial);
    if (plan.missing.length) { const man = plan.missing.filter((n) => j.voiceOff?.includes(n)); j.voiceSkip = man.length ? `这一组手动关掉了 ${man.join('、')} 的声线参考，为避免串音，整组都不带声线（靠文字定音色）` : `这一组还有 ${plan.missing.join('、')} 说话但没有声线，只给部分人会串音，整组先不带`; continue; }
    if (plan.tooMany) { j.voiceSkip = `这一组有 ${plan.tooMany.length} 个角色说话，超过一次最多 3 段声线，先不带`; continue; }
    const sp = plan.voices;
    if (!sp.length) continue;
    j.req.audios = [...have, ...sp.map((v) => v.file)];
    const idx = (i) => have.length + i + 1;
    const lines = sp.map((v, i) => `音频${idx(i)}只属于${v.names[0]}：只有${v.names[0]}开口说话时，才使用音频${idx(i)}的音色、嗓音质感和口音`);
    j.req.prompt = `${j.req.prompt.trim()}\n\n【声线参考】${lines.join('；')}。${sp.length > 1 ? '不同角色的声音要明显不同，' : ''}每段参考音频只对应它所属的那个角色，绝不能套用到其他角色身上；只模仿音色，不要说出参考音频里的内容，也不要把参考音频当背景声放出来。${plan.textOnly?.length ? `${plan.textOnly.join('、')}不使用任何参考音频，按提示词里写的嗓音和语气说话，声音要和有参考音频的角色明显不同。` : ''}`;
    j.voices = sp.map((v) => v.names[0]);
  }
}
// 剧本和视频提示词里说过话的角色（按台词多少排序），给声线库生成"每个角色一个声线槽"
const NOT_SPEAKER = /^(时间|画面|标注|目标时长|成片语言|表演|段落|内容|估时|参考图|景别|机位|声音|台词|画内|画外|镜号|备注|说明|注意|要求|风格|画幅|场景|地点|人物|道具|音效|配乐|旁白提示|提示|锁|对象)$/;
export async function speakingCharacters(dir) {
  const count = new Map();
  const add = (n) => { n = n.trim(); if (n && n.length <= 6 && !NOT_SPEAKER.test(n) && !/[第组场集镜秒]$/.test(n) && !/^(切到|切回|转到|回到|闪回|镜头|画面|推到|拉到|跟到)/.test(n)) count.set(n, (count.get(n) || 0) + 1); };
  const script = await fs.readFile(p(dir, '剧本', '剧本.md'), 'utf8').catch(() => '');
  for (const m of script.matchAll(/^(?:【[^】\n]{0,10}】)?([一-龥·]{1,6})(?:（[^）\n]{0,30}）)?：/gm)) add(m[1]);
  const video = await fs.readFile(p(dir, CORE.video.file), 'utf8').catch(() => '');
  for (const m of video.matchAll(/([一-龥·]{1,6})(?:（[^）\n]{0,30}）|【[^】\n]{0,30}】)\s*[：:]\s*[“"「『]/g)) add(m[1]);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, lines: n }));
}
// 视频提示词的每一组会自动带谁的声线（画布上显示用）
export async function voiceMap(dir) {
  const lib = await voiceLib(dir);
  if (!lib.length) return {};
  const view = await videoView(dir), out = {};
  // 每组：有声线的角色（voices）、开口但没有声线 / 声线库里停用的角色（missing）；画布按这一组的开关再算最终带不带
  view.clips.forEach((c, i) => {
    const text = c.copyText || '';
    const voiced = speakersIn(text, lib.filter((v) => !v.disabled)).slice(0, 6);
    const names = new Set(voiced.flatMap((v) => v.names));
    const missing = allSpeakersIn(text, lib).filter((n) => !names.has(n));
    if (voiced.length || missing.length) out[`clip:${i + 1}`] = { voices: voiced.map((v) => ({ name: v.names[0], rel: v.rel })), missing };
  });
  return out;
}
export async function renameVoice(dir, rel, name) {
  const f = path.resolve(dir, String(rel || ''));
  if (!f.startsWith(path.resolve(dir, VOICE_DIR) + path.sep)) throw new Error('路径无效');
  const nm = String(name || '').replace(/[\\/:*?"<>|\r\n]/g, '').trim().slice(0, 40);
  if (!nm) throw new Error('请填写角色名');
  const ext = path.extname(f);
  for (const x of await fs.readdir(p(dir, VOICE_DIR)).catch(() => [])) if (x.replace(VOICE_EXT, '') === nm && p(dir, VOICE_DIR, x) !== f) await fs.rm(p(dir, VOICE_DIR, x), { force: true });
  await fs.rename(f, p(dir, VOICE_DIR, nm + ext));
  await syncVoiceToSeries(dir, nm + ext).catch(() => {});
  return { ok: true };
}
export async function saveVoice(dir, name, ext, req) {
  const nm = String(name || '').replace(/[\\/:*?"<>|\r\n]/g, '').trim().slice(0, 40);
  if (!nm) throw new Error('请填写角色名');
  const e = String(ext || 'mp3').toLowerCase().replace(/^\./, '');
  if (!VOICE_EXT.test('.' + e)) throw new Error('只支持 mp3 / wav / m4a / aac / ogg / flac');
  await fs.mkdir(p(dir, VOICE_DIR, '原始'), { recursive: true });
  for (const f of await fs.readdir(p(dir, VOICE_DIR)).catch(() => [])) if (f.replace(VOICE_EXT, '').replace(VOICE_OFF, '') === nm) await fs.rm(p(dir, VOICE_DIR, f), { force: true }); // 同名替换
  const chunks = []; for await (const c of req) chunks.push(c);
  const buf = Buffer.concat(chunks);
  if (buf.length > 20 * 1024 * 1024) throw new Error('声音文件太大（超过 20MB），截一段 3–10 秒的就够了');
  const raw = p(dir, VOICE_DIR, '原始', `${nm}.${e}`);
  await fs.writeFile(raw, buf);
  // 自动净化成 mp3；ffmpeg 不可用或处理失败就直接用原文件
  let out = `${nm}.mp3`, cleaned = true;
  try { await cleanVoiceFile(raw, p(dir, VOICE_DIR, out)); } catch (err) { console.error('声线净化失败', err.message); out = `${nm}.${e}`; cleaned = false; await fs.copyFile(raw, p(dir, VOICE_DIR, out)); }
  await syncVoiceToSeries(dir, out).catch(() => {});
  return { ok: true, cleaned };
}
// 启用 / 停用某个角色的声线参考（文件名加或去掉"停用_"）；系列文件夹里的同步副本一起改
export async function toggleVoice(dir, rel) {
  const f = path.resolve(dir, String(rel || ''));
  if (!f.startsWith(path.resolve(dir, VOICE_DIR) + path.sep)) throw new Error('路径无效');
  const base = path.basename(f), on = base.startsWith(VOICE_OFF);
  const nb = on ? base.slice(VOICE_OFF.length) : VOICE_OFF + base;
  await fs.rename(f, path.join(path.dirname(f), nb));
  const s = await seriesOf(dir);
  const sf = path.join(s.dir, VOICE_DIR, base);
  if (await fs.access(sf).then(() => true, () => false)) await fs.rename(sf, path.join(s.dir, VOICE_DIR, nb)).catch(() => {});
  return { ok: true, disabled: !on };
}
// 声线同步到系列文件夹：同系列的其他集没有这个角色的声线时会自动沿用（同名的先删掉旧的，避免别名不同的两份并存）
async function syncVoiceToSeries(dir, file) {
  const s = await seriesOf(dir);
  const vdir = path.join(s.dir, VOICE_DIR);
  await fs.mkdir(vdir, { recursive: true });
  const names = file.replace(VOICE_EXT, '').split(/[、,，\s]+/).filter(Boolean);
  for (const f of await fs.readdir(vdir).catch(() => [])) if (f.replace(VOICE_EXT, '').split(/[、,，\s]+/).some((n) => names.includes(n))) await fs.rm(path.join(vdir, f), { force: true });
  await fs.copyFile(p(dir, VOICE_DIR, file), path.join(vdir, file));
}
export async function deleteVoice(dir, rel) {
  const f = path.resolve(dir, String(rel || ''));
  if (!f.startsWith(path.resolve(dir, VOICE_DIR) + path.sep)) throw new Error('路径无效');
  await fs.rm(f, { force: true });
  return { ok: true };
}

/** 扫描当前项目、参考目录、同系列以及全部历史项目中的所有声线样本，供试听与一键复用 */
export async function allAvailableVoices(dir, projectsDir) {
  const st = await readState(dir).catch(() => ({}));
  const s = await seriesOf(dir).catch(() => null);
  const roots = [
    { root: dir, source: '当前项目', isCurrent: true },
    ...(st.refDirs || []).map((d) => ({ root: d, source: `参考 · ${path.basename(d)}`, isCurrent: false })),
    ...(s ? [{ root: s.dir, source: `系列《${s.name}》`, isCurrent: false }] : []),
  ];
  if (projectsDir) {
    const entries = await fs.readdir(projectsDir, { withFileTypes: true }).catch(() => []);
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      const projRoot = path.join(projectsDir, ent.name);
      if (path.resolve(projRoot) === path.resolve(dir)) continue;
      roots.push({ root: projRoot, source: ent.name, isCurrent: false });
    }
  }
  const seenFiles = new Set();
  const out = [];
  for (const { root, source, isCurrent } of roots) {
    const vdir = path.join(root, VOICE_DIR);
    for (const f of await fs.readdir(vdir).catch(() => [])) {
      if (!VOICE_EXT.test(f)) continue;
      const full = path.resolve(vdir, f);
      if (seenFiles.has(full)) continue;
      seenFiles.add(full);
      const disabled = f.startsWith(VOICE_OFF);
      const names = f.replace(VOICE_EXT, '').replace(VOICE_OFF, '').split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
      if (!names.length) continue;
      const size = (await fs.stat(full).catch(() => null))?.size || 0;
      out.push({ names, fileName: f, source, file: full, size, disabled, isCurrent });
    }
  }
  return out;
}

/** 从历史/其他项目复用一段声线并绑定给当前项目的指定角色 */
export async function reuseVoiceFromFile(dir, srcFile, targetName) {
  const nm = String(targetName || '').replace(/[\\/:*?"<>|\r\n]/g, '').trim().slice(0, 40);
  if (!nm) throw new Error('请填写角色名');
  const ext = path.extname(String(srcFile || '')) || '.mp3';
  if (!VOICE_EXT.test(ext)) throw new Error('不支持的音频格式');
  await fs.mkdir(p(dir, VOICE_DIR), { recursive: true });
  for (const f of await fs.readdir(p(dir, VOICE_DIR)).catch(() => [])) {
    if (f.replace(VOICE_EXT, '').replace(VOICE_OFF, '') === nm) {
      await fs.rm(p(dir, VOICE_DIR, f), { force: true });
    }
  }
  const outName = `${nm}${ext.toLowerCase()}`;
  const dst = p(dir, VOICE_DIR, outName);
  if (path.resolve(srcFile) !== path.resolve(dst)) {
    await fs.copyFile(srcFile, dst);
  }
  await syncVoiceToSeries(dir, outName).catch(() => {});
  return { ok: true, rel: `${VOICE_DIR}/${outName}` };
}

export async function buildVideoJobs(dir, opts = {}) {
  const { keys = [], nodes = [] } = opts;
  const view = await videoView(dir);
  const files = await readyImages(dir);
  const names = new Map(view.images.map((i) => [i.n, i.name]));
  const metadata = await readJson(p(dir, META, 'project.json'), {});
  const ratio = ratioOf(view.preamble, metadata?.aspectRatio);
  const jobs = [];
  const mk = (key, label, text, refNums, duration, rel, jobRatio = ratio) => {
    const up = refNums.filter((n) => files.has(n)).map((n) => ({ n, name: names.get(n) || '' }));
    const missing = refNums.filter((n) => !files.has(n));
    jobs.push({
      key, label, rel, missing, refs: up.map((r) => r.n),
      req: { prompt: toSeedancePrompt(text, up, names), images: up.map((r) => files.get(r.n)), duration, ratio: jobRatio },
    });
  };
  for (const key of keys) {
    const k = Number(String(key).replace('clip:', ''));
    const c = view.clips[k - 1];
    if (!c) continue;
    const direction = [c.intro, ...c.shots.map(i => view.groups[i - 1]?.body)].join('\n');
    mk(`clip:${k}`, `第${k}组`, c.copyText, c.refs.map((r) => r.n), clampDur(c.generationSec), `${VIDEO_DIR}/第${k}组.mp4`, ratioOf(direction, ratio, true));
  }
  // 画布里的引用：{ n } = 项目图片编号；{ rel } = 项目里的文件（素材、画布生成的图、声线 mp3…）
  const refFile = async (r) => {
    if (r && r.n) return files.get(Number(r.n)) || null;
    if (r && r.rel) {
      const f = path.resolve(dir, String(r.rel));
      if (!f.startsWith(path.resolve(dir) + path.sep)) return null;
      return (await fs.access(f).then(() => true, () => false)) ? f : null;
    }
    return null;
  };
  const params = opts.params || {};
  for (const j of jobs) { // 画布上给绑定组单独设的分辨率、比例、声音、声线参考
    const pr = params[j.key]; if (!pr) continue;
    Object.assign(j.req, pickVideoParams(pr));
    j.req.audios = (await Promise.all((pr.audios || []).map(refFile))).filter(Boolean);
    // 画布上额外连进来的图（自己上传的、截图等）：排在项目参考图后面一起上传，并在【参考图】里写上名字
    const extra = [];
    for (const r of (pr.extraImages || []).slice(0, 20)) { const f = await refFile(r); if (f) extra.push({ f, name: String(r.name || path.basename(f)).replace(/[\r\n]/g, ' ').slice(0, 60) }); }
    if (extra.length) {
      const base = j.req.images.length;
      j.req.images = [...j.req.images, ...extra.map((x) => x.f)];
      const add = extra.map((x, i) => `图片${base + i + 1}：${x.name}`).join('；');
      j.req.prompt = /^【参考图】/.test(j.req.prompt) ? j.req.prompt.replace(/^(【参考图】[^\n]*)/, `$1；${add}`) : `【参考图】${add}\n\n${j.req.prompt}`;
    }
  }
  for (const nd of nodes) {
    const id = String(nd.id).replace(/[^\w-]/g, '').slice(0, 40);
    if (!id) continue;
    const rel = `${VIDEO_DIR}/画布_${id.slice(0, 40)}.mp4`;
    if (Array.isArray(nd.images) || Array.isArray(nd.audios)) { // 画布节点：提示词已经把引用换成"图片1/音频1"
      const images = (await Promise.all((nd.images || []).map(refFile))).filter(Boolean);
      const audios = (await Promise.all((nd.audios || []).map(refFile))).filter(Boolean);
      if(images.length!==(nd.images||[]).length||audios.length!==(nd.audios||[]).length) throw Error('部分参考文件已移动，请重新选择。');
      jobs.push({ key: `node:${id}`, label: nd.title || '画布视频', rel, missing: [], refs: [], req: { prompt: String(nd.prompt || '').trim(), images, audios, duration: clampDur(Number(nd.duration) || 0), ratio, ...pickVideoParams(nd) } });
      continue;
    }
    mk(`node:${id}`, nd.title || '画布视频', String(nd.prompt || '').replace(/\{\{img:(\d+)\}\}/g, '@图片$1'), (nd.refs || []).map(Number), clampDur(Number(nd.duration) || 0), rel);
  }
  for (const j of jobs) { // 画布上可以给某组关掉自动声线，或只关掉某几个角色的声线参考
    if (params[j.key]?.noVoice) j.noVoice = true;
    if (params[j.key.replace(/~\d+$/, '')]?.voicePartial) j.voicePartial = true; // 关掉某人后，其他人仍然带声线（可能串音，用户自己选）
    const off = params[j.key.replace(/~\d+$/, '')]?.voiceOff; if (Array.isArray(off) && off.length) j.voiceOff = off.map(String).slice(0, 20);
  }
  await attachVoices(dir, jobs).catch((e) => console.error('声线库', e.message)); // 补丁：有台词的角色自动带上声线
  const counts = { ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, v.count])), ...Object.fromEntries(nodes.map((nd) => [`node:${String(nd.id).replace(/[^\w-]/g, '').slice(0, 40)}`, nd.count])) };
  for (const j of jobs) if (j.req.mode==='first' || j.req.mode==='firstlast') j.req.ratio='adaptive';
  return expandCount(jobs, (j) => counts[j.key]);
}
const VIDEO_MODELS_OK = /^[\w.\-]{2,80}$/;
function pickVideoParams(p) {
  const o = {};
  if (['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'].includes(p.ratio)) o.ratio = p.ratio;
  if (['480p', '720p', '1080p', '4k'].includes(p.resolution)) o.resolution = p.resolution;
  if (typeof p.generateAudio === 'boolean') o.generateAudio = p.generateAudio;
  if (p.model && VIDEO_MODELS_OK.test(p.model)) o.model = p.model;
  if (Number(p.duration) >= 4) o.duration = Math.min(30, Math.ceil(Math.round(Number(p.duration)*1000)/1000));
  if (['omni', 't2v', 'first', 'firstlast'].includes(p.mode)) o.mode = p.mode;
  for (const k of ['draft', 'watermark', 'cameraFixed', 'returnLastFrame']) if (typeof p[k] === 'boolean') o[k] = p[k];
  return o;
}
// 一次生成多条（1/2/4）：第 2 条起 key 加 ~2、~3，文件名加 _2、_3
function expandCount(jobs, countOf) {
  const out = [];
  for (const j of jobs) {
    const n = Math.max(1, Math.min(4, Number(countOf(j)) || 1));
    out.push(j);
    for (let i = 2; i <= n; i++) out.push({ ...j, key: `${j.key}~${i}`, label: `${j.label}（第${i}条）`, rel: j.rel.replace(/\.mp4$/, `_${i}.mp4`), req: { ...j.req } });
  }
  return out;
}

// ---------- 画布：生图节点 ----------
// o：{ id, prompt, refs:[{n}|{rel}], size, quality, format, background, compression, count, model }
export async function startCanvasImage(cfg, name, dir, o) {
  const id = String(o.id || '').replace(/[^\w-]/g, '').slice(0, 40);
  if (!id) throw new Error('节点不对');
  const prompt = String(o.prompt || '').trim();
  if (!prompt) throw new Error('先写提示词');
  const files = await readyImages(dir);
  const refFiles = [];
  for (const r of o.refs || []) {
    if (r?.n && files.has(Number(r.n))) refFiles.push(files.get(Number(r.n)));
    else if (r?.rel) { const f = path.resolve(dir, String(r.rel)); if (f.startsWith(path.resolve(dir) + path.sep) && (await fs.access(f).then(() => true, () => false))) refFiles.push(f); }
  }
  if(refFiles.length!==(o.refs||[]).length || refFiles.length>16) throw Error('请检查参考文件。单次最多使用 16 张。');
  const SIZES = { 横版: cfg.images.sizes['横版'], 竖版: cfg.images.sizes['竖版'], 方形: cfg.images.sizes['方形'] || '1024x1024' };
  const size = SIZES[o.size] || (/^\d{3,4}x\d{3,4}$/.test(o.size || '') ? o.size : 'auto');
  const count = Math.max(1, Math.min(4, Number(o.count) || 1));
  const fmt = ['png', 'jpeg', 'webp'].includes(o.format) ? o.format : 'png';
  const key = `img:${id}`, log = await logger(dir);
  const io = { emit: (tasks) => emit('videos', { name, tasks }) };
  const finished=watchLocalGeneration(dir,key);
  try{await updateTask(dir, key, { state: '生成中', kind: 'image', error: null, rels:[],partial:false,mock:!!cfg.mock,label: '画布生图', startedAt: Date.now() }, io)}catch(e){finished();throw e}
  (async () => {
    try {
      log(`\n[画布生图] ${id} ×${count}（参考图 ${refFiles.length} 张）`);
      await fs.mkdir(p(dir, '画布'), { recursive: true });
      const stamp=Date.now().toString(36);
      const results=await gatherTakes(count,()=>callOpenAIRetry(cfg, {
        prompt, size, refFiles: refFiles.slice(0, 16),
        model: o.model && /^[\w.\-]{2,60}$/.test(o.model) ? o.model : undefined,
        quality: ['low', 'medium', 'high'].includes(o.quality) ? o.quality : undefined,
        format: fmt, background: ['transparent', 'opaque'].includes(o.background) ? o.background : undefined,
        compression: o.compression,
      }, {tag:'画布生图 '+id}),async(bytes,index)=>{
        const rel='画布/图片_'+id.slice(0,40)+'_'+stamp+(count>1?'_'+(index+1):'')+'.'+(fmt==='jpeg'?'jpg':fmt);
        await atomicDocument(p(dir,rel),bytes);
        return rel;
      },rels=>updateTask(dir,key,{rels,rel:rels[0]},io));
      const {rels,partial,reason}=results;
      await updateTask(dir,key,{state:'完成',rel:rels[0],rels,partial,doneAt:Date.now(),mock:!!cfg.mock,error:partial?reason.replace(/sk-[\w*-]+/g,'…').slice(0,150):null},io);
    } catch (e) {
      await updateTask(dir, key, { state: '失败', error: e.message.replace(/sk-[\w*-]+/g, 'sk-…') }, io);
    }
  })().catch(()=>{}).finally(finished);
}

// ---------- 画布：资产 ----------
// 项目图片（生图结果）+ 素材（上传的图片/视频/声音）+ 生成的视频 + 画布里生成的图
export async function canvasAssets(dir) {
  const files = await readyImages(dir);
  const jobs = await collectImageJobs(dir);
  const images = [];
  for (const j of jobs.filter((x) => files.has(x.n))) {
    const f = files.get(j.n);
    images.push({ type: 'image', n: j.n, name: `@图片${j.n} ${j.name}`, rel: path.relative(dir, f).replace(/\\/g, '/'), t: (await fs.stat(f).catch(() => null))?.mtimeMs || 0 });
  }
  const listDir = async (sub, kindOf) => {
    const out = [];
    for (const f of await fs.readdir(p(dir, sub)).catch(() => [])) {
      const k = kindOf(f); if (!k) continue;
      const st = await fs.stat(p(dir, sub, f)).catch(() => null);
      if (st?.isFile()) out.push({ type: k, rel: `${sub}/${f}`, name: f, t: st.mtimeMs });
    }
    return out.sort((a, b) => b.t - a.t);
  };
  const kindOf = (f) => ({ image: 'image', video: 'video', audio: 'audio' }[assetKind(f)] || null);
  return {
    images,
    uploads: await listDir(ASSET_DIR, kindOf),
    canvas: await listDir('画布', kindOf),
    videos: await listDir(VIDEO_DIR, (f) => (/\.(mp4|mov|webm)$/i.test(f) ? 'video' : null)),
  };
}

export async function startVideos(cfg, name, dir, opts) {
  const jobs = await buildVideoJobs(dir, opts);
  if (!jobs.length) throw new Error('没有找到要生成的视频');
  const empty = jobs.filter((j) => !j.req.prompt.trim());
  if (empty.length) throw new Error(`${empty.map((j) => j.label).join('、')} 没有提示词`);
  const log = await logger(dir);
  await startVideoJobs(cfg, dir, jobs, { emit: (tasks) => emit('videos', { name, tasks }), log });
  return jobs.length;
}

export async function recoverVideos(cfg, name, dir, keys) {
  const { recoverVideoJobs } = await import('./seedance.mjs');
  const log=await logger(dir);
  return recoverVideoJobs(cfg,dir,keys,{ emit:tasks => emit('videos',{name,tasks}),log });
}

export async function resumeVideos(cfg, name, dir) {
  const log = await logger(dir);
  await resumeVideoJobs(cfg, dir, { emit: (tasks) => emit('videos', { name, tasks }), log });
}

// ---------- 画布 ----------
const CANVAS = (dir) => p(dir, META, '画布.json');
export async function readCanvas(dir) {
  try { return JSON.parse((await fs.readFile(CANVAS(dir), 'utf8')).replace(/^﻿/, '')); } catch { return null; }
}
export async function saveCanvas(dir, doc, from) {
  if (!doc || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) throw new Error('画布数据不对');
  if (JSON.stringify(doc).length > 5e6) throw new Error('画布数据太大');
  const updatedAt = now();
  await fs.writeFile(CANVAS(dir), JSON.stringify({ ...doc, version: 2, updatedAt }), 'utf8');
  return updatedAt;
}
