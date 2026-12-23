import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';

const activeChildren = new Set<ChildProcess>();

function winQuote(arg: string): string {
  const s = String(arg);
  if (!/[\s"&|<>^()]/.test(s) && s.length > 0) return s;
  return `"${s.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

export function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.unref();
    } catch {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }
  } else {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
}

/**
 * 在 Electron before-quit 时统一清理所有活跃子进程树，彻底防止关闭窗口后后台继续扣费
 */
export function abortAllChildProcesses(): void {
  for (const child of Array.from(activeChildren)) {
    killProcessTree(child);
    activeChildren.delete(child);
  }
}

export function buildEnhancedEnv(extraEnv?: Record<string, string | undefined>): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = { ...process.env };
    // Media service credentials stay in the engine. A selected custom writer supplies its own environment below.
    for(const key of Object.keys(base))if(/^(OPENAI_API_KEY|OPENAI_BASE_URL|ARK_API_KEY|ARK_BASE_URL|WB_CODEX_API_KEY|ANTHROPIC_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY)$/i.test(key))delete base[key];
  if (process.platform === 'win32') {
    const extras = [
      process.env.APPDATA ? path.join(process.env.APPDATA, 'npm') : '',
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin') : '',
      process.env.USERPROFILE ? path.join(process.env.USERPROFILE, '.local', 'bin') : '',
    ].filter(Boolean);
    const pathKey = Object.keys(base).find((k) => k.toLowerCase() === 'path') || 'PATH';
    const currentPath = base[pathKey] || '';
    const merged = [...extras, ...currentPath.split(';').filter(Boolean)];
    base[pathKey] = Array.from(new Set(merged)).join(';');
  }
  if (extraEnv) {
    for (const [k, v] of Object.entries(extraEnv)) {
      if (v === undefined) delete base[k];
      else base[k] = v;
    }
  }
  return base;
}

export interface RunCommandOptions {
  cwd: string;
  input?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
  onLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
}

export function runCliCommand(
  command: string,
  args: string[],
  opts: RunCommandOptions
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  return new Promise((resolve, reject) => {
    const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(command);
    const env = buildEnhancedEnv(opts.env);

    let child: ChildProcess;
    if (isWinCmd) {
      const cmdLine = [winQuote(command), ...args.map(winQuote)].join(' ');
      child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${cmdLine}"`], {
        cwd: opts.cwd,
        env,
        windowsHide: true,
        windowsVerbatimArguments: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } else {
      child = spawn(command, args, {
        cwd: opts.cwd,
        env,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    }

    activeChildren.add(child);
    let stdout = '';
    let stderr = '';
    let outBuf = '';
    let errBuf = '';
    let settled = false;

    const cleanup = () => {
      activeChildren.delete(child);
      if (timer) clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      killProcessTree(child);
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error('已由用户中断当前执行'));
      }
    };

    if (opts.signal) {
      if (opts.signal.aborted) {
        onAbort();
        return;
      }
      opts.signal.addEventListener('abort', onAbort, { once: true });
    }

    const timer =
      opts.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            killProcessTree(child);
            if (!settled) {
              settled = true;
              cleanup();
              reject(new Error(`命令执行超时（超过 ${Math.round(opts.timeoutMs! / 1000)} 秒）`));
            }
          }, opts.timeoutMs)
        : null;

    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
      if (opts.onLine) {
        outBuf += chunk;
        const lines = outBuf.split(/\r?\n/);
        outBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) opts.onLine(line);
        }
      }
    });

    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
      if (opts.onStderrLine) {
        errBuf += chunk;
        const lines = errBuf.split(/\r?\n/);
        errBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.trim()) opts.onStderrLine(line);
        }
      }
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (opts.onLine && outBuf.trim()) opts.onLine(outBuf);
      if (opts.onStderrLine && errBuf.trim()) opts.onStderrLine(errBuf);
      if (!settled) {
        settled = true;
        cleanup();
        if (code === 0) {
          resolve({ stdout, stderr, exitCode: 0 });
        } else {
          const detail = (stderr || stdout).trim().slice(-600);
          reject(new Error(`执行退出码 ${code}${detail ? `：${detail}` : ''}`));
        }
      }
    });

    if (opts.input !== undefined && child.stdin) {
      child.stdin.write(opts.input, 'utf8');
      child.stdin.end();
    } else if (child.stdin) {
      child.stdin.end();
    }
  });
}
