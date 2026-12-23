// Keep the previous cut available until a complete video is on disk.
// All provider downloads are GET requests, without the service's API key.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const maxBytes = 2 * 1024 ** 3;
const invalid = '下载的文件不是完整的 MP4 视频，已保留原片。';
const fail = () => {
  throw new Error(invalid);
};
const allowedRel = /^视频[\\/][^<>:"/\\|?*\x00-\x1f]+\.mp4$/i;

export function videoFile(dir, rel) {
  if (typeof rel !== 'string' || !allowedRel.test(rel)) throw Error('视频保存位置无效，请先核对项目文件。');
  return path.join(dir, rel.replace(/\\/g, '/'));
}

// Inspect ISO BMFF box extents and at least one video track. This is a
// container check. Decode/frame validation is done during delivery preflight.
export async function verifyMp4(file) {
  const input = await fs.open(file, 'r');
  try {
    const { size } = await input.stat();
    if (!size || size > maxBytes) fail();
    const header = Buffer.alloc(16);
    let boxes = 0,
      ftyp = false,
      video = false,
      bytes = 0;
    async function scan(start, end, parent) {
      for (let offset = start; offset < end;) {
        const length = Math.min(16, end - offset);
        if (length < 8 || ++boxes > 50000) fail();
        if ((await input.read(header, 0, length, offset)).bytesRead !== length) fail();
        const name = header.toString('ascii', 4, 8);
        let boxSize = header.readUInt32BE(0);
        const head = boxSize === 1 ? 16 : 8;
        if (!boxSize) boxSize = end - offset;
        else if (boxSize === 1) {
          if (length < 16) fail();
          boxSize = Number(header.readBigUInt64BE(8));
        }
        if (boxSize < head || boxSize > end - offset) fail();
        const data = offset + head;
        if (!parent && name === 'ftyp' && boxSize - head >= 8) ftyp = true;
        if (!parent && name === 'mdat') bytes += boxSize - head;
        if (
          (!parent && name === 'moov') ||
          (parent === 'moov' && name === 'trak') ||
          (parent === 'trak' && name === 'mdia')
        ) {
          await scan(data, offset + boxSize, name);
        } else if (parent === 'mdia' && name === 'hdlr' && boxSize - head >= 12) {
          if ((await input.read(header, 0, 4, data + 8)).bytesRead !== 4) fail();
          if (header.toString('ascii', 0, 4) === 'vide') video = true;
        }
        offset += boxSize;
      }
    }
    await scan(0, size, '');
    if (!ftyp || !video || !bytes) fail();
  } finally {
    await input.close();
  }
}

async function writeStream(response, tmp) {
  if (!response.ok || !response.body) throw Error('暂时无法下载视频，请稍后取回。');
  const type = response.headers.get('content-type') || '';
  const length = Number(response.headers.get('content-length'));
  if (/^text\/|json|xml|html/i.test(type) || length > maxBytes) {
    await response.body.cancel().catch(() => {});
    if (length > maxBytes) throw Error('视频超过 2 GB，请从服务商下载后手动导入。');
    fail();
  }
  let total = 0;
  const out = await fs.open(tmp, 'wx');
  try {
    for await (const chunk of response.body) {
      total += chunk.byteLength;
      if (total > maxBytes) throw Error('视频超过 2 GB，请从服务商下载后手动导入。');
      await out.writeFile(chunk);
    }
    if (length > 0 && !response.headers.get('content-encoding') && length !== total) fail();
    await out.sync();
  } finally {
    await out.close();
  }
}
async function backup(file) {
  const dest = path.join(path.dirname(file), '历史视频');
  try {
    await fs.access(file);
  } catch (e) {
    if (e.code === 'ENOENT') return;
    throw e;
  }
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
  const name = path.parse(file).name + '_' + stamp + '_' + randomUUID().slice(0, 8) + '.mp4';
  await fs.mkdir(dest, { recursive: true });
  // Copy instead of move. A failed rename must not make the live file disappear.
  await fs.copyFile(file, path.join(dest, name), fs.constants.COPYFILE_EXCL);
}
export async function storeMovie(dir, rel, url) {
  const file = videoFile(dir, rel);
  const tmp = file + '.' + randomUUID() + '.part';
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(240000) });
    await writeStream(response, tmp);
    await verifyMp4(tmp);
    await backup(file);
    await fs.rename(tmp, file);
  } catch (e) {
    if (e?.code === 'ENOSPC') throw Error('磁盘空间不足，请腾出空间后取回原任务。');
    if (['EPERM', 'EBUSY', 'EACCES'].includes(e?.code))
      throw Error('请关闭占用文件的程序，并确认可以写入项目文件夹。');
    if (e?.message === invalid || e?.message?.startsWith('视频超过 2 GB')) throw e;
    throw Error('视频暂未保存，请检查网络和磁盘空间。');
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}
export async function storeLastFrame(dir, rel, url) {
  const file = videoFile(dir, rel);
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok || !response.body) throw Error('尾帧暂不可用。');
  let size = 0;
  const chunks = [];
  for await (const part of response.body) {
    size += part.byteLength;
    if (size > 24 * 1024 ** 2) throw Error('尾帧过大。');
    chunks.push(part);
  }
  const data = Buffer.concat(chunks);
  const extension =
    data.length > 8 && data.readUInt32BE(0) === 0x89504e47
      ? 'png'
      : data.length > 4 && data.readUInt16BE(0) === 0xffd8
        ? 'jpg'
        : data.length > 12 && data.toString('ascii', 8, 12) === 'WEBP'
          ? 'webp'
          : '';
  if (!extension) throw Error('未收到有效尾帧。');
  const name = file.replace(/\.mp4$/i, '_尾帧.' + extension);
  const tmp = name + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, data, { flag: 'wx' });
    await fs.rename(tmp, name);
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
  return path.relative(dir, name).replace(/\\/g, '/');
}
