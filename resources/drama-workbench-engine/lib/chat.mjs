// 与 Claude Code 的一轮对话：claude -p 读 stdin，输出 stream-json，按项目固定会话 ID 续接上下文。
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { run } from './runners.mjs';
import { DOCS } from './layout.mjs';

const relName = (p, cwd) => {
  if (!p) return '';
  const r = path.isAbsolute(p) ? path.relative(cwd, p) : p;
  return r.replace(/\\/g, '/');
};

// ---------- 实时工作清单 & 流式文本解析工具 ----------
function normalizeStepStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (['done', 'completed', 'complete', 'finished', 'success', '✓', '✔', '已完成'].includes(s)) return 'done';
  if (['in_progress', 'in-progress', 'running', 'active', 'working', 'doing', '进行中'].includes(s)) return 'in_progress';
  if (['failed', 'error', 'blocked', '失败'].includes(s)) return 'failed';
  if (['skipped', 'cancelled', 'canceled', '跳过'].includes(s)) return 'skipped';
  return 'pending';
}

export function normalizeChecklist(rawItems) {
  if (!Array.isArray(rawItems) || !rawItems.length) return null;
  const out = [];
  for (const it of rawItems) {
    if (!it) continue;
    if (typeof it === 'string') {
      const t = it.trim();
      if (t) out.push({ title: t.slice(0, 80), status: 'pending' });
      continue;
    }
    const title = String(it.title || it.content || it.text || it.description || it.task || it.activeForm || '').trim();
    if (!title) continue;
    const status = typeof it.completed === 'boolean' ? (it.completed ? 'done' : 'pending') : normalizeStepStatus(it.status);
    out.push({ title: title.slice(0, 80), status });
  }
  return out.length ? out.slice(0, 12) : null;
}

// 解析轻量兜底标记：[[STEPS: done|步骤一; in_progress|步骤二; pending|步骤三]]
export function parseStepsMarker(body) {
  const parts = String(body || '').split(/[;；\n]+/).map((s) => s.trim()).filter(Boolean);
  const items = [];
  for (const part of parts) {
    const m = part.match(/^([a-zA-Z_-]+|已完成|进行中|待办|失败|跳过)\s*[|｜:：]\s*(.+)$/);
    if (m) items.push({ status: normalizeStepStatus(m[1]), title: m[2].trim().slice(0, 80) });
    else items.push({ status: 'pending', title: part.slice(0, 80) });
  }
  return items.length ? items.slice(0, 12) : null;
}

