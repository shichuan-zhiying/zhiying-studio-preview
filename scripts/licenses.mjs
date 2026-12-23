import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const entries = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
const notes = [
  '智影画布工作室 · 桌面端依赖许可',
  'Electron 及 Chromium 许可随运行时附带。导演台及内置资源请同时查看各自目录中的许可与声明。',
  '',
  '【非 npm 第三方组件与内置素材】',
  '本文件仅由 package-lock.json 生产依赖自动生成。导演台 vendored 组件（three.js MIT、',
  'gaussian-splats-3d MIT、qrcode-generator MIT、Mediabunny MPL-2.0、MediaPipe Apache-2.0、',
  'OpenStreetMap 园区数据 ODbL 1.0）、内置技能（MIT / Apache-2.0 / CC0-1.0）以及全部二进制',
  '素材的来源、许可与商用核验状态，统一见仓库根目录 ASSET-PROVENANCE.md；',
  'ODbL 署名：© OpenStreetMap contributors (https://www.openstreetmap.org/copyright)。',
  '',
];
for (const [dir, v] of Object.entries(entries)) {
  if (!dir || v.dev) continue;
  const full = path.join(root, dir);
  if (!fs.existsSync(path.join(full, 'package.json'))) continue;
  const pkg = JSON.parse(fs.readFileSync(path.join(full, 'package.json'), 'utf8'));
  const files = fs
    .readdirSync(full, { withFileTypes: true })
    .filter((e) => e.isFile() && /^(?:licen[cs]e|copying|notice)(?:$|[._-])/i.test(e.name));
  const content = files.map((f) => fs.readFileSync(path.join(full, f.name), 'utf8').trim());
  if (!content.length && pkg.name === 'react-compiler-runtime' && pkg.license === 'MIT') {
    content.push(
      fs
        .readFileSync(path.join(root, 'node_modules/react/LICENSE'), 'utf8')
        .replace(/^Copyright.*$/m, 'Copyright (c) Meta Platforms, Inc. and affiliates.')
    );
  }
  if (!content.length) throw Error('请补充依赖声明 ' + pkg.name);
  notes.push('='.repeat(64), pkg.name + ' ' + pkg.version + ' · ' + pkg.license, '', ...content, '');
}
fs.writeFileSync(path.join(root, 'resources/assets/THIRD-PARTY-NOTICES.txt'), notes.join('\n'));
