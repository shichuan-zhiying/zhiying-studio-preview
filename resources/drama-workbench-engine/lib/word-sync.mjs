import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { docByKey, FINAL_DIR } from './layout.mjs';
import { mdToDocx } from './docx.mjs';

// The standalone engine defaults to enabled. The embedded host supplies a live
// reader for one boolean only, without duplicating a desktop preference on disk.
let preference = () => true;
export function bindAutoSyncDocx(read) {
  preference = typeof read === 'function' ? read : () => true;
}
export async function autoSyncDocxEnabled() {
  try {
    return (await preference()) !== false;
  } catch {
    return false;
  } // A settings read failure must not replace a user's Word file.
}

const missing = (error) => {
  if (error.code !== 'ENOENT') throw error;
  return null;
};
const locked = (error) => ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
async function localMarkdown(dir, rel) {
  if (typeof rel !== 'string' || !/\.md$/i.test(rel) || path.isAbsolute(rel)) return;
  const root = path.resolve(dir);
  const file = path.resolve(root, rel);
  if (!file.startsWith(root + path.sep)) return;
  const stat = await fs.lstat(file).catch(missing);
  if (!stat?.isFile()) return;
  const [realRoot, realFile] = await Promise.all([fs.realpath(root), fs.realpath(file)]);
  if (!realFile.startsWith(realRoot + path.sep)) return;
  return { file, stat };
}

/** Called on view refresh (onlyNewer), explicit Markdown save and generated reports. */
export async function automaticWord(dir, rel, onlyNewer = false) {
  // The caller checks the preference once per overview before scanning any files.
  if (!onlyNewer && !(await autoSyncDocxEnabled())) return true;
  const source = await localMarkdown(dir, rel);
  if (!source || (onlyNewer && !source.stat.size)) return true;
  const { file, stat } = source;
  const out = file.replace(/\.md$/i, '.docx');
  const previous = await fs.lstat(out).catch(missing);
  if (previous && !previous.isFile()) return false;
  if (onlyNewer && previous && previous.mtimeMs >= stat.mtimeMs) return true;
  const temp = path.join(path.dirname(out), '.word-' + randomUUID() + '.tmp');
  try {
    const text = await fs.readFile(file, 'utf8');
    const bytes = await mdToDocx(text, path.dirname(file), dir);
    await fs.writeFile(temp, bytes, { flag: 'wx' });
    // The user may disable sync or edit again while a large report is converting.
    if ((await fs.readFile(file, 'utf8')) !== text || !(await autoSyncDocxEnabled())) return true;
    await fs.rename(temp, out);
    return true;
  } catch (error) {
    if (locked(error)) return false;
    throw error;
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}

/** User-initiated export never overwrites the synced file or an earlier export. */
export async function exportSavedWord(dir, key, expectedBase) {
  const doc = docByKey(key);
  if (!doc) throw Error('未知文档。');
  const source = await localMarkdown(dir, doc.file);
  if (!source) throw Error('请先保存文档正文。');
  const text = await fs.readFile(source.file, 'utf8');
  if (!text.trim()) throw Error('文档还是空的，请先保存内容。');
  const revision = createHash('sha256').update(text).digest('hex');
  if (revision !== expectedBase) throw Error('正文已更新，请重新打开这份文档后再导出。');
  const bytes = await mdToDocx(text, path.dirname(source.file), dir);
  const folder = path.join(dir, FINAL_DIR);
  await fs.mkdir(folder, { recursive: true });
  if (!(await fs.lstat(folder)).isDirectory()) throw Error('请检查项目中的最终文档文件夹，不支持目录链接。');
  const title = path.basename(doc.file).replace(/\.md$/i, '');
  for (let i = 1; ; i++) {
    const name = title + (i === 1 ? '' : '_' + i) + '.docx';
    const file = path.join(folder, name);
    let handle;
    try {
      handle = await fs.open(file, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }
    try {
      await handle.writeFile(bytes);
      await handle.close();
      return { name, rel: FINAL_DIR + '/' + name };
    } catch (error) {
      await handle.close().catch(() => {});
      await fs.unlink(file).catch(() => {});
      throw error;
    }
  }
}
