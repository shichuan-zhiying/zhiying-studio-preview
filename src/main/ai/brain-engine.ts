import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { runCliCommand } from '@main/ai/runner';
import { fetchAgyQuota, resolveCliExecutable } from '@main/ai/account-detector';
import { assertInsideDir, atomicWriteText, pathExists } from '@main/storage/atomic';
import { runMechanicalAutocheck } from '@main/workflow/autocheck';
import type {
  CliAccountKind,
  ProviderProbeResult,
  ProviderProfile,
  SkillSummary,
} from '@shared/types';

export interface BrainTurnEvent {
  type: 'delta' | 'tool' | 'focus';
  text: string;
}

export interface BrainSessionState {
  id: string;
  started: boolean;
}

export interface BrainTurnParams {
  provider: ProviderProfile;
  apiKey?: string;
  cwd: string;
  prompt: string;
  guide: string;
  session: BrainSessionState;
  readOnly?: boolean;
  signal?: AbortSignal;
  enabledSkills: SkillSummary[];
  skillsDir: string;
  onEvent?: (evt: BrainTurnEvent) => void;
  onDocWritten?: (relPath: string) => Promise<void>;
}

function describeToolAction(toolName: string, filePath: string, cwd: string): string {
  const rel = filePath
    ? path.relative(cwd, path.resolve(cwd, filePath)).replace(/\\/g, '/')
    : '';
  const target = rel.includes('skills/')
    ? `Skill「${rel.split('/').at(-2) || rel}」`
    : rel || '';
  if (/write|create/i.test(toolName)) return `正在写入 ${target || '项目文档'}`;
  if (/edit|replace/i.test(toolName)) return `正在修改 ${target || '项目文档'}`;
  if (/read|view/i.test(toolName)) return `正在阅读 ${target || '项目文件'}`;
  if (/grep|glob|find|list|search/i.test(toolName)) return '正在检索项目上下文';
  if (/web/i.test(toolName)) return '正在联网检索资料';
  if (/autocheck/i.test(toolName)) return '正在执行零费用机械核对';
  return `正在调用 ${toolName}`;
}

