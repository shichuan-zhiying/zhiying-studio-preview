/* LichtFeld Studio 侧车桥接台。
 * 事实来源：lichtfeld.io 官网、MrNeRF/LichtFeld-Studio 仓库 README / 构建文档 / MCP 文档。
 * 本模块不打包 Studio 源码或二进制，不访问外部网络，只读取同源报告与本机只读 MCP 状态。
 */
(function () {
  'use strict';
  var global = typeof window !== 'undefined' ? window : globalThis;
  var SELF = document.currentScript && document.currentScript.src;
  var BASE = SELF ? new URL('../', SELF).href : './';
  function asset(p) { return new URL(p, BASE).href; }
  var ENV_URL = asset('docs/视觉工作台/lichtfeld-env.json');
  var TEST_URL = asset('docs/东郊记忆/3dgs-test-report.json');
  var DOC_URL = asset('docs/视觉工作台/LichtFeld部署与集成.md');
  var PAGE_3DGS = asset('docs/东郊记忆/dongjiao-3dgs.html');
  var STATUS_URL = '/api/lichtfeld/v1/status';

  var COMMANDS = [
    "cd 'd:/画布/镜头空间工作台'",
    'node tools/probe_lichtfeld.cjs',
    'powershell -ExecutionPolicy Bypass -File tools/deploy_lichtfeld.ps1',
    '# 仅在具备 NVIDIA GPU / CUDA 12.8+ / CMake 3.30+ / vcpkg / VS2022 的机器上：',
    'powershell -ExecutionPolicy Bypass -File tools/deploy_lichtfeld.ps1 -Execute',
    '# 预编译 Windows 二进制：https://portal.lichtfeld.io/ （付费，最低约 $30）'
  ].join('\n');

  var TEMPLATE =
    '<header class="lfb-head">' +
      '<div><h2>LichtFeld Studio · 侧车桥接台</h2>' +
      '<p>把原生 3DGS 训练/编辑工具以「独立进程 + 文件与只读 MCP 交换」的方式接入视觉工作台。本页不会克隆仓库、不会下载二进制、不会启动 Studio。</p></div>' +
      '<div class="lfb-state">检测中…</div>' +
    '</header>' +
    '<div class="lfb-grid">' +
      '<section class="lfb-card"><h3>① 项目事实（已联网核对）</h3>' +
        '<dl class="lfb-kv">' +
          '<dt>形态</dt><dd class="lfb-form">—</dd>' +
          '<dt>许可</dt><dd class="lfb-license">—</dd>' +
          '<dt>版本</dt><dd class="lfb-release">—</dd>' +
          '<dt>仓库</dt><dd><a class="lfb-repo lfb-link" target="_blank" rel="noopener noreferrer">—</a></dd>' +
          '<dt>官网</dt><dd><a class="lfb-site lfb-link" target="_blank" rel="noopener noreferrer">—</a></dd>' +
          '<dt>入口/导出</dt><dd class="lfb-formats">—</dd>' +
          '<dt>MCP</dt><dd class="lfb-mcp">—</dd>' +
        '</dl>' +
        '<h4>为什么不是「把网站部署到服务器」</h4>' +
        '<p class="lfb-note">lichtfeld.io 是项目官网；Studio 是依赖 NVIDIA GPU 的 C++23 / CUDA 桌面程序，既不是可上传的静态站点，也不是能嵌入浏览器的 Web App。可部署的是本机桌面端与其 MCP 侧车接口。</p>' +
      '</section>' +
      '<section class="lfb-card"><h3>② 本机部署条件</h3>' +
        '<div class="lfb-metric"><span>探测状态：<b class="lfb-env-status">—</b></span><span>生成时间：<b class="lfb-env-time">—</b></span></div>' +
        '<dl class="lfb-kv">' +
          '<dt>GPU 要求</dt><dd class="lfb-gpu">—</dd>' +
          '<dt>工具链</dt><dd class="lfb-toolchain">—</dd>' +
          '<dt>本机工具</dt><dd class="lfb-tools">—</dd>' +
        '</dl>' +
        '<h4>阻断项</h4><ul class="lfb-list lfb-bad lfb-blockers"><li>读取中…</li></ul>' +
        '<h4>可选项</h4><ul class="lfb-list lfb-optional"><li>读取中…</li></ul>' +
      '</section>' +
      '<section class="lfb-card"><h3>③ 部署命令（fail-closed）</h3>' +
        '<pre class="lfb-pre lfb-commands"></pre>' +
        '<div class="lfb-actions"><button type="button" class="lfb-btn lfb-copy">复制命令</button>' +
        '<button type="button" class="lfb-btn lfb-refresh">刷新状态</button>' +
        '<a class="lfb-link lfb-doc" target="_blank" rel="noopener noreferrer">查看部署说明</a></div>' +
        '<p class="lfb-note lfb-copy-note"></p>' +
      '</section>' +
      '<section class="lfb-card"><h3>④ MCP 侧车状态（只读）</h3>' +
        '<div class="lfb-metric"><span>端点状态：<b class="lfb-mcp-state">—</b></span><span>工具数：<b class="lfb-tool-count">—</b></span></div>' +
        '<p class="lfb-note lfb-mcp-reason"></p>' +
        '<h4>可用工具（前 12）</h4><ul class="lfb-list lfb-tools-list"><li>读取中…</li></ul>' +
        '<h4>状态资源（前 12）</h4><ul class="lfb-list lfb-res-list"><li>读取中…</li></ul>' +
        '<p class="lfb-note">桥只发 initialize / tools/list / resources/list，不转发修改场景的调用；浏览器受同源策略约束，不直连 45677 端口。</p>' +
      '</section>' +
      '<section class="lfb-card"><h3>⑤ 数据集交接与产物回灌</h3>' +
        '<p class="lfb-note">Studio 训练输入为 COLMAP 数据集。工作台已有预处理包 <code>tools/build_panorama_3dgs_pack.py</code> 与 fail-closed 网关 <code>tools/train_3dgs_gateway.py</code>；当前全景视频因转场过密被判 BLOCKED，没有可用训练图片。</p>' +
        '<h4>校验 Studio 导出的 PLY / SPLAT</h4>' +
        '<input class="lfb-file" type="file" accept=".ply,.splat">' +
        '<p class="lfb-note lfb-file-result">选择文件后仅在浏览器内存中用工作台解析器校验，不上传、不写盘。</p>' +
        '<div class="lfb-actions"><button type="button" class="lfb-btn lfb-goto-gaussian">打开高斯场景特效台</button></div>' +
      '</section>' +
      '<section class="lfb-card lfb-wide"><h3>⑥ 东郊记忆 3DGS 建模测试</h3>' +
        '<div class="lfb-metric"><span>结果：<b class="lfb-test-summary">—</b></span><span>渲染分档：<b class="lfb-test-profile">—</b></span><span>测试时间：<b class="lfb-test-time">—</b></span></div>' +
        '<ul class="lfb-list lfb-test-scenes"><li>读取中…</li></ul>' +
        '<div class="lfb-actions"><a class="lfb-link lfb-open-3dgs" target="_blank" rel="noopener noreferrer">打开东郊记忆 3DGS 页面</a></div>' +
        '<p class="lfb-note lfb-test-boundary"></p>' +
      '</section>' +
    '</div>' +
    '<footer class="lfb-foot">' +
      '<p><b>合规边界：</b>LichtFeld Studio 为 GPLv3-or-later 独立进程。本工作台只通过文件与只读 HTTP JSON-RPC 交换数据，未复制其源码、未打包其二进制、未使用其商标作产品名称，不形成合并分发的单一作品；若日后把 Studio 源码或二进制并入本产品发行，须重新履行 GPLv3 的源代码提供与许可义务。预编译 Windows 二进制需通过官方 Portal 付费获取，本工作台不代购、不绕过。</p>' +
      '<p>本页不构成法律意见；商用发行前请由法务复核实际发行形态。东郊记忆场景基于 CC BY 素材演绎，须保留原作者署名与许可链接。</p>' +
    '</footer>';

  var state = { controller: null, host: null };
  function q(sel) { return state.host ? state.host.querySelector(sel) : null; }
  function text(sel, value) { var n = q(sel); if (n) n.textContent = String(value == null || value === '' ? '—' : value); }
  function list(sel, items, empty) {
    var n = q(sel); if (!n) return;
    n.textContent = '';
    var rows = items && items.length ? items.slice(0, 40) : [empty || '无'];
    rows.forEach(function (v) { var li = document.createElement('li'); li.textContent = String(v); n.appendChild(li); });
  }
  function badge(cls, label) { var n = q('.lfb-state'); if (n) { n.className = 'lfb-state ' + cls; n.textContent = label; } }
  function readJSON(url, signal) {
    return fetch(url, { cache: 'no-store', signal: signal }).then(function (r) {
      if (!r.ok) throw Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function anchor(sel, href, label) {
    var n = q(sel); if (!n) return;
    n.href = href; n.textContent = label;
  }

  function renderEnv(env) {
    if (!env) {
      text('.lfb-env-status', '读取失败');
      list('.lfb-blockers', ['未找到 docs/视觉工作台/lichtfeld-env.json，请运行 node tools/probe_lichtfeld.cjs']);
      list('.lfb-optional', []);
      return;
    }
    text('.lfb-form', env.form);
    text('.lfb-license', env.license + '（' + env.licenseException + '）');
    text('.lfb-release', env.latestRelease + ' · GitHub Release 资产 ' + env.latestReleaseAssets + ' 个 · ' + env.observedStars + ' stars');
    text('.lfb-formats', env.dataset + ' → ' + (env.exportFormats || []).join(' / '));
    text('.lfb-mcp', env.mcpEndpoint + '（' + env.mcpTransport + '）');
    anchor('.lfb-repo', env.repository, env.repository);
    anchor('.lfb-site', env.website, env.website);
    text('.lfb-env-status', env.status + (env.studioInstalled ? ' · 已安装' : ' · 未安装'));
    text('.lfb-env-time', env.generatedAt);
    text('.lfb-gpu', env.gpu);
    text('.lfb-toolchain', env.toolchain);
    var l = env.local || {};
    text('.lfb-tools', 'git ' + (l.git && l.git.available ? '✓' : '✗') + ' · nvidia-smi ' + (l.nvidiaSmi && l.nvidiaSmi.available ? '✓' : '✗') +
      ' · nvcc ' + (l.nvcc && l.nvcc.available ? '✓' : '✗') + ' · cmake ' + (l.cmake && l.cmake.available ? '✓' : '✗') +
      ' · vcpkg ' + (l.vcpkgRoot ? '✓' : '✗') + ' · VS ' + (l.vsInstallDir ? '✓' : '✗'));
    list('.lfb-blockers', env.blockers, '无阻断项');
    list('.lfb-optional', env.optional, '无');
  }

  function renderStatus(s, env) {
    if (!s) {
      text('.lfb-mcp-state', '不可达');
      text('.lfb-tool-count', '0');
      text('.lfb-mcp-reason', '同源桥 /api/lichtfeld/v1/status 不可用；请确认通过 127.0.0.1:8891 访问，且 server.cjs 已重启。');
      list('.lfb-tools-list', []); list('.lfb-res-list', []);
    } else {
      text('.lfb-mcp-state', s.state + (s.serverInfo && s.serverInfo.version ? ' · ' + s.serverInfo.version : ''));
      text('.lfb-tool-count', String((s.tools || []).length));
      text('.lfb-mcp-reason', s.reason || '端点已响应；工具与资源清单由 initialize / tools/list / resources/list 只读获取。');
      list('.lfb-tools-list', s.tools, '端点未返回工具清单');
      list('.lfb-res-list', s.resources, '端点未返回资源清单');
    }
    if (s && s.state === 'online') badge('lfb-on', '已连接 · Studio MCP 在线');
    else if (s && s.state === 'reachable') badge('lfb-warn', '端点可达 · 协议待确认');
    else if (env && env.status === 'BLOCKED') badge('lfb-block', '未部署 · 本机条件不满足');
    else badge('lfb-warn', '未启动 · MCP 离线');
  }

  function renderTest(t) {
    if (!t) {
      text('.lfb-test-summary', '读取失败');
      list('.lfb-test-scenes', ['未找到 docs/东郊记忆/3dgs-test-report.json，请运行 node tools/test_dongjiao_3dgs.cjs']);
      return;
    }
    var sum = t.summary || {};
    text('.lfb-test-summary', (sum.status || '—') + ' · ' + sum.pass + '/' + sum.total);
    text('.lfb-test-profile', t.renderProfile && t.renderProfile.label ? t.renderProfile.label : '—');
    text('.lfb-test-time', t.testedAt);
    var rows = (t.scenes || []).map(function (s) {
      var i = s.workbenchImport || {};
      var st = s.stats || {};
      return s.name + '：' + s.headerCount + ' 高斯，' + s.license + '，' +
        '工作台导入 ' + (i.count || 0) + ' 点 / 抽样 ' + (i.previewCount || 0) + ' 点，' +
        '包围盒半径 ' + (i.radius != null ? i.radius : '—') + '，' +
        'NaN/Inf ' + (st.nonFinite != null ? st.nonFinite : '—') + '，四元数异常 ' + (st.badQuat != null ? st.badQuat : '—');
    });
    list('.lfb-test-scenes', rows, '无场景');
    text('.lfb-test-boundary', t.honestBoundary || '');
  }

  function wire() {
    var copyBtn = q('.lfb-copy');
    if (copyBtn) copyBtn.onclick = function () {
      var note = '.lfb-copy-note';
      if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
        global.navigator.clipboard.writeText(COMMANDS).then(function () { text(note, '命令已复制到剪贴板。'); }, function () { text(note, '复制失败，请在上方手动选择。'); });
      } else text(note, '当前环境不支持剪贴板，请在上方手动选择。');
    };
    var refresh = q('.lfb-refresh');
    if (refresh) refresh.onclick = function () { mount(state.host); };
    var pre = q('.lfb-commands');
    if (pre) pre.textContent = COMMANDS;
    anchor('.lfb-doc', DOC_URL, '查看部署说明');
    q('.lfb-open-3dgs').href = PAGE_3DGS;
    q('.lfb-open-3dgs').textContent = '打开东郊记忆 3DGS 页面';
    var goto = q('.lfb-goto-gaussian');
    if (goto) goto.onclick = function () {
      if (global.ZYExtPages && global.ZYExtPages.open) global.ZYExtPages.open('gaussianStudio');
      else if (global.ZYOpenVisual) global.ZYOpenVisual('gaussianStudio');
      else text('.lfb-file-result', '请在视觉工作台首页进入「高斯场景特效台」。');
    };
    var file = q('.lfb-file');
    if (file) file.onchange = function () {
      var f = file.files && file.files[0]; if (!f) return;
      var sel = '.lfb-file-result';
      if (!global.ZYGaussianIO) { text(sel, '工作台高斯解析模块未加载。'); return; }
      text(sel, '正在本机内存中校验 ' + f.name + ' …');
      global.ZYGaussianIO.parse(f, f.name, 50000).then(function (p) {
        var profile = global.ZYGaussianStreet ? global.ZYGaussianStreet.profile(p.count) : null;
        text(sel, '校验通过：' + p.count + ' 个高斯，抽样 ' + p.previewCount + ' 个，包围盒半径 ' + p.radius.toFixed(3) +
          '，渲染分档 ' + (profile && profile.label ? profile.label : '未知') + '。文件未上传，请到「高斯场景特效台」导入渲染。');
      }).catch(function (e) { text(sel, '校验失败：' + (e && e.message ? e.message : e)); });
    };
  }

  function cleanup() {
    if (state.controller) { try { state.controller.abort(); } catch (e) {} }
    state.controller = null;
  }

  function mount(host) {
    if (!host) return;
    cleanup();
    state.host = host;
    state.controller = new AbortController();
    var signal = state.controller.signal;
    host.innerHTML = '<div class="lfb-root">' + TEMPLATE + '</div>';
    badge('lfb-warn', '检测中…');
    wire();
    Promise.allSettled([
      readJSON(ENV_URL, signal),
      readJSON(STATUS_URL, signal),
      readJSON(TEST_URL, signal)
    ]).then(function (rs) {
      if (signal.aborted) return;
      var env = rs[0].status === 'fulfilled' ? rs[0].value : null;
      var s = rs[1].status === 'fulfilled' ? rs[1].value : null;
      var t = rs[2].status === 'fulfilled' ? rs[2].value : null;
      renderEnv(env); renderStatus(s, env); renderTest(t);
    });
  }

  function unmount() { cleanup(); state.host = null; }

  global.ZYLichtFeldBridge = { mount: mount, unmount: unmount };
  if (global.ZYExt && global.ZYExt.register) {
    global.ZYExt.register({
      id: 'lichtfeldBridge',
      name: 'LichtFeld 桥接台',
      icon: '◇',
      order: 17,
      mount: mount,
      unmount: unmount
    });
  }
})();
