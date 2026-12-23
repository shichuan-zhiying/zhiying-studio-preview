import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const fileLocks = new Map<string, Promise<unknown>>();

/**
 * 按文件路径串行化异步操作，彻底避免高并发写盘交错导致的 JSON 截断或后写覆盖前写
 */
export function withFileLock<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = path.resolve(filePath).toLowerCase();
  const prev = fileLocks.get(key) ?? Promise.resolve();
  const next = prev.then(task, task);
  const cleanup = next.then(
    () => {
      if (fileLocks.get(key) === cleanup) fileLocks.delete(key);
    },
    () => {
      if (fileLocks.get(key) === cleanup) fileLocks.delete(key);
    }
  );
  fileLocks.set(key, cleanup);
  return next;
}

/**
 * 原子写盘：先写入同目录临时文件，再 rename 替换目标文件（Windows 兼容重试）
 */
export async function atomicWriteText(filePath: string, content: string): Promise<void> {
  return withFileLock(filePath, async () => {
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpName = `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    const tmpPath = path.join(dir, tmpName);
    await fs.writeFile(tmpPath, content, 'utf8');
    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await fs.rename(tmpPath, filePath);
        return;
      } catch (err) {
        lastErr = err;
        await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
      }
    }
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw lastErr;
  });
}

export async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const payload = JSON.stringify(data, null, 2) + '\n';
  await atomicWriteText(filePath, payload);
}

export async function readJsonSafe<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * 严格的跨平台路径边界校验（修复 Windows 大小写差异导致的误判与目录穿越风险）
 */
export function assertInsideDir(parentDir: string, candidatePath: string): string {
  const resolvedParent = path.resolve(parentDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const normParent = process.platform === 'win32' ? resolvedParent.toLowerCase() : resolvedParent;
  const normCandidate = process.platform === 'win32' ? resolvedCandidate.toLowerCase() : resolvedCandidate;

  if (normCandidate === normParent) {
    return resolvedCandidate;
  }
  const prefix = normParent.endsWith(path.sep) ? normParent : normParent + path.sep;
  if (!normCandidate.startsWith(prefix)) {
    throw new Error(`非法路径访问：目标路径越界 (${candidatePath})`);
  }
  return resolvedCandidate;
}

/**
 * 清理并校验安全的单段文件夹/项目名称（防止 ../ 穿越、Windows 保留字和非法字符）
 */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export function sanitizeSegmentName(raw: string, label = '名称'): string {
  const name = raw.trim();
  if (!name) throw new Error(`${label}不能为空`);
  if (name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
    throw new Error(`${label}不能包含路径分隔符或相对路径`);
  }
  if (/[<>:"|?*\x00-\x1f]/.test(name)) {
    throw new Error(`${label}包含系统非法字符 (< > : " | ? *)`);
  }
  if (name.endsWith('.') || name.endsWith(' ')) {
    throw new Error(`${label}不能以点号或空格结尾`);
  }
  if (WINDOWS_RESERVED.test(name)) {
    throw new Error(`${label}不能使用 Windows 系统保留名称`);
  }
  if (name.length > 80) {
    throw new Error(`${label}长度不能超过 80 个字符`);
  }
  return name;
}

/**
 * 按天轮转的轻量日志器，避免日志文件无限膨胀
 */
export class RotatingLogger {
  private readonly logsDir: string;
  private readonly maxBytes: number;

  constructor(logsDir: string, maxBytes = 5 * 1024 * 1024) {
    this.logsDir = logsDir;
    this.maxBytes = maxBytes;
  }

  async log(level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string, extra?: unknown): Promise<void> {
    try {
      await fs.mkdir(this.logsDir, { recursive: true });
      const day = new Date().toISOString().slice(0, 10);
      const file = path.join(this.logsDir, `${day}.log`);
      try {
        const st = await fs.stat(file);
        if (st.size > this.maxBytes) {
          const rotated = path.join(this.logsDir, `${day}.${Date.now()}.bak.log`);
          await fs.rename(file, rotated).catch(() => {});
        }
      } catch {
        // 文件尚不存在
      }
      const line = JSON.stringify({
        ts: new Date().toISOString(),
        level,
        scope,
        message,
        ...(extra !== undefined ? { extra } : {}),
      });
      await fs.appendFile(file, line + '\n', 'utf8');
    } catch {
      // 日志写盘失败不影响主流程
    }
  }
}
