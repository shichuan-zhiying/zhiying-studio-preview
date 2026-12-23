/* ============================================================================
 * ZYExt 模块 · 「ComfyUI 工作流」 ComfyUI Bridge
 * ----------------------------------------------------------------------------
 * 定位：把本地/自建的 ComfyUI 实例接进画布，用它的节点式扩散工作流出图/出视频。
 *
 * ── 商用合规说明（重要）──
 * 1) ComfyUI 本体为 GPL-3.0：**允许商用**。GPL 的传染性只作用于「分发或修改
 *    ComfyUI 源码」；本模块【不打包、不分发、不修改 ComfyUI 代码】，只通过其
 *    公开 HTTP API（/prompt、/history、/view、/ws）调用，属于「独立程序通过网络
 *    通信」，不构成衍生作品，因此本平台代码**无需**开源。
 * 2) 输出图/视频的商用权，取决于工作流里加载的**模型许可证**（不是 ComfyUI）：
 *    - SD1.5 / SDXL（CreativeML OpenRAIL-M）：可商用
 *    - FLUX.1 schnell（Apache-2.0）：可商用无限制
 *    - FLUX.1 dev：商用需向 Black Forest Labs 单独授权
 *    - SD3 / SD3.5（Stability Community License）：年收入 <100 万美元免费商用
 *    - 各自定义节点（custom_nodes）许可各异，需逐个核对
 * 3) 本模块不内置任何模型权重，不代用户分发模型。
 *
 * ── 技术要点 ──
 * - 浏览器直连用户自建 ComfyUI（默认 http://127.0.0.1:8188）
 * - ComfyUI 需启动时加 `--enable-cors-header`，否则浏览器跨域被拦（模块会提示）
 * - 工作流用「API 格式」JSON（ComfyUI 里 Export (API)）
 * - 流程：POST /prompt → 拿 prompt_id → 轮询 /history/{id} → GET /view 取文件
 * - 自动探测可替换的输入节点（CLIPTextEncode 的 text、KSampler 的 seed）
 *
 * 参考：docs.comfy.org（官方 API 文档），GPL-3.0
 * ============================================================================ */
