import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const packaged = process.argv[2] ? path.resolve(process.argv[2]) : '';
const exe = packaged || path.join(root, 'node_modules/electron/dist/electron.exe');
if (process.platform !== 'win32' || !fs.existsSync(exe)) {
  throw new Error('需要 Windows x64 和 Electron。请在工程目录中先运行 npm.cmd ci。');
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ZhiyingCheck-'));
const env = { ...process.env, ZY_SMOKE_TEST: '1', ZY_VERIFY_SAMPLE: '1' };
for (const key of Object.keys(env)) {
  if (
    /^(?:WB_|VITE_DEV_SERVER_URL|ELECTRON_RUN_AS_NODE|OPENAI_|GOOGLE_API|GEMINI_API|ANTHROPIC_|ARK_API|ZY_WRITER_)/i.test(
      key
    )
  )
    delete env[key];
}
const args = [...(packaged ? [] : [root]), '--user-data-dir=' + profile, '--disable-background-networking'];
const result = spawnSync(exe, args, {
  cwd: packaged ? path.dirname(exe) : root,
  env,
  timeout: 82000,
  windowsHide: true,
  encoding: 'utf8',
});
const logs = path.join(profile, 'logs');
const records = fs.existsSync(logs)
  ? fs
      .readdirSync(logs)
      .filter((name) => name.endsWith('.log'))
      .flatMap((name) => fs.readFileSync(path.join(logs, name), 'utf8').split(/\r?\n/))
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter((r) => r?.scope === 'smoke' && r.level === 'INFO')
  : [];
const home = records.find((r) => r.extra?.home && r.extra?.skillsCount >= 22);
const sample = records.find(
  (r) => r.extra?.documents === 5 && r.extra?.frames === 4 && r.extra?.seconds === 20
);
if (result.status !== 0 || !sample || !home) {
  console.error('启动检查未通过。请在本机查看日志，排查后再重试。', logs);
  process.exitCode = 1;
} else {
  console.log('通过　首页资源、写作引擎、' + home.extra.skillsCount + ' 套创作技能');
  console.log('通过　5 份文档、4 张分镜静帧、20 秒时间线与交付检查');
  console.log('本次独立示例和日志位于临时目录', profile);
}
