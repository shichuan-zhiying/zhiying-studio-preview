import fs from 'node:fs/promises';
import { atomicWriteText } from '@main/storage/atomic';

export interface SafeStorageLike {
  isAsyncEncryptionAvailable?(): Promise<boolean>;
  encryptStringAsync?(plain: string): Promise<Buffer>;
  decryptStringAsync?(encrypted: Buffer): Promise<{ result: string; shouldReEncrypt: boolean }>;
  isEncryptionAvailable?(): boolean;
  encryptString?(plain: string): Buffer;
  decryptString?(encrypted: Buffer): string;
}

interface StoredVaultEnvelope {
  version: number;
  mode: 'dpapi_safeStorage' | 'plain_fallback' | 'safeStorage_async';
  payload: string;
}

export class CredentialVault {
  private cache?: Record<string, string>;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly safeStorage?: SafeStorageLike
  ) {}

  async isSystemEncrypted() {
    try {
      if (this.safeStorage?.isAsyncEncryptionAvailable)
        return await this.safeStorage.isAsyncEncryptionAvailable();
      return Boolean(this.safeStorage?.isEncryptionAvailable?.());
    } catch {
      return false;
    }
  }
  private async loadAll(): Promise<Record<string, string>> {
    if (this.cache) return this.cache;
    try {
      const data = await fs.readFile(this.filePath, 'utf8');
      const envelope: StoredVaultEnvelope = JSON.parse(data);
      let plain = '';
      const buf = Buffer.from(envelope.payload, 'base64');
      if (envelope.mode === 'safeStorage_async' && this.safeStorage?.decryptStringAsync) {
        plain = (await this.safeStorage.decryptStringAsync(buf)).result;
      } else if (envelope.mode === 'dpapi_safeStorage' && this.safeStorage?.decryptString) {
        plain = this.safeStorage.decryptString(buf);
      } else if (envelope.mode === 'plain_fallback') {
        // Compatibility with the former preview format. Never write this format.
        plain = buf.toString('utf8');
      }
      const value = JSON.parse(plain) as Record<string, string>;
      if (
        !value ||
        Array.isArray(value) ||
        typeof value !== 'object' ||
        !Object.values(value).every((v) => typeof v === 'string')
      )
        throw Error();
      this.cache = value;
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw Error('无法打开本机密钥库。请使用保存时的 Windows 用户登录，原文件保持不变。');
    }
  }
  private async persistAll(records: Record<string, string>) {
    if (!Object.keys(records).length) {
      await fs.rm(this.filePath, { force: true });
      this.cache = {};
      return;
    }
    const store = this.safeStorage;
    if (!store || !(await this.isSystemEncrypted()))
      throw Error('本机凭据保护不可用，密钥未保存。可改用官方账号登录。');
    const text = JSON.stringify(records);
    const binary = store.encryptStringAsync
      ? await store.encryptStringAsync(text)
      : store.encryptString?.(text);
    if (!binary) throw Error('本机凭据保护不可用，密钥未保存。');
    const envelope: StoredVaultEnvelope = {
      version: 1,
      mode: store.encryptStringAsync ? 'safeStorage_async' : 'dpapi_safeStorage',
      payload: binary.toString('base64'),
    };
    await atomicWriteText(this.filePath, JSON.stringify(envelope) + '\n');
    this.cache = { ...records };
  }
  private queue(fn: () => Promise<void>) {
    const save = this.writing.then(fn);
    this.writing = save.catch(() => {});
    return save;
  }
  async getSecret(key: string) {
    await this.writing;
    const all = await this.loadAll();
    return Object.hasOwn(all, key) && all[key].trim() ? all[key] : undefined;
  }
  async hasSecret(key: string) {
    return !!(await this.getSecret(key));
  }
  setSecret(key: string, value: string) {
    return this.queue(async () => {
      const all = { ...(await this.loadAll()) };
      const text = value.trim();
      if (text) all[key] = text;
      else delete all[key];
      await this.persistAll(all);
    });
  }
  deleteSecret(key: string) {
    return this.setSecret(key, '');
  }
  clearAll() {
    return this.queue(() => this.persistAll({}));
  }
}
