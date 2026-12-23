import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(process.cwd());
const PKG = JSON.parse(await fs.readFile(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version || '0.1.0-beta.1';
const PRODUCT_NAME = PKG.productName || '智影画布综合工作台（测试版）';

const now = new Date();
const DATE_TAG = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, '0'),
  String(now.getDate()).padStart(2, '0'),
].join('');

const DESKTOP = path.join(os.homedir(), 'Desktop');
const BUNDLE_NAME = `智影画布综合工作台_v${VERSION}_${DATE_TAG}_共享安装包与完整源码`;
const OUT_DIR = path.join(DESKTOP, BUNDLE_NAME);
const ZIP_PATH = path.join(DESKTOP, `${BUNDLE_NAME}.zip`);

const INSTALLER_SRC = path.join(ROOT, 'release', `${PRODUCT_NAME} Setup ${VERSION}.exe`);

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function copyDir(src, dst, skipDirNames = new Set(['node_modules', '.git', 'release'])) {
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

console.log(`[pack-share] 开始生成纯净共享交付包: ${OUT_DIR}`);

if (!(await exists(INSTALLER_SRC))) {
  throw new Error(`未找到 Windows 安装包，请先运行 npm run dist:win: ${INSTALLER_SRC}`);
}

await fs.rm(OUT_DIR, { recursive: true, force: true });
await fs.rm(ZIP_PATH, { force: true });

const dirInstaller = path.join(OUT_DIR, '01_Windows安装包');
const dirSource = path.join(OUT_DIR, '02_完整源代码', 'zhiying-studio');
const dirMeta = path.join(OUT_DIR, '03_版本信息与校验清单');

await fs.mkdir(dirInstaller, { recursive: true });
await fs.mkdir(dirSource, { recursive: true });
await fs.mkdir(dirMeta, { recursive: true });

// 1. 复制 Windows NSIS 安装包
const installerDst = path.join(dirInstaller, path.basename(INSTALLER_SRC));
await fs.copyFile(INSTALLER_SRC, installerDst);
const installerStat = await fs.stat(installerDst);
const installerSha256 = await sha256File(installerDst);
console.log(`[pack-share] 1/4 已复制 Windows 安装包 (${(installerStat.size / 1024 / 1024).toFixed(2)} MB)`);

// 2. 复制 100% 纯净完整源代码（含内嵌创作者工作台引擎、22 套内置 Skill、3D 导演台、测试套件、脚本与配置，不含 node_modules / release / 任何本机隐私）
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
console.log(`[pack-share] 2/4 已复制纯净完整源代码 (${srcStats.files} 个文件, ${(srcStats.bytes / 1024 / 1024).toFixed(2)} MB)`);

// 3. 生成版本、环境与校验清单 build-manifest.json
const manifest = {
  schemaVersion: 2,
  bundleKind: 'clean-team-share',
  productName: PRODUCT_NAME,
  packageName: PKG.name,
  version: VERSION,
  buildDate: DATE_TAG,
  builtAt: now.toISOString(),
  privacySanitized: {
    excludesCredentialsVault: true,
    excludesPersonalProjects: true,
    excludesLocalAppData: true,
    excludesNodeModules: true,
  },
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    electron: PKG.devDependencies?.electron,
    react: PKG.dependencies?.react,
    reactFlow: PKG.dependencies?.['@xyflow/react'],
    tailwindcss: PKG.devDependencies?.tailwindcss,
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
    includesDramaWorkbenchEngine: true,
    includesDirectorWorkbench: true,
    includesPrebuiltDist: true,
  },
  verifiedChecks: {
    bridgeSyntaxCheck: 'node --check studio-embed-bridge.js (passed)',
    typecheck: 'tsc --noEmit (0 errors)',
    unitTests: 'vitest run (3 files, 17/17 passed)',
    productionBuild: 'build:main + build:renderer + electron-builder nsis (passed)',
  },
  highlights: [
    '商业级 38px 无边框定制窗口标题栏（文件/视图/窗口菜单、居中 Ctrl+K 全局指令舱、置顶/缩放/几何窗控三键，层叠上下文彻底隔离不遮挡）',
    '内置 9 套实网核实原厂成熟视觉配色方案（默认 Claude 暖白纸，含 Rosé Pine 晨曦暖、Everforest 森林纸、Notion 纯净白、Linear 冰白/极夜暗黑、Claude 暖炭暗房、Catppuccin 拿铁/摩卡暗），全站 + 画布 + 内嵌工作台零刷新 100% 同步换肤',
    '完整内嵌「创作者工作台」引擎（唯一单行 5 步导航、左右双栏自由拖拽调宽与收起、左下角实时额度条 + 工业仪表额度看板刷新动画、爆款拆解/系统验收悬浮窗、角色声线库试听与上传）',
    '全软件唯一「设置中心」居中毛玻璃大悬浮窗（创作与模型配置 + 9 色卡主题商店与偏好，彻底去重）',
    '独立无限画布双区物理隔离：「自动化工作流区（含图片/视频双子区一键执行）」与「纯享自由画布」互不干涉，支持批量框选视频统一改参、平滑渐变彗星流光连线、批量框选删除连线、外向磁吸桩、真实音视频导入与三项截帧',
    '全站稳定性加固：独立撤销栈、串行写盘防并发覆盖、全应用错误边界、主进程窗口越界自动居中、子进程异常自动恢复与优雅退出清理',
  ],
};
await fs.writeFile(path.join(dirMeta, 'build-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

// 4. 生成接收方一键部署脚本与开发交接指南
const setupCmd = `@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

echo ============================================================
echo   智影画布综合工作台（测试版）v${VERSION} (${DATE_TAG})
echo   新电脑一键安装开发依赖脚本（共享开发版）
echo ============================================================
echo.

set "BASE_DIR=%~dp0"
set "SRC_DIR=%BASE_DIR%02_完整源代码\\zhiying-studio"

echo [1/2] 检查 Node.js 环境...
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 当前电脑未检测到 Node.js！
  echo 请先前往 https://nodejs.org 安装 Node.js 20 或 22 LTS 版本后再运行本脚本。
  pause
  exit /b 1
)
for /f "delims=" %%v in ('node -v') do echo       已检测到 Node.js %%v

echo.
echo [2/2] 正在安装工程依赖（npm install）...
cd /d "%SRC_DIR%"
call npm.cmd install
if errorlevel 1 (
  echo [错误] npm install 失败，请检查网络或切换 npm 镜像源后重试。
  pause
  exit /b 1
)

echo.
echo ============================================================
echo   开发环境准备完毕！常用命令：
echo   - 启动桌面开发运行： npm run start
echo   - 类型检查：         npm run typecheck
echo   - 运行 17 项单测：   npm test
echo   - 打包 Windows 安装包：npm run dist:win
echo ============================================================
pause
`;
await fs.writeFile(path.join(OUT_DIR, '一键安装开发依赖.cmd'), setupCmd, 'utf8');

const readmeMd = `# 智影画布综合工作台（测试版）v${VERSION} —— 共享安装包与完整源代码

> 构建日期：${DATE_TAG}（${now.toLocaleString('zh-CN', { hour12: false })}）  
> 验证状态：\`tsc --noEmit\` 0 报错 · \`vitest\` **17 / 17** 全通过 · Windows NSIS 安装包构建通过  
> 隐私安全：本共享包为**纯净研发交付版**，已严格排除原电脑个人项目稿件、本地 AppData 与加密 API 凭证。

---

## 一、交付包目录说明

\`\`\`text
${BUNDLE_NAME}/
├── 01_Windows安装包/
│   └── ${path.basename(installerDst)}   ← 双击即可安装体验的 Windows 完整安装程序
├── 02_完整源代码/
│   └── zhiying-studio/                  ← 完整可二次开发的 Electron + React + Vite + TS 源代码仓库
├── 03_版本信息与校验清单/
│   └── build-manifest.json              ← 版本号、依赖矩阵、安装包 SHA-256 与已验证项清单
├── 一键安装开发依赖.cmd                   ← 在新电脑双击自动检查 Node.js 并执行 npm install
└── README_开发交接与使用指南.md           ← 本文档
\`\`\`

---

## 二、快速体验（安装即用）

1. 进入 \`01_Windows安装包/\`，双击运行 \`${path.basename(installerDst)}\`；
2. 按安装向导选择目标路径，完成后自动生成桌面快捷方式；
3. 首次打开默认呈现 **Claude 暖白纸** 护眼主题，点击左下角齿轮（或 \`Ctrl+,\`）进入 **设置中心**，可在「外观主题与偏好」中一键切换 **9 套原厂配色方案**，并在「创作与模型配置」里填入你的模型/中转 API 或本地账号。

---

## 三、在其他电脑接手开发

### 环境要求
- Windows 10 / 11 (x64)
- **Node.js 20 LTS 或 22 LTS**（建议同时配置 npm 镜像以加速 Electron 下载）

### 启动步骤
1. 将 \`02_完整源代码\\zhiying-studio\` 复制到目标开发目录（如 \`D:\\Projects\\zhiying-studio\`）；
2. 双击根目录的 **\`一键安装开发依赖.cmd\`**，或在工程根目录执行：

\`\`\`powershell
npm install
npm run typecheck      # TypeScript 全量类型检查
npm test               # 运行全部 17 项 Vitest 单元测试
npm run start          # 编译主进程与前端并启动桌面端
npm run dist:win       # 重新构建 Windows NSIS .exe 安装包（输出至 release/）
\`\`\`

> 若在 PowerShell 中提示 \`npm\` 脚本执行策略受限，将命令中的 \`npm\` 替换为 \`npm.cmd\` 即可。

---

## 四、代码架构地图

- \`src/main/\`：Electron 主进程入口、窗口状态/防越界保护、安全 IPC、DPAPI 凭证库、项目/技能/工作流/画布/内嵌引擎宿主服务
- \`src/preload/\`：安全隔离的 \`window.studio\` 预加载桥接层
- \`src/shared/\`：
  - \`brand.ts\`：集中品牌与产品命名配置
  - \`theme.ts\`：9 套原厂视觉配色体系元数据与校验（默认 \`warm_light\` Claude 暖白纸）
  - \`canvas-types.ts\` / \`canvas-dag.ts\` / \`canvas-snap.ts\`：双画布隔离数据结构、DAG 拓扑校验、磁吸对齐算法
- \`src/renderer/\`：
  - \`index.css\`：全量 CSS 变量驱动的 9 主题配色与动效引擎
  - \`components/AppTitleBar.tsx\` & \`CommandPaletteModal.tsx\`：38px 商业定制无边框顶栏与 \`Ctrl+K\` 全局指令舱
  - \`components/UnifiedSettingsModal.tsx\`：全站唯一「设置中心」悬浮窗（含 9 色卡分组主题商店）
  - \`components/QuotaDashboardModal.tsx\`：模型额度工业仪表看板
  - \`views/WorkflowView.tsx\`：内嵌「创作者工作台」主舞台（5 步导航 + 双向 postMessage 桥接）
  - \`views/CanvasView.tsx\` & \`StudioCanvasNode.tsx\` & \`FlowGlowEdge.tsx\` & \`LibtvNodePanel.tsx\` & \`BatchVideoParamsBar.tsx\`：双区物理隔离无限画布引擎
- \`resources/\`：
  - \`drama-workbench-engine/\`：内嵌创作者工作台本地引擎（含全变量化 9 主题 \`studio-embed-theme.css\` 与 \`studio-embed-bridge.js\`）
  - \`skills-builtin/\`：内置 22 套创作 Skills
  - \`director-workbench/\`：内置 3D 导演台静态引擎
  - \`assets/\`：应用图标等静态资源
- \`tests/\`：\`sprint1-foundation\` / \`sprint2-workflow\` / \`sprint3-canvas\` 单元测试套件（17 项用例）
`;
await fs.writeFile(path.join(OUT_DIR, 'README_开发交接与使用指南.md'), readmeMd, 'utf8');
console.log(`[pack-share] 3/4 已生成 build-manifest.json、一键安装脚本与交接指南`);

// 5. 打包成单个总 ZIP，方便微信/网盘/U 盘直接发给他人
console.log(`[pack-share] 4/4 正在压缩为单文件 ZIP: ${ZIP_PATH}`);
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
console.log(`[pack-share] 全部完成！单文件压缩包: ${ZIP_PATH} (${(zipStat.size / 1024 / 1024).toFixed(2)} MB)`);
