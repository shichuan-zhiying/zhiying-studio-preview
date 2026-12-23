import { afterEach, beforeEach, expect, test } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { requestedRange, localMediaResponse } from '@main/services/local-media-response';
import { waveformPeaks } from '@renderer/components/useWaveform';

let dir: string, file: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'studio preview '));
  file = path.join(dir, '测试音轨.wav');
  await fs.writeFile(file, Buffer.from([...Array(128).keys()]));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));
const req = (range?: string, method = 'GET') =>
  new Request('zy-media://local', {
    method,
    headers: { ...(range ? { Range: range } : {}), Origin: 'file://' },
  });
test('预览支持完整、尾部、从指定字节起与限长读取', async () => {
  expect(requestedRange(null, 128)).toEqual({ start: 0, end: 127, partial: false });
  expect(requestedRange('bytes=-17', 128)).toMatchObject({ start: 111, end: 127 });
  expect(requestedRange('bytes=8-', 128)).toMatchObject({ start: 8, end: 127 });
  expect(requestedRange('bytes=117-200', 128)).toMatchObject({ start: 117, end: 127 });
  const res = await localMediaResponse(dir, file, req('bytes=4-19'));
  expect(res.status).toBe(206);
  expect(res.headers.get('Content-Range')).toBe('bytes 4-19/128');
  expect(res.headers.get('content-length')).toBe('16');
  expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual(
    [...Array(16).keys()].map((i) => i + 4)
  );
});
test('探测素材信息和越界请求不会读取整段文件', async () => {
  for (const range of ['bytes=128-', 'bytes=78-12', 'bytes=-0']) {
    const res = await localMediaResponse(dir, file, req(range));
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */128');
    expect(res.body).toBeNull();
  }
  const info = await localMediaResponse(dir, file, req(undefined, 'HEAD'));
  expect(info.headers.get('content-type')).toBe('audio/wav');
  expect(info.headers.get('content-length')).toBe('128');
  expect(info.body).toBeNull();
});
test('纯静音与朗读的波形要反映各段实际峰值', () => {
  expect(new Set(waveformPeaks(new Float32Array(100)))).toEqual(new Set([0]));
  expect(waveformPeaks(new Float32Array([0, 0, -0.25, 0.2, 0, 0, 1, 0.8]), 4)).toEqual([0, 50, 0, 100]);
});
