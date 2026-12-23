/* ============================================================================
 * 3D 动态壁纸 · 画布「3D 动态壁纸」模块
 * ----------------------------------------------------------------------------
 * 定位：借鉴 GitHub 开源项目移植的 Three.js 3D 动态壁纸引擎。
 *       - 星空粒子场（参考 amponce/cosmos-wallpaper，MIT）
 *       - 禅意粒子流体（参考 ycsy520/flux-of-origin，MIT）
 * ── 许可声明（MIT 合规）──
 * 本模块为【学习设计思路后的自创实现】。粒子 shader 与 GPGPU 思路参考自
 * amponce/cosmos-wallpaper 与 ycsy520/flux-of-origin（均为 MIT）；
 * 若直接复用其源码片段，须保留原作者版权声明与 MIT 许可全文。
 * 参考：github.com/amponce/cosmos-wallpaper、github.com/ycsy520/flux-of-origin (MIT)
 * ──────────────────────────
 * 能力：
 *   1) 星空粒子：球面坐标分布 + 哈佛光谱配色 + 自定义发光 shader + 自转 + 鼠标拖拽
 *   2) 禅意粒子：Curl Noise / 引力 / 湍流 / 风场 5 主题粒子流体 + 鼠标斥力
 *   3) 运行时控制：场景切换、主题切换、粒子数、暂停/恢复、全屏预览
 *
 * 技术要点：
 *   - Three.js 通过 CDN 按需加载（首次切换到本模块才拉取，不拖慢画布首屏）
 *   - 粒子统一用自定义点精灵 shader（圆形柔和发光 + AdditiveBlending）
 *   - 星空单次 draw call（一个 BufferGeometry 承载全部粒子）
 *   - 禅意粒子 CPU 更新 position buffer（约 6000 粒子，视觉足够且可维护）
 *   - unmount 时完整释放（renderer.dispose + geometry.dispose + 取消 RAF）
 *
 * 边界：本模块为可视化展示，不涉及合规/法律内容。
 * ============================================================================ */
