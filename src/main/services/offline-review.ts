import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { atomicWriteText } from '@main/storage/atomic';
import { describeReel, type ReviewSetup } from '@shared/review';

const embedMax = 32 * 1024 * 1024;
export async function createReviewFile(assets: string, work: string, setup: ReviewSetup, limit = embedMax) {
  const input = path.join(work, '粗剪.mp4');
  const [reel, template, video] = await Promise.all([
    describeReel(setup),
    fs.readFile(path.join(assets, 'review.html'), 'utf8'),
    fs.stat(input),
  ]);
  if (!template.includes('__ZY_REEL__') || !video.isFile() || !video.size || !reel.shots.length)
    throw Error('请检查样片和审片模板。');
  const embedded = video.size <= limit;
  const data = {
    ...reel,
    token: randomUUID().replace(/-/g, ''),
    project: setup.project,
    video: embedded ? 'data:video/mp4;base64,' + (await fs.readFile(input, 'base64')) : './粗剪.mp4',
  };
  const safe = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  await atomicWriteText(
    path.join(work, '审片单.html'),
    template.replace('__ZY_REEL__', () => safe)
  );
  return embedded;
}
