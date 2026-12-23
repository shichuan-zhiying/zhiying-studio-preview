// 技能库：内置 skill（随程序安装，只读）+ 用户库（修改过的内置 skill、自定义 skill，存在用户数据目录，升级不丢）。
// 生效版本 = 用户库里有就用用户库，否则用内置。每次保存前把旧版本存进历史，可一键还原。
import fs from 'node:fs/promises';
import path from 'node:path';

let BUILTIN = '', LIB = '';
export function initSkills({ builtinDir, userDir }) { BUILTIN = builtinDir; LIB = path.join(userDir, 'skills'); }

const exists = (p) => fs.access(p).then(() => true, () => false);
export const validSkillName = (n) => typeof n === 'string' && /^[a-z0-9][a-z0-9\-_]{1,48}$/i.test(n);
const histDir = (name) => path.join(LIB, '.history', name);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

export function parseFrontmatter(text) {
  const m = String(text).match(/^---\s*\n([\s\S]*?)\n---/);
  const get = (k) => m?.[1].match(new RegExp(`^${k}:\\s*(.*)$`, 'm'))?.[1]?.trim().replace(/^["']|["']$/g, '') || '';
  return { name: get('name'), description: get('description') };
}

async function dirs(base) {
  return (await fs.readdir(base, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith('.')).map((d) => d.name);
}

// 生效版本所在文件夹
export async function skillDir(name) {
  if (await exists(path.join(LIB, name, 'SKILL.md'))) return path.join(LIB, name);
  if (await exists(path.join(BUILTIN, name, 'SKILL.md'))) return path.join(BUILTIN, name);
  return null;
}

export async function listSkills() {
  const names = [...new Set([...(await dirs(BUILTIN)), ...(await dirs(LIB))])].sort();
  const out = [];
  for (const name of names) {
    const inLib = await exists(path.join(LIB, name, 'SKILL.md'));
    const inBuiltin = await exists(path.join(BUILTIN, name, 'SKILL.md'));
    if (!inLib && !inBuiltin) continue;
    const file = path.join(inLib ? LIB : BUILTIN, name, 'SKILL.md');
    const text = await fs.readFile(file, 'utf8');
    const st = await fs.stat(file);
    const hist = (await fs.readdir(histDir(name)).catch(() => [])).length;
    // 以文件夹名为准（skill 文件里写的 name 可能和文件夹名不同）
    const fm = parseFrontmatter(text);
    out.push({ ...fm, name, declaredName: fm.name, source: inBuiltin ? (inLib ? '已修改' : '内置') : '自定义', size: Buffer.byteLength(text), mtime: st.mtimeMs, history: hist });
  }
  return out;
}

export async function readSkill(name) {
  const d = await skillDir(name);
  if (!d) throw new Error('没有这个 skill');
  return fs.readFile(path.join(d, 'SKILL.md'), 'utf8');
}

async function backup(name, label = '') {
  const d = await skillDir(name);
  if (!d) return;
  await fs.mkdir(histDir(name), { recursive: true });
  await fs.copyFile(path.join(d, 'SKILL.md'), path.join(histDir(name), `${stamp()}${label ? '_' + label : ''}.md`));
}

// 保存新内容（第一次改内置 skill 时，先把整个内置文件夹复制到用户库，保留附带的参考文件）
export async function saveSkill(name, text, label) {
  if (!validSkillName(name)) throw new Error('skill 名只能用英文字母、数字、横线、下划线');
  if (!String(text).trim()) throw new Error('内容不能为空');
  await backup(name, label);
  const dest = path.join(LIB, name);
  if (!(await exists(path.join(dest, 'SKILL.md'))) && (await exists(path.join(BUILTIN, name)))) await fs.cp(path.join(BUILTIN, name), dest, { recursive: true });
  await fs.mkdir(dest, { recursive: true });
  await fs.writeFile(path.join(dest, 'SKILL.md'), text, 'utf8');
}

export async function createSkill(name, description, body = '') {
  if (!validSkillName(name)) throw new Error('skill 名只能用英文字母、数字、横线、下划线（2–49 个字符），例如 voice-script');
  if (await skillDir(name)) throw new Error('已经有同名 skill 了');
  const text = `---\nname: "${name}"\ndescription: "${String(description || '').replace(/"/g, '\\"')}"\n---\n\n${body || `# ${name}\n\n（在这里写这个 skill 的规则和输出格式）\n`}`;
  await fs.mkdir(path.join(LIB, name), { recursive: true });
  await fs.writeFile(path.join(LIB, name, 'SKILL.md'), text, 'utf8');
}

// 恢复内置版本（修改版存进历史）
export async function resetSkill(name) {
  if (!(await exists(path.join(BUILTIN, name, 'SKILL.md')))) throw new Error('这是自定义 skill，没有默认版本');
  await backup(name, '恢复默认前');
  await fs.rm(path.join(LIB, name), { recursive: true, force: true });
}

// 删除自定义 skill（内容存进历史，可在历史里找回）
export async function deleteSkill(name) {
  if (await exists(path.join(BUILTIN, name, 'SKILL.md'))) throw new Error('内置 skill 不能删除，可以"恢复默认"或在流程里不再使用它');
  await backup(name, '删除前');
  await fs.rm(path.join(LIB, name), { recursive: true, force: true });
}

export async function listHistory(name) {
  const files = (await fs.readdir(histDir(name)).catch(() => [])).filter((f) => f.endsWith('.md')).sort().reverse();
  return Promise.all(files.map(async (f) => ({ id: f, size: (await fs.stat(path.join(histDir(name), f))).size })));
}
export async function readHistory(name, id) {
  if (!/^[\w\-.\u4e00-\u9fa5]+\.md$/.test(id)) throw new Error('无效的版本');
  return fs.readFile(path.join(histDir(name), id), 'utf8');
}
export async function restoreHistory(name, id) { await saveSkill(name, await readHistory(name, id), '还原前'); }

// 从文件夹导入（文件夹里要有 SKILL.md；文件夹名或 frontmatter 的 name 作为 skill 名）
export async function importSkill(folder) {
  const md = path.join(folder, 'SKILL.md');
  if (!(await exists(md))) throw new Error('这个文件夹里没有 SKILL.md');
  const text = await fs.readFile(md, 'utf8');
  let name = parseFrontmatter(text).name || path.basename(folder);
  name = name.replace(/[^a-z0-9\-_]/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  if (!validSkillName(name)) throw new Error('无法从文件夹得到有效的 skill 名');
  if (await skillDir(name)) await backup(name, '导入前');
  await fs.rm(path.join(LIB, name), { recursive: true, force: true });
  await fs.cp(folder, path.join(LIB, name), { recursive: true });
  return name;
}

// 把所有生效 skill 同步到项目里（每轮对话前调用，改了 skill 立刻生效）
export async function syncSkillsTo(destDir) {
  await fs.rm(destDir, { recursive: true, force: true });
  await fs.mkdir(destDir, { recursive: true });
  for (const s of await listSkills()) {
    const d = await skillDir(s.name);
    if (d) await fs.cp(d, path.join(destDir, s.name), { recursive: true });
  }
}
