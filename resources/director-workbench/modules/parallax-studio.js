/* ============================================================================
 * ZYExt 模块 · 「视差海报工作室」 Parallax Studio
 * ----------------------------------------------------------------------------
 * 来源：D:/2026-10-23-20-15-33/lan_parallax/index.html（澜式闪光海报·陀螺仪视差）
 *       参考 GitHub 同类开源 SuperParallax / Parallaxer（MIT）
 * ── 许可声明（MIT 合规 + 来源归属）──
 * 本模块为【学习设计思路后的自创实现】，未复制 lan_parallax 或
 * SuperParallax / Parallaxer 的源代码。lan_parallax 版权归属待确认
 * （见分析报告：若为第三方作品需获授权）；SuperParallax / Parallaxer 为 MIT。
 * 参考：github.com/Reyemneirda/super-parallax、github.com/twobit/parallaxer (MIT)
 * ──────────────────────────
 *
 * 能力：
 *   - 多层视差（背景/中景/角色/前景），鼠标 / 陀螺仪 / 自动漂移 / 滚动 四输入源
 *   - 动态图层：可随时添加/删除图层、调整深度速率与轴方向
 *   - 参数集中可调：主位移幅度 / 前景反向速率 / 背景速率 / 缓动
 *   - 内置演示图（血月小镇 + 人物剪影 + 碎片，纯 canvas 生成，无需外部资源）
 *   - 性能：requestAnimationFrame + translate3d + will-change，60fps
 *   - unmount 完整释放（清 rAF、移除监听、清 DOM），无内存泄漏
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * ★★★★★ 修改区（明天测试后可在此微调） ★★★★★
 *   下面 CONFIG 块集中了所有可调参数。你只需改这里的数值/文字，
 *   无需触碰下方逻辑代码。改完保存即生效。
 * ═══════════════════════════════════════════════════════════════════════════
 */
