/* ============================================================================
 * ZYExt 模块 · 「3D 产品展示台」 Product 3D Showcase
 * ----------------------------------------------------------------------------
 * 真实 3D 产品展示：Three.js 场景 + PBR 材质 + 光照 + 落地阴影 + 360° 转台
 *
 * 两种素材模式：
 *   1) glTF / GLB 模型 —— 真实 3D 模型（GLTFLoader 加载，支持材质/贴图）
 *   2) 产品图片 —— 图片贴到 3D 薄盒（正面贴图 + 侧面色），旋转产生真实透视，
 *      复现商品广告里「正 → 侧 → 背」的 3D 展示效果
 *
 * 能力：
 *   - 拖拽旋转 / 自动转台 / 缩放
 *   - 光照：半球光 + 主方向光(投影) + 补光；可调强度
 *   - 地面阴影：ShadowMaterial 平面
 *   - 背景：渐变/纯色预设
 *   - 导出：PNG 静帧 / WebM 3D 旋转视频（可直接进「视频合成发布」）
 *
 * 加载策略：ESM 动态 import（jsdelivr +esm，走 CSP 白名单），失败则自动降级
 *          到「图片 3D 卡片」CSS 3D 模式（无外部依赖，始终可用）。
 * 许可说明：Three.js 为 MIT；GLTFLoader 随 Three.js 分发（MIT）。本模块为自创实现。
 * ============================================================================ */
