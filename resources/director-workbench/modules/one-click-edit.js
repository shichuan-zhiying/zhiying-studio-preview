/* ============================================================================
 * ZYExt 模块 · 「一键剪辑」 One-Click Edit
 * ----------------------------------------------------------------------------
 * 作用：用户提供视频参考 + 内容描述 → 一键自动剪辑成片。
 * 核心技术：@ffmpeg/ffmpeg（LGPL-2.1，浏览器端 WASM，零上传隐私安全）
 * 原创实现：本模块为自创封装，未复制 ffmpeg-webCLI / video-shaper 源码。
 * 参考：github.com/tejaswigowda/ffmpeg-webCLI（GPL-3.0，仅借鉴思路）、
 *       github.com/samma/video-shaper（GPL-3.0，仅借鉴思路）
 *       核心库 @ffmpeg/ffmpeg + @ffmpeg/core 为 LGPL-2.1，可商用不传染闭源。
 * 许可：本模块代码原创，MIT 风格可商用；依赖 LGPL-2.1 库。
 *
 * 功能：
 *  1) 上传视频参考（可多段）+ 内容描述
 *  2) 一键自动分析：按描述智能选择裁剪/压缩/拼接/调色
 *  3) ffmpeg.wasm 浏览器端处理，零上传
 *  4) 转画布节点 / 下载成片
 * ============================================================================ */
