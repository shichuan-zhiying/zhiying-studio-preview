import {readConfig,writeConfig,verifyDestination,editMediaConfig} from './lib/private-config.mjs';
import { openDesk, storeDesk, readSnapshot, saveEditedDocument } from './lib/document-desk.mjs';
import { probeMedia } from './lib/connection-probe.mjs';
// AI 漫剧工作台本机服务：node server.mjs，然后打开 http://localhost:8765
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DOCS, docByKey } from './lib/layout.mjs';
import { nextName, renameProject, deleteProject, aiSkill, skillBusy, stopSkillAI, videoView, generatePreviews, saveVideoSection, saveUpload, checkAttachments, attachmentPrompt, assetKind, listAssets, saveFrames, transcribe, viralAnalyze, VIRAL_REPORT, reorderVideo, runAcceptance, acceptRework, readAcceptance, ACCEPT_DIMS, videoModelOf, setVideoModel, saveVideoClip, layoutVideo, autoGroupVideo, setRefDirs, refStatus, problemImages, fixImages, sequelName, createSequel, reuseImages, reuseThumb, videoFramesOf, buildVideoJobs, startVideos, resumeVideos, readCanvas, saveCanvas, startCanvasImage, canvasAssets, assetLib, pickAsset, uploadAsset, changeAssetCat } from './lib/project.mjs';
const resumed = new Set(); // 已接续过视频任务的项目
import { VIDEO_MODELS } from './lib/video.mjs';
import { STAGES, CORE, DEFAULT_STAGES, applyWorkflow } from './lib/layout.mjs';
import * as providers from './lib/providers.mjs';
const { initProviders, runtime: providerRuntime } = providers;
import { initSkills, listSkills, readSkill, saveSkill, createSkill, resetSkill, deleteSkill, listHistory, readHistory, restoreHistory, importSkill, validSkillName } from './lib/skills.mjs';
import { MAX_CONCURRENCY, concurrencyChanged } from './lib/images.mjs';
import { runCodex } from './lib/runners.mjs';
import os from 'node:os';
import { DEFAULT_ARK_BASE, DEFAULT_VIDEO_MODEL, MAX_VIDEO_CONCURRENCY, hasArkKey, readVideoTasks } from './lib/seedance.mjs';
import { bus, validName, isProject, createProject, overview, chat, annotatePrompt, saveDoc, imagePlan, submit, stop, isRunning, readState } from './lib/project.mjs';
import { exportSavedWord } from './lib/word-sync.mjs';
export { bindAutoSyncDocx } from './lib/word-sync.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// 读 JSON 时去掉开头的 BOM（用记事本改过的文件常带 BOM）
const parseJson = (s) => JSON.parse(String(s).replace(/^﻿/, ''));
const cfg = parseJson(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
if (process.argv.includes('--mock') || process.env.WB_MOCK === '1') cfg.mock = true;
// 桌面 App 内嵌运行时（electron/main.mjs 设置 WB_EMBEDDED=1）：设置与密钥放在用户数据目录，项目默认放在"文档"里
const EMBEDDED = process.env.WB_EMBEDDED === '1';
// OpenAI 密钥：在工作台里填写的（secrets.json）优先于系统环境变量
const SECRETS = process.env.WB_SECRETS || path.join(ROOT, 'secrets.json');
let keySource = process.env.OPENAI_API_KEY ? '系统环境变量' : '';
let configIssue='';
let secrets = await readConfig(SECRETS).catch(e=>{configIssue=e.message;return null})||{};
let configSaving=Promise.resolve();
function changeSecret(kind,key,base,remove=false){
  const job=configSaving.catch(()=>{}).then(async()=>{
    const next=editMediaConfig(secrets,kind,key,base,remove);
    await writeConfig(SECRETS,next);secrets=next;
  });
  configSaving=job;return job;
}
{
  if (secrets.openaiApiKey) { process.env.OPENAI_API_KEY = secrets.openaiApiKey; keySource = '工作台设置'; }
  if (secrets.openaiBaseUrl) process.env.OPENAI_BASE_URL = secrets.openaiBaseUrl;
  if (secrets.arkApiKey) process.env.ARK_API_KEY = secrets.arkApiKey;   // 火山方舟（Seedance 视频）
  if (secrets.arkBaseUrl) process.env.ARK_BASE_URL = secrets.arkBaseUrl;
}
const keyTail = () => (process.env.OPENAI_API_KEY ? process.env.OPENAI_API_KEY.slice(-4) : '');
const OFFICIAL = 'https://api.openai.com/v1';
const baseUrl = () => (process.env.OPENAI_BASE_URL || OFFICIAL).replace(/\/+$/, '');
const normBase = (u) => {
  const s = String(u || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\/[^\s/]+(\/[^\s]*)?$/i.test(s)) throw new Error('Base URL 格式不对，应该像 https://api.openai.com/v1');
  return s;
};


// 用户设置：保存位置、写作模型
// WB_PORT / WB_SETTINGS / WB_DEFAULT_PROJECTS 环境变量可换端口、设置文件、默认保存位置（测试和桌面 App 用）
if (process.env.WB_PORT) cfg.port = Number(process.env.WB_PORT);
const SETTINGS = process.env.WB_SETTINGS || path.join(ROOT, 'settings.json');
const settings = { projectsDir: process.env.WB_DEFAULT_PROJECTS || path.resolve(ROOT, cfg.projectsDir), model: '', ...parseJson(await fs.readFile(SETTINGS, 'utf8').catch(() => '{}')) };
// settings.model：''/'sonnet'/'opus' = Claude；'codex:' 或 'codex:<模型名>' = Codex（OpenAI）
// 写作模型由"模型供应商"决定（lib/providers.mjs）：算出引擎、模型、环境变量，供每一轮对话使用
const applyModel = () => {
  const rt = providerRuntime();
  // 省额度：对话上下文超过这个长度就自动压缩（默认 20 万 token）。
  // 不设的话 Claude 会让对话长到 100 万 token，之后每说一句都要把几十万 token 重发一遍。设置里 contextWindow = 0 表示不限制
  const win = settings.contextWindow === 0 ? null : Number(settings.contextWindow) || 200000;
  const env = rt.engine === 'claude' && win ? { ...rt.env, CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(win) } : rt.env;
  // 写作模型选"自动"：每轮由 project.mjs 的 pickAutoModel 决定用 Opus 还是 Sonnet；其他用到 Claude 的地方（改 skill 等）默认 Sonnet
  const auto = rt.engine === 'claude' && rt.model === 'auto';
  cfg.writer = { engine: rt.engine, env, codexArgs: rt.codexArgs, label: auto ? rt.label.replace(/auto$/, '自动') : rt.label, auto };
  cfg.claude.model = auto ? 'sonnet' : rt.engine === 'claude' && rt.model ? rt.model : undefined;
  cfg.codexWriter = { model: rt.engine === 'codex' && rt.model ? rt.model : undefined };
  cfg.geminiWriter = { model: rt.engine === 'gemini' && rt.model ? rt.model : undefined }; // 补丁：Gemini 命令行
  // 补丁：Google Antigravity 订阅；选「智能分工」（studio-auto / 兼容旧版 gemini-auto）时由 project.mjs 按角色路由
  const gAuto = rt.engine === 'agy' && (rt.model === 'studio-auto' || rt.model === 'gemini-auto');
  const team = providers.getTeam();
  cfg.agyWriter = {
    model: gAuto ? team.director : rt.engine === 'agy' && rt.model ? rt.model : undefined,
    auto: gAuto,
    autoMode: gAuto ? 'studio-auto' : '',
    team,
  };
  cfg.backups = providers.backupChain(); // 补丁：Claude 额度用完 / 出故障时按顺序接力的备胎
};
const defaultImageModel = cfg.images.model;
if (settings.imageModel) cfg.images.model = settings.imageModel;
cfg.images.concurrency = settings.imageConcurrency || cfg.images.concurrency || 3; // 同时生成几张图
// 图片验收（Codex）：用哪个模型、思考深度、是否验收。不填模型 = 用 Codex 自己的默认模型
function applyReviewSettings() {
  const r = settings.review || {};
  cfg.codex.reviewModel = r.model || '';
  cfg.codex.reviewEffort = r.effort || '';
  cfg.images.verify = r.enabled !== false;
}
applyReviewSettings();
// 补丁：Codex 能用哪些模型（读 ~/.codex/config.toml 里的默认模型、思考深度和模型目录），给验收模型下拉框用。
// 去掉生图 / 视频 / 语音类模型（不能做看图验收）。读不到就返回空，界面仍可手填。
async function codexCatalog() {
  try {
    const home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    const toml = await fs.readFile(path.join(home, 'config.toml'), 'utf8');
    const top = toml.split(/^\[/m)[0]; // 只看最前面的全局设置
    const val = (k) => new RegExp(`^${k}\\s*=\\s*"([^"]*)"`, 'm').exec(top)?.[1] || '';
    const out = { defaultModel: val('model'), defaultEffort: val('model_reasoning_effort'), models: [] };
    const catFile = val('model_catalog_json');
    if (catFile) {
      const j = JSON.parse((await fs.readFile(path.resolve(home, catFile), 'utf8')).replace(/^﻿/, ''));
      out.models = (j.models || j.data || []).map((m) => m.slug || m.id).filter((s) => s && !/seedream|seedance|image|sora|tts|whisper|embed|audio|auto-review|veo|kling/i.test(s));
    }
    return out;
  } catch { return { defaultModel: '', defaultEffort: '', models: [] }; }
}
// 视频生成（Seedance）设置：模型 ID、分辨率、是否带声音、同时生成几个
cfg.video = {};
function applyVideoSettings() {
  const v = settings.video || {};
  Object.assign(cfg.video, { model: v.model || DEFAULT_VIDEO_MODEL, resolution: v.resolution || '720p', generateAudio: v.generateAudio ?? true, concurrency: v.concurrency || 3 });
}
applyVideoSettings();
await fs.mkdir(settings.projectsDir, { recursive: true }).catch(() => {});

// 用户数据目录：技能库（修改过的/自定义 skill 与历史版本）、工作流程设置。桌面 App 里在用户数据目录，命令行运行时在 user-data/
const USER_DIR = process.env.WB_USER_DIR || (EMBEDDED ? path.dirname(SETTINGS) : path.join(ROOT, 'user-data'));
const USER_SKILLS = path.join(USER_DIR, 'skills');
await fs.mkdir(USER_SKILLS, { recursive: true });
const BUILTIN_SKILLS_DIR = process.env.WB_BUILTIN_SKILLS_DIR || path.join(ROOT, 'skills');
initSkills({ builtinDir: BUILTIN_SKILLS_DIR, userDir: USER_DIR });
await initProviders(USER_DIR, settings.model).catch(e=>{configIssue=e.message});
const chatMod = await import('./lib/chat.mjs'); // 补丁：额度预览
const projectMod = await import('./lib/project.mjs'); // 补丁：声线库
await chatMod.initQuota(USER_DIR).catch(() => {});
applyModel();
const WORKFLOW = path.join(USER_DIR, 'workflow.json');
applyWorkflow(parseJson(await fs.readFile(WORKFLOW, 'utf8').catch(() => 'null'))?.stages);
async function saveWorkflow(stages) {
  applyWorkflow(stages);
  await fs.writeFile(WORKFLOW, JSON.stringify({ stages: STAGES }, null, 2), 'utf8');
}

const projDir = (n) => path.join(settings.projectsDir, n);

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}
const send = (res, code, data, type = 'application/json; charset=utf-8') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
};