function requireResponse(text:string):string{
  if(!text.trim())throw new Error('写作账号没有返回可用的文字。请先检查项目文档及账号状态，再决定是否重试。');
  return text.trim();
}
async function runAgyTurn(params: BrainTurnParams): Promise<string> {
  if(!params.provider.selectedModel) throw new Error('请选择写作账号和可用的 Gemini 模型。');
  const exe = await resolveCliExecutable('agy');
  if (!exe) {
    throw new Error('未检测到本机 Google Antigravity (agy) 客户端，请确认已安装并登录');
  }

  const attempt = async (resume: boolean): Promise<string> => {
    const args = ['--output-format', 'stream-json', '--input-format', 'stream-json'];
    if (params.provider.selectedModel) {
      args.push('--model', params.provider.selectedModel);
    }
    args.push(...(params.readOnly ? ['--mode', 'plan'] : ['--mode','accept-edits']));
    if (resume && params.session.id) {
      args.push('--conversation', params.session.id);
    }

    const fullText = resume
      ? params.prompt
      : `${params.guide}\n\n---\n\n以上是项目工作说明（当前目录即为项目根目录）。下面是用户的请求：\n\n${params.prompt}`;
    const input = JSON.stringify({ event: 'user', message: { content: fullText } }) + '\n';

    let finalResponse = '';
    let streamed = '';
    let errMsg: string | null = null;
    const seenToolSteps = new Set<number>();

    await runCliCommand(exe, args, {
      cwd: params.cwd,
      input,
      timeoutMs: 12 * 60 * 1000,
      signal: params.signal,
      onLine: (line) => {
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }
        if (typeof ev.conversation_id === 'string' && ev.conversation_id && !resume) {
          params.session.id = ev.conversation_id;
        }
        const s = ev.step_update as
          | {
              step_type?: string;
              step_index?: number;
              state?: string;
              text_delta?: string;
              tool_name?: string;
              tool_info?: { name?: string; parameters?: Record<string, unknown> };
            }
          | undefined;

        if (s?.step_type === 'agent_response') {
          if (s.text_delta) {
            streamed += s.text_delta;
            params.onEvent?.({ type: 'delta', text: s.text_delta });
          }
        } else if (s?.step_type === 'tool') {
          const tname = s.tool_name || s.tool_info?.name || '';
          const p = s.tool_info?.parameters || {};
          if (/^update_focus$/i.test(tname) && typeof p.focus === 'string') {
            params.onEvent?.({ type: 'focus', text: p.focus.trim() });
          } else if (
            s.state === 'ACTIVE' ||
            (s.state === 'DONE' && typeof s.step_index === 'number' && !seenToolSteps.has(s.step_index))
          ) {
            if (typeof s.step_index === 'number') seenToolSteps.add(s.step_index);
            const fp = String(p.Path || p.AbsolutePath || p.TargetFile || p.FilePath || p.path || '');
            params.onEvent?.({ type: 'tool', text: describeToolAction(tname, fp, params.cwd) });
          }
        } else if (ev.event === 'result') {
          const r = ev.result as { status?: string; error?: string; response?: string } | undefined;
          if (r?.status && r.status !== 'SUCCESS') {
            errMsg = r.error || r.status;
          }
          if (typeof r?.response === 'string') finalResponse = r.response;
        }
      },
    });

    if (errMsg) throw new Error(`Google Antigravity 报错：${String(errMsg).slice(0, 500)}`);
    return requireResponse(streamed.trim() || finalResponse.trim());
  };

  // A dropped response may still have been billed. Never resubmit it implicitly.
  try {
    const out = await attempt(Boolean(params.session.started && params.session.id));
    params.session.started = true;
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!params.signal?.aborted && params.session.started && /conversation.*not found|no such conversation/i.test(msg)) {
      params.session.started = false;
      params.session.id = '';
      params.onEvent?.({ type: 'tool', text: '旧会话已过期，自动新开会话继续处理…' });
      const out = await attempt(false);
      params.session.started = true;
      return out;
    }
    throw err;
  }
}

async function runGeminiCliTurn(params: BrainTurnParams): Promise<string> {
  const exe = await resolveCliExecutable('gemini');
  if (!exe) {
    throw new Error('未检测到本机 Gemini CLI，请先安装或切换到 Google Antigravity 账号');
  }

  const attempt = async (resume: boolean): Promise<string> => {
    if (!resume) params.session.id = crypto.randomUUID();
    const args = ['--skip-trust', '--approval-mode', params.readOnly ? 'plan' : 'yolo', '-o', 'stream-json'];
    if (params.provider.selectedModel) {
      args.push('-m', params.provider.selectedModel);
    }
    args.push(resume ? '--resume' : '--session-id', params.session.id);

    const input = resume
      ? params.prompt
      : `${params.guide}\n\n---\n\n以上是项目工作说明（当前目录即为项目根目录）。下面是用户的请求：\n\n${params.prompt}`;

    let streamed = '';
    let errMsg: string | null = null;

    await runCliCommand(exe, args, {
      cwd: params.cwd,
      input,
      timeoutMs: 12 * 60 * 1000,
      signal: params.signal,
      onLine: (line) => {
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }
        if (ev.type === 'message' && ev.role === 'assistant' && typeof ev.content === 'string') {
          streamed += ev.content;
          params.onEvent?.({ type: 'delta', text: ev.content });
        } else if (ev.type === 'tool_use') {
          const tname = String(ev.tool_name || '');
          const p = (ev.parameters as Record<string, unknown>) || {};
          const fp = String(p.file_path || p.absolute_path || p.path || '');
          params.onEvent?.({ type: 'tool', text: describeToolAction(tname, fp, params.cwd) });
        } else if (ev.type === 'error') {
          errMsg = String(ev.message || (ev.error as { message?: string })?.message || '未知错误');
        } else if (ev.type === 'result' && ev.status === 'error') {
          errMsg = String((ev.error as { message?: string })?.message || '未知错误');
        }
      },
    });

    if (errMsg) throw new Error(`Gemini CLI 报错：${String(errMsg).slice(0, 500)}`);
    return requireResponse(streamed.trim());
  };

  try {
    const out = await attempt(Boolean(params.session.started && params.session.id));
    params.session.started = true;
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!params.signal?.aborted && params.session.started && /session.*not found|invalid session|no previous session/i.test(msg)) {
      params.session.started = false;
      params.onEvent?.({ type: 'tool', text: '旧 Gemini 会话未找到，已自动新开会话…' });
      const out = await attempt(false);
      params.session.started = true;
      return out;
    }
    throw err;
  }
}