export function stripStepsMarkers(text) {
  let latest = null;
  const clean = String(text || '').replace(/\[\[STEPS:([\s\S]*?)\]\]/gi, (_m, inner) => {
    const parsed = parseStepsMarker(inner);
    if (parsed) latest = parsed;
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { clean, checklist: latest };
}

// 流式文本发射器：实时吐出 delta，自动缓冲并剥离 [[STEPS:...]] 标记，防止原样闪现给用户
function createTextEmitter(onEvent, texts) {
  let seg = '';
  let hold = '';
  let lastChecklistKey = '';
  const emitChecklist = (items) => {
    const norm = normalizeChecklist(items);
    if (!norm) return;
    const key = JSON.stringify(norm);
    if (key === lastChecklistKey) return;
    lastChecklistKey = key;
    onEvent?.({ type: 'checklist', items: norm });
  };
  const emitDelta = (s) => {
    if (!s) return;
    seg += s;
    onEvent?.({ type: 'delta', text: s });
  };
  const pushDelta = (chunk) => {
    if (!chunk) return;
    hold += chunk;
    while (hold.length) {
      const idx = hold.indexOf('[[');
      if (idx === -1) {
        // 末尾保留单个 '[' 以防 '[[' 被跨块拆开
        if (hold.endsWith('[')) {
          if (hold.length > 1) emitDelta(hold.slice(0, -1));
          hold = '[';
          break;
        }
        emitDelta(hold);
        hold = '';
        break;
      }
      if (idx > 0) {
        emitDelta(hold.slice(0, idx));
        hold = hold.slice(idx);
      }
      const end = hold.indexOf(']]');
      if (end === -1) {
        // 超过 2000 字符还没闭合或确认不是 STEPS 标记，直接放行避免卡住流式输出
        if ((hold.length >= 9 && !/^\[\[STEPS:/i.test(hold)) || hold.length > 2000) {
          emitDelta(hold.slice(0, 2));
          hold = hold.slice(2);
          continue;
        }
        break;
      }
      const token = hold.slice(0, end + 2);
      hold = hold.slice(end + 2);
      const m = token.match(/^\[\[STEPS:([\s\S]*?)\]\]$/i);
      if (m) {
        const parsed = parseStepsMarker(m[1]);
        if (parsed) emitChecklist(parsed);
        hold = hold.replace(/^\r?\n/, '');
      } else {
        emitDelta(token);
      }
    }
  };
  const flush = () => {
    if (hold) { emitDelta(hold); hold = ''; }
    const { clean, checklist } = stripStepsMarkers(seg);
    seg = '';
    if (checklist) emitChecklist(checklist);
    if (clean) {
      texts.push(clean);
      onEvent?.({ type: 'text', text: clean });
    } else {
      // 仅包含隐藏标记时也通知前端清空 streaming 残留
      onEvent?.({ type: 'text', text: '' });
    }
  };
  return { pushDelta, flush, emitChecklist };
}

// 工具调用 → 给用户看的一句话
function describeTool(name, input, cwd) {
  const file = relName(input?.file_path || input?.path || '', cwd);
  const doc = DOCS.find((d) => d.file === file);
  const label = doc ? `《${doc.title}》` : file.includes('/skills/') ? `skill「${file.split('/').at(-2)}」` : file || '';
  if (name === 'Write') return `正在写 ${label}`;
  if (name === 'Edit' || name === 'MultiEdit') return `正在修改 ${label}`;
  if (name === 'Read' && /\.(jpe?g|png|webp)$/i.test(file)) return `正在看图：${file.split('/').pop()}`;
  if (name === 'Read') return `正在阅读 ${label}`;
  if (name === 'Glob' || name === 'Grep') return '正在查找内容';
  if (name === 'WebSearch') return `正在搜索：${String(input?.query || '').slice(0, 40)}`;
  if (name === 'WebFetch') return `正在查看网页：${String(input?.url || '').replace(/^https?:\/\//, '').slice(0, 40)}`;
  return `正在使用 ${name}`;
}

// ---------- 额度记录（补丁）：Claude 订阅的 5 小时 / 每周用量，来自 claude 每轮输出的 rate_limit_event ----------
export const quota = { claude: null };
let QUOTA_FILE = '';
export async function initQuota(userDir) {
  QUOTA_FILE = path.join(userDir, 'quota.json');
  try { Object.assign(quota, JSON.parse(await fs.readFile(QUOTA_FILE, 'utf8'))); } catch { /* 还没有记录 */ }
}
function saveQuota() { if (QUOTA_FILE) fs.writeFile(QUOTA_FILE, JSON.stringify(quota), 'utf8').catch(() => {}); }

// session：{ id, started }，会被就地更新
// onEvent：{ type:'text', text } | { type:'tool', text } | { type:'usage', ... }
// tools：这一轮额外允许的工具（如爆款拆解时的 WebSearch、WebFetch），只对这一轮生效
// onlyTools：这一轮只允许这些工具（如系统验收只读：Read、Glob、Grep）
// addDirs：额外允许读取的文件夹（项目挂载的参考文件夹），并禁止在里面写文件
export async function claudeTurn(cfg, { cwd, session, prompt, onEvent, signal, log, tools = [], onlyTools = null, addDirs = [] }) {
  if (cfg.mock) return mockTurn(cwd, session, prompt, onEvent);
  if (!session.id) session.id = randomUUID();

  const attempt = async (resume) => {
    const args = [...cfg.claude.args, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
    const ti = args.indexOf('--allowedTools');
    if (tools.length && ti >= 0) args[ti + 1] = [...new Set([...String(args[ti + 1]).split(','), ...tools])].join(',');
    const deny = [];
    if (onlyTools?.length) {
      if (ti >= 0) args[ti + 1] = onlyTools.join(','); else args.push('--allowedTools', onlyTools.join(','));
      deny.push('Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell'); // 双保险：明确禁止改文件和执行命令
    }
    for (const d of addDirs) {
      args.push('--add-dir', d);
      // 参考文件夹只读：禁止对其中文件使用写入类工具（Windows 路径写成 //d/xxx/** 形式）
      const posix = '/' + d.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (m, l) => '/' + l.toLowerCase()).replace(/\/$/, '');
      if (!onlyTools?.length) for (const t of ['Write', 'Edit', 'MultiEdit']) deny.push(`${t}(${posix}/**)`);
    }
    if (deny.length) args.push('--disallowedTools', deny.join(','));
    if (cfg.claude.model) args.push('--model', cfg.claude.model);
    args.push(resume ? '--resume' : '--session-id', session.id);
    let finalText = '', texts = [], resultEvt = null, streamedThisAssistant = false;
    const emitter = createTextEmitter(onEvent, texts);
    await run(cfg.claude.command, args, {
      cwd, input: prompt, timeoutMinutes: cfg.claude.timeoutMinutes, signal, log, env: cfg.writer?.env,
      onLine: (line) => {
        let ev; try { ev = JSON.parse(line); } catch { return; }
        if (ev.type === 'stream_event') {
          const se = ev.event;
          if (se?.type === 'message_start') streamedThisAssistant = false;
          else if (se?.type === 'content_block_delta' && se.delta?.type === 'text_delta' && se.delta.text) {
            streamedThisAssistant = true;
            emitter.pushDelta(se.delta.text);
          } else if (se?.type === 'content_block_stop' && streamedThisAssistant) {
            emitter.flush();
          }
        } else if (ev.type === 'assistant') {
          for (const c of ev.message?.content || []) {
            if (c.type === 'text' && c.text?.trim()) {
              if (!streamedThisAssistant) { emitter.pushDelta(c.text); emitter.flush(); }
            }
            if (c.type === 'tool_use') {
              emitter.flush();
              if (/^(TodoWrite|update_steps|write_todos)$/i.test(c.name)) {
                emitter.emitChecklist(c.input?.todos || c.input?.steps);
              } else if (/^update_focus$/i.test(c.name) && c.input?.focus) {
                onEvent?.({ type: 'focus', text: String(c.input.focus).trim() });
              } else {
                onEvent?.({ type: 'tool', text: describeTool(c.name, c.input, cwd) });
              }
            }
          }
          streamedThisAssistant = false;
        } else if (ev.type === 'rate_limit_event' && ev.rate_limit_info) {
          // 补丁：每轮都会带回 5 小时 / 每周额度用了多少，存下来给界面的额度预览
          quota.claude = { ...ev.rate_limit_info, at: Date.now() };
          saveQuota();
        } else if (ev.type === 'result') {
          resultEvt = ev;
          finalText = typeof ev.result === 'string' ? ev.result : '';
        }
      },
    });
    emitter.flush();
    if (resultEvt?.is_error) throw new Error(`Claude 报错：${finalText || resultEvt.subtype}`);
    if (resultEvt) onEvent?.({ type: 'usage', cost: resultEvt.total_cost_usd, usage: resultEvt.usage, turns: resultEvt.num_turns });
    return texts.length ? texts.join('\n\n') : stripStepsMarkers(finalText).clean;
  };

  try {
    const text = await attempt(session.started);
    session.started = true;
    return text;
  } catch (e) {
    if (signal?.aborted) throw e;
    const msg = String(e.message);
    // 第一次调用中途失败但会话已建立 → 改用续接
    if (!session.started && /already in use|already exists/i.test(msg)) { session.started = true; return attempt(true); }
    // 会话记录丢失（例如换了保存位置）→ 新开会话，Claude 会重新读取项目文件
    if (session.started && /no conversation found|not found/i.test(msg)) {
      session.id = randomUUID(); session.started = false;
      onEvent?.({ type: 'tool', text: '之前的对话记录找不到了，已新开会话（文档都还在）' });
      const text = await attempt(false);
      session.started = true;
      return text;
    }
    throw e;
  }
}

// ---------- Codex（OpenAI）作为备用写作模型 ----------
// 首轮：codex exec -s workspace-write -C <项目> --json -；之后：codex exec resume <会话ID> --json -
// Codex 不读 .claude/CLAUDE.md，所以新会话的第一轮把工作说明放进提示词。
function codexItemText(item, cwd) {
  if (!item) return null;
  if (item.type === 'file_change') {
    const files = (item.changes || []).map((c) => relName(c.path, cwd));
    const docs = files.map((f) => DOCS.find((d) => d.file === f)?.title).filter(Boolean);
    return docs.length ? `正在写 ${docs.map((t) => `《${t}》`).join('、')}` : '正在写文件';
  }
  if (item.type === 'command_execution') return /skills/.test(item.command || '') ? '正在阅读 skill' : '正在查看文件';
  if (item.type === 'reasoning') return '正在思考…';
  return null;
}

export async function codexTurn(cfg, { cwd, session, prompt, onEvent, signal, log, guide, images = [], readOnly = false }) {
  if (cfg.mock) return mockTurn(cwd, session, prompt, onEvent);
  await fs.mkdir(path.join(cwd,'.workbench'),{recursive:true});
  const outFile=path.join(cwd,'.workbench','codex_'+randomUUID()+'.txt');
  const common = ['--skip-git-repo-check', '--json', '-o', outFile, ...(cfg.writer?.codexArgs || [])];
  if (cfg.codexWriter?.model) common.push('-m', cfg.codexWriter.model);
  for (const img of images.slice(0, 8)) common.push('-i', img); // 用户上传的图片直接附给 Codex
  const args = session.started && session.id
    ? ['exec', 'resume', ...common, '-c', `sandbox_mode=${readOnly ? 'read-only' : 'workspace-write'}`, session.id, '-']
    : ['exec', ...common, '-s', readOnly ? 'read-only' : 'workspace-write', '-C', cwd, '-'];
  const input = session.started && session.id ? prompt : `${guide}\n\n---\n\n以上是你的工作说明（项目文件夹就是当前目录）。下面是用户的消息：\n\n${prompt}`;
  const texts = [];
  const emitter = createTextEmitter(onEvent, texts);
  let errMsg = null;
  try {
  await run(cfg.codex.command, args, {
    cwd, input, timeoutMinutes: cfg.claude.timeoutMinutes, signal, log, env: cfg.writer?.env,
    onLine: (line) => {
      let ev; try { ev = JSON.parse(line); } catch { return; }
      const id = ev.thread_id || ev.session_id || ev.msg?.session_id;
      if (id && !session.started) session.id = id;
      if (ev.type === 'item.started' || ev.type === 'item.updated' || ev.type === 'item.completed') {
        const it = ev.item;
        if (it?.type === 'todo_list' && Array.isArray(it.items)) {
          emitter.emitChecklist(it.items);
        } else if (it?.type === 'agent_message' && ev.type === 'item.completed' && it.text?.trim()) {
          emitter.pushDelta(it.text);
          emitter.flush();
        } else {
          const t = codexItemText(it, cwd);
          if (t && ev.type === 'item.started') onEvent?.({ type: 'tool', text: t });
        }
      }
      if (ev.type === 'turn.completed' && ev.usage) onEvent?.({ type: 'usage', usage: ev.usage });
      if (ev.type === 'turn.failed' || ev.type === 'error') errMsg = ev.error?.message || ev.message || '未知错误';
    },
  });
  emitter.flush();
  if (errMsg) throw new Error(`Codex 报错：${errMsg}`);
  if (session.id) session.started = true;
  const last = await fs.readFile(outFile, 'utf8').catch(() => '');
  const answer=stripStepsMarkers(last.trim()).clean || texts.join('\n\n');
  if(!answer.trim()&&readOnly)throw new Error('Codex 没有返回可用的文字。请检查账号后再重试。');
  return answer;
  } finally {
    await fs.rm(outFile,{force:true}).catch(()=>{});
  }
}

// ---------- Gemini 命令行作为写作模型（补丁 2026-12-01）----------
// 公司网关的 Gemini 号池只认 Google 官方客户端（Antigravity / Gemini CLI），所以用官方 gemini 命令行驱动：
//   首轮：gemini -m <模型> --skip-trust --approval-mode yolo -o stream-json --session-id <UUID>（提示词走标准输入）
//   之后：同样参数，把 --session-id 换成 --resume <UUID>
// 网关地址、密钥由供应商通过环境变量传入（GOOGLE_GEMINI_BASE_URL / GEMINI_API_KEY）。
// Gemini 不读 .claude/CLAUDE.md，所以新会话的第一轮把工作说明放进提示词（和 Codex 一样）。
function geminiToolText(name, input, cwd) {
  const map = { read_file: 'Read', read_many_files: 'Read', write_file: 'Write', replace: 'Edit', edit: 'Edit', glob: 'Glob', grep_search: 'Grep', search_file_content: 'Grep', list_directory: 'Glob', google_web_search: 'WebSearch', web_fetch: 'WebFetch' };
  const p = input || {};
  const n = map[name];
  if (n) return describeTool(n, { file_path: p.file_path || p.absolute_path || p.path || '', query: p.query, url: p.url || (p.prompt || '').match(/https?:\/\/\S+/)?.[0] }, cwd);
  if (name === 'run_shell_command') return '正在查看文件';
  if (/topic|todo|memory/i.test(name)) return null; // Gemini 内部记事用的工具，不显示
  return `正在使用 ${name}`;
}

export async function geminiTurn(cfg, { cwd, session, prompt, onEvent, signal, log, guide, images = [], readOnly = false, addDirs = [] }) {
  if (cfg.mock) return mockTurn(cwd, session, prompt, onEvent);
  const attempt = async (resume) => {
    if (!resume) session.id = randomUUID();
    const args = ['--skip-trust', '--approval-mode', readOnly ? 'plan' : 'yolo', '-o', 'stream-json'];
    if (cfg.geminiWriter?.model) args.push('-m', cfg.geminiWriter.model);
    for (const d of addDirs) args.push('--include-directories', d);
    args.push(resume ? '--resume' : '--session-id', session.id);
    let input = resume ? prompt : `${guide || ''}\n\n---\n\n以上是你的工作说明（项目文件夹就是当前目录）。下面是用户的消息：\n\n${prompt}`;
    if (images.length) input += `\n\n【用户附上的图片】请先用 read_file 逐张查看：\n${images.slice(0, 8).map((f) => `- ${f}`).join('\n')}`;
    const texts = [];
    const emitter = createTextEmitter(onEvent, texts);
    let errMsg = null, stats = null;
    await run(cfg.gemini?.command || 'gemini', args, {
      cwd, input, timeoutMinutes: cfg.claude.timeoutMinutes, signal, log, env: cfg.writer?.env,
      onLine: (line) => {
        let ev; try { ev = JSON.parse(line); } catch { return; }
        if (ev.type === 'message' && ev.role === 'assistant') emitter.pushDelta(ev.content || '');
        else if (ev.type === 'tool_use') {
          emitter.flush();
          const params = ev.parameters || {};
          if (/todo|step/i.test(ev.tool_name || '') && (params.todos || params.steps)) {
            emitter.emitChecklist(params.todos || params.steps);
          } else if (/focus/i.test(ev.tool_name || '') && params.focus) {
            onEvent?.({ type: 'focus', text: String(params.focus).trim() });
          } else {
            const t = geminiToolText(ev.tool_name, params, cwd);
            if (t) onEvent?.({ type: 'tool', text: t });
          }
        } else if (ev.type === 'error') errMsg = ev.message || ev.error?.message || errMsg;
        else if (ev.type === 'result') { stats = ev.stats; if (ev.status === 'error') errMsg = ev.error?.message || '未知错误'; }
      },
    });
    emitter.flush();
    if (errMsg) throw new Error(`Gemini 报错：${String(errMsg).replace(/sk-[\w-]+/g, 'sk-…').slice(0, 600)}`);
    if (stats) onEvent?.({ type: 'usage', usage: stats });
    return texts.join('\n\n');
  };
  try {
    const text = await attempt(!!(session.started && session.id));
    session.started = true;
    return text;
  } catch (e) {
    if (signal?.aborted) throw e;
    // 会话记录找不到（例如在别的电脑上打开项目）→ 新开会话，Gemini 会重新读项目文件
    if (session.started && /no (previous )?session|session .*not found|could not find session|invalid session/i.test(String(e.message))) {
      session.started = false;
      onEvent?.({ type: 'tool', text: '之前的 Gemini 对话记录找不到了，已新开会话（文档都还在）' });
      const text = await attempt(false);
      session.started = true;
      return text;
    }
    throw e;
  }
}

// ---------- Google Antigravity 订阅（agy 命令行）作为写作模型（补丁 2026-12-01）----------
// 个人 Google AI 订阅不能再用 Gemini CLI，只能走 Antigravity 系列；官方命令行 agy 支持无界面模式：
//   agy --model <模型> --input-format stream-json --output-format stream-json --mode accept-edits [--conversation <ID>]
// 提示词以一行 JSON 从标准输入发进去（避免 Windows 命令行转义问题）；续接用 --conversation。
// 订阅里同时有 Gemini 4 系列和 Claude Opus 5.5 / Sonnet 5.5。agy 不读 .claude/CLAUDE.md，新会话第一轮带完整工作说明。
export const agyCommand = () => {
  if (process.env.ZY_WRITER_AGY) return process.env.ZY_WRITER_AGY;
  const p = path.join(process.env.LOCALAPPDATA || '', 'agy', 'bin', 'agy.exe');
  return process.platform === 'win32' && process.env.LOCALAPPDATA ? p : 'agy';
};
function agyToolText(name, params, cwd) {
  const p = params || {};
  const file = p.Path || p.AbsolutePath || p.TargetFile || p.FilePath || p.file_path || p.path || '';
  if (/^(view_file|read_file|view_file_outline)/i.test(name)) return describeTool('Read', { file_path: file }, cwd);
  if (/^(write_to_file|write_file|create_file)/i.test(name)) return describeTool('Write', { file_path: file }, cwd);
  if (/(replace|edit)/i.test(name)) return describeTool('Edit', { file_path: file }, cwd);
  if (/(grep|find|list_dir|search)/i.test(name)) return '正在查找内容';
  if (/run_command/i.test(name)) return p.toolSummary ? `正在执行：${String(p.toolSummary).slice(0, 40)}` : '正在检查项目文件';
  if (/web/i.test(name)) return '正在查资料';
  return null;
}
// 检测 Antigravity 会话是否过于臃肿（数据库或缓存的大视频媒体超过阈值，容易导致 5 分钟流式超时卡死）
async function dirBytes(dir) {
  let sum = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) sum += await dirBytes(full);
      else if (e.isFile()) sum += (await fs.stat(full).catch(() => ({ size: 0 }))).size;
    }
  } catch { /* 目录不存在忽略 */ }
  return sum;
}
export async function agySessionBloat(sessionId, { maxDbMB = 40, maxMediaMB = 40 } = {}) {
  if (!sessionId) return { bloated: false, dbMB: 0, mediaMB: 0, totalMB: 0 };
  const base = path.join(os.homedir(), '.gemini', 'antigravity-cli');
  const dbPath = path.join(base, 'conversations', `${sessionId}.db`);
  const mediaDir = path.join(base, 'brain', sessionId, '.system_generated', 'logs', 'media');
  const dbSize = (await fs.stat(dbPath).catch(() => ({ size: 0 }))).size;
  const mediaSize = await dirBytes(mediaDir);
  const dbMB = Math.round(dbSize / 1048576);
  const mediaMB = Math.round(mediaSize / 1048576);
  return { bloated: dbMB >= maxDbMB || mediaMB >= maxMediaMB, dbMB, mediaMB, totalMB: Math.max(dbMB, mediaMB) };
}
export async function agyTurn(cfg, { cwd, session, prompt, freshPrompt, onEvent, signal, log, guide, images = [], readOnly = false, addDirs = [] }) {
  if (cfg.mock) return mockTurn(cwd, session, prompt, onEvent);
  if(!cfg.agyWriter?.model)throw new Error('请先选择写作账号和可用的 Gemini 模型。');
  const attempt = async (resume, promptOverride = null) => {
    const args = ['--output-format', 'stream-json', '--input-format', 'stream-json'];
    if (cfg.agyWriter?.model) args.push('--model', cfg.agyWriter.model);
    args.push(...(readOnly ? ['--mode', 'plan'] : ['--mode','accept-edits']));
    for (const d of addDirs) args.push('--add-dir', d);
    if (resume) args.push('--conversation', session.id);
    const body = promptOverride ?? prompt;
    let text = resume ? body : `${guide || ''}\n\n---\n\n以上是你的工作说明（项目文件夹就是当前目录）。下面是用户的消息：\n\n${body}`;
    if (images.length) text += `\n\n【用户附上的图片】请先逐张查看：\n${images.slice(0, 8).map((f) => `- ${f}`).join('\n')}`;
    const input = JSON.stringify({ event: 'user', message: { content: text } }) + '\n';
    let errMsg = null, result = null, lastFocus = '';
    let hasOutput = false, consecutiveErrors = 0, stalledReason = null;
    const texts = [];
    const emitter = createTextEmitter(onEvent, texts);
    const seenToolSteps = new Set();
    const innerAc = new AbortController();
    const relayAbort = () => innerAc.abort();
    if (signal?.aborted) innerAc.abort();
    else signal?.addEventListener('abort', relayAbort, { once: true });
    // 静默看门狗：如果超过 6.5 分钟既没吐出内容也没有任何流式心跳，主动中止避免干等 40 分钟
    const IDLE_MS = Math.min((cfg.claude?.timeoutMinutes || 40) * 60_000, 390_000);
    let idleTimer = null;
    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!hasOutput && !stalledReason) {
          stalledReason = '超过 6 分钟无响应';
          innerAc.abort();
        }
      }, IDLE_MS);
    };
    resetIdle();
    try {
      await run(agyCommand(), args, {
        cwd, input, timeoutMinutes: cfg.claude.timeoutMinutes, signal: innerAc.signal, log,
        onLine: (line) => {
          let ev; try { ev = JSON.parse(line); } catch { return; }
          if (ev.conversation_id && !resume) session.id = ev.conversation_id;
          const s = ev.step_update;
          if (s?.step_type === 'agent_response') {
            if (s.text_delta) { hasOutput = true; consecutiveErrors = 0; resetIdle(); emitter.pushDelta(s.text_delta); }
            if (s.state === 'DONE') emitter.flush();
          } else if (s?.step_type === 'tool') {
            hasOutput = true; consecutiveErrors = 0; resetIdle();
            const tname = s.tool_name || s.tool_info?.name || '';
            const params = s.tool_info?.parameters || {};
            if (/^update_steps$/i.test(tname)) {
              emitter.emitChecklist(params.steps);
            } else if (/^update_focus$/i.test(tname)) {
              const f = String(params.focus || '').trim();
              if (f && f !== lastFocus) { lastFocus = f; onEvent?.({ type: 'focus', text: f }); }
            } else if (s.state === 'ACTIVE' || (s.state === 'DONE' && !seenToolSteps.has(s.step_index))) {
              seenToolSteps.add(s.step_index);
              emitter.flush();
              const t = agyToolText(tname, params, cwd);
              if (t) onEvent?.({ type: 'tool', text: t });
            }
          } else if (s?.step_type === 'error_message') {
            consecutiveErrors++;
            resetIdle();
            const maxErr = resume ? 2 : 3;
            if (!hasOutput && consecutiveErrors >= maxErr) {
              stalledReason = `连续 ${consecutiveErrors} 次响应超时`;
              innerAc.abort();
            } else {
              onEvent?.({ type: 'tool', text: `模型响应超时（第 ${consecutiveErrors} 次），正在自动重试…` });
            }
          } else if (ev.event === 'result') {
            result = ev.result;
            if (result?.status !== 'SUCCESS') errMsg = result?.error || result?.status;
          }
        },
      });
    } catch (e) {
      if (stalledReason && !signal?.aborted) {
        const se = new Error(`Antigravity ${stalledReason}`);
        se.agyStalled = true;
        throw se;
      }
      throw e;
    } finally {
      clearTimeout(idleTimer);
      signal?.removeEventListener('abort', relayAbort);
    }
    emitter.flush();
    if (errMsg) throw new Error(`Antigravity 报错：${String(errMsg).slice(0, 600)}`);
    if (result?.usage) onEvent?.({ type: 'usage', usage: result.usage });
    const answer=texts.join('\n\n') || stripStepsMarkers(String(result?.response || '')).clean;
    if(!answer.trim()&&readOnly)throw new Error('Antigravity 没有返回可用的文字。请检查账号后再重试。');
    return answer;
  };
  // 默认不自动重提可能已计费的写作请求。
  const NET = /\bEOF\b|ECONNRESET|ETIMEDOUT|connection reset|TLS handshake|Eligibility check failed|i\/o timeout|unexpected EOF/i;
  const withRetry = async (resume, promptOverride = null) => {
    for (let i = 0; ; i++) {
      try { return await attempt(resume, promptOverride); } catch (e) {
        if (signal?.aborted || cfg.writer?.retryNetwork!==true || i >= 2 || !NET.test(String(e.message))) throw e;
        onEvent?.({ type: 'tool', text: `连接 Google 时网络断了，${5 * (i + 1)} 秒后重试` });
        await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
      }
    }
  };
  try {
    const text = await withRetry(!!(session.started && session.id));
    session.started = true;
    return text;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (cfg.writer?.retryNetwork===true && session.started && e.agyStalled) {
      session.started = false; session.id = null;
      const reason = String(e.message || '').replace(/^Antigravity\s*/, '');
      onEvent?.({ type: 'tool', text: `旧会话${reason}，已自动换新会话并带上最近进度重试` });
      const text = await withRetry(false, freshPrompt || prompt);
      session.started = true;
      return text;
    }
    if (session.started && /conversation.*(not found|does not exist|unknown)|no such conversation/i.test(String(e.message))) {
      session.started = false; session.id = null;
      onEvent?.({ type: 'tool', text: '之前的 Antigravity 对话记录找不到了，已新开会话（文档都还在）' });
      const text = await withRetry(false, freshPrompt || prompt);
      session.started = true;
      return text;
    }
    throw e;
  }
}

