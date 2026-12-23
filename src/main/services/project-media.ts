import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { assertInsideDir, sanitizeSegmentName } from '@main/storage/atomic';
import type { SettingsService } from './settings-service';

export const mediaPattern =
  /\.(mp4|mov|m4v|webm|mkv|avi|mp3|wav|ogg|flac|opus|aac|m4a|png|webp|jpg|jpeg|gif|bmp|avif)$/i;
export class ProjectMedia {
  private streams = new Map<
    string,
    { tmp: string; file: string; size: number; written: number; rel: string; updated: number }
  >();
  constructor(private settings: SettingsService) {}
  async begin(name: string, fileName: string, size: number) {
    const dir = await this.projectDir(name);
    const ext = path.extname(fileName).toLowerCase();
    if (!mediaPattern.test(ext) || !Number.isSafeInteger(size) || size < 1 || size > 500 * 1024 * 1024)
      throw Error('请选择非空的本地图像、音频或视频文件，最大 500 MB。');
    for (const [id, s] of this.streams) if (s.updated < Date.now() - 600000) await this.abort(id);
    const id = randomUUID(),
      rel = '素材/画布导入/' + id + ext;
    const file = assertInsideDir(dir, path.join(dir, rel)),
      tmp = file + '.part';
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(tmp, '', { flag: 'wx' });
    this.streams.set(id, { tmp, file, size, written: 0, rel, updated: Date.now() });
    return id;
  }
  async write(id: string, bytes: Uint8Array) {
    const s = this.streams.get(id);
    if (
      !s ||
      !(bytes instanceof Uint8Array) ||
      !bytes.length ||
      bytes.length > 4 * 1024 * 1024 ||
      s.written + bytes.length > s.size
    )
      throw Error('导入中断，请重新选择素材。');
    await fs.appendFile(s.tmp, bytes);
    s.written += bytes.length;
    s.updated = Date.now();
    if (s.written < s.size) return null;
    await fs.rename(s.tmp, s.file);
    this.streams.delete(id);
    return { rel: s.rel, url: 'zy-media://local?path=' + encodeURIComponent(s.file) };
  }
  async abort(id: string) {
    const s = this.streams.get(id);
    if (s) {
      this.streams.delete(id);
      await fs.unlink(s.tmp).catch(() => {});
    }
    return true;
  }
  async projectDir(name: string) {
    const { projectsDir } = await this.settings.getSettings();
    const dir = assertInsideDir(projectsDir, path.join(projectsDir, sanitizeSegmentName(name)));
    await fs.access(path.join(dir, '.workbench'));
    return dir;
  }
  async local(name: string, rel: string) {
    const dir = await this.projectDir(name);
    if (!mediaPattern.test(rel)) throw Error('不是支持的媒体文件');
    const file = assertInsideDir(dir, path.resolve(dir, rel));
    assertInsideDir(await fs.realpath(dir), await fs.realpath(file));
    const stat = await fs.stat(file);
    if (!stat.isFile() || !stat.size) throw Error('未找到可用的媒体文件。');
    return { rel, url: 'zy-media://local?path=' + encodeURIComponent(file) };
  }
}
