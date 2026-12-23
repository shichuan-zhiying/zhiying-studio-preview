// The reader renders a view over the saved Markdown. Copy and edit use the original source.
const docDesk = (() => {
  const editors = new Map();
  let request = 0;
  const identity = (name, key) => JSON.stringify([name, key]);
  const active = () => (P && view === 'doc' ? editors.get(identity(P.name, edKey)) : null);
  const isCurrent = (d) => d && active() === d;
  const endpoint = (name, key, action = 'doc-workspace') =>
    '/api/projects/' + enc(name) + '/' + action + '?key=' + enc(key);
  const timeLabel = (id) => id.slice(0, 10) + ' ' + id.slice(11, 19).replace(/-/g, ':');
  function localDate(id) {
    const dt = new Date(timeLabel(id).replace(' ', 'T') + 'Z');
    return isNaN(dt)
      ? timeLabel(id)
      : dt.toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        });
  }
  function setStatus(d, message, error = false) {
    if (!d) return;
    d.status = message;
    d.error = error;
    if (!isCurrent(d)) return;
    const el = $('#editStatus');
    if (el) {
      el.textContent = message;
      el.classList.toggle('desk-warn', error);
    }
  }
  async function load(key, highlight) {
    const name = P.name,
      id = identity(name, key),
      order = ++request;
    const old = editors.get(id);
    if (old?.timer) flush(old);
    if (old?.queue) await old.queue;
    try {
      const value = await api(endpoint(name, key));
      if (request !== order || P?.name !== name || view !== 'doc' || edKey !== key) return;
      const prev = edText,
        raw = value.draft;
      const d = old || {
        name,
        key,
        source: null,
        origin: '',
        overall: '',
        notes: [],
        dirty: false,
        version: 0,
      };
      if (!old || (!d.dirty && !edRaw)) {
        d.source = raw?.text ?? null;
        d.overall = raw?.overall || '';
        d.notes = raw?.notes || [];
        d.origin = raw?.base || value.base;
      }
      if (d.source === value.text) d.source = null;
      d.base = value.base;
      d.text = value.text;
      d.history = value.history;
      d.ready = true;
      editors.set(id, d);
      edPrev = highlight ? prev : null;
      edText = value.text;
      markSeen(key);
      renderSide();
      if (!edRaw) renderEditor();
      else if (d.source !== null && d.origin !== d.base) setStatus(d, '原文有更新，离开编辑可查看新版', true);
      if (value.draftError) toast('读取历史草稿失败，请检查项目目录中的编辑草稿');
      refreshTools();
    } catch (e) {
      if (order === request && P?.name === name && view === 'doc' && edKey === key) {
        const el = $('#docInner');
        if (el)
          el.innerHTML =
            '<div class="desk-warning">无法读取正文。' +
            esc(e.message) +
            ' <button type="button" onclick="loadDoc(edKey,false)">重试</button></div>';
      }
    }
  }
  function packet(d) {
    return {
      text: d.source,
      base: d.origin || d.base,
      overall: d.overall,
      notes: d.notes.map((n) => ({ ...n })),
    };
  }
  function flush(d) {
    if (!d?.ready) return;
    clearTimeout(d.timer);
    d.timer = null;
    if (!d.dirty) return d.queue;
    const version = d.version,
      body = packet(d);
    d.queue = Promise.resolve(d.queue)
      .then(() => api(endpoint(d.name, d.key), { body }))
      .then(() => {
        if (d.version !== version) return;
        d.dirty = false;
        setStatus(d, d.source === null ? (d.overall || d.notes.length ? '批注已暂存' : '') : '草稿已暂存');
      })
      .catch(() => setStatus(d, '暂存失败，请复制文本后重试', true));
    return d.queue;
  }
  function mark(d, now = false) {
    if (!d?.ready) return;
    d.version++;
    d.dirty = true;
    clearTimeout(d.timer);
    setStatus(d, '正在暂存…');
    if (now) return flush(d);
    d.timer = setTimeout(() => flush(d), 240);
  }
  function setNotes(notes) {
    const d = active();
    if (!d) return;
    d.notes = notes;
    mark(d, true);
  }
  function setOverall(text) {
    const d = active();
    if (!d) return;
    d.overall = text;
    mark(d);
  }
  function leave() {
    const d = active();
    if (d?.timer) flush(d);
  }
  window.addEventListener('blur', leave);
  window.addEventListener('pagehide', () => {
    for (const d of editors.values())
      if (d.timer) {
        clearTimeout(d.timer);
        fetch(endpoint(d.name, d.key), {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(packet(d)),
        }).catch(() => {});
      }
  });
  function refreshTools() {
    const d = active(),
      tool = $('#editStatus'),
      banner = $('#editBanner'),
      btn = $('#rawBtn'),
      history = $('#editHistory');
    if (btn) btn.disabled = !d?.ready || !!d.busy;
    if (history) {
      history.hidden = edRaw || !d?.history?.length;
      history.title = '查看此前 ' + (d?.history?.length || 0) + ' 个不同版本';
    }
    if (tool) setStatus(d, d?.status || '', d?.error);
    if (!banner) return;
    banner.hidden = !d?.ready || d.source === null || edRaw;
    if (!banner.hidden) {
      banner.innerHTML =
        '<span>' +
        (d.base !== d.origin ? '正文已更新。旧草稿仍保留，可先对照新版。' : '上次的修改还没写入正文。') +
        '</span><button onclick="toggleRaw()">继续编辑</button><button class="ghost" onclick="docDesk.discard()">丢弃草稿</button>';
    }
    if (!d?.ready) {
      const panel = $('#notes');
      if (panel) panel.inert = true;
    }
  }
  function mountRaw(box) {
    const d = active();
    if (!d?.ready) return;
    box.innerHTML =
      '<div class="desk-editor-label"><span>编辑 Markdown 原文</span><span>Ctrl + S 保存正文</span></div><textarea class="raw" id="rawText" aria-label="文档正文" spellcheck="false"></textarea>';
    const t = $('#rawText');
    t.value = d.source ?? edText;
    t.addEventListener('input', () => {
      d.source = t.value === d.text ? null : t.value;
      mark(d);
    });
    t.addEventListener('blur', () => {
      if (d.timer) flush(d);
    });
    t.addEventListener('keydown', (e) => {
      if (!e.isComposing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        save();
      }
    });
    requestAnimationFrame(() => {
      if (t.isConnected) t.focus({ preventScroll: true });
    });
  }
  async function discard() {
    const d = active();
    if (!d || !confirm('丢弃未保存的正文修改？已保存的版本和批注会保留。')) return;
    d.source = null;
    d.origin = d.base;
    await mark(d, true);
    if (isCurrent(d)) {
      renderEditor();
      toast(d.dirty ? '暂存文件未能更新，请重试' : '已丢弃草稿');
    }
  }
  function toggle() {
    const d = active();
    if (!d?.ready || d.busy) return;
    if (edRaw) leave();
    else if (d.source === null) d.origin = d.base;
    else if (d.origin !== d.base) {
      return compare(d, d.source, '之前的编辑草稿', '继续编辑这份草稿');
    }
    edRaw = !edRaw;
    hidePop();
    renderEditor();
  }
  async function save() {
    const d = active(),
      input = $('#rawText');
    if (!d?.ready || d.busy || !input) return;
    const value = input.value;
    if (!value.trim() && d.text.trim() && !confirm('正文将被清空，仍要保存吗？可在历史版本中找回。')) return;
    d.busy = true;
    input.readOnly = true;
    const saveBtn = $('#saveEd');
    if (saveBtn) saveBtn.disabled = true;
    try {
      d.source = value;
      await mark(d, true);
      setStatus(d, '正在保存正文…');
      const result = await api(endpoint(d.name, d.key, 'doc'), {
        method: 'PUT',
        body: { base: d.origin || d.base, text: value },
      });
      d.text = value;
      d.base = result.base;
      d.source = null;
      d.origin = result.base;
      await mark(d, true);
      if (!isCurrent(d)) return;
      edRaw = false;
      await refresh();
      if (!isCurrent(d)) return;
      await loadDoc(d.key, true);
      toast('正文已保存');
    } catch (e) {
      if (!isCurrent(d)) return;
      setStatus(d, '正文未保存，草稿仍在', true);
      if (e.message.includes('原文已更新')) {
        edRaw = false;
        await loadDoc(d.key, false);
        if (isCurrent(d) && d.source !== null) compare(d, d.source, '你刚才编辑的内容', '继续编辑这份草稿');
      } else toast(e.message);
    } finally {
      input.readOnly = false;
      d.busy = false;
      if (saveBtn) saveBtn.disabled = false;
      if (isCurrent(d)) refreshTools();
    }
  }
  function modal(title, content, actions = '') {
    const dlg = document.createElement('dialog');
    dlg.className = 'desk-dialog';
    dlg.innerHTML =
      '<header><strong>' +
      esc(title) +
      '</strong><button class="ghost" data-close aria-label="关闭">关闭</button></header><div class="desk-dialog-content">' +
      content +
      '</div>' +
      (actions ? '<footer>' + actions + '</footer>' : '');
    dlg.querySelector('[data-close]').onclick = () => dlg.close();
    dlg.onclose = () => dlg.remove();
    document.body.append(dlg);
    dlg.showModal();
    return dlg;
  }
  function compare(d, text, label, action) {
    if (!isCurrent(d)) return;
    const dlg = modal(
      '对照正文',
      '<div class="desk-compare"><div><b>当前正文</b><pre>' +
        esc(d.text) +
        '</pre></div><div><b>' +
        esc(label) +
        '</b><pre>' +
        esc(text) +
        '</pre></div></div>',
      '<span>先放入编辑器，点保存后才会更新正文。</span><button data-apply class="primary">' +
        esc(action) +
        '</button>'
    );
    dlg.querySelector('[data-apply]').onclick = () => {
      if (!isCurrent(d)) return dlg.close();
      if (d.source !== null && d.source !== text && !confirm('用此版本替换正在编辑的草稿？')) return;
      d.source = text;
      d.origin = d.base;
      edRaw = true;
      mark(d, true);
      dlg.close();
      renderEditor();
    };
  }
  function history() {
    const d = active();
    if (!d) return;
    const dlg = modal(
      '历史版本',
      '<div class="desk-history"><p>按保存时间排列，已合并内容相同的版本。选择一份，与当前正文对照。</p>' +
        d.history
          .map(
            (h, n) =>
              '<button data-item="' +
              n +
              '"><span>' +
              esc(localDate(h.id)) +
              '</span><small>' +
              h.length +
              ' 字符</small>查看差异 →</button>'
          )
          .join('') +
        '</div>'
    );
    dlg.querySelectorAll('[data-item]').forEach(
      (b) =>
        (b.onclick = async () => {
          const h = d.history[Number(b.dataset.item)];
          try {
            const obj = await api(endpoint(d.name, d.key) + '&history=' + enc(h.id));
            if (!dlg.open) return;
            dlg.close();
            compare(d, obj.text, '保存于 ' + localDate(h.id), '以此版本编辑');
          } catch (e) {
            toast(e.message);
          }
        })
    );
  }
  function inline(raw) {
    return esc(raw)
      .replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
      .replace(
        /(【(?:画外|画内|旁白|地图|皮影|拉近|转场|音效|字幕|镜头|特写|全景|中景|近景)[^】]{0,10}】)/g,
        '<span class="zy-script-tag">$1</span>'
      );
  }
  function cells(row) {
    return row
      .trim()
      .replace(/^\|/, '')
      .replace(/(?<!\\)\|$/, '')
      .split(/(?<!\\)\|/)
      .map((s) => s.trim().replace(/\\\|/g, '|'));
  }
  function rowHtml(row, cols, tag, cls) {
    return (
      '<tr class="' +
      cls +
      '">' +
      Array.from({ length: cols }, (_, index) => {
        const v = row[index] || '';
        return (
          '<' +
          tag +
          (tag === 'th' ? ' scope="col"' : '') +
          '>' +
          inline(v).replace(/&lt;br\s*\/?&gt;/gi, '<br>') +
          '</' +
          tag +
          '>'
        );
      }).join('') +
      '</tr>'
    );
  }
  function table(lines, start, changed) {
    if (!lines[start]?.includes('|') || !lines[start + 1]?.includes('|')) return null;
    const headers = cells(lines[start]),
      seps = cells(lines[start + 1]);
    if (headers.length < 2 || headers.length !== seps.length || !seps.every((s) => /^:?-{2,}:?$/.test(s)))
      return null;
    const rows = [];
    let end = start + 2;
    while (end < lines.length && lines[end].includes('|') && !/^\s*\x60{3}/.test(lines[end])) {
      const parts = cells(lines[end]);
      if (parts.length > headers.length || parts.length < 2) break;
      rows.push(rowHtml(parts, headers.length, 'td', changed.has(end) ? 'chg' : ''));
      end++;
    }
    if (!rows.length) return null;
    const columns = headers.map((s) =>
      /^(时间|时长|秒数|镜号|编号|序号|镜头号|分镜号|序)$/.test(s)
        ? 78
        : /画面|动作|内容|描述|提示词/.test(s)
          ? 246
          : 152
    );
    const minWidth = columns.reduce((a, b) => a + b, 0);
    const colGroup = columns
      .map((w) => '<col style="width:' + Number((100 * w) / minWidth).toFixed(2) + '%">')
      .join('');
    return {
      end: end - 1,
      html:
        '<section class="desk-table"><div class="desk-table-tools"><span>' +
        rows.length +
        ' 行 · ' +
        headers.length +
        ' 列</span><button type="button" data-tsv>复制表格</button><button type="button" data-expand>展开查看 ↗</button></div><div class="desk-table-scroll" tabindex="0" role="region" aria-label="文档表格"><table style="min-width:' +
        minWidth +
        'px"><colgroup>' +
        colGroup +
        '</colgroup><thead>' +
        rowHtml(headers, headers.length, 'th', '') +
        '</thead><tbody>' +
        rows.join('') +
        '</tbody></table></div></section>',
    };
  }
  function display(lines, changed) {
    let html = '',
      code = false,
      codeId = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i],
        c = changed.has(i) ? ' chg' : '';
      if (/^\s*\x60{3}/.test(line)) {
        code = !code;
        if (code) {
          codeId++;
          html +=
            '<div class="code"><button class="copy" onclick="copyCode(' +
            codeId +
            ')">复制</button><div id="code' +
            codeId +
            '">';
        } else html += '</div></div>';
        continue;
      }
      if (code) {
        html += '<div class="ln' + c + '" data-code="' + codeId + '">' + (esc(line) || '&#8203;') + '</div>';
        continue;
      }
      const grid = table(lines, i, changed);
      if (grid) {
        html += grid.html;
        i = grid.end;
        continue;
      }
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      let cls = 'ln',
        body = inline(line);
      if (h) {
        cls += ' h' + Math.min(3, h[1].length);
        body = inline(h[2]);
      } else if (!line.trim()) cls += ' desk-gap';
      else if (/^\s*([-*_])\1\1+\s*$/.test(line)) {
        html += '<hr class="desk-line">';
        continue;
      } else if (/^\s*[-*]\s/.test(line)) {
        cls += ' desk-point';
        body = inline(line.replace(/^\s*[-*]\s+/, ''));
      } else if (/^>\s/.test(line)) {
        cls += ' desk-quote';
        body = inline(line.slice(2));
      }
      html +=
        '<div class="' + cls + c + '" data-zy-typo-done="1" data-code="">' + (body || '&#8203;') + '</div>';
    }
    return code ? html + '</div></div>' : html;
  }
  document.addEventListener('click', async (e) => {
    const tool = e.target.closest('.desk-table-tools button');
    if (!tool) return;
    const table = tool.closest('.desk-table').querySelector('table');
    if (tool.hasAttribute('data-expand')) {
      const title = P?.docs?.find((x) => x.key === edKey)?.title || '文档表格';
      const dlg = modal(
        title + ' · ' + table.tBodies[0].rows.length + ' 行',
        '<div class="desk-table-scroll" tabindex="0">' + table.outerHTML + '</div>'
      );
      dlg.classList.add('desk-enlarged');
    } else {
      const tsv = [...table.rows]
        .map((r) => [...r.cells].map((c) => c.innerText.replace(/[\t\r\n]+/g, ' ')).join('\t'))
        .join('\n');
      try {
        await navigator.clipboard.writeText(tsv);
        toast('已复制，可直接粘贴到表格软件');
      } catch {
        toast('无法访问剪贴板，请选中文本后复制');
      }
    }
  });
  async function flushAll() {
    const list = [...editors.values()];
    await Promise.all(list.map((d) => (d.dirty ? flush(d) : d.queue)));
    return !list.some((d) => d.dirty);
  }
  return {
    retire(name){for(const [id,d] of editors){if(d.name===name){clearTimeout(d.timer);editors.delete(id)}}},
    flushAll,
    load,
    leave,
    active,
    setNotes,
    setOverall,
    toggle,
    save,
    discard,
    history,
    display,
    refreshTools,
    mountRaw,
  };
})();
