// 参考文件夹：项目可以挂上用户电脑里的资料文件夹（调研、设定、参考剧本……），AI 只读不改。
// - 每轮对话前扫描文件夹，生成文件清单 .workbench/参考资料索引.md
// - Word / Excel / PPT 这类 AI 不能直接读的文件，抽出文字存到 .workbench/参考缓存/（不动原文件）
// - Claude 用 --add-dir 获得读取权限；Codex 本身可读，提示词里告诉它路径
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const SKIP_DIR = new Set(['node_modules', '.git', '.svn', '$RECYCLE.BIN', 'System Volume Information', '__pycache__']);
const MAX_FILES = 600;      // 每个文件夹最多列出的文件
const MAX_DEPTH = 6;
const MAX_EXTRACT = 30 * 1024 * 1024; // 超过 30MB 的 Office 文件不抽文字
const READABLE = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'srt', 'ass', 'vtt', 'html', 'htm', 'xml', 'yaml', 'yml', 'log', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp']);
const OFFICE = new Set(['docx', 'xlsx', 'pptx']);

const extOf = (f) => path.extname(f).slice(1).toLowerCase();
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : n >= 1024 ? `${Math.round(n / 1024)}KB` : `${n}B`);

// 规范化并校验用户选的文件夹
export async function checkRefDir(dir, projectDir) {
  const d = path.resolve(String(dir || '').trim());
  if (!path.isAbsolute(d)) throw new Error('路径无效');
  const s = await fs.stat(d).catch(() => null);
  if (!s?.isDirectory()) throw new Error(`找不到这个文件夹：${d}`);
  if (/^[a-z]:\\?$/i.test(d)) throw new Error('不能直接挂整个磁盘，请选具体的资料文件夹');
  const pd = path.resolve(projectDir);
  if (d.toLowerCase() === pd.toLowerCase() || d.toLowerCase().startsWith(pd.toLowerCase() + path.sep)) throw new Error('这是项目自己的文件夹，AI 本来就能读，不用再添加');
  if (pd.toLowerCase().startsWith(d.toLowerCase() + path.sep)) throw new Error('这个文件夹包含了项目文件夹，范围太大，请选具体的资料文件夹');
  return d;
}

// 列出文件夹里的文件（不读内容）
export async function scanDir(root) {
  const files = [];
  let truncated = false;
  async function walk(d, depth) {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES) { truncated = true; return; }
    const ents = await fs.readdir(d, { withFileTypes: true }).catch(() => []);
    ents.sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name.startsWith('~$')) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) await walk(full, depth + 1); continue; }
      if (!e.isFile()) continue;
      if (files.length >= MAX_FILES) { truncated = true; return; }
      const s = await fs.stat(full).catch(() => null);
      if (s) files.push({ rel: path.relative(root, full), size: s.size, mtime: s.mtimeMs, ext: extOf(e.name) });
    }
  }
  await walk(root, 0);
  return { files, truncated };
}

// ---------- 从 Office 文件里抽文字 ----------
function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('文件损坏或不是 Office 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = new Map();
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), xlen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nlen).toString('utf8');
    out.set(name, () => {
      const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
      const data = buf.slice(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
      return (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    });
    off += 46 + nlen + xlen + clen;
  }
  return out;
}
const unxml = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const numSort = (a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] || 0) - Number(b.match(/(\d+)\.xml$/)?.[1] || 0);

export function officeToText(buf, ext) {
  const z = zipEntries(buf);
  if (ext === 'docx') {
    const xml = z.get('word/document.xml')?.();
    if (!xml) throw new Error('Word 文件里没有正文');
    return unxml(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t')).replace(/\n{3,}/g, '\n\n').trim();
  }
  if (ext === 'pptx') {
    const slides = [...z.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(numSort);
    return slides.map((n, i) => `## 第 ${i + 1} 页\n` + unxml(z.get(n)().replace(/<\/a:p>/g, '\n')).replace(/\n{2,}/g, '\n').trim()).join('\n\n');
  }
  if (ext === 'xlsx') {
    const ss = z.get('xl/sharedStrings.xml')?.() || '';
    const strings = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml(m[1]));
    const wb = z.get('xl/workbook.xml')?.() || '';
    const names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => unxml(m[1]));
    const sheets = [...z.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort(numSort);
    return sheets.map((n, i) => {
      const rows = [...z.get(n)().matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].slice(0, 3000).map((r) =>
        [...r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
          const t = c[1].match(/t="(\w+)"/)?.[1], inner = c[2] || '';
          const v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
          if (t === 's') return strings[Number(v)] ?? '';
          if (t === 'inlineStr') return unxml(inner);
          return v != null ? unxml(v) : '';
        }).join('\t'));
      return `## 工作表：${names[i] || i + 1}\n` + rows.filter((r) => r.trim()).join('\n');
    }).join('\n\n');
  }
  throw new Error('不支持的格式');
}