async function runClaudeCliTurn(params: BrainTurnParams): Promise<string> {
  const exe = await resolveCliExecutable('claude');
  if (!exe) throw new Error('未检测到本机 Claude CLI');
  if (!params.session.id) params.session.id = crypto.randomUUID();

  const attempt = async (resume: boolean): Promise<string> => {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
    if (params.readOnly) {
      args.push('--allowedTools', 'Read,Glob,Grep');
    } else {
      args.push('--permission-mode', 'acceptEdits');
    }
    if (params.provider.selectedModel) args.push('--model', params.provider.selectedModel);
    args.push(resume ? '--resume' : '--session-id', params.session.id);

    const input = resume
      ? params.prompt
      : `${params.guide}\n\n---\n\n下面是用户的请求：\n\n${params.prompt}`;

    let streamed = '';
    let finalResult = '';
    let errMsg: string | null = null;

    await runCliCommand(exe, args, {
      cwd: params.cwd,
      input,
      timeoutMs: 12 * 60 * 1000,
      signal: params.signal,
      onLine: (line) => {
        let ev: Record<string, unknown>;
        try {
          ev = JSON.parse(line) as Record<string, unknown>;
        } catch {
          return;
        }
        if (ev.type === 'stream_event') {
          const se = ev.event as { type?: string; delta?: { type?: string; text?: string } } | undefined;
          if (se?.type === 'content_block_delta' && se.delta?.type === 'text_delta' && se.delta.text) {
            streamed += se.delta.text;
            params.onEvent?.({ type: 'delta', text: se.delta.text });
          }
        } else if (ev.type === 'assistant') {
          const content = (ev.message as { content?: Array<{ type?: string; name?: string; input?: Record<string, unknown> }> })?.content || [];
          for (const c of content) {
            if (c.type === 'tool_use' && c.name) {
              const fp = String(c.input?.file_path || c.input?.path || '');
              params.onEvent?.({ type: 'tool', text: describeToolAction(c.name, fp, params.cwd) });
            }
          }
        } else if (ev.type === 'result') {
          if (ev.is_error) errMsg = String(ev.result || ev.subtype || '未知错误');
          if (typeof ev.result === 'string') finalResult = ev.result;
        }
      },
    });

    if (errMsg) throw new Error(`Claude 报错：${String(errMsg).slice(0, 500)}`);
    return requireResponse(streamed.trim() || finalResult.trim());
  };

  const out = await attempt(params.session.started);
  params.session.started = true;
  return out;
}

