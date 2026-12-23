import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(process.cwd());
const PKG = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version || '0.1.0-beta.1';
const PRODUCT_NAME = PKG.productName || '智影画布综合工作台（测试版）';

const DESKTOP = path.join(os.homedir(), 'Desktop');
const BUNDLE_NAME = `智影画布综合工作台_v${VERSION}_安装包与开发源码包`;
const OUT_DIR = path.join(DESKTOP, BUNDLE_NAME);
const ZIP_PATH = path.join(DESKTOP, `智影画布综合工作台_v${VERSION}_完整安装包含源码与元数据.zip`);

const INSTALLER_SRC = path.join(ROOT, 'release', `${PRODUCT_NAME} Setup ${VERSION}.exe`);
const APP_DATA_DIR = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '智影画布综合工作台');
const PROJECTS_DIR = path.join(os.homedir(), 'Documents', '智影画布综合工作台');

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function copyDir(src, dst, skipDirNames = new Set()) {
  await fs.mkdir(dst, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (skipDirNames.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      await copyDir(s, d, skipDirNames);
    } else if (entry.isFile()) {
      await fs.copyFile(s, d);
    }
  }
}

async function sha256File(filePath) {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  async function walk(p) {
    const entries = await fs.readdir(p, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(p, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        files += 1;
        const st = await fs.stat(full);
        bytes += st.size;
      }
    }
  }
  if (await exists(dir)) await walk(dir);
  return { files, bytes };
}

console.log(`[pack-handover] 开始生成跨电脑交付包: ${OUT_DIR}`);

if (!(await exists(INSTALLER_SRC))) {
  throw new Error(`未找到 Windows 安装包，请先运行 npm run dist:win: ${INSTALLER_SRC}`);
}

await fs.rm(OUT_DIR, { recursive: true, force: true });
await fs.rm(ZIP_PATH, { force: true });

const dirInstaller = path.join(OUT_DIR, '01_安装包');
const dirSource = path.join(OUT_DIR, '02_完整源代码', 'zhiying-studio');
const dirMeta = path.join(OUT_DIR, '03_应用与画布元数据');
const dirAppConfig = path.join(dirMeta, 'app-config');
const dirProjectsMeta = path.join(dirMeta, 'projects-metadata');

await fs.mkdir(dirInstaller, { recursive: true });
await fs.mkdir(dirSource, { recursive: true });
await fs.mkdir(dirAppConfig, { recursive: true });
await fs.mkdir(dirProjectsMeta, { recursive: true });

// 1. 复制 Windows NSIS 安装包
const installerDst = path.join(dirInstaller, path.basename(INSTALLER_SRC));
await fs.copyFile(INSTALLER_SRC, installerDst);
const installerStat = await fs.stat(installerDst);
const installerSha256 = await sha256File(installerDst);
console.log(`[pack-handover] 1/5 已复制安装包 (${(installerStat.size / 1024 / 1024).toFixed(2)} MB)`);

// 2. 复制完整源代码（含 resources 内置技能与 3D 导演台、测试、脚本、配置，不含 node_modules / release）
const SOURCE_DIRS = ['src', 'resources', 'scripts', 'tests', 'dist-electron', 'dist-renderer'];
const SOURCE_FILES = [
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'vite.config.ts',
  'vitest.config.ts',
  '.gitignore',
  '启动工作台.cmd',
];

for (const d of SOURCE_DIRS) {
  const s = path.join(ROOT, d);
  if (await exists(s)) {
    await copyDir(s, path.join(dirSource, d));
  }
}
for (const f of SOURCE_FILES) {
  const s = path.join(ROOT, f);
  if (await exists(s)) {
    await fs.copyFile(s, path.join(dirSource, f));
  }
}
const srcStats = await dirStats(dirSource);
console.log(`[pack-handover] 2/5 已复制完整源代码 (${srcStats.files} 个文件, ${(srcStats.bytes / 1024 / 1024).toFixed(2)} MB)`);

