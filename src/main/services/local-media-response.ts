import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import { assertInsideDir } from '@main/storage/atomic';

const formats: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
};
export function requestedRange(range: string | null, size: number) {
  if (!range) return { start: 0, end: size - 1, partial: false };
  const m = range.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || end >= size) return null;
  return { start, end, partial: true };
}
// Chromium seeks to the end of many MP4s for metadata and to an in-point during playback.
export async function localMediaResponse(root: string, file: string, request: Request, devOrigin?: string) {
  const type = formats[path.extname(file).toLowerCase().slice(1)];
  if (!type || !['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 403 });
  const verified = assertInsideDir(await fs.realpath(root), await fs.realpath(assertInsideDir(root, file)));
  const stat = await fs.stat(verified);
  if (!stat.isFile() || !stat.size) return new Response(null, { status: 404 });
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': type,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const origin = request.headers.get('Origin');
  if (origin === 'file://' || origin === 'null' || (origin && origin === devOrigin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Expose-Headers', 'Content-Range');
  }
  const range = requestedRange(request.headers.get('Range'), stat.size);
  if (!range) {
    headers.set('Content-Range', 'bytes */' + stat.size);
    return new Response(null, { status: 416, headers });
  }
  const { start, end, partial } = range;
  headers.set('Content-Length', String(end - start + 1));
  if (partial) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size);
  const options = { status: partial ? 206 : 200, headers };
  if (request.method === 'HEAD') return new Response(null, options);
  const reader = createReadStream(verified, { start, end, highWaterMark: 64 * 1024, signal: request.signal });
  // Bound queued bytes when the renderer is paused on a video.
  const stream = Readable.toWeb(reader, { strategy: { highWaterMark: 4 } }) as ReadableStream<Uint8Array>;
  return new Response(stream, options);
}