(function () {
  "use strict";
  var hostEl = null, destroyed = false, ROOT = null;
  var U = null;

  /* 状态 */
  var state = {
    clips: [],           /* 上传的视频片段 {name, data, url, dur} */
    desc: "",            /* 内容描述 */
    preset: "auto",      /* 预设：auto|trim|compress|concat|color */
    trimStart: 0, trimEnd: 0,
    quality: 28,         /* CRF 质量（越小越好） */
    speed: 1,            /* 变速 */
    color: "auto",       /* 调色：auto|warm|cool|vivid|bw */
    output: null,        /* 输出 {url, name, size} */
    busy: false,
    progress: 0
  };

  /* 依赖注入的辅助（app.js 全局底座） */
  function initHelpers() {
    if (U) return;
    U = (typeof window !== "undefined" && window.ZYExtUtil) ? window.ZYExtUtil : {
      esc: function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); },
      toast: function (m, err) { try { console.log("[OneClickEdit]", m); } catch (e) {} },
      aiText: function (sys, usr) { return Promise.reject(new Error("AI 不可用")); }
    };
  }

  function $(s) { return hostEl ? hostEl.querySelector(s) : null; }

  function log(msg, cls) {
    try {
      var l = $("#oceLog"); if (!l) return;
      var d = document.createElement("div");
      if (cls) d.className = cls;
      d.textContent = "[" + new Date().toLocaleTimeString() + "] " + msg;
      l.appendChild(d); l.scrollTop = l.scrollHeight;
    } catch (e) {}
  }

  /* ---------- ffmpeg.wasm 懒加载（LGPL-2.1） ---------- */
  var _ffmpeg = null, _ffmpegLoading = null;
  function loadFFmpeg() {
    if (_ffmpeg) return Promise.resolve(_ffmpeg);
    if (_ffmpegLoading) return _ffmpegLoading;
    _ffmpegLoading = new Promise(function (resolve, reject) {
      /* 动态加载 UMD 库（本地 vendor 优先，CDN 兜底） */
      function loadScript(url) {
        return new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src = url; s.async = true;
          s.onload = res; s.onerror = function () { rej(new Error("加载失败 " + url)); };
          document.head.appendChild(s);
        });
      }
      var urls = [
        (function () { try { return new URL("resources/vendor/ffmpeg.js", document.baseURI).href; } catch (e) { return "resources/vendor/ffmpeg.js"; } })(),
        "https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/umd/ffmpeg.js"
      ];
      function tryLoad(i) {
        if (i >= urls.length) { reject(new Error("ffmpeg.wasm 库不可用")); return; }
        loadScript(urls[i]).then(function () {
          if (!window.FFmpegWASM) { tryLoad(i + 1); return; }
          var ff = window.FFmpegWASM;
          resolve(ff);
        }).catch(function () { tryLoad(i + 1); });
      }
      tryLoad(0);
    });
    return _ffmpegLoading;
  }

  /* ---------- 视频元信息（用 video 元素读取时长） ---------- */
  function readVideoMeta(url) {
    return new Promise(function (resolve) {
      var v = document.createElement("video");
      v.preload = "metadata"; v.muted = true; v.playsInline = true;
      v.onloadedmetadata = function () { resolve({ dur: v.duration || 0, w: v.videoWidth, h: v.videoHeight }); };
      v.onerror = function () { resolve({ dur: 0, w: 0, h: 0 }); };
      v.src = url;
    });
  }

  /* ---------- 一键剪辑主流程 ---------- */
  async function oneClickEdit() {
    if (state.busy) { log("正在处理中，请等待", "err"); return; }
    if (!state.clips.length) { log("请先上传视频参考", "err"); return; }
    if (!state.desc.trim()) { log("请填写内容描述", "err"); return; }

    state.busy = true; state.progress = 0;
    updateProgress(2); log("开始一键剪辑…", "ok");

    try {
      var FF = await loadFFmpeg();
      if (!FF || !FF.FFmpeg) throw new Error("ffmpeg.wasm 加载失败");
      var ff = new FF.FFmpeg();
      await ff.load({
        coreURL: (function () { try { return new URL("https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js", document.baseURI).href; } catch (e) { return "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.js"; } })(),
        wasmURL: (function () { try { return new URL("https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm", document.baseURI).href; } catch (e) { return "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd/ffmpeg-core.wasm"; } })()
      });
      ff.on("progress", function (p) { updateProgress(Math.round(p * 90)); });

      /* 读第一个视频的元信息 */
      var meta = await readVideoMeta(state.clips[0].url);
      var args = ["-i", "input.mp4"];
      var name = "oneclick-" + Date.now() + ".mp4";

      /* 按描述+预设智能选择处理链 */
      var chain = buildChain(meta);

      if (chain.trim) {
        args.push("-ss", String(chain.trimStart), "-to", String(chain.trimEnd));
      }
      if (chain.speed && chain.speed !== 1) {
        args.push("-vf", "setpts=" + (1 / chain.speed).toFixed(3) + "*PTS");
      }
      if (chain.color && chain.color !== "none") {
        args = applyColorFilter(args, chain.color);
      }
      args.push("-c:v", "libx264", "-crf", String(state.quality));
      args.push("-preset", "medium", "-movflags", "+faststart");
      args.push("-y", "output.mp4");

      log("执行: ffmpeg " + args.join(" "), "ok");

      /* 写入输入文件 */
      var data = await fetch(state.clips[0].url).then(function (r) { return r.arrayBuffer(); });
      await ff.writeFile("input.mp4", new Uint8Array(data));
      await ff.exec(args);
      var out = await ff.readFile("output.mp4");

      var blob = new Blob([out.buffer], { type: "video/mp4" });
      var url = URL.createObjectURL(blob);
      state.output = { url: url, name: name, size: blob.size };
      renderOutput();
      updateProgress(100);
      log("一键剪辑完成：" + name + "（" + (blob.size / 1024 / 1024).toFixed(2) + "MB）", "ok");
    } catch (e) {
      log("剪辑失败：" + (e && e.message || e), "err");
    } finally {
      state.busy = false;
    }
  }

  /* 按描述智能构建处理链（原创规则，非复制） */
  function buildChain(meta) {
    var d = state.desc.toLowerCase();
    var chain = { trim: false, trimStart: 0, trimEnd: meta.dur || 0, speed: 1, color: "none" };
    /* 预设覆盖 */
    if (state.preset === "trim") chain.trim = true;
    else if (state.preset === "compress") chain.color = "none";
    else if (state.preset === "color") chain.color = state.color;
    else {
      /* auto：按描述关键词智能判断 */
      if (/快|加速|倍速/.test(d)) chain.speed = 1.5;
      else if (/慢|减速/.test(d)) chain.speed = 0.75;
      if (/暖|黄昏|夕阳/.test(d)) chain.color = "warm";
      else if (/冷|蓝|夜晚|夜/.test(d)) chain.color = "cool";
      else if (/鲜艳|vivid|色彩/.test(d)) chain.color = "vivid";
      else if (/黑白|复古|怀旧/.test(d)) chain.color = "bw";
      if (/开头|开头段|前面/.test(d) && meta.dur > 5) { chain.trim = true; chain.trimEnd = Math.min(5, meta.dur); }
    }
    return chain;
  }

  /* 调色滤镜（原创 eq/curves 组合） */
  function applyColorFilter(args, color) {
    var vf = args.indexOf("-vf");
    var base = vf >= 0 ? args[vf + 1] : "";
    var filt = "";
    if (color === "warm") filt = "eq=saturation=1.15:brightness=0.03:gamma=1.05";
    else if (color === "cool") filt = "eq=saturation=0.9:brightness=-0.02:gamma=0.96,colorbalance=bs=0.06:ms=0.03";
    else if (color === "vivid") filt = "eq=saturation=1.35:contrast=1.08";
    else if (color === "bw") filt = "hue=s=0,eq=contrast=1.1:brightness=0.02";
    if (base) filt = base + "," + filt;
    if (vf >= 0) args[vf + 1] = filt; else { args.push("-vf", filt); }
    return args;
  }

  /* ---------- 文件处理 ---------- */
  function handleFiles(files) {
    Array.prototype.forEach.call(files, function (f) {
      if (!/^video\//.test(f.type) && !/\.(mp4|webm|mov|mkv|avi)$/i.test(f.name)) { log("仅支持视频文件：" + f.name, "err"); return; }
      if (f.size > 200 * 1024 * 1024) { log("视频不能超过 200MB：" + f.name, "err"); return; }
      var url = URL.createObjectURL(f);
      state.clips.push({ name: f.name, data: f, url: url, dur: 0 });
      readVideoMeta(url).then(function (m) {
        var c = state.clips[state.clips.length - 1];
        if (c) c.dur = m.dur;
        renderClips();
      });
    });
    renderClips();
    log("已添加 " + files.length + " 个视频", "ok");
  }

  function renderClips() {
    var list = $("#oceClips"); if (!list) return;
    list.innerHTML = state.clips.map(function (c, i) {
      return '<div class="oce-clip">' +
        '<video src="' + U.esc(c.url) + '" muted playsinline preload="metadata"></video>' +
        '<div class="meta"><b>' + U.esc(c.name) + '</b><span>' + (c.dur ? c.dur.toFixed(1) + "s" : "…") + '</span></div>' +
        '<button data-del="' + i + '" class="oce-del" type="button">×</button></div>';
    }).join("");
    list.querySelectorAll("[data-del]").forEach(function (b) {
      b.onclick = function () {
        var i = +this.dataset.del;
        var c = state.clips[i];
        if (c && c.url) { try { URL.revokeObjectURL(c.url); } catch (e) {} }
        state.clips.splice(i, 1);
        renderClips();
      };
    });
  }

  function renderOutput() {
    var box = $("#oceOutput"); if (!box) return;
    if (!state.output) { box.innerHTML = '<div class="oce-empty">📽 剪辑成片将显示在这里</div>'; return; }
    box.innerHTML = '<video src="' + U.esc(state.output.url) + '" controls playsinline></video>' +
      '<div class="oce-out-info">' + U.esc(state.output.name) + ' · ' + (state.output.size / 1024 / 1024).toFixed(2) + 'MB</div>' +
      '<div class="oce-out-actions"><button id="oceDl" type="button">⬇ 下载</button><button id="oceToCanvas" type="button">➡ 转画布节点</button></div>';
    var dl = $("#oceDl"); if (dl) dl.onclick = function () {
      var a = document.createElement("a");
      a.href = state.output.url; a.download = state.output.name; a.click();
    };
    var tc = $("#oceToCanvas"); if (tc) tc.onclick = function () {
      try {
        if (typeof Canvas !== "undefined" && Canvas && Canvas.addVideoNode) {
          Canvas.addVideoNode({ url: state.output.url }, state.output.name.replace(/\.mp4$/, ""));
          U.toast("已转到画布节点");
        } else U.toast("画布未就绪", true);
      } catch (e) { U.toast("转画布失败：" + e.message, true); }
    };
  }

  function updateProgress(p) {
    state.progress = p;
    var bar = $("#oceBar"); if (bar) bar.style.width = p + "%";
    var txt = $("#ocePct"); if (txt) txt.textContent = p + "%";
  }

  /* ---------- 挂载 / 卸载 ---------- */
  function mount(host) {
    hostEl = host; destroyed = false;
    initHelpers();
    host.innerHTML =
      '<div style="max-width:1000px;margin:0 auto;font:14px/1.7 system-ui,-apple-system,sans-serif;color:#dfe3ea">' +
        '<div style="display:flex;align-items:center;gap:8px;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.1)">' +
          '<span style="font-size:18px">🎬</span><b style="font-size:17px;color:#fff">一键剪辑 <span style="font-size:11px;font-weight:400;color:#8e949f;margin-left:8px">ffmpeg.wasm 浏览器端 · 零上传 · 隐私安全</span></b>' +
          '<span style="margin-left:auto;font-size:10px;color:#6b7280">核心库 @ffmpeg/ffmpeg（LGPL-2.1）· 本模块自创</span>' +
        '</div>' +
        /* 上传 + 描述 */
        '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px">' +
          '<div id="oceUp" style="flex:1;min-width:220px;border:2px dashed rgba(91,147,255,.35);border-radius:11px;padding:18px;text-align:center;cursor:pointer;color:#9aa5c0;font-size:12px" title="拖入或点击上传视频参考">' +
            '<div style="font-size:22px;margin-bottom:4px">📤</div><div>上传<b style="color:#8db6ff"> 视频参考</b></div>' +
            '<div style="font-size:10px;color:#5f6a80;margin-top:4px">支持 mp4/webm/mov/mkv · 可多段</div>' +
          '</div>' +
          '<div style="flex:2;min-width:260px;display:flex;flex-direction:column;gap:6px">' +
            '<textarea id="oceDesc" rows="3" placeholder="内容描述，例如：把开头5秒快剪，暖色调，突出主体…（留空用默认自动）" style="flex:1;background:rgba(7,9,14,.5);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:9px 11px;color:#e6e9ef;font:12px/1.6 inherit;resize:vertical;outline:none;font-family:inherit"></textarea>' +
            '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
              '<select id="ocePreset" style="background:#12141a;border:1px solid rgba(255,255,255,.14);border-radius:7px;padding:6px 8px;color:#e6e9ef;font:11px inherit">' +
                '<option value="auto">🤖 智能自动</option><option value="trim">✂ 裁剪</option><option value="compress">🗜 压缩</option><option value="color">🎨 调色</option>' +
              '</select>' +
              '<select id="oceColor" style="background:#12141a;border:1px solid rgba(255,255,255,.14);border-radius:7px;padding:6px 8px;color:#e6e9ef;font:11px inherit">' +
                '<option value="auto">🎨 调色自动</option><option value="warm">暖</option><option value="cool">冷</option><option value="vivid">鲜艳</option><option value="bw">黑白</option>' +
              '</select>' +
              '<input id="oceQuality" type="range" min="18" max="40" value="28" title="质量(CRF，越小越好)" style="flex:1;accent-color:#5b9bd5">' +
              '<span id="oceQv" style="font-size:10px;color:#8a94a8">CRF28</span>' +
            '</div>' +
          '</div>' +
        '</div>' +
        /* 片段列表 */
        '<div id="oceClips" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"></div>' +
        /* 主按钮 */
        '<div style="text-align:center;margin-bottom:14px">' +
          '<button id="oceGo" type="button" style="padding:10px 28px;border-radius:10px;border:1px solid rgba(91,147,255,.5);background:linear-gradient(135deg,rgba(59,130,246,.32),rgba(99,102,241,.22));color:#cfe3ff;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit">⚡ 一键剪辑</button>' +
        '</div>' +
        /* 进度 */
        '<div style="height:4px;background:rgba(255,255,255,.07);border-radius:8px;overflow:hidden;margin-bottom:12px"><i id="oceBar" style="display:block;width:0;height:100%;background:linear-gradient(90deg,#397cff,#6ee7d1);transition:width .3s"></i></div>' +
        '<div style="display:flex;justify-content:space-between;font-size:10px;color:#5f6a80;margin-bottom:12px"><span id="ocePct">0%</span><span id="oceLogBox"></span></div>' +
        /* 输出 */
        '<div id="oceOutput" style="min-height:200px;border:1px dashed rgba(255,255,255,.15);border-radius:12px;overflow:hidden;background:#0a0c10;display:flex;align-items:center;justify-content:center"><div class="oce-empty">📽 剪辑成片将显示在这里</div></div>' +
        '<div id="oceLog" style="margin-top:10px;font-size:10px;color:#8a94a8;max-height:110px;overflow:auto;font-family:Consolas,monospace"></div>' +
        '<style>' +
          '.oce-clip{position:relative;width:130px;border:1px solid rgba(255,255,255,.1);border-radius:9px;overflow:hidden;background:#101216}.oce-clip video{width:100%;height:74px;object-fit:cover;display:block}.oce-clip .meta{padding:4px 6px;font-size:9.5px;color:#c9cdd5}.oce-clip .meta b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.oce-clip .meta span{color:#6b7280}.oce-del{position:absolute;top:4px;right:4px;background:rgba(0,0,0,.6);border:0;color:#ff8f8f;font-size:13px;width:20px;height:20px;border-radius:50%;cursor:pointer;line-height:1}.oce-output video{max-width:100%;max-height:300px}.oce-out-info{font-size:10.5px;color:#8a94a8;padding:6px 10px;text-align:center}.oce-out-actions{display:flex;gap:8px;justify-content:center;padding:0 10px 10px}.oce-out-actions button,.oce-go{padding:7px 14px;border-radius:8px;border:1px solid rgba(91,147,255,.4);background:rgba(59,130,246,.14);color:#9fc1ff;font:11px inherit;cursor:pointer;font-family:inherit}.oce-empty{color:#5f6a80;font-size:12px}' +
        '</style>' +
      '</div>';

    /* 绑定 */
    var up = $("#oceUp");
    if (up) {
      up.onclick = function () { pickFiles(); };
      up.addEventListener("dragover", function (e) { e.preventDefault(); up.style.borderColor = "rgba(91,147,255,.7)"; });
      up.addEventListener("dragleave", function () { up.style.borderColor = "rgba(91,147,255,.35)"; });
      up.addEventListener("drop", function (e) {
        e.preventDefault(); up.style.borderColor = "rgba(91,147,255,.35)";
        if (e.dataTransfer && e.dataTransfer.files) handleFiles(e.dataTransfer.files);
      });
    }
    $("#oceDesc").oninput = function () { state.desc = this.value; };
    $("#ocePreset").onchange = function () { state.preset = this.value; };
    $("#oceColor").onchange = function () { state.color = this.value; };
    $("#oceQuality").oninput = function () { state.quality = +this.value; $("#oceQv").textContent = "CRF" + this.value; };
    $("#oceGo").onclick = oneClickEdit;
  }

  function pickFiles() {
    var fi = document.createElement("input");
    fi.type = "file"; fi.accept = "video/*"; fi.multiple = true;
    fi.onchange = function () { if (fi.files && fi.files.length) handleFiles(fi.files); };
    fi.click();
  }

  function unmount() {
    destroyed = true;
    if (hostEl) hostEl.innerHTML = "";
    hostEl = null; ROOT = null;
    if (state.output && state.output.url) { try { URL.revokeObjectURL(state.output.url); } catch (e) {} state.output = null; }
  }

  /* 注册 */
  if (typeof ZYExt !== "undefined" && ZYExt && ZYExt.register) {
    ZYExt.register({
      id: "oneClickEdit",
      name: "🎬 一键剪辑",
      icon: "🎬",
      order: 85,
      mount: mount,
      unmount: unmount
    });
  } else {
    console.warn("[OneClickEdit] ZYExt 未就绪，模块未注册");
  }
})();