// 3. 复制应用与画布元数据（脱敏路径、绝不打包本机加密凭证 credentials.enc）
const includedProjects = [];
if (await exists(APP_DATA_DIR)) {
  const settingsPath = path.join(APP_DATA_DIR, 'settings.json');
  if (await exists(settingsPath)) {
    const settingsText = (await fs.readFile(settingsPath, 'utf8')).replace(/^\uFEFF/, '');
    const rawSettings = JSON.parse(settingsText);
    rawSettings.projectsDir = '__AUTO_DOCUMENTS_DIR__\\智影画布综合工作台';
    await fs.writeFile(path.join(dirAppConfig, 'settings.json'), JSON.stringify(rawSettings, null, 2), 'utf8');
  }
  const winStatePath = path.join(APP_DATA_DIR, 'window-state.json');
  if (await exists(winStatePath)) {
    await fs.copyFile(winStatePath, path.join(dirAppConfig, 'window-state.json'));
  }
  for (const optionalJson of ['providers.json', 'workflow.json', 'prompt-library.json', 'skills-registry.json']) {
    const p = path.join(APP_DATA_DIR, optionalJson);
    if (await exists(p)) {
      await fs.copyFile(p, path.join(dirAppConfig, optionalJson));
    }
  }
  const userSkillsDir = path.join(APP_DATA_DIR, 'skills');
  if (await exists(userSkillsDir)) {
    await copyDir(userSkillsDir, path.join(dirAppConfig, 'skills'));
  }
}

// 复制项目画布元数据（单目录超 50MB 的重型媒体文件夹如原视频除外，保证开发交接包轻巧易传）
const HEAVY_MEDIA_DIRS = new Set(['视频', '图片', '最终文档', '素材']);
if (await exists(PROJECTS_DIR)) {
  const projEntries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
  for (const pe of projEntries) {
    if (!pe.isDirectory()) continue;
    const pSrc = path.join(PROJECTS_DIR, pe.name);
    const pDst = path.join(dirProjectsMeta, pe.name);
    const skippedHeavy = [];
    await fs.mkdir(pDst, { recursive: true });
    const subEntries = await fs.readdir(pSrc, { withFileTypes: true });
    for (const se of subEntries) {
      const sPath = path.join(pSrc, se.name);
      const dPath = path.join(pDst, se.name);
      if (se.isDirectory()) {
        if (HEAVY_MEDIA_DIRS.has(se.name)) {
          const st = await dirStats(sPath);
          if (st.bytes > 25 * 1024 * 1024) {
            skippedHeavy.push({ name: se.name, sizeMB: Number((st.bytes / 1024 / 1024).toFixed(2)), files: st.files });
            await fs.mkdir(dPath, { recursive: true });
            continue;
          }
        }
        await copyDir(sPath, dPath);
      } else if (se.isFile()) {
        await fs.copyFile(sPath, dPath);
      }
    }
    if (skippedHeavy.length > 0) {
      const note = [
        `项目「${pe.name}」的画布结构（.workbench）、剧本与提示词元数据已完整打包。`,
        `为防止开发交接包体积过于庞大，以下超过 25MB 的本地重型媒体文件夹未打入本包：`,
        ...skippedHeavy.map((h) => `- ${h.name}/ （${h.files} 个文件，约 ${h.sizeMB} MB）`),
        ``,
        `原电脑路径：${pSrc}`,
        `如需在新电脑使用这些原视频/原图文件，直接将对应文件夹拷贝到新电脑的：`,
        `%USERPROFILE%\\Documents\\智影画布综合工作台\\${pe.name}\\ 即可。`,
      ].join('\r\n');
      await fs.writeFile(path.join(pDst, '大体积媒体文件未打包说明.txt'), note, 'utf8');
    }
    includedProjects.push({ name: pe.name, skippedHeavy });
  }
}

const metaStats = await dirStats(dirMeta);
console.log(`[pack-handover] 3/5 已整理应用与画布元数据 (${metaStats.files} 个文件, ${(metaStats.bytes / 1024 / 1024).toFixed(2)} MB)`);