(function () {
  "use strict";

  /* ==========================================================================
   * ★★★ 修改区：全局配置（明天测试后按需调整） ★★★
   * ========================================================================== */
  var CONFIG = {
    /* 舞台默认尺寸与圆角 */
    stage: { aspect: "1/1", maxH: "80vh", radius: 14 },
    /* 画幅比例预设（主流比例）：切换后同步舞台宽高 */
    ratios: [
      { id: "16:9", label: "16:9", aspect: "16/9", width: "min(100%,720px)" },
      { id: "4:3",  label: "4:3",  aspect: "4/3",  width: "min(100%,640px)" },
      { id: "1:1",  label: "1:1",  aspect: "1/1",  width: "min(100%,520px)" },
      { id: "3:4",  label: "3:4",  aspect: "3/4",  width: "min(100%,440px)" },
      { id: "9:16", label: "9:16", aspect: "9/16", width: "min(100%,380px)" },
      { id: "21:9", label: "21:9", aspect: "21/9", width: "min(100%,820px)" }
    ],
    defaultRatio: "1:1",

    /* 默认视差参数 */
    defaults: {
      max: 26,        // 主位移幅度（px）
      bgRate: 0.35,   // 背景层速率（×）
      frontRate: 1.7, // 前景反向速率（×）
      lerp: 0.10,     // 缓动/平滑（0.02~0.4，越小越平滑）
      autoSpeed: 0.6  // 自动漂移速度
    },

    /* 默认输入源：gyro | mouse | auto | scroll */
    defaultMode: "mouse",

    /* 默认图层定义：rate=视差速率，max=该层位移上限(px)，axis=x|y|both，z=缩放
       参考视频《王者荣耀》皮肤海报分层：背景→装饰(翅膀/星环)→主体(角色)→粒子(星光)→前景 */
    layers: [
      { id: "bg",       name: "背景",  rate: 0.35, max: 14, axis: "both", z: 1.16, blend: null, role: "bg" },
      { id: "decor",    name: "装饰",  rate: 0.60, max: 20, axis: "both", z: 1.14, blend: null, role: "decor" },
      { id: "char",     name: "主体",  rate: 1.00, max: 26, axis: "both", z: 1.12, blend: null, role: "char" },
      { id: "particle", name: "粒子",  rate: 1.35, max: 32, axis: "both", z: 1.10, blend: "screen", role: "particle" },
      { id: "front",    name: "前景",  rate: 1.70, max: 38, axis: "both", z: 1.08, blend: "screen", role: "front" }
    ],

    /* 演示图：是否启用内置 canvas 生成（无需外部图片） */
    demo: { bg: true, char: true, front: true },

    /* 拖拽旋转是否反向（1=正向，-1=反向） */
    invert: 1,

    /* 修改区结束 —— 以下为逻辑代码，一般无需改动 */
    /* ========================================================================== */
    _log: true
  };

  /* 模块注册 */
  window.ZYExt.register({
    id: "parallaxStudio",
    name: "🖼 视差海报工作室",
    icon: "🖼",
    order: 60,
    mount: mount,
    unmount: unmount
  });

  var hostEl = null, stageEl = null, layersUI = [], rafId = 0, last = 0;
  var initialLayers = CONFIG.layers.map(function(l){return Object.assign({},l);});
  var cur = { x: 0, y: 0 }, target = { x: 0, y: 0 }, autoT = 0;
  var depthPop = false;  /* 3D 跃出屏幕（伪立体视差错觉）：图层带 translateZ 深度 */
  var mode = CONFIG.defaultMode, hasGyro = false, mouseX = 0, mouseY = 0, scrollX = 0, scrollY = 0;
  var curRatio = CONFIG.defaultRatio;  /* 当前画幅比例 */
  var destroyed = false;

  /* ---------- 工具 ---------- */
  function $(s) { return hostEl.querySelector(s); }
  function log(msg, cls) {
    if (!CONFIG._log) return;
    var l = $("#plLog");
    if (!l) return;
    var d = document.createElement("div");
    if (cls) d.className = cls;
    d.textContent = "[" + new Date().toLocaleTimeString() + "] " + msg;
    l.appendChild(d); l.scrollTop = l.scrollHeight;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  /* ---------- 挂载 ---------- */
  function mount(host) {
    hostEl = host;
    destroyed = false;
    CONFIG.layers = initialLayers.map(function(l){return Object.assign({},l);});
    refData = null; refKind = null; depthPop = false;
    /* 初始化状态为配置值 */
    cur = { x: 0, y: 0 }; target = { x: 0, y: 0 }; autoT = 0;
    mode = CONFIG.defaultMode; hasGyro = false;

    hostEl.innerHTML =
      '<div class="pl-wrap" style="font-family:inherit;color:#e8e6f0">' +
        /* ═══ 一键式视觉海报工作台（上传参考 + 描述 → 一键制作） ═══ */
        '<div style="margin-bottom:14px;padding:14px 16px;background:linear-gradient(150deg,rgba(30,34,46,.9),rgba(18,20,28,.95));border:1px solid rgba(120,140,200,.25);border-radius:14px">' +
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><span style="font-size:14px">🎨</span><b style="font-size:13px;color:#dfe6f5">一键式视觉海报工作台</b><span style="font-size:10.5px;color:#8a94a8">上传参考图/视频 · 描述内容 · 一键制作分层视差海报</span></div>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:stretch">' +
            /* 上传区 */
            '<div id="plUpRef" style="flex:1;min-width:200px;border:2px dashed rgba(120,140,200,.35);border-radius:11px;padding:14px;text-align:center;cursor:pointer;transition:.2s;color:#9aa5c0;font-size:11.5px" title="拖入或点击上传参考图/视频">' +
              '<div style="font-size:20px;margin-bottom:4px">📤</div><div>上传 <b style="color:#8db6ff">参考图 / 参考视频</b></div>' +
              '<div style="font-size:10px;color:#5f6a80;margin-top:4px">拖入或点击 · 上传后可选分层（背景/装饰/主体/粒子/前景）</div>' +
              '<div id="plUpRefName" style="font-size:10px;color:#8db6ff;margin-top:6px;display:none"></div>' +
            '</div>' +
            /* 描述输入 + 一键制作 */
            '<div style="flex:2;min-width:240px;display:flex;flex-direction:column;gap:8px">' +
              '<textarea id="plDesc" rows="2" placeholder="描述画面内容，例如：血月下的狼裔少女，暗红氛围，碎片特效……（留空则用参考图直接分层）" style="flex:1;width:100%;background:rgba(7,9,14,.5);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:9px 11px;color:#e6e9ef;font:12px/1.6 inherit;resize:vertical;outline:none;font-family:inherit"></textarea>' +
              '<div style="display:flex;gap:8px;align-items:center">' +
                '<button id="plOneClick" type="button" style="flex:1;padding:9px 0;border-radius:10px;border:1px solid rgba(91,147,255,.5);background:linear-gradient(135deg,rgba(59,130,246,.32),rgba(99,102,241,.22));color:#cfe3ff;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit">⚡ 一键制作视差海报</button>' +
                '<button id="plParallax3D" type="button" title="把参考图或海报构图交给深度动态照片，保留单图像素级深度视差" style="padding:9px 11px;border-radius:10px;border:1px solid rgba(99,217,155,.5);background:linear-gradient(135deg,rgba(61,191,138,.22),rgba(99,102,241,.16));color:#8fe8c0;font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit">🪄 深度动态照片</button>' +
                '<button id="plClearRef" type="button" style="padding:9px 13px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#9aa5c0;font-size:11.5px;cursor:pointer;font-family:inherit" title="清除参考素材">✕ 清空</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">' +
          /* 左：舞台 */
          '<div style="flex:1;min-width:320px;display:flex;flex-direction:column">' +
            '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:center;margin-bottom:8px;align-items:center">' +
              '<span style="font-size:10.5px;color:#8a94a8">画幅比例</span>' +
              CONFIG.ratios.map(function(r){ return '<button type="button" class="pl-ratio" data-r="'+r.id+'" style="padding:5px 10px;border-radius:7px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#8e949f;font:11px inherit;cursor:pointer;font-family:inherit">'+r.label+'</button>'; }).join("") +
            '</div>' +
            '<div id="plStage" class="pl-stage" style="position:relative;aspect-ratio:' + CONFIG.stage.aspect +
              ';max-height:' + CONFIG.stage.maxH + ';margin:0 auto;width:min(100%,520px);border-radius:' + CONFIG.stage.radius +
              'px;overflow:hidden;background:linear-gradient(180deg,#1a0a0e,#0a0a0f);box-shadow:0 20px 60px rgba(0,0,0,.6),0 0 0 1px #2a2a3a inset;touch-action:none;perspective:1000px;transform-style:preserve-3d">' +
              /* 图层区（动态填充） */
              '<div id="plLayers" style="position:absolute;inset:0;transform-style:preserve-3d"></div>' +
              '<div class="pl-glow" style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:screen;background:radial-gradient(ellipse at 30% 25%,rgba(255,80,60,.30),transparent 55%),radial-gradient(ellipse at 75% 80%,rgba(200,60,50,.18),transparent 50%);opacity:.8;will-change:transform"></div>' +
              '<div style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 50%,transparent 55%,rgba(0,0,0,.55) 100%)"></div>' +
              '<div style="position:absolute;top:10px;left:12px;font-size:10.5px;color:rgba(255,255,255,.5);pointer-events:none">🖱 拖拽 / 晃动设备 / 滚动</div>' +
              '<div style="position:absolute;bottom:10px;left:0;right:0;text-align:center;font-size:10.5px;color:rgba(255,255,255,.55);pointer-events:none">晃动手机或拖拽鼠标，观察分层景深</div>' +
            '</div>' +
            /* 舞台下按钮 */
            '<div style="text-align:center;margin-top:10px">' +
              '<button id="plReset" type="button" class="pl-btn">↺ 归位</button>' +
              '<button id="plFull" type="button" class="pl-btn">⛶ 全屏</button>' +
              '<button id="plDemo" type="button" class="pl-btn pl-acc">▶ 用演示图跑</button>' +
              '<button id="plAddLayer" type="button" class="pl-btn">＋ 添加图层</button>' +
              '<button id="plExportPng" type="button" class="pl-btn">⬇ 静态图</button>' +
              '<button id="plExportGif" type="button" class="pl-btn">🎞 动图</button>' +
              '<button id="plAddMat" type="button" class="pl-btn" style="border-color:rgba(201,162,39,.55);color:#e3c46a">＋ 添加素材</button>' +
              '<button id="plDepthPop" type="button" class="pl-btn" style="border-color:rgba(91,147,255,.5);color:#8db6ff">🎬 3D跃出屏幕：关</button>' +
            '</div>' +
          '</div>' +
          /* 右：控制面板（封顶宽度，避免滑块拉得过长、左右比例失调） */
          '<div style="flex:0 1 360px;min-width:280px;max-width:400px">' +
            /* 参数 */
            '<div class="pl-card"><div class="pl-h">视差参数</div>' +
              '<div class="pl-field"><label>主位移幅度 <span id="plVMax" class="pl-val">' + CONFIG.defaults.max + '</span>px</label>' +
                '<input type="range" id="plRMax" min="6" max="60" value="' + CONFIG.defaults.max + '" style="width:100%;accent-color:#c9a227"></div>' +
              '<div class="pl-field"><label>前景反向速率 <span id="plVFront" class="pl-val">' + CONFIG.defaults.frontRate + '</span>×</label>' +
                '<input type="range" id="plRFront" min="0.5" max="3" step="0.1" value="' + CONFIG.defaults.frontRate + '" style="width:100%;accent-color:#c9a227"></div>' +
              '<div class="pl-field"><label>背景速率 <span id="plVBg" class="pl-val">' + CONFIG.defaults.bgRate + '</span>×</label>' +
                '<input type="range" id="plRBg" min="0.1" max="1" step="0.05" value="' + CONFIG.defaults.bgRate + '" style="width:100%;accent-color:#c9a227"></div>' +
              '<div class="pl-field"><label>平滑(缓动) <span id="plVLerp" class="pl-val">' + CONFIG.defaults.lerp + '</span></label>' +
                '<input type="range" id="plRLerp" min="0.02" max="0.4" step="0.02" value="' + CONFIG.defaults.lerp + '" style="width:100%;accent-color:#c9a227"></div>' +
              '<div class="pl-field"><label>自动漂移速度 <span id="plVAuto" class="pl-val">' + CONFIG.defaults.autoSpeed + '</span></label>' +
                '<input type="range" id="plRAuto" min="0.1" max="2" step="0.1" value="' + CONFIG.defaults.autoSpeed + '" style="width:100%;accent-color:#c9a227"></div>' +
            '</div>' +
            /* 输入源 */
            '<div class="pl-card"><div class="pl-h">输入源</div>' +
              '<div class="pl-seg" id="plSeg">' +
                '<button data-src="gyro" type="button">陀螺仪</button>' +
                '<button data-src="mouse" type="button">鼠标</button>' +
                '<button data-src="auto" type="button">自动</button>' +
                '<button data-src="scroll" type="button">滚动</button>' +
              '</div>' +
              '<div style="font-size:10.5px;color:#9a97a8;line-height:1.7">🔊 需要<b>陀螺仪</b>的手机用「陀螺仪」；电脑用「鼠标」；挂机用「自动」；长页用「滚动」。静止时会缓慢归位。</div>' +
            '</div>' +
            /* 图层管理 */
            '<div class="pl-card"><div class="pl-h" style="display:flex;align-items:center;gap:8px">图层管理 <span style="font-size:10px;color:#6b7280;font-weight:400">（⚙ 透明度/缩放 · ⬆ 上传叠图）</span><button id="plRingLib" type="button" style="margin-left:auto;background:none;border:1px solid rgba(201,162,39,.5);color:#d9b45c;border-radius:6px;font-size:10px;cursor:pointer;padding:2px 8px;font-family:inherit">✨ 星环素材</button></div>' +
              '<div id="plLayerList" style="font-size:11px;color:#9a97a8"></div>' +
            '</div>' +
            /* 状态 */
            '<div class="pl-card"><div class="pl-h">状态</div>' +
              '<div id="plLog" class="pl-log" style="font-size:10.5px;color:#9a97a8;max-height:120px;overflow:auto;font-family:Consolas,monospace"></div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    /* 构建图层 */
    buildLayers();
    /* 绑定交互 */
    bindUI();
    /* 初始化画幅比例（默认 1:1） */
    applyRatio(curRatio);
    /* 演示图默认加载 */
    makeDemo();
    var incoming = window.ZYVisualTransfer;
    if (incoming && incoming.target === 'parallaxStudio') {
      window.ZYVisualTransfer = null;
      layersUI.forEach(function(l){ l.img.removeAttribute('src'); });
      window.ZYExtParallaxImport(incoming.image,incoming.name || '动态照片构图','bg');
      log('已接收静态构图；可叠加独立透明图层。原深度草稿保留在动态照片工具内。','ok');
    }
    /* 启动渲染循环 */
    last = performance.now();
    rafId = requestAnimationFrame(tick);
    log("就绪：拖入/点「演示图」看效果；「添加图层」可扩充");
  }

  /* ---------- 构建图层 ---------- */
  function buildLayers() {
    var holder = $("#plLayers");
    if (!holder) return;
    holder.textContent = "";
    layersUI = [];
    CONFIG.layers.forEach(function (L) {
      var layer = document.createElement("div");
      layer.className = "pl-layer";
      layer.style.cssText = "position:absolute;inset:0;will-change:transform;pointer-events:none";
      layer.setAttribute("data-lid", L.id);
      var img = document.createElement("img");
      img.alt = L.name || L.id;
      /* 主体/前景用 contain（保留透明边缘），背景/装饰/粒子用 cover（铺满） */
      var fit = (L.role === "char" || L.role === "front") ? "contain" : "cover";
      img.style.cssText = "width:100%;height:100%;display:block;object-fit:" + fit;
      if (L.blend === "screen") img.style.mixBlendMode = "screen";
      layer.appendChild(img);
      holder.appendChild(layer);
      layersUI.push({ cfg: L, el: layer, img: img });
    });
    renderLayerList();
  }

  function renderLayerList() {
    var list = $("#plLayerList");
    if (!list) return;
    var html = "";
    layersUI.forEach(function (l, i) {
      if (l.cfg.opacity == null) l.cfg.opacity = 1;
      if (l.cfg.userScale == null) l.cfg.userScale = 1;
      html += '<div style="padding:5px 0;border-bottom:1px dashed #222">' +
        '<div style="display:flex;align-items:center;gap:6px">' +
          '<span style="color:#c9a227">' + (i + 1) + '</span>' +
          '<b style="color:#e8e6f0">' + esc(l.cfg.name || l.cfg.id) + '</b>' +
          '<span style="flex:1;font-size:10px">速率×' + l.cfg.rate + ' 轴:' + l.cfg.axis + '</span>' +
          '<button type="button" data-cfg="' + i + '" title="透明度 / 缩放" style="background:none;border:1px solid #6b7280;color:#aab3c5;border-radius:5px;font-size:10px;cursor:pointer;padding:2px 7px">⚙</button>' +
          '<button type="button" data-up="' + i + '" title="上传图片到该层" style="background:none;border:1px solid #3b82f6;color:#8db6ff;border-radius:5px;font-size:10px;cursor:pointer;padding:2px 7px">⬆</button>' +
          '<button type="button" data-rm="' + i + '" style="background:none;border:1px solid #33334a;color:#9a97a8;border-radius:5px;font-size:10px;cursor:pointer;padding:2px 7px">✕</button>' +
        '</div>' +
        /* 透明度 / 缩放 面板（默认收起） */
        '<div data-cfgpanel="' + i + '" style="display:none;gap:8px;margin-top:5px;padding:6px 8px;background:rgba(255,255,255,.03);border-radius:7px">' +
          '<div style="display:flex;align-items:center;gap:6px;font-size:10px;color:#9aa5c0">' +
            '<span style="width:44px">透明度</span>' +
            '<input type="range" data-op="' + i + '" min="0" max="1" step="0.05" value="' + l.cfg.opacity + '" style="flex:1;accent-color:#c9a227">' +
            '<span data-opv="' + i + '" style="width:30px;color:#c9a227">' + Math.round(l.cfg.opacity * 100) + '%</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:6px;font-size:10px;color:#9aa5c0;margin-top:4px">' +
            '<span style="width:44px">缩放</span>' +
            '<input type="range" data-sc="' + i + '" min="0.5" max="2" step="0.02" value="' + l.cfg.userScale + '" style="flex:1;accent-color:#c9a227">' +
            '<span data-scv="' + i + '" style="width:30px;color:#c9a227">' + l.cfg.userScale.toFixed(2) + '×</span>' +
          '</div>' +
        '</div>' +
      '</div>';
    });
    list.innerHTML = html;
    list.querySelectorAll("[data-rm]").forEach(function (b) {
      b.onclick = function () { removeLayerAt(+b.getAttribute("data-rm")); };
    });
    list.querySelectorAll("[data-up]").forEach(function (b) {
      b.onclick = function () { uploadToLayer(+b.getAttribute("data-up")); };
    });
    /* ⚙ 展开/收起该层参数面板 */
    list.querySelectorAll("[data-cfg]").forEach(function (b) {
      b.onclick = function () {
        var i = b.getAttribute("data-cfg");
        var p = list.querySelector('[data-cfgpanel="' + i + '"]');
        if (p) p.style.display = (p.style.display === "none" || !p.style.display) ? "block" : "none";
      };
    });
    /* 透明度滑块 */
    list.querySelectorAll("[data-op]").forEach(function (r) {
      r.oninput = function () {
        var i = +r.getAttribute("data-op"), l = layersUI[i];
        if (!l) return;
        l.cfg.opacity = +r.value;
        l.img.style.opacity = String(l.cfg.opacity);
        var v = list.querySelector('[data-opv="' + i + '"]'); if (v) v.textContent = Math.round(l.cfg.opacity * 100) + "%";
      };
    });
    /* 缩放滑块 */
    list.querySelectorAll("[data-sc]").forEach(function (r) {
      r.oninput = function () {
        var i = +r.getAttribute("data-sc"), l = layersUI[i];
        if (!l) return;
        l.cfg.userScale = +r.value;
        var v = list.querySelector('[data-scv="' + i + '"]'); if (v) v.textContent = l.cfg.userScale.toFixed(2) + "×";
      };
    });
  }

  /* 给指定图层上传独立图片（叠图：装饰/粒子/主体/背景均可） */
  function uploadToLayer(idx) {
    var l = layersUI[idx];
    if (!l) return;
    var fi = document.createElement("input");
    fi.type = "file"; fi.accept = "image/*";
    fi.onchange = function (e) {
      var f = e.target.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        l.img.src = fr.result; l.img.style.opacity = "1";
        /* 若为装饰/粒子层，默认开启 screen 混合（对应视频星环/碎片发光感） */
        if ((l.cfg.role === "particle" || l.cfg.role === "decor") && !l.img.style.mixBlendMode) l.img.style.mixBlendMode = "screen";
        log("已上传到「" + l.cfg.name + "」层：" + f.name, "ok");
      };
      fr.readAsDataURL(f);
    };
    fi.click();
  }

  /* 动态添加图层（借鉴 SuperParallax.addLayer 思路） */
  function addLayer() {
    var n = layersUI.length + 1;
    var L = { id: "custom" + Date.now(), name: "自定义图层 " + n, rate: 0.8, max: 30, axis: "both", z: 1.1, blend: null };
    CONFIG.layers.push(L);
    var holder = $("#plLayers");
    var layer = document.createElement("div");
    layer.className = "pl-layer";
    layer.style.cssText = "position:absolute;inset:0;will-change:transform;pointer-events:none";
    layer.setAttribute("data-lid", L.id);
    var img = document.createElement("img");
    img.alt = L.name;
    img.style.cssText = "width:100%;height:100%;display:block;object-fit:contain";
    layer.appendChild(img);
    holder.appendChild(layer);
    layersUI.push({ cfg: L, el: layer, img: img });
    /* 生成一个渐变占位图 */
    var cv = document.createElement("canvas"); cv.width = 300; cv.height = 500;
    var c = cv.getContext("2d");
    var g = c.createLinearGradient(0, 0, 300, 500);
    g.addColorStop(0, "rgba(201,162,39,.55)"); g.addColorStop(1, "rgba(192,57,43,.35)");
    c.fillStyle = g; c.fillRect(0, 0, 300, 500);
    c.fillStyle = "rgba(255,255,255,.25)";
    c.font = "bold 22px sans-serif"; c.textAlign = "center";
    c.fillText("图层" + n, 150, 250);
    img.src = cv.toDataURL("image/png");
    renderLayerList();
    log("已添加图层：" + L.name, "ok");
  }
  function removeLayerAt(idx) {
    if (layersUI.length <= 1) { log("至少保留一个图层", "err"); return; }
    var l = layersUI[idx];
    if (!l) return;
    if (l.el.parentNode) l.el.parentNode.removeChild(l.el);
    layersUI.splice(idx, 1);
    var ci = CONFIG.layers.findIndex(function (x) { return x.id === l.cfg.id; });
    if (ci >= 0) CONFIG.layers.splice(ci, 1);
    renderLayerList();
    log("已删除图层：" + l.cfg.name);
  }

  /* ---------- 演示图（内置 canvas 生成，无需外部资源） ---------- */
  /* 按 role 找层索引 */
  function idxByRole(role) { for (var i = 0; i < layersUI.length; i++) if (layersUI[i].cfg.role === role) return i; return -1; }
  function setByRole(role, dataURL) { var i = idxByRole(role); if (i >= 0) setImg(i, dataURL); }

  function makeDemo() {
    if (!CONFIG.demo.bg) return;
    /* 背景：血月小镇 */
    var bg = document.createElement("canvas"); bg.width = 900; bg.height = 1600;
    var c = bg.getContext("2d");
    var g = c.createLinearGradient(0, 0, 0, 1600);
    g.addColorStop(0, "#2a0508"); g.addColorStop(.5, "#4a0c10"); g.addColorStop(1, "#120306");
    c.fillStyle = g; c.fillRect(0, 0, 900, 1600);
    var moon = c.createRadialGradient(450, 330, 10, 450, 330, 180);
    moon.addColorStop(0, "#ff6a55"); moon.addColorStop(.4, "#c0392b"); moon.addColorStop(1, "rgba(192,57,43,0)");
    c.fillStyle = moon; c.beginPath(); c.arc(450, 330, 180, 0, 7); c.fill();
    c.fillStyle = "#e0564a"; c.beginPath(); c.arc(450, 330, 120, 0, 7); c.fill();
    c.fillStyle = "rgba(10,5,8,.9)";
    for (var i = 0; i < 14; i++) {
      var w = 60 + Math.random() * 60, h = 80 + Math.random() * 160, x = i * 66 - 10;
      c.fillRect(x, 1600 - 260 - h, w, h);
    }
    c.fillRect(420, 1600 - 520, 80, 520); c.fillRect(430, 1600 - 620, 60, 100);
    c.beginPath(); c.moveTo(420, 980); c.lineTo(460, 900); c.lineTo(500, 980); c.fill();
    setByRole("bg", bg.toDataURL("image/png"));
    log("演示：血月小镇背景已生成", "ok");

    /* 装饰层：星环（对应视频翅膀/星环） */
    var dk = document.createElement("canvas"); dk.width = 900; dk.height = 1600;
    var dc = dk.getContext("2d");
    dc.strokeStyle = "rgba(255,180,140,.45)"; dc.lineWidth = 6;
    dc.beginPath(); dc.arc(450, 820, 300, 0, 7); dc.stroke();
    dc.strokeStyle = "rgba(255,120,90,.30)"; dc.lineWidth = 3;
    dc.beginPath(); dc.arc(450, 820, 360, 0, 7); dc.stroke();
    dc.beginPath(); dc.arc(450, 820, 240, 0, 7); dc.stroke();
    setByRole("decor", dk.toDataURL("image/png"));
    log("演示：星环装饰已生成", "ok");

    /* 主体：狼裔剪影（透明） */
    if (CONFIG.demo.char) {
      var ch = document.createElement("canvas"); ch.width = 900; ch.height = 1600;
      var cc = ch.getContext("2d");
      cc.fillStyle = "#160a0d";
      cc.beginPath(); cc.arc(450, 420, 110, 0, 7); cc.fill();
      cc.beginPath(); cc.moveTo(340, 520); cc.quadraticCurveTo(450, 470, 560, 520);
      cc.lineTo(600, 1400); cc.lineTo(300, 1400); cc.closePath(); cc.fill();
      cc.beginPath(); cc.moveTo(560, 600); cc.quadraticCurveTo(720, 760, 700, 1100);
      cc.lineTo(620, 1100); cc.quadraticCurveTo(650, 800, 540, 640); cc.closePath(); cc.fill();
      for (var j = 0; j < 5; j++) {
        cc.save(); cc.translate(700, 1000 + j * 30); cc.rotate(-0.5);
        cc.fillStyle = "#3a1015"; cc.fillRect(0, -12, 120, 24); cc.restore();
      }
      cc.fillStyle = "#ff4433"; cc.beginPath(); cc.arc(410, 410, 14, 0, 7); cc.fill();
      cc.beginPath(); cc.arc(490, 410, 14, 0, 7); cc.fill();
      setByRole("char", ch.toDataURL("image/png"));
      log("演示：狼裔人物剪影已生成", "ok");
    }
    /* 粒子层：星光点（对应视频星光粒子） */
    var pt = document.createElement("canvas"); pt.width = 900; pt.height = 1600;
    var pc = pt.getContext("2d");
    for (var p = 0; p < 70; p++) {
      var px = Math.random() * 900, py = Math.random() * 1600, pr = Math.random() * 2.5 + .8;
      pc.fillStyle = "rgba(255,240,220," + (0.3 + Math.random() * .6).toFixed(2) + ")";
      pc.beginPath(); pc.arc(px, py, pr, 0, 7); pc.fill();
    }
    setByRole("particle", pt.toDataURL("image/png"));
    log("演示：星光粒子已生成", "ok");

    /* 前景：碎片（透明） */
    if (CONFIG.demo.front) {
      var fr = document.createElement("canvas"); fr.width = 900; fr.height = 1600;
      var fc = fr.getContext("2d");
      for (var k = 0; k < 40; k++) {
        fc.save(); fc.translate(450 + (Math.random() - .5) * 900, 900 + (Math.random() - .5) * 900);
        fc.rotate(Math.random() * 6);
        fc.fillStyle = Math.random() > .5 ? "rgba(200,60,50,.8)" : "rgba(255,120,90,.6)";
        fc.beginPath(); fc.moveTo(0, -20); fc.lineTo(14, 10); fc.lineTo(-14, 10); fc.closePath(); fc.fill(); fc.restore();
      }
      setByRole("front", fr.toDataURL("image/png"));
      log("演示：碎片前景已生成", "ok");
    }
  }

  function setImg(idx, dataURL) {
    var l = layersUI[idx];
    if (l) { l.img.src = dataURL; l.img.style.opacity = "1"; }
  }

  /* ---------- 画幅比例 ---------- */
  function applyRatio(ratioId){
    var r = null;
    for(var i=0;i<CONFIG.ratios.length;i++){ if(CONFIG.ratios[i].id===ratioId){ r=CONFIG.ratios[i]; break; } }
    if(!r) r = CONFIG.ratios[2] || CONFIG.ratios[0];
    curRatio = r.id;
    var st = hostEl ? hostEl.querySelector("#plStage") : null;
    if(st){ st.style.aspectRatio = r.aspect; st.style.width = r.width; }
    if(hostEl){ hostEl.querySelectorAll(".pl-ratio").forEach(function(b){
      var on = b.dataset.r === r.id;
      b.style.background = on ? "rgba(59,130,246,.28)" : "rgba(255,255,255,.03)";
      b.style.borderColor = on ? "#3b82f6" : "rgba(255,255,255,.12)";
      b.style.color = on ? "#a8cbff" : "#8e949f";
    }); }
  }

  /* ---------- 输入绑定 ---------- */
  function bindUI() {
    /* 画幅比例切换 */
    if(hostEl){ hostEl.querySelectorAll(".pl-ratio").forEach(function(b){ b.onclick=function(){ applyRatio(b.dataset.r); }; }); }
    /* 参数 */
    $("#plRMax").oninput = function (e) { $("#plVMax").textContent = e.target.value; };
    $("#plRFront").oninput = function (e) { $("#plVFront").textContent = e.target.value; layersUI.forEach(function (l) { if (l.cfg.id === "front") l.cfg.rate = +e.target.value; }); };
    $("#plRBg").oninput = function (e) { $("#plVBg").textContent = e.target.value; layersUI.forEach(function (l) { if (l.cfg.id === "bg") l.cfg.rate = +e.target.value; }); };
    $("#plRLerp").oninput = function (e) { $("#plVLerp").textContent = e.target.value; };
    $("#plRAuto").oninput = function (e) { $("#plVAuto").textContent = e.target.value; };

    /* 输入源切换 */
    $("#plSeg").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      hostEl.querySelectorAll("#plSeg button").forEach(function (x) { x.classList.toggle("on", x === b); });
      mode = b.getAttribute("data-src");
      log("输入源切换: " + mode);
    });
    /* 初始高亮 */
    hostEl.querySelectorAll("#plSeg button").forEach(function (x) {
      x.classList.toggle("on", x.getAttribute("data-src") === mode);
    });

    /* 舞台交互：鼠标 */
    stageEl = $("#plStage");
    stageEl.addEventListener("mousemove", function (e) {
      var r = stageEl.getBoundingClientRect();
      mouseX = ((e.clientX - r.left) / r.width) * 2 - 1;
      mouseY = ((e.clientY - r.top) / r.height) * 2 - 1;
    });
    stageEl.addEventListener("touchmove", function (e) {
      if (e.touches[0]) {
        var r = stageEl.getBoundingClientRect();
        mouseX = ((e.touches[0].clientX - r.left) / r.width) * 2 - 1;
        mouseY = ((e.touches[0].clientY - r.top) / r.height) * 2 - 1;
      }
      e.preventDefault();
    }, { passive: false });

    /* 陀螺仪 */
    window.addEventListener("deviceorientation", onGyro);
    /* 滚动 */
    window.addEventListener("scroll", onScroll, { passive: true });

    /* 按钮 */
    $("#plReset").onclick = function () { target = { x: 0, y: 0 }; cur = { x: 0, y: 0 }; log("已归位"); };
    $("#plFull").onclick = function () {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (stageEl.requestFullscreen) stageEl.requestFullscreen();
    };
    $("#plDemo").onclick = function () { makeDemo(); log("演示图已生成", "ok"); };
    $("#plAddLayer").onclick = function () { addLayer(); };
    var expPng = $("#plExportPng"); if (expPng) expPng.onclick = exportStaticPng;
    var expGif = $("#plExportGif"); if (expGif) expGif.onclick = exportMotionAnim;
    var ringLib = $("#plRingLib"); if (ringLib) ringLib.onclick = openRingPresets;
    /* ＋ 添加素材：选图 → 分层选择 → 落到指定层 */
    var addMat = $("#plAddMat"); if (addMat) addMat.onclick = function () {
      var fi = document.createElement("input");
      fi.type = "file"; fi.accept = "image/*";
      fi.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        if (!/^image\//.test(f.type)) { log("请选择图片文件", "err"); return; }
        if (f.size > 12 * 1024 * 1024) { log("图片不能超过 12MB", "err"); return; }
        var fr = new FileReader();
        fr.onload = function () { refData = fr.result; refKind = "image"; showRefName(f.name); askLayerPlacement(fr.result, f.name, "decor"); };
        fr.readAsDataURL(f);
      };
      fi.click();
    };
    /* ═══ 3D 跃出屏幕开关（伪立体视差错觉） ═══ */
    var dp = $("#plDepthPop"); if (dp) dp.onclick = function () {
      depthPop = !depthPop;
      this.textContent = "🎬 3D跃出屏幕：" + (depthPop ? "开" : "关");
      this.style.borderColor = depthPop ? "rgba(91,147,255,.8)" : "rgba(91,147,255,.5)";
      this.style.color = depthPop ? "#a8c8ff" : "#8db6ff";
      log("3D 跃出屏幕（伪立体视差）已" + (depthPop ? "开启" : "关闭"), "ok");
    };

    /* ═══ 一键式工作台：上传参考 + 一键制作 ═══ */
    var upRef = $("#plUpRef"), upName = $("#plUpRefName"), desc = $("#plDesc");
    if (upRef) {
      upRef.onclick = function () {
        var fi = document.createElement("input");
        fi.type = "file"; fi.accept = "image/*,video/*";
        fi.onchange = function (e) { if (e.target.files[0]) handleRefFile(e.target.files[0]); };
        fi.click();
      };
      upRef.addEventListener("dragover", function (e) { e.preventDefault(); upRef.style.borderColor = "#3b82f6"; });
      upRef.addEventListener("dragleave", function () { upRef.style.borderColor = "rgba(120,140,200,.35)"; });
      upRef.addEventListener("drop", function (e) {
        e.preventDefault(); upRef.style.borderColor = "rgba(120,140,200,.35)";
        if (e.dataTransfer.files[0]) handleRefFile(e.dataTransfer.files[0]);
      });
    }
    var oc = $("#plOneClick"); if (oc) oc.onclick = oneClickMake;
    var cr = $("#plClearRef"); if (cr) cr.onclick = function () { clearRef(); };
    var p3d = $("#plParallax3D"); if (p3d) p3d.onclick = oneClickParallax3D;
  }

  /* ═══ 一键式工作台逻辑 ═══ */
  var refData = null, refKind = null; /* 参考素材 {dataURL, kind:'image'|'video'} */
  function handleRefFile(f) {
    if (!f) return;
    var isImg = /^image\//.test(f.type), isVid = /^video\//.test(f.type);
    if (!isImg && !isVid) { log("仅支持图片或视频文件", "err"); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var src = fr.result;
      if (isVid) {
        /* 视频：取首帧，让用户选分层（默认背景） */
        var vid = document.createElement("video");
        vid.src = src; vid.muted = true; vid.playsInline = true; vid.preload = "auto";
        vid.onloadeddata = function () {
          var cv = document.createElement("canvas");
          cv.width = vid.videoWidth || 800; cv.height = vid.videoHeight || 1200;
          cv.getContext("2d").drawImage(vid, 0, 0, cv.width, cv.height);
          refData = cv.toDataURL("image/jpeg", 0.85); refKind = "video";
          showRefName(f.name); askLayerPlacement(refData, f.name, "bg");
        };
        vid.onerror = function () { log("视频解析失败，请换一个视频", "err"); };
        vid.src = src;
      } else {
        refData = src; refKind = "image";
        showRefName(f.name); askLayerPlacement(src, f.name, "bg");
      }
    };
    fr.readAsDataURL(f);
  }

  /* 上传后弹出"分层选择"：把图放到 背景/装饰/主体/粒子/前景 某一层（叠图） */
  function askLayerPlacement(src, name, defRole) {
    var roles = [
      { role: "bg",       label: "🖼 背景层",  desc: "最远层，铺满，速率慢" },
      { role: "decor",    label: "✨ 装饰层",  desc: "翅膀/星环，中景" },
      { role: "char",     label: "🧍 主体层",  desc: "角色立绘，居中" },
      { role: "particle", label: "💫 粒子层",  desc: "星光/碎片，发光" },
      { role: "front",    label: "🔥 前景层",  desc: "最前层，反向视差" }
    ];
    var m = document.createElement("div");
    m.style.cssText = "position:fixed;inset:0;background:rgba(4,5,8,.85);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;z-index:70";
    var box = document.createElement("div");
    box.style.cssText = "width:min(440px,92vw);background:linear-gradient(165deg,#191c24,#10121a);border:1px solid rgba(150,170,210,.25);border-radius:16px;padding:18px;box-shadow:0 30px 90px rgba(0,0,0,.6)";
    box.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px"><b style="font-size:14px;color:#f2f3f7">📤 上传到哪一层？</b><button type="button" class="pl-close-x" style="background:none;border:0;color:#8a8f9a;font-size:18px;cursor:pointer">×</button></div>' +
      '<div style="font-size:11px;color:#8a94a8;margin-bottom:12px">已加载「' + esc(name) + '」，选择它作为视差海报的哪一层（可随时在图层管理改）</div>' +
      '<div style="display:flex;flex-direction:column;gap:7px">' +
        roles.map(function (r) {
          return '<button type="button" data-role="' + r.role + '" style="display:flex;align-items:center;gap:9px;padding:9px 12px;border-radius:10px;border:1px solid ' + (r.role === defRole ? 'rgba(59,130,246,.6)' : 'rgba(255,255,255,.1)') + ';background:' + (r.role === defRole ? 'rgba(59,130,246,.15)' : 'rgba(255,255,255,.03)') + ';color:#dfe6f5;font-size:12px;cursor:pointer;text-align:left;font-family:inherit">' +
            '<span style="font-size:16px">' + r.label.split(" ")[0] + '</span><span><b>' + r.label.replace(/^\S+\s/, "") + '</b><br><small style="color:#8a94a8;font-size:10px">' + r.desc + '</small></span></button>';
        }).join("") +
      '</div>';
    box.querySelector(".pl-close-x").onclick = function () { m.remove(); };
    box.querySelectorAll("[data-role]").forEach(function (b) {
      b.onclick = function () {
        var role = b.getAttribute("data-role");
        placeRefToLayer(src, role);
        m.remove();
      };
    });
    m.appendChild(box); m.onclick = function (e) { if (e.target === m) m.remove(); };
    document.body.appendChild(m);
  }
  /* 把参考图放到指定角色层 */
  function placeRefToLayer(src, role) {
    var target = layersUI.find(function (l) { return l.cfg.role === role; }) || layersUI[0];
    if (!target) return;
    target.img.src = src; target.img.style.opacity = "1";
    if (role === "particle" || role === "front" || role === "decor") target.img.style.mixBlendMode = "screen";
    log("参考图已设为「" + target.cfg.name + "」层", "ok");
    renderLayerList();
  }
  function showRefName(name) {
    var el = $("#plUpRefName");
    if (el) { el.textContent = "✓ " + name; el.style.display = "block"; }
  }
  function clearRef() {
    refData = null; refKind = null;
    var el = $("#plUpRefName"); if (el) { el.textContent = ""; el.style.display = "none"; }
    var de = $("#plDesc"); if (de) de.value = "";
    makeDemo(); /* 清空后恢复演示图（血月小镇初始状态） */
    log("已清空参考素材，恢复演示图");
  }
  /* 兼容保留：把参考图设为背景层（新流程用 placeRefToLayer 让用户选层） */
  function applyRefAsBg() {
    if (!refData) return;
    placeRefToLayer(refData, "bg");
  }
  /* ═══ 对外导入接口：其他模块（如 ComfyUI 出图）可把图/视频导入视差海报 ═══ */
  window.ZYExtParallaxImport = function (dataURL, name, role) {
    if (!dataURL) return false;
    refData = dataURL; refKind = "image";
    showRefName(name || "外部导入素材");
    /* role: bg/decor/char/particle/front，默认 bg */
    placeRefToLayer(dataURL, role || "bg");
    log("已导入到视差海报" + (role ? "「" + role + "」层" : ""), "ok");
    return true;
  };
  /* 一键制作：参考图已在选层时落位，这里补主题背景/主体剪影 */
  function oneClickMake() {
    var d = $("#plDesc") ? $("#plDesc").value.trim() : "";
    if (!refData && !d) { log("请先上传参考图/视频，或填写画面描述", "err"); return; }
    /* 无参考图 → 按描述生成主题渐变背景；有参考图 → 已由选层落位，不覆盖 */
    if (!refData) {
      genThemeBg(d);
    }
    /* 角色层：根据描述生成剪影/主体（原创 canvas），仅当主体层为空时 */
    var charLayer = layersUI.find(function (l) { return l.cfg.role === "char"; });
    var charHasImg = charLayer && charLayer.img.getAttribute("src") && charLayer.img.style.opacity !== "0";
    if (d && !charHasImg) genCharFromDesc(d);
    /* 自动启用 3D 跃出屏幕（伪立体视差），一键得到沉浸式效果 */
    if (!depthPop) {
      depthPop = true;
      var dp = $("#plDepthPop"); if (dp) { dp.textContent = "🎬 3D跃出屏幕：开"; dp.style.borderColor = "rgba(91,147,255,.8)"; dp.style.color = "#a8c8ff"; }
    }
    log("一键制作完成：" + (refData ? "参考图已放入所选图层" : "程序化主题背景") + (d ? " + 描述主题" : "") + " · 图层透视已开", "ok");
    renderLayerList();
  }
  /* ═══ 一键 3D 视差（伪立体跃出）：单张图片 → 自动深度分层 → 多层伪立体 ═══
     原理：按亮度/色彩聚类把原图拆成前景/中景/背景三层，配合 3D 跃出 translateZ 产生立体感 */
  function oneClickParallax3D() {
    if (!window.ZYDepthPhoto) { log('动态照片工具尚未加载，请刷新页面','err'); return; }
    if (refData) { window.ZYDepthPhoto.open({image:refData,name:'海报参考图'}); return; }
    var out = posterSnapshot();
    if (!out) { log('请先等待图片加载，或上传参考图','err'); return; }
    window.ZYDepthPhoto.open({image:out.toDataURL('image/png'),name:'多图层海报构图'});
  }

  function posterSnapshot() {
    var r=CONFIG.ratios.find(function(v){return v.id===curRatio;}) || CONFIG.ratios[2];
    var parts=r.id.split(':'), ratio=Number(parts[0])/Number(parts[1]);
    var cv=document.createElement('canvas');cv.width=ratio>=1?1080:Math.round(1080*ratio);cv.height=Math.round(cv.width/ratio);
    var loaded=layersUI.filter(function(l){return l.img.complete && l.img.naturalWidth && l.img.getAttribute('src');}).map(function(l){return {cfg:l.cfg,img:l.img,blend:l.img.style.mixBlendMode==='screen'||l.cfg.blend==='screen'};});
    if(!loaded.length)return null;drawAll(cv.getContext('2d'),cv.width,cv.height,loaded,cur.x,cur.y);return cv;
  }
  /* 按描述生成主题渐变背景（原创） */
  function genThemeBg(desc) {
    var cv = document.createElement("canvas"); cv.width = 900; cv.height = 1600;
    var c = cv.getContext("2d");
    var palettes = [
      ["#2a0508", "#4a0c10", "#120306"], ["#05082a", "#0c1a4a", "#030612"],
      ["#082a1a", "#0c4a2e", "#030612"], ["#2a1a05", "#4a350c", "#120a03"],
      ["#1a052a", "#3a0c4a", "#060312"]
    ];
    var p = palettes[Math.abs(hashStr(desc)) % palettes.length];
    var g = c.createLinearGradient(0, 0, 0, 1600);
    g.addColorStop(0, p[0]); g.addColorStop(.5, p[1]); g.addColorStop(1, p[2]);
    c.fillStyle = g; c.fillRect(0, 0, 900, 1600);
    /* 光斑 */
    for (var i = 0; i < 6; i++) {
      var rg = c.createRadialGradient(450, 300 + i * 200, 10, 450, 300 + i * 200, 150);
      rg.addColorStop(0, "rgba(255,255,255,.10)"); rg.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = rg; c.fillRect(0, 0, 900, 1600);
    }
    var l = layersUI[idxByRole("bg")]; if (l) { l.img.src = cv.toDataURL("image/png"); l.img.style.opacity = "1"; }
  }
  function hashStr(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) >>> 0; } return h; }
  /* 按描述生成角色剪影（原创 canvas，透明背景） */
  function genCharFromDesc(desc) {
    var cv = document.createElement("canvas"); cv.width = 900; cv.height = 1600;
    var c = cv.getContext("2d");
    /* 主题色：按关键词偏色 */
    var isRed = /血|暗红|红月|狼|妖|魔|恐怖|夜/.test(desc);
    var isBlue = /冷|蓝|科技|赛博|冰|雪/.test(desc);
    var isGreen = /绿|森|林|自然|青/.test(desc);
    var body = isRed ? "#160a0d" : (isBlue ? "#0a0d16" : (isGreen ? "#0a160d" : "#120e0a"));
    var accent = isRed ? "#ff4433" : (isBlue ? "#4488ff" : (isGreen ? "#44ff88" : "#ffaa44"));
    c.fillStyle = body;
    /* 头 */
    c.beginPath(); c.arc(450, 430, 105, 0, 7); c.fill();
    /* 躯干 */
    c.beginPath(); c.moveTo(350, 530); c.quadraticCurveTo(450, 480, 550, 530);
    c.lineTo(590, 1380); c.lineTo(310, 1380); c.closePath(); c.fill();
    /* 手臂 */
    c.beginPath(); c.moveTo(560, 620); c.quadraticCurveTo(710, 780, 690, 1080);
    c.lineTo(610, 1080); c.quadraticCurveTo(640, 800, 540, 660); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(340, 620); c.quadraticCurveTo(190, 780, 210, 1080);
    c.lineTo(290, 1080); c.quadraticCurveTo(260, 800, 360, 660); c.closePath(); c.fill();
    /* 眼睛（主题色） */
    c.fillStyle = accent;
    c.beginPath(); c.arc(415, 420, 13, 0, 7); c.fill();
    c.beginPath(); c.arc(485, 420, 13, 0, 7); c.fill();
    /* 主体层落位 */
    var l = layersUI[idxByRole("char")]; if (l) { l.img.src = cv.toDataURL("image/png"); l.img.style.opacity = "1"; }
  }
  function onGyro(e) {
    if (e.gamma === null) return;
    hasGyro = true;
    target.x = Math.max(-1, Math.min(1, e.gamma / 28));
    target.y = Math.max(-1, Math.min(1, (e.beta - 45) / 28));
  }
  function onScroll() {
    /* 滚动视差：用页面滚动量驱动，归一化 */
    var max = document.documentElement.scrollHeight - window.innerHeight || 1;
    scrollX = 0; scrollY = (window.scrollY || document.documentElement.scrollTop || 0) / max * 2 - 1;
  }

  /* ---------- 渲染循环 ---------- */
  function lerp(a, b, t) { return a + (b - a) * t; }
  function tick(now) {
    if (destroyed) return;
    rafId = requestAnimationFrame(tick);
    var dt = (now - last) / 1000; last = now;
    var max = +$("#plRMax").value;
    var lerpT = +$("#plRLerp").value;
    var autoSpeed = +$("#plRAuto").value;

    /* 输入源 → target */
    if (mode === "mouse") { target.x = mouseX * CONFIG.invert; target.y = mouseY * CONFIG.invert; }
    else if (mode === "auto") {
      autoT += dt * 0.6 * autoSpeed;
      target.x = Math.sin(autoT) * 0.6 * CONFIG.invert;
      target.y = Math.cos(autoT * 0.8) * 0.4 * CONFIG.invert;
    }
    else if (mode === "scroll") { target.x = scrollX; target.y = scrollY * 0.6; }
    else if (mode === "gyro" && !hasGyro) {
      autoT += dt * 0.4;
      target.x = Math.sin(autoT) * 0.4; target.y = Math.cos(autoT * 0.7) * 0.3;
    }

    /* 缓动 */
    cur.x = lerp(cur.x, target.x, lerpT);
    cur.y = lerp(cur.y, target.y, lerpT);

    /* 应用图层变换（含 3D 跃出屏幕深度） */
    var popZ = 0;
    if (depthPop) popZ = cur.y * 26;  /* 上下晃动驱动 z 跃出（上=向屏幕外） */
    layersUI.forEach(function (l) {
      var L = l.cfg;
      var tx = 0, ty = 0;
      if (L.axis === "both" || L.axis === "x") tx = -cur.x * L.max * L.rate;
      if (L.axis === "both" || L.axis === "y") ty = -cur.y * L.max * L.rate;
      var scl = (L.z || 1.12) * (L.userScale == null ? 1 : L.userScale);
      /* 3D 跃出：前景层（rate 最大）向屏幕外 translateZ，背景层反向；scale 随 z 增大增强跃出感 */
      var zVal = depthPop ? (L.rate > 0.8 ? popZ * 1.1 : L.rate > 0.4 ? popZ * 0.55 : -popZ * 0.4) : 0;
      var sclAdj = depthPop ? (1 + zVal / 420) : 1;
      l.el.style.transform = "translate3d(" + tx.toFixed(2) + "px," + ty.toFixed(2) + "px," + zVal.toFixed(1) + "px) scale(" + (scl * sclAdj).toFixed(3) + ")";
      /* 持续应用透明度（防止其它逻辑覆盖） */
      if (L.opacity != null) l.el.style.opacity = String(L.opacity);
    });
    /* 辉光跟随 */
    var glow = hostEl.querySelector(".pl-glow");
    if (glow) glow.style.transform = "translate3d(" + (cur.x * 30).toFixed(2) + "px," + (cur.y * 30).toFixed(2) + "px," + (depthPop ? (cur.y * 18).toFixed(1) : "0") + "px)";
  }

  /* ═══ 装饰层星环预设素材库 ═══ */
  var RING_PRESETS = [
    { name: "金色星环", color: "rgba(255,200,120,.55)", rings: [300, 360, 240], lw: 6 },
    { name: "血色光环", color: "rgba(255,90,70,.55)", rings: [320, 400], lw: 8 },
    { name: "冷蓝能量环", color: "rgba(120,180,255,.5)", rings: [280, 340, 420], lw: 5 },
    { name: "双层光晕", color: "rgba(255,255,255,.35)", rings: [260, 380], lw: 10 },
    { name: "紫罗兰星轨", color: "rgba(190,130,255,.5)", rings: [300, 360, 430], lw: 4 }
  ];
  function openRingPresets() {
    var m = document.createElement("div");
    m.style.cssText = "position:fixed;inset:0;background:rgba(4,5,8,.85);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;z-index:70";
    var box = document.createElement("div");
    box.style.cssText = "width:min(480px,92vw);background:linear-gradient(165deg,#191c24,#10121a);border:1px solid rgba(150,170,210,.25);border-radius:16px;padding:18px;box-shadow:0 30px 90px rgba(0,0,0,.6)";
    box.innerHTML = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px"><b style="font-size:14px;color:#f2f3f7">✨ 星环预设素材库</b><button type="button" class="pl-close-x" style="background:none;border:0;color:#8a8f9a;font-size:18px;cursor:pointer">×</button></div>' +
      '<div style="font-size:11px;color:#8a94a8;margin-bottom:12px">点选即应用到「装饰层」（可再进图层管理叠加）</div>' +
      '<div class="pl-ring-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px"></div>';
    var grid = box.querySelector(".pl-ring-grid");
    RING_PRESETS.forEach(function (p, idx) {
      var b = document.createElement("button");
      b.type = "button";
      b.style.cssText = "border:1px solid rgba(255,255,255,.12);border-radius:11px;overflow:hidden;background:#0d0f16;cursor:pointer;padding:0;text-align:center;font-family:inherit;transition:.15s";
      var cv = document.createElement("canvas"); cv.width = 130; cv.height = 130;
      var c = cv.getContext("2d");
      c.fillStyle = "#0a0a0f"; c.fillRect(0, 0, 130, 130);
      c.strokeStyle = p.color; c.lineWidth = 2;
      p.rings.forEach(function (r) { c.beginPath(); c.arc(65, 65, r / 4, 0, 7); c.stroke(); });
      b.appendChild(cv);
      var lb = document.createElement("div");
      lb.textContent = p.name; lb.style.cssText = "padding:6px 4px;font-size:11px;color:#c9cdd5";
      b.appendChild(lb);
      b.onclick = function () { applyRingPreset(p); m.remove(); };
      grid.appendChild(b);
    });
    box.querySelector(".pl-close-x").onclick = function () { m.remove(); };
    m.appendChild(box); m.onclick = function (e) { if (e.target === m) m.remove(); };
    document.body.appendChild(m);
  }
  /* 把星环预设绘制成装饰层图 */
  function applyRingPreset(preset) {
    var cv = document.createElement("canvas"); cv.width = 900; cv.height = 1600;
    var c = cv.getContext("2d");
    c.strokeStyle = preset.color; c.lineWidth = preset.lw;
    preset.rings.forEach(function (r) { c.beginPath(); c.arc(450, 820, r, 0, 7); c.stroke(); });
    /* 光点 */
    for (var i = 0; i < 24; i++) {
      var a = (i / 24) * Math.PI * 2, rr = preset.rings[0];
      c.fillStyle = preset.color;
      c.beginPath(); c.arc(450 + Math.cos(a) * rr, 820 + Math.sin(a) * rr, 3, 0, 7); c.fill();
    }
    var l = layersUI[idxByRole("decor")];
    if (l) { l.img.src = cv.toDataURL("image/png"); l.img.style.opacity = "1"; }
    log("已应用星环预设：" + preset.name, "ok");
    renderLayerList();
  }

  /* ═══ 导出①：合并静态图（PNG） ═══ */
  function exportStaticPng() {
    var W = 1080, H = 1920; /* 9:16 */
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var c = cv.getContext("2d");
    c.fillStyle = "#0a0a0f"; c.fillRect(0, 0, W, H);
    var items = layersUI.filter(function (l) { return l.img.getAttribute("src"); });
    if (!items.length) { log("没有可导出的图层内容", "err"); return; }
    var loaded = [], done = 0, total = items.length;
    items.forEach(function (l) {
      var img = new Image();
      img.onload = function () { loaded.push({ cfg: l.cfg, img: img, blend: l.img.style.mixBlendMode === "screen" || l.cfg.blend === "screen" }); if (++done === total) fin(); };
      img.onerror = function () { if (++done === total) fin(); };
      img.src = l.img.getAttribute("src");
    });
    function fin() {
      drawAll(c, W, H, loaded, cur.x, cur.y);
      try {
        var a = document.createElement("a");
        a.download = "parallax-poster-" + Date.now() + ".png";
        a.href = cv.toDataURL("image/png"); a.click();
        log("已导出静态海报 PNG（1080×1920）", "ok");
      } catch (e) { log("导出失败：" + e.message, "err"); }
    }
  }
  /* 把各层按 rate/z/opacity/blend 画到 canvas（静态与动图共用） */
  function drawAll(c, W, H, loaded, cx, cy) {
    c.clearRect(0, 0, W, H);
    c.fillStyle = "#0a0a0f"; c.fillRect(0, 0, W, H);
    loaded.forEach(function (it) {
      var L = it.cfg;
      var scl = (L.z || 1.12) * (L.userScale == null ? 1 : L.userScale);
      var tx = -cx * L.max * L.rate * (W / 420), ty = -cy * L.max * L.rate * (W / 420);
      c.save();
      c.globalAlpha = (L.opacity == null ? 1 : L.opacity);
      if (it.blend) c.globalCompositeOperation = "screen";
      var iw = it.img.width, ih = it.img.height;
      var fit = (L.role === "char" || L.role === "front") ? "contain" : "cover";
      var tar = W / H, ar = iw / ih, dw, dh;
      if (fit === "cover") { if (ar > tar) { dh = H; dw = H * ar; } else { dw = W; dh = W / ar; } }
      else { if (ar > tar) { dw = W; dh = W / ar; } else { dh = H; dw = H * ar; } }
      c.translate(W / 2 + tx, H / 2 + ty);
      c.scale(scl, scl);
      c.drawImage(it.img, -dw / 2, -dh / 2, dw, dh);
      c.restore();
    });
    c.globalCompositeOperation = "source-over";
  }

  /* ═══ 导出②：视差动图（WebM 录制，自动漂移 3 秒） ═══ */
  function exportMotionAnim() {
    if (!window.MediaRecorder) { log("当前浏览器不支持动图导出", "err"); return; }
    var W = 720, H = 1280;
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var c = cv.getContext("2d");
    var items = layersUI.filter(function (l) { return l.img.getAttribute("src"); });
    if (!items.length) { log("没有可导出的图层内容", "err"); return; }
    var loaded = [], done = 0, total = items.length;
    items.forEach(function (l) {
      var img = new Image();
      img.onload = function () { loaded.push({ cfg: l.cfg, img: img, blend: l.img.style.mixBlendMode === "screen" || l.cfg.blend === "screen" }); if (++done === total) start(); };
      img.onerror = function () { if (++done === total) start(); };
      img.src = l.img.getAttribute("src");
    });
    function start() {
      var stream = cv.captureStream(30), rec, chunks = [];
      try { rec = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9" }); }
      catch (e) { try { rec = new MediaRecorder(stream, { mimeType: "video/webm" }); } catch (e2) { log("动图录制不可用：" + e2.message, "err"); return; } }
      rec.ondataavailable = function (e) { if (e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        var blob = new Blob(chunks, { type: "video/webm" });
        var url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url; a.download = "parallax-anim-" + Date.now() + ".webm"; a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        log("已导出视差动图 WebM（3秒自动漂移）", "ok");
      };
      rec.start();
      var t0 = performance.now(), base = autoT;
      log("录制中…约 3 秒");
      function frame(t) {
        var el = (t - t0) / 1000;
        if (el > 3) { rec.stop(); return; }
        var ang = base + el * 0.9;
        drawAll(c, W, H, loaded, Math.sin(ang) * 0.6, Math.cos(ang * 0.8) * 0.4);
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }
  }

  /* ---------- 卸载：完整释放 ---------- */
  function unmount() {
    destroyed = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    if (hostEl) {
      window.removeEventListener("deviceorientation", onGyro);
      window.removeEventListener("scroll", onScroll);
      hostEl.innerHTML = "";
    }
    hostEl = null; layersUI = [];
    /* 不再修改 CONFIG.layers（默认 5 层保持完整），自定义层由各模块管理 */
  }
})();
