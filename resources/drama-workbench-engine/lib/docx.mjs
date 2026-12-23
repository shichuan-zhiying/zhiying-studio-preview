// Markdown → Word（.docx），不依赖第三方库。
// 支持：标题、段落、**加粗**、`行内代码`、列表、引用、表格、代码块（提示词）、图片 ![名称](路径)。
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

// ---------- 最小 zip 写入 ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { if (zlib.crc32) return zlib.crc32(buf) >>> 0; let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files) { // files: [{ name, data: Buffer }]
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// ---------- XML 片段 ----------
const x = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const run = (text, { b, code, i } = {}) => `<w:r><w:rPr>${code ? '<w:rStyle w:val="InlineCode"/>' : ''}${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}</w:rPr><w:t xml:space="preserve">${x(text)}</w:t></w:r>`;

// 行内：**加粗**、`代码`，其余标记去掉
function inline(text, base = {}) {
  const out = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`)/g;
  let last = 0, m;
  const clean = (s) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(run(clean(text.slice(last, m.index)), base));
    out.push(m[2] !== undefined ? run(clean(m[2]), { ...base, b: true }) : run(m[3], { ...base, code: true }));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(run(clean(text.slice(last)), base));
  return out.join('');
}
const para = (content, { style, ind, spacingAfter } = {}) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${ind ? `<w:ind w:left="${ind}"/>` : ''}${spacingAfter !== undefined ? `<w:spacing w:after="${spacingAfter}"/>` : ''}</w:pPr>${content}</w:p>`;

function table(rows) {
  const cols = Math.max(...rows.map((r) => r.length));
  const w = Math.floor(9000 / cols);
  const tr = rows.map((r, ri) => `<w:tr>${Array.from({ length: cols }, (_, ci) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEDE8"/>' : ''}</w:tcPr>${para(inline(r[ci] ?? '', { b: ri === 0 }), { spacingAfter: 0 })}</w:tc>`).join('')}</w:tr>`).join('');
  return `<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${tr}</w:tbl>${para('', { spacingAfter: 0 })}`;
}

function pngSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  return { w: 1024, h: 1024 };
}
function imageXml(rid, id, name, buf) {
  const { w, h } = pngSize(buf);
  const maxW = 15 * 360000; // 15 厘米
  const cx = maxW, cy = Math.round(maxW * (h / Math.max(w, 1)));
  return `<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${x(name)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${x(name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei" w:cs="Microsoft YaHei"/><w:sz w:val="22"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="300" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Prompt Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F1EC"/><w:spacing w:after="0" w:line="280" w:lineRule="auto"/><w:ind w:left="200" w:right="200"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="400"/></w:pPr><w:rPr><w:i/><w:color w:val="6B6862"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="InlineCode"><w:name w:val="Inline Code"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F3F1EC"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBBB3"/><w:left w:val="single" w:sz="4" w:color="BFBBB3"/><w:bottom w:val="single" w:sz="4" w:color="BFBBB3"/><w:right w:val="single" w:sz="4" w:color="BFBBB3"/><w:insideH w:val="single" w:sz="4" w:color="BFBBB3"/><w:insideV w:val="single" w:sz="4" w:color="BFBBB3"/></w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

// md：Markdown 文本；baseDir：解析图片相对路径用
async function readInlinePng(baseDir, link, projectDir) {
  try {
    const file = path.resolve(baseDir || '.', decodeURI(link));
    if (!/\.png$/i.test(file)) return null;
    if (projectDir) {
      if (!file.startsWith(path.resolve(projectDir) + path.sep)) return null;
      const [root, image] = await Promise.all([fs.realpath(projectDir), fs.realpath(file)]);
      if (!image.startsWith(root + path.sep)) return null;
      if (!(await fs.lstat(file)).isFile()) return null;
    }
    return await fs.readFile(file);
  } catch { return null; }
}
export async function mdToDocx(md, baseDir, projectDir) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const body = [], media = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) { // 代码块（提示词）
      const code = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
      i++;
      body.push(...code.map((c) => para(run(c || ' '), { style: 'Code' })), para('', { spacingAfter: 0 }));
      continue;
    }
    if (/^\s*\|/.test(l)) { // 表格
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      if (rows.length) body.push(table(rows));
      continue;
    }
    i++;
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    const img = l.match(/^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/);
    if (h) body.push(para(inline(h[2]), { style: `Heading${Math.min(h[1].length, 4)}` }));
    else if (img) {
      const buf = await readInlinePng(baseDir, img[2], projectDir);
      if (buf) {
        const n = media.length + 1;
        media.push({ name: `word/media/image${n}.png`, data: buf, rid: `rIdImg${n}` });
        body.push(imageXml(`rIdImg${n}`, n, img[1] || `图片${n}`, buf));
      } else body.push(para(run(`［图片：${img[1]}］`, { i: true })));
    }
    else if (/^\s*([-*+])\s+/.test(l)) body.push(para(run('• ') + inline(l.replace(/^\s*[-*+]\s+/, '')), { ind: 360 + 240 * Math.floor((l.match(/^\s*/)[0].length) / 2) }));
    else if (/^\s*\d+[.)、]\s+/.test(l)) body.push(para(inline(l.trim()), { ind: 360 }));
    else if (/^>\s?/.test(l)) body.push(para(inline(l.replace(/^>\s?/, '')), { style: 'Quote' }));
    else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) continue;
    else if (!l.trim()) continue;
    else body.push(para(inline(l)));
  }

  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1300" w:bottom="1440" w:left="1300" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${media.map((m) => `<Relationship Id="${m.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${m.name.slice(5)}"/>`).join('')}</Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
  return zip([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/_rels/document.xml.rels', data: rels },
    ...media.map((m) => ({ name: m.name, data: m.data })),
  ]);
}

// 把 xxx.md 转成同目录的 xxx.docx。Word 正开着这个文件时写不进去，返回 false
export async function writeDocxFor(mdFile) {
  const md = await fs.readFile(mdFile, 'utf8');
  const out = mdFile.replace(/\.md$/i, '.docx');
  try { await fs.writeFile(out, await mdToDocx(md, path.dirname(mdFile))); return true; }
  catch (e) { if (/EBUSY|EPERM|EACCES/.test(e.code)) return false; throw e; }
}

// ---------- 读取 Word（.docx）里的文字：给 AI 看用户上传的 Word 文件 ----------
export function docxToText(buf) {
  // 找到 zip 中央目录，取出 word/document.xml
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('不是有效的 Word 文件');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10), csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), xlen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nlen).toString('utf8');
    if (name === 'word/document.xml') {
      const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
      const data = buf.slice(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
      const xml = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
      return xml
        .replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, '\t')
        .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
        .replace(/\n{3,}/g, '\n\n').trim();
    }
    off += 46 + nlen + xlen + clen;
  }
  throw new Error('Word 文件里没有找到正文');
}