(function () {
  "use strict";

  /* ================= ★ 修改区：配置 ================= */
  var CONFIG = {
    /* 框选区域：画幅比例可切换（主流比例），默认方形，避免过小 */
    stage: { aspect: "1/1", width: "min(100%,500px)", radius: 14 },
    /* 画幅比例预设（主流比例）：切换后同步画布尺寸与 3D 相机 */
    ratios: [
      { id: "16:9", label: "16:9", aspect: "16/9", width: "min(100%,720px)" },
      { id: "4:3",  label: "4:3",  aspect: "4/3",  width: "min(100%,640px)" },
      { id: "1:1",  label: "1:1",  aspect: "1/1",  width: "min(100%,520px)" },
      { id: "3:4",  label: "3:4",  aspect: "3/4",  width: "min(100%,440px)" },
      { id: "9:16", label: "9:16", aspect: "9/16", width: "min(100%,360px)" },
      { id: "21:9", label: "21:9", aspect: "21/9", width: "min(100%,820px)" }
    ],
    defaultRatio: "1:1",
    /* 引擎加载顺序：本地打包优先（不依赖网络），CDN 兜底（均在 CSP 白名单） */
    cdn: {
      three: [
        "resources/vendor/three.module.js",
        "https://cdn.jsdelivr.net/npm/three@0.160.0/+esm",
        "https://fastly.jsdelivr.net/npm/three@0.160.0/+esm"
      ],
      gltf: [
        "resources/vendor/GLTFLoader.js",
        "https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js/+esm"
      ]
    },
    /* 背景预设（scene.background）—— 对齐参考视频水感蓝粉渐变 */
    bgPresets: [
      { name: "水感蓝粉", top: "#cfe9f7", bottom: "#fbd9e6" },
      { name: "纯白影棚", top: "#ffffff", bottom: "#e9edf3" },
      { name: "深空藏蓝", top: "#2b3a66", bottom: "#101a2e" },
      { name: "冷灰金属", top: "#d7dde6", bottom: "#8b95a5" },
      { name: "暖霞橙粉", top: "#ffe3d1", bottom: "#f7c8d8" }
    ],
    defaultBg: 0,
    /* 默认参数：对齐参考视频水润质感（低金属度、中低粗糙度、自动旋转） */
    defaults: { autoRotate: true, rotSpeed: 0.5, lightIntensity: 1.15, metalness: 0.02, roughness: 0.35, shadow: true },
    /* 图片转 3D 盒的厚度（相对宽度）—— 参考视频盒子厚度明显，提高 */
    boxDepth: 0.16,
    _log: true
  };

  window.ZYExt.register({
    id: "product3d",
    name: "🧊 3D 产品展示台",
    icon: "🧊",
    order: 57,
    mount: mount,
    unmount: unmount
  });

  var hostEl = null, destroyed = false, rafId = 0, lastT = 0, assetEpoch=0, mountEpoch=0,recordAbort=null,recording=false;
  var Eng = null;          /* {THREE, renderer, scene, camera, world, ground, lights} */
  var loaded = null;       /* 当前模型/盒子对象 */
  var state = {
    mode: "image",         /* image | gltf */
    ratio: CONFIG.defaultRatio,  /* 当前画幅比例 */
    bg: CONFIG.defaultBg,
    autoRotate: CONFIG.defaults.autoRotate,
    rotSpeed: CONFIG.defaults.rotSpeed,
    lightI: CONFIG.defaults.lightIntensity,
    metalness: CONFIG.defaults.metalness,
    roughness: CONFIG.defaults.roughness,
    shadow: CONFIG.defaults.shadow,
    dragging: false,       /* 显式声明，避免隐式 undefined 语义 */
    dragX: 0, dragY: 0, rotY: 0,
    depthPop: true,        /* 3D 跃出屏幕效果（相机推拉，模拟影院3D沉浸感） */
    imgData: null, gltfData: null,
    fallbackCss: false
  };

  function $(s) { return hostEl.querySelector(s); }
  function log(msg, cls) {
    if (!CONFIG._log||!hostEl) return;
    var l = $("#p3Log"); if (!l) return;
    var d = document.createElement("div");
    if (cls) d.className = cls;
    d.textContent = "[" + new Date().toLocaleTimeString() + "] " + msg;
    l.appendChild(d); l.scrollTop = l.scrollHeight;
  }

  /* ================= 挂载 ================= */
  function mount(host) {
    hostEl = host; destroyed = false; Eng = null; loaded = null;const epoch=++mountEpoch;
    state.fallbackCss = false;

    hostEl.innerHTML =
      '<div style="font-family:inherit;color:#e8e6f0">' +
        '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start">' +
          /* 左侧：3D 展示台（收窄到更协调的人眼比例） */
          '<div style="flex:1;min-width:300px;display:flex;flex-direction:column">' +
            '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:center;margin-bottom:8px;align-items:center">' +
              '<span style="font-size:10.5px;color:#8a94a8">画幅比例</span>' +
              CONFIG.ratios.map(function(r){ return '<button type="button" class="p3ratio" data-r="'+r.id+'">'+r.label+'</button>'; }).join("") +
            '</div>' +
            '<div id="p3StageWrap" style="position:relative;aspect-ratio:' + CONFIG.stage.aspect + ';margin:0 auto;width:' + CONFIG.stage.width +
              ';border-radius:' + CONFIG.stage.radius + 'px;overflow:hidden;background:linear-gradient(180deg,#cfe9f7,#fbd9e6);box-shadow:0 16px 48px rgba(0,0,0,.4);touch-action:none;cursor:grab">' +
              '<canvas id="p3Canvas" style="display:block;width:100%;height:100%"></canvas>' +
              /* 光斑层（叠加在 3D 之上，营造水感/柔光——对齐参考视频水润质感） */
              '<div id="p3SpotLayer" style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:screen;opacity:.9"></div>' +
              /* 大字装饰（对齐参考视频背景书法字） */
              '<div id="p3BigText" style="position:absolute;pointer-events:none;font-weight:900;line-height:1;transform:translate(-50%,-50%);color:rgba(255,255,255,.65);text-shadow:0 2px 24px rgba(255,255,255,.3);font-family:\'Noto Sans SC\',\'PingFang SC\',sans-serif"></div>' +
              /* CSS 3D 降级层（引擎不可用时使用） */
              '<div id="p3Fallback" style="position:absolute;inset:0;display:none;perspective:1100px;align-items:center;justify-content:center">' +
                '<img id="p3FbImg" alt="" style="max-height:70%;max-width:62%;object-fit:contain;transform-style:preserve-3d;filter:drop-shadow(0 18px 26px rgba(50,70,110,.4));display:none">' +
              '</div>' +
              '<div id="p3Empty" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:6px;color:rgba(30,50,80,.4);font-size:11px;pointer-events:none">' +
                '<div style="font-size:26px;opacity:.4">🧊</div>' +
              '</div>' +
              '<div style="position:absolute;top:10px;left:12px;font-size:10px;color:rgba(30,50,80,.4);pointer-events:none">🖱 拖拽旋转</div>' +
            '</div>' +
            '<div style="text-align:center;margin-top:10px">' +
              '<button id="p3UpGltf" type="button" class="p3b">🧊 上传 glTF 模型</button>' +
              '<button id="p3UpImg" type="button" class="p3b">🖼 上传产品图</button>' +
              '<button id="p3Demo" type="button" class="p3b p3b-hl">🧱 白膜示例</button>' +
              '<button id="p3Ai3D" type="button" class="p3b" title="单图→AI生成 .glb 3D模型（预留接口 window.AI3D.imageToModel，可挂接 Tripo/Meshy/Rodin）">🤖 AI 图生3D</button>' +
              '<button id="p3Parallax3D" type="button" class="p3b" title="一键把产品图生成3D视差跃出效果（伪立体视差错觉）">🎬 一键3D视差</button>' +
              '<button id="p3Clear" type="button" class="p3b">🗑 清空</button>' +
              '<button id="p3Png" type="button" class="p3b">⬇ 静帧</button>' +
              '<button id="p3Webm" type="button" class="p3b">🎞 3D 视频</button>' +
              '<button id="p3ToVideo" type="button" class="p3b">➡ 转入视频合成</button>' +
            '</div>' +
          '</div>' +
          '<div style="flex:1;min-width:280px">' +
            '<div class="p3c"><div class="p3h">🎨 场景背景</div><div id="p3Presets" style="display:grid;grid-template-columns:repeat(3,1fr);gap:7px"></div></div>' +
            '<div class="p3c"><div class="p3h">💡 光照与材质</div>' +
              '<label class="p3l">光照强度 <input type="range" id="p3Light" min="0" max="2.5" step="0.05" value="' + state.lightI + '"></label>' +
              '<label class="p3l">金属度 <input type="range" id="p3Metal" min="0" max="1" step="0.05" value="' + state.metalness + '"></label>' +
              '<label class="p3l">粗糙度 <input type="range" id="p3Rough" min="0" max="1" step="0.05" value="' + state.roughness + '"></label>' +
            '</div>' +
            '<div class="p3c"><div class="p3h">✨ 光斑与大字</div>' +
              '<label class="p3l">光斑数量 <input type="range" id="p3Spots" min="0" max="16" step="1" value="7"></label>' +
              '<div style="display:flex;gap:6px;align-items:center;margin-top:4px"><input id="p3BigTxt" type="text" value="" maxlength="2" placeholder="字" style="width:48px;background:#12141a;border:1px solid rgba(255,255,255,.14);border-radius:7px;padding:5px 8px;color:#e6e9ef;font:13px inherit;text-align:center"><span style="font-size:10.5px;color:#8a94a8">1-2 字背景大字（可选）</span></div>' +
            '</div>' +
            '<div class="p3c"><div class="p3h">🎬 旋转展示</div>' +
              '<label class="p3l">旋转速度 <input type="range" id="p3Speed" min="0" max="2" step="0.05" value="' + state.rotSpeed + '"></label>' +
              '<div class="p3seg" id="p3Mode"><button data-m="image" type="button">图片 3D</button><button data-m="gltf" type="button">glTF 模型</button></div>' +
              '<div style="display:flex;gap:6px;margin-top:7px">' +
                '<button id="p3AutoRot" type="button" class="p3b" style="flex:1;margin:0">⟳ 自动旋转：开</button>' +
                '<button id="p3Shadow" type="button" class="p3b" style="flex:1;margin:0">🌑 阴影：开</button>' +
              '</div>' +
              '<button id="p3DepthPop" type="button" class="p3b" style="width:100%;margin:7px 0 0">🎬 3D跃出屏幕：开</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<style>' +
          '.p3b{padding:8px 13px;margin:0 3px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);color:#c9cdd5;font:11.5px inherit;cursor:pointer;font-family:inherit}' +
          '.p3b:hover{background:rgba(59,130,246,.2);border-color:rgba(59,130,246,.5);color:#93c5fd}' +
          '.p3b-hl{background:rgba(201,162,39,.14);border-color:rgba(201,162,39,.5);color:#e3c46a}' +
          '.p3b-hl:hover{background:rgba(201,162,39,.26);border-color:#c9a227;color:#f2d98a}' +
          '.p3c{background:#131316;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:12px;margin-bottom:10px}' +
          '.p3h{font-size:12px;font-weight:600;color:#dfe3ea;margin-bottom:9px}' +
          '.p3l{display:flex;align-items:center;gap:8px;font-size:10.5px;color:#9aa5c0;margin-bottom:7px}' +
          '.p3l input[type=range]{flex:1;accent-color:#5b9bd5}' +
          '.p3seg{display:flex;gap:4px;margin-top:6px}' +
          '.p3seg button{flex:1;padding:6px 0;border-radius:7px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#8e949f;font:11px inherit;cursor:pointer;font-family:inherit}' +
          '.p3seg button.on{background:rgba(59,130,246,.25);border-color:#3b82f6;color:#93c5fd;font-weight:600}' +
          '.p3ratio{padding:5px 10px;border-radius:7px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#8e949f;font:11px inherit;cursor:pointer;font-family:inherit}' +
          '.p3ratio:hover{background:rgba(59,130,246,.15);color:#93c5fd}' +
          '.p3ratio.on{background:rgba(59,130,246,.28);border-color:#3b82f6;color:#a8cbff;font-weight:600}' +
        '</style>' +
      '</div>';

    const status=document.createElement('div');status.id='p3Log';status.className='p3-log';status.setAttribute('role','status');hostEl.appendChild(status);
    bindUI();
    const actions=$("#p3UpGltf").parentElement;actions.classList.add('p3-actions');$("#p3StageWrap").before(actions);
    /* 初始化画幅比例（默认 1:1，比原 9:16/210px 更大更协调） */
    applyRatio(CONFIG.defaultRatio);
    /* 异步加载 3D 引擎 */
    log("正在加载 3D 引擎…");
    ensureEngine(function (ok) {
      if (destroyed||epoch!==mountEpoch) return;
      if (ok) { log("3D 引擎就绪（Three.js）", "ok"); setupScene(); }
      else { state.fallbackCss = true; log("3D 引擎加载失败，已切到图片 3D 卡片模式（CSS 3D）", "err"); }
    });
    lastT = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  /* ================= 引擎加载（ESM 动态 import） =================
     自建独立 ESM 实例，不复用 window.THREE（UMD 版与 ESM 版 GLTFLoader 会冲突）。
     GLTFLoader 的 +esm 内部 import 'three' 由 jsdelivr 重写为同一 URL，
     浏览器 module 缓存保证与这里的 three 是同一实例。 */
  var enginePromise = null, THREE_MOD = null, GLTF_MOD = null;
  /* 依次尝试多个 CDN，返回第一个成功的模块 */
  function importFirst(urls) {
    var i = 0;
    /* 本地路径统一按文档 baseURI 解析成绝对 URL，避免相对模块路径歧义 */
    function resolve(u) {
      if (/^https?:/i.test(u) || /^data:/i.test(u) || /^blob:/i.test(u)) return u;
      try { return new URL(u, document.baseURI).href; } catch (e) { return u; }
    }
    function next() {
      if (i >= urls.length) return Promise.reject(new Error("所有 CDN 均不可用"));
      var u = resolve(urls[i++]);
      return import(/* @vite-ignore */ u).catch(function (e) {
        console.warn("[product3d] 加载失败，尝试下一个：" + u, e && e.message);
        return next();
      });
    }
    return next();
  }
  function ensureEngine(cb) {
    const epoch=mountEpoch,original=cb;cb=function(ok){if(!destroyed&&hostEl&&epoch===mountEpoch)original(ok);};
    if (THREE_MOD) { cb(true); return; }
    if (enginePromise) { enginePromise.then(function (ok) { cb(ok); }); return; }
    enginePromise = importFirst(CONFIG.cdn.three).then(function (T) {
      if (!T || !T.Scene) throw new Error("Three.js 加载内容异常");
      THREE_MOD = T;
      return importFirst(CONFIG.cdn.gltf).then(function (G) {
        GLTF_MOD = (G && G.GLTFLoader) ? G : null;
        return true;
      }).catch(function (e) {
        console.warn("[product3d] GLTFLoader 不可用，glTF 功能降级", e && e.message);
        GLTF_MOD = null;
        return true; /* Three.js 可用即可，glTF 单独降级 */
      });
    }).catch(function (e) {
      console.warn("[product3d] 引擎加载失败", e);
      enginePromise = null;
      return false;
    }).then(function (ok) { cb(ok); return ok; });
  }

  /* ================= 建立 3D 场景 ================= */
  function setupScene() {
    if(!hostEl||destroyed||Eng)return;
    var T = THREE_MOD; if (!T) return;
    var cv = $("#p3Canvas"); if (!cv) return;
    var w = cv.clientWidth || 400, h = cv.clientHeight || 700;
    var renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: false, preserveDrawingBuffer: true });
    } catch (e) { state.fallbackCss = true; log("WebGL 不可用，降级图片 3D 模式", "err"); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15; /* 提升曝光，画面更明亮通透 */

    var scene = new T.Scene();
    scene.background = new T.Color(CONFIG.bgPresets[state.bg].top);

    var camera = new T.PerspectiveCamera(36, w / h, 0.1, 200);
    camera.position.set(0, 2.1, 8.2);
    camera.lookAt(0, 1.4, 0);

    /* 光照：对齐参考视频——顶部柔光 + 正面主光 + 水润补光 + 轮廓光 */
    var hemi = new T.HemisphereLight(0xffffff, 0xbcd0e6, 0.95 * state.lightI);
    scene.add(hemi);
    var key = new T.DirectionalLight(0xffffff, 1.6 * state.lightI);
    key.position.set(2.8, 7.0, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 30;
    key.shadow.camera.left = -6; key.shadow.camera.right = 6;
    key.shadow.camera.top = 8; key.shadow.camera.bottom = -2;
    key.shadow.bias = -0.0008;
    scene.add(key);
    var fill = new T.DirectionalLight(0xd8e8ff, 0.6 * state.lightI);
    fill.position.set(-4, 2.5, 2.0);
    scene.add(fill);
    /* 水润补光：正面偏暖，营造产品光泽 */
    var rim = new T.PointLight(0xffe6f0, 0.75 * state.lightI, 18);
    rim.position.set(0, 3.6, -3.2);
    scene.add(rim);
    /* 顶部柔光：模拟参考视频顶部的大面积柔光 */
    var top = new T.PointLight(0xffffff, 0.5 * state.lightI, 20);
    top.position.set(0, 8, 1);
    scene.add(top);

    /* 地面阴影 */
    var ground = new T.Mesh(
      new T.PlaneGeometry(24, 24),
      new T.ShadowMaterial({ opacity: 0.26 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;
    ground.visible = state.shadow;
    scene.add(ground);

    /* 接触阴影（AO）：径向渐变贴图圆盘，让产品"贴地"消除悬浮感（对齐参考视频盒子底部深色接触区） */
    var aoTex = makeContactShadowTexture(T);
    var contact = new T.Mesh(
      new T.PlaneGeometry(2.6, 2.6),
      new T.MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.35, depthWrite: false })
    );
    contact.rotation.x = -Math.PI / 2;
    contact.position.y = 0.01;
    contact.visible = state.shadow;
    scene.add(contact);

    /* 转台容器 */
    var world = new T.Group();
    scene.add(world);

    Eng = { THREE: T, renderer: renderer, scene: scene, camera: camera, world: world, ground: ground, contact: contact, lights: { hemi: hemi, key: key, fill: fill, rim: rim, top: top }, _baseDist: camera.position.z, _baseTargetY: 1.4 };
    /* 重绘当前内容 */
    if (state.imgData) buildImageBox(state.imgData);
    else if (state.gltfData) buildGltf(state.gltfData);
    /* 布局可能尚未完成，延迟再校正一次尺寸 */
    resize3D();
    requestAnimationFrame(function () { if (!destroyed) resize3D(); });
    setTimeout(function () { if (!destroyed) resize3D(); }, 120);
    log("3D 场景已建立", "ok");
  }

  function resize3D() {
    if (!Eng) return;
    var cv = $("#p3Canvas"); if (!cv) return;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    Eng.renderer.setSize(w, h, false);
    Eng.camera.aspect = w / h; Eng.camera.updateProjectionMatrix();
  }

  /* 生成接触阴影贴图（径向渐变，中心深 → 边缘透明），对齐参考视频产品底部 AO */
  function makeContactShadowTexture(T) {
    var c = document.createElement("canvas"); c.width = c.height = 128;
    var x = c.getContext("2d");
    var g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, "rgba(20,32,52,.55)");
    g.addColorStop(0.45, "rgba(20,32,52,.28)");
    g.addColorStop(0.75, "rgba(20,32,52,.08)");
    g.addColorStop(1, "rgba(20,32,52,0)");
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    var tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    return tex;
  }

  /* ================= 图片 → 3D 薄盒（复现广告"正→侧→背"） ================= */
  function buildImageBox(dataURL) {
    const epoch=mountEpoch,engine=Eng;
    if (!Eng) { state.imgData = dataURL; showFallbackImg(dataURL); return; }
    showCanvas();
    var T = Eng.THREE, w = Eng.world;
    clearWorld();
    const assetVersion=assetEpoch;var loader = new T.TextureLoader();
    loader.load(dataURL, function (tex) {
      if (destroyed||epoch!==mountEpoch||engine!==Eng||assetVersion!==assetEpoch){tex.dispose();return;}
      tex.colorSpace = T.SRGBColorSpace;
      tex.anisotropy = 8; /* 提高各向异性过滤，水润质感更细腻 */
      var ar = (tex.image.width || 1) / (tex.image.height || 1);
      var H = 3.0, W = H * ar;               /* 高度固定 3 单位 */
      var D = Math.max(0.22, W * CONFIG.boxDepth); /* 厚度：参考视频盒子厚度明显 */
      /* 水润质感：低粗糙度产生高光反射，低金属度保持通透（对齐参考视频） */
      var front = new T.MeshStandardMaterial({ map: tex, roughness: 0.28, metalness: 0.02, envMapIntensity: 1.1 });
      var side = new T.MeshStandardMaterial({ color: 0xf0f4fa, roughness: 0.35, metalness: 0.02, envMapIntensity: 0.8 });
      var back = new T.MeshStandardMaterial({ color: 0xe6ecf5, roughness: 0.4, metalness: 0.02, envMapIntensity: 0.6 });
      var geo = new T.BoxGeometry(W, H, D);
      /* 材质顺序: +x, -x, +y, -y, +z(正面), -z */
      var mesh = new T.Mesh(geo, [side, side, side, side, front, back]);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.position.y = H / 2 + 0.04;
      w.add(mesh);
      loaded = mesh;
      fitCamera(W, H);
      $("#p3Empty") && ($("#p3Empty").style.display = "none");
      log("产品图已转为 3D 盒子（水润质感 · 可旋转看侧面）", "ok");
    }, undefined, function () { log("图片纹理加载失败", "err"); });
    state.imgData = dataURL;
  }

  /* ================= glTF / GLB 模型加载 ================= */
  function buildGltf(arrayBuffer) {
    const epoch=mountEpoch,engine=Eng;
    if (!Eng || !GLTF_MOD || !GLTF_MOD.GLTFLoader) {
      state.gltfData = arrayBuffer;
      log("GLTFLoader 未就绪（可能网络受限）。可改用「上传产品图」的图片 3D 模式，效果接近视频里的展示", "err");
      return;
    }
    var T = Eng.THREE, w = Eng.world;
    clearWorld();
    const assetVersion=assetEpoch;var loader = new GLTF_MOD.GLTFLoader();
    try {
      loader.parse(arrayBuffer, "", function (gltf) {
        if (destroyed||epoch!==mountEpoch||engine!==Eng||assetVersion!==assetEpoch) return;
        showCanvas();
        var root = gltf.scene || (gltf.scenes && gltf.scenes[0]);
        if (!root) { log("模型内容为空", "err"); return; }
        /* 统一材质参数 */
        root.traverse(function (o) {
          if (o.isMesh) {
            o.castShadow = true; o.receiveShadow = true;
            if (o.material) {
              var ms = Array.isArray(o.material) ? o.material : [o.material];
              ms.forEach(function (m) {
                if (m.isMeshStandardMaterial) {
                  m.roughness = state.roughness; m.metalness = state.metalness;
                  m.envMapIntensity = 0.8;
                }
              });
            }
          }
        });
        /* 居中 + 落地 + 归一化尺寸 */
        var box = new T.Box3().setFromObject(root);
        var size = new T.Vector3(); box.getSize(size);
        var center = new T.Vector3(); box.getCenter(center);
        var maxDim = Math.max(size.x, size.y, size.z) || 1;
        var scale = 3.0 / maxDim;
        root.scale.setScalar(scale);
        root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        w.add(root);
        loaded = root;
        fitCamera(size.x * scale, size.y * scale);
        $("#p3Empty") && ($("#p3Empty").style.display = "none");
        log("glTF 模型已加载（三角面 " + countTris(root) + "）", "ok");
      }, function (err) { log("模型解析失败：" + (err && err.message || err), "err"); });
    } catch (e) { log("模型加载异常：" + e.message, "err"); }
  }
  function countTris(root) {
    var n = 0;
    root.traverse(function (o) { if (o.isMesh && o.geometry && o.geometry.index) n += o.geometry.index.count / 3; else if (o.isMesh && o.geometry && o.geometry.attributes.position) n += o.geometry.attributes.position.count / 3; });
    return Math.round(n);
  }

  function clearWorld() {
    assetEpoch++;
    if (!Eng) return;
    var w = Eng.world;
    while (w.children.length) {
      var c = w.children[0]; w.remove(c);
      if (c.geometry) c.geometry.dispose();
      if (c.material) { (Array.isArray(c.material) ? c.material : [c.material]).forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); }); }
    }
    loaded = null;
  }

  function fitCamera(wid, hei) {
    if (!Eng) return;
    var T = Eng.THREE;
    /* 对齐参考视频：产品在画面中约占60%高度，居中偏上，留出底部空间给投影
       系数 2.3 比原 1.7 更大 → 相机更远 → 模型显示更小（截图3「显示太大」修复） */
    var h = Math.max(wid, hei) * 2.3 + 1.2;
    Eng.camera.position.set(0, hei * 0.6 + 0.7, h);
    Eng.camera.lookAt(0, hei * 0.5, 0);
    Eng._baseDist = h;  /* 记录基础距离，供 depthPop 推拉 */
    Eng._baseTargetY = hei * 0.5;
  }

  /* ================= 渲染循环 ================= */
  function loop(now) {
    if (destroyed) return;
    rafId = requestAnimationFrame(loop);
    if(recording)return;
    var dt = (now - lastT) / 1000; lastT = now;
    if (state.autoRotate && !state.dragging) {
      /* 角度调制速度：正面(0°)慢、背面(π)快 → 正面驻留更久（产品展示常用手法），
         连续无跳变（不基于时间重置周期，避免拖动/调速导致角度突变） */
      var ang = state.rotY % (Math.PI * 2);
      var speedFactor = 0.6 + 0.4 * (1 - Math.cos(ang)); /* 0.6(正面) ~ 1.0(背面) */
      state.rotY += dt * state.rotSpeed * 0.9 * speedFactor;
    }
    if (Eng && loaded) {
      Eng.world.rotation.y = state.rotY + state.dragX;
      Eng.world.rotation.x = state.dragY;
      /* 3D 跃出屏幕效果：相机随旋转做推拉（dolly）+ 世界呼吸缩放，营造沉浸式立体感 */
      if (state.depthPop && Eng._baseDist) {
        /* 产品正面朝向相机时（rotY≈0,2π）相机推近+放大（dolly in → 跃出屏幕）；背面时拉远 */
        var ang = ((state.rotY + state.dragX) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        var front = Math.cos(ang); /* 1=正对, -1=背对 */
        var dolly = Eng._baseDist * 0.06 * front; /* 约 6% 基础距离的推拉 */
        Eng.camera.position.z = Eng._baseDist + dolly;
        Eng.camera.lookAt(0, Eng._baseTargetY || 0, 0);
        /* 世界呼吸缩放：正面时放大 4%，强化"跃出屏幕"深度感 */
        var pop = 1 + 0.04 * front;
        Eng.world.scale.set(pop, pop, pop);
      } else if (Eng) {
        Eng.world.scale.set(1, 1, 1);
      }
      Eng.renderer.render(Eng.scene, Eng.camera);
    } else if (state.fallbackCss) {
      /* CSS 3D 降级：用 transform 模拟旋转 */
      var im = $("#p3FbImg");
      if (im && im.style.display !== "none") {
        im.style.transform = "rotateY(" + ((state.rotY * 180 / Math.PI) % 360).toFixed(1) + "deg) rotateX(" + (state.dragY * 40).toFixed(1) + "deg)";
      }
    }
  }

  function showFallbackImg(dataURL) {
    state.fallbackCss = true;
    var cv = $("#p3Canvas"); if (cv) cv.style.display = "none";
    var fb = $("#p3Fallback"); if (fb) fb.style.display = "flex";
    var im = $("#p3FbImg"); if (im) { im.src = dataURL; im.style.display = "block"; }
    $("#p3Empty") && ($("#p3Empty").style.display = "none");
  }
  /* 恢复 WebGL 画布显示（引擎恢复可用时） */
  function showCanvas() {
    var cv = $("#p3Canvas"); if (cv) cv.style.display = "block";
    var fb = $("#p3Fallback"); if (fb) fb.style.display = "none";
  }

  /* ================= 画幅比例 ================= */
  function applyRatio(ratioId){
    var r = null;
    for(var i=0;i<CONFIG.ratios.length;i++){ if(CONFIG.ratios[i].id===ratioId){ r=CONFIG.ratios[i]; break; } }
    if(!r) r = CONFIG.ratios[2] || CONFIG.ratios[0];
    state.ratio = r.id;
    var wrap = $("#p3StageWrap");
    if(wrap){ wrap.style.aspectRatio = r.aspect; wrap.style.width = r.width; }
    if(hostEl){ hostEl.querySelectorAll(".p3ratio").forEach(function(b){ b.classList.toggle("on", b.dataset.r === r.id); }); }
    requestAnimationFrame(function(){ resizeRenderer(); });
  }
  function resizeRenderer(){
    if(!Eng) return;
    var cv = $("#p3Canvas"); if(!cv) return;
    var w = cv.clientWidth || 500, h = cv.clientHeight || 500;
    Eng.renderer.setSize(w, h, false);
    Eng.camera.aspect = w / h;
    Eng.camera.updateProjectionMatrix();
  }

  /* ================= 交互 ================= */
  function bindUI() {
    const epoch=mountEpoch;
    /* 画幅比例切换 */
    if(hostEl){ hostEl.querySelectorAll(".p3ratio").forEach(function(b){ b.onclick=function(){ applyRatio(b.dataset.r); }; }); }
    /* 背景预设 */
    var pv = $("#p3Presets");
    if (pv) {
      pv.textContent = "";
      CONFIG.bgPresets.forEach(function (p, i) {
        var b = document.createElement("button");
        b.type = "button";
        b.style.cssText = "height:40px;border-radius:8px;border:1px solid rgba(255,255,255,.12);cursor:pointer;padding:0;background:linear-gradient(180deg," + p.top + "," + p.bottom + ")";
        b.title = p.name;
        b.onclick = function () { applyBg(i); };
        pv.appendChild(b);
      });
    }

    /* 上传 */
    $("#p3UpGltf").onclick = function () {
      var fi = document.createElement("input");
      fi.type = "file"; fi.accept = ".gltf,.glb,model/gltf-binary,model/gltf+json";
      fi.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        if (/\.gltf$/i.test(f.name)) { log("请上传 .glb（单文件）；.gltf 需外部贴图，浏览器内不便使用", "err"); return; }
        if (f.size > 60 * 1024 * 1024) { log("模型不能超过 60MB", "err"); return; }
        var fr = new FileReader();
        fr.onload = function () {
          if(destroyed||epoch!==mountEpoch)return;
          state.mode = "gltf"; syncModeUI();
          if (!Eng) { ensureEngine(function (ok) { if (ok) { setupScene(); buildGltf(fr.result); } else log("3D 引擎不可用，无法加载模型", "err"); }); }
          else buildGltf(fr.result);
          log("已选择模型：" + f.name);
        };
        fr.readAsArrayBuffer(f);
      };
      fi.click();
    };
    $("#p3UpImg").onclick = function () {
      var fi = document.createElement("input");
      fi.type = "file"; fi.accept = "image/*";
      fi.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        if (!/^image\//.test(f.type)) { log("请选择图片", "err"); return; }
        if (f.size > 12 * 1024 * 1024) { log("图片不能超过 12MB", "err"); return; }
        var fr = new FileReader();
        fr.onload = function () {
          if(destroyed||epoch!==mountEpoch)return;
          state.mode = "image"; syncModeUI();
          state.imgData = fr.result;
          if (!Eng) { ensureEngine(function (ok) { if (ok) { setupScene(); buildImageBox(fr.result); } else showFallbackImg(fr.result); }); }
          else buildImageBox(fr.result);
          log("已加载产品图：" + f.name);
        };
        fr.readAsDataURL(f);
      };
      fi.click();
    };

    /* 导出 */
    $("#p3Png").onclick = exportPng;
    $("#p3Webm").onclick = exportWebm;
    var t2v = $("#p3ToVideo"); if (t2v) t2v.onclick = sendToVideoStudio;
    var ai25 = $("#p3Ai2_5D"); if (ai25) ai25.onclick = aiImageTo2_5D;
    var ai3d = $("#p3Ai3D"); if (ai3d) ai3d.onclick = aiImageToModel;
    var demo = $("#p3Demo"); if (demo) demo.onclick = buildWhiteBox;
    var clr = $("#p3Clear"); if (clr) clr.onclick = clearAll;

    /* 滑块 */
    $("#p3Light").oninput = function (e) {
      state.lightI = +e.target.value;
      if (Eng) {
        var L = Eng.lights;
        L.hemi.intensity = 0.85 * state.lightI;
        L.key.intensity = 1.5 * state.lightI;
        L.fill.intensity = 0.55 * state.lightI;
        L.rim.intensity = 0.7 * state.lightI;
      }
    };
    $("#p3Metal").oninput = function (e) { state.metalness = +e.target.value; applyMaterial(); };
    $("#p3Rough").oninput = function (e) { state.roughness = +e.target.value; applyMaterial(); };
    $("#p3Speed").oninput = function (e) { state.rotSpeed = +e.target.value; };
    /* 光斑 / 大字 */
    var sp = $("#p3Spots"); if (sp) { sp.oninput = function (e) { applySpots(+e.target.value); }; applySpots(+sp.value); }
    var bt = $("#p3BigTxt"); if (bt) { bt.oninput = function (e) { applyBigText(e.target.value); }; }

    /* 模式切换 */
    $("#p3Mode").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var m = b.getAttribute("data-m");
      if (m === "gltf" && !state.gltfData) { log("还没有上传 glTF 模型", "err"); return; }
      if (m === "image" && !state.imgData) { log("还没有上传产品图", "err"); return; }
      state.mode = m; syncModeUI();
      if (m === "image" && state.imgData) buildImageBox(state.imgData);
      if (m === "gltf" && state.gltfData) buildGltf(state.gltfData);
    });
    syncModeUI();

    /* 自动旋转 / 阴影 / 3D跃出屏幕 开关 */
    $("#p3AutoRot").onclick = function () {
      state.autoRotate = !state.autoRotate;
      this.textContent = "⟳ 自动旋转：" + (state.autoRotate ? "开" : "关");
    };
    $("#p3Shadow").onclick = function () {
      state.shadow = !state.shadow;
      this.textContent = "🌑 阴影：" + (state.shadow ? "开" : "关");
      if (Eng) { Eng.ground.visible = state.shadow; if (Eng.contact) Eng.contact.visible = state.shadow; }
    };
    var dp = $("#p3DepthPop");
    if (dp) dp.onclick = function () {
      state.depthPop = !state.depthPop;
      this.textContent = "🎬 3D跃出屏幕：" + (state.depthPop ? "开" : "关");
    };

    /* 拖拽旋转 */
    var wrap = $("#p3StageWrap");
    if (wrap) {
      var dragging = false, sx = 0, sy = 0, bx = 0, by = 0;
      wrap.addEventListener("pointerdown", function (e) {
        dragging = true; state.dragging = true;
        sx = e.clientX; sy = e.clientY; bx = state.dragX; by = state.dragY;
        wrap.style.cursor = "grabbing";
        if (wrap.setPointerCapture) try { wrap.setPointerCapture(e.pointerId); } catch (_) {}
      });
      wrap.addEventListener("pointermove", function (e) {
        if (!dragging) return;
        state.dragX = bx + (e.clientX - sx) * 0.01;
        state.dragY = by + (e.clientY - sy) * 0.006;
      });
      wrap.addEventListener("pointerup", function () { dragging = false; state.dragging = false; wrap.style.cursor = "grab"; });
      wrap.addEventListener("pointercancel", function () { dragging = false; state.dragging = false; });
      wrap.addEventListener("wheel", function (e) {
        if (!Eng) return;
        e.preventDefault();
        var c = Eng.camera;
        var dir = new Eng.THREE.Vector3(); c.getWorldDirection(dir);
        c.position.addScaledVector(dir, e.deltaY * 0.0035);
      }, { passive: false });
    }

    window.addEventListener("resize", onWinResize);
  }
  function onWinResize() { if (hostEl && Eng) resize3D(); }

  function syncModeUI() {
    hostEl.querySelectorAll("#p3Mode button").forEach(function (b) {
      b.classList.toggle("on", b.getAttribute("data-m") === state.mode);
    });
  }
  function applyBg(i) {
    state.bg = i;
    var p = CONFIG.bgPresets[i];
    if (Eng) Eng.scene.background = new Eng.THREE.Color(p.top);
    var wrap = $("#p3StageWrap");
    if (wrap) wrap.style.background = "linear-gradient(180deg," + p.top + "," + p.bottom + ")";
    log("背景：" + p.name);
  }
  function applyMaterial() {
    if (!Eng || !loaded) return;
    loaded.traverse ? loaded.traverse(function (o) {
      if (o.isMesh && o.material) {
        var ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach(function (m) { if (m.isMeshStandardMaterial) { m.roughness = state.roughness; m.metalness = state.metalness; } });
      }
    }) : null;
    if (loaded.isMesh && loaded.material) {
      (Array.isArray(loaded.material) ? loaded.material : [loaded.material]).forEach(function (m) {
        if (m.isMeshStandardMaterial) { m.roughness = state.roughness; m.metalness = state.metalness; }
      });
    }
  }

  /* ============================================================================
   * ⚠️ 预留接口：AI 3D 处理（图片/视频 → 3D 效果）
   * ----------------------------------------------------------------------------
   * .glb 说明：glTF 的二进制打包格式（单文件，含模型+材质+骨骼动画），
   *   必须由 3D 软件/建模/AI 生 3D 工具产出，普通用户没有。
   * 因此普通用户只能上传图片 → 需要 AI 补足"真 3D"：
   *
   *   方案 A（推荐·效果最稳）：单图 → 深度图 → 2.5D 视差分层
   *     - 调 AI 深度估计模型（MiDaS / Depth-Anything / Depth Pro）
   *     - 按深度把图切成 3~6 层 → 每层独立位移 → 视差/伪 3D 效果
   *     - 成本极低（一张图一次推理），画布内已有 parallax-studio 可承接分层结果
   *
   *   方案 B（最接近视频效果）：单图 → AI 生成 3D 模型（Image-to-3D）
   *     - 可接服务：Tripo3D / Meshy / Rodin(Hyper3D) / TripoSR(开源自托管)
   *     - 输入 1 张图 → 输出 .glb → 直接喂给本模块渲染
   *     - 成本较高（按次计费），但产出是真 3D，可 360° 旋转
   *
   *   方案 C（视频 → 3D）：单视频 → 多视角重建（NeRF / Gaussian Splatting）
   *     - 需上传多角度素材，或直接接 Tripo/Meshy 的视频转 3D
   *
   * 调用约定（恢复实现时只需填充 window.AI3D 的两个方法）：
   *   window.AI3D = {
   *     async imageToDepth(imageDataURL) -> depthDataURL      // 方案A：返回灰度深度图
   *     async imageToModel(imageDataURL) -> glbArrayBuffer    // 方案B：返回 .glb 二进制
   *     async videoToModel(videoBlob) -> glbArrayBuffer       // 方案C
   *   }
   * 任一方法不存在 → UI 自动显示"未接入 AI 服务"提示，不报错。
   * ============================================================================ */
  function hasAI3D() { return !!(window.AI3D && (window.AI3D.imageToDepth || window.AI3D.imageToModel)); }

  /* 方案A：图片 → 深度分层 → 视差（AI 优先，无 AI 时用本地估算，保证始终可用） */
  function aiImageTo2_5D() {
    if (!state.imgData) { log("请先上传产品图", "err"); return; }
    if (window.AI3D && window.AI3D.imageToDepth) {
      log("正在调用 AI 深度估计…");
      Promise.resolve(window.AI3D.imageToDepth(state.imgData)).then(function (depthURL) {
        if (!depthURL) { log("深度图返回为空，改用本地估算", "err"); runLocal25D(); return; }
        buildLayered2_5D(state.imgData, depthURL);
        log("已生成 AI 2.5D 视差分层", "ok");
      }).catch(function (e) { log("AI 深度失败（" + e.message + "），改用本地估算", "err"); runLocal25D(); });
      return;
    }
    log("未接入 AI 深度服务，使用本地估算（亮度+中心加权，适合主体居中的商品图）");
    runLocal25D();
  }

  /* 本地估算路径（无需联网/AI） */
  function runLocal25D() {
    var im = new Image();
    im.onload = function () {
      var W = Math.min(900, im.width), H = Math.round(W * im.height / im.width);
      var t0 = performance.now();
      var depthURL = localEstimateDepth(im, W, H);
      buildLayered2_5D(state.imgData, depthURL);
      log("本地 2.5D 分层完成（耗时 " + Math.round(performance.now() - t0) + "ms）", "ok");
    };
    im.onerror = function () { log("图片加载失败", "err"); };
    im.src = state.imgData;
  }

  /* 用原图 + 深度图生成 2.5D 分层（前景/中景/背景按深度切分） */
  function buildLayered2_5D(colorURL, depthURL) {
    var T = THREE_MOD; if (!T || !Eng) { log("3D 引擎未就绪", "err"); return; }
    clearWorld();
    var depthTex = new T.TextureLoader(), colorTex = new T.TextureLoader();
    Promise.all([
      new Promise(function (r) { colorTex.load(colorURL, r); }),
      new Promise(function (r) { depthTex.load(depthURL, r); })
    ]).then(function (arr) {
      if (destroyed) return;
      var img = arr[0].image, dep = arr[1].image;
      var W = 3.2, H = W * (img.height / img.width);
      /* 3 层：远(0-0.35) / 中(0.35-0.7) / 近(0.7-1) */
      var bands = [[0, 0.35], [0.35, 0.7], [0.7, 1]];
      var zs = [-0.18, 0, 0.22];
      bands.forEach(function (band, i) {
        /* 用 canvas 按深度区间抠出该层（简单阈值+羽化） */
        var cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
        var c = cv.getContext("2d");
        c.drawImage(img, 0, 0);
        var dd = document.createElement("canvas"); dd.width = dep.width; dd.height = dep.height;
        dd.getContext("2d").drawImage(dep, 0, 0);
        var dpx = dd.getContext("2d").getImageData(0, 0, dd.width, dd.height).data;
        var out = c.getImageData(0, 0, cv.width, cv.height);
        var od = out.data;
        for (var y = 0; y < cv.height; y++) {
          for (var x = 0; x < cv.width; x++) {
            var idx = (y * cv.width + x) * 4;
            var sx = Math.floor(x * dd.width / cv.width), sy = Math.floor(y * dd.height / cv.height);
            var dv = dpx[(sy * dd.width + sx) * 4] / 255; /* 灰度=深度 */
            var inside = dv >= band[0] && dv < (i === 2 ? 1.01 : band[1]);
            if (!inside) od[idx + 3] = 0; /* 不在该层 → 透明 */
          }
        }
        c.putImageData(out, 0, 0);
        var layerTex = new T.CanvasTexture(cv);
        layerTex.colorSpace = T.SRGBColorSpace;
        var mesh = new T.Mesh(
          new T.PlaneGeometry(W, H),
          new T.MeshStandardMaterial({ map: layerTex, transparent: true, roughness: state.roughness, metalness: state.metalness })
        );
        mesh.position.set(0, H / 2 + 0.04, zs[i]);
        mesh.castShadow = i === 2; mesh.receiveShadow = true;
        Eng.world.add(mesh);
      });
      loaded = Eng.world;
      fitCamera(W, H);
      $("#p3Empty") && ($("#p3Empty").style.display = "none");
      log("2.5D 三层已就绪（拖拽可看立体视差）", "ok");
    }).catch(function (e) { log("分层生成失败：" + e.message, "err"); });
  }

  /* 方案B：图片 → AI 生成 .glb 模型 → 直接加载 */
  function aiImageToModel() {
    if (!state.imgData) { log("请先上传产品图", "err"); return; }
    if (!window.AI3D || !window.AI3D.imageToModel) {
      log("AI 图生 3D 服务未接入。可在 window.AI3D.imageToModel 挂接 Tripo/Meshy/Rodin 后启用", "err");
      return;
    }
    log("正在调用 AI 生成 3D 模型…（可能需要数十秒）");
    Promise.resolve(window.AI3D.imageToModel(state.imgData)).then(function (buf) {
      if (!buf) { log("模型返回为空", "err"); return; }
      state.gltfData = buf; state.mode = "gltf"; syncModeUI();
      if (!Eng) { ensureEngine(function (ok) { if (ok) { setupScene(); buildGltf(buf); } }); }
      else buildGltf(buf);
      log("AI 生成的 3D 模型已加载，可 360° 拖动查看", "ok");
    }).catch(function (e) { log("图生 3D 失败：" + e.message, "err"); });
  }


  /* ================= 清空（移除当前模型/图片，恢复空场景） ================= */
  function clearAll() {
    clearWorld();
    state.imgData = null; state.gltfData = null;
    state.rotY = 0; state.dragX = 0; state.dragY = 0;
    var emp = $("#p3Empty"); if (emp) emp.style.display = "flex";
    var fb = $("#p3Fallback"); if (fb) fb.style.display = "none";
    var bt = $("#p3BigTxt"); if (bt) bt.value = "";
    var bigt = $("#p3BigText"); if (bigt) bigt.textContent = "";
    log("已清空当前 3D 内容", "ok");
  }

  /* ================= 白膜示例（程序化生成长方体，无需上传文件） =================
     对齐参考视频：水润光泽质感、低金属度、低粗糙度、透明感、边缘高光 */
  function buildWhiteBox() {
    if (!Eng) {
      ensureEngine(function (ok) { if (ok) { setupScene(); buildWhiteBox(); } else log("3D 引擎不可用", "err"); });
      return;
    }
    var T = Eng.THREE, w = Eng.world;
    clearWorld();
    var W = 1.6, H = 2.6, D = 0.9;   /* 长方体：宽 高 厚 */
    /* 水润质感：低粗糙度产生高光反射，低金属度保持通透 */
    var mat = new T.MeshStandardMaterial({
      color: 0xf5f8fc, roughness: 0.3, metalness: 0.02,
      transparent: true, opacity: 0.92,
      envMapIntensity: 1.2,
      flatShading: false
    });
    var mesh = new T.Mesh(new T.BoxGeometry(W, H, D), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.position.y = H / 2 + 0.04;
    /* 边缘高光线：水润质感的关键（对齐参考视频盒子边缘的柔光） */
    var edges = new T.LineSegments(
      new T.EdgesGeometry(mesh.geometry),
      new T.LineBasicMaterial({ color: 0xbdd4f0, transparent: true, opacity: 0.7 })
    );
    mesh.add(edges);
    w.add(mesh);
    loaded = mesh;
    fitCamera(W, H);
    $("#p3Empty") && ($("#p3Empty").style.display = "none");
    showCanvas();
    state.mode = "image"; syncModeUI();
    log("已载入长方体白膜示例（水润质感 · 1.6 × 2.6 × 0.9）", "ok");
  }

  /* ================= 本地 2.5D：无需外部 AI 的深度伪分层 =================
     原理：用亮度 + 边缘梯度估算"假深度"（越亮/越靠中心 → 越近），把图切成 3 层
     分别放到不同 z 位置。虽不是真实深度，但旋转/拖拽时能看到明显立体视差，
     适合商品图（主体通常居中且明亮）。外部 AI 深度可用时优先走 AI。 */
  function localEstimateDepth(img, W, H) {
    var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    var c = cv.getContext("2d"); c.drawImage(img, 0, 0, W, H);
    var d = c.getImageData(0, 0, W, H).data;
    var out = document.createElement("canvas"); out.width = W; out.height = H;
    var oc = out.getContext("2d"); var od = oc.createImageData(W, H);
    for (var y = 0; y < H; y++) {
      for (var x = 0; x < W; x++) {
        var i = (y * W + x) * 4;
        var lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
        /* 中心权重（主体常在中心） */
        var cx = (x / W - 0.5) * 2, cy = (y / H - 0.5) * 2;
        var centerW = 1 - Math.min(1, Math.sqrt(cx * cx + cy * cy) / 1.15);
        /* 亮度越亮 + 越居中 → 深度越"近"(值大) */
        var depth = Math.max(0, Math.min(1, lum * 0.55 + centerW * 0.75));
        var g = Math.round(depth * 255);
        var j = i;
        od.data[j] = g; od.data[j + 1] = g; od.data[j + 2] = g; od.data[j + 3] = 255;
      }
    }
    oc.putImageData(od, 0, 0);
    return out.toDataURL("image/png");
  }


  function applySpots(n) {
    var box = $("#p3SpotLayer"); if (!box) return;
    box.textContent = "";
    for (var i = 0; i < n; i++) {
      var d = document.createElement("div");
      /* 水润光斑：大小、透明度、模糊度随机，营造柔和水感（对齐参考视频） */
      var size = 18 + Math.random() * 70;
      var isTop = Math.random() > 0.6; /* 60% 光斑偏上部（顶部柔光） */
      d.style.cssText = "position:absolute;width:" + size + "px;height:" + size + "px;border-radius:50%;left:" + (Math.random() * 100) +
        "%;top:" + (isTop ? Math.random() * 45 : 30 + Math.random() * 65) + "%;" +
        "background:radial-gradient(circle,rgba(255,255,255,.55),rgba(255,240,250,.25) 55%,transparent 72%);" +
        "filter:blur(" + (size / 5) + "px);opacity:.75;mix-blend-mode:screen";
      box.appendChild(d);
    }
  }
  function applyBigText(txt) {
    var t = $("#p3BigText"); if (!t) return;
    t.textContent = txt || "";
    t.style.fontSize = "clamp(90px,42%,300px)";
    t.style.left = "72%"; t.style.top = "30%";
    t.style.display = txt ? "block" : "none";
  }

  /* ================= 转入视频合成发布 ================= */
  function sendToVideoStudio(){return recordProduct(true);}
  async function recordProduct(toVideo){
    if(recording)return;if(!Eng||!loaded){log('请先上传素材或加载白模示例','err');return;}
    const ctx=Eng,host=hostEl,epoch=mountEpoch,saved={auto:state.autoRotate,speed:state.rotSpeed,y:state.rotY,dx:state.dragX,dy:state.dragY};
    let cancel=host.querySelector('#p3CancelRecord');if(!cancel){cancel=document.createElement('button');cancel.id='p3CancelRecord';cancel.className='p3b';cancel.textContent='取消录制';host.querySelector('.p3-actions').append(cancel);}cancel.hidden=false;recording=true;recordAbort=new AbortController();cancel.onclick=()=>recordAbort?.abort();const unlock=ZYMediaExport.lockUI(host,'p3CancelRecord');let result;
    try{log('正在本地录制完整一周旋转，请保持页面可见');result=await ZYMediaExport.record({canvas:ctx.renderer.domElement,duration:4,signal:recordAbort.signal,renderAt:t=>{ctx.world.rotation.y=t/4*Math.PI*2;ctx.world.rotation.x=saved.dy;ctx.renderer.render(ctx.scene,ctx.camera);}});window.ZYExtLedger?.recordMaterials('product.video',[{name:'render',source:result.blob}],{duration:4});}
    catch(e){if(epoch===mountEpoch)log(e.message,'err');return;}
    finally{unlock();cancel.hidden=true;if(epoch===mountEpoch){recording=false;recordAbort=null;state.autoRotate=saved.auto;state.rotSpeed=saved.speed;state.rotY=saved.y;state.dragX=saved.dx;state.dragY=saved.dy;lastT=performance.now();}}
    if(toVideo){ZYExtPages.open('videoStudio');if(window.ZYExtVideoImport)await ZYExtVideoImport(result.blob,'3D产品展示.'+result.extension);}
    else{ZYMediaExport.download(result.blob,'3D产品展示.'+result.extension);log('已导出完整一周的 3D 视频','ok');}
  }

  /* ================= 导出 ================= */
  function exportPng() {
    if (Eng && loaded) {
      Eng.renderer.render(Eng.scene, Eng.camera);
      try {
        var a = document.createElement("a");
        a.download = "product3d-" + Date.now() + ".png";
        a.href = Eng.renderer.domElement.toDataURL("image/png"); a.click();
        log("已导出 3D 静帧 PNG", "ok");
      } catch (e) { log("导出失败：" + e.message, "err"); }
      return;
    }
    log("暂无 3D 内容可导出（请先上传素材）", "err");
  }

  function exportWebm(){return recordProduct(false);}

  /* ================= 卸载 ================= */
  function unmount() {
    mountEpoch++;recordAbort?.abort();recording=false;
    destroyed = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener("resize", onWinResize);
    if (Eng) {
      try { clearWorld(); Eng.renderer.dispose(); } catch (_) {}
      Eng = null;
    }
    loaded = null;
    state.imgData = null; state.gltfData = null; state.fallbackCss = false;
    if (hostEl) hostEl.innerHTML = "";
    hostEl = null;
  }

  /* ================= 对外导入接口（跨模块桥接） =================
   * 供 ComfyUI 等模块把图导入 3D 产品台。因为 mount 每次重渲染，所以用
   * 一个稳定的导出函数（IIFE 内、register 后挂），不依赖 mount 的 DOM。 */
  window.ZYProduct3D={snapshot:()=>({ready:!!Eng,loaded:!!loaded,recording})};
  window.ZYExtProductImport = function (dataURL, name) {
    if (!dataURL) { log("导入数据为空", "err"); return false; }
    try {
      state.mode = "image"; syncModeUI();
      state.imgData = dataURL;
      if (!Eng) { ensureEngine(function (ok) { if (ok) { setupScene(); buildImageBox(dataURL); } else showFallbackImg(dataURL); }); }
      else buildImageBox(dataURL);
      log("已导入产品图：" + (name || "外部导入"), "ok");
      return true;
    } catch (e) { log("产品台导入失败：" + e.message, "err"); return false; }
  };
})();