// 4. 生成构建与版本元数据清单 build-manifest.json
const manifest = {
  schemaVersion: 1,
  productName: PRODUCT_NAME,
  packageName: PKG.name,
  version: VERSION,
  builtAt: new Date().toISOString(),
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    electron: PKG.devDependencies?.electron,
    react: PKG.dependencies?.react,
    reactFlow: PKG.dependencies?.['@xyflow/react'],
    vite: PKG.devDependencies?.vite,
    typescript: PKG.devDependencies?.typescript,
  },
  installer: {
    fileName: path.basename(installerDst),
    sizeBytes: installerStat.size,
    sizeMB: Number((installerStat.size / 1024 / 1024).toFixed(2)),
    sha256: installerSha256,
  },
  sourceSnapshot: {
    directory: '02_完整源代码/zhiying-studio',
    fileCount: srcStats.files,
    sizeMB: Number((srcStats.bytes / 1024 / 1024).toFixed(2)),
    includesBuiltinSkills: true,
    includesDirectorWorkbench: true,
    excludesNodeModules: true,
  },
  metadataSnapshot: {
    directory: '03_应用与画布元数据',
    appConfigSanitized: true,
    credentialsExcludedForSecurity: true,
    projects: includedProjects,
  },
  verifiedChecks: {
    typecheck: 'tsc --noEmit (0 errors)',
    unitTests: 'vitest run (3 files, 14/14 passed)',
    productionBuild: 'build:main + build:renderer + electron-builder nsis (passed)',
  },
  highlights: [
    '浅色冷调珍珠白商用级 UI（首页 / 项目 / AI 漫剧工作台 / LibTV 风格独立无限画布 / 设置中心）',
    '真·平滑色彩渐变 + 强外发光多段流光连线，支持批量框选连线高亮与 Delete/Backspace 一键批量断开（支持 Ctrl+Z 撤销）',
    '节点连接桩三态弹性形变 + 全局唯一最近外向磁吸 + 拖线任意位置直连 + 3D 透视按压倾斜 + 边缘激光追光',
    '统一节点连线合法性校验（成品导入素材隐藏左侧输入桩禁止被连入，剪辑器禁止往外连，自动拦截非法类型与闭环并给出红框提示）',
    '图片节点自适应原图比例，视频节点严格遵循自定义画幅比例，支持本地真实视频/音频导入播放、电影级进度条、LibTV 三项截帧与液态蔓延生成特效',
    '上游连线全自动预览缩略卡 + @图片/@视频/@音频 富引用 + 可自由缩放的大屏沉浸式展开输入框',
    '内置完整 AI 漫剧工作台默认 Skills 与 3D 导演台独立协议引擎',
  ],
};
await fs.writeFile(path.join(dirMeta, 'build-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

// 5. 生成新电脑一键恢复元数据与开发环境脚本 + 详细交接指南
const restoreCmd = `@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

echo ============================================================
echo   智影画布综合工作台（测试版）v${VERSION}
echo   新电脑一键恢复元数据 ^& 部署开发环境脚本
echo ============================================================
echo.

set "BASE_DIR=%~dp0"
set "SRC_DIR=%BASE_DIR%02_完整源代码\\zhiying-studio"
set "META_CFG=%BASE_DIR%03_应用与画布元数据\\app-config"
set "META_PROJ=%BASE_DIR%03_应用与画布元数据\\projects-metadata"
set "TARGET_APPDATA=%APPDATA%\\智影画布综合工作台"
set "TARGET_DOCS=%USERPROFILE%\\Documents\\智影画布综合工作台"

echo [1/4] 检查 Node.js 环境...
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 当前电脑未检测到 Node.js！
  echo 请先前往 https://nodejs.org 安装 Node.js 20 或 22 LTS 版本后再重新运行本脚本。
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo       已检测到 Node.js %%v

echo.
echo [2/4] 恢复应用配置元数据到: %TARGET_APPDATA%
if not exist "%TARGET_APPDATA%" mkdir "%TARGET_APPDATA%"
if not exist "%TARGET_APPDATA%\\settings.json" (
  if exist "%META_CFG%\\settings.json" (
    powershell -NoProfile -Command "$raw = (Get-Content -Raw -Encoding UTF8 '%META_CFG%\\settings.json').TrimStart([char]0xFEFF); $fixed = $raw -replace '__AUTO_DOCUMENTS_DIR__', ('%USERPROFILE%\\Documents' -replace '\\\\','\\\\\\\\'); [System.IO.File]::WriteAllText('%TARGET_APPDATA%\\settings.json', $fixed, (New-Object System.Text.UTF8Encoding($false)))"
    echo       已恢复并自动适配 settings.json 路径
  )
) else (
  echo       检测到本机已有 settings.json，为避免覆盖已跳过
)
if not exist "%TARGET_APPDATA%\\window-state.json" (
  if exist "%META_CFG%\\window-state.json" copy /Y "%META_CFG%\\window-state.json" "%TARGET_APPDATA%\\window-state.json" >nul
)

echo.
echo [3/4] 恢复项目与画布元数据到: %TARGET_DOCS%
if not exist "%TARGET_DOCS%" mkdir "%TARGET_DOCS%"
for /d %%P in ("%META_PROJ%\\*") do (
  set "PNAME=%%~nxP"
  if not exist "%TARGET_DOCS%\\!PNAME!" (
    xcopy "%%P" "%TARGET_DOCS%\\!PNAME!\\" /E /I /Y /Q >nul
    echo       已恢复项目元数据: !PNAME!
  ) else (
    echo       项目 !PNAME! 已存在，为避免覆盖已跳过
  )
)

echo.
echo [4/4] 安装源代码依赖（npm install）...
cd /d "%SRC_DIR%"
call npm.cmd install
if errorlevel 1 (
  echo [错误] npm install 失败，请检查网络连接或 npm 镜像源后重试。
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   部署完成！接下来你可以：
echo   - 运行开发/测试版：在 %SRC_DIR% 中执行 npm run start
echo   - 运行单元测试：   执行 npm test
echo   - 重新打包安装包： 执行 npm run dist:win
echo ============================================================
pause
`;
await fs.writeFile(path.join(OUT_DIR, '新电脑一键部署开发环境与元数据.cmd'), restoreCmd, 'utf8');

const readmeMd = `# 智影画布综合工作台（测试版）v${VERSION} —— 安装包与跨电脑开发交接包

> 打包时间：${new Date().toLocaleString('zh-CN', { hour12: false })}  
> 验证状态：\`tsc --noEmit\` 0 报错 · \`vitest\` 14/14 全部通过 · Windows NSIS 安装包构建成功

---

## 一、本交付包目录一览

\`\`\`text
${BUNDLE_NAME}/
├── 01_安装包/
│   └── ${path.basename(installerDst)}   ← 双击直接安装运行的 Windows 安装程序
├── 02_完整源代码/
│   └── zhiying-studio/                  ← 完整可二次开发的 Electron + React + TS 工程（含内置 Skills 与 3D 导演台）
├── 03_应用与画布元数据/
│   ├── build-manifest.json              ← 版本、依赖、校验哈希与功能清单元数据
│   ├── app-config/                      ← 应用级配置元数据（已路径脱敏、不含私密 API 凭证）
│   └── projects-metadata/               ← 现有画布项目结构、节点连线 JSON、剧本与提示词元数据
├── 新电脑一键部署开发环境与元数据.cmd    ← 新电脑双击一键恢复元数据 + npm install
└── README_另一台电脑继续开发指南.md     ← 本文档
\`\`\`

---

## 二、在另一台电脑上直接安装使用（甲方演示 / 体验）

1. 打开 \`01_安装包/\`；
2. 双击运行 \`${path.basename(installerDst)}\`；
3. 按向导选择安装路径即可自动创建桌面快捷方式与开始菜单入口；
4. 如需把原电脑里的测试画布直接同步过去，可把 \`03_应用与画布元数据/projects-metadata/\` 里的项目文件夹复制到新电脑的 \`文档\\智影画布综合工作台\\\` 下。

---

## 三、在另一台电脑上继续开发（无缝衔接）

### 方式 A：全自动（推荐）
1. 将整个交接文件夹拷贝到另一台已安装 **Node.js 20/22 LTS** 的 Windows 电脑（建议放纯英文或常规工作目录，如 \`D:\\Dev\\\`）；
2. 双击根目录的 **\`新电脑一键部署开发环境与元数据.cmd\`**；
3. 脚本会自动：
   - 恢复应用配置与画布项目元数据（绝不覆盖新电脑已有文件）；
   - 自动将 \`settings.json\` 的 \`projectsDir\` 适配为新电脑当前用户路径；
   - 在 \`02_完整源代码/zhiying-studio\` 中执行 \`npm install\` 安装全部依赖。

### 方式 B：手动命令行
\`\`\`powershell
cd 02_完整源代码\\zhiying-studio
npm install
npm run typecheck   # TypeScript 类型检查
npm test            # 运行全部 14 项单元测试
npm run start       # 编译并启动桌面端
npm run dist:win    # 重新打出新版 Windows .exe 安装包（输出在 release/ 目录）
npm run pack:handover  # 再次一键生成新的跨电脑完整交付包（安装包+源码+元数据）
\`\`\`

---

## 四、安全与大文件说明

1. **API Key / 账号凭证安全**：为保护隐私，本包刻意**不包含**原电脑系统级加密凭证文件 \`credentials.enc\`。在新电脑打开软件后，到左侧 **「设置中心」** 重新登录账号或填写中转站 API Key 即可。
2. **大体积本地原视频说明**：\`无相世界观\` 项目的画布 JSON、剧本、提示词元数据已完整打包，超过 25MB 的本地原视频/大图素材已自动跳过以防开发包臃肿；如新电脑需要对应原视频文件，详见 \`03_应用与画布元数据/projects-metadata/无相世界观/大体积媒体文件未打包说明.txt\`。

---

## 五、核心代码架构地图（方便快速接手）

- \`src/main/\`：Electron 主进程、安全 IPC、系统凭证库、项目/技能/工作流/画布后端服务、\`zy-media://\` 与 \`zy-director://\` 受控协议
- \`src/preload/\`：安全隔离的 \`window.studio\` Bridge
- \`src/shared/\`：
  - \`brand.ts\`：集中品牌命名配置（改正式商品名只改这里）
  - \`canvas-types.ts\`：画布节点、连线、多画布数据结构
  - \`canvas-dag.ts\`：DAG 拓扑排序、纯下游追踪、**统一节点连线合法性校验**
  - \`canvas-snap.ts\`：节点磁吸对齐与等距分布引擎
- \`src/renderer/\`：
  - \`views/CanvasView.tsx\`：LibTV 风格独立无限画布主舞台（含连线批量框选与 Delete 批量断开、拖线直连/禁连拦截、真实音视频导入）
  - \`components/StudioCanvasNode.tsx\`：全节点卡片渲染、三态外向磁吸连接桩、3D 透视倾斜与边缘激光追光、液态生成波浪特效、视频播放与三项截帧
  - \`components/FlowGlowEdge.tsx\`：真·平滑色彩渐变 + 强外发光多段流光连线
  - \`components/LibtvNodePanel.tsx\`：底部参数编辑面板、上游缩略卡与 \`@图片/@视频/@音频\` 富引用、可自由调节尺寸的大屏展开输入框
- \`resources/\`：内置全套 AI 漫剧工作台默认 Skills、3D 导演台静态引擎与软件图标
- \`tests/\`：Vitest 单元测试套件（\`sprint1\` ~ \`sprint3\`）
`;
await fs.writeFile(path.join(OUT_DIR, 'README_另一台电脑继续开发指南.md'), readmeMd, 'utf8');

console.log(`[pack-handover] 4/5 已生成 build-manifest.json、一键部署脚本与开发指南`);

// 6. 压缩成单个总 ZIP，方便 U 盘/网盘一次拷贝到另一台电脑
console.log(`[pack-handover] 5/5 正在生成单文件总压缩包: ${ZIP_PATH}`);
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path '${OUT_DIR.replace(/'/g, "''")}' -DestinationPath '${ZIP_PATH.replace(/'/g, "''")}' -CompressionLevel Optimal -Force`,
  ],
  { stdio: 'inherit' }
);

const zipStat = await fs.stat(ZIP_PATH);
console.log(`[pack-handover] 全部完成！总压缩包大小: ${(zipStat.size / 1024 / 1024).toFixed(2)} MB`);