const cacheKey = (dir) => path.basename(dir).replace(/[^\p{L}\p{N}_\- ]/gu, '_').slice(0, 30) + '_' + Math.abs([...dir.toLowerCase()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(36);

// 扫描所有参考文件夹，抽取 Office 文字到缓存，写索引。返回 { indexRel, folders:[{dir, count, truncated}] }
export async function prepareRefs(projectDir, dirs, META = '.workbench') {
  const cacheRoot = path.join(projectDir, META, '参考缓存');
  const lines = ['# 参考资料索引', '', '用户挂到本项目的参考文件夹（只读，不要修改、移动或删除里面的任何文件）。需要时用 Read 打开具体文件；Word / Excel / PPT 请读右侧"文字版"。', ''];
  const folders = [];
  const keep = new Set();
  for (const dir of dirs) {
    const exists = await fs.stat(dir).then((s) => s.isDirectory(), () => false);
    if (!exists) { lines.push(`## ${dir}`, '', '（这个文件夹现在找不到了，可能被移动、改名或在拔掉的硬盘上）', ''); folders.push({ dir, missing: true, count: 0 }); continue; }
    const key = cacheKey(dir); keep.add(key);
    const { files, truncated } = await scanDir(dir);
    lines.push(`## ${dir}`, '', `共 ${files.length} 个文件${truncated ? `（文件太多，只列出前 ${MAX_FILES} 个；其余可用 Glob 在该文件夹里查找）` : ''}`, '');
    for (const f of files) {
      let note = '';
      if (OFFICE.has(f.ext)) {
        if (f.size > MAX_EXTRACT) note = ' — 文件太大，没有转文字';
        else {
          const out = path.join(cacheRoot, key, f.rel + '.txt');
          const s = await fs.stat(out).catch(() => null);
          if (!s || s.mtimeMs < f.mtime) {
            try {
              const text = officeToText(await fs.readFile(path.join(dir, f.rel)), f.ext);
              await fs.mkdir(path.dirname(out), { recursive: true });
              await fs.writeFile(out, text, 'utf8');
            } catch (e) { note = ` — 无法读取（${e.code === 'EBUSY' ? '文件正被打开' : e.message}）`; }
          }
          if (!note) note = ` — 文字版：${path.relative(projectDir, out).replace(/\\/g, '/')}`;
        }
      } else if (!READABLE.has(f.ext)) {
        note = ['doc', 'xls', 'ppt'].includes(f.ext) ? ' — 旧版 Office 格式，AI 读不了，可另存为新格式' : ['mp4', 'mov', 'mkv', 'avi', 'mp3', 'wav', 'm4a'].includes(f.ext) ? ' — 音视频，AI 不能直接看/听' : '';
      }
      lines.push(`- ${f.rel.replace(/\\/g, '/')}（${fmtSize(f.size)}）${note}`);
    }
    lines.push('');
    folders.push({ dir, count: files.length, truncated });
  }
  // 清掉已移除文件夹的缓存
  for (const d of await fs.readdir(cacheRoot).catch(() => [])) if (!keep.has(d)) await fs.rm(path.join(cacheRoot, d), { recursive: true, force: true }).catch(() => {});
  const indexRel = `${META}/参考资料索引.md`;
  await fs.writeFile(path.join(projectDir, indexRel), lines.join('\n'), 'utf8');
  return { indexRel, folders };
}

// ---------- 补丁：项目文件夹里直接放的 Word / Excel / PPT 也转成文字版 ----------
// 原来只转换"添加参考文件夹"挂上的外部文件夹；直接拷进项目里的 .docx，AI 读不了。
// 跳过工作台自己管理的文件夹，以及工作台从同名 .md 生成的 .docx（那些 AI 直接读 .md 就行）。
const PROJECT_SKIP_TOP = new Set(['图片', '最终文档', '历史图片', '视频', '画布']);
export async function prepareProjectOffice(projectDir, META = '.workbench') {
  const outRoot = path.join(projectDir, META, '项目内文字版');
  const { files } = await scanDir(projectDir);
  const list = [];
  for (const f of files) {
    if (!OFFICE.has(f.ext)) continue;
    const top = f.rel.split(/[\\/]/)[0];
    if (PROJECT_SKIP_TOP.has(top)) continue;
    const full = path.join(projectDir, f.rel);
    if (await fs.stat(full.replace(/\.(docx|xlsx|pptx)$/i, '.md')).then(() => true, () => false)) continue;
    const out = path.join(outRoot, f.rel + '.txt');
    let note = '';
    if (f.size > MAX_EXTRACT) note = '文件太大，没有转文字';
    else {
      const s = await fs.stat(out).catch(() => null);
      if (!s || s.mtimeMs < f.mtime) {
        try {
          const text = officeToText(await fs.readFile(full), f.ext);
          await fs.mkdir(path.dirname(out), { recursive: true });
          await fs.writeFile(out, text, 'utf8');
        } catch (e) { note = `无法读取（${e.code === 'EBUSY' ? '文件正被打开' : e.message}）`; }
      }
    }
    list.push({ rel: f.rel.replace(/\\/g, '/'), text: note ? '' : path.relative(projectDir, out).replace(/\\/g, '/'), note });
  }
  if (!list.length) return '';
  return `
## 项目文件夹里的 Word / Excel / PPT（已自动转成文字版）

你不能直接读 .docx / .xlsx / .pptx。需要看这些文件时，读右边的文字版（原件为准，不要修改原件）：

${list.map((x) => `- ${x.rel} → ${x.text ? `\`${x.text}\`` : x.note}`).join('\n')}
`;
}

// 写进工作说明 / 提示词的一段话
export function refGuide(dirs, indexRel) {
  if (!dirs.length) return '';
  return `
## 参考文件夹（用户挂载的资料，只读）

${dirs.map((d) => `- ${d}`).join('\n')}

- 这些文件夹里是用户的调研、设定、参考资料等。文件清单见 \`${indexRel}\`（Word / Excel / PPT 已转成文字版，路径写在清单里）。
- 用户的需求涉及资料、调研、设定、参考时，先看清单，再打开相关文件阅读；不需要时不要逐个通读，节省时间。
- 引用资料时说明出自哪个文件。
- 绝对不要修改、移动、删除或在这些文件夹里新建任何文件；产出仍然写在项目文件夹里。
`;
}
