// 调用外部命令行：Claude Code（对话与改稿）、Codex（看图验收）。
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';

const isWin = process.platform === 'win32';

// Windows 的 cmd 不会自动给参数加引号：含空格或特殊字符的参数（如带空格的项目路径）要自己包上双引号
function winQuote(a) {
  const s = String(a);
  return /^[\w\-.,:\\/@=]+$/.test(s) ? s : `"${s.replace(/"/g, '""')}"`;
}

// Windows 下 child.kill() 只会关掉外层 cmd，里面的 claude / codex 还在跑（会继续消耗额度），必须连同子进程一起结束
function killTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (isWin) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

// onLine：逐行回调标准输出（用于流式解析）
// env：额外的环境变量（值为空字符串表示删掉这个变量），用于第三方中转供应商
export function run(command, args, { cwd, input, timeoutMinutes = 30, log, signal, onLine, env: extraEnv }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('已手动停止'));
    const env = { ...process.env };
    // Media service credentials stay in the engine. A selected custom writer supplies its own environment below.
    for(const key of Object.keys(env))if(/^(OPENAI_API_KEY|OPENAI_BASE_URL|ARK_API_KEY|ARK_BASE_URL|WB_CODEX_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY)$/i.test(key))delete env[key];
    for (const [k, v] of Object.entries(extraEnv || {})) {
      for (const key of Object.keys(env)) if (key.toUpperCase() === k.toUpperCase()) delete env[key];
      if (v !== '' && v != null) env[k] = String(v);
    }
    // Windows 上 claude / codex 是 .cmd 脚本，需要 shell 才能找到；拼成一整条命令，避免参数被拆错
    if(command==='codex' && process.env.ZY_WRITER_CODEX)command=process.env.ZY_WRITER_CODEX;
    const child = isWin && !/\.exe$/i.test(command)
      ? spawn([command, ...args].map(winQuote).join(' '), { cwd, shell: true, env, windowsHide: true })
      : spawn(command, args, { cwd, env, windowsHide:true });
    let stdout = '', stderr = '', buf = '', done = false;
    const finish = (fn) => { if (done) return; done = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); fn(); };
    const timer = setTimeout(() => { killTree(child); finish(() => reject(new Error(`${command} 超时（${timeoutMinutes} 分钟）`))); }, timeoutMinutes * 60_000);
    const onAbort = () => { killTree(child); finish(() => reject(new Error('已手动停止'))); };
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      stdout += d; log?.(d);
      if (onLine) { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) onLine(line); } }
    });
    child.stderr.on('data', (d) => { stderr += d; log?.(d); });
    child.on('error', (e) => finish(() => reject(new Error(`无法启动 ${command}：${e.message}。请先运行"检查环境.bat"。`))));
    child.on('close', (code) => {
      if (onLine && buf.trim()) onLine(buf.trim());
      finish(() => (code === 0 ? resolve(stdout) : reject(new Error(`${command} 退出码 ${code}\n${(stderr || stdout).slice(-2000)}`))));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '', 'utf8');
  });
}

// images：图片绝对路径数组；outFile：Codex 最后一条回复写入的文件
export async function runCodex(cfg, prompt, cwd, { images = [], outFile, ...opts } = {}) {
  if (cfg.mock) return mockCodex(images, outFile);
  const args = [...cfg.codex.args, '-C', cwd];
  // 验收用的模型（设置 → 生图 → 图片验收）；不填就用 Codex 自己的默认模型
  if (cfg.codex.reviewModel) args.push('-m', cfg.codex.reviewModel);
  if (cfg.codex.reviewEffort) args.push('-c', `model_reasoning_effort=${cfg.codex.reviewEffort}`);
  for (const img of images) args.push('-i', img);
  if (outFile) args.push('-o', outFile);
  args.push('-');
  const out = await run(cfg.codex.command, args, { cwd, input: prompt, timeoutMinutes: cfg.codex.timeoutMinutes, ...opts });
  if (outFile) {
    try { return await fs.readFile(outFile, 'utf8'); } catch { /* 回退到标准输出 */ }
  }
  return out;
}

async function mockCodex(images, outFile) {
  await new Promise((r) => setTimeout(r, 300));
  const text = `演示验收（共 ${images.length} 张图）\n\n\`\`\`json\n${JSON.stringify({ pass: true, problems: [], regen_hint: '' })}\n\`\`\`\n`;
  if (outFile) await fs.writeFile(outFile, text, 'utf8');
  return text;
}