// Windows 原生"选择文件夹"对话框（桌面 App 里用 Electron 自带的对话框）
async function pickFolder(initial, title = '选择项目保存位置') {
  if (EMBEDDED) {
    const { dialog, BrowserWindow } = await import('electron');
    const owner = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || undefined;
    const r = await dialog.showOpenDialog(owner, { title, defaultPath: initial, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  }
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return resolve(null);
    const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false; WindowState='Minimized'}
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = '${title.replace(/'/g, "''")}'
$d.ShowNewFolderButton = $true
$d.SelectedPath = '${String(initial || '').replace(/'/g, "''")}'
if ($d.ShowDialog($f) -eq 'OK') { Write-Output $d.SelectedPath }`;
    const enc = Buffer.from(ps, 'utf16le').toString('base64');
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.on('error', reject);
    child.on('close', () => resolve(out.trim() || null));
  });
}

async function openInExplorer(target) {
  if (EMBEDDED) {
    const err = await (await import('electron')).shell.openPath(target);
    if (err) throw new Error(`打开目录失败：${err}`);
    return;
  }
  if (process.platform === 'win32') spawn('explorer.exe', [target], { detached: true, stdio: 'ignore' }).unref();
}

async function listProjects() {
  const out = [];
  for (const d of await fs.readdir(settings.projectsDir, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory()) continue;
    const dir = projDir(d.name);
    if (!(await isProject(dir))) continue;
    const st = await readState(dir);
    const mt = async (f) => (await fs.stat(path.join(dir, '.workbench', f)).catch(() => null))?.mtimeMs || 0;
    const chatM = await mt('对话.json'), canvasM = await mt('画布.json');
    out.push({ name: d.name, phase: st.phase, running: isRunning(d.name), updated: Math.max(chatM, canvasM), kind: st.kind || 'workbench', cover: await coverOf(dir), created: st.created || null });
  }
  return out.sort((a, b) => b.updated - a.updated);
}
// 项目封面：生图清单里的第一张（通常是主角设定图）→ 画布里最新生成的图 → 素材里的图
async function coverOf(dir) {
  const imgs = async (sub) => {
    const fsList = await fs.readdir(path.join(dir, sub)).catch(() => []);
    const out = [];
    for (const f of fsList) if (/\.(png|jpe?g|webp)$/i.test(f)) out.push({ rel: `${sub}/${f}`, t: (await fs.stat(path.join(dir, sub, f)).catch(() => null))?.mtimeMs || 0 });
    return out.sort((a, b) => b.t - a.t);
  };
  try { const man = JSON.parse((await fs.readFile(path.join(dir, '图片', '清单.json'), 'utf8')).replace(/^﻿/, '')); const m = man.find((x) => x.rel); if (m) return m.rel; } catch {}
  const c = await imgs('画布'); if (c[0]) return c[0].rel;
  const s = await imgs('素材'); return s[0]?.rel || null;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

    if(req.method==='GET' && ['/studio-desk.css','/studio-desk.js','/direct-import.css','/direct-import.js','/settings-adapter.css','/settings-adapter.js','/shot-wall.js','/shot-wall.css','/creator.css','/creator.js','/document-desk.js','/document-desk.css','/message-reader.js'].includes(url.pathname))return send(res,200,await fs.readFile(path.join(ROOT,'public',url.pathname.slice(1)),'utf8'),url.pathname.endsWith('.js')?'application/javascript; charset=utf-8':'text/css; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/studio-embed-theme.css') {
      return send(res, 200, await fs.readFile(path.join(ROOT, 'public', 'studio-embed-theme.css'), 'utf8'), 'text/css; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/studio-embed-bridge.js') {
      return send(res, 200, await fs.readFile(path.join(ROOT, 'public', 'studio-embed-bridge.js'), 'utf8'), 'application/javascript; charset=utf-8');
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      let html = await fs.readFile(path.join(ROOT, 'public', 'index.html'), 'utf8');
      const embedMode = url.searchParams.get('embed');
      if (embedMode === 'studio' || embedMode === 'settings') {
        html = html
          .replace('</head>', '<link rel="stylesheet" href="/studio-embed-theme.css"><link rel="stylesheet" href="/creator.css"><link rel="stylesheet" href="/direct-import.css"><link rel="stylesheet" href="/studio-desk.css"><link rel="stylesheet" href="/shot-wall.css">\n</head>')
          .replace('</body>', '<script src="/creator.js"></script><script src="/direct-import.js"></script><script src="/shot-wall.js"></script><script src="/studio-desk.js"></script><script src="/studio-embed-bridge.js"></script>\n</body>');
          if (embedMode === 'settings') {
          html = html.replace('</head>', '<link rel="stylesheet" href="/settings-adapter.css">\n</head>')
                     .replace('</body>', '<script src="/settings-adapter.js"></script>\n</body>');
        }
      }
      return send(res, 200, html, 'text/html; charset=utf-8');
    }
    // 画布：单独的窗口
    if (req.method === 'GET' && url.pathname === '/canvas.html') {
      return send(res, 200, await fs.readFile(path.join(ROOT, 'public', 'canvas.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    // 提示词库（全局，所有项目共用）
    if (url.pathname === '/api/prompt-lib') {
      const f = path.join(USER_DIR, 'prompt-library.json');
      if (req.method === 'PUT') {
        const b = await body(req);
        if (!Array.isArray(b.items) || b.items.length > 2000) throw new Error('提示词库数据不对');
        const items = b.items.map((x) => ({ id: String(x.id || '').slice(0, 40), title: String(x.title || '').slice(0, 80), text: String(x.text || '').slice(0, 20000), tag: String(x.tag || '').slice(0, 30) })).filter((x) => x.id && x.text);
        await fs.mkdir(USER_DIR, { recursive: true });
        await fs.writeFile(f, JSON.stringify(items, null, 2), 'utf8');
        return send(res, 200, { ok: true });
      }
      return send(res, 200, { items: parseJson(await fs.readFile(f, 'utf8').catch(() => '[]')) });
    }
    if (parts[0] !== 'api') return send(res, 404, { error: 'not found' });

    // Reject unrequested probes before reading a saved key or handling DELETE.
    if (['secrets', 'ark'].includes(parts[1]) && parts.length > 2) {
      if (parts[2] !== 'test' || parts.length !== 3) return send(res, 404, { error: '未知设置操作' });
      if (req.method !== 'POST') return send(res, 405, { error: '请在设置页主动检测连接' });
      if (cfg.mock) return send(res, 200, { ok: false, reason: 'demo', message: '演示模式已停用在线检测。' });
    }

    // OpenAI 密钥：保存 / 测试 / 清除（密钥本身从不返回给界面）
    if (parts[1] === 'secrets') {
      if (req.method === 'POST' && parts[2] === 'test') {
        const b = await body(req);
        const key = String(b.openaiApiKey || '').trim() || process.env.OPENAI_API_KEY;
        if (!key) throw new Error('还没有密钥');
        const base = b.openaiBaseUrl !== undefined ? (normBase(b.openaiBaseUrl) || OFFICIAL) : baseUrl();
        verifyDestination(baseUrl(),base,b.openaiApiKey);
        const r = await probeMedia({ key, base });
        // A trial against a different account must not replace the current canvas catalog.
        if (r.ok && base === baseUrl() && key === process.env.OPENAI_API_KEY && r.imageModels?.length) {
          settings.imageModels = r.imageModels.slice(0, 30);
          await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 2), 'utf8').catch(() => {});
        }
        return send(res, 200, r);
      }
      if (req.method === 'POST') {
        // 密钥留空 = 不改密钥，只改 Base URL
        const b = await body(req);
        const key = String(b.openaiApiKey || '').trim();
        if (key && !/^[\w\-.]{16,}$/.test(key)) throw new Error('密钥格式不对：应该是一长串字母数字（通常以 sk- 开头）');
        const base = normBase(b.openaiBaseUrl);
        if (!key && !secrets.openaiApiKey && !process.env.OPENAI_API_KEY) throw new Error('请填写 API Key');
        verifyDestination(baseUrl(),base||OFFICIAL,key);
        await changeSecret('openai',key,base);
        if (key) { process.env.OPENAI_API_KEY = key; keySource = '工作台设置'; }
        if (base) process.env.OPENAI_BASE_URL = base; else delete process.env.OPENAI_BASE_URL;
        return send(res, 200, { ok: true, tail: keyTail(), source: keySource, baseUrl: baseUrl() });
      }
      if (req.method === 'DELETE') {
        await changeSecret('openai','','',true);
        delete process.env.OPENAI_API_KEY;delete process.env.OPENAI_BASE_URL;keySource='';
        return send(res,200,{ok:true,note:'本机保存的生图密钥已移除。'});
      }
    }

    // 试一下验收模型能不能用：让 Codex 用这个模型回一个字（花费极少，界面会先确认）
    if (parts[1] === 'review-test' && req.method === 'POST') {
      const b = await body(req);
      if (b.confirm !== true) return send(res, 400, { error: '需要确认' });
      const m = String(b.model || '').trim();
      if (m && !/^[\w.\-:/]{2,80}$/.test(m)) throw new Error('模型名不对');
      const tcfg = { ...cfg, codex: { ...cfg.codex, reviewModel: m, reviewEffort: String(b.effort || ''), timeoutMinutes: 3 } };
      const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-review-'));
      try {
        const t0 = Date.now();
        const out = await runCodex(tcfg, '只回复两个字：可以', tmp, { outFile: path.join(tmp, 'out.txt') });
        return send(res, 200, { ok: true, reply: String(out).trim().slice(0, 60), seconds: Math.round((Date.now() - t0) / 1000) });
      } catch (e) {
        return send(res, 200, { ok: false, message: String(e.message).replace(/sk-[\w*-]+/g, 'sk-…').slice(0, 300) });
      } finally { fs.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
    }

    // 火山方舟（Seedance 视频生成）密钥：保存 / 测试（密钥本身从不返回给界面）
    if (parts[1] === 'ark') {
      if(req.method==='DELETE'){
        await changeSecret('ark','','',true);delete process.env.ARK_API_KEY;delete process.env.ARK_BASE_URL;
        return send(res,200,{ok:true});
      }
      const b = req.method === 'POST' ? await body(req) : {};
      if (parts[2] === 'test') {
        const key = String(b.arkApiKey || '').trim() || process.env.ARK_API_KEY;
        if (!key) throw new Error('还没有密钥');
        const u = b.arkBaseUrl===undefined?(process.env.ARK_BASE_URL||DEFAULT_ARK_BASE):(normBase(b.arkBaseUrl)||DEFAULT_ARK_BASE);
        verifyDestination(process.env.ARK_BASE_URL||DEFAULT_ARK_BASE,u,b.arkApiKey);
        return send(res, 200, await probeMedia({ base: u, key, model: b.model || cfg.video?.model || '', video: true }));
      }
      if (req.method === 'POST') {
        const key = String(b.arkApiKey || '').trim();
        if (key && !/^[\w\-.]{16,}$/.test(key)) throw new Error('密钥格式不对');
        if (!key && !secrets.arkApiKey) throw new Error('请填写 API Key');
        const target=normBase(b.arkBaseUrl);
        verifyDestination(process.env.ARK_BASE_URL||DEFAULT_ARK_BASE,target||DEFAULT_ARK_BASE,key);
        await changeSecret('ark',key,target);
        if (key) process.env.ARK_API_KEY = key;
        if (secrets.arkBaseUrl) process.env.ARK_BASE_URL = secrets.arkBaseUrl; else delete process.env.ARK_BASE_URL;
        return send(res, 200, { ok: true });
      }
    }

    // 补丁：额度预览。Claude 订阅取最近一次对话带回的用量；Google Antigravity 订阅现查（不花额度，缓存 1 分钟）
    if (parts[1] === 'quota') {
      if (cfg.mock) return send(res, 200, { claude: null, agy: null, agyError: null, limitedUntil: null });
      let agy = null, agyError = null;
      try { agy = await chatMod.agyQuota(); } catch (e) { agyError = String(e.message).slice(0, 200); }
      const c = chatMod.quota.claude;
      const claude = c ? { at: c.at, status: c.status, five: c.unifiedWindows?.five_hour || null, week: c.unifiedWindows?.seven_day || null } : null;
      return send(res, 200, { claude, agy, agyError, limitedUntil: null });
    }
    if (parts[1] === 'info') return send(res, 200, {
      hasArkKey: hasArkKey(), arkTail: process.env.ARK_API_KEY ? process.env.ARK_API_KEY.slice(-4) : '', arkBase: process.env.ARK_BASE_URL || '',
      video: { ...cfg.video, maxConcurrency: MAX_VIDEO_CONCURRENCY },
      review: { model: cfg.codex.reviewModel, effort: cfg.codex.reviewEffort, enabled: cfg.images.verify }, reviewCatalog: await codexCatalog(),
      configIssue, imageModels: [...new Set([cfg.images.model, ...(settings.imageModels || [])])], mock: !!cfg.mock, hasOpenAIKey: !!process.env.OPENAI_API_KEY, keySource, keyTail: keyTail(), baseUrl: baseUrl(), customBase: baseUrl() !== OFFICIAL, imageModel: cfg.images.model, imageConcurrency: cfg.images.concurrency, maxConcurrency: MAX_CONCURRENCY, projectsDir: settings.projectsDir, model: settings.model, writer: { engine: cfg.writer.engine, label: cfg.writer.label, ...providers.current() }, docs: DOCS });

    if (parts[1] === 'settings' && req.method === 'POST') {
      const b = await body(req);
      if (b.projectsDir !== undefined) {
        const d = String(b.projectsDir).trim();
        if (!path.isAbsolute(d)) throw new Error('请填写完整路径，例如 D:\\AI漫剧');
        await fs.mkdir(d, { recursive: true });
        settings.projectsDir = path.resolve(d);
      }
      if (b.model !== undefined) { settings.model = String(b.model); applyModel(); }
      if (b.acceptPassTotal !== undefined) { const v = Number(b.acceptPassTotal); if (!(v >= 1 && v <= 10)) throw new Error('总分门槛要在 1 到 10 之间'); settings.acceptPassTotal = v; }
      if (b.acceptPassDim !== undefined) { const v = Number(b.acceptPassDim); if (!(v >= 1 && v <= 10)) throw new Error('单项门槛要在 1 到 10 之间'); settings.acceptPassDim = v; }
      if (b.imageModel !== undefined) {
        const m = String(b.imageModel).trim();
        if (m && !/^[\w.\-]{2,60}$/.test(m)) throw new Error('模型名不对');
        settings.imageModel = m; cfg.images.model = m || defaultImageModel;
      }
      if (b.video && typeof b.video === 'object') {
        const v = b.video, cur = { ...(settings.video || {}) };
        if (v.model !== undefined) { const m = String(v.model).trim(); if (m && !/^[\w.\-]{2,80}$/.test(m)) throw new Error('模型 ID 不对'); cur.model = m || undefined; }
        if (v.resolution !== undefined) { if (!['480p', '720p', '1080p', '4k'].includes(v.resolution)) throw new Error('分辨率不对'); cur.resolution = v.resolution; }
        if (v.generateAudio !== undefined) cur.generateAudio = !!v.generateAudio;
        if (v.concurrency !== undefined) { const n = Number(v.concurrency); if (!(Number.isInteger(n) && n >= 1 && n <= MAX_VIDEO_CONCURRENCY)) throw new Error(`同时生成的视频数要在 1 到 ${MAX_VIDEO_CONCURRENCY} 之间`); cur.concurrency = n; }
        settings.video = cur; applyVideoSettings();
      }
      if (b.review && typeof b.review === 'object') {
        const r = { ...(settings.review || {}) }, v = b.review;
        if (v.model !== undefined) { const m = String(v.model).trim(); if (m && !/^[\w.\-:/]{2,80}$/.test(m)) throw new Error('模型名不对（只能是字母、数字、点、横线）'); r.model = m; }
        if (v.effort !== undefined) { if (!['', 'minimal', 'low', 'medium', 'high'].includes(v.effort)) throw new Error('思考深度不对'); r.effort = v.effort; }
        if (v.enabled !== undefined) r.enabled = !!v.enabled;
        settings.review = r; applyReviewSettings();
      }
      if (b.imageConcurrency !== undefined) {
        const v = Number(b.imageConcurrency);
        if (!(Number.isInteger(v) && v >= 1 && v <= MAX_CONCURRENCY)) throw new Error(`同时生成的张数要在 1 到 ${MAX_CONCURRENCY} 之间`);
        settings.imageConcurrency = v; cfg.images.concurrency = v;
        concurrencyChanged(); // 正在生图的马上按新数量来
      }
      await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 2), 'utf8');
      return send(res, 200, settings);
    }
    if (parts[1] === 'pick-folder' && req.method === 'POST') return send(res, 200, { path: await pickFolder(settings.projectsDir) });
    if (parts[1] === 'open-folder' && req.method === 'POST') {
      const { project, sub } = await body(req);
      let target = settings.projectsDir;
      if (project) {
        if (!validName(project)) throw new Error('项目名无效');
        target = projDir(project);
        if (sub) { const t = path.resolve(target, sub); if (!t.startsWith(target + path.sep)) throw new Error('路径无效'); target = t; await fs.mkdir(target, { recursive: true }); }
      }
      openInExplorer(target);
      return send(res, 200, { ok: true });
    }

    // 实时事件（对话流、文档更新、生图进度）
    if (parts[1] === 'events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': hi\n\n');
      const on = (name, data) => res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      bus.on('evt', on);
      req.on('close', () => { bus.off('evt', on); clearInterval(ping); });
      return;
    }

    // ---------- 模型供应商（写作模型）----------
    if (parts[1] === 'providers') {
      const pid = parts[2];
      if (!pid && req.method === 'GET') return send(res, 200, { providers: providers.publicList(), current: providers.current(), label: cfg.writer.label, team: providers.getTeam(), defaultTeam: providers.DEFAULT_TEAM });
      if (!pid && req.method === 'POST') { const id = await providers.upsert(await body(req)); applyModel(); return send(res, 200, { id, providers: providers.publicList(), current: providers.current(), team: providers.getTeam() }); }
      if (pid === 'team' && req.method === 'POST') {
        const team = await providers.saveTeam(await body(req)); applyModel();
        return send(res, 200, { team, defaultTeam: providers.DEFAULT_TEAM, current: providers.current(), label: cfg.writer.label });
      }
      if (pid === 'test' && req.method === 'POST') return send(res, 200, await providers.test(await body(req)));
      if (pid === 'probe' && req.method === 'POST') return send(res, 200, await providers.probe(await body(req)));
      if (pid === 'select' && req.method === 'POST') {
        const b = await body(req);
        await providers.select(b.providerId, b.model); applyModel();
        return send(res, 200, { current: providers.current(), label: cfg.writer.label, engine: cfg.writer.engine, team: providers.getTeam() });
      }
      if (pid && req.method === 'DELETE') { await providers.remove(pid); applyModel(); return send(res, 200, { providers: providers.publicList(), current: providers.current(), team: providers.getTeam() }); }
    }

    // ---------- 工作流程 ----------
    if (parts[1] === 'workflow') {
      if (req.method === 'PUT') { await saveWorkflow((await body(req)).stages); return send(res, 200, { stages: STAGES }); }
      if (req.method === 'POST' && parts[2] === 'reset') { await saveWorkflow(DEFAULT_STAGES); return send(res, 200, { stages: STAGES }); }
      return send(res, 200, { stages: STAGES, core: Object.fromEntries(Object.entries(CORE).map(([k, v]) => [k, !!v.locked])) });
    }

    // ---------- 技能库 ----------
    if (parts[1] === 'skills') {
      const sname = parts[2];
      if (!sname) {
        if (req.method === 'POST') {
          const b = await body(req);
          const n = String(b.name || '').trim();
          if (!validSkillName(n)) throw new Error('skill 名只能用英文字母、数字、横线、下划线（2–49 个字符），例如 voice-script');
          if (b.mode === 'ai') {
            aiSkill(cfg, USER_SKILLS, { name: n, create: true, description: String(b.description || ''), instruction: String(b.instruction || '') }).catch((e) => console.error('[skill]', e.message));
            return send(res, 200, { ok: true, pending: true });
          }
          await createSkill(n, String(b.description || ''));
          return send(res, 200, { ok: true });
        }
        return send(res, 200, { skills: await listSkills(), busy: skillBusy() });
      }
      if (sname === 'import' && req.method === 'POST') {
        const folder = await pickFolder(settings.projectsDir);
        if (!folder) return send(res, 200, { canceled: true });
        return send(res, 200, { name: await importSkill(folder) });
      }
      if (sname === 'stop' && req.method === 'POST') { stopSkillAI(); return send(res, 200, { ok: true }); }
      if (!validSkillName(sname)) return send(res, 400, { error: 'skill 名无效' });
      const act = parts[3];
      if (!act) {
        if (req.method === 'PUT') { await saveSkill(sname, String((await body(req)).text || ''), '手动修改前'); return send(res, 200, { ok: true }); }
        if (req.method === 'DELETE') { await deleteSkill(sname); return send(res, 200, { ok: true }); }
        return send(res, 200, { text: await readSkill(sname), info: (await listSkills()).find((s) => s.name === sname) });
      }
      if (act === 'ai' && req.method === 'POST') {
        const ins = String((await body(req)).instruction || '').trim();
        if (!ins) throw new Error('请写下修改要求');
        aiSkill(cfg, USER_SKILLS, { name: sname, instruction: ins }).catch((e) => console.error('[skill]', e.message));
        return send(res, 200, { ok: true, pending: true });
      }
      if (act === 'reset' && req.method === 'POST') { await resetSkill(sname); return send(res, 200, { ok: true }); }
      if (act === 'history') {
        if (parts[4] && req.method === 'POST') { await restoreHistory(sname, parts[4]); return send(res, 200, { ok: true }); }
        if (parts[4]) return send(res, 200, await readHistory(sname, parts[4]), 'text/plain; charset=utf-8');
        return send(res, 200, await listHistory(sname));
      }
      return send(res, 404, { error: 'not found' });
    }

    if (parts[1] === 'projects' && parts.length === 2) {
      if (req.method === 'GET') return send(res, 200, await listProjects());
      if (req.method === 'POST') {
        const b = await body(req);
        const canvas = b.kind === 'canvas'; // 首页"新建画布创作"：画布项目
        let name = String(b.name || '').trim();
        if (!name && canvas) { const names = new Set(await fs.readdir(settings.projectsDir).catch(() => [])); let k = 1; while (names.has(`未命名画布${k}`)) k++; name = `未命名画布${k}`; }
        if (!name) name = await nextName(settings.projectsDir);
        const dir = await createProject(settings.projectsDir, name, BUILTIN_SKILLS_DIR);
        if (canvas) { const st = await readState(dir); st.kind = 'canvas'; await fs.writeFile(path.join(dir, '.workbench', '状态.json'), JSON.stringify(st, null, 2), 'utf8'); }
        return send(res, 200, { ok: true, name });
      }
    }

    const name = parts[2];
    if (parts[1] !== 'projects' || !validName(name)) return send(res, 400, { error: '项目名无效' });
    const dir = projDir(name);
    if (!(await isProject(dir))) return send(res, 404, { error: '项目不存在（可能换了保存位置）' });
    const action = parts[3];
    if(action==='review-frames'&&req.method==='GET'){
      const doc=parseJson(await fs.readFile(path.join(dir,'.workbench','canvas.json'),'utf8').catch(()=>'{}'))||{};
      const b=doc.boards?.find(b=>b.role==='auto_workflow');
      const sources=(b?.nodes||doc.nodes||[]).filter(n=>n?.data?.kind==='video_gen'&&!n.data.detached);    const frames=[];
    const meta=parseJson(await fs.readFile(path.join(dir,'.workbench','project.json'),'utf8').catch(()=>'{}'))||{};
    for(const n of sources){
        const data=n.data;
        const rel=data.mediaRel||data.posterRel;
        if(!rel||typeof rel!=='string'||!/\.(png|webp|jpe?g|mp4|webm|m4v|mov)$/i.test(rel)||path.isAbsolute(rel))continue;
        const p=path.resolve(dir,rel);
        if(!p.startsWith(dir+path.sep))continue;
        const stat=await fs.stat(p).catch(()=>null);if(!stat?.isFile())continue;
        const detail=String(data.prompt||'').split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!/^(?:#|参考图|参考素材)/.test(x)).join(' ').slice(0,380);
        frames.push({group:Number(String(n.id||'').match(/^sync_vid_(\d+)$/)?.[1])||undefined,ratio:data.aspectRatio||meta.aspectRatio||'9:16',title:String(data.title||'镜头').slice(0,70),rel,video:/\.(mp4|webm|m4v|mov)$/i.test(rel),duration:Number(data.durationSec)||5,detail,t:stat.mtimeMs});
      }
      return send(res,200,{frames,total:sources.length});
    }


    if(action==='creator-draft'){
      const file=path.join(dir,'.workbench','创作草稿.json');
      if(req.method==='GET')return send(res,200,parseJson(await fs.readFile(file,'utf8').catch(()=>'{}'))||{});
      if(req.method==='POST'){
        const b=await body(req); if(typeof b.text!=='string'||b.text.length>200000)return send(res,400,{error:'草稿过长，请分段输入或上传文档'});
        const temp=file+'.'+process.pid+'.'+Math.random().toString(36).slice(2)+'.tmp';
        await fs.writeFile(temp,JSON.stringify({text:b.text,updated:Date.now()}),'utf8');await fs.rename(temp,file);return send(res,200,{ok:true});
      }
    }

    if (!action && req.method === 'DELETE') { await deleteProject(settings.projectsDir, name); return send(res, 200, { ok: true }); }
    if (!action) return send(res, 200, await overview(dir, name));
    if (action === 'rename' && req.method === 'POST') {
      const to = String((await body(req)).to || '').trim();
      await renameProject(settings.projectsDir, name, to);
      return send(res, 200, { ok: true, name: to });
    }
    // 补丁：系列制作规范。GET 看规范；POST series-summary = 「本集完成 · 总结经验」（让写作模型复盘并合并进系列规范）
    if (action === 'series') return send(res, 200, await projectMod.seriesInfo(dir));
    if (action === 'series-summary' && req.method === 'POST') {
      const s = await projectMod.seriesOf(dir);
      chat(cfg, name, dir, { display: `📘 本集完成 · 总结经验（写进系列《${s.name}》制作规范）`, prompt: await projectMod.seriesSummaryPrompt(dir), meta: { seriesSummary: true } }).catch((e) => console.error(`[${name}]`, e.message));
      return send(res, 200, { ok: true, series: s.name });
    }
    // 续集：GET 给建议名字；POST {to} 新建续集项目
    if (action === 'sequel') {
      if (req.method === 'GET') { const si = await projectMod.seriesInfo(dir); return send(res, 200, { name: await sequelName(settings.projectsDir, name), series: si.name, summarized: !!si.summarizedAt }); }
      const to = String((await body(req)).to || '').trim() || await sequelName(settings.projectsDir, name);
      await createSequel(settings.projectsDir, name, to, BUILTIN_SKILLS_DIR);
      return send(res, 200, { ok: true, name: to });
    }
    // 从其他项目复用已有的图（只复制，不花钱）
    if (action === 'reuse-images' && req.method === 'POST') {
      const b = await body(req);
      const ns = Array.isArray(b.ns) ? b.ns.map(Number).filter((n) => n > 0) : [];
      if (!ns.length) throw new Error('没有选中图片');
      return send(res, 200, { ok: true, count: await reuseImages(name, dir, ns) });
    }
    // ---------- 资产管理（补丁） ----------
    if (action === 'asset-lib') return send(res, 200, await assetLib(dir));
    if (action === 'asset-pick' && req.method === 'POST') {
      const b = await body(req);
      return send(res, 200, { ok: true, rec: await pickAsset(name, dir, Number(b.n), String(b.rel || '')) });
    }
    // 补丁：角色声线库（支持当前项目 + 继承参考项目音频直出试听 + 全项目历史声线库复用）
    if (action === 'voices') {
      await fs.mkdir(path.join(dir, '声线'), { recursive: true }).catch(() => {});
      const list = await projectMod.voiceLib(dir);
      return send(res, 200, {
        voices: list.map((v, idx) => ({
          idx,
          names: v.names,
          rel: v.rel,
          from: v.from,
          fileName: path.basename(v.file || ''),
          playUrl: v.rel
            ? `/api/projects/${encodeURIComponent(name)}/file?path=${encodeURIComponent(v.rel)}`
            : `/api/projects/${encodeURIComponent(name)}/voice-preview?idx=${idx}`,
          size: v.size,
          disabled: !!v.disabled,
        })),
        characters: await projectMod.speakingCharacters(dir),
      });
    }
    if (action === 'voice-library') {
      const list = await projectMod.allAvailableVoices(dir, settings.projectsDir);
      return send(res, 200, {
        items: list.map((v, libIdx) => ({
          libIdx,
          names: v.names,
          fileName: v.fileName,
          source: v.source,
          size: v.size,
          isCurrent: v.isCurrent,
          playUrl: `/api/projects/${encodeURIComponent(name)}/voice-preview?libIdx=${libIdx}`,
        })),
      });
    }
    if (action === 'voice-preview') {
      const idxParam = url.searchParams.get('idx');
      const libIdxParam = url.searchParams.get('libIdx');
      let targetFile = '';
      if (libIdxParam !== null) {
        const all = await projectMod.allAvailableVoices(dir, settings.projectsDir);
        targetFile = all[Number(libIdxParam)]?.file || '';
      } else if (idxParam !== null) {
        const list = await projectMod.voiceLib(dir);
        targetFile = list[Number(idxParam)]?.file || '';
      }
      if (!targetFile) return send(res, 404, { error: '未找到声线音频文件' });
      const st = await fs.stat(targetFile).catch(() => null);
      if (!st) return send(res, 404, { error: '声线文件不存在' });
      const ext = path.extname(targetFile).toLowerCase();
      const mimeMap = {
        '.mp3': 'audio/mpeg',
        '.wav': 'audio/wav',
        '.m4a': 'audio/mp4',
        '.aac': 'audio/aac',
        '.ogg': 'audio/ogg',
        '.flac': 'audio/flac',
      };
      const mime = mimeMap[ext] || 'application/octet-stream';
      const range = req.headers.range;
      const fsSync = await import('node:fs');
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range);
        const start = m ? Number(m[1]) : 0;
        const end = m && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
        res.writeHead(206, {
          'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'Content-Type': mime,
          'Cache-Control': 'no-store',
        });
        fsSync.createReadStream(targetFile, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          'Accept-Ranges': 'bytes',
          'Content-Length': st.size,
          'Content-Type': mime,
          'Cache-Control': 'no-store',
        });
        fsSync.createReadStream(targetFile).pipe(res);
      }
      return;
    }
    if (action === 'voice-reuse' && req.method === 'POST') {
      const b = await body(req);
      const all = await projectMod.allAvailableVoices(dir, settings.projectsDir);
      const item = all[Number(b.libIdx)];
      if (!item) return send(res, 404, { error: '未找到选中的历史声线' });
      return send(res, 200, await projectMod.reuseVoiceFromFile(dir, item.file, b.targetName));
    }
    if (action === 'voice-map') return send(res, 200, await projectMod.voiceMap(dir));
    if (action === 'voice-toggle' && req.method === 'POST') { const b = await body(req); return send(res, 200, await projectMod.toggleVoice(dir, b.rel)); }
    if (action === 'voice-rename' && req.method === 'POST') { const b = await body(req); return send(res, 200, await projectMod.renameVoice(dir, b.rel, b.name)); }
    if (action === 'voice-upload' && req.method === 'POST') {
      const nm = decodeURIComponent(String(req.headers['x-voice-name'] || ''));
      const ext = decodeURIComponent(String(req.headers['x-filename'] || 'a.mp3')).split('.').pop();
      return send(res, 200, await projectMod.saveVoice(dir, nm, ext, req));
    }
    if (action === 'voice-delete' && req.method === 'POST') { const b = await body(req); return send(res, 200, await projectMod.deleteVoice(dir, b.rel)); }
    if (action === 'asset-upload' && req.method === 'POST') {
      const fname = decodeURIComponent(String(req.headers['x-filename'] || 'image.png'));
      const n = Number(req.headers['x-asset-n']);
      if (!(n > 0)) return send(res, 400, { error: '没有指定放进哪个资产' });
      return send(res, 200, await uploadAsset(dir, n, fname, req));
    }
    if (action === 'asset-cat' && req.method === 'POST') {
      const b = await body(req);
      await changeAssetCat(dir, Number(b.n), String(b.cat || ''));
      return send(res, 200, { ok: true });
    }
    if (action === 'reuse-thumb') {
      const f = await reuseThumb(dir, url.searchParams.get('n'));
      if (!f) return send(res, 404, { error: '没有可复用的图' });
      const st = await fs.stat(f);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': st.size, 'Cache-Control': 'no-store' });
      (await import('node:fs')).createReadStream(f).pipe(res);
      return;
    }
    if (action === 'chat' && req.method === 'POST') {
      const b = await body(req);
      const atts = await checkAttachments(dir, b.attachments);
      const text = String(b.text || '').trim();
      if (!text && !atts.length) throw new Error('消息不能为空');
      const shown = text || '（请看我上传的附件）';
      // 视频附件：把抽好的关键帧联系表一起交给模型（Claude 用 Read 看；Codex 用 -i 附图）
      const sheets = [];
      for (const r of atts) { const f = assetKind(r) === 'video' ? await videoFramesOf(dir, r) : null; if (f) sheets.push(f.sheet); }
      const meta = atts.length ? { attachments: atts, ...(sheets.length ? { videoSheets: sheets } : {}) } : undefined;
      chat(cfg, name, dir, { display: shown, prompt: shown + (await attachmentPrompt(atts, dir)), meta }).catch((e) => console.error(`[${name}]`, e.message));
      return send(res, 200, { ok: true });
    }
    // 上传附件：请求体就是文件本身，文件名放在 x-filename（URL 编码）
    if (action === 'upload' && req.method === 'POST') {
      const fname = decodeURIComponent(String(req.headers['x-filename'] || 'file'));
      const rel = await saveUpload(dir, fname, req);
      return send(res, 200, { rel, kind: assetKind(rel), name: rel.split('/').pop() });
    }
    // ---------- 爆款拆解 ----------
    if (action === 'assets') return send(res, 200, await listAssets(dir));
    if (action === 'viral') {
      const sub = parts[4];
      if (!sub) {
        const report = await fs.readFile(path.join(dir, VIRAL_REPORT), 'utf8').catch(() => '');
        return send(res, 200, { report, assets: await listAssets(dir) });
      }
      if (sub === 'frames' && req.method === 'POST') return send(res, 200, await saveFrames(dir, await body(req)));
      if (sub === 'transcribe' && req.method === 'POST') {
        const { video, confirm } = await body(req);
        if (confirm !== true) return send(res, 400, { error: '语音转文字会产生费用，需要确认。' });
        return send(res, 200, await transcribe(cfg, dir, video));
      }
      if (sub === 'analyze' && req.method === 'POST') {
        const b = await body(req);
        viralAnalyze(cfg, name, dir, { videos: Array.isArray(b.videos) ? b.videos : [], links: Array.isArray(b.links) ? b.links : [], need: String(b.need || '').slice(0, 4000), research: b.research !== false }).catch((e) => console.error(`[${name}]`, e.message));
        return send(res, 200, { ok: true });
      }
    }
    // ---------- 系统验收 ----------
    if (action === 'acceptance') {
      const sub = parts[4];
      if (!sub) return send(res, 200, { ...(await readAcceptance(dir)), dims: ACCEPT_DIMS.map(([n, d]) => ({ name: n, desc: d })), passTotal: settings.acceptPassTotal ?? 7.5, passDim: settings.acceptPassDim ?? 7 });
      if (sub === 'run' && req.method === 'POST') {
        runAcceptance(cfg, name, dir, { passTotal: settings.acceptPassTotal ?? 7.5, passDim: settings.acceptPassDim ?? 7 }).catch((e) => console.error(`[${name}] 验收`, e.message));
        return send(res, 200, { ok: true });
      }
      if (sub === 'rework' && req.method === 'POST') {
        const { ids } = await body(req);
        await readAcceptance(dir).then((a) => { if (!a.current) throw new Error('还没有验收结果'); });
        acceptRework(cfg, name, dir, Array.isArray(ids) ? ids.map(Number) : []).catch((e) => console.error(`[${name}] 重做`, e.message));
        return send(res, 200, { ok: true });
      }
    }
    if (action === 'video-section' && req.method === 'PUT') {
      if (isRunning(name)) throw new Error('模型正在处理，稍后再保存。');
      const b = await body(req);
      await saveVideoSection(dir, Number(b.idx), String(b.text || ''), {
        title: b.title === undefined ? undefined : String(b.title),
        refs: Array.isArray(b.refs) ? b.refs.map(Number).filter((n) => n > 0) : null,
        retimeFollowing: b.retimeFollowing !== false,
      });
      return send(res, 200, await videoView(dir));
    }
    // 参考文件夹：GET 状态；POST {dirs} 整体设置；POST {pick:true} 弹出选择框添加；POST {add:路径} 添加最近用过的
    if (action === 'refdirs') {
      const recentOut = () => (settings.recentRefDirs || []);
      if (req.method === 'POST') {
        const b = await body(req);
        const cur = (await readState(dir)).refDirs || [];
        let next = Array.isArray(b.dirs) ? b.dirs.map(String) : cur;
        if (b.pick) {
          const f = await pickFolder(cur.at(-1) || settings.recentRefDirs?.[0] || settings.projectsDir, '选择参考文件夹（AI 只读，不会改动里面的文件）');
          if (!f) return send(res, 200, { canceled: true, ...(await refStatus(dir)), recent: recentOut() });
          next = [...cur, f];
        }
        if (b.add) next = [...cur, String(b.add)];
        const r = await setRefDirs(dir, name, next);
        const added = r.dirs.map((x) => x.dir);
        settings.recentRefDirs = [...added, ...recentOut()].filter((d, i, a) => a.findIndex((x) => x.toLowerCase() === d.toLowerCase()) === i).slice(0, 8);
        await fs.writeFile(SETTINGS, JSON.stringify(settings, null, 2), 'utf8');
        return send(res, 200, { ...r, recent: recentOut() });
      }
      return send(res, 200, { ...(await refStatus(dir)), recent: recentOut() });
    }
    if (action === 'video-model') {
      if (req.method === 'POST') { await setVideoModel(dir, await body(req)); }
      return send(res, 200, { model: await videoModelOf(dir), presets: VIDEO_MODELS });
    }
    // 视频生成任务表（打开时顺便接上软件关闭前还在生成的任务）
    if (action === 'videos') {
      if (!resumed.has(dir)) { resumed.add(dir); await resumeVideos(cfg, name, dir).catch((e) => { resumed.delete(dir);console.error('接续视频任务', e.message); }); }
      return send(res, 200, await readVideoTasks(dir));
    }
    if (action === 'video-recover' && req.method === 'POST') {
      const b=await body(req);
      if (!Array.isArray(b.keys) || !b.keys.length || b.keys.length > 4 ||
        !b.keys.every(k=>typeof k==='string' && /^(?:clip:\d+|node:[\w-]{1,40})(?:~[234])?$/.test(k)))
        throw Error('请选择需要取回的原镜头。');
      const {recoverVideos}=await import('./lib/project.mjs');
      return send(res,200,{count:await recoverVideos(cfg,name,dir,b.keys)});
    }
    // 生成视频：先不带 confirm 拿计划（几段、多少秒、缺哪些参考图），确认后再带 confirm 真正提交
    if (action === 'video-gen' && req.method === 'POST') {
      const b = await body(req);
      const opts = { keys: Array.isArray(b.keys) ? b.keys.map(String) : [], nodes: Array.isArray(b.nodes) ? b.nodes : [], params: b.params && typeof b.params === 'object' ? b.params : {} };
      if (b.confirm !== true) {
        const jobs = await buildVideoJobs(dir, opts);
        return send(res, 200, { plan: jobs.map((j) => ({ key: j.key, label: j.label, seconds: j.req.duration, refs: j.refs, missing: j.missing, ratio: j.req.ratio, chars: j.req.prompt.length, prompt: j.req.prompt, voices: j.voices || [], voiceSkip: j.voiceSkip || '' })), video: cfg.video });
      }
      if (!hasArkKey() && !cfg.mock) throw new Error('还没有配置火山方舟（Seedance）的 API Key');
      return send(res, 200, { ok: true, count: await startVideos(cfg, name, dir, opts) });
    }
    if (action === 'canvas') {
      if (req.method === 'PUT') {
        const b = await body(req);
        const updatedAt = await saveCanvas(dir, b.doc || b);
        bus.emit('evt', 'canvas', { name, from: b.from || null, updatedAt }); // 其他打开的画布窗口据此刷新
        return send(res, 200, { ok: true, updatedAt });
      }
      return send(res, 200, (await readCanvas(dir)) || { nodes: [], edges: [], viewport: null });
    }
    if (action === 'canvas-assets') return send(res, 200, await canvasAssets(dir));
    // 画布生图节点（会花钱：界面先确认）
    if (action === 'canvas-image' && req.method === 'POST') {
      const b = await body(req);
      if (b.confirm !== true) return send(res, 400, { error: '生图会产生费用，需要确认。' });
      if (!process.env.OPENAI_API_KEY && !cfg.mock) throw new Error('还没有配置生图密钥');
      await startCanvasImage(cfg, name, dir, b);
      return send(res, 200, { ok: true });
    }
    if (action === 'video-clip' && req.method === 'PUT') {
      if (isRunning(name)) throw new Error('模型正在处理，稍后再保存。');
      const b = await body(req);
      await saveVideoClip(dir, Number(b.clip), { text: String(b.text || ''), refs: Array.isArray(b.refs) ? b.refs.map(Number).filter((n) => n > 0) : null });
      return send(res, 200, await videoView(dir));
    }
    if (action === 'video-layout' && req.method === 'POST') {
      if (isRunning(name)) throw new Error('模型或生图正在运行，稍后再调整。');
      const { layout } = await body(req);
      if (!Array.isArray(layout)) throw new Error('排列数据不对');
      await layoutVideo(dir, layout.map((c) => ({ clip: c.clip ? Number(c.clip) : null, shots: (c.shots || []).map(Number) })));
      return send(res, 200, await videoView(dir));
    }
    if (action === 'video-autogroup' && req.method === 'POST') {
      if (isRunning(name)) throw new Error('模型或生图正在运行，稍后再调整。');
      await autoGroupVideo(dir);
      return send(res, 200, await videoView(dir));
    }
    if (action === 'video-order' && req.method === 'POST') {
      if (isRunning(name)) throw new Error('模型或生图正在运行，稍后再调整顺序。');
      await reorderVideo(dir, (await body(req)).order);
      return send(res, 200, await videoView(dir));
    }
    if (action === 'annotate' && req.method === 'POST') {
      const { doc, items = [], overall = '' } = await body(req);
      const d = docByKey(doc);
      if (!d || !Array.isArray(items)) throw new Error('没有修改意见');
      const clean = items.map((i) => ({ quote: String(i.quote || '').slice(0, 4000), note: String(i.note || '').trim() })).filter((i) => i.quote && i.note);
      const whole = String(overall || '').trim().slice(0, 8000);
      if (!clean.length && !whole) throw new Error('没有修改意见');
      const lines = [];
      if (whole) lines.push(`整体意见：${whole}`);
      clean.forEach((i, k) => lines.push(`${k + 1}. 「${i.quote.length > 60 ? i.quote.slice(0, 60) + '…' : i.quote}」→ ${i.note}`));
      const display = `对《${d.title}》提了修改意见：\n${lines.join('\n')}`;
      chat(cfg, name, dir, { display, prompt: annotatePrompt(doc, clean, whole), meta: { annotate: doc } }).catch((e) => console.error(`[${name}]`, e.message));
      return send(res, 200, { ok: true });
    }
    if (action === 'stop' && req.method === 'POST') { stop(name); return send(res, 200, { ok: true }); }
    if (action === 'doc-word' && req.method === 'POST') {
      if (isRunning(name)) throw Error('写作助手正在处理，请等这一轮结束后再导出。');
      const { base } = await body(req);
      return send(res, 200, await exportSavedWord(dir, url.searchParams.get('key'), base));
    }
    if(action==='doc-workspace'){
      const key=url.searchParams.get('key'), d=docByKey(key);
      if(!d)throw new Error('未知文档');
      if(req.method==='POST')return send(res,200,await storeDesk(dir,d,await body(req)));
      const id=url.searchParams.get('history');
      if(id)return send(res,200,{text:await readSnapshot(dir,d,id)});
      return send(res,200,await openDesk(dir,d));
    }
    if (action === 'doc') {
      const key = url.searchParams.get('key');
      const d = docByKey(key);
      if (!d) throw new Error('未知文档');
      if (req.method === 'PUT') {
        if (isRunning(name)) throw new Error('写作助手正在处理，稍后再保存。');
        const result=await saveEditedDocument(dir,d,await body(req),text=>saveDoc(dir,key,text));
        if(result.conflict)return send(res,409,{error:'原文已更新，请先对照新版。'});
        return send(res,200,result);
      }
      return send(res, 200, await fs.readFile(path.join(dir, d.file), 'utf8').catch(() => ''), 'text/plain; charset=utf-8');
    }
    if (action === 'image-plan') return send(res, 200, { ...(await imagePlan(cfg, dir)), problems: await problemImages(dir) });
    // 让 AI 修改指定图片的提示词；generate=true 时改完自动重画这几张（会花钱，需要 confirm）
    if (action === 'fix-images' && req.method === 'POST') {
      const b = await body(req);
      const ns = Array.isArray(b.ns) ? b.ns.map(Number).filter((n) => n > 0) : [];
      if (!ns.length) throw new Error('没有选中图片');
      if (b.generate && b.confirm !== true) return send(res, 400, { error: '重画会产生费用，需要确认。' });
      if (isRunning(name)) throw new Error('模型或生图正在进行，等它结束再试。');
      fixImages(cfg, name, dir, ns, { generate: !!b.generate, verify: typeof b.verify === 'string' ? b.verify : '' }).catch((e) => console.error(`[${name}] fix-images`, e.message));
      return send(res, 200, { ok: true });
    }
    if (action === 'video') return send(res, 200, await videoView(dir));
    if (action === 'preview' && req.method === 'POST') {
      const { idx, confirm } = await body(req);
      if (confirm !== true) return send(res, 400, { error: '生成预览图会产生费用，需要确认。' });
      if (!process.env.OPENAI_API_KEY && !cfg.mock) throw new Error('还没有配置生图密钥');
      const all = (await videoView(dir)).groups.map((g) => g.idx);
      const list = idx === 'all' ? all : [Number(idx)].filter((n) => all.includes(n));
      await generatePreviews(cfg, name, dir, list);
      return send(res, 200, { ok: true, count: list.length });
    }
    if (action === 'submit' && req.method === 'POST') {
      const { confirm, mode, redo, only, noReuse, reuseYes, imageModel, verify } = await body(req);
      if (confirm !== true) return send(res, 400, { error: '生图会产生费用，需要确认。' });
      const nums = (a) => (Array.isArray(a) ? a.map(Number).filter((n) => n > 0) : []);
      await submit(cfg, name, dir, { mode, redo: nums(redo), only: nums(only), noReuse: nums(noReuse), reuseYes: nums(reuseYes), imageModel: typeof imageModel === 'string' ? imageModel.trim().slice(0, 100) : '', verify: typeof verify === 'string' ? verify : '' });
      return send(res, 200, { ok: true });
    }
    if (action === 'file') {
      const rel = url.searchParams.get('path') || '';
      const full = path.resolve(dir, rel);
      if (!full.startsWith(dir + path.sep)) return send(res, 400, { error: '路径无效' });
      const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', zip: 'application/zip' };
      const mime = MIME[full.split('.').pop().toLowerCase()];
      if (mime) { // 二进制文件直接流式返回（视频可能很大）
        const st = await fs.stat(full);
        const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (range && /^(video|audio)\//.test(mime)) { // 视频拖动进度条需要分段读取
          const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
          const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
          if (start >= st.size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
          res.writeHead(206, { 'Content-Type': mime, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
          (await import('node:fs')).createReadStream(full, { start, end }).pipe(res);
          return;
        }
        res.writeHead(200, { 'Content-Type': mime, 'Content-Length': st.size, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' });
        (await import('node:fs')).createReadStream(full).pipe(res);
        return;
      }
      const buf = await fs.readFile(full);
      return send(res, 200, buf.toString('utf8'), 'text/plain; charset=utf-8');
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 500, { error: e.message });
  }
});

// ready：服务启动后得到实际端口（桌面 App 等它再打开窗口）
export const ready = new Promise((resolve, reject) => {
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && EMBEDDED) { server.listen(0, '127.0.0.1'); return; } // 端口被占用就换一个空闲端口
    if (e.code === 'EADDRINUSE') console.error(`端口 ${cfg.port} 已被占用：工作台可能已经在运行了，直接打开 http://localhost:${cfg.port} 即可。`);
    else console.error(e);
    if (EMBEDDED) return reject(e);
    process.exit(1);
  });
  server.on('listening', () => {
    const port = server.address().port;
    console.log(`AI 漫剧工作台已启动：http://localhost:${port}${cfg.mock ? '（演示模式，不调用任何模型）' : ''}`);
    console.log(`项目保存位置：${settings.projectsDir}`);
    if (!EMBEDDED) console.log('使用期间请不要关闭本窗口。');
    resolve(port);
  });
  server.listen(cfg.port, '127.0.0.1');
});
export function close() {
  try {
    // 终止内嵌引擎内正在运行的聊天/验收/生成等子任务，并断开所有 SSE 长连接，杜绝退出残留孤儿进程
    if (typeof runs !== 'undefined' && runs && typeof runs.forEach === 'function') {
      runs.forEach((r) => {
        try { r?.abort?.(); } catch {}
        try { r?.kill?.(); } catch {}
      });
    }
    if (typeof clients !== 'undefined' && clients && typeof clients.forEach === 'function') {
      clients.forEach((c) => {
        try { c.end(); } catch {}
      });
      clients.clear();
    }
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
  } catch {}
  server.close();
}
