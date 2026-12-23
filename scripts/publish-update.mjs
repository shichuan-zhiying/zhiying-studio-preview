import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : '';
}
const hasFlag = (flag) => args.includes(flag);

function isSubOrSame(parent, target) {
  const rel = path.relative(path.resolve(parent), path.resolve(target));
  return !rel || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (c) => hash.update(c));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function listSkillFiles(baseDir, cur = baseDir) {
  const out = [];
  const entries = await fs.readdir(cur, { withFileTypes: true });
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(cur, e.name);
    if (e.isDirectory()) {
      out.push(...(await listSkillFiles(baseDir, full)));
    } else if (e.isFile()) {
      out.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

function parseMeta(raw, fallback) {
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const verMatch = fm?.[1]?.match(/^version:\s*["']?([^"'\r\n]+)["']?/m);
  const h1Match = raw.match(/^#\s+(.+)$/m);
  return {
    title: h1Match ? h1Match[1].trim() : fallback,
    version: verMatch ? verMatch[1].trim() : '1.0.0',
  };
}

const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const outDir = path.resolve(getArg('--out') || path.join(root, 'release', 'update-channel'));
const skillsOnly = hasFlag('--skills-only');
const withSource = hasFlag('--with-source');
const sourceOnly = hasFlag('--source-only');
const notesRaw = getArg('--notes');
const notes = notesRaw ? notesRaw.split(/[；;|]+/).map((s) => s.trim()).filter(Boolean) : [];

// 打包干净源码（排除 node_modules、release、dist-*、密钥与个人缓存）
const SKIP_DIR_NAMES = new Set(['node_modules', 'release', 'dist-electron', 'dist-renderer', '.git', '.history', 'coverage', '.vite']);
const SKIP_FILE_PATTERNS = [
  /\.log$/i,
  /^\.DS_Store$/i,
  /^Thumbs\.db$/i,
  /^\.env($|\.)/i,
  /^credentials\.enc$/i,
  /^secrets\.json$/i,
  /^providers\.json$/i,
  /^settings\.json$/i,
  /^update-state\.json$/i,
  /\.(pem|key|p12|pfx|tmp)$/i,
];

async function copyCleanSource(srcDir, dstDir) {
  await fs.mkdir(dstDir, { recursive: true });
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const e of entries) {
    if (e.isDirectory() && SKIP_DIR_NAMES.has(e.name)) continue;
    if (e.isFile() && SKIP_FILE_PATTERNS.some((re) => re.test(e.name))) continue;
    const s = path.join(srcDir, e.name);
    const d = path.join(dstDir, e.name);
    if (e.isDirectory()) await copyCleanSource(s, d);
    else if (e.isFile()) await fs.copyFile(s, d);
  }
}

async function packCleanSourceZip(targetDir, version) {
  const stageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zy-src-pack-'));
  const folderName = `zhiying-studio-${version}-source`;
  const stageDir = path.join(stageRoot, folderName);
  const zipName = `Zhiying-Studio-${version}-source.zip`;
  const zipPath = path.join(targetDir, zipName);
  try {
    await copyCleanSource(root, stageDir);
    await fs.rm(zipPath, { force: true }).catch(() => {});
    if (process.platform === 'win32') {
      const psScript = `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stageDir.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $true, [System.Text.UTF8Encoding]::new($false))`;
      execFileSync('powershell.exe', ['-NoProfile', '-Command', psScript], { stdio: 'inherit' });
    } else {
      execFileSync('zip', ['-r', '-q', zipPath, folderName], { cwd: stageRoot, stdio: 'inherit' });
    }
    const stat = await fs.stat(zipPath);
    const sha256 = await sha256File(zipPath);
    await fs.writeFile(
      path.join(targetDir, 'source-latest.json'),
      JSON.stringify({ schemaVersion: 1, version, publishedAt: new Date().toISOString(), file: zipName, size: stat.size, sha256 }, null, 2),
      'utf8'
    );
    console.log(`已生成干净源码包：${zipPath} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
  } finally {
    await fs.rm(stageRoot, { recursive: true, force: true }).catch(() => {});
  }
}

// 安全护栏：严禁输出到用户的项目目录
const docsProjects = path.join(os.homedir(), 'Documents', '智影画布工作室 0.2 预览版');
if (isSubOrSame(docsProjects, outDir) || isSubOrSame(outDir, docsProjects)) {
  throw new Error(`禁止将更新频道输出到项目目录：${outDir}`);
}

await fs.mkdir(outDir, { recursive: true });

// 1. 仅打包开发者显式指定的 Skill 白名单（默认不打包任何 Skill）
let skillNames = [];
const cliSkills = getArg('--skills');
if (cliSkills) {
  skillNames = cliSkills.split(',').map((s) => s.trim()).filter(Boolean);
} else {
  const wlPath = path.join(root, 'release-skills.json');
  const wl = JSON.parse(await fs.readFile(wlPath, 'utf8').catch(() => '{"skills":[]}'));
  skillNames = Array.isArray(wl.skills)
    ? wl.skills.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
}
skillNames = Array.from(new Set(skillNames));

const skillsSrcRoot = path.join(root, 'resources', 'skills-builtin');
const skillsManifestEntries = [];
if (skillNames.length > 0) {
  const outSkillsRoot = path.join(outDir, 'skills');
  await fs.rm(outSkillsRoot, { recursive: true, force: true });
  await fs.mkdir(outSkillsRoot, { recursive: true });
  for (const name of skillNames) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,60}$/.test(name)) {
      throw new Error(`非法的 Skill 目录名：${name}`);
    }
    const srcDir = path.join(skillsSrcRoot, name);
    const mdPath = path.join(srcDir, 'SKILL.md');
    const mdText = await fs.readFile(mdPath, 'utf8').catch(() => {
      throw new Error(`在 resources/skills-builtin 中找不到指定的 Skill：${name}`);
    });
    const relFiles = await listSkillFiles(srcDir);
    const dstDir = path.join(outSkillsRoot, name);
    const fileEntries = [];
    for (const rel of relFiles) {
      const s = path.join(srcDir, rel);
      const d = path.join(dstDir, rel);
      await fs.mkdir(path.dirname(d), { recursive: true });
      await fs.copyFile(s, d);
      const stat = await fs.stat(d);
      fileEntries.push({
        relPath: rel,
        sha256: await sha256File(d),
        size: stat.size,
      });
    }
    const meta = parseMeta(mdText, name);
    const combinedHash = crypto
      .createHash('sha256')
      .update(fileEntries.map((f) => `${f.relPath}:${f.sha256}`).sort().join('\n'))
      .digest('hex');
    skillsManifestEntries.push({
      name,
      title: meta.title,
      version: meta.version,
      sha256: combinedHash,
      notes: getArg('--skill-notes') || `开发者指定发布（v${pkg.version}）`,
      files: fileEntries,
    });
  }
}

if (!sourceOnly) {
  await fs.writeFile(
    path.join(outDir, 'skills-manifest.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        publishedAt: new Date().toISOString(),
        skills: skillsManifestEntries,
      },
      null,
      2
    ),
    'utf8'
  );
}

// 2. 生成软件本体更新清单并复制安装包（除非 --skills-only / --source-only）
if (!skillsOnly && !sourceOnly) {
  const installerArg = getArg('--installer');
  const installerName = path.basename(installerArg || pkg.build?.artifactName || `Zhiying-Studio-${pkg.version}-Setup.exe`);
  const installerSrc = installerArg
    ? path.resolve(installerArg)
    : path.join(root, 'release', installerName);
  const stat = await fs.stat(installerSrc).catch(() => {
    throw new Error(`找不到安装包：${installerSrc}。请先运行 npm run dist:win`);
  });
  const installerDst = path.join(outDir, installerName);
  if (path.resolve(installerSrc) !== path.resolve(installerDst)) {
    await fs.copyFile(installerSrc, installerDst);
  }
  const latestManifest = {
    schemaVersion: 1,
    appId: pkg.build?.appId || 'com.zhiying.studio.preview02',
    version: pkg.version,
    publishedAt: new Date().toISOString(),
    installer: installerName,
    size: stat.size,
    sha256: await sha256File(installerDst),
    notes,
  };
  await fs.writeFile(path.join(outDir, 'latest.json'), JSON.stringify(latestManifest, null, 2), 'utf8');
  console.log(`已生成软件更新包：${installerDst} (v${pkg.version})`);
}

if (withSource || sourceOnly) {
  await packCleanSourceZip(outDir, pkg.version);
}

console.log(
  sourceOnly
    ? '已完成纯净源码包生成（未改动软件安装包与 Skill 清单）'
    : skillsManifestEntries.length > 0
      ? `已打包 ${skillsManifestEntries.length} 套开发者指定 Skill：${skillsManifestEntries.map((s) => s.name).join('、')}`
      : '本次未指定任何 Skill 热更新（skills-manifest.json 为空列表）'
);
console.log(`更新频道输出目录：${outDir}`);