async function runCodexCliTurn(params: BrainTurnParams): Promise<string> {
  const exe = await resolveCliExecutable('codex');
  if (!exe) throw new Error('未检测到本机 Codex CLI');

  await fs.mkdir(path.join(params.cwd,'.workbench'),{recursive:true});
  const outFile = path.join(params.cwd, '.workbench','codex_'+crypto.randomUUID()+'.txt');

  const common = ['--skip-git-repo-check', '--json', '-o', outFile];
  if (params.provider.selectedModel) common.push('-m', params.provider.selectedModel);
  const sandboxMode = params.readOnly ? 'read-only' : 'workspace-write';
  const args =
    params.session.started && params.session.id
      ? ['exec', 'resume', ...common, '-c', `sandbox_mode=${sandboxMode}`, params.session.id, '-']
      : ['exec', ...common, '-s', sandboxMode, '-C', params.cwd, '-'];

  const input = params.session.started && params.session.id
    ? params.prompt
    : `${params.guide}\n\n---\n\n下面是用户的请求：\n\n${params.prompt}`;

  let streamed = '';
  let errMsg: string | null = null;

  try {
  await runCliCommand(exe, args, {
    cwd: params.cwd,
    input,
    timeoutMs: 12 * 60 * 1000,
    signal: params.signal,
    onLine: (line) => {
      let ev: Record<string, unknown>;
      try {
        ev = JSON.parse(line) as Record<string, unknown>;
      } catch {
        return;
      }
      const tid = (ev.thread_id || ev.session_id) as string | undefined;
      if (tid && !params.session.started) params.session.id = tid;
      const item = ev.item as { type?: string; text?: string } | undefined;
      if (ev.type === 'item.completed' && item?.type === 'agent_message' && item.text) {
        streamed += item.text;
        params.onEvent?.({ type: 'delta', text: item.text });
      } else if (ev.type === 'item.started' && item?.type === 'file_change') {
        params.onEvent?.({ type: 'tool', text: '正在更新项目文档' });
      } else if (ev.type === 'error' || ev.type === 'turn.failed') {
        errMsg = String((ev.error as { message?: string })?.message || ev.message || '未知错误');
      }
    },
  });

  if (errMsg) throw new Error(`Codex 报错：${String(errMsg).slice(0, 500)}`);
  if (params.session.id) params.session.started = true;
  const last = await fs.readFile(outFile, 'utf8').catch(() => '');
  return requireResponse(last.trim() || streamed.trim());
  } finally {
    await fs.rm(outFile,{force:true}).catch(()=>{});
  }
}

interface OpenAiToolCall {
  id: string;
  function: { name: string; arguments: string };
}

/**
 * 去 CLI 化内置商用 Tool-Calling Agent 引擎（用于 轨道1官方中转站 & 轨道3自接中转 API）
 */