// Antigravity 订阅的剩余额度：agy -p /usage --output-format json（不花额度），缓存 1 分钟
let agyQuotaCache = { at: 0, data: null };
export async function agyQuota() {
  if (Date.now() - agyQuotaCache.at < 60_000 && agyQuotaCache.data) return agyQuotaCache.data;
  const os = await import('node:os');
  const out = await run(agyCommand(), ['-p', '/usage', '--output-format', 'json'], { cwd: os.tmpdir(), timeoutMinutes: 1 });
  const j = JSON.parse(out.slice(out.indexOf('{')));
  const groups = (j.command?.data?.groups || []).map((g) => ({
    name: /gemini/i.test(g.name) ? 'Gemini' : 'Claude', models: g.description || '',
    buckets: (g.buckets || []).map((b) => ({ window: b.window, remaining: b.remaining_fraction, reset: /^1970/.test(b.reset_time) ? null : b.reset_time })),
  }));
  agyQuotaCache = { at: Date.now(), data: { groups, at: Date.now() } };
  return agyQuotaCache.data;
}

// ---------- 演示模式：不调用模型，写入示例文档，用于检查界面与流程 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SAMPLE = {
  story: `# 雨巷追影（演示）\n\n夜，老城区雨巷。青石板反着昏黄路灯。\n\n林夏身穿浅驼色双排扣及膝风衣，抱着牛皮纸袋快步走进巷口。身后传来第二组脚步声，与她的步点错开半拍。\n\n她停下，脚步声也停下。她回头——巷子尽头只有一盏摇晃的灯。\n\n她开始跑。纸袋破裂，橙子滚落一地。拐角处，一只手搭上她的肩。\n`,
  storyboard: `# 分镜（演示）\n\n## 空间圣经\n- 主巷：南北向，画面左侧为砖墙，右侧为木门店铺；主光为巷尾路灯（暖黄，画面右上）。\n\n## 镜头表（15 秒）\n| 镜号 | 时间 | 景别 | 内容 | 站位 |\n|---|---|---|---|---|\n| 1 | 0–4 秒 | 远景 | 林夏身穿浅驼色双排扣及膝风衣走进巷口 | 画面左三分之一，向画面右走 |\n| 2 | 4–8 秒 | 中景 | 停步回头 | 画面中央，面向镜头 |\n| 3 | 8–15 秒 | 跟拍 | 奔跑、纸袋破裂、手搭肩 | 画面左→右 |\n`,
  image: `# 图片提示词（演示）\n\n## 连续性锁\n| 锁 ID | 对象 | 锁面短语 | 生效镜头 |\n|---|---|---|---|\n| LOCK-1 | 林夏风衣 | 浅驼色双排扣及膝风衣 | 全片 |\n\n### @图片1 · 林夏\n尺寸：横版\n\`\`\`text\n人物设定图：林夏，二十七岁女性，浅驼色双排扣及膝风衣，黑色短发，正面、侧面、背面三视图，纯灰背景。\n\`\`\`\n\n### @图片2 · 主巷\n尺寸：横版\n\`\`\`text\n场景空镜：夜晚老城区雨巷，青石板路面积水反光，画面左侧砖墙，右侧木门店铺，巷尾一盏暖黄路灯。\n\`\`\`\n\n### @图片3 · 分镜一首帧\n尺寸：横版\n参考：@图片1、@图片2\n\`\`\`text\n首帧：林夏身穿浅驼色双排扣及膝风衣，抱着牛皮纸袋站在雨巷入口画面左三分之一处，面向画面右。人物只取图1的外观，场景只取图2的布局与光线。\n\`\`\`\n`,
  video: `# 视频提示词（演示）\n\n风格：真人电影质感，16:9，无字幕、无 BGM。\n\n## 第1组（0秒到8秒）\n\n参考图：@图片1、@图片2、@图片3\n\n### 分镜一（0秒到4秒）\n\n远景，林夏身穿浅驼色双排扣及膝风衣走进雨巷，从画面左侧走向画面右侧。@图片1 @图片2 @图片3\n\n### 分镜二（4秒到8秒）\n\n中景，她停步回头，身穿浅驼色双排扣及膝风衣，雨水顺着发梢滴落。@图片1\n\n## 第2组（8秒到15秒）\n\n参考图：@图片1、@图片2\n\n### 分镜三（8秒到15秒）\n\n跟拍，她身穿浅驼色双排扣及膝风衣奔跑，8秒到11秒纸袋破裂、橙子滚落，11秒到15秒一只手搭上她的肩。@图片1 @图片2\n`,
  sound: `# 配音音乐提示词（演示）\n\n| 时间 | 音效 |\n|---|---|\n| 0–4 秒 | 雨声、高跟鞋踩水 |\n| 4–8 秒 | 第二组脚步声突然停止 |\n| 8–15 秒 | 急促喘息、纸袋撕裂、橙子滚动 |\n\n配乐：低频脉冲铺底，第 8 秒起节奏加快。\n`,
};

