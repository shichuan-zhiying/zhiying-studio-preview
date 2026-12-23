import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathExists } from '@main/storage/atomic';
import { runCliCommand } from '@main/ai/runner';
import type { CliAccountKind, LocalAccountStatus, QuotaGroup } from '@shared/types';

export async function resolveCliExecutable(kind: CliAccountKind): Promise<string | null> {
  const candidates: string[] = [];
  const appData = process.env.APPDATA || '';
  const localAppData = process.env.LOCALAPPDATA || '';
  const home = os.homedir();

  if (kind === 'agy') {
    if (localAppData) candidates.push(path.join(localAppData, 'agy', 'bin', 'agy.exe'));
    candidates.push(path.join(home, '.local', 'bin', 'agy.exe'));
  } else if (kind === 'gemini') {
    if (appData) candidates.push(path.join(appData, 'npm', 'gemini.cmd'));
    candidates.push(path.join(home, '.local', 'bin', 'gemini.exe'));
  } else if (kind === 'claude') {
    if (appData) candidates.push(path.join(appData, 'npm', 'claude.cmd'));
    candidates.push(path.join(home, '.local', 'bin', 'claude.exe'));
  } else if (kind === 'codex') {
    if (localAppData) candidates.push(path.join(localAppData, 'Programs','OpenAI','Codex','bin','codex.exe'));
    if(process.env.CODEX_INSTALL_DIR&&path.isAbsolute(process.env.CODEX_INSTALL_DIR))candidates.push(path.join(process.env.CODEX_INSTALL_DIR,'codex.exe'));
    if (appData) candidates.push(path.join(appData, 'npm', 'codex.cmd'));
    candidates.push(path.join(home, '.local', 'bin', 'codex.exe'));
  }

  if(kind==='agy'||kind==='codex'){
    if(localAppData) candidates.push(path.join(localAppData,'Microsoft','WinGet','Links',kind+'.exe'));
    for(const dir of (process.env.PATH||'').split(path.delimiter))if(path.isAbsolute(dir)) candidates.push(path.join(dir,kind+'.exe'));
  }
  for (const c of candidates) {
    if (await pathExists(c)) return c;
  }
  return null;
}

let cachedAgyQuota: { at: number; groups: QuotaGroup[] } | null = null;

export async function fetchAgyQuota(agyExe: string, force = false): Promise<QuotaGroup[]> {
  if (!force && cachedAgyQuota && Date.now() - cachedAgyQuota.at < 60_000) {
    return cachedAgyQuota.groups;
  }
  const { stdout } = await runCliCommand(agyExe, ['-p', '/usage', '--output-format', 'json'], {
    cwd: os.tmpdir(),
    timeoutMs: 25_000,
  });
  const jsonStart = stdout.indexOf('{');
  if (jsonStart < 0) return [];
  const parsed = JSON.parse(stdout.slice(jsonStart)) as {
    command?: {
      data?: {
        groups?: Array<{
          name?: string;
          description?: string;
          buckets?: Array<{ window?: string; remaining_fraction?: number; reset_time?: string }>;
        }>;
      };
    };
  };
  const groups: QuotaGroup[] = (parsed.command?.data?.groups ?? []).map((g) => ({
    name: g.name || 'Model Group',
    description: g.description,
    buckets: (g.buckets ?? []).map((b) => ({
      window: b.window === '5h' ? '5 小时窗口' : b.window === 'weekly' ? '本周窗口' : b.window || '',
      remaining: Math.max(0, Math.min(1, Number(b.remaining_fraction ?? 0))),
      resetTime: b.reset_time && !b.reset_time.startsWith('1970') ? b.reset_time : null,
    })),
  }));
  cachedAgyQuota = { at: Date.now(), groups };
  return groups;
}

export async function detectAllLocalAccounts(): Promise<LocalAccountStatus[]> {
  const home = os.homedir();
  const [agyPath, geminiPath, claudePath, codexPath] = await Promise.all([
    resolveCliExecutable('agy'),
    resolveCliExecutable('gemini'),
    resolveCliExecutable('claude'),
    resolveCliExecutable('codex'),
  ]);

  const results: LocalAccountStatus[] = [];

  // 1. Google Antigravity（支持 Gemini 4 系列 + Claude 订阅）
  if (agyPath) {
    let quotaGroups: QuotaGroup[] = [];
    let loggedIn = false;
    let detail = '已检测到本机 Google Antigravity 客户端';
    try {
      quotaGroups = await fetchAgyQuota(agyPath);
      loggedIn = quotaGroups.length > 0;
      const g = quotaGroups.find((x) => /gemini/i.test(x.name));
      const b5 = g?.buckets.find((b) => b.window.includes('5'));
      if (b5) {
        detail = `Google 订阅已登录 · Gemini 5小时剩余 ${Math.round(b5.remaining * 100)}%`;
      } else if (loggedIn) {
        detail = 'Google 订阅已登录并可用';
      }
    } catch {
      detail = '已安装但未完成登录或网络暂不可达';
    }
    results.push({
      kind: 'agy',
      label: 'Google 订阅 · Gemini / Antigravity',
      installed: true,
      executablePath: agyPath,
      loggedIn,
      detail,
      quotaGroups,
    });
  } else {
    results.push({
      kind: 'agy',
      label: 'Google 订阅 · Gemini / Antigravity',
      installed: false,
      loggedIn: false,
      detail: '未检测到本机 Antigravity 客户端',
    });
  }

  // 2. Gemini CLI（个人 OAuth）
  const geminiOauth = await pathExists(path.join(home, '.gemini', 'oauth_creds.json'));
  results.push({
    kind: 'gemini',
    label: 'Google Gemini CLI（个人 OAuth）',
    installed: Boolean(geminiPath),
    executablePath: geminiPath ?? undefined,
    loggedIn: Boolean(geminiPath && geminiOauth),
    detail: geminiPath
      ? geminiOauth
        ? '已检测到本机 Google OAuth 登录凭据（~/.gemini）'
        : '已安装 Gemini CLI，尚未检测到 OAuth 登录凭据'
      : '未安装 Gemini CLI',
  });

  // 3. Claude Code 账号
  const claudeCred =
    (await pathExists(path.join(home, '.claude', '.credentials.json'))) ||
    (await pathExists(path.join(home, '.claude.json')));
  results.push({
    kind: 'claude',
    label: 'Claude 订阅账号',
    installed: Boolean(claudePath),
    executablePath: claudePath ?? undefined,
    loggedIn: Boolean(claudePath && claudeCred),
    detail: claudePath
      ? claudeCred
        ? '已检测到本机 Claude 登录态'
        : '已安装 Claude CLI，需先完成登录'
      : '未安装 Claude CLI',
  });

  // 4. OpenAI / Codex 账号
  const codexAuth = await pathExists(path.join(home, '.codex', 'auth.json'));
  const codexExists = await fs
    .access(path.join(home, '.codex'))
    .then(() => true)
    .catch(() => false);
  results.push({
    kind: 'codex',
    label: 'OpenAI / Codex 账号',
    installed: Boolean(codexPath),
    executablePath: codexPath ?? undefined,
    loggedIn: Boolean(codexPath && (codexAuth || codexExists)),
    detail: codexPath
      ? codexAuth
        ? '已检测到本机 Codex 登录态（~/.codex/auth.json）'
        : '已安装 Codex CLI，需确认登录状态'
      : '未安装 Codex CLI',
  });

  return results;
}
