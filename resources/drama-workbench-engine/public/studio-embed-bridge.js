/* 智影画布综合工作台 · 内嵌创作者工作台商业化增强与双向互通桥接脚本 */
(function () {
  const CHANNEL = 'zy-workbench-bridge';
  const params = new URLSearchParams(window.location.search);
  const embedMode = params.get('embed') || 'studio'; // studio | settings
  const initialProject = params.get('project') || '';
  const initialView = params.get('view') || 'studio'; // studio | settings
  const initialSettingsTab = params.get('tab') || 'general';
  const initialSettingsReason = params.get('reason') || '';
  const VALID_THEMES = new Set([
    'studio_dark',
    'warm_light',
    'rose_pine_dawn',
    'everforest_light',
    'pure_light',
    'cool_light',
    'catppuccin_latte',
    'dark',
    'linear_dark',
    'catppuccin_mocha',
  ]);
  const DARK_THEMES = new Set(['studio_dark','dark', 'linear_dark', 'catppuccin_mocha']);
  function applyEmbedTheme(rawTheme) {
    const t = VALID_THEMES.has(rawTheme) ? rawTheme : 'studio_dark';
    const isDark = DARK_THEMES.has(t);
    document.documentElement.dataset.theme = t;
    document.documentElement.dataset.themeMode = isDark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }
  applyEmbedTheme(params.get('theme') || 'studio_dark');
  if (embedMode === 'settings') {
    document.documentElement.classList.add('zy-settings-only');
  }

  // 极简线性 SVG 图标集（统一 1.75px 描边，告别早期 emoji 廉价感与代理对乱码）
  const SVG = {
    plus: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    sequel: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
    rules: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    flame: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>',
    checkShield: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
    file: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    script: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
    board: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="18" rx="2"/><line x1="2" y1="9" x2="22" y2="9"/><line x1="9" y1="9" x2="9" y2="21"/><line x1="15" y1="9" x2="15" y2="21"/></svg>',
    image: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    video: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>',
    audio: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
    folder: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    assets: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>',
    canvas: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
    arrowRight: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>',
    stop: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="3"/></svg>',
    copy: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    check: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    chevronDown: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>',
    chevronsRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>',
    chevronsLeft: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>',
    chevronRight: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
    chevronLeft: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
    filmTimeline: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/><line x1="8" y1="4" x2="8" y2="10"/><line x1="16" y1="4" x2="16" y2="10"/></svg>',
    scissors: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>',
    merge: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6l4 4 4-4"/><path d="M12 10v10"/><path d="M4 18h16"/></svg>',
    wand: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5"/></svg>',
    spark: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>',
    checkCircle: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    arrowLeft: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>',
    upload: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
    mic: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
    info: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    listView: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="3.5" cy="6" r="1" fill="currentColor"/><circle cx="3.5" cy="12" r="1" fill="currentColor"/><circle cx="3.5" cy="18" r="1" fill="currentColor"/></svg>',
    gridView: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>',
    edit: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
    panelInfo: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="15" y1="3" x2="15" y2="21"/></svg>',
  };

  /** 安全剥离前导 Emoji（含完整 UTF-16 代理对与 ⏳ U+23F3 等符号，彻底杜绝残留乱码与旧图标） */
  function stripLeadingEmoji(str) {
    return String(str || '')
      .replace(/^\s*(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\uFE0F]|\uFFFD)+/gu, '')
      .replace(/^[\uD800-\uDFFF]+\s*/, '')
      .trimStart();
  }

  // 注意：index.html 中 `let info = null, P = null, view = 'chat', QUOTA = null` 属于全局词法作用域，直接读取
  function getInfo() {
    try { return typeof info !== 'undefined' ? info : null; } catch { return null; }
  }
  function getCurrentProject() {
    try { return typeof P !== 'undefined' ? P : null; } catch { return null; }
  }
  function getCurrentView() {
    try { return typeof view !== 'undefined' ? view : 'chat'; } catch { return 'chat'; }
  }
  function getCurrentQuota() {
    try { return typeof QUOTA !== 'undefined' ? QUOTA : null; } catch { return null; }
  }
  function getWriterLabel() {
    try {
      if(window.creatorDesk) return window.creatorDesk.label();
      if (typeof W === 'function') {
        const w = String(W() || '').trim();
        if (w) return w;
      }
    } catch { /* ignore */ }
    const curInfo = getInfo();
    if (curInfo?.writerName) return String(curInfo.writerName);
    if (curInfo?.agyModel) return String(curInfo.agyModel);
    return 'Gemini 4 Neon';
  }

  function postToParent(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ channel: CHANNEL, ...payload }, '*');
      }
    } catch {
      // ignore
    }
  }

  // 左右双栏展开/收起状态与自定义宽度（均持久化记忆）
  let rightCollapsed = false;
  let rightWidth = 285;
  let leftWidth = 221;
  try {
    rightCollapsed = window.localStorage.getItem('zy_wb_right_collapsed') === '1';
    const savedRW = Number(window.localStorage.getItem('zy_wb_right_w'));
    if (Number.isFinite(savedRW) && savedRW >= 240 && savedRW <= 460) {
      rightWidth = savedRW;
    }
    const savedLW = Number(window.localStorage.getItem('zy_wb_left_w'));
    if (Number.isFinite(savedLW) && savedLW >= 196 && savedLW <= 380) {
      leftWidth = savedLW;
    }
  } catch { /* ignore */ }

  function setLeftCollapsed(next) {
    window.studioDesk?.showPane('left',!next);
    const appEl = document.querySelector('.app');
    const collapse = Boolean(next);
    try {
      if (typeof window.toggleSidebar === 'function') {
        window.toggleSidebar(collapse);
      } else if (appEl) {
        appEl.classList.toggle('collapsed', collapse);
      }
    } catch { /* ignore */ }
    ensureLeftDockHandle();
    emitWorkbenchState();
  }

  function ensureLeftDockHandle() {
    let handle = document.getElementById('zyLeftDockHandle');
    if (!handle && document.body) {
      handle = document.createElement('button');
      handle.id = 'zyLeftDockHandle';
      handle.type = 'button';
      handle.className = 'zy-left-dock-handle hidden';
      handle.title = '展开左侧项目与工作空间栏';
      handle.innerHTML = `${SVG.chevronsRight}<span class="zy-dock-txt">项目栏</span>`;
      handle.addEventListener('click', () => setLeftCollapsed(false));
      document.body.appendChild(handle);
    }
    if (handle) {
      const appEl = document.querySelector('.app');
      const isCollapsed = Boolean(appEl?.classList.contains('collapsed'));
      const inApp = Boolean(appEl && !appEl.classList.contains('hidden') && getCurrentView() !== 'settings');
      handle.classList.toggle('hidden', !(isCollapsed && inApp));
    }
  }

  function ensureRightDockHandle() {
    let handle = document.getElementById('zyRightDockHandle');
    if (!handle && document.body) {
      handle = document.createElement('button');
      handle.id = 'zyRightDockHandle';
      handle.type = 'button';
      handle.className = 'zy-right-dock-handle hidden';
      handle.title = '展开右侧交付与质检面板';
      handle.innerHTML = `${SVG.chevronsLeft}<span class="zy-dock-txt">交付面板</span>`;
      handle.addEventListener('click', () => setRightCollapsed(false));
      document.body.appendChild(handle);
    }
    if (handle) {
      const appEl = document.querySelector('.app');
      const hasProject = Boolean(getCurrentProject());
      const inChat = getCurrentView() === 'chat' && !appEl?.classList.contains('hidden');
      const shouldShow = Boolean(rightCollapsed && hasProject && inChat);
      handle.classList.toggle('hidden', !shouldShow);
    }
  }

  function applyRightCollapsed() {
    const appEl = document.querySelector('.app');
    if (appEl) {
      appEl.classList.toggle('right-collapsed', rightCollapsed);
      appEl.style.setProperty('--zy-left-w', `${leftWidth}px`);
      appEl.style.setProperty('--zy-right-w', `${rightWidth}px`);
    }
    ensureLeftDockHandle();
    ensureRightDockHandle();
  }

  function setRightCollapsed(next) {
    window.studioDesk?.showPane('right',!next);
    rightCollapsed = Boolean(next);
    try {
      window.localStorage.setItem('zy_wb_right_collapsed', rightCollapsed ? '1' : '0');
    } catch { /* ignore */ }
    applyRightCollapsed();
    emitWorkbenchState();
  }

  // A reset timestamp can be available without a usage fraction. Keep the window
  // and use null for its percentage; zero and a full allowance are both real values.
  function buildQuotaSummary() {
    if (getInfo()?.mock || (window.creatorDesk && !window.creatorDesk.hasQuota())) return [];
    const q = getCurrentQuota();
    if (!q) return [];
    const out = [];
    const ratio = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
    const toTs = (raw) => {
      if (typeof raw !== 'number' && typeof raw !== 'string') return 0;
      const value = String(raw).trim();
      if (!value || /^1970-/.test(value)) return 0;
      const n = /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : /^\d{4}-\d{2}-\d{2}/.test(value) ? Date.parse(value) : 0;
      if (!Number.isFinite(n) || n <= 0) return 0;
      const ts = n < 1e12 ? n * 1000 : n;
      return Number.isFinite(new Date(ts).getTime()) ? ts : 0;
    };

    const add = (name, key, rawWindow, amount, reset, isGoogle) => {
      const kind = String(rawWindow || '').toLowerCase();
      const windowKind = kind === '5h' ? '5h' : ['7d', 'week', 'weekly', 'seven_day'].includes(kind) ? '7d' : undefined;
      const label = windowKind === '5h' ? '5小时' : windowKind === '7d' ? '每周'
        : /^\d{1,3}[dh]$/.test(kind) ? kind.slice(0, -1) + (kind.endsWith('h') ? '小时' : '天') : '其他周期';
      const remainingPct = ratio(amount) ? Math.round(1000 * (isGoogle ? amount : 1 - amount)) / 10 : null;
      const resetTs = toTs(reset);
      out.push({
        key,group:name.toUpperCase(),provider:isGoogle ? 'Google·' + name : 'Claude 订阅',
        title:name + ' · ' + label + '限额', window:label, windowKind,
        shortLabel:isGoogle ? windowKind?.toUpperCase() || '—' : windowKind === '5h' ? 'C5' : 'C7',
        usedPct:remainingPct === null ? null : Math.round((100 - remainingPct) * 10) / 10,
        remainingPct,resetTs,
        resetText:resetTs ? new Date(resetTs).toLocaleString('zh-CN',{weekday:'short',hour:'2-digit',minute:'2-digit'}) : '',
        active:isGoogle && /gemini/i.test(name),
      });
    };
    const groups = Array.isArray(q.agy?.groups) ? q.agy.groups : [];
    for (const group of groups) {
      if (!Array.isArray(group?.buckets)) continue;
      const name = (typeof group.name === 'string' && group.name.trim().slice(0, 80)) || 'Google';
      for (const slot of group.buckets) {
        if (slot && typeof slot === 'object') add(name, `agy_${name}_${slot.window || 'other'}`, slot.window, slot.remaining, slot.reset, true);
      }
    }
    const c = q.claude;
    if (c?.five) add('Claude','claude_5h','5h',c.five.utilization,c.five.resetsAt,false);
    if (c?.week) add('Claude','claude_7d','7d',c.week.utilization,c.week.resetsAt,false);
    return out;
  }

  let emitStateTimer = 0;
  function emitWorkbenchState() {
    if (emitStateTimer) return;
    emitStateTimer = window.setTimeout(() => {
      emitStateTimer = 0;
      const curP = getCurrentProject();
      const appEl = document.querySelector('.app');
      const docs = Array.isArray(curP?.docs) ? curP.docs : [];
      const docsReadyCount = docs.filter((d) => d && d.mtime > 0).length;
      const imagesCount = Object.keys(curP?.images?.items || {}).length;
      const hasImageDoc = Boolean(docs.find((d) => d && d.key === 'image' && d.mtime > 0));
      const hasVideoDoc = Boolean(docs.find((d) => d && d.key === 'video' && d.mtime > 0));
      postToParent({
        type: 'workbench-state',
        view: getCurrentView(),
        settingsOpen: Boolean(typeof window.isSettingsOverlayOpen === 'function' && window.isSettingsOverlayOpen()),
        projectName: curP?.name || '',
        phase: curP?.phase || '对话',
        running: curP?.running || '',
        docsReadyCount,
        docsTotalCount: docs.length,
        imagesCount,
        hasImageDoc,
        hasVideoDoc,
        leftCollapsed: Boolean(appEl?.classList.contains('collapsed')||document.documentElement.classList.contains('sd-compact-left')),
        rightCollapsed:rightCollapsed||document.documentElement.classList.contains('sd-compact-right')||document.documentElement.classList.contains('sd-hide-other'),
        writerLabel: getWriterLabel(),
        quota: buildQuotaSummary(),
      });
      renderLeftQuotaStrip();
    }, 60);
  }

  // =========================================================================
  // 左下角实时额度条 + 向上弹出商业速览浮卡（点击直开完整额度看板）
  // =========================================================================
  let quotaPopHideTimer = 0;
  window.addEventListener('resize',emitWorkbenchState);
  function fmtQuotaCountdown(msLeft) {
    if (!msLeft || msLeft <= 0) return '即将重置';
    const totalMin = Math.max(1, Math.floor(msLeft / 60000));
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return `${d}天${h}小时`;
    if (h > 0) return `${h}小时${m}分`;
    return `${m}分钟`;
  }

  function hideLeftQuotaPopover(immediate) {
    if (quotaPopHideTimer) {
      window.clearTimeout(quotaPopHideTimer);
      quotaPopHideTimer = 0;
    }
    const doRemove = () => {
      document.getElementById('zyLeftQuotaPop')?.remove();
    };
    if (immediate) doRemove();
    else quotaPopHideTimer = window.setTimeout(doRemove, 180);
  }

  function showLeftQuotaPopover(anchorEl, items) {
    if (!anchorEl || !items || !items.length) return;
    if (quotaPopHideTimer) {
      window.clearTimeout(quotaPopHideTimer);
      quotaPopHideTimer = 0;
    }
    let pop = document.getElementById('zyLeftQuotaPop');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'zyLeftQuotaPop';
      pop.className = 'zy-left-quota-pop';
      pop.addEventListener('mouseenter', () => {
        if (quotaPopHideTimer) {
          window.clearTimeout(quotaPopHideTimer);
          quotaPopHideTimer = 0;
        }
      });
      pop.addEventListener('mouseleave', () => hideLeftQuotaPopover(false));
      document.body.appendChild(pop);
    }

    const now = Date.now();
    const activeItems = items.filter((i) => i.active);
    const showList = (activeItems.length > 0 ? activeItems : items).slice(0, 3);
    const writer = getWriterLabel() || 'Google Antigravity 订阅';
    const escTxt = (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    pop.innerHTML = `
      <div class="zy-lqp-head">
        <div class="zy-lqp-src">额度来源：${escTxt(writer)}</div>
        <div class="zy-lqp-sub">已报告的额度 · 点击查看全部</div>
      </div>
      <div class="zy-lqp-rows">
        ${showList
          .map((it) => {
            const msLeft = it.resetTs && it.resetTs > now ? it.resetTs - now : 0;
            const stale = it.resetTs && it.resetTs <= now;
            const amount = Number.isFinite(it.remainingPct) ? (stale ? '上次剩余 ' : '剩余 ') + it.remainingPct + '%' : '额度未知';
            const sub =
              msLeft > 0
                ? `重置 ${fmtQuotaCountdown(msLeft)}`
                : stale ? '已到重置时间，请刷新' : it.resetText
                  ? `重置 ${it.resetText}`
                  : '重置时间待识别';
            return `<div class="zy-lqp-row">
              <div>
                <div class="zy-lqp-win">${escTxt(it.window)}额度</div>
                <div class="zy-lqp-rst">${escTxt(sub)}</div>
              </div>
              <div class="zy-lqp-pct">${amount}</div>
            </div>`;
          })
          .join('')}
      </div>
      <button type="button" class="zy-lqp-foot" id="zyLqpOpenBoard">
        <span>打开完整模型额度看板</span>
        <span>→</span>
      </button>`;

    const btn = pop.querySelector('#zyLqpOpenBoard');
    if (btn) {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        hideLeftQuotaPopover(true);
        postToParent({ type: 'open-quota-board' });
      });
    }

    const rect = anchorEl.getBoundingClientRect();
    const leftPx = Math.max(10, Math.min(rect.left, window.innerWidth - 304));
    const bottomPx = Math.max(12, window.innerHeight - rect.top + 8);
    pop.style.left = `${leftPx}px`;
    pop.style.bottom = `${bottomPx}px`;
  }

  function renderLeftQuotaStrip() {
    const strip = document.getElementById('zyLeftQuotaStrip');
    if (!strip) return;
    const items = buildQuotaSummary();
    if (!items.length) {
      strip._zyQuotaItems = [];
      strip.replaceChildren();
      strip.style.display = 'none';
      return;
    }
    strip.style.display = 'flex';
    const top3 = items.slice(0, 3);
    const r = 6.2;
    const c = 2 * Math.PI * r;
    strip.innerHTML = top3
      .map((q) => {
        const known = Number.isFinite(q.remainingPct) && !(q.resetTs && q.resetTs <= Date.now());
        const pct = known ? q.remainingPct : 0;
        const offset = c * (1 - pct / 100);
        const stroke = !known ? 'transparent' : pct >= 50 ? '#16a34a' : pct >= 20 ? '#d97706' : '#dc2626';
        const winBadge = q.windowKind?.toUpperCase() || '—';
        return `<span class="zy-lq-chip">
          <svg class="zy-lq-ring" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="8" cy="8" r="${r}" fill="none" stroke="var(--zy-border)" stroke-width="2" />
            <circle cx="8" cy="8" r="${r}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" />
          </svg>
          <span class="zy-lq-pct">${known ? pct + '%' : '—'}</span>
          <span class="zy-lq-win">${winBadge}</span>
        </span>`;
      })
      .join('');
    strip._zyQuotaItems = items;
  }

  // =========================================================================
  // 商业化 DOM 无损增强：左栏 / 悬浮极光输入盒 / 对话消息 / 右栏微卡片
  // =========================================================================
  function enhanceLeftSidebar() {
    const left = document.querySelector('aside.left');
    if (!left) return;

    // 0. 右边缘拖拽调宽热区（支持自由拉宽/拉窄左栏并持久化记忆，双击恢复默认）
    if (!left.querySelector('.zy-left-resizer')) {
      const resizer = document.createElement('div');
      resizer.className = 'zy-left-resizer';
      resizer.title = '左右拖拽调整左侧栏宽度（双击恢复默认）';
      resizer.addEventListener('dblclick', () => {
        leftWidth = 242;
        try { window.localStorage.setItem('zy_wb_left_w', String(leftWidth)); } catch {}
        applyRightCollapsed();
      });
      resizer.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        const startX = ev.clientX;
        const startW = leftWidth;
        const appEl = document.querySelector('.app');
        appEl?.classList.add('zy-resizing');
        const onMove = (mEv) => {
          const delta = mEv.clientX - startX;
          leftWidth = Math.max(196, Math.min(380, Math.round(startW + delta)));
          appEl?.style.setProperty('--zy-left-w', `${leftWidth}px`);
        };
        const onUp = () => {
          appEl?.classList.remove('zy-resizing');
          try { window.localStorage.setItem('zy_wb_left_w', String(leftWidth)); } catch {}
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
      left.appendChild(resizer);
    }

    // 0.5 顶部商业化面板头（「工作空间」+ 一键「« 收起」，与右侧面板完全镜像对称）
    if (!left.querySelector('.zy-panel-header')) {
      const header = document.createElement('div');
      header.className = 'zy-panel-header';
      header.innerHTML = `
        <span class="zy-panel-header-title"><span class="zy-nav-ico">${SVG.folder}</span><span>创作项目</span></span>
        <button type="button" class="zy-panel-collapse-btn" title="收起左侧栏（可随时从左边缘拉出）">${SVG.chevronsLeft}<span>收起</span></button>
      `;
      header.querySelector('.zy-panel-collapse-btn').addEventListener('click', () => setLeftCollapsed(true));
      left.insertBefore(header, left.firstChild);
    }

    // 1. 「+ 新建项目」品牌蓝醒目主按钮
    const newBtn = left.querySelector('.row > button.primary');
    if (newBtn && !newBtn.dataset.zyStyled) {
      newBtn.dataset.zyStyled = '1';
      newBtn.onclick=()=>postToParent({type:'studio-create'});
      newBtn.innerHTML = `<span class="zy-nav-ico">${SVG.plus}</span><span>新建项目</span>`;
    }

    // 2. 「做续集」「系列规范」配彩色圆角图标徽章 + 右侧识别角标，让新人一眼看清重要性
    const seqBtn = document.getElementById('sequelBtn');
    if (seqBtn && !seqBtn.dataset.zyStyled) {
      seqBtn.dataset.zyStyled = '1';
      seqBtn.innerHTML = `<span class="zy-left-ico-badge sequel">${SVG.sequel}</span><span>新建下一集</span>`;
    }
    const rulesBtn = left.querySelector('button[onclick*="showSeriesRules"]');
    if (rulesBtn && !rulesBtn.dataset.zyStyled) {
      rulesBtn.dataset.zyStyled = '1';
      rulesBtn.innerHTML = `<span class="zy-left-ico-badge rules">${SVG.rules}</span><span>系列规范与总结</span>`;
    }

    // 3. 项目列表分组标题
    const projList = document.getElementById('projList');
    if (projList && !left.querySelector('.zy-left-section-label')) {
      const label = document.createElement('div');
      label.className = 'zy-left-section-label';
      label.innerHTML = '<span>项目列表</span><span id="zyProjCount" style="font-weight:500"></span>';
      projList.parentNode.insertBefore(label, projList);
    }
    const cntEl = document.getElementById('zyProjCount');
    if (cntEl) {
      const rows = projList ? projList.querySelectorAll('.prow').length : 0;
      cntEl.textContent = rows > 0 ? String(rows) : '';
    }

    // 4. 底部锚定商业化「写作引擎与配置 + 实时额度条」状态卡（仿 Antigravity 左下角账户与额度区）
    let card = left.querySelector('.zy-left-engine-card');
    if (!card) {
      card = document.createElement('div');
      card.className = 'zy-left-engine-card';
      card.innerHTML = `
        <button type="button" class="zy-engine-pill" title="管理写作账号">
          <span class="zy-engine-avatar">AI</span>
          <span class="zy-engine-meta">
            <span class="zy-engine-name"><span class="zy-engine-name-text" id="zyEngineName">写作大脑</span></span>
            <span class="zy-engine-sub" id="zyEngineSub">管理写作账号</span>
          </span>
        </button>
        <button type="button" class="zy-left-quota-strip" id="zyLeftQuotaStrip" style="display:none" title="悬停查看额度速览 · 点击打开完整模型额度看板"></button>`;
      card.querySelector('.zy-engine-pill').addEventListener('click', () => {
        postToParent({type:'writer-connect'});
      });
      const stripEl = card.querySelector('#zyLeftQuotaStrip');
      if (stripEl) {
        stripEl.addEventListener('mouseenter', () => {
          showLeftQuotaPopover(stripEl, stripEl._zyQuotaItems || buildQuotaSummary());
        });
        stripEl.addEventListener('mouseleave', () => hideLeftQuotaPopover(false));
        stripEl.addEventListener('click', (ev) => {
          ev.stopPropagation();
          hideLeftQuotaPopover(true);
          postToParent({ type: 'open-quota-board' });
        });
      }
      left.appendChild(card);
    }
    const nameEl = document.getElementById('zyEngineName');
    if (nameEl) {
      nameEl.textContent = getWriterLabel();
    }
    renderLeftQuotaStrip();
  }

  function autoResizeTextarea(ta) {
    if (!ta) return;
    ta.style.height = 'auto';
    const next = Math.max(44, Math.min(220, ta.scrollHeight));
    ta.style.height = `${next}px`;
  }

  function enhanceComposer() {
    const composer = document.getElementById('composer');
    if (!composer || composer.dataset.zyEnhanced === '1') {
      const pillLabel = document.getElementById('zyComposerModelLabel');
      if (pillLabel) pillLabel.textContent = getWriterLabel();
      return;
    }

    const attList = document.getElementById('attList');
    const inner = composer.querySelector('.composer-inner');
    const attBtn = composer.querySelector('.attbtn');
    const ta = document.getElementById('input');
    const sendBtn = document.getElementById('sendBtn');
    const stopBtn = document.getElementById('stopBtn');
    const refBar = document.getElementById('refBar');
    if (!inner || !ta || !sendBtn) return;

    composer.dataset.zyEnhanced = '1';

    // 构建 Antigravity 悬浮极光卡片壳
    const shell = document.createElement('div');
    shell.className = 'zy-composer-shell';
    const card = document.createElement('div');
    card.className = 'zy-composer-card';
    shell.appendChild(card);

    // 1. 附件预览条放在输入盒内顶部
    if (attList) card.appendChild(attList);

    // 2. 输入框区域
    card.appendChild(inner);

    // 3. 底栏一体化工具区
    const toolbar = document.createElement('div');
    toolbar.className = 'zy-composer-toolbar';

    const leftTools = document.createElement('div');
    leftTools.className = 'zy-composer-tools-left';

    const rightTools = document.createElement('div');
    rightTools.className = 'zy-composer-tools-right';

    if (attBtn) {
      attBtn.innerHTML = SVG.plus;
      leftTools.appendChild(attBtn);
    }

    // 模型切换胶囊：弹出 Antigravity 风格的多模型分工下拉菜单
    const modelPill = document.createElement('button');
    modelPill.type = 'button';
    modelPill.className = 'zy-model-pill';
    modelPill.title = '切换模型或多模型分工模式';
    modelPill.setAttribute('aria-haspopup', 'menu');
    modelPill.setAttribute('aria-expanded', 'false');
    modelPill.innerHTML = `${SVG.spark}<span id="zyComposerModelLabel">${esc(getWriterLabel())}</span>${SVG.chevronDown}`;
    modelPill.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleModelMenu(modelPill);
      emitWorkbenchState();
    });
    leftTools.appendChild(modelPill);

    if (refBar) {
      leftTools.appendChild(refBar);
    }

    if (stopBtn) {
      stopBtn.innerHTML = `${SVG.stop}<span>停止</span>`;
      rightTools.appendChild(stopBtn);
    }

    sendBtn.innerHTML = SVG.arrowRight;
    sendBtn.title = '发送（Enter 发送，Shift+Enter 换行）';
    rightTools.appendChild(sendBtn);

    toolbar.appendChild(leftTools);
    toolbar.appendChild(rightTools);
    card.appendChild(toolbar);

    // 插入到 composer 顶部（#compHint、#quotaBar、#dropMask 保持在原位）
    composer.insertBefore(shell, composer.firstChild);

    // 输入框自动撑高 + 占位符更简洁商业化
    ta.placeholder = '输入你的创作需求、剧情想法，或粘贴截图 / 拖入参考视频（Enter 发送）';
    autoResizeTextarea(ta);
    ta.addEventListener('input', () => autoResizeTextarea(ta));
    window.creatorDesk?.mount(composer);
  }

  // ===== Antigravity 风格的多模型分工下拉菜单 =====
  const MENU_FAMILIES = [
    { key: 'gemini-4-neon', name: 'Gemini 4 Neon', group: 'gemini', levels: ['xhigh', 'high', 'medium', 'low'] },
    { key: 'gemini-helium', name: 'Gemini Helium', group: 'gemini', levels: ['xhigh', 'high', 'medium', 'low'] },
    { key: 'gemini-4-carbon', name: 'Gemini 4 Carbon', group: 'gemini', levels: ['high', 'medium', 'low'] },
    { key: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', group: 'gemini', levels: ['xhigh', 'high', 'medium', 'low'] },
    { key: 'claude-opus-5-5', name: 'Claude Opus 5.5', group: 'claude', levels: ['high', 'medium', 'low'] },
    { key: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', group: 'claude', levels: ['high', 'medium', 'low'] },
  ];
  const LEVEL_ZH = { xhigh: '极高', high: '高', medium: '中', low: '低' };
  const LEVEL_DESC = { xhigh: '品质拉满', high: '高质量', medium: '均衡更快', low: '轻量极速' };
  const DEFAULT_STUDIO_TEAM = {
    director: 'gemini-4-neon-xhigh',
    executor: 'gemini-helium-xhigh',
    decomposer: 'gemini-helium-xhigh',
    inspector: 'gemini-4-neon-xhigh',
    chore: 'gemini-helium-medium',
    choreFast: true,
  };
  let modelMenuEl = null;
  let modelSubEl = null;
  let modelMenuAnchor = null;
  let modelMenuCleanup = null;
  let modelMenuView = 'list';
  let cachedProvidersPayload = null;

  function shortModelTitle(id) {
    const raw = String(id || '');
    if (!raw) return '未设置';
    if (raw === 'studio-auto' || raw === 'gemini-auto') return '智能分工';
    if (raw === 'gemini-pro-orchestrator-neon') return 'Orchestrator (Neon)';
    if (raw === 'gemini-pro-orchestrator') return 'Orchestrator (Carbon)';
    const parts = raw.split('-');
    const lv = LEVEL_ZH[parts.at(-1)];
    if (lv) parts.pop();
    const base = parts
      .map((w) => (/^\d+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
      .join(' ')
      .replace(/ (\d+) (\d+)$/, ' $1.$2');
    return lv ? `${base} · ${lv}` : base;
  }

  function familyCompact(id) {
    return shortModelTitle(id).replace(/^Gemini (4 )?/, '').replace(/^Claude /, '').replace(' · ', ' ');
  }

  function closeModelMenu() {
    if (modelSubEl) { modelSubEl.remove(); modelSubEl = null; }
    if (modelMenuEl) { modelMenuEl.remove(); modelMenuEl = null; }
    if (modelMenuCleanup) { modelMenuCleanup(); modelMenuCleanup = null; }
    if (modelMenuAnchor) { modelMenuAnchor.setAttribute('aria-expanded', 'false'); modelMenuAnchor = null; }
    modelMenuView = 'list';
  }

  function menuIcon(kind) {
    if (kind === 'check') return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
    if (kind === 'right') return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';
    if (kind === 'gear') return '<svg width="13.5" height="13.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>';
    if (kind === 'back') return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
    if (kind === 'team') return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/></svg>';
    return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8 12h8M12 8v8"/></svg>';
  }

  async function fetchProvidersFresh() {
    const resp = await fetch('/api/providers', { cache: 'no-store' });
    if (!resp.ok) throw new Error('无法读取模型列表');
    cachedProvidersPayload = await resp.json();
    return cachedProvidersPayload;
  }

  async function selectAgyModel(modelId) {
    try {
      const resp = await fetch('/api/providers/select', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: 'agy-official', model: modelId }),
      });
      if (!resp.ok) throw new Error('切换失败');
      const data = await resp.json();
      if (cachedProvidersPayload) {
        cachedProvidersPayload.current = data.current;
        cachedProvidersPayload.label = data.label;
        cachedProvidersPayload.team = data.team || cachedProvidersPayload.team;
      }
      if (window.creatorDesk?.sync) await window.creatorDesk.sync();
      else {
        const pillLabel = document.getElementById('zyComposerModelLabel');
        if (pillLabel) pillLabel.textContent = shortModelTitle(modelId);
      }
      closeModelMenu();
      const note = document.getElementById('cd-state');
      if (note) {
        note.textContent = `已切换：${shortModelTitle(modelId)}`;
        note.classList.remove('error');
      }
      if (typeof toast === 'function') toast(`写作模型：${shortModelTitle(modelId)}`);
      emitWorkbenchState();
    } catch (err) {
      if (typeof toast === 'function') toast(err?.message || '切换模型失败');
    }
  }

  function positionMenuBox(box, anchor) {
    const rect = anchor.getBoundingClientRect();
    box.style.visibility = 'hidden';
    box.style.left = '0px';
    box.style.top = '0px';
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8));
    let top = rect.top - h - 8;
    if (top < 8) top = Math.min(window.innerHeight - h - 8, rect.bottom + 8);
    box.style.left = `${left}px`;
    box.style.top = `${Math.max(8, top)}px`;
    box.style.visibility = 'visible';
  }

  function showLevelSubmenu(rowEl, fam, currentModel, isAgy) {
    if (modelSubEl) { modelSubEl.remove(); modelSubEl = null; }
    const sub = document.createElement('div');
    sub.className = 'zy-mm-sub';
    sub.setAttribute('role', 'menu');
    sub.innerHTML = `<div class="zy-mm-subhead">${esc(fam.name)} · 思考深度</div>` +
      fam.levels.map((lv) => {
        const id = `${fam.key}-${lv}`;
        const active = isAgy && currentModel === id;
        return `<button type="button" class="zy-mm-item${active ? ' is-active' : ''}" data-model="${esc(id)}">
          <span class="zy-mm-main"><b>${esc(LEVEL_ZH[lv])}</b><small>${esc(LEVEL_DESC[lv])}</small></span>
          <span class="zy-mm-check">${active ? menuIcon('check') : ''}</span>
        </button>`;
      }).join('');
    sub.querySelectorAll('[data-model]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        void selectAgyModel(btn.dataset.model);
      });
    });
    document.body.appendChild(sub);
    const rr = rowEl.getBoundingClientRect();
    const sw = sub.offsetWidth;
    const sh = sub.offsetHeight;
    let left = rr.right + 6;
    if (left + sw > window.innerWidth - 8) left = Math.max(8, rr.left - sw - 6);
    const top = Math.max(8, Math.min(rr.top - 6, window.innerHeight - sh - 8));
    sub.style.left = `${left}px`;
    sub.style.top = `${top}px`;
    modelSubEl = sub;
  }

  function renderTeamConfigView(box, anchor, payload) {
    if (modelSubEl) { modelSubEl.remove(); modelSubEl = null; }
    const team = { ...DEFAULT_STUDIO_TEAM, ...(payload?.team || {}) };
    const options = [];
    for (const f of MENU_FAMILIES) {
      for (const lv of f.levels) {
        options.push({
          id: `${f.key}-${lv}`,
          label: `${f.name} · ${LEVEL_ZH[lv]}${f.group === 'claude' ? '（Claude 池）' : ''}`,
        });
      }
    }
    const buildSelect = (key, title, desc) => {
      const opts = options.map((o) =>
        `<option value="${esc(o.id)}"${team[key] === o.id ? ' selected' : ''}>${esc(o.label)}</option>`
      ).join('');
      return `<label class="zy-mm-field">
        <span><b>${esc(title)}</b><small>${esc(desc)}</small></span>
        <select data-team-key="${esc(key)}">${opts}</select>
      </label>`;
    };
    box.className = 'zy-mm-pop is-team';
    box.innerHTML = `
      <div class="zy-mm-team-head">
        <button type="button" class="zy-mm-back" id="zyMmBack">${menuIcon('back')}<span>返回</span></button>
        <strong>智能分工角色</strong>
        <button type="button" class="zy-mm-reset" id="zyMmReset">恢复默认</button>
      </div>
      <div class="zy-mm-team-body">
        ${buildSelect('director', '主笔 / 导演', '新写剧本、分镜站位、连续性锁、整体重写、复盘')}
        ${buildSelect('executor', '副手 / 执行', '扩写提示词、划词精修、按意见返工')}
        ${buildSelect('decomposer', '参考片拆解', '视频拉片、镜头节奏与时间轴提取')}
        ${buildSelect('inspector', '作品检查', '全新独立会话只读质检（不占主笔上下文）')}
        <label class="zy-mm-toggle">
          <input type="checkbox" id="zyMmChoreFast"${team.choreFast !== false ? ' checked' : ''}>
          <span>纯错别字 / 标点 / 编号 / 格式整理切到快档</span>
        </label>
        <div id="zyMmChoreWrap"${team.choreFast !== false ? '' : ' style="opacity:.45;pointer-events:none"'}>
          ${buildSelect('chore', '机械整理快档', '仅在不涉及剧情/画面逻辑时使用')}
        </div>
        <p class="zy-mm-tip">默认全部走 Gemini 额度池（Helium 仅 Neon 一半成本）；Claude Opus 5.5 属独立紧缺池，需要重磅片终审时再手动选用。</p>
      </div>
      <div class="zy-mm-team-foot">
        <button type="button" class="zy-mm-save" id="zyMmSave">保存并启用智能分工</button>
      </div>`;
    const choreCheck = box.querySelector('#zyMmChoreFast');
    const choreWrap = box.querySelector('#zyMmChoreWrap');
    choreCheck?.addEventListener('change', () => {
      const on = choreCheck.checked;
      choreWrap.style.opacity = on ? '1' : '.45';
      choreWrap.style.pointerEvents = on ? 'auto' : 'none';
    });
    box.querySelector('#zyMmBack')?.addEventListener('click', (e) => {
      e.stopPropagation();
      modelMenuView = 'list';
      renderModelMenuList(box, anchor, payload);
    });
    box.querySelector('#zyMmReset')?.addEventListener('click', (e) => {
      e.stopPropagation();
      for (const [k, v] of Object.entries(DEFAULT_STUDIO_TEAM)) {
        if (k === 'choreFast') { if (choreCheck) choreCheck.checked = v; choreCheck?.dispatchEvent(new Event('change')); }
        else { const sel = box.querySelector(`[data-team-key="${k}"]`); if (sel) sel.value = v; }
      }
    });
    box.querySelector('#zyMmSave')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = '正在保存…';
      const next = { choreFast: Boolean(choreCheck?.checked) };
      box.querySelectorAll('[data-team-key]').forEach((el) => { next[el.dataset.teamKey] = el.value; });
      try {
        const resp = await fetch('/api/providers/team', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
        });
        if (!resp.ok) throw new Error('保存分工配置失败');
        const saved = await resp.json();
        if (cachedProvidersPayload) cachedProvidersPayload.team = saved.team;
        await selectAgyModel('studio-auto');
      } catch (err) {
        btn.disabled = false;
        btn.textContent = '保存并启用智能分工';
        if (typeof toast === 'function') toast(err?.message || '保存失败');
      }
    });
    positionMenuBox(box, anchor);
  }

  function renderModelMenuList(box, anchor, payload) {
    if (modelSubEl) { modelSubEl.remove(); modelSubEl = null; }
    const cur = payload?.current || {};
    const isAgy = cur.providerId === 'agy-official';
    const curModel = isAgy ? String(cur.model || '') : '';
    const isAuto = isAgy && (curModel === 'studio-auto' || curModel === 'gemini-auto');
    const team = { ...DEFAULT_STUDIO_TEAM, ...(payload?.team || {}) };
    const summary = `${familyCompact(team.director)} + ${familyCompact(team.executor)}`;

    box.className = 'zy-mm-pop';
    box.innerHTML = `
      <div class="zy-mm-sec">多模型协作</div>
      <div class="zy-mm-row-wrap${isAuto ? ' is-active' : ''}">
        <button type="button" class="zy-mm-item zy-mm-mainbtn${isAuto ? ' is-active' : ''}" data-model="studio-auto">
          <span class="zy-mm-ico">${menuIcon('team')}</span>
          <span class="zy-mm-main">
            <b>智能分工 <em class="zy-mm-badge">推荐</em></b>
            <small>${esc(summary)}</small>
          </span>
          <span class="zy-mm-check">${isAuto ? menuIcon('check') : ''}</span>
        </button>
        <button type="button" class="zy-mm-gear" id="zyMmOpenTeam" title="自定义分工角色模型" aria-label="自定义分工角色模型">${menuIcon('gear')}</button>
      </div>
      <button type="button" class="zy-mm-item${isAgy && curModel === 'gemini-pro-orchestrator-neon' ? ' is-active' : ''}" data-model="gemini-pro-orchestrator-neon">
        <span class="zy-mm-ico zy-mm-dot-neon"></span>
        <span class="zy-mm-main"><b>Orchestrator (Neon) <em class="zy-mm-badge is-soft">官方</em></b><small>Neon 规划 + 高速模型执行</small></span>
        <span class="zy-mm-check">${isAgy && curModel === 'gemini-pro-orchestrator-neon' ? menuIcon('check') : ''}</span>
      </button>
      <button type="button" class="zy-mm-item${isAgy && curModel === 'gemini-pro-orchestrator' ? ' is-active' : ''}" data-model="gemini-pro-orchestrator">
        <span class="zy-mm-ico zy-mm-dot-carbon"></span>
        <span class="zy-mm-main"><b>Orchestrator (Carbon)</b><small>Carbon 深度长链路规划 + 执行</small></span>
        <span class="zy-mm-check">${isAgy && curModel === 'gemini-pro-orchestrator' ? menuIcon('check') : ''}</span>
      </button>
      <div class="zy-mm-sep"></div>
      <div class="zy-mm-sec">单模型直选</div>
      ${MENU_FAMILIES.map((f, idx) => {
        const hit = isAgy && f.levels.some((lv) => curModel === `${f.key}-${lv}`);
        const curLv = hit ? LEVEL_ZH[curModel.split('-').at(-1)] : LEVEL_ZH[f.levels[0]];
        const sep = idx === 4 ? '<div class="zy-mm-sec is-subtle">Claude 独立额度池 · 按需选用</div>' : '';
        return `${sep}<button type="button" class="zy-mm-item zy-mm-fam${hit ? ' is-active' : ''}" data-fam="${esc(f.key)}">
          <span class="zy-mm-ico ${f.group === 'claude' ? 'zy-mm-dot-claude' : 'zy-mm-dot-gem'}"></span>
          <span class="zy-mm-main"><b>${esc(f.name)}</b><span class="zy-mm-lv">${hit ? '当前 ' : ''}${esc(curLv)}</span></span>
          <span class="zy-mm-arrow">${hit ? menuIcon('check') : ''}${menuIcon('right')}</span>
        </button>`;
      }).join('')}
      <div class="zy-mm-sep"></div>
      <button type="button" class="zy-mm-item zy-mm-foot" id="zyMmAccounts">
        <span class="zy-mm-main"><b>管理写作账号 / 切换 ChatGPT…</b></span>
        <span class="zy-mm-arrow">${menuIcon('right')}</span>
      </button>`;

    box.querySelectorAll('[data-model]').forEach((btn) => {
      btn.addEventListener('mouseenter', () => {
        if (modelSubEl) { modelSubEl.remove(); modelSubEl = null; }
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        void selectAgyModel(btn.dataset.model);
      });
    });
    box.querySelector('#zyMmOpenTeam')?.addEventListener('click', (e) => {
      e.stopPropagation();
      modelMenuView = 'team';
      renderTeamConfigView(box, anchor, payload);
    });
    box.querySelectorAll('.zy-mm-fam').forEach((row) => {
      const fam = MENU_FAMILIES.find((x) => x.key === row.dataset.fam);
      if (!fam) return;
      row.addEventListener('mouseenter', () => showLevelSubmenu(row, fam, curModel, isAgy));
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        showLevelSubmenu(row, fam, curModel, isAgy);
      });
    });
    box.querySelector('#zyMmAccounts')?.addEventListener('click', (e) => {
      e.stopPropagation();
      closeModelMenu();
      postToParent({ type: 'writer-connect' });
    });
    positionMenuBox(box, anchor);
  }

  async function toggleModelMenu(anchor) {
    if (modelMenuEl && modelMenuAnchor === anchor) {
      closeModelMenu();
      return;
    }
    closeModelMenu();
    modelMenuAnchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    const box = document.createElement('div');
    box.className = 'zy-mm-pop';
    box.setAttribute('role', 'menu');
    box.innerHTML = '<div class="zy-mm-loading">正在读取模型配置…</div>';
    document.body.appendChild(box);
    modelMenuEl = box;
    positionMenuBox(box, anchor);

    const onDocClick = (e) => {
      if (modelMenuEl?.contains(e.target) || modelSubEl?.contains(e.target) || anchor.contains(e.target)) return;
      closeModelMenu();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); closeModelMenu(); anchor.focus(); }
    };
    const onResize = () => closeModelMenu();
    document.addEventListener('pointerdown', onDocClick, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    modelMenuCleanup = () => {
      document.removeEventListener('pointerdown', onDocClick, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };

    try {
      const payload = await fetchProvidersFresh();
      if (modelMenuEl !== box) return;
      if (modelMenuView === 'team') renderTeamConfigView(box, anchor, payload);
      else renderModelMenuList(box, anchor, payload);
    } catch {
      if (modelMenuEl !== box) return;
      closeModelMenu();
      postToParent({ type: 'writer-connect' });
    }
  }

  function enhanceRefBarIcons() {
    const refBar = document.getElementById('refBar');
    if (!refBar) return;
    const btn = refBar.querySelector('.refbtn');
    if (btn && !btn.dataset.zyIcoDone) {
      btn.dataset.zyIcoDone = '1';
      const cleaned = stripLeadingEmoji(btn.textContent || '');
      if (cleaned) {
        btn.innerHTML = `<span class="zy-nav-ico">${SVG.folder}</span><span>${cleaned}</span>`;
      }
    }
    refBar.querySelectorAll('.refchip').forEach((chip) => {
      if (chip.dataset.zyIcoDone) return;
      chip.dataset.zyIcoDone = '1';
      const first = chip.firstChild;
      if (first && first.nodeType === 3) {
        first.textContent = stripLeadingEmoji(first.textContent || '');
        const ico = document.createElement('span');
        ico.className = 'zy-nav-ico';
        ico.style.color = 'var(--zy-accent)';
        ico.innerHTML = SVG.folder;
        chip.insertBefore(ico, first);
      }
    });
  }

  function createRightSection(title, barCls, badgeText, badgeCls) {
    const sec = document.createElement('section');
    sec.className = 'zy-right-section';
    const head = document.createElement('div');
    head.className = 'zy-sec-head';
    head.innerHTML = `
      <span class="zy-sec-title"><span class="zy-sec-bar ${barCls || ''}"></span><span>${title}</span></span>
      ${badgeText ? `<span class="zy-sec-badge ${badgeCls || ''}">${badgeText}</span>` : ''}
    `;
    sec.appendChild(head);
    return sec;
  }

  function enhanceRightSidebar() {
    const side = document.getElementById('side');
    if (!side || !side.children.length) return;

    // 每次 renderSide() 重写 #side.innerHTML 后，里面没有 .zy-right-section，立刻自动装进五大独立精装卡片板块
    if (!side.querySelector('.zy-right-section')) {

      // 先摘下原有全部子节点，按 h3 标题自动切片
      const rawChildren = Array.from(side.children).filter(
        (el) => !el.classList.contains('zy-right-resizer') && !el.classList.contains('zy-right-header')
      );

      const groups = [];
      let cur = { title: '爆款与质检', nodes: [] };
      groups.push(cur);
      for (const el of rawChildren) {
        if (el.tagName === 'H3') {
          cur = { title: (el.textContent || '').trim(), nodes: [] };
          groups.push(cur);
        } else {
          cur.nodes.push(el);
        }
      }

      // 清空并按高端商业结构重建
      side.innerHTML = '';

      // 0. 左边缘拖拽调宽热区
      const resizer = document.createElement('div');
      resizer.className = 'zy-right-resizer';
      resizer.title = '左右拖拽调整面板宽度（双击恢复默认）';
      resizer.addEventListener('dblclick', () => {
        rightWidth = 292;
        try { window.localStorage.setItem('zy_wb_right_w', String(rightWidth)); } catch {}
        applyRightCollapsed();
      });
      resizer.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        const startX = ev.clientX;
        const startW = rightWidth;
        const appEl = document.querySelector('.app');
        appEl?.classList.add('zy-resizing');
        const onMove = (mEv) => {
          const delta = startX - mEv.clientX;
          rightWidth = Math.max(240, Math.min(460, Math.round(startW + delta)));
          appEl?.style.setProperty('--zy-right-w', `${rightWidth}px`);
        };
        const onUp = () => {
          appEl?.classList.remove('zy-resizing');
          try { window.localStorage.setItem('zy_wb_right_w', String(rightWidth)); } catch {}
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
      side.appendChild(resizer);

      // 1. 顶部固定商业头
      const header = document.createElement('div');
      header.className = 'zy-right-header';
      header.innerHTML = `
        <span class="zy-right-header-title">
          <span class="zy-right-header-ico">${SVG.panelInfo}</span>
          <span>制作进度</span>
        </span>
        <button type="button" class="zy-right-collapse-btn" title="收起右侧面板（可随时从右边缘拉出）"><span>收起</span>${SVG.chevronsRight}</button>
      `;
      header.querySelector('.zy-right-collapse-btn').addEventListener('click', () => setRightCollapsed(true));
      side.appendChild(header);

      // 2. 逐个板块装入独立纯白精装白卡
      for (const g of groups) {
        if (!g.nodes.length) continue;

        if (g.title === '爆款与质检') {
          const sec = createRightSection('创作工具', 'amber', 'AI 赋能', '');
          for (const el of g.nodes) sec.appendChild(el);
          side.appendChild(sec);          continue;
        }

        if (g.title === '文档') {
          const docRows = g.nodes.filter((n) => n.classList.contains('docrow'));
          const readyCount = docRows.filter((n) => !n.classList.contains('none')).length;
          const badgeCls = readyCount === docRows.length && docRows.length > 0 ? 'ok' : 'blue';
          const sec = createRightSection('本集文档', 'blue', `${readyCount}/${docRows.length}`, badgeCls);

          if (docRows.length) {
            const listBox = document.createElement('div');
            listBox.className = 'zy-doc-list';
            for (const row of docRows) listBox.appendChild(row);
            sec.appendChild(listBox);
          }

          for (const el of g.nodes) {
            if (el.classList.contains('docrow')) continue;
            const txt = (el.textContent || '').trim();
            if (txt.startsWith('自动核对')) {
              el.classList.add('zy-check-banner');
              if (txt.includes('没有发现问题')) {
                el.classList.add('ok');
                el.innerHTML = `${SVG.checkCircle}<span>${el.innerHTML}</span>`;
              } else if (el.querySelector('.err')) {
                el.classList.add('warn');
              }
            } else if (el.tagName === 'DIV' && el.classList.contains('muted')) {
              el.classList.add('zy-submit-hint');
            }
            sec.appendChild(el);
          }
          side.appendChild(sec);
          continue;
        }

        if (g.title === '生图') {
          let progressText = '';
          const progressNode = g.nodes.find((n) => n.tagName === 'DIV' && n.classList.contains('small'));
          if (progressNode) progressText = (progressNode.textContent || '').trim();
          const isAllDone = progressText.includes('全部完成');
          const sec = createRightSection('视觉生图资产', 'emerald', progressText || '画廊', isAllDone ? 'ok' : 'blue');

          const imgButtons = [];
          for (const el of g.nodes) {
            if (el === progressNode && isAllDone) continue; // 状态已提炼到醒目标题胶囊，去掉多余散字
            if (el.tagName === 'BUTTON') {
              imgButtons.push(el);
            } else {
              sec.appendChild(el);
            }
          }
          if (imgButtons.length) {
            const grid = document.createElement('div');
            grid.className = 'zy-img-actions';
            for (const b of imgButtons) grid.appendChild(b);
            sec.appendChild(grid);
          }
          side.appendChild(sec);
          continue;
        }

        if (g.title === '视频提示词') {
          const sec = createRightSection('视频与画布生产', 'indigo', '工作流', '');
          for (const el of g.nodes) {
            el.style.marginTop = '0';
            sec.appendChild(el);
          }
          side.appendChild(sec);
          continue;
        }

        // 最终文档 / 文件夹
        const sec = createRightSection(g.title === '最终文档' ? '最终交付归档' : '本地文件', 'slate', '本地文件', '');
        const finalRows = g.nodes.filter((n) => n.classList.contains('docrow'));
        if (finalRows.length) {
          const listBox = document.createElement('div');
          listBox.className = 'zy-doc-list';
          listBox.style.marginBottom = '9px';
          for (const r of finalRows) listBox.appendChild(r);
          sec.appendChild(listBox);
        }
        for (const el of g.nodes) {
          if (el.classList.contains('docrow')) continue;
          el.style.marginTop = '0';
          sec.appendChild(el);
        }
        side.appendChild(sec);
      }
    }

    // 统一精修各卡片图标、引导箭头与专业商业文案（去口头语）
    const viralBtn = side.querySelector('.vidbtn.viralbtn');
    if (viralBtn && !viralBtn.dataset.zyStyled) {
      viralBtn.dataset.zyStyled = '1';
      const sub = viralBtn.querySelector('.small');
      if (sub && (sub.textContent || '').includes('上传爆款视频 / 说需求')) {
        sub.textContent = '从参考片提取叙事节奏与镜头结构';
      }
      const subHtml = sub ? sub.outerHTML : '';
      viralBtn.innerHTML = `<span class="zy-side-card-head"><span class="zy-side-icon viral">${SVG.flame}</span><span>参考片拆解</span><span class="zy-side-card-arrow">${SVG.chevronRight}</span></span>${subHtml}`;
    }

    const acceptBtn = side.querySelector('.vidbtn.acceptbtn');
    if (acceptBtn && !acceptBtn.dataset.zyStyled) {
      acceptBtn.dataset.zyStyled = '1';
      const spin = acceptBtn.querySelector('.spin');
      const sub = acceptBtn.querySelector('.small');
      if (sub && (sub.textContent || '').includes('不达标就打回')) {
        sub.textContent = '检查故事节奏、制作质量与修改建议';
      }
      const subHtml = sub ? sub.outerHTML : '';
      acceptBtn.innerHTML = `<span class="zy-side-card-head"><span class="zy-side-icon accept">${SVG.checkShield}</span><span>作品检查</span><span class="zy-side-card-arrow">${spin ? '<span class="spin"></span>' : SVG.chevronRight}</span></span>${subHtml}`;
    }

    side.querySelectorAll('.zy-submit-hint').forEach((el) => {
      const txt = (el.textContent || '').trim();
      if (txt.includes('先在对话里让 AI 写出剧本')) {
        el.textContent = '请先在对话区完成剧本创作，确认后解锁全流程提示词生成';
      } else if (txt.includes('图片文件夹里已有的图默认保留')) {
        el.textContent = '确认文档无误后推进视觉生成；已有成图默认保留，执行前可预览任务清单';
      }
    });

    side.querySelectorAll('.vidbtn:not(.viralbtn):not(.acceptbtn)').forEach((btn) => {
      if (btn.dataset.zyStyled) return;
      btn.dataset.zyStyled = '1';
      const text = btn.textContent || '';
      const sub = btn.querySelector('.small');
      const subHtml = sub ? sub.outerHTML : '';
      if (text.includes('视频提示词')) {
        btn.innerHTML = `<span class="zy-side-card-head"><span class="zy-side-icon video">${SVG.video}</span><span>视频提示词工作区</span><span class="zy-side-card-arrow">${SVG.chevronRight}</span></span>${subHtml}`;
      } else if (text.includes('画布')) {
        btn.innerHTML = `<span class="zy-side-card-head"><span class="zy-side-icon canvas">${SVG.canvas}</span><span>进入无限画布</span><span class="zy-side-card-arrow">${SVG.chevronRight}</span></span>${subHtml}`;
      }
    });

    // 文档行：剥离旧 emoji，配统一冷冽高级石墨图标（悬浮反白黑底，拒绝五颜六色彩虹糖）
    side.querySelectorAll('.docrow').forEach((row) => {
      if (row.dataset.zyStyled) return;
      row.dataset.zyStyled = '1';
      const first = row.firstChild;
      if (first && first.nodeType === 3) {
        const cleanTitle = stripLeadingEmoji(first.textContent || '');
        first.textContent = cleanTitle;
        let iconSvg = SVG.file;
        if (cleanTitle.includes('剧本')) iconSvg = SVG.script;
        else if (cleanTitle.includes('分镜')) iconSvg = SVG.board;
        else if (cleanTitle.includes('图片')) iconSvg = SVG.image;
        else if (cleanTitle.includes('视频')) iconSvg = SVG.video;
        else if (cleanTitle.includes('配音') || cleanTitle.includes('音乐')) iconSvg = SVG.audio;
        else if (/\.docx?$|\.md$/i.test(cleanTitle)) iconSvg = SVG.rules;

        const ico = document.createElement('span');
        ico.className = 'zy-doc-ico';
        ico.innerHTML = iconSvg;
        row.insertBefore(ico, first);
      }
    });

    const docPanel=side.querySelector('.zy-doc-list')?.closest('section');
    const firstPanel=side.querySelector('section');if(docPanel&&firstPanel&&docPanel!==firstPanel)firstPanel.before(docPanel);
    // 主行动按钮加星芒图标
    const submitBtn = side.querySelector('button.submit');
    if (submitBtn && !submitBtn.dataset.zyStyled) {
      submitBtn.dataset.zyStyled = '1';
      const label = (submitBtn.textContent || '').trim();
      submitBtn.innerHTML = `${SVG.spark}<span>${label}</span>`;
    }

    // 底部次按钮精简文案并配统一线性图标
    side.querySelectorAll('button:not(.vidbtn):not(.primary):not(.zy-right-collapse-btn)').forEach((btn) => {
      if (btn.dataset.zyStyled) return;
      btn.dataset.zyStyled = '1';
      const clean = stripLeadingEmoji(btn.textContent || '');
      btn.classList.add('zy-side-action-btn');
      if (clean.includes('查看全部图片')) {
        btn.innerHTML = `<span class="zy-nav-ico">${SVG.image}</span><span>全部图片</span>`;
      } else if (clean.includes('资产管理')) {
        btn.classList.add('primary-outline');
        btn.title = clean;
        btn.innerHTML = `<span class="zy-nav-ico">${SVG.assets}</span><span>资产管理</span>`;
      } else if (clean.includes('文件夹')) {
        btn.innerHTML = `<span class="zy-nav-ico">${SVG.folder}</span><span>${clean}</span>`;
      }
    });
  }

  function enhanceChatMessages() {
    const chatInner = document.getElementById('chatInner');
    if (!chatInner) return;

    // 清理聊天中产出文档卡片里的旧 📄 emoji，替换为精致线性 SVG
    chatInner.querySelectorAll('.doccard').forEach((card) => {
      if (card.dataset.zyIcoDone) return;
      card.dataset.zyIcoDone = '1';
      const first = card.firstChild;
      if (first && first.nodeType === 3) {
        first.textContent = stripLeadingEmoji(first.textContent || '');
        const ico = document.createElement('span');
        ico.className = 'zy-nav-ico';
        ico.style.color = 'var(--zy-accent)';
        ico.innerHTML = SVG.file;
        card.insertBefore(ico, first);
      }
    });

    chatInner.querySelectorAll('.msg.assistant:not(.live)').forEach((msgEl) => {
      if (msgEl.dataset.zyCopyBound) return;
      msgEl.dataset.zyCopyBound = '1';
      const bubble = msgEl.querySelector('.bubble');
      if (!bubble) return;
      let stepsEl = bubble.querySelector('.steps');
      if (!stepsEl) {
        stepsEl = document.createElement('div');
        stepsEl.className = 'steps';
        bubble.appendChild(stepsEl);
      }
      if (!stepsEl.querySelector('.zy-copy-msg-btn')) {
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'zy-copy-msg-btn';
        copyBtn.title = '复制本条回复';
        copyBtn.innerHTML = `${SVG.copy}<span>复制</span>`;
        copyBtn.addEventListener('click', async () => {
          const clone = bubble.cloneNode(true);
          clone.querySelectorAll('.steps, .ck-card, .tl-tools, .doccards, .cd-history').forEach((n) => n.remove());
          clone.querySelectorAll('.cd-break').forEach(n=>n.replaceWith(document.createTextNode('\n')));
          clone.querySelectorAll('.cd-reply>div,.cd-reply>strong').forEach(n=>n.append(document.createTextNode('\n')));
          const text = (clone.textContent || '').trim();
          if (!text) return;
          try {
            await navigator.clipboard.writeText(text);
            copyBtn.innerHTML = `${SVG.check}<span>已复制</span>`;
            window.setTimeout(() => {
              copyBtn.innerHTML = `${SVG.copy}<span>复制</span>`;
            }, 1500);
          } catch { /* ignore */ }
        });
        stepsEl.appendChild(copyBtn);
      }
    });
  }

  // =========================================================================
  // 商业级自定义弹出下拉框（彻底替换原生 Windows 丑 <select> + 专业术语映射）
  // =========================================================================
  const OPTION_PRO_META = {
    '省钱': { title: '标准质检', desc: '缩略图单次校验，兼顾效率与成本' },
    '严格': { title: '严格质检', desc: '原图高精度校验，未达标自动重绘' },
    '不验收': { title: '关闭质检', desc: '跳过自动校验，出图后人工筛选' },
    '省钱：缩小图片验收一次，不通过不自动重画': { title: '标准质检', desc: '缩略图单次校验，兼顾效率与成本' },
    '严格：原图验收，不通过自动重画（最贵）': { title: '严格质检', desc: '原图高精度校验，未达标自动重绘' },
    '不验收：生成完自己看图（最省）': { title: '关闭质检', desc: '跳过自动校验，出图后人工筛选' },
    '深度默认': { title: '默认强度', desc: '跟随当前质检模型推荐档位' },
    '深度最少': { title: '极速校验', desc: '最低推理耗时与算力消耗' },
    '深度低': { title: '轻量校验', desc: '平衡校验速度与画面检查精度' },
    '深度中': { title: '标准校验', desc: '常规多维一致性与质量核验' },
    '深度高': { title: '深度校验', desc: '最高精度细节、构图与人物核验' },
  };

  function mapProOption(rawText) {
    const t = String(rawText || '').trim();
    if (OPTION_PRO_META[t]) return OPTION_PRO_META[t];
    if (t.includes(' · 省钱')) {
      return { title: t.replace(' · 省钱', ''), tag: '高性价比' };
    }
    if (t.startsWith('默认（') && t.includes('深度')) {
      return { title: t.replace('最少', '极速'), desc: '系统推荐默认质检配置' };
    }
    return { title: t };
  }

  let activeSelectPopover = null;
  let activeSelectTrigger = null;
  function closeCommercialSelect() {
    if (activeSelectPopover) {
      activeSelectPopover.remove();
      activeSelectPopover = null;
    }
    if (activeSelectTrigger) {
      activeSelectTrigger.classList.remove('open');
      activeSelectTrigger = null;
    }
  }
  document.addEventListener('mousedown', (e) => {
    if (!activeSelectPopover) return;
    if (activeSelectPopover.contains(e.target) || activeSelectTrigger?.contains(e.target)) return;
    closeCommercialSelect();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeCommercialSelect();
  });

  function upgradeCommercialSelects(scope) {
    if (!scope) return;
    // 同步提纯参数条里的口语化标签
    scope.querySelectorAll('.concctl > .small:first-child').forEach((lbl) => {
      const txt = (lbl.textContent || '').trim();
      if (txt === '生图模型') lbl.textContent = '绘图模型';
      else if (txt === '验收') lbl.textContent = '质检模式';
      else if (txt === '验收模型') lbl.textContent = '质检模型';
      else if (txt === '同时生成') lbl.textContent = '并发任务';
      else if (txt === '视频模型') lbl.textContent = '视频引擎';
    });

    scope.querySelectorAll('select').forEach((sel) => {
      if (sel.dataset.zySelectUpgraded === '1') {
        const trg = sel.nextElementSibling;
        if (trg && trg.classList.contains('zy-select-trigger')) {
          const curOpt = sel.options[sel.selectedIndex];
          const meta = mapProOption(curOpt ? curOpt.textContent : '');
          const txtEl = trg.querySelector('.zy-select-trigger-text');
          if (txtEl) txtEl.textContent = meta.title;
          trg.disabled = sel.disabled;
        }
        return;
      }
      sel.dataset.zySelectUpgraded = '1';
      sel.classList.add('zy-select-native-hidden');

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'zy-select-trigger';
      trigger.disabled = sel.disabled;
      const curOpt = sel.options[sel.selectedIndex];
      const initMeta = mapProOption(curOpt ? curOpt.textContent : '');
      trigger.innerHTML = `<span class="zy-select-trigger-text">${initMeta.title}</span><span class="zy-select-trigger-chev">${SVG.chevronDown}</span>`;

      trigger.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (sel.disabled) return;
        const alreadyOpen = activeSelectTrigger === trigger;
        closeCommercialSelect();
        if (alreadyOpen) return;

        const pop = document.createElement('div');
        pop.className = 'zy-select-popover';
        Array.from(sel.options).forEach((opt, idx) => {
          const meta = mapProOption(opt.textContent || '');
          const item = document.createElement('button');
          item.type = 'button';
          item.className = `zy-select-opt${idx === sel.selectedIndex ? ' active' : ''}`;
          item.innerHTML = `
            <span class="zy-select-opt-main">
              <span class="zy-select-opt-title"><span>${meta.title}</span>${meta.tag ? `<span class="zy-select-opt-tag">${meta.tag}</span>` : ''}</span>
              ${meta.desc ? `<span class="zy-select-opt-desc">${meta.desc}</span>` : ''}
            </span>
            ${idx === sel.selectedIndex ? `<span class="zy-select-opt-check">${SVG.check}</span>` : ''}
          `;
          item.addEventListener('click', (clickEv) => {
            clickEv.stopPropagation();
            sel.selectedIndex = idx;
            sel.value = opt.value;
            const txtEl = trigger.querySelector('.zy-select-trigger-text');
            if (txtEl) txtEl.textContent = meta.title;
            closeCommercialSelect();
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          });
          pop.appendChild(item);
        });

        document.body.appendChild(pop);
        const r = trigger.getBoundingClientRect();
        const popRect = pop.getBoundingClientRect();
        let left = r.left;
        if (left + popRect.width > window.innerWidth - 12) {
          left = Math.max(12, window.innerWidth - popRect.width - 12);
        }
        let top = r.bottom + 6;
        if (top + popRect.height > window.innerHeight - 12) {
          top = Math.max(12, r.top - popRect.height - 6);
        }
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;

        trigger.classList.add('open');
        activeSelectPopover = pop;
        activeSelectTrigger = trigger;
      });

      sel.parentNode.insertBefore(trigger, sel.nextSibling);
    });
  }

  // =========================================================================
  // 内部二级子页面（产出文档 / 生图画廊 / 资产管理 / 视频提示词 / 声线库）商业化增强
  // =========================================================================
  let notesCollapsed = false;
  try {
    notesCollapsed = window.localStorage.getItem('zy_wb_notes_collapsed') === '1';
  } catch { /* ignore */ }

  function ensureNotesDockHandle() {
    let handle = document.getElementById('zyNotesDockHandle');
    if (!handle && document.body) {
      handle = document.createElement('button');
      handle.id = 'zyNotesDockHandle';
      handle.type = 'button';
      handle.className = 'zy-right-dock-handle hidden';
      handle.title = '展开右侧审稿与修订面板';
      handle.innerHTML = `${SVG.chevronsLeft}<span class="zy-dock-txt">审稿批注</span>`;
      handle.addEventListener('click', () => {
        notesCollapsed = false;
        try { window.localStorage.setItem('zy_wb_notes_collapsed', '0'); } catch {}
        applyNotesCollapsed();
      });
      document.body.appendChild(handle);
    }
    if (handle) {
      const edBody = document.querySelector('.ed-body');
      const show = Boolean(notesCollapsed && edBody && getCurrentView() === 'doc');
      handle.classList.toggle('hidden', !show);
    }
  }

  function applyNotesCollapsed() {
    const edBody = document.querySelector('.ed-body');
    if (edBody) edBody.classList.toggle('zy-notes-collapsed', notesCollapsed);
    ensureNotesDockHandle();
  }

  function enhanceDocBodyTypography() {
    const docInner = document.getElementById('docInner');
    if (!docInner || docInner.querySelector('textarea.raw')) return;

    docInner.querySelectorAll('.ln').forEach((ln) => {
      if (ln.dataset.zyTypoDone === '1') return;
      ln.dataset.zyTypoDone = '1';

      // 1. 视觉隐藏标题行首裸露的 Markdown 井号（# / ## / ###），呈现纯净出版级标题
      if (ln.classList.contains('h1') || ln.classList.contains('h2') || ln.classList.contains('h3')) {
        const raw = ln.textContent || '';
        const m = raw.match(/^(#{1,6}\s+)(.*)$/);
        if (m) {
          const rest = m[2].replace(
            /(【[^】]{1,18}】)/g,
            '<span class="zy-script-tag">$1</span>'
          );
          ln.innerHTML = `<span class="zy-md-hash">${m[1]}</span>${rest}`;
          return;
        }
      }

      // 2. 高亮影视剧本专业场记标记（【画外】【画内】【旁白】【地图】【皮影】等），提升专业阅读辨识度
      if (!ln.classList.contains('tbl') && !ln.closest('.code')) {
        const raw = ln.textContent || '';
        if (/【[^】]{1,14}】/.test(raw) && !ln.querySelector('.zy-script-tag')) {
          const escaped = raw
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          ln.innerHTML = escaped.replace(
            /(【(?:画外|画内|旁白|地图|皮影|拉近[^】]{0,10}|转场|音效|字幕|镜头|特写|全景|中景|近景)[^】]{0,8}】)/g,
            '<span class="zy-script-tag">$1</span>'
          );
        }
      }
    });

    // 3. 扫描章节标题并生成吸顶「章节目录一键导航条」（与视频分镜导航同源，支持滚轮横滑 + 滚动自动高亮）
    enhanceDocTocNav();
  }

  function enhanceDocTocNav() {
    const doc = document.getElementById('doc');
    const docInner = document.getElementById('docInner');
    if (!doc || !docInner) return;

    // 源码手动编辑模式不显示目录导航
    if (docInner.querySelector('textarea.raw')) {
      doc.querySelector('.zy-doc-toc-bar')?.remove();
      return;
    }

    const h1s = Array.from(docInner.querySelectorAll('.ln.h1'));
    const h2s = Array.from(docInner.querySelectorAll('.ln.h2'));
    const h3s = Array.from(docInner.querySelectorAll('.ln.h3'));

    // 智能挑选导航粒度：优先展示全部 H2；若 H2 很少（如图片提示词主要是 ### @图片N），则纳入 H3；加上首个 H1 作「顶部」入口
    let targets = [];
    if (h2s.length >= 2) {
      targets = h1s.length ? [h1s[0], ...h2s] : h2s;
    } else if (h3s.length >= 2) {
      targets = h1s.length ? [h1s[0], ...h2s, ...h3s] : [...h2s, ...h3s];
    } else {
      targets = [...h1s, ...h2s, ...h3s];
    }

    // 按文档中真实出现顺序去重排序，并为当前存活 DOM 标题实时写入定位索引（杜绝重绘后闭包引用失效！）
    targets = Array.from(new Set(targets)).sort((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
    );
    targets.forEach((el, idx) => {
      el.dataset.zyTocIdx = String(idx);
    });

    const sig = targets
      .map((el) => (el.textContent || '').replace(/^#+\s*/, '').trim().slice(0, 24))
      .join('|');

    const existing = doc.querySelector('.zy-doc-toc-bar');
    if (targets.length < 2) {
      existing?.remove();
      return;
    }
    if (existing && existing.dataset.zyTocSig === sig) return;
    existing?.remove();

    const bar = document.createElement('div');
    bar.className = 'zy-doc-toc-bar';
    bar.dataset.zyTocSig = sig;

    const label = document.createElement('span');
    label.className = 'zy-vjump-label';
    label.innerHTML = `<span class="zy-nav-ico" style="color:var(--zy-accent)">${SVG.listView}</span><span>章节导航</span>`;

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'zy-vjump-scroll-btn';
    prevBtn.title = '向左滑动章节目录';
    prevBtn.innerHTML = SVG.chevronLeft;

    const track = document.createElement('div');
    track.className = 'zy-doc-toc-track';

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'zy-vjump-scroll-btn';
    nextBtn.title = '向右滑动章节目录';
    nextBtn.innerHTML = SVG.chevronRight;

    prevBtn.addEventListener('click', () => track.scrollBy({ left: -260, behavior: 'smooth' }));
    nextBtn.addEventListener('click', () => track.scrollBy({ left: 260, behavior: 'smooth' }));
    track.addEventListener(
      'wheel',
      (ev) => {
        if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
          ev.preventDefault();
          track.scrollLeft += ev.deltaY;
        }
      },
      { passive: false }
    );

    let spyLockUntil = 0;

    function scrollChipIntoTrack(chipEl) {
      if (!chipEl || !track) return;
      const cLeft = chipEl.offsetLeft;
      const cRight = cLeft + chipEl.offsetWidth;
      const vLeft = track.scrollLeft;
      const vRight = vLeft + track.clientWidth;
      if (cLeft < vLeft + 12) {
        track.scrollLeft = Math.max(0, cLeft - 16);
      } else if (cRight > vRight - 12) {
        track.scrollLeft = cRight - track.clientWidth + 16;
      }
    }

    const chips = targets.map((el, idx) => {
      const rawTitle = (el.textContent || '').replace(/^#+\s*/, '').trim();
      const shortTitle = idx === 0 && el.classList.contains('h1') ? '文档概览' : rawTitle;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `zy-doc-toc-chip${idx === 0 ? ' on' : ''}`;
      chip.title = rawTitle;
      chip.textContent = shortTitle.length > 18 ? `${shortTitle.slice(0, 18)}…` : shortTitle;
      chip.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const liveDoc = document.getElementById('doc') || doc;
        const liveInner = document.getElementById('docInner') || docInner;
        const liveEl = liveInner.querySelector(`[data-zy-toc-idx="${idx}"]`);
        if (!liveEl) return;

        // 标记原生 scrollRestore 已完成，防止旧记忆位置拉扯滚动条
        liveDoc._wbDone = true;
        spyLockUntil = Date.now() + 800;

        chips.forEach((c, ci) => c.classList.toggle('on', ci === idx));
        scrollChipIntoTrack(chip);

        const barH = bar.offsetHeight || 48;
        const targetTop = Math.max(
          0,
          Math.round(
            liveEl.getBoundingClientRect().top -
              liveDoc.getBoundingClientRect().top +
              liveDoc.scrollTop -
              barH -
              18
          )
        );
        // 一步精准直达（绝不触发 Chromium 并发 smooth scroll 相互打断 Bug！）
        liveDoc.scrollTop = targetTop;
        // 二次校准：若点击的是顶部概览，确保回到 0；若粘性条切换高度，补齐微小像素差
        window.requestAnimationFrame(() => {
          if (idx === 0) {
            liveDoc.scrollTop = 0;
          } else {
            const diff =
              liveEl.getBoundingClientRect().top -
              liveDoc.getBoundingClientRect().top -
              (bar.offsetHeight || 48) -
              18;
            if (Math.abs(diff) > 4) {
              liveDoc.scrollTop = Math.max(0, Math.round(liveDoc.scrollTop + diff));
            }
          }
        });

        liveEl.classList.remove('zy-doc-flash');
        void liveEl.offsetWidth;
        liveEl.classList.add('zy-doc-flash');
      });
      track.appendChild(chip);
      return chip;
    });

    bar.appendChild(label);
    bar.appendChild(prevBtn);
    bar.appendChild(track);
    bar.appendChild(nextBtn);
    doc.insertBefore(bar, docInner);

    // 滚动监听：实时查询当前存活标题节点，精准高亮当前阅读章节（不调用 smooth scrollIntoView，绝不干扰主滚动）
    if (doc._zyTocScrollHandler) {
      doc.removeEventListener('scroll', doc._zyTocScrollHandler);
    }
    let spyRaf = 0;
    doc._zyTocScrollHandler = () => {
      if (Date.now() < spyLockUntil || spyRaf) return;
      spyRaf = window.requestAnimationFrame(() => {
        spyRaf = 0;
        const liveInner = document.getElementById('docInner');
        if (!liveInner) return;
        const liveTargets = Array.from(liveInner.querySelectorAll('[data-zy-toc-idx]'));
        if (!liveTargets.length) return;

        // 滚到底部时自动高亮最后一个章节
        const nearBottom = doc.scrollHeight - doc.scrollTop - doc.clientHeight < 16;
        let activeIdx = 0;
        if (nearBottom) {
          activeIdx = Number(liveTargets[liveTargets.length - 1].dataset.zyTocIdx || liveTargets.length - 1);
        } else {
          const baseTop = doc.getBoundingClientRect().top + (bar.offsetHeight || 48) + 36;
          for (let i = 0; i < liveTargets.length; i += 1) {
            if (liveTargets[i].getBoundingClientRect().top <= baseTop) {
              activeIdx = Number(liveTargets[i].dataset.zyTocIdx || i);
            } else {
              break;
            }
          }
        }
        chips.forEach((c, ci) => {
          const isOn = ci === activeIdx;
          if (c.classList.contains('on') !== isOn) {
            c.classList.toggle('on', isOn);
            if (isOn) scrollChipIntoTrack(c);
          }
        });
      });
    };
    doc.addEventListener('scroll', doc._zyTocScrollHandler, { passive: true });
  }

  function styleBackButtons(root) {
    if (!root) return;
    root.querySelectorAll('.ed-top button').forEach((btn) => {
      if (btn.dataset.zyBackDone) return;
      const txt = (btn.textContent || '').trim();
      if (txt === '← 返回对话' || txt === '返回对话') {
        btn.dataset.zyBackDone = '1';
        btn.classList.add('hidden');
        return;
      }
      if (txt.startsWith('←')) {
        btn.dataset.zyBackDone = '1';
        btn.classList.add('zy-back-btn');
        btn.innerHTML = `${SVG.arrowLeft}<span>${txt.replace(/^←\s*/, '')}</span>`;
      }
    });
  }

  function enhanceDocEditor() {
    const main = document.getElementById('main');
    if (!main) return;
    const notes = document.getElementById('notes');
    const doc = document.getElementById('doc');
    if (!notes || !doc) {
      ensureNotesDockHandle();
      return;
    }

    styleBackButtons(main);
    applyNotesCollapsed();
    enhanceDocBodyTypography();

    const rawBtn = document.getElementById('rawBtn');
    if (rawBtn && !rawBtn.dataset.zyIcoDone) {
      rawBtn.dataset.zyIcoDone = '1';
      const label = (rawBtn.textContent || '').trim();
      rawBtn.style.display = 'inline-flex';
      rawBtn.style.alignItems = 'center';
      rawBtn.style.gap = '6px';
      rawBtn.innerHTML = `${SVG.edit}<span>${label}</span>`;
    }

    // 把右侧 #notes 升级为带收起头 + 三张独立精装纯白板块卡 + 专业商业文案
    if (notes.children.length > 0 && !notes.querySelector('.zy-notes-card')) {
      const children = Array.from(notes.children);
      const topStatus = [];
      const overallNodes = [];
      const annotNodes = [];
      const actionNodes = [];

      let bucket = 'top';
      for (const el of children) {
        if (el.tagName === 'HR') { bucket = 'action'; continue; }
        if (el.tagName === 'H3') {
          const t = (el.textContent || '').trim();
          if (t.includes('整体修改')) { bucket = 'overall'; continue; }
          if (t.includes('划词')) { bucket = 'annot'; continue; }
        }
        if (el.id === 'sendNotesBtn') { annotNodes.push(el); continue; }
        if (el.classList.contains('submit')) { bucket = 'action'; actionNodes.push(el); continue; }
        if (bucket === 'top') topStatus.push(el);
        else if (bucket === 'overall') overallNodes.push(el);
        else if (bucket === 'annot') annotNodes.push(el);
        else actionNodes.push(el);
      }

      notes.innerHTML = '';

      const header = document.createElement('div');
      header.className = 'zy-right-header';
      header.innerHTML = `
        <span class="zy-right-header-title">
          <span class="zy-right-header-ico">${SVG.edit}</span>
          <span>审稿与 AI 修订</span>
        </span>
        <button type="button" class="zy-right-collapse-btn" title="收起审稿面板（专注阅读正文）"><span>收起</span>${SVG.chevronsRight}</button>
      `;
      header.querySelector('.zy-right-collapse-btn').addEventListener('click', () => {
        notesCollapsed = true;
        try { window.localStorage.setItem('zy_wb_notes_collapsed', '1'); } catch {}
        applyNotesCollapsed();
      });
      notes.appendChild(header);

      for (const el of topStatus) notes.appendChild(el);

      if (overallNodes.length) {
        const card1 = document.createElement('section');
        card1.className = 'zy-notes-card';
        card1.innerHTML = `<div class="zy-sec-head"><span class="zy-sec-title"><span class="zy-sec-bar"></span><span>全局修订指令</span></span><span class="zy-sec-badge blue">整篇润色</span></div>`;
        for (const el of overallNodes) {
          if (el.classList.contains('muted') && (el.textContent || '').includes('对整份文档不满意')) {
            el.textContent = '输入全局调整方向，AI 将统筹润色或重构整份文档。';
          }
          if (el.id === 'overall') {
            el.placeholder = '示例：加快开篇叙事节奏、强化结尾反转张力、统一台词质感…';
          }
          card1.appendChild(el);
        }
        notes.appendChild(card1);
      }

      if (annotNodes.length) {
        const count = annotNodes.filter((n) => n.classList.contains('note')).length;
        const card2 = document.createElement('section');
        card2.className = 'zy-notes-card';
        card2.innerHTML = `<div class="zy-sec-head"><span class="zy-sec-title"><span class="zy-sec-bar indigo"></span><span>局部划词批注</span></span><span class="zy-sec-badge">${count} 条</span></div>`;
        for (const el of annotNodes) {
          const txt = (el.textContent || '').trim();
          if (el.classList.contains('muted') && txt.includes('在左边用鼠标选中一段文字')) {
            el.textContent = '划选左侧正文任意段落添加局部修订意见，支持批量汇总后一键提交。';
          } else if (el.classList.contains('muted') && txt === '还没有划词意见') {
            el.textContent = '暂无局部批注';
          }
          card2.appendChild(el);
        }
        notes.appendChild(card2);
      }

      if (actionNodes.length) {
        const card3 = document.createElement('section');
        card3.className = 'zy-notes-card';
        card3.innerHTML = `<div class="zy-sec-head"><span class="zy-sec-title"><span class="zy-sec-bar slate"></span><span>进入下一阶段</span></span><span class="zy-sec-badge ok">流程推进</span></div>`;
        for (const el of actionNodes) {
          if (el.tagName === 'BUTTON' && el.classList.contains('submit') && !el.dataset.zyStyled) {
            el.dataset.zyStyled = '1';
            const lbl = (el.textContent || '').trim();
            el.style.display = 'inline-flex';
            el.style.alignItems = 'center';
            el.style.justifyContent = 'center';
            el.style.gap = '6px';
            el.innerHTML = `${SVG.spark}<span>${lbl}</span>`;
          }
          if (el.tagName === 'DIV' && el.classList.contains('muted')) {
            el.classList.add('zy-submit-hint');
            if ((el.textContent || '').includes('图片文件夹里已有的图默认保留')) {
              el.textContent = '确认文档无误后推进视觉生成；已有成图默认保留，执行前将预览任务清单。';
            }
          }
          card3.appendChild(el);
        }
        notes.appendChild(card3);
      }
    }

    // 精炼「提交 AI 修订」按钮文案（避免拖着长长供应商名）
    const sendNotesBtn = document.getElementById('sendNotesBtn');
    if (sendNotesBtn) {
      const raw = (sendNotesBtn.textContent || '').trim();
      if (raw.startsWith('发送给')) {
        const suffix = raw.match(/（.+）/)?.[0] || '';
        sendNotesBtn.title='提交 AI 修订'+suffix; sendNotesBtn.textContent='提交 AI 修订';
      }
    }
  }

  function enhanceGalleryCards(container) {
    if (!container) return;
    container.querySelectorAll('.gcard').forEach((card) => {
      // 1. 将状态徽标提升到图片右上角磨砂玻璃角标，彻底解决卡片标题被挤换行 & 高低不齐！
      const im = card.querySelector('.im');
      const headRow = card.querySelector('.meta > .row:first-child');
      if (im && headRow && !im.querySelector('.zy-card-status-float')) {
        const badge = headRow.querySelector('.badge');
        if (badge) {
          const floatBadge = document.createElement('span');
          const clsList = ['zy-card-status-float'];
          for (const c of ['b-ok', 'b-bad', 'b-pick', 'b-run', 'b-new']) {
            if (badge.classList.contains(c)) clsList.push(c);
          }
          floatBadge.className = clsList.join(' ');
          floatBadge.textContent = stripLeadingEmoji(badge.textContent || '');
          im.appendChild(floatBadge);
          badge.remove();
        }
      }

      // 2. 资产管理卡片底部动作按钮：换装精致线性 SVG，消灭 ⤒ / 📂 与换行
      const acts = card.querySelector('.acts');
      if (acts && !acts.dataset.zyActsDone) {
        acts.dataset.zyActsDone = '1';
        const openBtn = acts.querySelector('button[data-act="open"]');
        if (openBtn) {
          openBtn.innerHTML = `${SVG.assets}<span>选择版本</span>`;
        }
        const upBtn = acts.querySelector('button[data-act="up"]');
        if (upBtn) upBtn.innerHTML = SVG.upload;
        const folderBtn = acts.querySelector('button[data-act="folder"]');
        if (folderBtn) folderBtn.innerHTML = SVG.folder;
      }
    });
  }

  function enhanceImagesAndAssetsViews() {
    const main = document.getElementById('main');
    if (!main) return;
    const gal = main.querySelector('.gal');
    const edTop = main.querySelector('.ed-top');
    if (!gal || !edTop) return;

    styleBackButtons(main);

    const curView = getCurrentView();

    // A. 「生图画廊」顶部两层主次分离（主导航与核心动作在上，模型/验收/并发参数整齐收纳在次级条）
    if (curView === 'images' && !edTop.classList.contains('zy-two-tier')) {
      const children = Array.from(edTop.children);
      const backBtn = children.find((el) => el.classList.contains('zy-back-btn'));
      const assetsBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('资产管理'));
      const paramNodes = children.filter(
        (el) => el.tagName === 'LABEL' || el.classList.contains('concctl')
      );
      const actionButtons = children.filter(
        (el) =>
          el.tagName === 'BUTTON' &&
          el !== backBtn &&
          el !== assetsBtn
      );

      edTop.classList.add('zy-two-tier');
      edTop.innerHTML = '';

      const row1 = document.createElement('div');
      row1.className = 'zy-subtop-main';
      if (backBtn) row1.appendChild(backBtn);

      // Apple 级 Segmented 分段胶囊切换：生成界面 ｜ 资产管理
      const seg = document.createElement('div');
      seg.className = 'zy-seg-group';
      const segGen = document.createElement('button');
      segGen.type = 'button';
      segGen.className = 'on';
      segGen.innerHTML = `${SVG.image}<span>生成界面</span>`;
      seg.appendChild(segGen);
      if (assetsBtn) {
        assetsBtn.className = '';
        assetsBtn.innerHTML = `${SVG.assets}<span>资产管理</span>`;
        seg.appendChild(assetsBtn);
      }
      row1.appendChild(seg);

      const spacer = document.createElement('span');
      spacer.style.flex = '1';
      row1.appendChild(spacer);

      for (const btn of actionButtons) {
        const clean = stripLeadingEmoji(btn.textContent || '');
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.gap = '5px';
        if (clean.includes('文件夹')) btn.innerHTML = `${SVG.folder}<span>${clean}</span>`;
        else if (clean.includes('最终文档')) btn.innerHTML = `${SVG.rules}<span>${clean}</span>`;
        else if (clean.includes('继续生图')) btn.innerHTML = `${SVG.spark}<span>${clean}</span>`;
        else if (clean.includes('停止')) btn.innerHTML = `${SVG.stop}<span>${clean}</span>`;
        else btn.textContent = clean;
        row1.appendChild(btn);
      }
      edTop.appendChild(row1);

      if (paramNodes.length) {
        const row2 = document.createElement('div');
        row2.className = 'zy-subtop-params';
        for (const p of paramNodes) row2.appendChild(p);
        edTop.appendChild(row2);
      }
    }

    // B. 「资产管理」顶栏美化与分段胶囊统一
    if (curView === 'assets' && !edTop.dataset.zyAssetsTopDone) {
      edTop.dataset.zyAssetsTopDone = '1';
      const backBtn = edTop.querySelector('.zy-back-btn');
      const titleBold = edTop.querySelector(':scope > b');
      const isVoices = titleBold && (titleBold.textContent || '').includes('声线');
      if (isVoices && titleBold) {
        titleBold.innerHTML = `<span style="display:inline-flex;align-items:center;gap:6px">${SVG.mic}<span>角色声线库</span></span>`;
      } else if (backBtn && titleBold) {
        edTop.classList.add('zy-assets-top');
        // 用统一 Segmented 切换胶囊替换零散的「← 生成界面」+「资产管理」
        const seg = document.createElement('div');
        seg.className = 'zy-seg-group';
        backBtn.className = '';
        backBtn.innerHTML = `${SVG.image}<span>生成界面</span>`;
        const segAs = document.createElement('button');
        segAs.type = 'button';
        segAs.className = 'on';
        segAs.innerHTML = `${SVG.assets}<span>资产管理</span>`;
        seg.appendChild(backBtn);
        seg.appendChild(segAs);
        titleBold.replaceWith(seg);
      }

      // 资产页顶栏移除冗长占地副标题（下方蓝色提示条已有清晰说明），确保单行齐整绝不折行
      edTop.querySelectorAll(':scope > span.small.muted').forEach((sp) => {
        if ((sp.textContent || '').includes('每个角色') || (sp.textContent || '').includes('按资产归档')) {
          sp.remove();
        }
      });

      edTop.querySelectorAll('button').forEach((btn) => {
        if (btn.closest('.zy-seg-group') || btn.classList.contains('zy-back-btn')) return;
        const clean = stripLeadingEmoji(btn.textContent || '').replace(/^⤒\s*/, '');
        if (clean.includes('声线库')) {
          btn.className = 'zy-voice-cta-btn';
          btn.innerHTML = `<span class="zy-voice-cta-ico">${SVG.mic}</span><span>角色声线库</span><span class="zy-voice-cta-pill">配音参考</span>`;
          return;
        }
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.gap = '5px';
        if (clean.includes('上传图片')) btn.innerHTML = `${SVG.upload}<span>上传素材</span>`;
        else if (clean.includes('文件夹')) btn.innerHTML = `${SVG.folder}<span>资源目录</span>`;
        else if (clean.includes('添加')) btn.innerHTML = `${SVG.plus}<span>${clean.replace(/^＋\s*/, '')}</span>`;
      });
    }

    // C. 美化顶部进度卡标题与筛选胶囊（清零 ✅ ⚠ ⏳ 旧 emoji，换精致色点与 SVG）
    const prog = gal.querySelector('.progress');
    if (prog) {
      // 替换进度标题首节点里的 ✅ 全部完成
      const firstNode = prog.firstChild;
      if (firstNode && firstNode.nodeType === 3 && !prog.dataset.zyProgHeadDone) {
        const rawText = (firstNode.textContent || '').trim();
        if (rawText) {
          prog.dataset.zyProgHeadDone = '1';
          const clean = stripLeadingEmoji(rawText);
          const headEl = document.createElement('div');
          headEl.className = 'zy-prog-headline';
          headEl.innerHTML = `<span class="zy-prog-headline-ico">${SVG.checkCircle}</span><span>${clean}</span>`;
          prog.replaceChild(headEl, firstNode);
        }
      }

      // 筛选胶囊清零 emoji（包括 ⏳），加精致彩色微圆点
      prog.querySelectorAll('.fchip').forEach((chip) => {
        if (chip.dataset.zyChipDone) return;
        const raw = chip.textContent || '';
        const clean = stripLeadingEmoji(raw);
        if (clean !== raw.trim()) {
          chip.dataset.zyChipDone = '1';
          let dotCls = '';
          if (clean.includes('通过')) dotCls = 'ok';
          else if (clean.includes('问题')) dotCls = 'warn';
          else if (clean.includes('未完成')) dotCls = 'todo';
          chip.innerHTML = `${dotCls ? `<span class="zy-fdot ${dotCls}"></span>` : ''}<span>${clean}</span>`;
        }
      });

      // 批量勾选行文案专业化
      const selbar = prog.querySelector('.selbar');
      if (selbar && !selbar.dataset.zySelDone) {
        selbar.dataset.zySelDone = '1';
        selbar.querySelectorAll('span.small').forEach((sp) => {
          const t = (sp.textContent || '').trim();
          if (t === '勾选要生成的图：') sp.textContent = '批量定向生成：';
          else if (t.includes('点图片左上角的方框勾选')) sp.textContent = '勾选卡片左上角复选框可定向重绘选中素材';
        });
      }

      // 资产拖拽提示条清除 💡 / 📂 并提纯商业文案
      const dropHint = prog.querySelector('.asdrophint');
      if (dropHint && !dropHint.dataset.zyHintDone) {
        dropHint.dataset.zyHintDone = '1';
        if ((dropHint.textContent || '').includes('把图片直接拖进这一页')) {
          dropHint.innerHTML = `<span class="zy-nav-ico" style="color:var(--zy-accent);margin-top:2px">${SVG.info}</span><div>支持拖拽导入素材：<b>拖至目标卡片</b>归入该资产版本库；<b>拖至空白区</b>按文件名自动归类匹配，选定正式版本后将同步用于视频与画布。</div>`;
        } else {
          const cleanedHtml = dropHint.innerHTML
            .replace(/(?:💡|📂)\s*/gu, '')
            .replace(/[\uD800-\uDFFF]+/g, '');
          dropHint.innerHTML = `<span class="zy-nav-ico" style="color:var(--zy-accent);margin-top:2px">${SVG.info}</span><div>${cleanedHtml}</div>`;
        }
      }
    }

    // D. 视频提示词工作区：双层主次顶栏 + 无滚动条时间轴分镜导航 + 专业文案与线性图标
    if (curView === 'video') {
      enhanceVideoView(main, edTop, gal);
    }

    // E. 精修画廊与资产库每一张媒体卡片 & 升级所有参数下拉框为商业自定义弹层
    enhanceGalleryCards(gal);

    // D2. 角色声线库：全宽居中多列网格 + 规范折叠卡 + 高级矢量麦克风占位 + 专业状态词
    if (document.getElementById('vcList')) {
      enhanceVoicesView(gal);
    }

    upgradeCommercialSelects(main);
  }

  function enhanceVoicesView(gal) {
    if (!gal) return;
    // 解除原生写死在 .gal 上的内联 max-width: 860px（消灭右侧大片空白！）
    gal.style.maxWidth = 'none';
    gal.style.padding = '';

    // 把规范说明 + #vcList 包进居中 1240px 的商业容器
    if (!gal.querySelector('.zy-voices-wrap')) {
      const wrap = document.createElement('div');
      wrap.className = 'zy-voices-wrap';
      const guideDiv = gal.querySelector(':scope > .small.muted');
      const vcList = document.getElementById('vcList');
      const vcIn = document.getElementById('vcIn');

      if (guideDiv) {
        const det = document.createElement('details');
        det.className = 'zy-voices-guide';
        det.innerHTML = `
          <summary>
            <span class="zy-nav-ico" style="color:var(--zy-accent)">${SVG.info}</span>
            <span>角色声线采集与自动绑定规范（推荐 3–8 秒纯净单人干声，视频生成时自动注入音色参考）</span>
            <span class="zy-sec-badge blue" style="margin-left:auto">展开细则</span>
          </summary>
          <div class="zy-voices-guide-body">${guideDiv.innerHTML}</div>
        `;
        det.addEventListener('toggle', () => {
          const b = det.querySelector('.zy-sec-badge');
          if (b) b.textContent = det.open ? '收起细则' : '展开细则';
        });
        wrap.appendChild(det);
        guideDiv.remove();
      }
      if (vcList) wrap.appendChild(vcList);
      if (vcIn) wrap.appendChild(vcIn);
      gal.appendChild(wrap);
    }

    // 精修角色声线卡片：矢量麦克风圆徽 + 专业状态词 + 上传图标
    const vcList = document.getElementById('vcList');
    if (!vcList) return;
    vcList.querySelectorAll('.gcard[data-vc]').forEach((card) => {
      const ph = card.querySelector('.im .ph');
      if (ph && !ph.dataset.zyVoicePhDone) {
        ph.dataset.zyVoicePhDone = '1';
        const im = ph.closest('.im');
        im?.classList.add('zy-voice-placeholder');
        ph.innerHTML = `<span class="zy-voice-mic-circle"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg></span>`;
      }

      const floatBadge = card.querySelector('.zy-card-status-float');
      if (floatBadge) {
        const t = (floatBadge.textContent || '').trim();
        if (t === '还没有声线') floatBadge.textContent = '待配置';
        else if (t === '有声线') floatBadge.textContent = '已绑定';
      }

      card.querySelectorAll('.acts button').forEach((btn) => {
        if (btn.dataset.zyVbtnDone) return;
        btn.dataset.zyVbtnDone = '1';
        const txt = (btn.textContent || '').replace(/^⤒\s*/, '').trim();
        if (txt.includes('上传声线') || txt.includes('替换声线')) {
          btn.innerHTML = `${SVG.upload}<span>${txt}</span>`;
        }
      });

      card.querySelectorAll('.meta .small.muted').forEach((el) => {
        if ((el.textContent || '').includes('点「上传声线」，或把声音文件拖到这张卡片上')) {
          el.textContent = '点击下方按钮或直接拖入音频样本完成声线绑定';
        }
      });
    });
  }

  function enhanceVideoView(main, edTop, gal) {
    // 1. 双层主次顶栏重构（第一行核心操作，第二行模型与预览参数）
    if (!edTop.classList.contains('zy-two-tier')) {
      const children = Array.from(edTop.children);
      const backBtn = children.find((el) => el.classList.contains('zy-back-btn'));
      const statsSpan = children.find((el) => el.tagName === 'SPAN' && (el.textContent || '').includes('个分镜'));
      const vmSel = document.getElementById('vmSel');
      const autoGroupBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('自动分组'));
      const editDocBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('文档'));
      const folderBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('文件夹'));
      const toCanvasBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('画布'));
      const genAllVidBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('生成全部视频'));
      const genAllPrevBtn = children.find((el) => el.tagName === 'BUTTON' && (el.textContent || '').includes('生成全部预览图'));
      const concNodes = children.filter((el) => el.classList.contains('concctl'));

      edTop.classList.add('zy-two-tier');
      edTop.innerHTML = '';

      const row1 = document.createElement('div');
      row1.className = 'zy-subtop-main';
      if (backBtn) row1.appendChild(backBtn);

      const titleEl = document.createElement('span');
      titleEl.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:14px;font-weight:700;color:var(--zy-text)';
      titleEl.innerHTML = `<span class="zy-nav-ico" style="color:var(--zy-accent)">${SVG.video}</span><span>视频分镜编排</span>`;
      row1.appendChild(titleEl);

      if (statsSpan) {
        statsSpan.className = 'zy-video-stats-pill';
        row1.appendChild(statsSpan);
      }

      const sp = document.createElement('span');
      sp.style.flex = '1';
      row1.appendChild(sp);

      if (editDocBtn) {
        editDocBtn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600';
        editDocBtn.innerHTML = `${SVG.edit}<span>编辑文档</span>`;
        row1.appendChild(editDocBtn);
      }
      if (folderBtn) {
        folderBtn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600';
        folderBtn.innerHTML = `${SVG.folder}<span>图片目录</span>`;
        row1.appendChild(folderBtn);
      }
      if (toCanvasBtn) {
        toCanvasBtn.className = 'zy-side-action-btn primary-outline';
        toCanvasBtn.style.width = 'auto';
        toCanvasBtn.style.padding = '6px 12px';
        toCanvasBtn.innerHTML = `${SVG.canvas}<span>同步至画布</span>`;
        row1.appendChild(toCanvasBtn);
      }
      if (genAllVidBtn) {
        genAllVidBtn.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;padding:6.5px 14px';
        genAllVidBtn.innerHTML = `${SVG.video}<span>批量生成视频</span>`;
        row1.appendChild(genAllVidBtn);
      }
      edTop.appendChild(row1);

      const row2 = document.createElement('div');
      row2.className = 'zy-subtop-params';
      if (vmSel) {
        const wrap = document.createElement('span');
        wrap.className = 'concctl zy-vmctl';
        wrap.innerHTML = '<span class="small">视频引擎</span>';
        wrap.appendChild(vmSel);
        row2.appendChild(wrap);
      }
      if (autoGroupBtn) {
        autoGroupBtn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;padding:5px 10px';
        autoGroupBtn.innerHTML = `${SVG.wand}<span>按时长智能分组</span>`;
        row2.appendChild(autoGroupBtn);
      }
      for (const c of concNodes) row2.appendChild(c);
      if (genAllPrevBtn) {
        const pendingMatch = (genAllPrevBtn.textContent || '').match(/（[^）]+）/)?.[0] || '';
        genAllPrevBtn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:12px;font-weight:600;padding:5px 11px;margin-left:auto';
        genAllPrevBtn.innerHTML = `${SVG.image}<span>批量生成预览图${pendingMatch}</span>`;
        row2.appendChild(genAllPrevBtn);
      }
      edTop.appendChild(row2);
    }

    // 2. 分镜导航栏（.vjump）：彻底消除原生粗滚动条，加左右翻页按钮 + 滚轮横滑 + 专业标题
    const vjump = gal.querySelector('#vjump');
    if (vjump && !vjump.parentElement?.classList.contains('zy-vjump-bar')) {
      const bar = document.createElement('div');
      bar.className = 'zy-vjump-bar';

      const label = document.createElement('span');
      label.className = 'zy-vjump-label';
      label.innerHTML = `<span class="zy-nav-ico" style="color:var(--zy-accent)">${SVG.filmTimeline}</span><span>分镜导航</span>`;

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'zy-vjump-scroll-btn';
      prevBtn.title = '向左滑动分镜导航';
      prevBtn.innerHTML = SVG.chevronLeft;
      prevBtn.addEventListener('click', () => vjump.scrollBy({ left: -280, behavior: 'smooth' }));

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'zy-vjump-scroll-btn';
      nextBtn.title = '向右滑动分镜导航';
      nextBtn.innerHTML = SVG.chevronRight;
      nextBtn.addEventListener('click', () => vjump.scrollBy({ left: 280, behavior: 'smooth' }));

      // 去除口头语「跳到：」
      const oldSpan = vjump.querySelector(':scope > span.small.muted');
      if (oldSpan) oldSpan.remove();

      // 支持滚轮在导航条上直接横向平滑滚动
      vjump.addEventListener('wheel', (ev) => {
        if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) {
          ev.preventDefault();
          vjump.scrollLeft += ev.deltaY;
        }
      }, { passive: false });

      vjump.parentNode.insertBefore(bar, vjump);
      bar.appendChild(label);
      bar.appendChild(prevBtn);
      bar.appendChild(vjump);
      bar.appendChild(nextBtn);
    }

    // 3. 提纯公共设定、说明条与分镜组文案/图标
    const pubSum = gal.querySelector('details.progress > summary');
    if (pubSum && !pubSum.dataset.zyPubDone) {
      pubSum.dataset.zyPubDone = '1';
      const subSpan = pubSum.querySelector('.small.muted');
      if (subSpan && (subSpan.textContent || '').includes('复制每组时会自动带上')) {
        subSpan.textContent = '（画风、画幅、参考与配音规范，复制或生成时自动附加）';
      }
    }

    gal.querySelectorAll('a').forEach((a) => {
      if ((a.textContent || '').trim() === '打开视频文件夹') {
        a.textContent = '打开输出目录';
      }
    });

    gal.querySelectorAll(':scope > .small.muted').forEach((tip) => {
      if (tip.dataset.zyTipDone) return;
      if ((tip.textContent || '').includes('按住分镜左边的')) {
        tip.dataset.zyTipDone = '1';
        tip.className = 'zy-video-tip-bar';
        tip.innerHTML = `<span class="zy-nav-ico" style="color:var(--zy-accent)">${SVG.info}</span><span>每组对应单次模型生成单元 · 拖拽分镜左侧手柄可组内或跨组排序，系统自动更新编号与连续时间轴。</span>`;
      }
    });

    gal.querySelectorAll('.clip').forEach((clip) => {
      if (clip.dataset.zyClipDone) return;
      clip.dataset.zyClipDone = '1';

      // 关联参考图标签专业化
      const uplBold = clip.querySelector('.upl b');
      if (uplBold && (uplBold.textContent || '').includes('本组需要上传')) {
        uplBold.textContent = '关联参考素材：';
      }

      clip.querySelectorAll('button').forEach((btn) => {
        const raw = (btn.textContent || '').trim();
        if (raw.includes('生成视频')) {
          btn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-weight:600';
          btn.innerHTML = `${SVG.video}<span>生成视频</span>`;
        } else if (raw.includes('一键复制本组')) {
          btn.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-weight:600';
          btn.innerHTML = `${SVG.copy}<span>复制提示词</span>`;
        } else if (raw.includes('组说明')) {
          btn.style.cssText = 'display:inline-flex;align-items:center;gap:5px';
          btn.innerHTML = `${SVG.edit}<span>镜头备注</span>`;
        } else if (raw.includes('合并下一组')) {
          btn.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
          btn.innerHTML = `${SVG.merge}<span>合并下组</span>`;
        } else if (raw.includes('拆成新组')) {
          btn.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
          btn.innerHTML = `${SVG.scissors}<span>拆分新组</span>`;
        } else if (raw === '✎ 编辑') {
          btn.style.cssText = 'display:inline-flex;align-items:center;gap:4px';
          btn.innerHTML = `${SVG.edit}<span>编辑</span>`;
        }
      });
    });
  }

  function enhanceModals() {
    document.querySelectorAll('.modal-bg .modal').forEach((modal) => {
      // 生图任务确认弹窗商业化重塑（专业文案 + 双列自定义下拉框 + 醒目操作钮）
      const goImg = modal.querySelector('#goImg');
      if (goImg) {
        if (!modal.dataset.zyPlanModalDone) {
          modal.dataset.zyPlanModalDone = '1';
          const h3 = modal.querySelector('h3');
          if (h3 && (h3.textContent === '继续生图' || h3.textContent === '确认开始生图？')) {
            h3.textContent = '视觉资产批量生成确认';
          }
          const firstP = modal.querySelector(':scope > p');
          if (firstP) {
            firstP.className = 'zy-modal-sub';
            firstP.innerHTML = firstP.innerHTML
              .replace(/刚查看了图片文件夹：/g, '目录扫描完成：')
              .replace(/张里已经有/g, '项视觉资产中已就绪')
              .replace(/张图/g, '项')
              .replace(/<b>\s*已有的图默认保留，不会重画\s*<\/b>[；;，,]?\s*想重画哪张就勾上["“]重画["”]。?/g, '<b>已有成图默认保留</b>；如需重新绘制，请勾选对应项「重绘」。')
              .replace(/已有的图默认保留，不会重画[；;，,]?\s*想重画哪张就勾上["“]重画["”]。?/g, '已有成图默认保留；如需重新绘制，请勾选对应项「重绘」。');
          }

          // 为任务清单加入「列表视图 ｜ 方块网格视图」一键切换（记忆偏好，看大图勾选重绘更直观）
          const planList = modal.querySelector('.planlist');
          if (planList && !modal.querySelector('.zy-plan-toolbar')) {
            let viewMode = 'list';
            try {
              if (window.localStorage.getItem('zy_plan_view_mode') === 'grid') viewMode = 'grid';
            } catch {}

            const toolbar = document.createElement('div');
            toolbar.className = 'zy-plan-toolbar';
            const rowCount = planList.querySelectorAll('.planrow').length;
            toolbar.innerHTML = `
              <span class="zy-plan-toolbar-title"><span>资产任务清单</span><span class="zy-sec-badge">${rowCount} 项</span></span>
              <div class="zy-seg-group" role="tablist">
                <button type="button" data-pview="list">${SVG.listView}<span>列表</span></button>
                <button type="button" data-pview="grid">${SVG.gridView}<span>方块</span></button>
              </div>
            `;

            const applyViewMode = (mode) => {
              viewMode = mode === 'grid' ? 'grid' : 'list';
              planList.classList.toggle('zy-plan-grid', viewMode === 'grid');
              modal.classList.toggle('zy-plan-modal-wide', viewMode === 'grid');
              toolbar.querySelectorAll('button[data-pview]').forEach((b) => {
                b.classList.toggle('on', b.dataset.pview === viewMode);
              });
              try { window.localStorage.setItem('zy_plan_view_mode', viewMode); } catch {}
            };

            toolbar.querySelectorAll('button[data-pview]').forEach((b) => {
              b.addEventListener('click', () => applyViewMode(b.dataset.pview));
            });

            planList.parentNode.insertBefore(toolbar, planList);
            applyViewMode(viewMode);
          }

          const cfgRow = modal.querySelector('#pickModel')?.closest('.row');
          if (cfgRow) {
            cfgRow.classList.add('zy-modal-cfg');
            cfgRow.querySelectorAll('label').forEach((lbl) => {
              const first = lbl.firstChild;
              if (first && first.nodeType === 3) {
                const t = (first.textContent || '').trim();
                if (t === '生图模型') first.textContent = '绘图模型';
                else if (t === '验收方式') first.textContent = '质检模式';
              }
            });
          }

          modal.querySelectorAll('p.small.muted').forEach((p) => {
            if ((p.textContent || '').includes('下拉里没有即梦')) {
              p.textContent = '如需扩展更多可用绘图模型，请在「工作台配置 → 视觉生图」执行连接检测以同步列表。';
            }
          });

          modal.querySelectorAll('.planrow .small').forEach((sp) => {
            const last = sp.lastChild;
            if (last && last.nodeType === 3 && last.textContent.trim() === '重画') {
              last.textContent = ' 重绘';
            }
          });

          modal.querySelectorAll('button').forEach((b) => {
            const t = (b.textContent || '').trim();
            if (t === '再看看') b.textContent = '取消';
            else if (t === '全部重新生成') b.textContent = '全部重绘';
            else if (t === '继续，只补缺的' || t === '确认，开始生图') b.textContent = '确认执行';
          });
        }

        // 实时提纯动态刷新的 #planCost 文本
        const costEl = modal.querySelector('#planCost');
        if (costEl && (costEl.textContent || '').includes('所有图都已经有了')) {
          costEl.textContent = '当前所有视觉资产均已就绪，确认后将直接汇总生成最终交付文档。';
        }
      }

      // 所有弹窗内的原生 <select> 一并升级为商业磨砂弹出下拉框
      upgradeCommercialSelects(modal);
    });
  }

  function enhanceAllUi() {
    applyRightCollapsed();
    enhanceLeftSidebar();
    window.creatorDesk?.sidebar();
    enhanceComposer();
    enhanceRefBarIcons();
    enhanceRightSidebar();
    enhanceChatMessages();
    enhanceDocEditor();
    enhanceImagesAndAssetsViews();
    enhanceModals();
    window.studioDesk?.refresh?.();
  }

  // 1. 拦截一切打开旧画布窗口的行为，无缝转跳至主软件 LibTV 独立无限画布
  const rawOpen = window.open.bind(window);
  window.open = function (url, target, features) {
    try {
      const u = new URL(String(url || ''), window.location.origin);
      if (u.pathname === '/canvas.html') {
        const curP = getCurrentProject();
        const proj = u.searchParams.get('p') || (curP && curP.name) || '';
        const sync = u.searchParams.get('sync') === '1';
        postToParent({ type: 'open-canvas', projectName: proj, sync });
        return { closed: false, focus: function () {} };
      }
    } catch {
      // ignore
    }
    return rawOpen(url, target, features);
  };

  let redirectedInitialHome = false;
  let applyingParentProject = false;
  let readySent = false;
  let projectIntent=0;

  function hookWorkbenchFunctions() {
    // 内嵌模式下，boot() 末尾调用的 goNav('home') 自动重定向到 'studio'，杜绝展示重复首页
    if (typeof window.goNav === 'function' && !window.goNav.__zyHooked) {
      const origGoNav = window.goNav;
      const wrappedGoNav = function (target) {
        if (!redirectedInitialHome && target === 'home') {
          redirectedInitialHome = true;
          return origGoNav.call(this, initialView === 'settings' ? 'settings' : 'studio');
        }
        return origGoNav.apply(this, arguments);
      };
      wrappedGoNav.__zyHooked = true;
      window.goNav = wrappedGoNav;
    }

    if (typeof window.openCanvas === 'function' && !window.openCanvas.__zyHooked) {
      window.openCanvas = function (sync) {
        const curP = getCurrentProject();
        const proj = (curP && curP.name) || '';
        postToParent({ type: 'open-canvas', projectName: proj, sync: Boolean(sync) });
      };
      window.openCanvas.__zyHooked = true;
    }

    if (typeof window.openCanvasFor === 'function' && !window.openCanvasFor.__zyHooked) {
      window.openCanvasFor = function (name) {
        postToParent({ type: 'open-canvas', projectName: name || '', sync: false });
      };
      window.openCanvasFor.__zyHooked = true;
    }

    // 监听项目切换，仅在初始化完成且非父窗口下发同步时，实时通知外层保持选中项目一致
    if (typeof window.openProject === 'function' && !window.openProject.__zyHooked) {
      const origOpenProject = window.openProject;
      const wrapped = async function (name) {
        const res = await origOpenProject.apply(this, arguments);
        if(res===false)return res;
            if (name && readySent && !applyingParentProject) {
          postToParent({ type: 'active-project', projectName: name });
        }
        enhanceAllUi();
        emitWorkbenchState();
        return res;
      };
      wrapped.__zyHooked = true;
      window.openProject = wrapped;
    }

    // 监听项目列表刷新
    if (typeof window.loadProjects === 'function' && !window.loadProjects.__zyHooked) {
      const origLoadProjects = window.loadProjects;
      const wrapped = async function () {
        const res = await origLoadProjects.apply(this, arguments);
        postToParent({ type: 'projects-changed' });
        enhanceLeftSidebar();
        emitWorkbenchState();
        return res;
      };
      wrapped.__zyHooked = true;
      window.loadProjects = wrapped;
    }

    // 监听额度刷新，把实时数据同步给顶栏商业化微圆环仪表
    if (typeof window.renderQuota === 'function' && !window.renderQuota.__zyHooked) {
      const origRenderQuota = window.renderQuota;
      const wrapped = function () {
        const res = origRenderQuota.apply(this, arguments);
        emitWorkbenchState();
        return res;
      };
      wrapped.__zyHooked = true;
      window.renderQuota = wrapped;
    }

    // 监听发送消息，发送清空后自动还原输入框紧凑高度
    if (typeof window.sendChat === 'function' && !window.sendChat.__zyHooked) {
      const origSendChat = window.sendChat;
      const wrapped = async function () {
        const res = await origSendChat.apply(this, arguments);
        const ta = document.getElementById('input');
        if (ta && !ta.value) autoResizeTextarea(ta);
        emitWorkbenchState();
        return res;
      };
      wrapped.__zyHooked = true;
      window.sendChat = wrapped;
    }

    // 监听视图与侧栏渲染：同步立即增强 DOM（彻底消除先闪旧布局再重排的视觉跳动！）
    // 并仅在真正跨大视图切换时触发一次柔和入场动效（同视图内局部操作 0 闪烁）
    let lastAnimatedView = '';
    const VIEW_FNS = new Set(['renderChat', 'renderEditor', 'renderImages', 'showAssets', 'renderAssets', 'openVideo', 'renderVideo', 'openSettings']);
    for (const fnName of ['renderChat', 'renderSide', 'renderEditor', 'renderDocBody', 'renderNotes', 'syncSendBtn', 'renderImages', 'showAssets', 'renderAssets', 'renderAssetsGrid', 'renderVoices', 'loadVoices', 'openVideo', 'renderVideo', 'openSettings', 'leaveSettings', 'toggleSidebar']) {
      if (typeof window[fnName] === 'function' && !window[fnName].__zyHooked) {
        const orig = window[fnName];
        const wrapped = function () {
          const res = orig.apply(this, arguments);
          enhanceAllUi();
          if (VIEW_FNS.has(fnName)) {
            const curV = getCurrentView();
            if (curV && curV !== lastAnimatedView) {
              lastAnimatedView = curV;
              const stage = document.querySelector('#main > .ed-body, #main > .gal, #main > .chat .chat-inner, .set-wrap');
              if (stage) {
                stage.classList.remove('zy-view-enter');
                void stage.offsetWidth;
                stage.classList.add('zy-view-enter');
              }
            }
          }
          emitWorkbenchState();
          return res;
        };
        wrapped.__zyHooked = true;
        window[fnName] = wrapped;
      }
    }
  }

  hookWorkbenchFunctions();

  // DOM 变化自动观察器：120ms 防抖节流，既保持商业质感又杜绝流式输出高频重绘卡顿
  let moTimer = 0;
  const observer = new MutationObserver(() => {
    if (moTimer) return;
    moTimer = window.setTimeout(() => {
      moTimer = 0;
      enhanceAllUi();
    }, 120);
  });
  const startObserver = () => {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      enhanceAllUi();
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver);
  } else {
    startObserver();
  }

  // 2. 等待 boot() 完成并精准打开外层选中的项目
  function sendReady() {
    if (readySent) return;
    readySent = true;
    const curP = getCurrentProject();
    enhanceAllUi();
    postToParent({
      type: 'ready',
      projectName: (curP && curP.name) || initialProject || '',
    });
    emitWorkbenchState();
  }

  async function waitBootAndApply() {
    for (let i = 0; i < 45; i += 1) {
      hookWorkbenchFunctions();
      const curInfo = getInfo();
      if (typeof window.goNav === 'function' && curInfo) {
        try {
          if (embedMode === 'settings' && typeof window.openSettings === 'function') {
            window.openSettings(initialSettingsTab, initialSettingsReason);
            postToParent({ type: 'settings-ready' });
            return;
          }
          if (initialView === 'settings' && typeof window.openSettings === 'function') {
            window.openSettings();
          } else {
            window.goNav('studio');
          }
          if (initialProject && typeof window.openProject === 'function') {
            const list = window._projects || [];
            const curP = getCurrentProject();
            if (list.some((p) => p && p.name === initialProject) && (!curP || curP.name !== initialProject)) {
              applyingParentProject = true;
              try {
                await window.openProject(initialProject);
              } finally {
                applyingParentProject = false;
              }
            }
          }
        } catch {
          // ignore
        }
        sendReady();
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    sendReady();
  }

  // 3. 接收父窗口融合顶栏指令
  window.addEventListener('message', async (e) => {
    const msg = e.data;
    if (!msg || msg.channel !== CHANNEL) return;
    hookWorkbenchFunctions();

    if(msg.type==='retire-project'&&e.source===window.parent&&msg.from){
      projectIntent++;
      window.retireStudioProject?.(msg.from,msg.to);
      try{await window.loadProjects?.()}catch{}
      emitWorkbenchState();return;
    }
    if(msg.type==='studio-focus'){
      document.documentElement.classList.toggle('sd-focus',!!msg.value);
      window.studioDesk?.resize?.();
      if(msg.value&&getCurrentView()==='chat'&&!document.querySelector('dialog[open]'))document.querySelector('#input')?.focus({preventScroll:true});
      return;
    }
    if(msg.type==='open-blank-document'&&['story','image','video','storyboard','sound'].includes(msg.key)){
      if(msg.projectName&&getCurrentProject()?.name!==msg.projectName)return;
      if(typeof window.openWritingDoc==='function')await window.openWritingDoc(msg.key);
      emitWorkbenchState();return
    }
    if (msg.type === 'open-project' && msg.projectName) {
      const intent=++projectIntent;
      try {
        if (typeof window.goNav === 'function') await window.goNav('studio',{explicitProject:true});
        if (typeof window.loadProjects === 'function') await window.loadProjects();
        if(projectIntent!==intent)return;
        const list = window._projects || [];
        const curP = getCurrentProject();
        if (list.some((p) => p && p.name === msg.projectName)) {
          if (!curP || curP.name !== msg.projectName) {
            applyingParentProject = true;
            try {
              await window.openProject(msg.projectName);
            } finally {
              applyingParentProject = false;
            }
          }
        }
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'open-studio') {
      try {
        if (typeof window.goNav === 'function') window.goNav('studio');
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'open-engine-settings') {
      try {
        if (typeof window.openSettings === 'function') {
          window.openSettings(msg.tab || undefined);
        }
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'close-engine-settings') {
      try {
        if (typeof window.leaveSettings === 'function') {
          window.leaveSettings();
        }
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'toggle-left-sidebar') {
      try {
        const appEl = document.querySelector('.app');
        const next = typeof msg.collapsed === 'boolean' ? msg.collapsed : !appEl?.classList.contains('collapsed');
        window.studioDesk?.showPane('left',!next);
        if (typeof window.toggleSidebar === 'function') {
          window.toggleSidebar(next);
        } else if (appEl) {
          appEl.classList.toggle('collapsed', next);
        }
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'toggle-right-sidebar') {
      const next = typeof msg.collapsed === 'boolean' ? msg.collapsed : !rightCollapsed;
      window.studioDesk?.showPane('right',!next);
      setRightCollapsed(next);
      return;
    }

    if (msg.type === 'switch-view') {
      try {
        if (getCurrentView() === 'settings' && typeof window.leaveSettings === 'function') {
          window.leaveSettings();
        }
        const curP = getCurrentProject();
        if (msg.target === 'chat' && typeof window.renderChat === 'function') {
          window.renderChat();
        } else if (msg.target === 'doc' && curP) {
          const firstReady = (curP.docs || []).find((d) => d && d.mtime > 0);
          if(typeof window.openWritingDoc==='function')await window.openWritingDoc(firstReady?.key || 'story');
        } else if (msg.target === 'images' && typeof window.showImages === 'function') {
          window.showImages();
        } else if (msg.target === 'assets' && typeof window.showAssets === 'function') {
          window.showAssets();
        } else if (msg.target === 'video' && typeof window.openVideo === 'function') {
          window.openVideo();
        } else if (msg.target === 'voices' && curP) {
          if (typeof window.renderVoices === 'function') await window.renderVoices();
          else if (typeof window.openVoices === 'function') await window.openVoices();
        } else if (msg.target === 'viral' && typeof window.openViral === 'function') {
          window.openViral();
        } else if (msg.target === 'accept' && typeof window.openAccept === 'function') {
          window.openAccept();
        }
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'refresh-quota') {
      try {
        if (typeof window.loadQuota === 'function') await window.loadQuota(true);
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'set-theme' && msg.theme) {
      applyEmbedTheme(String(msg.theme));
      return;
    }

    if (msg.type === 'switch-settings-tab' && msg.tab) {
      try {
        if (typeof window.setTab === 'function') window.setTab(msg.tab);
      } catch { /* ignore */ }
      return;
    }

    if (msg.type === 'writer-selected' && e.source===parent) {
      await window.creatorDesk?.sync();emitWorkbenchState();return;
    }
    if (msg.type === 'sync-settings-state') {
      try {
        if (typeof window.api === 'function') {
          const freshInfo = await window.api('/api/info');
          if (freshInfo && typeof info !== 'undefined') {
            Object.assign(info, freshInfo);
          }
        }
        if (typeof window.loadProviders === 'function') await window.loadProviders().catch(() => {});
        if (typeof window.renderSetWarn === 'function') window.renderSetWarn();
        if (typeof window.loadProjects === 'function') await window.loadProjects().catch(() => {});
        if (typeof window.loadQuota === 'function') await window.loadQuota(false).catch(() => {});
        enhanceAllUi();
      } catch { /* ignore */ }
      emitWorkbenchState();
      return;
    }

    if (msg.type === 'refresh-projects') {
      try {
        if (typeof window.api === 'function') {
          const freshInfo = await window.api('/api/info');
          if (freshInfo && typeof info !== 'undefined') Object.assign(info, freshInfo);
        }
        if (typeof window.loadProjects === 'function') await window.loadProjects();
        const list = window._projects || [];
        const curP = getCurrentProject();
        if (curP && !list.some((p) => p && p.name === curP.name)) {
          if (list[0] && typeof window.openProject === 'function') {
            await window.openProject(list[0].name);
          } else if (typeof window.renderEmpty === 'function') {
            window.renderEmpty();
          }
        }
      } catch { /* ignore */ }
      emitWorkbenchState();
    }
  });

  // 监听工作台设置悬浮窗开关状态，实时回传父窗口顶栏按钮高亮态
  window.addEventListener('zy-settings-overlay', () => {
    emitWorkbenchState();
  });

  // 捕获内嵌工作台中的全部全局快捷键，无缝转发至外层主窗口（彻底消除 iframe 吃快捷键问题）
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const tag = (e.target && e.target.tagName) || '';
    const inText = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable);

        if(e.isComposing||e.defaultPrevented||document.querySelector('dialog[open]'))return;
    if(e.key==='F6'){
      e.preventDefault();
      postToParent({type:'toggle-studio-focus'});return;
    }
    if(e.key==='Escape'&&document.documentElement.classList.contains('sd-focus')&&!document.querySelector('.modalbg:not(.hidden),#cd-popup,.zy-select-popover')){
      postToParent({type:'studio-close-focus'});return
    }
    if(mod&&!e.altKey&&(key==='n'||key==='/')){
     e.preventDefault();postToParent({type:key==='n'?'studio-create':'studio-keys'});return;
    }
    if (mod && key === 'k') {
      e.preventDefault();
      postToParent({ type: 'open-command-palette' });
    } else if (mod && e.key === ',') {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'settings' });
    } else if (mod && key === 'b' && !inText) {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'toggle-sidebar' });
    } else if (e.key === 'F11') {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'fullscreen' });
    } else if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'zoom-in' });
    } else if (mod && e.key === '-') {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'zoom-out' });
    } else if (mod && e.key === '0') {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'zoom-reset' });
    } else if (mod && key === 'r') {
      e.preventDefault();
      postToParent({ type: 'shortcut-forward', action: 'reload' });
    } else if (e.key === 'Escape' && embedMode === 'settings') {
      e.preventDefault();
      postToParent({ type: 'close-unified-settings' });
    }
  });

  void waitBootAndApply();
})();
