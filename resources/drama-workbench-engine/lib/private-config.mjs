// Only the desktop main process can access the operating system's encrypted store.
// A built-in CLI selection without an API key can be saved even when the store is unavailable.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import { atomicDocument } from './document-desk.mjs';

const require = createRequire(import.meta.url);
const osStore = () => (process.versions.electron ? require('electron').safeStorage : null);
const format = 'zhiying-safeStorage-1';
const hasPrivateFields = (data) =>
  Boolean(data?.openaiApiKey || data?.arkApiKey || data?.providers?.some((p) => p.apiKey));
const locked = new Set();
const saves = new Map();
export async function readConfig(file, storage = osStore()) {
  try {
    const raw = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
    if (raw?.format !== format) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error();
      if (hasPrivateFields(raw) && storage) await writeConfig(file, raw, storage);
      return raw;
    }
    if (!storage?.decryptStringAsync) throw Error();
    const record = await storage.decryptStringAsync(Buffer.from(raw.payload, 'base64'));
    const value = JSON.parse(record.result);
    if (record.shouldReEncrypt) await writeConfig(file, value, storage);
    return value;
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    locked.add(file);
    throw Error('无法打开这一组本机设置，原文件已保留。请使用保存时的系统账号重启工作台。');
  }
}
export async function writeConfig(file, data, storage = osStore()) {
  if (locked.has(file)) throw Error('此设置文件无法读取，已停止覆盖。请使用保存时的系统账号重新打开。');
  const sensitive = hasPrivateFields(data);
  const serialized = JSON.stringify(data);
  const task = (saves.get(file) || Promise.resolve())
    .catch(() => {})
    .then(async () => {
      if (!sensitive) {
        await atomicDocument(file, serialized);
        return;
      }
      if (!storage?.encryptStringAsync || !(await storage.isAsyncEncryptionAvailable()))
        throw Error('本机凭据保护不可用，密钥未保存。可改用官方账号登录。');
      const cipher = await storage.encryptStringAsync(serialized);
      await atomicDocument(file, JSON.stringify({ format, payload: cipher.toString('base64') }));
    });
  saves.set(file, task);
  try {
    await task;
  } finally {
    if (saves.get(file) === task) saves.delete(file);
  }
}

export function verifyDestination(previous, target, providedKey) {
  const url = (value) =>
    String(value || '')
      .trim()
      .replace(/\/+$/, '');
  if (!String(providedKey || '').trim() && url(previous) !== url(target))
    throw Error('服务地址已改变。请重新填写该地址对应的密钥。');
}

export function editMediaConfig(previous, kind, key, base, remove = false) {
  const saved = { ...previous };
  const keyField = kind === 'ark' ? 'arkApiKey' : 'openaiApiKey';
  const urlField = kind === 'ark' ? 'arkBaseUrl' : 'openaiBaseUrl';
  if (remove) {
    delete saved[keyField];
    delete saved[urlField];
    return saved;
  }
  if (key) saved[keyField] = key;
  if (base) saved[urlField] = base;
  else delete saved[urlField];
  return saved;
}
