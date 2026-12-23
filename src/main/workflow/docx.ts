import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zipStore(files: Array<{ name: string; data: Buffer | string }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    locals.push(lh, name, comp);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(0, 12);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const xmlEsc = (s: string) =>
  String(s)
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const xmlRun = (text: string, opts: { b?: boolean; code?: boolean; i?: boolean } = {}) =>
  `<w:r><w:rPr>${opts.code ? '<w:rStyle w:val="InlineCode"/>' : ''}${opts.b ? '<w:b/>' : ''}${opts.i ? '<w:i/>' : ''}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;

function xmlInline(text: string, base: { b?: boolean; i?: boolean } = {}): string {
  const out: string[] = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const clean = (s: string) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(xmlRun(clean(text.slice(last, m.index)), base));
    out.push(
      m[2] !== undefined
        ? xmlRun(clean(m[2]), { ...base, b: true })
        : xmlRun(m[3], { ...base, code: true })
    );
    last = re.lastIndex;
  }
  if (last < text.length) out.push(xmlRun(clean(text.slice(last)), base));
  return out.join('');
}

const xmlPara = (
  content: string,
  opts: { style?: string; ind?: number; spacingAfter?: number } = {}
) =>
  `<w:p><w:pPr>${opts.style ? `<w:pStyle w:val="${opts.style}"/>` : ''}${opts.ind ? `<w:ind w:left="${opts.ind}"/>` : ''}${opts.spacingAfter !== undefined ? `<w:spacing w:after="${opts.spacingAfter}"/>` : ''}</w:pPr>${content}</w:p>`;

function xmlTable(rows: string[][]): string {
  const cols = Math.max(...rows.map((r) => r.length));
  const w = Math.floor(9000 / Math.max(cols, 1));
  const tr = rows
    .map(
      (r, ri) =>
        `<w:tr>${Array.from(
          { length: cols },
          (_, ci) =>
            `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${ri === 0 ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEDE8"/>' : ''}</w:tcPr>${xmlPara(xmlInline(r[ci] ?? '', { b: ri === 0 }), { spacingAfter: 0 })}</w:tc>`
        ).join('')}</w:tr>`
    )
    .join('');
  return `<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${Array.from({ length: cols }, () => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${tr}</w:tbl>${xmlPara('', { spacingAfter: 0 })}`;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Microsoft YaHei" w:hAnsi="Microsoft YaHei" w:eastAsia="Microsoft YaHei" w:cs="Microsoft YaHei"/><w:sz w:val="22"/><w:lang w:eastAsia="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="300" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="100"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="23"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Prompt Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F1EC"/><w:spacing w:after="0" w:line="280" w:lineRule="auto"/><w:ind w:left="200" w:right="200"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="400"/></w:pPr><w:rPr><w:i/><w:color w:val="6B6862"/></w:rPr></w:style>
<w:style w:type="character" w:styleId="InlineCode"><w:name w:val="Inline Code"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F3F1EC"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="Grid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBBB3"/><w:left w:val="single" w:sz="4" w:color="BFBBB3"/><w:bottom w:val="single" w:sz="4" w:color="BFBBB3"/><w:right w:val="single" w:sz="4" w:color="BFBBB3"/><w:insideH w:val="single" w:sz="4" w:color="BFBBB3"/><w:insideV w:val="single" w:sz="4" w:color="BFBBB3"/></w:tblBorders></w:tblPr></w:style>
</w:styles>`;

export function markdownToDocxBuffer(md: string): Buffer {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const body: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
      i++;
      body.push(...code.map((c) => xmlPara(xmlRun(c || ' '), { style: 'Code' })), xmlPara('', { spacingAfter: 0 }));
      continue;
    }
    if (/^\s*\|/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      if (rows.length) body.push(xmlTable(rows));
      continue;
    }
    i++;
    const h = l.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      body.push(xmlPara(xmlInline(h[2]), { style: `Heading${Math.min(h[1].length, 4)}` }));
    } else if (/^\s*([-*+])\s+/.test(l)) {
      const indent = 360 + 240 * Math.floor((l.match(/^\s*/)?.[0].length ?? 0) / 2);
      body.push(xmlPara(xmlRun('• ') + xmlInline(l.replace(/^\s*[-*+]\s+/, '')), { ind: indent }));
    } else if (/^\s*\d+[.)、]\s+/.test(l)) {
      body.push(xmlPara(xmlInline(l.trim()), { ind: 360 }));
    } else if (/^>\s?/.test(l)) {
      body.push(xmlPara(xmlInline(l.replace(/^>\s?/, '')), { style: 'Quote' }));
    } else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l) || !l.trim()) {
      continue;
    } else {
      body.push(xmlPara(xmlInline(l)));
    }
  }

  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1300" w:bottom="1440" w:left="1300"/></w:sectPr></w:body></w:document>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

  return zipStore([
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rootRels },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: STYLES_XML },
    { name: 'word/_rels/document.xml.rels', data: rels },
  ]);
}

export async function syncDocxForMarkdown(mdFilePath: string): Promise<boolean> {
  const md = await fs.readFile(mdFilePath, 'utf8');
  const outPath = mdFilePath.replace(/\.md$/i, '.docx');
  try {
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, markdownToDocxBuffer(md));
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code || '';
    if (/EBUSY|EPERM|EACCES/.test(code)) return false;
    throw err;
  }
}
