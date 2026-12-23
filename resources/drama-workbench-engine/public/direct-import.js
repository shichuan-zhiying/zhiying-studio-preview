// Local draft importer. No URL, host path, upload or model client is needed.
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const MAX_DRAFT = 2_000_000; // Matches lib/document-desk.mjs.
  const MAX_BINARY = 32 * MiB,
    MAX_TEXT = 6 * MiB;
  const limits = new Map([
    ['word/document.xml', 12 * MiB],
    ['word/styles.xml', 2 * MiB],
  ]);
  const wordError = '无法读取 Word 正文。请用 Word 或 WPS 重新另存为 .docx 文件。';
  const lockedWord = '文档可能有密码或使用了旧格式。请先另存为无密码的 .docx 文件。';
  const longText = '合并后的草稿超过 200 万字符。请将文档分成较短的章节再导入。';
  const binary = '这个文件不像纯文本。请先另存为 UTF-8 文本或 Word 文档。';
  const allowed = '.docx,.md,.markdown,.txt';
  const wordNS = new Set([
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'http://purl.oclc.org/ooxml/wordprocessingml/main',
  ]);
  class ImportIssue extends Error {}
  function ensure(condition, message = wordError) {
    if (!condition) throw new ImportIssue(message);
  }
  function starts(bytes, ...values) {
    return values.every((v, i) => bytes[i] === v);
  }
  function decodeText(bytes, xml = false) {
    const decode = (id) => new TextDecoder(id, { fatal: true }).decode(bytes);
    let text, encoding;
    const utf8 = starts(bytes, 239, 187, 191),
      le = starts(bytes, 255, 254),
      be = starts(bytes, 254, 255);
    if (!xml) {
      ensure(
        !starts(bytes, 80, 75, 3, 4) &&
          !starts(bytes, 208, 207, 17, 224) &&
          !starts(bytes, 137, 80, 78, 71) &&
          !starts(bytes, 37, 80, 68, 70) &&
          !starts(bytes, 71, 73, 70, 56) &&
          !starts(bytes, 255, 216, 255) &&
          !starts(bytes, 31, 139) &&
          !starts(bytes, 82, 73, 70, 70),
        binary,
      );
    }
    try {
      if (le || be) {
        encoding = le ? 'UTF-16 LE' : 'UTF-16 BE';
        text = decode(le ? 'utf-16le' : 'utf-16be');
      } else {
        try {
          text = decode('utf-8');
          encoding = 'UTF-8';
        } catch (err) {
          if (utf8 || xml) throw err;
          text = decode('gb18030');
          encoding = 'GB18030 / GBK';
        }
      }
    } catch {
      throw new ImportIssue(xml ? wordError : '无法识别文字编码。请将文档另存为 UTF-8 后再导入。');
    }
    ensure(!/[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/.test(text), xml ? wordError : binary);
    return { text: text.replace(/^\uFEFF/, '').replace(/\r\n?|\f/g, '\n'), encoding };
  }

  // DOCX is a ZIP archive. Follow the same central-directory layout as
  // lib/docx.mjs, reading only the document and its paragraph style names.
  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  function checksum(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  async function unpack(compressed, size, signal) {
    ensure(typeof DecompressionStream === 'function', '当前客户端无法解压 Word，请将正文另存为 .txt。');
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader(),
      output = new Uint8Array(size);
    const cancel = () => void reader.cancel().catch(() => {});
    signal?.addEventListener('abort', cancel, { once: true });
    let offset = 0;
    try {
      while (true) {
        signal?.throwIfAborted();
        const chunk = await reader.read();
        if (chunk.done) break;
        ensure(offset + chunk.value.length <= size);
        output.set(chunk.value, offset);
        offset += chunk.value.length;
      }
      ensure(offset === size);
      return output;
    } finally {
      signal?.removeEventListener('abort', cancel);
      if (offset !== size) cancel();
    }
  }

  async function wordParts(bytes, signal) {
    ensure(!starts(bytes, 208, 207, 17, 224), lockedWord);
    ensure(bytes.length >= 22 && bytes.length <= MAX_BINARY && starts(bytes, 80, 75, 3, 4));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (i) => view.getUint16(i, true),
      u32 = (i) => view.getUint32(i, true);
    const names = new TextDecoder('utf-8');
    let end = -1;
    for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 65557); p--) {
      if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === bytes.length) {
        end = p;
        break;
      }
    }
    ensure(end >= 0 && u16(end + 4) === 0 && u16(end + 6) === 0);
    const count = u16(end + 10),
      directory = u32(end + 16),
      directoryEnd = directory + u32(end + 12);
    ensure(count === u16(end + 8) && count > 0 && count <= 4096 && directoryEnd <= end);
    let p = directory;
    const parts = new Map();
    for (let index = 0; index < count; index++) {
      signal?.throwIfAborted();
      ensure(p + 46 <= directoryEnd && u32(p) === 0x02014b50);
      const n = u16(p + 28),
        next = p + 46 + n + u16(p + 30) + u16(p + 32);
      ensure(next <= directoryEnd);
      const name = n <= 24 ? names.decode(bytes.subarray(p + 46, p + 46 + n)) : '';
      if (limits.has(name)) {
        ensure(!parts.has(name));
        const method = u16(p + 10),
          packed = u32(p + 20),
          size = u32(p + 24),
          local = u32(p + 42);
        ensure((u16(p + 8) & 1) === 0, lockedWord);
        ensure(size <= limits.get(name), '这份 Word 的正文或样式过大。请分成几章，或另存为纯文本。');
        ensure((method === 0 || method === 8) && local + 30 <= directory && u32(local) === 0x04034b50);
        ensure((u16(local + 6) & 1) === 0 && u16(local + 8) === method && u16(local + 26) === n);
        const begin = local + 30 + n + u16(local + 28);
        ensure(
          begin + packed <= directory && names.decode(bytes.subarray(local + 30, local + 30 + n)) === name,
        );
        const data = bytes.subarray(begin, begin + packed);
        const out = method === 8 ? await unpack(data, size, signal) : data;
        ensure(out.length === size && checksum(out) === u32(p + 16));
        const xml = decodeText(out, true).text;
        ensure(!/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml));
        parts.set(name, xml);
      }
      p = next;
    }
    ensure(p === directoryEnd && parts.has('word/document.xml'));
    return { document: parts.get('word/document.xml'), styles: parts.get('word/styles.xml') || '' };
  }
  function wordMarkdown(parts) {
    const parse = (xml, root) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      const el = doc.documentElement;
      ensure(el.localName === root && wordNS.has(el.namespaceURI) && !doc.querySelector('parsererror'));
      return el;
    };
    const word = (node) => wordNS.has(node.namespaceURI);
    const val = (node, key = 'val') => node?.getAttributeNS(node.namespaceURI, key) || '';
    const one = (el, tag) => el && Array.from(el.children).find((t) => word(t) && t.localName === tag);
    const heading = (name) => {
      const key = name.toLowerCase().replace(/\s/g, '');
      if (key === 'title' || key === '标题') return 1;
      if (key === 'subtitle' || key === '副标题') return 2;
      const n = /^(?:heading|标题)([1-9])$/.exec(key);
      return n ? Math.min(+n[1], 6) : 0;
    };
    const level = (pr) => {
      const n = val(one(pr, 'outlineLvl'));
      return /^[0-8]$/.test(n) ? Math.min(+n + 1, 6) : 0;
    };
    const styles = new Map();
    if (parts.styles) {
      const root = parse(parts.styles, 'styles');
      for (const el of root.children) {
        if (!word(el) || el.localName !== 'style') continue;
        const id = val(el, 'styleId');
        const n = level(one(el, 'pPr')) || heading(val(one(el, 'name'))) || heading(id);
        if (id && n) styles.set(id, n);
      }
    }
    const body = one(parse(parts.document, 'document'), 'body');
    ensure(body);
    const paragraph = (elem, inCell = false) => {
      const text = [];
      function inline(parent, depth = 0) {
        ensure(depth < 96);
        for (const child of parent.children) {
          if (!word(child)) continue;
          const tag = child.localName;
          if (tag === 't') text.push(child.textContent);
          else if (tag === 'tab') text.push('\t');
          else if (tag === 'br' || tag === 'cr') text.push('\n');
          else if (tag === 'noBreakHyphen') text.push('\u2011');
          else if (
            [
              'r',
              'sdt',
              'sdtContent',
              'hyperlink',
              'smartTag',
              'ins',
              'moveTo',
              'fldSimple',
              'customXml',
              'dir',
              'bdo',
            ].includes(tag)
          )
            inline(child, depth + 1);
        }
      }
      inline(elem);
      const raw = text.join('');
      if (inCell || !raw.trim()) return raw;
      const pr = one(elem, 'pPr'),
        style = val(one(pr, 'pStyle'));
      const h = level(pr) || styles.get(style) || heading(style);
      if (h) return '#'.repeat(h) + ' ' + raw.trim();
      const num = one(pr, 'numPr');
      if (num) {
        const indent = Number(val(one(num, 'ilvl'))) || 0;
        return '  '.repeat(Math.max(0, Math.min(6, indent))) + '- ' + raw.trim();
      }
      if (/^quote$|^引用$/i.test(style)) return '> ' + raw;
      return raw;
    };
    let tableCount = 0;
    function table(el) {
      const rows = [];
      let width = 0;
      for (const tr of el.children) {
        if (!word(tr) || tr.localName !== 'tr') continue;
        const row = [];
        for (const tc of tr.children) {
          if (!word(tc) || tc.localName !== 'tc') continue;
          const lines = Array.from(tc.getElementsByTagNameNS(tc.namespaceURI, 'p'), (p) =>
            paragraph(p, true).trim(),
          );
          row.push(lines.filter(Boolean).join('<br>').replace(/\n/g, '<br>').replace(/\|/g, '\\|'));
          const span = Number(val(one(one(tc, 'tcPr'), 'gridSpan'))) || 1;
          ensure(
            Number.isInteger(span) && span > 0 && span <= 128 && row.length + span - 1 <= 128,
            '表格过宽。请将宽表拆成几张较小的表再导入。',
          );
          for (let i = 1; i < span; i++) row.push('');
        }
        if (row.length) rows.push(row);
        width = Math.max(width, row.length);
        ensure(rows.length * width <= 120000, '表格过大，请分成较小的表再导入。');
      }
      if (!width || !rows.some((r) => r.some(Boolean))) return '';
      tableCount++;
      const line = (r) => '| ' + Array.from({ length: width }, (_, i) => r[i] || '').join(' | ') + ' |';
      rows.splice(1, 0, Array(width).fill('---'));
      return rows.map(line).join('\n');
    }
    const blocks = [];
    let length = 0;
    function walk(el, depth = 0) {
      ensure(depth < 64);
      for (const node of el.children) {
        if (!word(node)) continue;
        const tag = node.localName;
        if (['sdt', 'sdtContent', 'customXml', 'ins', 'moveTo'].includes(tag)) walk(node, depth + 1);
        const block = tag === 'p' ? paragraph(node) : tag === 'tbl' ? table(node) : '';
        if (!block.trim()) continue;
        length += block.length + (blocks.length ? 2 : 0);
        ensure(length <= MAX_DRAFT, longText);
        blocks.push(block);
      }
    }
    walk(body);
    return { text: blocks.join('\n\n'), tableCount };
  }

  async function readFile(file, signal) {
    const suffix = /\.(docx|md|markdown|txt)$/i.exec(file.name)?.[1]?.toLowerCase();
    ensure(
      suffix,
      /\.doc$/i.test(file.name)
        ? '请在 Word 或 WPS 中把 .doc 另存为 .docx 后再导入。'
        : '请选择 Word 文档（.docx）、Markdown（.md）或纯文本（.txt）。',
    );
    const isWord = suffix === 'docx',
      max = isWord ? MAX_BINARY : MAX_TEXT;
    ensure(file.size > 0, '文件是空的，请选择有正文的文档。');
    ensure(file.size <= max, '文件超过 ' + max / MiB + ' MB。请先删除大图片，或按章节拆分后再导入。');
    signal?.throwIfAborted();
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      throw new ImportIssue('无法读取文件。请确认它已下载到本机，仍在原位置且可打开。');
    }
    ensure(bytes.length === file.size, '读取期间文件发生变化。请重新选择文件。');
    signal?.throwIfAborted();
    let result;
    if (isWord) {
      try {
        result = { ...wordMarkdown(await wordParts(bytes, signal)), type: 'Word' };
      } catch (err) {
        if (err instanceof ImportIssue || signal?.aborted) throw err;
        throw new ImportIssue(wordError);
      }
    } else {
      result = { ...decodeText(bytes), type: suffix === 'txt' ? '纯文本' : 'Markdown' };
    }
    ensure(
      result.text.trim(),
      isWord ? '没有提取到正文。纯图片或扫描件需要先转换成可编辑文字。' : '没有找到可导入的文字。',
    );
    ensure(result.text.length <= MAX_DRAFT, longText);
    // Preserve image markers as text. The subsequent Word export must not
    // follow paths that appeared in an imported Markdown or text document.
    result.text = result.text.replace(/^([ \t]*)(!\[[^\]\n]*\]\([^\n)]*\))[ \t]*$/gm, (_, spaces, mark) => {
      result.links = true;
      return spaces + '\\' + mark;
    });
    result.chars = result.text.replace(/\s/g, '').length;
    return result;
  }

  function prepareEdit(original, body, mode = 'append', caret = 0) {
    let at =
      mode === 'insert' ? Math.max(0, Math.min(original.length, Math.trunc(caret) || 0)) : original.length;
    // A DOM selection offset counts UTF-16 code units. Keep emoji pairs together.
    if (/[\uD800-\uDBFF]/.test(original[at - 1] || '') && /[\uDC00-\uDFFF]/.test(original[at] || '')) at++;
    // A heading or table pasted in the middle of a line must remain a block.
    // Single-line plain text is inserted exactly at the caret.
    const block = mode === 'append' || body.includes('\n') || /^(?:#{1,6}\s|\||>\s)/.test(body);
    function gap(a, b) {
      if (!block || !a || !b) return '';
      const ending = a.endsWith('\n\n') ? 2 : a.endsWith('\n') ? 1 : 0;
      const start = b.startsWith('\n\n') ? 2 : b.startsWith('\n') ? 1 : 0;
      return '\n'.repeat(Math.max(0, 2 - ending - start));
    }
    const insert = gap(original.slice(0, at), body) + body + gap(body, original.slice(at));
    ensure(original.length + insert.length <= MAX_DRAFT, longText);
    return { at, insert, value: original.slice(0, at) + insert + original.slice(at) };
  }
  const mounts = new WeakMap();
  let current = null;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  function icon(name, size = 16) {
    const shapes = {
      file: 'M6 3h7l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM13 3v5h4M7 12h5M7 16h3M21 12v6m-2-2 2 2 2-2',
      close: 'M6 6l12 12M6 18 18 6',
      left: 'M15 6l-6 6 6 6',
      right: 'M9 6l6 6-6 6',
      warning: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.2',
      check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
      append: 'M5 5h14M5 10h9M5 15h5m8-2v8m-4-4h8',
      insert: 'M9 4h6m-3 0v16m-3 0h6M3 9h5M3 14h5M16 9h5m-5 5h5',
      undo: 'M9 5 4 10l5 5m-5-5h10a6 6 0 0 1 0 12',
      reload: 'M4 11a8 8 0 1 1 1.8 6M4 5v6h6',
      spinner: 'M20 12a8 8 0 1 1-8-8',
    };
    const ns = 'http://www.w3.org/2000/svg',
      svg = document.createElementNS(ns, 'svg'),
      path = document.createElementNS(ns, 'path');
    for (const [k, v] of Object.entries({
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': true,
    }))
      svg.setAttribute(k, String(v));
    path.setAttribute('d', shapes[name]);
    svg.append(path);
    if (name === 'spinner') svg.classList.add('di-spin');
    return svg;
  }
  function button(label, cls, glyph, action, only = false) {
    const n = el('button', cls);
    n.type = 'button';
    if (glyph) n.append(icon(glyph));
    if (!only) n.append(label);
    else {
      n.title = label;
      n.setAttribute('aria-label', label);
    }
    n.addEventListener('click', action);
    return n;
  }
  function markInput(target) {
    target.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function insertInto(target, source, edit) {
    target.focus({ preventScroll: true });
    target.setSelectionRange(edit.at, edit.at);
    // Chromium can dispatch one input per line. Notify the draft editor only
    // after the complete import, so it never stages intermediate fragments.
    const batch = (e) => e.stopImmediatePropagation();
    target.addEventListener('input', batch, true);
    const short = edit.insert.length <= 32768 && edit.insert.split('\n', 202).length <= 200;
    let native = false;
    try {
      // Preserve native undo for short documents. Insert larger texts in a
      // single operation, with an explicit undo control below the toolbar.
      if (short && document.activeElement === target && typeof document.execCommand === 'function') {
        try {
          document.execCommand('insertText', false, edit.insert);
        } catch {}
        native = target.value === edit.value;
      }
      if (target.value === source) target.setRangeText(edit.insert, edit.at, edit.at, 'end');
      if (target.value !== edit.value) {
        target.value = source;
        throw new ImportIssue('编辑器未能完整插入文字，已保留原稿。请将文件拆分后重试。');
      }
    } finally {
      target.removeEventListener('input', batch, true);
    }
    markInput(target);
    return native;
  }

  function pages(text) {
    const chunks = [];
    for (let i = 0; i < text.length;) {
      let stop = Math.min(i + 10000, text.length);
      if (stop < text.length) {
        const newline = text.slice(stop - 1500, stop).lastIndexOf('\n');
        if (newline >= 0) stop = stop - 1500 + newline + 1;
        if (/[\uD800-\uDBFF]/.test(text[stop - 1])) stop--;
      }
      chunks.push(text.slice(i, stop));
      i = stop;
    }
    return chunks;
  }

  function preview(panel, snapshot, info, close, apply) {
    const meta = el('div', 'di-preview-head');
    const details = [
      info.type,
      info.encoding,
      info.chars.toLocaleString() + ' 字',
      info.tableCount ? info.tableCount + ' 个表格' : '',
    ];
    meta.append(el('strong', null, '正文预览'), el('span', null, details.filter(Boolean).join(' · ')));
    const paper = el('pre', 'di-paper');
    paper.tabIndex = 0;
    paper.setAttribute('aria-label', '文件文字预览');
    const chunks = pages(info.text);
    let page = 0;
    const count = el('span', 'di-pageno');
    const prev = button('上一页', 'di-icon', 'left', () => turn(page - 1), true);
    const next = button('下一页', 'di-icon', 'right', () => turn(page + 1), true);
    function turn(value) {
      page = value;
      paper.textContent = chunks[page];
      paper.scrollTop = 0;
      count.textContent = page + 1 + ' / ' + chunks.length;
      prev.disabled = page === 0;
      next.disabled = page === chunks.length - 1;
    }
    if (chunks.length > 1) {
      const pager = el('div', 'di-pager');
      pager.append(prev, count, next);
      meta.append(pager);
    }
    turn(0);
    const body = el('div', 'di-contents');
    body.append(meta, paper);
    if (info.type === 'Word' || info.links) {
      const text = info.links
        ? '图片链接按文字保留，不读取外部图片。'
        : '只提取正文和表格，不导入图片、页眉或页脚。';
      body.append(el('p', 'di-tip', text));
    }
    const hasText = snapshot.value.length > 0;
    const group = el('div', 'di-modes'),
      explain = el('p', 'di-explain');
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', '导入位置');
    let mode = 'append';
    const commit = button('', 'di-confirm', null, () => apply(mode));
    commit.dataset.importApply = '';
    const at = snapshot.end;
    let line = 1;
    for (let i = 0; i < at; i++) if (snapshot.value.charCodeAt(i) === 10) line++;
    const desc =
      snapshot.end !== snapshot.start
        ? '插在选区之后，保留选中的文字。'
        : '插在第 ' + line.toLocaleString() + ' 行光标处，保留前后文字。';
    function choose(value) {
      mode = value;
      explain.textContent = mode === 'append' ? '保留已有内容，在末尾另起一段。' : desc;
      commit.textContent = !hasText ? '导入到草稿' : mode === 'append' ? '追加到草稿' : '插入到草稿';
      commit.append(icon('right', 14));
      try {
        prepareEdit(snapshot.value, info.text, mode, at);
        commit.disabled = false;
      } catch (err) {
        commit.disabled = true;
        explain.textContent = err.message;
      }
      explain.classList.toggle('di-warn', commit.disabled);
    }
    if (hasText) {
      for (const [value, label] of [
        ['append', '追加到末尾'],
        ['insert', '插入光标处'],
      ]) {
        const wrap = el('label', 'di-option'),
          radio = el('input');
        radio.type = 'radio';
        radio.name = 'di-position';
        radio.value = value;
        radio.checked = value === 'append';
        radio.addEventListener('change', () => {
          if (radio.checked) choose(value);
        });
        wrap.append(radio, icon(value), el('span', null, label));
        group.append(wrap);
      }
      const row = el('div', 'di-position');
      row.append(group, explain);
      body.append(row);
      explain.setAttribute('aria-live', 'polite');
    }
    choose('append');
    const footer = el('footer', 'di-footer');
    const tip = el('p', 'di-shortcut');
    tip.append('导入后可编辑，按 ', el('kbd', null, 'Ctrl + S'), ' 保存正文');
    footer.append(tip, button('取消', 'di-cancel', null, close), commit);
    panel.replaceChildren(body, footer);
  }
  function mount(input, toolbar) {
    if (!(input instanceof HTMLTextAreaElement) || !(toolbar instanceof HTMLElement)) return null;
    const earlier = mounts.get(input);
    if (earlier) {
      earlier.attach(toolbar);
      return earlier.button;
    }

    let bar,
      handlers,
      pendingPicker = null,
      revision = 0,
      note = null,
      dragDepth = 0,
      fallbackUndo = null;
    const picker = el('input', 'di-picker');
    picker.type = 'file';
    picker.accept = allowed;
    picker.hidden = true;
    picker.tabIndex = -1;
    picker.dataset.importFile = '';
    picker.setAttribute('aria-hidden', 'true');
    const open = button('导入文档', 'di-open', 'file', select);
    open.title = '选择 Word、Markdown 或 TXT 文件，也可直接拖到编辑区';
    open.dataset.directImport = '';
    open.setAttribute('aria-haspopup', 'dialog');
    const writable = () => input.isConnected && !input.readOnly && !input.disabled;
    const owner = () => (typeof docDesk !== 'undefined' ? docDesk.active() : null);
    const snapshot = () => ({
      value: input.value,
      start: input.selectionStart,
      end: input.selectionEnd,
      revision,
      owner: owner(),
    });
    const clear = () => {
      note?.remove();
      note = null;
    };
    function notify(message, restore = null) {
      if (!bar.isConnected) return;
      clear();
      note = el('div', 'di-notice' + (restore ? '' : ' di-warn'));
      note.setAttribute('role', restore ? 'status' : 'alert');
      note.append(icon(restore ? 'check' : 'warning'), el('span', null, message));
      if (restore) note.append(button('撤销导入', 'di-undo', 'undo', restore));
      note.append(button('关闭提示', 'di-icon', 'close', clear, true));
      bar.after(note);
    }
    function select() {
      if (!writable()) {
        notify('正在保存当前文档，请稍后再导入。');
        return;
      }
      pendingPicker = snapshot();
      picker.value = '';
      picker.click();
    }
    function read(files, original = snapshot()) {
      if (!input.isConnected || !files.length) return;
      if (!writable()) {
        notify('正在保存当前文档，请稍后再导入。');
        return;
      }
      current?.dismiss();
      const matches = () =>
        input.value === original.value && revision === original.revision && owner() === original.owner;
      const controller = new AbortController(),
        signal = controller.signal;
      const file = files[0],
        dlg = el('dialog', 'di-dialog');
      dlg.id = 'di-import-dialog';
      dlg.setAttribute('aria-labelledby', 'di-title');
      const sheet = el('section', 'di-sheet'),
        header = el('header', 'di-header'),
        title = el('h2', null, '导入文档');
      title.id = 'di-title';
      title.tabIndex = -1;
      const filename = el(
        'p',
        'di-filename',
        files.length > 1 ? '已选择 ' + files.length + ' 个文件' : file.name,
      );
      filename.title = filename.textContent;
      const identity = el('div', 'di-identity');
      identity.append(title, filename);
      const ext = file.name.split('.').pop().toLowerCase();
      const badge = el(
        'span',
        'di-file-mark',
        ext === 'docx' || ext === 'doc'
          ? 'W'
          : ext === 'txt'
            ? 'T'
            : ext === 'md' || ext === 'markdown'
              ? 'M'
              : '?',
      );
      badge.setAttribute('aria-hidden', 'true');
      badge.dataset.type = ext;
      const panel = el('div', 'di-panel');
      const loading = el('div', 'di-loading');
      loading.setAttribute('role', 'status');
      loading.append(icon('spinner', 18), '正在本机读取文档…', button('取消', 'di-cancel', null, close));
      panel.append(loading);
      header.append(badge, identity, button('关闭', 'di-icon', 'close', close, true));
      sheet.append(header, panel);
      dlg.append(sheet);

      // A detached editor must not receive a delayed result after changing
      // projects or tabs. A second drop also supersedes an in-flight read.
      const watch = new MutationObserver(() => {
        if (!input.isConnected || !dlg.isConnected) dismiss();
      });
      const session = { dismiss };
      current = session;
      function dismiss() {
        if (current !== session) return;
        current = null;
        controller.abort();
        watch.disconnect();
        if (dlg.open) dlg.close();
        dlg.remove();
      }
      function close() {
        if (current !== session) return;
        dismiss();
        if (writable()) input.focus({ preventScroll: true });
      }
      function problem(message) {
        if (current !== session) return;
        const error = el('div', 'di-error');
        error.setAttribute('role', 'alert');
        const detail = el('div');
        detail.append(el('strong', null, '未修改草稿'), el('p', null, message));
        error.append(icon('warning', 18), detail);
        const actions = el('footer', 'di-footer');
        actions.append(
          button('取消', 'di-cancel', null, close),
          button('重新选择', 'di-confirm', 'reload', () => {
            dismiss();
            select();
          }),
        );
        panel.replaceChildren(error, actions);
      }
      function apply(info, mode) {
        if (current !== session) return;
        if (!writable() || !matches()) {
          problem('编辑区内容已变化。请重新选择文件，确认插入位置。');
          return;
        }
        try {
          const edit = prepareEdit(original.value, info.text, mode, original.end);
          dismiss();
          const native = insertInto(input, original.value, edit);
          const applied = revision;
          const restore = () => {
            if (
              !writable() ||
              revision !== applied ||
              input.value !== edit.value ||
              owner() !== original.owner
            )
              return;
            clear();
            input.setRangeText('', edit.at, edit.at + edit.insert.length, 'end');
            input.setSelectionRange(original.start, original.end);
            markInput(input);
            input.focus();
          };
          if (!native) fallbackUndo = restore;
          notify(
            '已' +
              (original.value.length ? (mode === 'append' ? '追加' : '插入') : '导入') +
              ' ' +
              info.chars.toLocaleString() +
              ' 字到草稿，按 Ctrl + S 保存正文。',
            restore,
          );
        } catch (err) {
          const message = err instanceof ImportIssue ? err.message : '未能插入正文，请检查当前编辑区后重试。';
          if (current === session) problem(message);
          else notify(message);
        }
      }
      dlg.addEventListener('cancel', (e) => {
        e.preventDefault();
        close();
      });
      dlg.addEventListener('close', dismiss);
      dlg.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault();
      });
      let outside = false;
      dlg.addEventListener('pointerdown', (e) => {
        outside = e.target === dlg;
      });
      dlg.addEventListener('click', (e) => {
        if (outside && e.target === dlg) close();
        outside = false;
      });
      for (const name of ['dragover', 'drop'])
        dlg.addEventListener(name, (e) => {
          if (!carriesFile(e)) return;
          e.preventDefault();
          e.stopPropagation();
          if (name === 'drop') read(Array.from(e.dataTransfer.files));
        });
      document.body.append(dlg);
      dlg.showModal();
      title.focus({ preventScroll: true });
      watch.observe(document.body, { childList: true, subtree: true });
      if (files.length !== 1) {
        problem('一次只能导入一份文档，请选择一个文件。');
        return;
      }
      readFile(file, signal)
        .then((info) => {
          if (current !== session || !input.isConnected) return;
          if (!matches()) {
            problem('读取时编辑区已变化，请重新选择文件。');
            return;
          }
          preview(panel, original, info, close, (mode) => apply(info, mode));
        })
        .catch((err) => {
          if (!signal.aborted)
            problem(err instanceof ImportIssue ? err.message : '读取失败，请确认文档已在本机正常打开。');
        });
    }
    function carriesFile(e) {
      return (
        !!e.dataTransfer &&
        (Array.from(e.dataTransfer.types || []).includes('Files') || !!e.dataTransfer.files?.length)
      );
    }
    function drag(e) {
      if (!carriesFile(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'drop') {
        dragDepth = 0;
        input.classList.remove('di-drag');
        read(Array.from(e.dataTransfer.files));
        return;
      }
      if (e.type === 'dragenter') dragDepth++;
      if (e.type === 'dragleave') dragDepth = Math.max(0, dragDepth - 1);
      if (e.type === 'dragover') e.dataTransfer.dropEffect = 'copy';
      input.classList.toggle('di-drag', dragDepth > 0 || e.type === 'dragover');
    }
    function attach(next) {
      if (next !== bar) {
        handlers?.abort();
        handlers = new AbortController();
        bar = next;
        for (const target of [input, bar])
          for (const name of ['dragenter', 'dragleave', 'dragover', 'drop']) {
            target.addEventListener(name, drag, { signal: handlers.signal });
          }
      }
      if (open.parentElement !== bar) bar.append(open);
      if (picker.parentElement !== bar) bar.append(picker);
    }
    picker.addEventListener('change', () => {
      const files = Array.from(picker.files || []),
        point = pendingPicker || snapshot();
      pendingPicker = null;
      picker.value = '';
      read(files, point);
    });
    picker.addEventListener('cancel', () => {
      pendingPicker = null;
    });
    input.addEventListener('input', () => {
      revision++;
      fallbackUndo = null;
      clear();
    });
    input.addEventListener('keydown', (e) => {
      if (
        fallbackUndo &&
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        !e.isComposing &&
        e.key.toLowerCase() === 'z'
      ) {
        e.preventDefault();
        e.stopPropagation();
        fallbackUndo();
      }
    });
    attach(toolbar);
    mounts.set(input, { button: open, attach });
    return open;
  }
  globalThis.directImport = Object.freeze({ mount, readFile, wordParts, prepareEdit });
})();
