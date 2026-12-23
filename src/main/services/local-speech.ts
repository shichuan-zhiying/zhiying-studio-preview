import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { runCliCommand } from '@main/ai/runner';
import type { Voice, VoiceRequest, WorkshopFile } from '@shared/desk-tools';
import type { ProjectMedia } from './project-media';
import { probeSource } from './local-edit';

// Text, voice name and destination are data. No part of those is interpolated into code.
const preamble = [
  "$ErrorActionPreference='Stop'",
  '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
  'Add-Type -AssemblyName System.Speech',
  '$s=New-Object System.Speech.Synthesis.SpeechSynthesizer',
].join(';');
const list = [
  '$a=@($s.GetInstalledVoices() | Where-Object {$_.Enabled} | ForEach-Object { $v=$_.VoiceInfo; [PSCustomObject]@{ name=$v.Name; culture=$v.Culture.Name; gender=$v.Gender.ToString() } })',
  'ConvertTo-Json -InputObject $a -Compress',
].join(';');
const speak = [
  '$data=[Console]::In.ReadToEnd()',
  '$json=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($data)) | ConvertFrom-Json',
  '$s.SelectVoice([string]$json.voice)',
  '$s.Rate=[int]$json.rate',
  '$s.SetOutputToWaveFile([string]$json.file)',
  '$s.Speak([string]$json.text)',
  '$s.SetOutputToNull()',
].join(';');
async function execute(cwd: string, command: string, input?: string, signal?: AbortSignal) {
  if (process.platform !== 'win32' || !process.env.SystemRoot) throw Error('仅 Windows 支持系统语音。');
  const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return (
    await runCliCommand(
      exe,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        preamble + ';try{' + command + '}finally{$s.Dispose()}',
      ],
      {
        input,
        cwd,
        signal,
        timeoutMs: input ? 100000 : 15000,
      }
    )
  ).stdout.trim();
}
let cache: Voice[] | undefined;
export async function listVoices(refresh = false): Promise<Voice[]> {
  if (!refresh && cache?.length) return cache;
  try {
    const v = JSON.parse(await execute(process.env.SystemRoot || '', list));
    if (!Array.isArray(v)) return [];
    cache = v.filter((item) => typeof item.name === 'string' && typeof item.culture === 'string');
    return cache;
  } catch {
    return [];
  }
}
export async function localSpeech(
  media: ProjectMedia,
  request: VoiceRequest,
  signal?: AbortSignal
): Promise<WorkshopFile> {
  const { project, voice, text, rate } = request;
  if (typeof text !== 'string' || !text.trim() || text.length > 2000)
    throw Error('请输入 1 到 2000 字的台词。长段落可以分段生成。');
  if (!Number.isInteger(rate) || rate < -6 || rate > 6) throw Error('语速应在 -6 到 6 之间。');
  if (!(await listVoices()).some((v) => v.name === voice))
    throw Error('系统里没有这个声音，请选择已安装的声音。');
  const dir = await media.projectDir(project);
  const rel = '素材/本机试音/' + randomUUID() + '.wav',
    file = path.join(dir, rel);
  const temp = file + '.part';
  await fs.mkdir(path.dirname(file), { recursive: true });
  const input = Buffer.from(JSON.stringify({ file: temp, text, rate, voice }), 'utf8').toString('base64');
  try {
    await execute(path.dirname(file), speak, input, signal);
    if ((await fs.stat(temp)).size <= 44) throw Error('empty');
    await fs.rename(temp, file);
  } catch {
    throw Error(
      signal?.aborted ? '本机试音已停止。' : '未能生成试音。请确认 Windows 已安装相应语言的语音包。'
    );
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
  const probe = await probeSource(file).catch(() => null);
  return {
    ...(await media.local(project, rel)),
    kind: 'audio',
    label: '本机试音',
    duration: probe?.duration || undefined,
  };
}
