import {readConfig,writeConfig,verifyDestination} from './private-config.mjs';
// 写作模型供应商（类似 CC Switch）：官方订阅 + 第三方中转，存在用户数据目录的 providers.json（只在本机，密钥不返回给界面）
//
// 类型：
//   claude-official  Claude Code 官方订阅（用已登录的账号）
//   claude-api       Claude 兼容接口（ANTHROPIC_BASE_URL + ANTHROPIC_AUTH_TOKEN），直连或模型映射
//   codex-official   Codex 官方（用 Codex 自己的登录/密钥）
//   codex-api        OpenAI 兼容接口，由 Codex 命令行驱动（自定义 model_provider）
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

let FILE = '';
export const DEFAULT_TEAM = {
  director: 'gemini-4-neon-xhigh',
  executor: 'gemini-helium-xhigh',
  decomposer: 'gemini-helium-xhigh',
  inspector: 'gemini-4-neon-xhigh',
  chore: 'gemini-helium-medium',
  choreFast: true,
};
export const AGY_MODELS = [
  { id: 'studio-auto', label: '智能分工（品质优先）', group: 'orchestrator' },
  { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', group: 'orchestrator' },
  { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)', group: 'orchestrator' },
  { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon · 极高', group: 'gemini' },
  { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon · 高', group: 'gemini' },
  { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon · 中', group: 'gemini' },
  { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon · 低', group: 'gemini' },
  { id: 'gemini-helium-xhigh', label: 'Gemini Helium · 极高', group: 'gemini' },
  { id: 'gemini-helium-high', label: 'Gemini Helium · 高', group: 'gemini' },
  { id: 'gemini-helium-medium', label: 'Gemini Helium · 中', group: 'gemini' },
  { id: 'gemini-helium-low', label: 'Gemini Helium · 低', group: 'gemini' },
  { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon · 高', group: 'gemini' },
  { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon · 中', group: 'gemini' },
  { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon · 低', group: 'gemini' },
  { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen · 极高', group: 'gemini' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen · 高', group: 'gemini' },
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen · 中', group: 'gemini' },
  { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen · 低', group: 'gemini' },
  { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 · 高', group: 'claude' },
  { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 · 中', group: 'claude' },
  { id: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 · 低', group: 'claude' },
  { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 · 高', group: 'claude' },
  { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 · 中', group: 'claude' },
  { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 · 低', group: 'claude' },
];
const TEAM_MODEL_IDS = new Set(
  AGY_MODELS.filter((m) => m.group !== 'orchestrator').map((m) => m.id)
);
export function formatAgyModelLabel(id) {
  const raw = String(id || '');
  if (!raw) return '';
  if (raw === 'studio-auto' || raw === 'gemini-auto') return '智能分工';
  const hit = AGY_MODELS.find((m) => m.id === raw);
  if (hit) return hit.label;
  const parts = raw.split('-');
  const levels = { low: '低', medium: '中', high: '高', xhigh: '极高' };
  const effort = levels[parts.at(-1) || ''];
  if (effort) parts.pop();
  const base = parts
    .map((w) => (/^\d+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
    .replace(/ (\d+) (\d+)$/, ' $1.$2');
  return effort ? `${base} · ${effort}` : base;
}
function sanitizeTeam(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const pick = (k) => {
    const v = String(src[k] || '').trim();
    return TEAM_MODEL_IDS.has(v) ? v : DEFAULT_TEAM[k];
  };
  return {
    director: pick('director'),
    executor: pick('executor'),
    decomposer: pick('decomposer'),
    inspector: pick('inspector'),
    chore: pick('chore'),
    choreFast: src.choreFast !== false,
  };
}
let data = { providers: [], current: { providerId: 'agy-official', model: '' }, team: { ...DEFAULT_TEAM } };

const BUILTIN = [
  { id: 'claude-official', type: 'claude-official', name: 'Claude 官方订阅', note: '使用已登录的 Claude 订阅额度', builtin: true, models: [{ id: 'auto', label: '自动（创作用 Opus，杂活用 Sonnet）' }, { id: '', label: '默认' }, { id: 'sonnet', label: 'Sonnet（更省额度）' }, { id: 'opus', label: 'Opus（质量更高）' }] },
  { id: 'codex-official', type: 'codex-official', name: 'ChatGPT · Codex', note: '使用 Codex 自己的登录配置，按 OpenAI 用量计费', builtin: true, models: [{ id: '', label: '默认' }] },
  // 补丁：Google Antigravity 个人订阅（含智能分工、原生 Orchestrator、Gemini 4/Helium 全系与 Claude 5.5）
  { id: 'agy-official', type: 'agy-official', name: 'Gemini · Antigravity', note: '使用 agy 命令行登录的 Google AI 订阅额度（含智能分工、Orchestrator、Helium、Neon、Carbon 与 Claude 5.5）', builtin: true, models: AGY_MODELS },
];
// agy 装了没有（没装就不放进备胎链）
const agyInstalled = () => { try { return process.platform !== 'win32' || existsSync(path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe')); } catch { return false; } };

export const TYPES = {
  'claude-api': { label: 'Claude 兼容接口', engine: 'claude' },
  'codex-api': { label: 'OpenAI 兼容接口（由 Codex 驱动）', engine: 'codex' },
  'gemini-api': { label: 'Gemini 接口（由 Gemini 命令行驱动）', engine: 'gemini' }, // 补丁：公司 Gemini 号池只认官方客户端
  'agy-official': { label: 'Google Antigravity 订阅', engine: 'agy' }, // 补丁
  'claude-official': { label: 'Claude 官方订阅', engine: 'claude' },
  'codex-official': { label: 'Codex 官方', engine: 'codex' },
};

const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');

// Gemini 命令行的独立配置目录（补丁）：用 GEMINI_CLI_HOME 指到工作台自己的数据目录，
// 里面的 .gemini/settings.json 指定用 API Key 登录（不弹 Google 账号登录），会话记录也存在这里，不影响用户自己的 ~/.gemini。
// （GEMINI_CLI_SYSTEM_SETTINGS_PATH 不行：gemini 只认管理员拥有的目录里的系统设置）
let GEMINI_HOME = '';
async function writeGeminiSettings(userDir) {
  GEMINI_HOME = path.join(userDir, 'gemini-home');
  const s = { security: { auth: { selectedType: 'gemini-api-key' } }, general: { checkpointing: { enabled: false } }, privacy: { usageStatisticsEnabled: false } };
  try {
    await fs.mkdir(path.join(GEMINI_HOME, '.gemini'), { recursive: true });
    await fs.writeFile(path.join(GEMINI_HOME, '.gemini', 'settings.json'), JSON.stringify(s, null, 2), 'utf8');
  } catch { /* 写不了就用默认目录 */ }
}

export async function initProviders(userDir, legacyModel = '') {
  FILE = path.join(userDir, 'providers.json');
  await fs.mkdir(userDir, { recursive: true }).catch(() => {});
  await writeGeminiSettings(userDir);
  const saved=await readConfig(FILE);
  if(saved){data={...saved,team:sanitizeTeam(saved.team)}}else{
    // 从旧版"写作模型"设置迁移
    const v = legacyModel || '';
    data = { providers: [], team: { ...DEFAULT_TEAM }, current: !v ? { providerId:'agy-official',model:'' } : v.startsWith('codex:') ? { providerId: 'codex-official', model: v.slice(6) } : { providerId: 'claude-official', model: v } };
    await save();
  }
  data.team = sanitizeTeam(data.team);
  data.providers = (data.providers || []).filter((p) => p && !BUILTIN.some((b) => b.id === p.id));
  if (!find(data.current?.providerId)) data.current = { providerId: 'agy-official', model: '' };
}
async function save(next=data) {
  await writeConfig(FILE,next);data=next;
}

export const all = () => [...BUILTIN, ...data.providers];
export const find = (id) => all().find((p) => p.id === id);
export const current = () => data.current;
export const getTeam = () => sanitizeTeam(data.team);
export async function saveTeam(patch) {
  const nextTeam = sanitizeTeam({ ...getTeam(), ...(patch && typeof patch === 'object' ? patch : {}) });
  await save({ ...data, team: nextTeam });
  return nextTeam;
}

// 给界面看的版本：去掉密钥，只留尾号
export function publicList() {
  return all().map((p) => ({
    id: p.id, type: p.type, typeLabel: TYPES[p.type]?.label, engine: TYPES[p.type]?.engine, name: p.name, note: p.note || '', site: p.site || '',
    builtin: !!p.builtin, baseUrl: p.baseUrl || '', keyTail: p.apiKey ? p.apiKey.slice(-4) : '', hasKey: !!p.apiKey,
    mode: p.mode || 'direct', map: p.map || {}, wireApi: 'responses',
    models: (p.models || []).map((m) => (typeof m === 'string' ? { id: m, label: m } : m)),
  }));
}

export async function upsert(input) {
  const type = input.type;
  if (!['claude-api', 'codex-api', 'gemini-api'].includes(type)) throw new Error('只能添加"Claude 兼容接口""OpenAI 兼容接口"或"Gemini 接口"类型的供应商');
  const name = String(input.name || '').trim().slice(0, 40);
  if (!name) throw new Error('请填写名称');
  let baseUrl = trimUrl(input.baseUrl);
  if (type === 'gemini-api') baseUrl = baseUrl.replace(/\/(v1|v1beta)$/i, ''); // Gemini 命令行的地址不能带 /v1
  if (!/^https?:\/\/[^\s/]+/i.test(baseUrl)) throw new Error('请求地址格式不对，例如 https://api.example.com');
  const old = input.id ? data.providers.find((p) => p.id === input.id) : null;
  if(old)verifyDestination(old.baseUrl,baseUrl,input.apiKey);
  const apiKey = String(input.apiKey || '').trim() || old?.apiKey || '';
  if (!apiKey) throw new Error('请填写 API Key');
  if (/\s/.test(apiKey)) throw new Error('API Key 里不能有空格或换行');
  const models = [...new Set((input.models || []).map((m) => String(typeof m === 'string' ? m : m.id).trim()).filter(Boolean))].slice(0, 50);
  const mode = type === 'claude-api' && input.mode === 'map' ? 'map' : 'direct';
  const map = mode === 'map' ? { sonnet: String(input.map?.sonnet || '').trim(), opus: String(input.map?.opus || '').trim(), haiku: String(input.map?.haiku || '').trim() } : {};
  if (mode === 'map' && !map.sonnet) throw new Error('模型映射模式下，至少要给 Sonnet 填一个对应的模型名');
  if (mode === 'direct' && !models.length) throw new Error('请至少添加一个模型（可以点"获取模型列表"）');
  const p = {
    id: old?.id || `p_${randomUUID().slice(0, 8)}`, type, name, note: String(input.note || '').slice(0, 100), site: String(input.site || '').trim().slice(0, 200),
    // Codex 新版只支持 Responses 接口（wire_api = "chat" 已被移除）
    baseUrl, apiKey, mode, map, wireApi: 'responses',
    models: mode === 'map' ? ['sonnet', 'opus', 'haiku'].filter((k) => map[k]).map((k) => ({ id: k, label: `${k[0].toUpperCase() + k.slice(1)} → ${map[k]}` })) : models.map((m) => ({ id: m, label: m })),
  };
  await save({...data,providers:old?data.providers.map(entry=>entry.id===old.id?p:entry):[...data.providers,p]});
  return p.id;
}

export async function remove(id) {
  if (BUILTIN.some((b) => b.id === id)) throw new Error('内置的供应商不能删除');
  await save({...data,providers:data.providers.filter(p=>p.id!==id),current:data.current.providerId===id?{providerId:'agy-official',model:''}:data.current});
}

export async function select(providerId, model) {
  const p = find(providerId);
  if (!p) throw new Error('没有这个供应商');
  await save({...data,current:{providerId,model:String(model??'')}});
}

// 测试连接 + 获取模型列表（只列模型，不产生费用）
export async function test(input) {
  const old = input.id ? find(input.id) : null;
  const type = input.type || old?.type;
  const baseUrl = trimUrl(input.baseUrl || old?.baseUrl);
  if(old)verifyDestination(old.baseUrl,baseUrl,input.apiKey);
  const apiKey = String(input.apiKey || '').trim() || old?.apiKey;
  if (!baseUrl || !apiKey) throw new Error('请先填写请求地址和 API Key');
  const url = type === 'claude-api' ? (/\/v1$/.test(baseUrl) ? `${baseUrl}/models` : `${baseUrl}/v1/models`) : (/\/v\d+$/.test(baseUrl) ? `${baseUrl}/models` : `${baseUrl}/v1/models`);
  const headers = type === 'claude-api'
    ? { 'x-api-key': apiKey, Authorization: `Bearer ${apiKey}`, 'anthropic-version': '2023-06-01' }
    : { Authorization: `Bearer ${apiKey}` };
  let r;
  try { r = await fetch(url, { headers }); } catch (e) { return { ok: false, message: `连不上 ${url}：${e.cause?.code || e.message}` }; }
  const raw = await r.text();
  if (!r.ok) return { ok: false, message: `HTTP ${r.status}：${(raw.match(/"message"\s*:\s*"([^"]+)/)?.[1] || raw).slice(0, 160).replace(/sk-[\w*-]+/g, 'sk-…')}` };
  let ids = [];
  try { const j = JSON.parse(raw); ids = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean); } catch {}
  return { ok: true, models: ids.sort() };
}

// 试一次实际调用：发一个极短的请求，确认中转支持写作实际用到的接口（会产生极少的费用，由用户点按钮触发）
//   claude-api → POST /v1/messages；codex-api → POST /v1/responses（Codex 只支持这一种）
export async function probe(input) {
  const old = input.id ? find(input.id) : null;
  const type = input.type || old?.type;
  const baseUrl = trimUrl(input.baseUrl || old?.baseUrl);
  if(old)verifyDestination(old.baseUrl,baseUrl,input.apiKey);
  const apiKey = String(input.apiKey || '').trim() || old?.apiKey;
  const model = String(input.model || '').trim();
  if (!baseUrl || !apiKey) throw new Error('请先填写请求地址和 API Key');
  if (!model) throw new Error('请先在模型列表里加一个模型');
  // Gemini：号池只认官方客户端，直接用 gemini 命令行发一句话试（补丁）
  if (type === 'gemini-api') {
    const { run } = await import('./runners.mjs');
    const os = await import('node:os');
    const env = { GEMINI_API_KEY: apiKey, GOOGLE_GEMINI_BASE_URL: baseUrl, GEMINI_CLI_HOME: GEMINI_HOME, GOOGLE_API_KEY: '', GOOGLE_GENAI_USE_VERTEXAI: '' };
    try {
      const out = await run('gemini', ['-m', model, '--skip-trust', '--approval-mode', 'plan', '-o', 'json'], { cwd: os.tmpdir(), input: '只回复两个字：收到', timeoutMinutes: 1.5, env });
      let reply = ''; try { reply = JSON.parse(out.slice(out.indexOf('{'))).response || ''; } catch { reply = out; }
      return { ok: true, url: `${baseUrl}（Gemini 命令行）`, reply: String(reply).trim().slice(0, 60) || '（有响应）' };
    } catch (e) {
      const msg = String(e.message).replace(/sk-[\w-]+/g, 'sk-…');
      const m = msg.match(/"message":"([^"]+)"/)?.[1] || msg.slice(-300);
      const hint = /无法启动 gemini/.test(msg) ? '这台电脑还没装 Gemini 命令行：打开终端运行 npm install -g @google/gemini-cli'
        : /No available channel|超时/i.test(m) ? '多半是你的 key 所在分组还没开通这个模型（Gemini 命令行遇到这种情况会反复重试直到超时），请找运维开通' : '';
      return { ok: false, message: m, hint, url: baseUrl };
    }
  }
  let url, headers, body;
  if (type === 'claude-api') {
    url = /\/v1$/.test(baseUrl) ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`;
    headers = { 'x-api-key': apiKey, Authorization: `Bearer ${apiKey}`, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    body = { model, max_tokens: 16, messages: [{ role: 'user', content: '只回复两个字：收到' }] };
  } else {
    url = /\/v\d+$/.test(baseUrl) ? `${baseUrl}/responses` : `${baseUrl}/v1/responses`;
    headers = { Authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' };
    body = { model, input: '只回复两个字：收到', max_output_tokens: 16 };
  }
  let r;
  try { r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) }); }
  catch (e) { return { ok: false, message: `连不上 ${url}：${e.cause?.code || e.message}` }; }
  const raw = await r.text();
  if (!r.ok) {
    const msg = (raw.match(/"message"\s*:\s*"([^"]+)/)?.[1] || raw).slice(0, 200).replace(/sk-[\w*-]+/g, 'sk-…');
    const hint = r.status === 404 || /not.?found|unsupported|not support|invalid url/i.test(msg)
      ? (type === 'codex-api' ? '这个中转可能不支持 /v1/responses 接口，Codex 用不了它。可以问服务商是否支持 Responses；或者改用"Claude 兼容接口"类型接入它的 Claude 模型。' : '这个地址可能不支持 Claude 的 /v1/messages 接口。请确认服务商提供的是 Claude 兼容地址（通常不带 /v1）。')
      : '';
    return { ok: false, status: r.status, message: `HTTP ${r.status}：${msg}`, hint, url };
  }
  let text = '';
  try {
    const j = JSON.parse(raw);
    text = type === 'claude-api' ? (j.content || []).map((c) => c.text || '').join('') : (j.output_text || (j.output || []).flatMap((o) => o.content || []).map((c) => c.text || '').join(''));
  } catch {}
  return { ok: true, url, reply: text.trim().slice(0, 60) || '（有响应）' };
}

// 备用写作模型（补丁）：Claude 额度用完时顶上的 Gemini。取第一个 Gemini 类型的供应商，优先用 gemini-4-argon
export function geminiBackup() {
  const p = data.providers.find((x) => x.type === 'gemini-api' && x.apiKey && x.models?.length);
  if (!p) return null;
  const ids = p.models.map((m) => (typeof m === 'string' ? m : m.id));
  // 顺序：gemini-4-argon（最新，但线路时好时坏）在前，其余（如 gemini-3.1-pro-preview，稳定）依次兜底
  const models = [...ids.filter((m) => m === 'gemini-4-argon'), ...ids.filter((m) => m !== 'gemini-4-argon')];
  const model = models[0];
  return { model, models, name: p.name, label: `${p.name} · ${model}`, env: { GEMINI_API_KEY: p.apiKey, GOOGLE_GEMINI_BASE_URL: p.baseUrl, GEMINI_CLI_HOME: GEMINI_HOME, GOOGLE_API_KEY: '', GOOGLE_GENAI_USE_VERTEXAI: '', GOOGLE_CLOUD_PROJECT: '' } };
}

// 备胎链（补丁）：Claude 官方订阅额度用完或出故障时，按顺序接力
//   ① Google 订阅里的 Claude Opus 5.5（同一个模型，质量不降）→ ② Google 订阅的 Gemini 4 Neon → ③ 公司网关的 Gemini
export function backupChain() {
  const list = [];
  if (agyInstalled()) {
    list.push({ engine: 'agy', model: 'claude-opus-5-5-high', label: 'Google 订阅 · Claude Opus 5.5', env: {} });
    list.push({ engine: 'agy', model: 'gemini-4-neon-high', label: 'Google 订阅 · Gemini 4 Neon', env: {} });
  }
  const g = geminiBackup();
  if (g) for (const m of g.models) list.push({ engine: 'gemini', model: m, label: `${g.name} · ${m}`, env: g.env });
  return list;
}

// 根据当前选择，算出这一次运行用哪个引擎、什么参数和环境变量
export function runtime() {
  const cur = data.current;
  const p = find(cur.providerId) || BUILTIN[0];
  const engine = TYPES[p.type].engine;
  const model = cur.model || '';
  // 官方订阅：清掉系统里可能残留的中转/API Key 环境变量（否则会悄悄走别的地址或按 API 计费）
  if (p.type === 'claude-official') return { engine, model, env: { ANTHROPIC_BASE_URL: '', ANTHROPIC_AUTH_TOKEN: '', ANTHROPIC_API_KEY: '' }, label: `${p.name}${model ? ' · ' + model : ''}` };
  if (p.type === 'codex-official') return { engine, model, env: {}, label: p.name };
  if (p.type === 'agy-official') {
    const m = model;
    if (m === 'studio-auto' || m === 'gemini-auto') return { engine, model: m, env: {}, label: `${p.name} · 智能分工（品质优先）` };
    return { engine, model: m, env: {}, label: `${p.name} · ${p.models.find((x) => x.id === m)?.label || formatAgyModelLabel(m)}` };
  }
  if (p.type === 'claude-api') {
    // 用中转时清掉官方登录相关的变量，避免混用
    const env = { ANTHROPIC_BASE_URL: p.baseUrl, ANTHROPIC_AUTH_TOKEN: p.apiKey, ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: '' };
    if (p.mode === 'map') {
      if (p.map.sonnet) env.ANTHROPIC_DEFAULT_SONNET_MODEL = p.map.sonnet;
      if (p.map.opus) env.ANTHROPIC_DEFAULT_OPUS_MODEL = p.map.opus;
      env.ANTHROPIC_DEFAULT_HAIKU_MODEL = p.map.haiku || p.map.sonnet;
      env.ANTHROPIC_SMALL_FAST_MODEL = p.map.haiku || p.map.sonnet;
    }
    return { engine, model: model || (p.mode === 'map' ? 'sonnet' : p.models[0]?.id || ''), env, label: `${p.name} · ${model}` };
  }
  // gemini-api：官方 gemini 命令行 + 网关地址和密钥（补丁）
  if (p.type === 'gemini-api') {
    const m = model || p.models[0]?.id || '';
    return { engine, model: m, env: { GEMINI_API_KEY: p.apiKey, GOOGLE_GEMINI_BASE_URL: p.baseUrl, GEMINI_CLI_HOME: GEMINI_HOME, GOOGLE_API_KEY: '', GOOGLE_GENAI_USE_VERTEXAI: '', GOOGLE_CLOUD_PROJECT: '' }, label: `${p.name} · ${m}` };
  }
  // codex-api：用 -c 临时定义一个 model_provider，密钥通过环境变量传
  return {
    engine, model: model || p.models[0]?.id || '', env: { WB_CODEX_API_KEY: p.apiKey }, label: `${p.name} · ${model}`,
    codexArgs: ['-c', 'model_provider=wbapi', '-c', 'model_providers.wbapi.name=wbapi', '-c', `model_providers.wbapi.base_url=${p.baseUrl}`, '-c', 'model_providers.wbapi.env_key=WB_CODEX_API_KEY', '-c', 'model_providers.wbapi.wire_api=responses'],
  };
}