async function mockTurn(cwd, session, prompt, onEvent) {
  if (!session.id) session.id = randomUUID();
  session.started = true;
  const sayStream = async (text) => {
    for (let i = 0; i < text.length; i += 6) {
      onEvent?.({ type: 'delta', text: text.slice(i, i + 6) });
      await sleep(30);
    }
    onEvent?.({ type: 'text', text });
  };
  const setSteps = (items) => onEvent?.({ type: 'checklist', items });
  const write = async (key) => {
    const d = DOCS.find((x) => x.key === key);
    onEvent?.({ type: 'tool', text: `正在写 《${d.title}》` });
    await sleep(350);
    await fs.mkdir(path.dirname(path.join(cwd, d.file)), { recursive: true });
    await fs.writeFile(path.join(cwd, d.file), SAMPLE[key] || `# ${d.title}（演示）\n\n这是自定义阶段《${d.title}》的演示内容。\n`, 'utf8');
  };
  const exists = async (key) => fs.access(path.join(cwd, DOCS.find((x) => x.key === key).file)).then(() => true, () => false);
  await sleep(150);

  if (prompt.includes('【爆款拆解任务】')) {
    setSteps([
      { title: '阅读拆解规范', status: 'in_progress' },
      { title: '分析视频结构与钩子', status: 'pending' },
      { title: '写入爆款拆解报告', status: 'pending' },
    ]);
    await sayStream('我先阅读爆款拆解规范，再为你整理镜头级拉片和可复用蓝图。');
    onEvent?.({ type: 'tool', text: '正在阅读 skill「viral-video-decomposer」' });
    await sleep(250);
    setSteps([
      { title: '阅读拆解规范', status: 'done' },
      { title: '分析视频结构与钩子', status: 'in_progress' },
      { title: '写入爆款拆解报告', status: 'pending' },
    ]);
    if (prompt.includes('网页搜索调研')) { onEvent?.({ type: 'tool', text: '正在搜索：同类爆款（演示）' }); await sleep(250); }
    setSteps([
      { title: '阅读拆解规范', status: 'done' },
      { title: '分析视频结构与钩子', status: 'done' },
      { title: '写入爆款拆解报告', status: 'in_progress' },
    ]);
    await fs.mkdir(path.join(cwd, '拆解'), { recursive: true });
    await fs.writeFile(path.join(cwd, '拆解', '爆款拆解.md'), `# 爆款拆解报告（演示）\n\n## 一、素材概况与可信度\n演示模式，没有调用模型。\n\n## 二、一句话核心判断\n前 3 秒用反差制造好奇，结尾反转兑现。\n\n## 五、镜头级拉片表\n| 镜号 | 时间码 | 画面 | 景别 | 内容/动作 | 台词/字幕 | 声音 | 镜头运动 | 情绪功能 | 叙事功能 |\n|---|---|---|---|---|---|---|---|---|---|\n| S001 | 00:00–00:02 | 演示画面 | 近景 | 演示动作 | — | 雨声 | 固定 | 好奇 | 钩子 |\n\n## 九、可复用的制作蓝图\n钩子 → 冲突 → 反转 → 落点。\n\n## 十、融入本项目的建议\n借鉴节奏与钩子手法，人物和台词全部原创。\n`, 'utf8');
    setSteps([
      { title: '阅读拆解规范', status: 'done' },
      { title: '分析视频结构与钩子', status: 'done' },
      { title: '写入爆款拆解报告', status: 'done' },
    ]);
    const reply = '拆解报告写好了（演示）：核心是前 3 秒的反差钩子和结尾反转。要按这个结构开始写剧本吗？';
    await sayStream(reply);
    return reply;
  }
  if (prompt.includes('【修改图片提示词后重画】')) {
    // 演示：去掉"被拒"标记，并给涉及的图片条目加一句修正说明
    const f = path.join(cwd, DOCS.find((x) => x.key === 'image').file);
    onEvent?.({ type: 'tool', text: '正在修改 《图片提示词》' });
    await sleep(300);
    const ns = [...prompt.matchAll(/- @图片(\d+)/g)].map((x) => x[1]);
    let t = (await fs.readFile(f, 'utf8')).replaceAll('【演示：被拒】', '');
    for (const n of ns) t = t.replace(new RegExp(`(### @图片${n} [^\\n]*\\n[\\s\\S]*?\`\`\`text\\n)`), `$1（演示：已按意见修改提示词）\n`);
    await fs.writeFile(f, t, 'utf8');
    const reply = `已修改 ${ns.map((n) => '@图片' + n).join('、')} 的提示词（演示模式，没有调用模型）。`;
    await sayStream(reply);
    return reply;
  }
  const m = prompt.match(/【修改意见】[\s\S]*?文档：(.+?)（(.+?)）/);
  if (m) {
    const file = m[2];
    setSteps([
      { title: `阅读《${m[1]}》原文`, status: 'in_progress' },
      { title: '落实修改意见', status: 'pending' },
      { title: '复核全文一致性', status: 'pending' },
    ]);
    await sayStream(`收到修改意见，我先对照《${m[1]}》原文逐条落实。`);
    onEvent?.({ type: 'tool', text: `正在修改 《${m[1]}》` });
    await sleep(350);
    setSteps([
      { title: `阅读《${m[1]}》原文`, status: 'done' },
      { title: '落实修改意见', status: 'in_progress' },
      { title: '复核全文一致性', status: 'pending' },
    ]);
    const full = path.join(cwd, file);
    const quotes = [...prompt.matchAll(/选中的原文：「([\s\S]*?)」/g)].map((x) => x[1]);
    let text = await fs.readFile(full, 'utf8');
    for (const q of quotes) text = text.includes(q) ? text.replace(q, `${q}（演示：已按意见修改）`) : text + `\n（演示：已按意见修改）\n`;
    if (prompt.includes('【整体修改意见】')) text = text.replace(/\n/, '\n\n（演示：已按整体意见改写全文）\n');
    await fs.writeFile(full, text, 'utf8');
    setSteps([
      { title: `阅读《${m[1]}》原文`, status: 'done' },
      { title: '落实修改意见', status: 'done' },
      { title: '复核全文一致性', status: 'done' },
    ]);
    const reply = `已按你的${prompt.includes('【整体修改意见】') ? '整体意见和' : ''} ${quotes.length} 条划词意见修改《${m[1]}》（演示模式，没有调用模型）。`;
    await sayStream(reply);
    return reply;
  }
  if (!(await exists('story'))) {
    setSteps([
      { title: '梳理剧情与视觉风格', status: 'in_progress' },
      { title: '撰写《剧本》文档', status: 'pending' },
      { title: '自检剧情与人物细节', status: 'pending' },
    ]);
    await sayStream('我先按你的要求梳理故事节奏，马上动笔写《剧本》。');
    await sleep(200);
    setSteps([
      { title: '梳理剧情与视觉风格', status: 'done' },
      { title: '撰写《剧本》文档', status: 'in_progress' },
      { title: '自检剧情与人物细节', status: 'pending' },
    ]);
    await write('story');
    setSteps([
      { title: '梳理剧情与视觉风格', status: 'done' },
      { title: '撰写《剧本》文档', status: 'done' },
      { title: '自检剧情与人物细节', status: 'done' },
    ]);
    const reply = '剧本写好了（演示），请点开《剧本》检查。没问题就回复"继续"，我接着写分镜和各类提示词。';
    await sayStream(reply);
    return reply;
  }
  const rest = DOCS.filter((d) => d.key !== 'story');
  const plan = [...rest.map((d) => ({ title: `撰写《${d.title}》`, status: 'pending' })), { title: '跨文档核对编号与时间轴', status: 'pending' }];
  plan[0].status = 'in_progress';
  setSteps(plan.map((x) => ({ ...x })));
  await sayStream(`好的，接下来我会按顺序完成 ${rest.map((d) => `《${d.title}》`).join('、')}，并在最后统一核对一致性。`);
  for (let i = 0; i < rest.length; i++) {
    plan[i].status = 'in_progress';
    setSteps(plan.map((x) => ({ ...x })));
    await write(rest[i].key);
    plan[i].status = 'done';
    if (i === Math.floor(rest.length / 2) - 1 && rest.length >= 3) {
      await sayStream(`已完成前 ${i + 1} 份文档，正在接着推进《${rest[i + 1].title}》。`);
    }
    if (i + 1 < plan.length) plan[i + 1].status = 'in_progress';
    setSteps(plan.map((x) => ({ ...x })));
  }
  onEvent?.({ type: 'focus', text: '正在核对 @图片N 编号与连续性锁' });
  await sleep(250);
  plan[plan.length - 1].status = 'done';
  setSteps(plan.map((x) => ({ ...x })));
  const reply = `${rest.map((d) => d.title).join('、')}都写好了（演示），已完成跨文档格式核对。请逐份检查，满意后点"完成提交"开始生图。`;
  await sayStream(reply);
  return reply;
}