(function () {
  "use strict";

  if (!window.ZYExt || typeof ZYExt.register !== "function") {
    console.warn("[3D动态壁纸] ZYExt 契约层未就绪，跳过注册");
    return;
  }

  /* ================= Three.js 按需加载（本地优先，CDN 兜底） ================= */
  var THREE = null;
  var THREE_SOURCES = [
    "resources/vendor/three.min.js",
    "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js"
  ];
  var loadPromise = null;

  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = (/^https?:/i.test(url)) ? url : new URL(url, document.baseURI).href;
      s.async = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error("加载失败：" + url)); };
      document.head.appendChild(s);
    });
  }

  function loadThree() {
    if (THREE || (window.THREE && window.THREE.Scene)) { THREE = window.THREE; return Promise.resolve(THREE); }
    if (loadPromise) return loadPromise;
    loadPromise = (function () {
      var i = 0;
      function next() {
        if (i >= THREE_SOURCES.length) return Promise.reject(new Error("Three.js 所有来源均不可用"));
        var u = THREE_SOURCES[i++];
        return loadScript(u).then(function () {
          if (!window.THREE || !window.THREE.Scene) throw new Error("内容异常");
          THREE = window.THREE; return THREE;
        }).catch(function (e) {
          console.warn("[3D壁纸] 加载失败，尝试下一个：" + u, e && e.message);
          return next();
        });
      }
      return next();
    })();
    return loadPromise;
  }

  /* ================= 简易 3D Value Noise（Curl 用） ================= */
  var Noise3D = (function () {
    var perm = new Uint8Array(512);
    var p = new Uint8Array(256);
    var i, j, t;
    for (i = 0; i < 256; i++) p[i] = i;
    for (i = 255; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = p[i]; p[i] = p[j]; p[j] = t;
    }
    for (i = 0; i < 512; i++) perm[i] = p[i & 255];
    function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
    function lerp(a, b, t) { return a + (b - a) * t; }
    function grad(hash, x, y, z) {
      var h = hash & 15, u = h < 8 ? x : y, v = h < 4 ? y : (h === 12 || h === 14 ? x : z);
      return ((h & 1) ? -u : u) + ((h & 2) ? -v : v);
    }
    function noise(x, y, z) {
      var X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
      x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
      var u = fade(x), v = fade(y), w = fade(z);
      var A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z;
      var B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
      return lerp(
        lerp(lerp(grad(perm[AA], x, y, z), grad(perm[BA], x - 1, y, z), u),
             lerp(grad(perm[AB], x, y - 1, z), grad(perm[BB], x - 1, y - 1, z), u), v),
        lerp(lerp(grad(perm[AA + 1], x, y, z - 1), grad(perm[BA + 1], x - 1, y, z - 1), u),
             lerp(grad(perm[AB + 1], x, y - 1, z - 1), grad(perm[BB + 1], x - 1, y - 1, z - 1), u), v), w);
    }
    /* Curl noise：取三个噪声场旋度，返回单位化方向 */
    function curl(x, y, z, s) {
      var e = 0.1;
      var n1 = noise(x, y + e, z), n2 = noise(x, y - e, z);
      var n3 = noise(x, y, z + e), n4 = noise(x, y, z - e);
      var n5 = noise(x + e, y, z), n6 = noise(x - e, y, z);
      var cx = (n1 - n2) / (2 * e) - (n3 - n4) / (2 * e);
      var cy = (n3 - n4) / (2 * e) - (n5 - n6) / (2 * e);
      var cz = (n5 - n6) / (2 * e) - (n1 - n2) / (2 * e);
      var len = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
      return [cx / len, cy / len, cz / len];
    }
    return { noise: noise, curl: curl };
  })();

  /* ================= 共用：点精灵发光 shader ================= */
  function makeGlowMaterial(count) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: [
        "attribute float aSize;",
        "attribute vec3 aColor;",
        "varying vec3 vColor;",
        "void main(){",
        "  vColor = aColor;",
        "  vec4 mv = modelViewMatrix * vec4(position, 1.0);",
        "  gl_PointSize = aSize * (320.0 / max(-mv.z, 0.1));",
        "  gl_Position = projectionMatrix * mv;",
        "}"
      ].join("\n"),
      fragmentShader: [
        "varying vec3 vColor;",
        "void main(){",
        "  vec2 c = gl_PointCoord - 0.5;",
        "  float d = length(c);",
        "  float alpha = smoothstep(0.5, 0.0, d);",
        "  alpha = pow(alpha, 1.8);",
        "  gl_FragColor = vec4(vColor, alpha);",
        "}"
      ].join("\n")
    });
  }

  /* ================= 哈佛光谱分类配色 ================= */
  var SPECTRAL = [
    { p: 0.7600, c: [1.00, 0.48, 0.36] },  // M 红矮星
    { p: 0.1210, c: [1.00, 0.68, 0.46] },  // K 橙
    { p: 0.0760, c: [1.00, 0.90, 0.66] },  // G 黄
    { p: 0.0300, c: [1.00, 0.96, 0.86] },  // F 黄白
    { p: 0.0060, c: [0.92, 0.94, 1.00] },  // A 白
    { p: 0.0013, c: [0.68, 0.78, 1.00] },  // B 蓝白
    { p: 0.0003, c: [0.55, 0.65, 1.00] }   // O 蓝
  ];
  function spectralColor() {
    var r = Math.random(), acc = 0;
    for (var i = 0; i < SPECTRAL.length; i++) {
      acc += SPECTRAL[i].p;
      if (r <= acc) return SPECTRAL[i].c;
    }
    return SPECTRAL[0].c;
  }

  /* ================= 星空粒子场（cosmos 移植） ================= */
  function buildStarField(scene, count) {
    var group = new THREE.Group();
    var n = count || 8000;
    var pos = new Float32Array(n * 3);
    var col = new Float32Array(n * 3);
    var size = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      /* 球面坐标分布：radius = rand^0.3*500+50 */
      var radius = Math.pow(Math.random(), 0.3) * 500 + 50;
      var theta = Math.random() * Math.PI * 2;
      var phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = radius * Math.cos(phi);
      var c = spectralColor();
      /* 亮度微扰，让星星有明暗层次 */
      var lum = 0.6 + Math.random() * 0.6;
      col[i * 3] = c[0] * lum;
      col[i * 3 + 1] = c[1] * lum;
      col[i * 3 + 2] = c[2] * lum;
      size[i] = 0.6 + Math.random() * 2.2;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    var mat = makeGlowMaterial(n);
    var points = new THREE.Points(geo, mat);
    group.add(points);
    scene.add(group);
    return { group: group, points: points, geo: geo, mat: mat };
  }

  /* ================= 图片粒子场（上传图 → 3D 粒子云，自创实现） =================
     原理：把图片缩放采样，取每个像素的颜色与亮度 → 生成一个粒子；
     亮度作为 z 轴深度（亮=凸起），形成有立体层次的"点阵浮雕"，
     可拖拽 360° 旋转，形成独特的图片粒子壁纸。 */
  function buildPhotoField(scene, img) {
    var group = new THREE.Group();
    /* 采样分辨率：控制粒子总量（约 2~4 万，性能与画质平衡） */
    var MAXW = 260;
    var w = Math.min(MAXW, img.naturalWidth || img.width);
    var h = Math.round(w * (img.naturalHeight || img.height) / (img.naturalWidth || img.width));
    var cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    var c = cv.getContext("2d");
    c.drawImage(img, 0, 0, w, h);
    var data;
    try { data = c.getImageData(0, 0, w, h).data; } catch (e) {
      console.warn("[壁纸] 图片读取失败（可能是跨域）", e); return null;
    }
    var list = [];
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        var r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
        var a = data[i + 3] / 255;
        if (a < 0.12) continue;
        var lum = 0.299 * r + 0.587 * g + 0.114 * b;
        /* 跳过过暗像素，减少无效粒子 */
        if (lum < 0.045) continue;
        list.push([x, y, r, g, b, lum]);
      }
    }
    if (!list.length) return null;
    var n = list.length;
    /* 归一化到场景尺度 */
    var SCALE = 150 / Math.max(w, h);
    var pos = new Float32Array(n * 3);
    var col = new Float32Array(n * 3);
    var size = new Float32Array(n);
    var zMax = 46;   /* 深度拉伸幅度 */
    for (var k = 0; k < n; k++) {
      var it = list[k];
      pos[k * 3]     = (it[0] - w / 2) * SCALE * 1.6;
      pos[k * 3 + 1] = (h / 2 - it[1]) * SCALE * 1.6;
      /* 亮度 → 深度（凸起）；再叠一点随机，质感更自然 */
      pos[k * 3 + 2] = (it[5] - 0.5) * zMax + (Math.random() - 0.5) * 3;
      col[k * 3] = it[2]; col[k * 3 + 1] = it[3]; col[k * 3 + 2] = it[4];
      size[k] = 0.45 + it[5] * 1.5;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    var mat = makeGlowMaterial(n);
    var points = new THREE.Points(geo, mat);
    group.add(points);
    /* 轻微背景光晕，避免全黑 */
    scene.add(group);
    return { group: group, points: points, geo: geo, mat: mat };
  }

  /* ================= 禅意粒子场（flux 简化 CPU 移植） ================= */
  var FLUX_THEMES = {
    lapis:  { name: "琉璃 · 般若", color: [1.00, 0.84, 0.29], mode: "mandala" },
    abyss:  { name: "玄冥 · 归寂", color: [0.24, 0.78, 0.79], mode: "attract" },
    mist:   { name: "太虚 · 浮岚", color: [0.82, 0.85, 0.88], mode: "curl" },
    flame:  { name: "红莲 · 业火", color: [1.00, 0.44, 0.26], mode: "updraft" },
    sand:   { name: "流沙 · 岁月", color: [0.82, 0.71, 0.55], mode: "wind" }
  };

  function buildFluxField(scene, count, themeKey) {
    var n = count || 6000;
    var t = FLUX_THEMES[themeKey] || FLUX_THEMES.lapis;
    var range = 90;
    var pos = new Float32Array(n * 3);
    var col = new Float32Array(n * 3);
    var size = new Float32Array(n);
    var vel = new Float32Array(n * 3);
    for (var i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * range;
      pos[i * 3 + 1] = (Math.random() - 0.5) * range;
      pos[i * 3 + 2] = (Math.random() - 0.5) * range;
      var lum = 0.45 + Math.random() * 0.55;
      col[i * 3] = t.color[0] * lum;
      col[i * 3 + 1] = t.color[1] * lum;
      col[i * 3 + 2] = t.color[2] * lum;
      size[i] = 0.8 + Math.random() * 1.8;
      vel[i * 3] = 0; vel[i * 3 + 1] = 0; vel[i * 3 + 2] = 0;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    var mat = makeGlowMaterial(n);
    var points = new THREE.Points(geo, mat);
    var group = new THREE.Group();
    group.add(points);
    scene.add(group);

    /* 粒子力场更新（CPU，每帧） */
    function update(dt, time, mouse) {
      var p = geo.attributes.position.array;
      var mode = t.mode;
      for (var i = 0; i < n; i++) {
        var ix = i * 3;
        var x = p[ix], y = p[ix + 1], z = p[ix + 2];
        var vx = vel[ix], vy = vel[ix + 1], vz = vel[ix + 2];
        if (mode === "curl") {
          var c = Noise3D.curl(x * 0.02, y * 0.02, z * 0.02, 0.1);
          vx += c[0] * 3.5 * dt; vy += c[1] * 3.5 * dt; vz += c[2] * 3.5 * dt;
        } else if (mode === "attract") {
          var dx = -x, dy = -y, dz = -z;
          var dl = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
          vx += (dx / dl) * 8 * dt; vy += (dy / dl) * 8 * dt; vz += (dz / dl) * 8 * dt;
          vx += (Math.sin(y * 0.1 + time) ) * 0.6 * dt;
        } else if (mode === "updraft") {
          vy += 6 * dt;
          var c2 = Noise3D.curl(x * 0.015, y * 0.015, z * 0.015, 0.1);
          vx += c2[0] * 4 * dt; vz += c2[2] * 4 * dt;
          /* 顶部回流 */
          if (y > range * 0.4) vy -= 3 * dt;
          if (y < -range * 0.4) vy += 3 * dt;
        } else if (mode === "wind") {
          vx += 7 * dt;
          /* 沙丘地形：高度场排斥 */
          var h = Math.sin(x * 0.06) * 8 + Math.sin(x * 0.11 + 1.3) * 5;
          if (y < h) vy += (h - y) * 0.5 * dt;
          var c3 = Noise3D.curl(x * 0.01, y * 0.01, z * 0.01, 0.1);
          vz += c3[2] * 2 * dt;
        } else { /* mandala */
          var c4 = Noise3D.curl(x * 0.02, y * 0.02, z * 0.02, 0.1);
          vx += c4[0] * 2.5 * dt; vy += c4[1] * 2.5 * dt; vz += c4[2] * 2.5 * dt;
          vx += Math.sin(y * 0.15 + time) * 0.8 * dt;
          vy += Math.sin(x * 0.15 + time) * 0.8 * dt;
        }
        /* 鼠标斥力 */
        if (mouse && mouse.active) {
          var mx = mouse.x - x, my = mouse.y - y, mz = mouse.z - z;
          var md = Math.sqrt(mx * mx + my * my + mz * mz);
          if (md < 20 && md > 0.1) {
            var f = (1 - md / 20) * 40 * dt;
            vx += (mx / md) * f; vy += (my / md) * f; vz += (mz / md) * f;
          }
        }
        /* 阻尼 + 边界回弹 */
        vx *= 0.94; vy *= 0.94; vz *= 0.94;
        x += vx; y += vy; z += vz;
        var R = range * 0.6;
        if (x > R) { x = R; vx = -Math.abs(vx) * 0.5; }
        if (x < -R) { x = -R; vx = Math.abs(vx) * 0.5; }
        if (y > R) { y = R; vy = -Math.abs(vy) * 0.5; }
        if (y < -R) { y = -R; vy = Math.abs(vy) * 0.5; }
        if (z > R) { z = R; vz = -Math.abs(vz) * 0.5; }
        if (z < -R) { z = -R; vz = Math.abs(vz) * 0.5; }
        p[ix] = x; p[ix + 1] = y; p[ix + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
    }

    return { group: group, points: points, geo: geo, mat: mat, update: update, theme: t };
  }

  /* ================= 模块挂载 ================= */
  var sceneEpoch=0,exportAbort=null;
  var _ctx = null;   // 当前运行上下文（含 renderer/scene/camera/raf 等）
  var _onResize = null;  // 窗口 resize 监听器（具名，便于移除）
  var _onMouseUp = null; // 窗口 mouseup 监听器（具名，便于移除）
  /* 画幅比例预设（主流比例）：切换后同步画布尺寸与相机 */
  var RATIOS = [
    { id: "16:9", label: "16:9", aspect: "16/9", width: "min(100%,760px)" },
    { id: "21:9", label: "21:9", aspect: "21/9", width: "min(100%,860px)" },
    { id: "4:3",  label: "4:3",  aspect: "4/3",  width: "min(100%,680px)" },
    { id: "1:1",  label: "1:1",  aspect: "1/1",  width: "min(100%,540px)" },
    { id: "3:4",  label: "3:4",  aspect: "3/4",  width: "min(100%,460px)" },
    { id: "9:16", label: "9:16", aspect: "9/16", width: "min(100%,380px)" }
  ];
  var _curRatio = "16:9";

  function disposeCtx() {
    sceneEpoch++;exportAbort?.abort();
    /* 移除窗口级监听器，防止泄漏 */
    if (_onResize) { window.removeEventListener("resize", _onResize); _onResize = null; }
    if (_onMouseUp) { window.removeEventListener("mouseup", _onMouseUp); _onMouseUp = null; }
    if (!_ctx) return;
    if (_ctx.raf) cancelAnimationFrame(_ctx.raf);
    _ctx.cosmos?.dispose();
    if (_ctx.clock) { /* clock 无资源 */ }
    try {
      if (_ctx.scene) {
        _ctx.scene.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) {
            if (Array.isArray(o.material)) o.material.forEach(function (m) { if (m.dispose) m.dispose(); });
            else if (o.material.dispose) o.material.dispose();
          }
        });
      }
      if (_ctx.renderer) _ctx.renderer.dispose();
      if (_ctx.canvas && _ctx.canvas.parentNode) _ctx.canvas.parentNode.removeChild(_ctx.canvas);
    } catch (e) { /* ignore */ }
    _ctx = null;
  }

  window.ZYWallpaper3D={getState:()=>_ctx?{ready:true,time:_ctx.time,exporting:_ctx.exporting,cosmos:_ctx.cosmos?.info()||null}:null};
  function mount(host) {
    disposeCtx();  // 清理上次

    host.innerHTML =
      '<div class="wp-wrap" style="max-width:1060px;margin:0 auto;font:14px/1.7 system-ui,-apple-system,sans-serif;color:#dfe3ea">' +
        /* 头部 */
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap;gap:10px">' +
          '<div><div style="font-size:18px;font-weight:700;color:#fff">🎨 3D 动态壁纸 <span style="font-size:11px;font-weight:400;color:#8e949f;margin-left:8px">Three.js · 星空粒子 · 禅意粒子流体</span></div>' +
          '<div style="font-size:12px;color:#8e949f;margin-top:4px">借鉴 GitHub 开源项目移植（cosmos-wallpaper / flux-of-origin，MIT）· 可作画布/漫剧动态背景</div></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button id="wpSceneCosmos" type="button" class="wp-scene-btn on" data-s="cosmos" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(91,155,213,.2);border:1px solid rgba(91,155,213,.5);color:#8db6ff">🌌 星空粒子</button>' +
            '<button id="wpSceneFlux" type="button" class="wp-scene-btn" data-s="flux" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.12);color:#8e949f">🍃 禅意粒子</button>' +
            '<button id="wpScenePhoto" type="button" class="wp-scene-btn" data-s="photo" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.12);color:#8e949f">🖼 图片粒子</button>' +
            '<button id="wpUpload" type="button" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(201,162,39,.14);border:1px solid rgba(201,162,39,.5);color:#e3c46a">📤 上传图片</button>' +
          '</div>' +
        '</div>' +
        /* 控制条 */
        '<div id="wpControls" style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;align-items:center">' +
          '<span id="wpThemeLabel" style="font-size:12px;color:#9fb3d1"></span>' +
          '<button id="wpPause" type="button" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(61,191,138,.14);border:1px solid rgba(61,191,138,.45);color:#3dbf8a">⏸ 暂停</button>' +
          '<button id="wpReset" type="button" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.12);color:#8e949f">🔄 重置</button>' +
          '<button id="wpExport" type="button" style="padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(91,147,255,.14);border:1px solid rgba(91,147,255,.5);color:#8db6ff">🎬 特效导出</button>' +
          '<span style="font-size:11px;color:#5b6069;margin-left:auto">粒子在本机实时预览；上传素材可替换展示内容</span>' +
        '</div>' +
        /* 画幅比例选择 */
        '<div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:center;margin-bottom:10px;align-items:center">' +
          '<span style="font-size:11px;color:#8a94a8">画幅比例</span>' +
          RATIOS.map(function(r){ return '<button type="button" class="wp-ratio" data-r="'+r.id+'" style="padding:5px 10px;border-radius:7px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#8e949f;font:11px inherit;cursor:pointer;font-family:inherit">'+r.label+'</button>'; }).join("") +
        '</div>' +
        /* 画布容器（画幅比例控制，默认 16:9 横屏） */
        '<div id="wpCanvasBox" style="position:relative;aspect-ratio:16/9;width:min(100%,760px);margin:0 auto;background:#0a0a0e;border:1px solid rgba(255,255,255,.08);border-radius:12px;overflow:hidden">' +
          '<div id="wpLoading" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#8e949f;font-size:13px;z-index:5">正在加载 Three.js…</div>' +
          '<div id="wpHint" style="position:absolute;bottom:10px;left:12px;font-size:11px;color:rgba(255,255,255,.55);z-index:4;pointer-events:none">🌌 拖拽旋转 · 滚轮缩放（星空）｜🖱 鼠标划过扰动粒子（禅意）</div>' +
        '</div>' +
        /* 版权声明（精简，合规保留） */
        '<div style="margin-top:10px;padding:6px 12px;background:rgba(255,255,255,.015);border:1px solid rgba(255,255,255,.05);border-radius:8px;font-size:10.5px;color:#6b7280;line-height:1.6">' +
          '开源参考：amponce/cosmos-wallpaper、ycsy520/flux-of-origin（MIT）。上传素材的使用权需另行确认。' +
        '</div>' +
      '</div>';

    var canvasBox = host.querySelector("#wpCanvasBox");
    var loading = host.querySelector("#wpLoading");
    var hint = host.querySelector("#wpHint");
    /* 画幅比例切换 */
    function applyRatio(ratioId){
      var r = RATIOS[0];
      for(var i=0;i<RATIOS.length;i++){ if(RATIOS[i].id===ratioId){ r=RATIOS[i]; break; } }
      _curRatio = r.id;
      if(canvasBox){ canvasBox.style.aspectRatio = r.aspect; canvasBox.style.width = r.width; }
      host.querySelectorAll(".wp-ratio").forEach(function(b){
        var on = b.dataset.r === r.id;
        b.style.background = on ? "rgba(91,147,255,.28)" : "rgba(255,255,255,.03)";
        b.style.borderColor = on ? "#3b82f6" : "rgba(255,255,255,.12)";
        b.style.color = on ? "#a8cbff" : "#8e949f";
      });
      requestAnimationFrame(function(){ if(_onResize) _onResize(); });
    }
    host.querySelectorAll(".wp-ratio").forEach(function(b){ b.onclick=function(){ applyRatio(b.dataset.r); }; });
    applyRatio(_curRatio);
    var currentScene = "cosmos";
    var paused = false;
    var photoImg = null;   /* 用户上传的图片（HTMLImageElement） */

    /* 上传图片 → 切换到图片粒子场景 */
    var upBtn = host.querySelector("#wpUpload");
    if (upBtn) upBtn.onclick = function () {
      var fi = document.createElement("input");
      fi.type = "file"; fi.accept = "image/*";
      fi.onchange = function (e) {
        var f = e.target.files[0]; if (!f) return;
        if (!/^image\//.test(f.type)) { alert("请选择图片文件"); return; }
        if (f.size > 12 * 1024 * 1024) { alert("图片不能超过 12MB"); return; }
        var fr = new FileReader();
        fr.onload = function () {
          var im = new Image();
          im.onload = function () {
            photoImg = im;
            /* 高亮「图片粒子」按钮 */
            sceneBtns.forEach(function (x) {
              var on = x.dataset.s === "photo";
              x.style.background = on ? "rgba(91,155,213,.2)" : "rgba(255,255,255,.03)";
              x.style.borderColor = on ? "rgba(91,155,213,.5)" : "rgba(255,255,255,.12)";
              x.style.color = on ? "#8db6ff" : "#8e949f";
            });
            currentScene = "photo";
            initScene("photo");
          };
          im.onerror = function () { alert("图片解析失败"); };
          im.src = fr.result;
        };
        fr.readAsDataURL(f);
      };
      fi.click();
    };

    /* 场景按钮切换 */
    var sceneBtns = host.querySelectorAll(".wp-scene-btn");
    sceneBtns.forEach(function (b) {
      b.onclick = function () {
        sceneBtns.forEach(function (x) {
          x.style.background = "rgba(255,255,255,.03)";
          x.style.borderColor = "rgba(255,255,255,.12)";
          x.style.color = "#8e949f";
        });
        b.style.background = "rgba(91,155,213,.2)";
        b.style.borderColor = "rgba(91,155,213,.5)";
        b.style.color = "#8db6ff";
        currentScene = b.dataset.s;
        initScene(currentScene);
      };
    });

    /* 暂停/恢复 */
    host.querySelector("#wpPause").onclick = function () {
      paused = !paused;
      this.textContent = paused ? "▶ 恢复" : "⏸ 暂停";
      this.style.background = paused ? "rgba(232,163,61,.14)" : "rgba(61,191,138,.14)";
      this.style.borderColor = paused ? "rgba(232,163,61,.45)" : "rgba(61,191,138,.45)";
      this.style.color = paused ? "#e8a33d" : "#3dbf8a";
    };

    /* 重置 */
    host.querySelector("#wpReset").onclick = function () {
      initScene(currentScene);
      host.querySelector("#wpPause").textContent = "⏸ 暂停";
      host.querySelector("#wpPause").style.background = "rgba(61,191,138,.14)";
      host.querySelector("#wpPause").style.borderColor = "rgba(61,191,138,.45)";
      host.querySelector("#wpPause").style.color = "#3dbf8a";
      paused = false;
    };

    /* 特效导出：录制当前 3D 场景为 WebM 动图 */
    host.querySelector('#wpExport').onclick=async function(){
      if(!_ctx||exportAbort)return;const ctx=_ctx,epoch=sceneEpoch,button=this,before=ctx.time||0;exportAbort=new AbortController();ctx.exporting=true;const unlock=ZYMediaExport.lockUI(host,'wpCancelExport');host.querySelector('#wpCancelExport').hidden=false;button.textContent='导出中…';try{const duration=Number(host.querySelector('#wpCosmosDuration').value)||12;const r=await ZYMediaExport.record({canvas:ctx.renderer.domElement,duration,fps:30,signal:exportAbort.signal,renderAt:t=>ctx.renderAt(before+t)});ZYMediaExport.download(r.blob,'宇宙动态壁纸.'+r.extension);window.ZYExtLedger?.recordMaterials('wallpaper.video',[{name:'render',source:r.blob}],{duration:r.duration,scene:currentScene});}catch(e){if(epoch===sceneEpoch)hint.textContent=e.name==='AbortError'?'导出已取消':e.message;}finally{ctx.exporting=false;unlock();button.textContent='导出特效视频';if(epoch===sceneEpoch){exportAbort=null;host.querySelector('#wpCancelExport').hidden=true;ctx.renderAt(before);}}
    };


    var cosmicConfig={sun:true,moon:true,asteroids:true,nebula:true,speed:1};try{var stored=JSON.parse(localStorage.getItem('zy_cosmos_config_v1')||'null');if(stored)for(var key of ['sun','moon','asteroids','nebula'])if(typeof stored[key]==='boolean')cosmicConfig[key]=stored[key];if(stored&&Number.isFinite(stored.speed))cosmicConfig.speed=Math.max(.1,Math.min(3,stored.speed));}catch(e){}
    var cosmicBar=document.createElement('div');cosmicBar.id='wpCosmosControls';cosmicBar.className='learning-card';cosmicBar.innerHTML='<strong>宇宙场景</strong><p>多色恒星、太阳日冕、受光月球、星环行星、陨石带与流星。艺术构图，不按真实天文学比例。</p>'+[['sun','太阳与日冕'],['moon','月球'],['asteroids','陨石与流星'],['nebula','彩色星云']].map(function(v){return '<label style="display:inline-flex;gap:6px;margin:8px"><input type="checkbox" data-cosmos="'+v[0]+'">'+v[1]+'</label>';}).join('')+'<label>宇宙运行速度 <input id="wpCosmosSpeed" type="range" min=".1" max="3" step=".1" value="1"></label><label>导出时长 / 秒 <input id="wpCosmosDuration" type="number" min="1" step="1" value="12" style="width:85px"></label><button id="wpCancelExport" hidden>取消导出</button>';
    canvasBox.parentElement.insertBefore(cosmicBar,canvasBox);
    cosmicBar.querySelectorAll('[data-cosmos]').forEach(function(e){e.checked=cosmicConfig[e.dataset.cosmos];e.onchange=function(){cosmicConfig[e.dataset.cosmos]=e.checked;updateCosmos();};});
    cosmicBar.querySelector('#wpCosmosSpeed').value=cosmicConfig.speed;cosmicBar.querySelector('#wpCosmosSpeed').oninput=function(){cosmicConfig.speed=+this.value;updateCosmos();};cosmicBar.querySelector('#wpCancelExport').onclick=function(){exportAbort?.abort();};
    function updateCosmos(){if(_ctx?.cosmos){_ctx.cosmos.configure(cosmicConfig);_ctx.renderAt(_ctx.time||0);}localStorage.setItem('zy_cosmos_config_v1',JSON.stringify(cosmicConfig));}

    /* 核心：初始化 Three 场景 */
    function initScene(sceneKey) {
      disposeCtx();const epoch=sceneEpoch;
      loadThree().then(function (T) {
        if (!canvasBox||!host.isConnected||epoch!==sceneEpoch) return;
        /* 清理旧 canvas */
        var old = canvasBox.querySelector("canvas");
        if (old) old.remove();
        loading.style.display = "flex";
        loading.textContent = "正在初始化 3D 场景…";

        /* 渲染器 */
        var renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(canvasBox.clientWidth, canvasBox.clientHeight);
        canvasBox.appendChild(renderer.domElement);
        var canvas = renderer.domElement;

        /* 场景 + 相机 */
        var scene = new T.Scene();
        var camera = new T.PerspectiveCamera(60, canvasBox.clientWidth / canvasBox.clientHeight, 0.1, 3000);
        camera.position.set(0, 0, 160);

        var cosmosField = null,starField = null, fluxField = null, mouse = { x: 0, y: 0, z: 0, active: false };
        var targetRotY = 0, targetRotX = 0, drag = false, lastX = 0, lastY = 0;
        var groupRef = null;

        /* 鼠标交互 */
        canvas.addEventListener("mousedown", function (e) {
          drag = true; lastX = e.clientX; lastY = e.clientY;
        });
        /* 具名 mouseup 监听器，unmount 时移除 */
        _onMouseUp = function () { drag = false; };
        window.addEventListener("mouseup", _onMouseUp);
        canvas.addEventListener("mousemove", function (e) {
          var rect = canvas.getBoundingClientRect();
          var nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          var ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          if (drag) {
            targetRotY += (e.clientX - lastX) * 0.005;
            targetRotX += (e.clientY - lastY) * 0.005;
            lastX = e.clientX; lastY = e.clientY;
          }
          if (fluxField) {
            var v = new T.Vector3(nx * 90, ny * 90, 0);
            v.unproject(camera);
            var dir = v.sub(camera.position).normalize();
            mouse.x = camera.position.x + dir.x * 40;
            mouse.y = camera.position.y + dir.y * 40;
            mouse.z = camera.position.z + dir.z * 40;
            mouse.active = true;
          }
        });
        canvas.addEventListener("mouseleave", function () { mouse.active = false; drag = false; });
        canvas.addEventListener("wheel", function (e) {
          e.preventDefault();
          camera.position.z = Math.max(40, Math.min(600, camera.position.z + e.deltaY * 0.1));
        }, { passive: false });

        /* 场景构建 */
        if (sceneKey === "cosmos") {
          clearThemeButtons();
          cosmosField=ZYCosmos.create(T,scene);cosmosField.configure(cosmicConfig);groupRef=cosmosField.group;scene.background=new T.Color('#050815');cosmicBar.hidden=false;
          hint.textContent = "太阳 · 月球 · 星云 · 陨石带｜拖拽旋转，滚轮缩放";
        } else if (sceneKey === "photo") {
          cosmicBar.hidden=true;
          if (!photoImg) {
            hint.textContent = "🖼 请先点右上「📤 上传图片」，图片会变成可旋转的 3D 粒子云";
            loading.style.display = "none";
            return;
          }
          starField = buildPhotoField(scene, photoImg);
          if (!starField) { loading.style.display = "none"; return; }
          clearThemeButtons();
          groupRef = starField.group;
          hint.textContent = "🖼 你的图片已粒子化 · 拖拽旋转 · 滚轮缩放";
        } else {
          cosmicBar.hidden=true;fluxField = buildFluxField(scene, 6000, "lapis");
          groupRef = fluxField.group;
          hint.textContent = "🍃 鼠标划过扰动粒子 · 点击下方按钮切换主题";
          buildThemeButtons();
        }

        /* 清理主题按钮（非禅意场景时不该显示） */
        function clearThemeButtons() {
          var ctrl = host.querySelector("#wpControls");
          if (ctrl) ctrl.querySelectorAll(".wp-theme-btn").forEach(function (x) { x.remove(); });
          var label = host.querySelector("#wpThemeLabel");
          if (label) label.textContent = "";
        }

        /* 禅意主题按钮 */
        function buildThemeButtons() {
          var ctrl = host.querySelector("#wpControls");
          var label = host.querySelector("#wpThemeLabel");
          if (!ctrl) return;
          /* 移除旧主题按钮 */
          ctrl.querySelectorAll(".wp-theme-btn").forEach(function (x) { x.remove(); });
          if (label) label.textContent = "主题：";
          Object.keys(FLUX_THEMES).forEach(function (k) {
            var th = FLUX_THEMES[k];
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "wp-theme-btn";
            btn.textContent = th.name;
            btn.style.cssText = "padding:6px 12px;border-radius:8px;font-size:12px;cursor:pointer;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.12);color:#8e949f";
            if (k === "lapis") { btn.style.background = "rgba(255,213,74,.14)"; btn.style.borderColor = "rgba(255,213,74,.45)"; btn.style.color = "#ffd54a"; }
            btn.onclick = function () {
              /* 重建禅意粒子场为对应主题 */
              var wasFlux = !!fluxField;
              if (fluxField && fluxField.group) { scene.remove(fluxField.group); fluxField.group.traverse(function (o) { if (o.geometry) o.geometry.dispose(); }); }
              fluxField = buildFluxField(scene, 6000, k);
              groupRef = fluxField.group;
              ctrl.querySelectorAll(".wp-theme-btn").forEach(function (x) {
                x.style.background = "rgba(255,255,255,.03)"; x.style.borderColor = "rgba(255,255,255,.12)"; x.style.color = "#8e949f";
              });
              btn.style.background = "rgba(255,213,74,.14)";
              btn.style.borderColor = "rgba(255,213,74,.45)";
              btn.style.color = "#ffd54a";
            };
            ctrl.insertBefore(btn, ctrl.querySelector("#wpPause"));
          });
        }

        loading.style.display = "none";

        /* 动画循环 */
        var clock = new T.Clock(),elapsed=0;
        function renderAt(t){if(cosmosField)cosmosField.update(t);renderer.render(scene,camera);}
        var raf;
        function animate() {
          if(epoch!==sceneEpoch)return;
          raf = requestAnimationFrame(animate);if(_ctx)_ctx.raf=raf;
          var dt = Math.min(clock.getDelta(), 0.05);if(paused||_ctx?.exporting)return;elapsed+=dt;var time=elapsed;if(_ctx)_ctx.time=elapsed;
          if (starField||cosmosField) {
            if (groupRef) {
              groupRef.rotation.y += dt*.006;         // 缓慢自转
              groupRef.rotation.y += targetRotY * 0.05;
              groupRef.rotation.x += targetRotX * 0.05;
              targetRotY *= 0.9; targetRotX *= 0.9;
            }
          }
          if (fluxField && fluxField.update) fluxField.update(dt, time, mouse);
          renderAt(time);
        }
        animate();

        /* 保存上下文供 unmount */
        _ctx = { renderer: renderer, scene: scene, camera: camera, canvas: canvas, raf: raf, clock: clock,cosmos:cosmosField,renderAt:renderAt,time:elapsed,exporting:false };

        /* 容器尺寸变化自适应（具名函数，unmount 时移除） */
        _onResize = function () {
          if (!canvasBox||!host.isConnected||epoch!==sceneEpoch) return;
          camera.aspect = canvasBox.clientWidth / canvasBox.clientHeight;
          camera.updateProjectionMatrix();
          renderer.setSize(canvasBox.clientWidth, canvasBox.clientHeight);
        };
        window.addEventListener("resize", _onResize);
      }).catch(function (e) {
        if(epoch!==sceneEpoch)return;loading.style.display = "flex";
        loading.textContent = "❌ " + (e && e.message ? e.message : "Three.js 加载失败");
      });
    }

    /* 默认启动星空 */
    initScene("cosmos");
  }

  /* ================= 注册 ================= */
  ZYExt.register({
    id: "wallpaper3d",
    name: "3D 动态壁纸",
    icon: "🎨",
    order: 55,
    mount: mount,
    unmount: disposeCtx
  });
})();
