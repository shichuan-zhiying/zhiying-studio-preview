// Project-scoped writing desk. All processing buttons reuse the engine's public UI actions.
(() => {
  'use strict';
  const by = (s, el = document) => el.querySelector(s);
  const paths = {
    idea: 'M9 18h6M10 22h4M8 15c0-3-3-3.8-3-7a7 7 0 0 1 14 0c0 3.2-3 4-3 7Z',
    doc: 'M6 2h8l5 5v15H5V2Zm7 0v6h6M8 12h8M8 16h5',
    board: 'M3 5h18v14H3zM3 10h18M9 10v9M6 5l3 5M12 5l3 5',
    fix: 'm4 16 11-11 4 4L8 20l-5 1zM13 7l4 4M13 20h8',
    voice: 'M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4',
    story: 'M4 4h6c2 0 2 2 2 2s0-2 2-2h6v15h-6c-1 0-2 2-2 2s-1-2-2-2H4ZM12 6v14',
    plus: 'M5 12h14M12 5v14',
    folder: 'M3 5h6l2 2h10v13H3z',
    photo: 'M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M15 8h.1',
    right: 'M5 12h14M13 6l6 6-6 6',
    up: 'M12 19V5M5 12l7-7 7 7',
    down: 'M12 5v14m-6-6 6 6 6-6',
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    sliders: 'M3 7h7m4 0h7M3 17h11m4 0h3M10 5v4M16 15v4',
    star: 'm11 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 15v6m3-3h-6',
    clip: 'M8 14l7-7a2 2 0 1 1 3 3l-8 8a4 4 0 1 1-6-6l9-9M6 20a6 6 0 0 0 8 0l7-7',
  };
  const icon = (k) =>
    '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[k] +
    '"/></svg>';
  const templates = [
    [
      'idea',
      '从灵感开始',
      '先定人物、冲突和结局',
      '请把下面的灵感发展成一集短剧，先给我一句话梗概和三个情节转折，等我确认再写完整剧本。\n\n我的灵感是：',
    ],
    [
      'doc',
      '整理已有剧本',
      '保留原剧情，梳理场次',
      '请阅读我提供的剧本，保留核心情节和人物关系，按场次整理出可拍摄的剧本，标出需要我确认的地方。\n\n',
    ],
    [
      'board',
      '拆成分镜',
      '明确每镜画面和时长',
      '把当前剧本拆成连续分镜。每镜写清镜号、人物、景别、运镜、时长和台词。先检查人物与道具的连续性。\n',
    ],
    [
      'fix',
      '修改台词',
      '语气、人设和节奏',
      '请只润色指定段落的台词，保持剧情与人物设定，提供两个版本供我选择。\n\n片段与修改方向：',
    ],
    [
      'voice',
      '配音设计',
      '角色、情绪与停顿',
      '为本集逐镜整理配音台本，标明角色、情绪、停顿、环境声和音乐入点。',
    ],
    [
      'story',
      '检查连续性',
      '排查跨镜头穿帮',
      '对照角色设定和剧本，检查分镜中的服装、视线、道具、场景和时间连续性。只列问题与建议，暂不修改文件。',
    ],
  ];
  const failures = new Set();
  const drafts = new Map(),
    queues = new Map(),
    timers = new Map(),
    submitting = new Set();
  let panel = null,
    anchor = null,
    active = 0;
  const url = (n) => '/api/projects/' + enc(n) + '/creator-draft';
  const formatModelShort = (raw) => {
    const id = String(raw || '');
    if (!id) return '选择写作账号';
    if (id === 'studio-auto' || id === 'gemini-auto') return '智能分工';
    if (id === 'gemini-pro-orchestrator-neon') return 'Orchestrator · Neon';
    if (id === 'gemini-pro-orchestrator') return 'Orchestrator · Carbon';
    const parts = id.split('-');
    const levels = { low: '低', medium: '中', high: '高', xhigh: '极高' };
    const effort = levels[parts.at(-1) || ''];
    if (effort) parts.pop();
    const base = parts
      .map((w) => (/^\d+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ')
      .replace(/ (\d+) (\d+)$/, ' $1.$2');
    return effort ? `${base} · ${effort}` : base;
  };
  const label = () => {
    const current = typeof PROV !== 'undefined' ? PROV?.current : null;
    if (!current) return '连接写作账号';
    const id = current.providerId;
    if (id === 'agy-official') return formatModelShort(current.model);
    if (id === 'codex-official') return 'ChatGPT';
    return W() || '写作模型';
  };
  function connect() {
    closePanel();
    window.parent.postMessage({ channel: 'zy-workbench-bridge', type: 'writer-connect' }, '*');
  }
  function badge(msg, error = false) {
    const el = by('#cd-state');
    if (el) {
      el.textContent = msg;
      el.classList.toggle('error', error);
    }
  }
  async function sync() {
    await loadProviders();
    const fresh = await api('/api/info');
    Object.assign(info, fresh);
    for (const id of ['#zyComposerModelLabel', '#zyEngineName']) if (by(id)) by(id).textContent = label();
    if (by('#input')) {
      badge('已切换到 ' + label());
      by('#input').focus();
    }
    if (by('#cd-writer')) by('#cd-writer').textContent = '当前写作账号　' + label();
    if (by('.pvlist')) renderProviders();
  }
  function persist(n, text, now = false) {
    drafts.set(n, text);
    clearTimeout(timers.get(n));
    const save = () => {
      timers.delete(n);
      const q = (queues.get(n) || Promise.resolve())
        .catch(() => {})
        .then(() => api(url(n), { body: { text } }));
      queues.set(n, q);
      q.then(() => {
        if(queues.get(n)===q){failures.delete(n);queues.delete(n)}
        if (P?.name === n && drafts.get(n) === text) badge(text ? '已保存草稿' : '');
      }).catch(() => {
        if(queues.get(n)===q){failures.add(n);queues.delete(n)}
        if (P?.name === n) badge('保存失败，关闭前将再次尝试保存', true);
      });
    };
    if (now) save();
    else timers.set(n, setTimeout(save, 380));
  }
  function retire(name) {
    clearTimeout(timers.get(name));
    timers.delete(name);
    queues.delete(name);
    failures.delete(name);
    drafts.delete(name);
  }
  async function flushDrafts() {
    for (const name of new Set([...timers.keys(),...failures])) {
      if (drafts.has(name)) persist(name,drafts.get(name),true);
    }
    const [docs,...saves]=await Promise.allSettled([docDesk.flushAll(),...queues.values()]);
    return docs.status==='fulfilled'&&docs.value===true&&saves.every(r=>r.status==='fulfilled')&&failures.size===0&&timers.size===0;
  }
  window.addEventListener('message', async (e) => {
    if (e.source!==window.parent||e.data?.channel!=='zy-workbench-bridge'||e.data?.type!=='flush-drafts') return;
    let ok=false;
    try {ok=await flushDrafts()} catch {} finally {
      window.parent.postMessage({type:'saved-drafts',request:e.data.request,ok},'*');
    }
  });
  function setText(text) {
    const el = by('#input');
    if (!el) return;
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
    el.setSelectionRange(text.length, text.length);
  }
  function insert(i) {
    closePanel();
    const current = by('#input').value.replace(/(^|\n)\/[^\n]*$/, '$1');
    setText(current.trim() ? current + '\n' + templates[i][3] : templates[i][3]);
  }
  function closePanel() {
    if (anchor?.isConnected) anchor.setAttribute('aria-expanded', 'false');
    panel?.remove();
    panel = null;
    anchor = null;
  }
  function refreshItems() {
    if (!panel) return;
    const list = panel.querySelectorAll('button:not([disabled])');
    if (!list.length) return;
    active = (active + list.length) % list.length;
    list.forEach((b, i) => b.classList.toggle('cd-highlight', i === active));
    list[active]?.scrollIntoView({ block: 'nearest' });
  }
  function openPanel(btn, items, heading, searching = false) {
    if (panel && btn === anchor && !searching) {
      closePanel();
      return;
    }
    closePanel();
    active = 0;
    anchor = btn;
    btn?.setAttribute('aria-expanded', 'true');
    panel = document.createElement('div');
    panel.id = 'cd-popup';
    panel.setAttribute('role', 'menu');
    panel.setAttribute('aria-label', heading);
    const head = document.createElement('div');
    head.className = 'cd-panel-title';
    head.textContent = heading;
    panel.append(head);
    for (const item of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.innerHTML =
        icon(item[0]) + '<span><b>' + esc(item[1]) + '</b><small>' + esc(item[2]) + '</small></span>';
      b.onclick = () => {
        closePanel();
        item[3]();
      };
      panel.append(b);
    }
    document.body.append(panel);
    const rect = btn.getBoundingClientRect();
    panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 12)) + 'px';
    panel.style.bottom = Math.max(10, innerHeight - rect.top + 9) + 'px';
    panel.style.maxHeight = Math.max(110, rect.top - 22) + 'px';
    refreshItems();
    if (!searching) panel.querySelector('button')?.focus({ preventScroll: true });
  }
  function cmds(btn, word = '') {
    const list = templates
      .map((t, i) => [...t.slice(0, 3), () => insert(i)])
      .filter((t) => !word || t[1].includes(word) || t[0].includes(word));
    if (!list.length) return closePanel();
    openPanel(btn, list, '创作指令　↑ ↓ 选择　Enter 插入', btn.id === 'input');
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (panel && !panel.contains(e.target) && !anchor?.contains(e.target)) closePanel();
    },
    true
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (!panel || e.isComposing || e.keyCode === 229) return;
      const k = e.key;
      if (!['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'].includes(k)) return;
      if (k === 'Tab') {
        closePanel();
        return;
      }
      e.stopImmediatePropagation();
      e.preventDefault();
      if (k === 'Escape') {
        const a = anchor;
        closePanel();
        a?.focus();
        return;
      }
      if (k === 'Enter') {
        panel.querySelectorAll('button')[active]?.click();
        return;
      }
      active += k === 'ArrowUp' ? -1 : 1;
      refreshItems();
      if (anchor?.id !== 'input') panel.querySelectorAll('button')[active]?.focus({ preventScroll: true });
    },
    true
  );
  window.addEventListener('resize', closePanel);
  window.zyRequireWriter = function () {
    if (connectReady()) return true;
    connect();
    return false;
  };
  function connectReady() {
    return (
      !!info?.mock ||
      !!(PROV?.current?.providerId && (PROV.current.providerId !== 'agy-official' || PROV.current.model))
    );
  }
  async function send() {
    closePanel();
    const box = by('#input'),
      n = P?.name;
    if (!n || !box || P.running || submitting.has(n)) return;
    const list = ATT[n] || [],
      text = box.value.trim();
    if (list.some((a) => a.uploading || a.prep)) return badge('附件处理中，请稍候', true);
    if (list.some((a) => a.err || !a.rel)) return badge('请移除失败的附件后再试', true);
    if (!text && !list.length) return box.focus();
    if (!connectReady()) {
      badge('请选择写作账号');
      return connect();
    }
    const copy = box.value,
      attached = list.map((a) => a.rel);
    submitting.add(n);
    box.readOnly = true;
    by('#sendBtn').disabled = true;
    badge('正在发送…');
    try {
      await api('/api/projects/' + enc(n) + '/chat', { body: { text, attachments: attached } });
      if (drafts.get(n) === copy || !drafts.has(n)) {
        store.set('draft:' + n, '');
        persist(n, '', true);
      }
      ATT[n] = (ATT[n] || []).filter((a) => !attached.includes(a.rel));
      if (P?.name === n) {
        const now = by('#input');
        if (now?.value === copy) {
          now.value = '';
          now.style.height = 'auto';
        }
        renderAtt();
        if (!P.running) P.running = 'chat';
        renderComposerState();
        badge('');
        setTimeout(async () => {
          if (P?.name !== n || !P.running) return;
          try {
            const latest = await api('/api/projects/' + enc(n));
            if (P?.name === n && !latest.running) {
              P = latest;
              render();
            }
          } catch {}
        }, 1400);
      }
    } catch (err) {
      if (P?.name === n) badge('发送失败，草稿已保留。' + err.message.slice(0, 68), true);
    } finally {
      submitting.delete(n);
      box.readOnly = false;
      update();
    }
  }
  function update() {
    const ta = by('#input'),
      b = by('#sendBtn');
    if (!ta || !b || !P) return;
    const list = ATT[P.name] || [];
    b.disabled =
      !!P.running ||
      submitting.has(P.name) ||
      (!ta.value.trim() && !list.length) ||
      list.some((a) => a.uploading || a.prep);
    b.style.display = P.running === 'chat' ? 'none' : '';
    b.setAttribute('aria-label', '发送消息');
    b.title = b.disabled ? '先输入内容或添加附件' : '发送消息 (Enter)';
    if (by('#cd-count'))
      by('#cd-count').textContent = ta.value.length > 120 ? ta.value.length.toLocaleString() + ' 字' : '';
  }
  function sidebar() {
    const list = by('#projList');
    if (!list) return;
    if (!by('#cd-search')) {
      const box = document.createElement('div');
      box.id = 'cd-search';
      box.innerHTML =
        icon('search') + '<input autocomplete="off" placeholder="搜索项目" aria-label="搜索项目">';
      list.before(box);
      box.querySelector('input').addEventListener('input', sidebar);
    }
    const term = by('#cd-search input').value.toLowerCase().trim();
    let count = 0;
    for (const row of list.querySelectorAll('.prow')) {
      const hide = !!term && !row.textContent.toLowerCase().includes(term);
      row.classList.toggle('cd-filter', hide);
      if (!hide) count++;
    }
    by('#cd-search').classList.toggle('cd-nohits', !count && !!term);
  }
  function firstStep() {
    const empty = by('#chatInner .welcome');
    if (!empty || empty.dataset.cd) return;
    empty.dataset.cd = '1';
    const vm = by('.vmwelcome', empty);
    if (vm) vm.remove();
    empty.innerHTML =
      '<div class="cd-symbol">' +
      icon('board') +
      '</div><h2>从哪个画面开始？</h2><p>写下一句话，或导入已有剧本。随时可以回到这里改写。</p><div class="cd-presets"></div><button id="cd-writer" type="button"></button>';
    const preset = by('.cd-presets', empty);
    templates.slice(0, 3).forEach((t, i) => {
      const b = document.createElement('button');
      b.innerHTML = icon(t[0]) + '<strong>' + t[1] + '</strong><small>' + t[2] + '</small>';
      b.onclick = () => insert(i);
      preset.append(b);
    });
    const w = by('#cd-writer');
    w.textContent = !/连接|选择/.test(label()) ? '当前写作账号　' + label() : '连接 Gemini 或 ChatGPT　→';
    w.onclick = connect;
    if (vm) {
      const details = document.createElement('details');
      details.className = 'cd-video';
      details.innerHTML = '<summary>设置镜头时长与视频模型</summary>';
      details.append(vm);
      empty.append(details);
    }
  }
  function reviewShot(frames, j, project) {
    const dialog = document.createElement('dialog');
    dialog.className = 'cd-preview';
    dialog.setAttribute('aria-label', '分镜预览');
    dialog.innerHTML =
      '<figure></figure><section><header><small></small><button type="button" title="关闭" aria-label="关闭">×</button></header><h3></h3><p></p><footer><button data-dir="-1">←　上一镜</button><button data-dir="1">下一镜　→</button></footer><button class="cd-preview-open">在画布中编辑 ' +
      icon('right') +
      '</button></section>';
    const navigate = (i) => {
      if (i < 0 || i >= frames.length) return;
      j = i;
      const f = frames[j];
      dialog.classList.toggle('cd-wide', ['16:9', '4:3', '21:9'].includes(f.ratio));
      const visual = document.createElement(f.video ? 'video' : 'img');
      visual.src = pFile(project, f.rel) + '&t=' + f.t;
      if (f.video) {
        visual.controls = true;
        visual.playsInline = true;
      } else visual.alt = f.title;
      by('figure', dialog).replaceChildren(visual);
      by('small', dialog).textContent =
        (f.video ? '视频' : '分镜静帧') +
        '　' +
        (i + 1) +
        ' / ' +
        frames.length +
        '　·　' +
        f.duration +
        ' 秒';
      by('h3', dialog).textContent = f.title;
      by('p', dialog).textContent = f.detail;
      for (const b of dialog.querySelectorAll('[data-dir]')) {
        const d = i + Number(b.dataset.dir);
        b.disabled = d < 0 || d >= frames.length;
        b.onclick = () => navigate(d);
      }
    };
    by('header button', dialog).onclick = () => dialog.close();
    by('.cd-preview-open', dialog).onclick = () => {
      dialog.close();
      openCanvas(false);
    };
    dialog.addEventListener('click', (e) => {
      if (
        e.target === dialog &&
        !dialog.contains(document.elementFromPoint(e.clientX, e.clientY)?.parentElement)
      )
        dialog.close();
    });
    dialog.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'VIDEO') return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        navigate(j + (e.key === 'ArrowRight' ? 1 : -1));
      }
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    navigate(j);
    dialog.showModal();
  }
  async function showProgress() {
    const latest = P?.messages?.at(-1),
      project = P?.name,
      target = by('#liveMsg');
    if (!target || latest?.role !== 'assistant' || P.running || by('.cd-progress')) return;
    const el = document.createElement('section');
    el.className = 'cd-progress';
    const bar = document.createElement('div');
    bar.className = 'cd-next';
    const add = (img, label, act) => {
      const b = document.createElement('button');
      b.innerHTML = icon(img) + '<span></span>';
      by('span', b).textContent = label;
      b.onclick = act;
      bar.append(b);
      return b;
    };
    const has = (k) => P.docs.some((d) => d.key === k && d.mtime);
    if (latest?.error) {
      const prompt = P.messages.at(-2);
      if (prompt?.role === 'user' && prompt.text)
        add('fix', '取回上一条输入', () => {
          const box = by('#input');
          if (!box) return;
          if (box.value && box.value !== prompt.text)
            return badge('请先保存或清空当前输入，再取回上次内容。', true);
          box.value = prompt.text;
          box.dispatchEvent(new Event('input', { bubbles: true }));
          box.focus();
          if (prompt.attachments?.length) badge('原文已取回，请核对并重新添加附件。');
        });
      add('star', '检查写作账号', connect);
    } else {
      if (has('story') && !latest.changed?.includes('story'))
        add('story', '打开剧本', () => openDoc('story'));
      if (has('storyboard') && !latest.changed?.includes('storyboard'))
        add('board', '查看分镜表', () => openDoc('storyboard'));
      if (has('video') || has('image'))
        add('right', '进入画布', () => openCanvas(true)).className = 'cd-main-action';
    }
    if (!bar.childElementCount) return;
    el.append(bar);
    target.before(el);
    if (!has('video') || latest?.error) return;
    try {
      const { frames, total } = await api('/api/projects/' + enc(project) + '/review-frames');
      if (!frames.length || !el.isConnected || P.name !== project) return;
      const row = document.createElement('div');
      row.className = 'cd-boards';
      const label = document.createElement('header');
      const shown = frames.every((f) => !f.video) ? '分镜静帧' : '镜头预览';
      label.textContent = shown + '　' + frames.length + ' / ' + total;
      const sec = frames.reduce((a, f) => a + f.duration, 0);
      const time = document.createElement('span');
      time.textContent = Number(sec.toFixed(2)) + ' 秒';
      label.append(time);
      row.append(label);
      const grid = document.createElement('div');
      grid.className = 'cd-board-grid';
      const wide = ['16:9', '4:3', '21:9'].includes(frames[0].ratio);
      if (wide) {
        grid.classList.add('cd-grid-wide');
        const tag = document.createElement('span');
        tag.textContent = frames[0].ratio + ' 横屏';
        label.append(tag);
      }
      for (const [i, f] of frames.entries()) {
        const b = document.createElement('button');
        const img = document.createElement(f.video ? 'video' : 'img');
        img.src = pFile(project, f.rel) + '&t=' + f.t;
        if (f.video) {
          img.preload = 'metadata';
          img.muted = true;
        } else img.loading = 'lazy';
        b.title = f.title;
        b.setAttribute('aria-label', '查看 ' + f.title);
        b.onclick = () => reviewShot(frames, i, project);
        const caption = document.createElement('span');
        caption.textContent = String(i + 1).padStart(2, '0') + '　' + f.duration + 's';
        if (wide) b.style.aspectRatio = { '4:3': '4 / 3', '21:9': '21 / 9' }[f.ratio] || '16 / 9';
        b.append(img, caption);
        grid.append(b);
      }
      if (wide && frames.length > 4) {
        let page = 0;
        const nav = document.createElement('nav');
        nav.className = 'cd-pages';
        const prev = document.createElement('button'),
          next = document.createElement('button'),
          num = document.createElement('small');
        prev.type = next.type = 'button';
        prev.textContent = '‹';
        next.textContent = '›';
        prev.title = '前四镜';
        next.title = '后四镜';
        const view = () => {
          num.textContent = page + 1 + ' / ' + Math.ceil(frames.length / 4);
          prev.disabled = !page;
          next.disabled = page >= Math.ceil(frames.length / 4) - 1;
          Array.from(grid.children).forEach((btn, j) => {
            btn.hidden = Math.floor(j / 4) !== page;
          });
        };
        prev.onclick = () => {
          page--;
          view();
        };
        next.onclick = () => {
          page++;
          view();
        };
        view();
        nav.append(prev, num, next);
        label.append(nav);
      }
      row.append(grid);
      el.prepend(row);
      if (P.messages.length === 1) by('#chat').scrollTop = 0;
    } catch {
      /* The document controls remain available while thumbnails are offline. */
    }
  }

  function mount(composer) {
    if (!P || composer.dataset.cd) return;
    composer.dataset.cd = '1';
    closePanel();
    const n = P.name,
      ta = by('#input', composer),
      left = by('.zy-composer-tools-left', composer),
      right = by('.zy-composer-tools-right', composer);
    ta.placeholder = '描述剧情、粘贴剧本，或输入 / 选择创作指令…';
    ta.setAttribute('aria-label', '创作需求');
    ta.spellcheck = false;
    const plus = by('.attbtn', left);
    plus.title = '添加附件或参考文件夹';
    plus.setAttribute('aria-label', '添加素材');
    plus.onclick = () =>
      openPanel(
        plus,
        [
          ['clip', '上传文件', '图片、视频、音频或文档', () => by('#attIn').click()],
          ['folder', '添加参考文件夹', '从本机选择项目资料', () => refPost({ pick: true })],
          [
            'doc',
            '整理剧本文件',
            '插入整理要求后选择文档',
            () => {
              insert(1);
              by('#attIn').click();
            },
          ],
        ],
        '添加到对话'
      );
    const mode = document.createElement('button');
    mode.id = 'cd-mode';
    mode.title = '创作指令 (/)';
    mode.innerHTML = icon('sliders') + '<span>创作指令</span>';
    mode.onclick = () => cmds(mode);
    left.insertBefore(mode, by('#refBar'));
    const count = document.createElement('span');
    count.id = 'cd-count';
    right.prepend(count);
    const send = by('#sendBtn');
    send.innerHTML = icon('up');
    const foot = document.createElement('div');
    foot.className = 'cd-foot';
    foot.innerHTML = '<span id="cd-state" role="status"></span><span>Enter 发送　Shift + Enter 换行</span>';
    by('.zy-composer-shell', composer).after(foot);
    const apply = (t) => {
      if (ta.isConnected && P?.name === n) {
        ta.value = t;
        ta.style.height = 'auto';
        ta.style.height = Math.max(48, Math.min(200, ta.scrollHeight)) + 'px';
        update();
      }
    };
    if (drafts.has(n)) apply(drafts.get(n));
    else
      api(url(n))
        .then((d) => {
          if (!drafts.has(n) && d.text) {
            drafts.set(n, d.text);
            apply(d.text);
            badge('已恢复草稿');
          }
        })
        .catch(() => {});
    ta.addEventListener('input', () => {
      persist(n, ta.value);
      badge('');
      update();
      const m = ta.value.match(/(?:^|\n)\/([^\s/]{0,12})$/);
      if (m) cmds(ta, m[1]);
      else closePanel();
    });
    ta.addEventListener('blur', () => {
      if (timers.has(n)) persist(n, ta.value, true);
    });
    const chat = by('#chat');
    const jump = document.createElement('button');
    jump.id = 'cd-jump';
    jump.innerHTML = icon('down');
    jump.title = '回到最新消息';
    jump.onclick = () => chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
    composer.append(jump);
    const checkScroll = () =>
      jump.classList.toggle('shown', chat.scrollHeight - chat.scrollTop - chat.clientHeight > 130);
    chat.addEventListener('scroll', checkScroll);
    checkScroll();
    const watch = new MutationObserver(() => update());
    watch.observe(by('#attList'), { childList: true, subtree: true });
    watch.observe(by('#stopBtn'), { attributes: true, attributeFilter: ['class'] });
    firstStep();
    sidebar();
    update();
    void showProgress();
    if (!P.messages.length) {
      chat.scrollTop = 0;
      setTimeout(() => {
        if (chat.isConnected) chat.scrollTop = 0;
      }, 150);
    }
  }
  window.addEventListener('pagehide', () => {
    for (const [name, text] of drafts)
      if (timers.has(name))
        fetch(url(name), {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        }).catch(() => {});
  });
  window.creatorDesk = {
    retire,flushDrafts,
    reviewShot,
    mount,
    send,
    label,
    connect,
    sync,
    sidebar,
    update,
    insert,
    closePanel,
    hasQuota: () =>
      typeof PROV !== 'undefined' && PROV?.current?.providerId === 'agy-official' && !!PROV?.current?.model,
  };
})();