(function () {
  "use strict";

  if (!window.ZYExt || typeof ZYExt.register !== "function") {
    console.warn("[ComfyUI] ZYExt 契约层未就绪，跳过注册");
    return;
  }

  /* ================= ★ 修改区：配置 ================= */
  var CONFIG = {
    defaultServer: "http://127.0.0.1:8188",
    pollInterval: 1200,     // 轮询间隔(ms)
    maxWait: 300000,        // 最长等待 5 分钟
    storageKey: "zy_comfy_server",
    _log: true
  };

  /* ================= 内置预设工作流模板（API 格式） =================
   * 标准 ComfyUI API 格式：每个节点对象含 class_type + inputs。
   * 说明：SDXL 用 CLIPTextEncode 双向（正/负）+ KSampler + VAEDecode + SaveImage；
   *       FLUX schnell 用 FluxGuidance 可选，但 schnell 无 CFG，简化为单编码。
   * 这些是「最小可用」模板：用户加载后可直接填提示词，或按需在 ComfyUI 里改。
   * 自创实现，未复制任何开源仓库源码。
   * ================================================================= */
  var PRESETS = {
    "SDXL 文生图": {
      "3": { class_type: "KSampler", inputs: { seed: 0, steps: 28, cfg: 7, sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 1, model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["5", 0] } },
      "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "sd_xl_base_1.0.safetensors" } },
      "5": { class_type: "EmptyLatentImage", inputs: { width: 1024, height: 1024, batch_size: 1 } },
      "6": { class_type: "CLIPTextEncode", inputs: { text: "a beautiful cinematic scene, high quality", clip: ["4", 1] } },
      "7": { class_type: "CLIPTextEncode", inputs: { text: "text, watermark, low quality, blurry", clip: ["4", 1] } },
      "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
      "9": { class_type: "SaveImage", inputs: { images: ["8", 0], filename_prefix: "zy_canvas_sdxl" } }
    },
    "FLUX schnell 文生图": {
      "3": { class_type: "KSampler", inputs: { seed: 0, steps: 4, cfg: 1, sampler_name: "euler", scheduler: "simple", denoise: 1, model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["5", 0] } },
      "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "flux1-schnell.safetensors" } },
      "5": { class_type: "EmptyLatentImage", inputs: { width: 1024, height: 1024, batch_size: 1 } },
      "6": { class_type: "CLIPTextEncode", inputs: { text: "a beautiful cinematic scene, high quality", clip: ["4", 1] } },
      "7": { class_type: "CLIPTextEncode", inputs: { text: "", clip: ["4", 1] } },
      "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
      "9": { class_type: "SaveImage", inputs: { images: ["8", 0], filename_prefix: "zy_canvas_flux" } }
    },
    "SDXL 图生图": {
      "3": { class_type: "KSampler", inputs: { seed: 0, steps: 28, cfg: 7, sampler_name: "dpmpp_2m", scheduler: "karras", denoise: 0.55, model: ["4", 0], positive: ["6", 0], negative: ["7", 0], latent_image: ["10", 0] } },
      "4": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: "sd_xl_base_1.0.safetensors" } },
      "5": { class_type: "LoadImage", inputs: { image: "example.png" } },
      "6": { class_type: "CLIPTextEncode", inputs: { text: "a beautiful cinematic scene, high quality", clip: ["4", 1] } },
      "7": { class_type: "CLIPTextEncode", inputs: { text: "text, watermark, low quality, blurry", clip: ["4", 1] } },
      "8": { class_type: "VAEDecode", inputs: { samples: ["3", 0], vae: ["4", 2] } },
      "9": { class_type: "SaveImage", inputs: { images: ["8", 0], filename_prefix: "zy_canvas_img2img" } },
      "10": { class_type: "VAEEncode", inputs: { pixels: ["5", 0], vae: ["4", 2] } }
    },
    "智影 MOSS 双语海报（MOSS-Image）": {
        "1": {
          "class_type": "UNETLoader",
          "inputs": {
            "unet_name": "moss_image_sft_int8_convrot.safetensors",
            "weight_dtype": "default"
          }
        },
        "2": {
          "class_type": "CLIPLoader",
          "inputs": {
            "clip_name": "qwen3.5_9b_bf16.safetensors",
            "type": "moss_image",
            "device": "default"
          }
        },
        "3": {
          "class_type": "VAELoader",
          "inputs": {
            "vae_name": "flux2-vae.safetensors"
          }
        },
        "4": {
          "class_type": "CLIPTextEncode",
          "inputs": {
            "text": "A cinematic Chinese art poster. Elegant cream-white Chinese typography clearly reads \"山河入梦\". A misty mountain landscape at dawn, layered blue-green ridges, soft golden light breaking through clouds, a lone pine tree silhouette on a cliff edge, ink-wash painting texture, atmospheric perspective, minimalist composition, high detail, masterpiece, 8k.",
            "clip": ["2", 0]
          }
        },
        "5": {
          "class_type": "CLIPTextEncode",
          "inputs": {
            "text": "nsfw, worst quality, bad anatomy, watermark, jpeg artifact, text, logo, blurry, low quality, deformed, disfigured, extra limbs, bad proportions, duplicate, cloning, mutated, out of frame",
            "clip": ["2", 0]
          }
        },
        "6": {
          "class_type": "ResolutionSelector",
          "inputs": {
            "aspect_ratio": "3:4 (Portrait)",
            "megapixels": 1.2,
            "multiple": 16
          }
        },
        "7": {
          "class_type": "EmptyFlux2LatentImage",
          "inputs": {
            "width": ["6", 0],
            "height": ["6", 1],
            "batch_size": 1
          }
        },
        "8": {
          "class_type": "LoadImage",
          "inputs": {
            "image": "example.png",
            "type": "input"
          }
        },
        "9": {
          "class_type": "VAEEncode",
          "inputs": {
            "pixels": ["8", 0],
            "vae": ["3", 0]
          }
        },
        "10": {
          "class_type": "ComfySwitchNode",
          "inputs": {
            "switch": ["11", 0],
            "on_false": ["7", 0],
            "on_true": ["9", 0]
          }
        },
        "11": {
          "class_type": "PrimitiveBoolean",
          "inputs": {
            "value": false
          }
        },
        "12": {
          "class_type": "SkipLayerGuidanceDiTSimple",
          "inputs": {
            "model": ["1", 0],
            "double_layers": "",
            "single_layers": "22",
            "start_percent": 0.0,
            "end_percent": 1.0
          }
        },
        "13": {
          "class_type": "KSampler",
          "inputs": {
            "model": ["12", 0],
            "seed": 123456789012345,
            "steps": 50,
            "cfg": 3.0,
            "sampler_name": "euler",
            "scheduler": "sgm_uniform",
            "positive": ["4", 0],
            "negative": ["5", 0],
            "latent_image": ["10", 0],
            "denoise": 1.0
          }
        },
        "14": {
          "class_type": "VAEDecode",
          "inputs": {
            "samples": ["13", 0],
            "vae": ["3", 0]
          }
        },
        "15": {
          "class_type": "SaveImage",
          "inputs": {
            "images": ["14", 0],
            "filename_prefix": "zhiying_moss_poster"
          }
        }
      }

  };

  window.ZYExt.register({
    id: "comfyBridge",
    name: "🧩 ComfyUI 工作流",
    icon: "🧩",
    order: 56,
    mount: mount,
    unmount: unmount
  });

  var hostEl = null, destroyed = false;
  var st = {
    server: CONFIG.defaultServer,
    workflow: null,        // API 格式工作流对象
    workflowName: "",
    textNodeIds: [],       // 可填提示词的节点
    seedNodeIds: [],       // 可随机种子的节点
    lastOutputs: [],       // [{url, filename}]
    busy: false,
    connected: false
  };

  function $(s) { return hostEl.querySelector(s); }
  function log(msg, cls) {
    if (!CONFIG._log) return;
    var l = $("#cbLog"); if (!l) return;
    var d = document.createElement("div");
    if (cls) d.className = cls;
    d.style.color = cls === "err" ? "#e06666" : (cls === "ok" ? "#3dbf8a" : "");
    d.textContent = "[" + new Date().toLocaleTimeString() + "] " + msg;
    l.appendChild(d); l.scrollTop = l.scrollHeight;
  }
  function normServer(u) {
    u = (u || "").trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(u)) u = "http://" + u;
    return u;
  }

  /* ================= 挂载 ================= */
  function mount(host) {
    hostEl = host; destroyed = false;
    try { var saved = localStorage.getItem(CONFIG.storageKey); if (saved) st.server = saved; } catch (e) {}

    hostEl.innerHTML =
      '<div style="font-family:inherit;color:#e8e6f0">' +
        /* 顶部说明 */
        '<div style="padding:11px 14px;margin-bottom:12px;border-radius:10px;background:rgba(61,191,138,.07);border:1px solid rgba(61,191,138,.24);font-size:11px;color:#93b8a8;line-height:1.75">' +
          '<b style="color:#3dbf8a">✓ 可商用</b> · ComfyUI 为 GPL-3.0，允许商用；本模块只通过其 HTTP API 调用，不打包/不分发其源码，因此不影响本平台代码授权。' +
          '<br><b style="color:#d9b45c">⚠ 注意</b>：输出物的商用权取决于工作流里加载的<b>模型许可证</b>（如 FLUX.1 dev 商用需单独授权，FLUX schnell / SDXL 可商用）。' +
        '</div>' +
        '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">' +
          /* 左：连接 + 工作流 */
          '<div style="flex:1;min-width:300px">' +
            '<div class="cbc"><div class="cbh">🔌 连接 ComfyUI</div>' +
              '<div style="display:flex;gap:7px">' +
                '<input id="cbServer" type="text" value="' + st.server + '" placeholder="http://127.0.0.1:8188" style="flex:1;background:#0b0d12;border:1px solid rgba(255,255,255,.13);border-radius:8px;padding:7px 10px;color:#e6e9ef;font:11.5px inherit;font-family:var(--mono)">' +
                '<button id="cbTest" type="button" class="cbb">测试</button>' +
              '</div>' +
              '<div id="cbStatus" style="margin-top:8px;font-size:10.5px;color:#6b7280">未连接</div>' +
              '<div style="margin-top:8px;font-size:10px;color:#5a6474;line-height:1.7">' +
                '启动需带跨域参数：<code style="color:#8db6ff">python main.py --enable-cors-header</code>' +
              '</div>' +
            '</div>' +
            '<div class="cbc"><div class="cbh">📄 工作流（API 格式）</div>' +
              '<div style="margin-bottom:8px;font-size:10px;color:#5a6474;line-height:1.7">⬇ 一键载入内置模板（填提示词即可提交，无需手动导出）：</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:9px">' +
                Object.keys(PRESETS).map(function (name) {
                  return '<button type="button" class="cbb cb-preset" data-preset="' + escapeHtml(name) + '" style="padding:5px 10px;font-size:10.5px">⚡ ' + escapeHtml(name) + '</button>';
                }).join("") +
              '</div>' +
              '<div style="display:flex;gap:6px;align-items:center">' +
                '<button id="cbLoadWf" type="button" class="cbb" style="flex:1">选择 workflow_api.json</button>' +
                '<span style="font-size:9.5px;color:#5a6474;white-space:nowrap">或手动导出</span>' +
              '</div>' +
              '<div id="cbWfInfo" style="margin-top:8px;font-size:10.5px;color:#6b7280">未加载工作流</div>' +
              '<div style="margin-top:8px;font-size:10px;color:#5a6474;line-height:1.7">' +
                '在 ComfyUI 里设计好流程 → 菜单 <b>Export (API)</b> → 选这个 json。' +
              '</div>' +
            '</div>' +
            '<div class="cbc"><div class="cbh">⚙ 参数</div>' +
              '<label class="cbl">提示词<textarea id="cbPrompt" rows="3" placeholder="描述你想生成的画面…" style="width:100%;margin-top:5px;background:#0b0d12;border:1px solid rgba(255,255,255,.13);border-radius:8px;padding:8px 10px;color:#e6e9ef;font:11.5px/1.6 inherit;resize:vertical;font-family:inherit"></textarea></label>' +
              '<div id="cbImg2Img" style="display:none;margin-top:8px">' +
                '<label class="cbl">参考图（图生图）<input id="cbRefImg" type="file" accept="image/*" style="display:none"></label>' +
                '<button id="cbPickRef" type="button" class="cbb" style="margin-top:5px">📤 选择参考图</button>' +
                '<span id="cbRefName" style="font-size:10px;color:#5a6474;margin-left:6px"></span>' +
                '<div style="margin-top:6px;font-size:10px;color:#5a6474;line-height:1.6">选图后会自动上传到 ComfyUI 输入目录，并把文件名填入 LoadImage 节点。</div>' +
              '</div>' +
              '<label class="cbl" style="margin-top:8px">种子 <input id="cbSeed" type="number" value="-1" style="width:100px;background:#0b0d12;border:1px solid rgba(255,255,255,.13);border-radius:7px;padding:5px 9px;color:#e6e9ef;font:11.5px var(--mono)"><span style="font-size:10px;color:#5a6474">（-1 随机）</span></label>' +
              '<button id="cbRun" type="button" class="cbb cbb-primary" style="width:100%;margin-top:12px">▶ 提交到 ComfyUI</button>' +
            '</div>' +
          '</div>' +
          /* 右：输出 */
          '<div style="flex:1;min-width:280px">' +
            '<div class="cbc"><div class="cbh">🖼 生成结果</div>' +
              '<div id="cbOut" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px;min-height:120px">' +
                '<div style="grid-column:1/-1;text-align:center;padding:34px 10px;color:#4d5563;font-size:11px">生成后显示在这里</div>' +
              '</div>' +
            '</div>' +
            '<div class="cbc"><div class="cbh">状态</div><div id="cbLog" style="font-size:10.5px;color:#9a97a8;max-height:150px;overflow:auto;font-family:Consolas,monospace;line-height:1.8"></div></div>' +
          '</div>' +
        '</div>' +
        '<style>' +
          '.cbc{background:#131316;border:1px solid rgba(255,255,255,.08);border-radius:10px;padding:12px;margin-bottom:10px}' +
          '.cbh{font-size:12px;font-weight:600;color:#dfe3ea;margin-bottom:9px}' +
          '.cbl{display:block;font-size:10.5px;color:#9aa5c0}' +
          '.cbb{padding:7px 13px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#c9cdd5;font:11.5px inherit;cursor:pointer;font-family:inherit;transition:.15s}' +
          '.cbb:hover{background:rgba(59,130,246,.2);border-color:rgba(59,130,246,.5);color:#93c5fd}' +
          '.cbb-primary{background:linear-gradient(135deg,rgba(59,130,246,.3),rgba(99,102,241,.22));border-color:rgba(91,147,255,.5);color:#cfe3ff;font-weight:600}' +
          '.cbb-primary:disabled{opacity:.5;cursor:not-allowed}' +
        '</style>' +
      '</div>';

    bindUI();
    log("就绪：填入 ComfyUI 地址 → 测试连接 → 加载 API 工作流");
  }

  /* ================= 绑定 ================= */
  function bindUI() {
    $("#cbServer").oninput = function () { st.server = normServer(this.value); };
    $("#cbTest").onclick = testConn;
    $("#cbLoadWf").onclick = loadWorkflow;
    $("#cbRun").onclick = runWorkflow;
    /* 预设模板按钮 */
    hostEl.querySelectorAll(".cb-preset").forEach(function (b) {
      b.onclick = function () {
        var name = b.getAttribute("data-preset");
        if (!PRESETS[name]) { log("未知预设：" + name, "err"); return; }
        st.workflow = JSON.parse(JSON.stringify(PRESETS[name]));
        st.workflowName = name;
        analyzeWorkflow(st.workflow);
        var el = $("#cbWfInfo");
        if (el) el.innerHTML = '✓ <b style="color:#3dbf8a">' + escapeHtml(name) + '</b>（内置模板）<br>' +
          '<span style="font-size:10px;color:#6b7280">节点 ' + Object.keys(st.workflow).length + ' 个 · 提示词节点 ' + st.textNodeIds.length + ' 个 · 种子节点 ' + st.seedNodeIds.length + ' 个</span>';
        /* 图生图预设：显示参考图上传区（按名字或工作流含 LoadImage 节点判断） */
        var i2i = $("#cbImg2Img");
        var hasLoadImage = Object.keys(st.workflow).some(function (k) {
          return st.workflow[k] && st.workflow[k].class_type === "LoadImage";
        });
        if (i2i) i2i.style.display = (name.indexOf("图生图") >= 0 || hasLoadImage) ? "block" : "none";
        log("已载入内置模板：" + name, "ok");
      };
    });
    /* 参考图上传（图生图） */
    var pickRef = $("#cbPickRef"), refFile = $("#cbRefImg");
    if (pickRef && refFile) {
      pickRef.onclick = function () { refFile.click(); };
      refFile.onchange = function () {
        var f = this.files[0]; if (!f) return;
        uploadRefImage(f);
      };
    }
  }

  /* ================= 参考图上传（图生图） ================= */
  var stRefImg = null; /* {name, subfolder, type} */
  function uploadRefImage(file) {
    st.server = normServer($("#cbServer").value);
    var fd = new FormData();
    fd.append("image", file);
    fd.append("overwrite", "true");
    fetch(st.server + "/upload/image", { method: "POST", body: fd })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        stRefImg = { name: d.name, subfolder: d.subfolder || "", type: d.type || "input" };
        var el = $("#cbRefName"); if (el) el.textContent = "✓ " + d.name;
        /* 把文件名填入工作流的 LoadImage 节点 */
        if (st.workflow) {
          var filled = false;
          Object.keys(st.workflow).forEach(function (id) {
            var n = st.workflow[id];
            if (n && n.class_type === "LoadImage") { n.inputs.image = d.name; if (!filled) { n.inputs.subfolder = d.subfolder || ""; filled = true; } }
          });
          if (!filled) log("当前工作流没有 LoadImage 节点，无法填参考图", "err");
          else log("参考图已关联：" + d.name, "ok");
        }
      })
      .catch(function (e) {
        log("参考图上传失败：" + e.message + "（确认 ComfyUI 已启动且 --enable-cors-header）", "err");
      });
  }

  /* ================= 连通性测试 ================= */
  function testConn() {
    st.server = normServer($("#cbServer").value);
    try { localStorage.setItem(CONFIG.storageKey, st.server); } catch (e) {}
    setStatus("连接中…", "#d9b45c");
    fetch(st.server + "/system_stats", { method: "GET" })
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (d) {
        st.connected = true;
        var dev = d.devices && d.devices[0];
        var info = dev ? (" · " + (dev.name || "GPU") + (dev.vram_total ? " · VRAM " + Math.round(dev.vram_total / 1073741824) + "GB" : "")) : "";
        setStatus("✓ 已连接" + info, "#3dbf8a");
        log("ComfyUI 连接成功：" + st.server, "ok");
      })
      .catch(function (e) {
        st.connected = false;
        setStatus("✗ 连接失败：" + e.message, "#e06666");
        log("连接失败。请确认：1) ComfyUI 已启动 2) 加了 --enable-cors-header 3) 地址端口正确", "err");
      });
  }
  function setStatus(t, c) {
    var el = $("#cbStatus"); if (el) { el.textContent = t; el.style.color = c || "#6b7280"; }
  }

  /* ================= 加载工作流 ================= */
  function loadWorkflow() {
    var fi = document.createElement("input");
    fi.type = "file"; fi.accept = ".json,application/json";
    fi.onchange = function (e) {
      var f = e.target.files[0]; if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        try {
          var wf = JSON.parse(fr.result);
          /* 兼容：有些导出包了一层 {prompt: {...}} */
          var wfKeys = Object.keys(wf);
          if (wf.prompt && typeof wf.prompt === "object" && wfKeys.length && !wf[wfKeys[0]].class_type) wf = wf.prompt;
          /* 校验是否 API 格式：节点需有 class_type */
          var keys = Object.keys(wf);
          var hasClassType = keys.length && keys.some(function (k) { return wf[k] && wf[k].class_type; });
          if (!hasClassType) {
            log("这不是 API 格式工作流。请在 ComfyUI 用 Export (API) 导出（普通 Save 的格式不能用）", "err");
            return;
          }
          st.workflow = wf; st.workflowName = f.name;
          analyzeWorkflow(wf);
          var el = $("#cbWfInfo");
          if (el) el.innerHTML = '✓ <b style="color:#3dbf8a">' + escapeHtml(f.name) + '</b><br>' +
            '<span style="font-size:10px;color:#6b7280">节点 ' + keys.length + ' 个 · 提示词节点 ' + st.textNodeIds.length + ' 个 · 种子节点 ' + st.seedNodeIds.length + ' 个</span>';
          log("工作流已加载：" + f.name + "（" + keys.length + " 节点）", "ok");
        } catch (err) {
          log("JSON 解析失败：" + err.message, "err");
        }
      };
      fr.readAsText(f);
    };
    fi.click();
  }
  /* 扫描可替换节点 */
  function analyzeWorkflow(wf) {
    st.textNodeIds = []; st.seedNodeIds = [];
    Object.keys(wf).forEach(function (id) {
      var n = wf[id]; if (!n || !n.inputs) return;
      var ct = n.class_type || "";
      /* 文本节点：CLIPTextEncode 及各种自定义文本节点 */
      if (/CLIPTextEncode|TextEncode|String|Text$/i.test(ct) && typeof n.inputs.text === "string") {
        st.textNodeIds.push(id);
      }
      /* 种子 */
      if (typeof n.inputs.seed !== "undefined") st.seedNodeIds.push(id);
      if (typeof n.inputs.noise_seed !== "undefined") st.seedNodeIds.push(id);
    });
  }

  /* ================= 提交执行 ================= */
  function runWorkflow() {
    if (st.busy) { log("正在执行中，请等待", "err"); return; }
    if (!st.workflow) { log("请先加载 API 格式工作流", "err"); return; }
    st.server = normServer($("#cbServer").value);

    /* 深拷贝，改参数 */
    var wf;
    try { wf = JSON.parse(JSON.stringify(st.workflow)); } catch (e) { log("工作流复制失败", "err"); return; }

    var promptText = $("#cbPrompt").value.trim();
    var seedVal = parseInt($("#cbSeed").value, 10);
    if (isNaN(seedVal)) seedVal = -1;

    /* 填提示词：优先填第一个正向文本节点 */
    if (promptText && st.textNodeIds.length) {
      wf[st.textNodeIds[0]].inputs.text = promptText;
    }
    /* 填种子 */
    st.seedNodeIds.forEach(function (id) {
      var n = wf[id]; if (!n || !n.inputs) return;
      var s = seedVal < 0 ? Math.floor(Math.random() * 1e15) : seedVal;
      if (typeof n.inputs.seed !== "undefined") n.inputs.seed = s;
      if (typeof n.inputs.noise_seed !== "undefined") n.inputs.noise_seed = s;
    });

    /* 图生图：填参考图（若已上传） */
    if (stRefImg && stRefImg.name) {
      Object.keys(wf).forEach(function (id) {
        var n = wf[id];
        if (n && n.class_type === "LoadImage" && !n.inputs.image) {
          n.inputs.image = stRefImg.name;
          n.inputs.subfolder = stRefImg.subfolder || "";
          n.inputs.type = stRefImg.type || "input";
        }
      });
    }

    var clientId = "zy-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    st.busy = true;
    var runBtn = $("#cbRun"); if (runBtn) { runBtn.disabled = true; runBtn.textContent = "⏳ 执行中…"; }
    log("提交工作流到 " + st.server + " …");

    fetch(st.server + "/prompt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: wf, client_id: clientId })
    })
      .then(function (r) {
        return r.json().then(function (d) {
          if (!r.ok) throw new Error((d && d.error && (d.error.message || d.error)) || ("HTTP " + r.status));
          return d;
        });
      })
      .then(function (d) {
        if (!d.prompt_id) throw new Error(d.error ? JSON.stringify(d.error) : "未返回 prompt_id");
        log("已入队，prompt_id=" + d.prompt_id.slice(0, 12) + "…  等待完成");
        return pollHistory(d.prompt_id, Date.now());
      })
      .catch(function (e) {
        log("执行失败：" + e.message, "err");
        finish();
      });
  }

  /* 轮询 /history/{id} */
  function pollHistory(pid, t0) {
    return new Promise(function (resolve, reject) {
      function tick() {
        if (destroyed) return;
        if (Date.now() - t0 > CONFIG.maxWait) { reject(new Error("超时（" + Math.round(CONFIG.maxWait / 1000) + "s）")); return; }
        fetch(st.server + "/history/" + pid)
          .then(function (r) { return r.json(); })
          .then(function (h) {
            if (h && h[pid]) {
              var entry = h[pid];
              if (entry.status && entry.status.status_str === "error") {
                reject(new Error("节点执行报错，检查 ComfyUI 控制台")); return;
              }
              resolve(entry); return;
            }
            setTimeout(tick, CONFIG.pollInterval);
          })
          .catch(function (e) { setTimeout(tick, CONFIG.pollInterval * 2); });
      }
      tick();
    }).then(function (entry) {
      collectOutputs(entry);
      finish();
      log("生成完成", "ok");
    }).catch(function (e) {
      log("执行失败：" + e.message, "err");
      finish();
    });
  }
  function finish() {
    st.busy = false;
    var b = $("#cbRun"); if (b) { b.disabled = false; b.textContent = "▶ 提交到 ComfyUI"; }
  }

  /* 收集输出文件 */
  function collectOutputs(entry) {
    var outs = entry.outputs || {};
    var grid = $("#cbOut");
    if (grid) grid.innerHTML = "";
    st.lastOutputs = [];
    var count = 0;
    Object.keys(outs).forEach(function (nodeId) {
      var o = outs[nodeId];
      /* 图片 */
      (o.images || []).forEach(function (im) {
        var url = st.server + "/view?filename=" + encodeURIComponent(im.filename) +
          "&subfolder=" + encodeURIComponent(im.subfolder || "") + "&type=" + encodeURIComponent(im.type || "output");
        st.lastOutputs.push({ url: url, filename: im.filename });
        appendOut(grid, url, im.filename, "image");
        count++;
      });
      /* 视频/gif（部分节点用 gifs 字段） */
      (o.gifs || []).forEach(function (g) {
        var url = st.server + "/view?filename=" + encodeURIComponent(g.filename) +
          "&subfolder=" + encodeURIComponent(g.subfolder || "") + "&type=" + encodeURIComponent(g.type || "output");
        st.lastOutputs.push({ url: url, filename: g.filename });
        appendOut(grid, url, g.filename, "video");
        count++;
      });
    });
    if (!count && grid) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:30px 10px;color:#8a5a5a;font-size:11px">工作流执行完成但没有输出文件<br>检查工作流末尾是否有 SaveImage / SaveVideo 节点</div>';
    }
    log("收到 " + count + " 个输出文件");
  }
  function appendOut(grid, url, name, kind) {
    if (!grid) return;
    var card = document.createElement("div");
    card.style.cssText = "position:relative;border-radius:9px;overflow:hidden;background:#0b0d12;border:1px solid rgba(255,255,255,.1)";
    var media = kind === "video"
      ? '<video src="' + url + '" controls loop muted style="width:100%;display:block"></video>'
      : '<img src="' + url + '" alt="" style="width:100%;display:block" loading="lazy">';
    card.innerHTML = media +
      '<div style="position:absolute;top:5px;right:5px;display:flex;gap:4px">' +
        '<button type="button" class="cb-dl" style="background:rgba(10,12,18,.82);border:1px solid rgba(255,255,255,.2);color:#cfe3ff;border-radius:6px;font-size:9.5px;padding:3px 7px;cursor:pointer;font-family:inherit">⬇</button>' +
        '<button type="button" class="cb-import" title="导入其他模块" style="background:rgba(59,130,246,.24);border:1px solid rgba(91,147,255,.5);color:#cfe3ff;border-radius:6px;font-size:9.5px;padding:3px 7px;cursor:pointer;font-family:inherit">🔗</button>' +
      '</div>' +
      '<div class="cb-import-menu" style="display:none;position:absolute;bottom:6px;left:6px;right:6px;background:rgba(8,10,14,.94);border:1px solid rgba(120,150,200,.35);border-radius:8px;padding:7px;z-index:3">' +
        '<div style="font-size:9.5px;color:#8a94a8;margin-bottom:5px">导入到：</div>' +
        '<div style="display:flex;gap:4px;flex-wrap:wrap">' +
          '<button type="button" class="cb-imp-btn" data-dest="parallax" style="padding:3px 7px;border-radius:6px;border:1px solid rgba(91,147,255,.4);background:rgba(59,130,246,.14);color:#93c5fd;font-size:9.5px;cursor:pointer;font-family:inherit">🖼 视差海报</button>' +
          '<button type="button" class="cb-imp-btn" data-dest="video" style="padding:3px 7px;border-radius:6px;border:1px solid rgba(61,191,138,.4);background:rgba(61,191,138,.14);color:#7ed3a8;font-size:9.5px;cursor:pointer;font-family:inherit">🎬 视频合成</button>' +
          '<button type="button" class="cb-imp-btn" data-dest="product" style="padding:3px 7px;border-radius:6px;border:1px solid rgba(232,163,61,.4);background:rgba(232,163,61,.14);color:#e8b45c;font-size:9.5px;cursor:pointer;font-family:inherit">📦 3D产品台</button>' +
        '</div>' +
      '</div>';
    card.querySelector(".cb-dl").onclick = function () { downloadFile(url, name); };
    /* 导入菜单 */
    var menuBtn = card.querySelector(".cb-import");
    var menu = card.querySelector(".cb-import-menu");
    if (menuBtn) menuBtn.onclick = function (e) { e.stopPropagation(); menu.style.display = menu.style.display === "none" ? "block" : "none"; };
    card.querySelectorAll(".cb-imp-btn").forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var dest = b.getAttribute("data-dest");
        importToModule(dest, url, name, kind);
        menu.style.display = "none";
      };
    });
    grid.appendChild(card);
  }

  /* ================= 跨模块素材桥接 =================
   * 把 ComfyUI 输出的图/视频，一键导入到视差海报 / 视频合成 / 3D 产品台。
   * 各目标模块的导入接口：
   *   - window.ZYExtParallaxImport(dataURL, name, role)  视差海报
   *   - window.ZYExtVideoImport(blob, name)             视频合成
   *   - window.ZYExtProductImport(dataURL, name)        3D 产品台
   * 若目标模块未挂载，先切到对应分组再挂载，最后调接口。
   * ================================================================= */
  function importToModule(dest, url, name, kind) {
    var destMap = {
      parallax: { tab: "parallaxStudio", label: "视差海报工作室" },
      video: { tab: "videoStudio", label: "视频合成发布" },
      product: { tab: "product3d", label: "3D 产品台" }
    };
    var d = destMap[dest]; if (!d) { log("未知目标模块：" + dest, "err"); return; }
    ZYExt.util.toast("正在导入到「" + d.label + "」…");
    var host = document.getElementById("zyextHost");
    /* 始终重新挂载目标模块，确保拿到最新实例的导入接口（避免旧引用残留） */
    if (host && window.ZYExt && typeof window.ZYExt.mount === "function") {
      try { window.ZYExt.mount(d.tab, host); } catch (e) { ZYExt.util.toast("目标模块挂载失败：" + e.message, true); return; }
    }
    setTimeout(function () {
      fetch(url).then(function (r) { return r.blob(); }).then(function (blob) {
        if (dest === "video") {
          if (window.ZYExtVideoImport) { window.ZYExtVideoImport(blob, name); ZYExt.util.toast("已导入到视频合成时间轴"); }
          else ZYExt.util.toast("视频合成模块未就绪，请手动导入", true);
        } else if (dest === "parallax") {
          var fr = new FileReader();
          fr.onload = function () {
            if (window.ZYExtParallaxImport) { window.ZYExtParallaxImport(fr.result, name, "bg"); ZYExt.util.toast("已导入到视差海报（背景层）"); }
            else ZYExt.util.toast("视差海报模块未就绪，请手动导入", true);
          };
          fr.readAsDataURL(blob);
        } else if (dest === "product") {
          var fr2 = new FileReader();
          fr2.onload = function () {
            if (window.ZYExtProductImport) { window.ZYExtProductImport(fr2.result, name); ZYExt.util.toast("已导入到 3D 产品台"); }
            else ZYExt.util.toast("3D 产品台模块未就绪，请手动导入", true);
          };
          fr2.readAsDataURL(blob);
        }
      }).catch(function (e) { ZYExt.util.toast("导入失败：" + e.message, true); });
    }, 350);
  }
  function downloadFile(url, name) {
    fetch(url).then(function (r) { return r.blob(); }).then(function (b) {
      var u = URL.createObjectURL(b), a = document.createElement("a");
      a.href = u; a.download = name || ("comfy-" + Date.now()); a.click();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
    }).catch(function (e) { log("下载失败：" + e.message, "err"); });
  }
  function escapeHtml(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }

  function unmount() {
    destroyed = true;
    st.workflow = null; st.lastOutputs = []; st.busy = false;
    if (hostEl) hostEl.innerHTML = "";
    hostEl = null;
  }
})();