async function runBuiltinApiAgentTurn(params: BrainTurnParams): Promise<string> {
  const baseUrl = params.provider.baseUrl.replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error(`通道「${params.provider.name}」尚未配置 API Base URL，请先在「设置与大脑」中填写`);
  }
  if (!params.apiKey) {
    throw new Error(`通道「${params.provider.name}」尚未配置 API Key，请先在「设置与大脑」中加密保存`);
  }

  const tools = [
    {
      type: 'function',
      function: {
        name: 'list_project_docs',
        description: '列出当前项目目录下所有文档的相对路径及是否存在',
        parameters: { type: 'object', properties: {}, required: [] },
      },
    },
    {
      type: 'function',
      function: {
        name: 'read_project_doc',
        description: '读取当前项目内指定相对路径的 Markdown 文本文件（例如 剧本/剧本.md 或 提示词/分镜.md）',
        parameters: {
          type: 'object',
          properties: { relPath: { type: 'string' } },
          required: ['relPath'],
        },
      },
    },
    ...(params.readOnly
      ? []
      : [
          {
            type: 'function',
            function: {
              name: 'write_project_doc',
              description: '写入或更新当前项目内的 Markdown 文档（例如 剧本/剧本.md、提示词/分镜.md、提示词/图片提示词.md、提示词/视频提示词.md、提示词/配音音乐提示词.md）',
              parameters: {
                type: 'object',
                properties: {
                  relPath: { type: 'string' },
                  content: { type: 'string' },
                },
                required: ['relPath', 'content'],
              },
            },
          },
        ]),
    {
      type: 'function',
      function: {
        name: 'read_skill',
        description: '按 Skill 英文名称读取内置或自定义 SKILL.md 规范全文',
        parameters: {
          type: 'object',
          properties: { skillName: { type: 'string' } },
          required: ['skillName'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'run_autocheck',
        description: '对当前项目的分镜、图片提示词、视频提示词、配音音乐提示词执行零费用机械一致性核对',
        parameters: { type: 'object', properties: {}, required: [] },
      },
    },
  ];

  const messages: Array<Record<string, unknown>> = [
    { role: 'system', content: params.guide },
    { role: 'user', content: params.prompt },
  ];

  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  for (let round = 0; round < 8; round++) {
    const resp = await fetch(endpoint, {
      method: 'POST',
      signal: params.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify({
        model: params.provider.selectedModel,
        messages,
        tools,
        tool_choice: 'auto',
      }),
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      throw new Error(`API 请求失败 (HTTP ${resp.status})：${errBody.slice(0, 400)}`);
    }

    const data = (await resp.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          tool_calls?: OpenAiToolCall[];
        };
      }>;
    };

    const msg = data.choices?.[0]?.message;
    if (!msg) throw new Error('模型返回为空');

    if (msg.content && msg.content.trim()) {
      params.onEvent?.({ type: 'delta', text: msg.content });
    }

    const calls = msg.tool_calls;
    if (!calls || calls.length === 0) {
      return requireResponse((msg.content || '').trim());
    }

    messages.push({
      role: 'assistant',
      content: msg.content ?? null,
      tool_calls: calls,
    });

    for (const tc of calls) {
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
      } catch {
        args = {};
      }
      const fnName = tc.function.name;
      let toolResult = '';

      try {
        if (fnName === 'list_project_docs') {
          params.onEvent?.({ type: 'tool', text: '正在检查项目文档清单' });
          const checkPaths = [
            '拆解/爆款拆解.md',
            '剧本/剧本.md',
            '提示词/分镜.md',
            '提示词/图片提示词.md',
            '提示词/视频提示词.md',
            '提示词/配音音乐提示词.md',
            '验收/验收报告.md',
          ];
          const statuses = await Promise.all(
            checkPaths.map(async (rel) => ({
              relPath: rel,
              exists: await pathExists(path.join(params.cwd, rel)),
            }))
          );
          toolResult = JSON.stringify(statuses);
        } else if (fnName === 'read_project_doc') {
          const relPath = String(args.relPath || '');
          params.onEvent?.({ type: 'tool', text: describeToolAction('read', relPath, params.cwd) });
          const safe = assertInsideDir(params.cwd, path.join(params.cwd, relPath));
          toolResult = (await pathExists(safe))
            ? await fs.readFile(safe, 'utf8')
            : '（文件尚未创建）';
        } else if (fnName === 'write_project_doc') {
          const relPath = String(args.relPath || '');
          const content = String(args.content || '');
          params.onEvent?.({ type: 'tool', text: describeToolAction('write', relPath, params.cwd) });
          const safe = assertInsideDir(params.cwd, path.join(params.cwd, relPath));
          await atomicWriteText(safe, content);
          await params.onDocWritten?.(relPath);
          toolResult = JSON.stringify({ ok: true, relPath, chars: content.length });
        } else if (fnName === 'read_skill') {
          const skillName = String(args.skillName || '').trim();
          params.onEvent?.({ type: 'tool', text: `正在阅读 Skill「${skillName}」` });
          const safe = assertInsideDir(params.skillsDir, path.join(params.skillsDir, skillName, 'SKILL.md'));
          toolResult = (await pathExists(safe))
            ? (await fs.readFile(safe, 'utf8')).slice(0, 24000)
            : `未找到 Skill「${skillName}」`;
        } else if (fnName === 'run_autocheck') {
          params.onEvent?.({ type: 'tool', text: '正在执行零费用机械核对' });
          const readOrEmpty = async (rel: string) =>
            fs.readFile(path.join(params.cwd, rel), 'utf8').catch(() => '');
          const res = runMechanicalAutocheck({
            image: await readOrEmpty('提示词/图片提示词.md'),
            storyboard: await readOrEmpty('提示词/分镜.md'),
            video: await readOrEmpty('提示词/视频提示词.md'),
            sound: await readOrEmpty('提示词/配音音乐提示词.md'),
          });
          toolResult = JSON.stringify(res);
        } else {
          toolResult = `未知工具：${fnName}`;
        }
      } catch (err) {
        toolResult = `工具执行报错：${err instanceof Error ? err.message : String(err)}`;
      }

      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: toolResult,
      });
    }
  }

  throw new Error('已达到本轮工具调用上限，请先查看项目文档，再决定是否继续。');
}

