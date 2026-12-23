import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// Electron 45 fetches its binary on first use. The desktop test and NSIS
// packager read dist directly, so a fresh npm ci must resolve Electron first.
if (process.platform === 'win32' && process.arch === 'x64') {
  const dist = path.join(root, 'node_modules/electron/dist/electron.exe');
  if (!existsSync(dist)) {
    try {
      createRequire(import.meta.url)('electron');
    } catch (cause) {
      throw new Error('无法准备 Electron。请确认已运行 npm.cmd ci，并检查发行包下载或本地缓存。', { cause });
    }
    if (!existsSync(dist)) {
      throw new Error('未找到 Windows x64 的 Electron，请检查 Electron 安装目录和平台设置。');
    }
  }
}

await Promise.all([
  build({
    entryPoints: [path.join(root, 'src/main/index.ts')],
    outfile: path.join(root, 'dist-electron/main/index.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: false,
  }),
  build({
    entryPoints: [path.join(root, 'src/preload/index.ts')],
    outfile: path.join(root, 'dist-electron/preload/index.cjs'),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    sourcemap: false,
  }),
]);

console.log('[build-electron] main & preload compiled successfully.');