export async function runBrainTurn(params: BrainTurnParams): Promise<string> {
  if (params.provider.protocol === 'cli_bridge') {
    const kind: CliAccountKind = params.provider.cliKind || 'agy';
    if (kind === 'agy') return runAgyTurn(params);
    if (kind === 'gemini') return runGeminiCliTurn(params);
    if (kind === 'claude') return runClaudeCliTurn(params);
    if (kind === 'codex') return runCodexCliTurn(params);
  }
  return runBuiltinApiAgentTurn(params);
}

/**
 * 一键探活验证三轨中任意通道的真实连通性
 */
export async function probeProviderConnection(
  provider: ProviderProfile,
  apiKey?: string
): Promise<ProviderProbeResult> {
  const start = Date.now();
  try {
    if (provider.protocol === 'cli_bridge') {
      const kind = provider.cliKind || 'agy';
      const exe = await resolveCliExecutable(kind);
      if (!exe) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          message: `本机未找到 ${kind} 客户端，请先安装或切换到其他轨道`,
        };
      }
      if (kind === 'agy') {
        const groups = await fetchAgyQuota(exe, true);
        const g = groups.find((x) => /gemini/i.test(x.name));
        const b5 = g?.buckets.find((b) => b.window.includes('5'));
        const pct = b5 ? `（Gemini 5小时剩余 ${Math.round(b5.remaining * 100)}%）` : '';
        return {
          ok: groups.length > 0,
          latencyMs: Date.now() - start,
          message:
            groups.length > 0
              ? `Google Antigravity 账号连接正常${pct}`
              : '检测到 agy 客户端，但未获取到有效订阅额度，请先登录 Google 账号',
        };
      }
      const { stdout } = await runCliCommand(exe, ['--version'], {
        cwd: process.cwd(),
        timeoutMs: 15_000,
      });
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `${provider.name} 本机客户端就绪（版本 ${stdout.trim() || '已安装'}）`,
      };
    }

    if (provider.protocol === 'comfyui') {
      const url = `${provider.baseUrl.replace(/\/+$/, '')}/system_stats`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
      return {
        ok: resp.ok,
        latencyMs: Date.now() - start,
        message: resp.ok ? '本地 ComfyUI 服务在线可调用' : `ComfyUI 返回 HTTP ${resp.status}`,
      };
    }

    const baseUrl = provider.baseUrl.replace(/\/+$/, '');
    if (!baseUrl) {
      return { ok: false, latencyMs: 0, message: '请先填写 API Base URL' };
    }
    if (!apiKey) {
      return { ok: false, latencyMs: 0, message: '请先填写并保存 API Key' };
    }
    const resp = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: `连接失败 (HTTP ${resp.status})：${txt.slice(0, 180)}`,
      };
    }
    const json = (await resp.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
    const detectedModels = (json.data || []).map((m) => m.id || '').filter(Boolean).slice(0, 30);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: `中转站连接畅通（拉取到 ${detectedModels.length} 个模型）`,
      detectedModels,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: `探活异常：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
