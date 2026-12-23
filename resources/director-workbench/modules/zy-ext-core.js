/* ============================================================================
 * ZYExt · 画布扩展模块注册表（契约层）
 * ----------------------------------------------------------------------------
 * 作用：让独立的扩展模块（生产线 / 提示词实验室 / 证据账本 / 群体预演）
 *       以统一接口挂载到画布，互不冲突、可独立开关。
 *
 * 模块契约：
 *   ZYExt.register({
 *     id:       "pipeline",              // 唯一 id
 *     name:     "制片流水线",             // 导航显示名
 *     icon:     "▤",                     // 导航图标（SVG path 或字符）
 *     order:    90,                      // 导航排序
 *     mount:    function(host){ ... },   // 挂载到 host 元素（host 已清空）
 *     unmount:  function(){ ... }        // 可选：卸载清理
 *   })
 *
 * 模块内可直接使用 app.js 的全局底座（普通脚本同一词法作用域）：
 *   Config / Generator / Canvas / UI / Stage3D / Services / TaskQueue
 * ============================================================================ */
(function () {
  "use strict";

  var MODULES = [];
  var MOUNTED = null;
  var MOUNTED_HOST = null;

  function register(mod) {
    if (!mod || !mod.id || typeof mod.mount !== "function") {
      console.warn("[ZYExt] 模块契约不完整，已忽略：", mod && mod.id);
      return false;
    }
    var i = MODULES.findIndex(function (m) { return m.id === mod.id; });
    if (i >= 0) MODULES[i] = mod; else MODULES.push(mod);
    MODULES.sort(function (a, b) { return (a.order || 100) - (b.order || 100); });
    return true;
  }

  function list() { return MODULES.slice(); }

  function get(id) {
    for (var i = 0; i < MODULES.length; i++) if (MODULES[i].id === id) return MODULES[i];
    return null;
  }

  /* 挂载：把模块渲染进 host 容器 */
  function mount(id, host) {
    var m = get(id);
    if (!m) { console.warn("[ZYExt] 找不到模块：" + id); return false; }
    if (MOUNTED === m && MOUNTED_HOST === host && host.children.length) return true;
    if (MOUNTED && typeof MOUNTED.unmount === "function") {
      try { MOUNTED.unmount(); } catch (e) { console.warn("[ZYExt] 卸载失败", e); }
    }
    if(MOUNTED_HOST&&MOUNTED_HOST!==host)MOUNTED_HOST.replaceChildren();
    host.textContent = "";
    if(['motionStudio','livingPhoto','product3d','wallpaper3d','parallaxStudio'].includes(id))host.dataset.visualTool=id;else delete host.dataset.visualTool;
    try {
      m.mount(host);
      MOUNTED = m;
      MOUNTED_HOST = host;
      window.ZYVisualLayout?.attach(host);
      window.ZYExtLedger?.record('tool.open', {tool:id});
      return true;
    } catch (e) {
      console.error("[ZYExt] 模块挂载失败：" + id, e);
      host.innerHTML =
        '<div style="padding:32px;color:#ff8f8f;font:13px/1.7 system-ui">' +
        "模块加载失败：" + (util.esc(e && e.message ? e.message : e)) + "</div>";
      return false;
    }
  }

  /* 通用小工具：供各模块复用（避免各写一套） */
  var util = {
    /* 创建元素：el("div.cls#id", {attr}, [children|text]) */
    el: function (sel, attrs, children) {
      var m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel || "div");
      var tag = (m && m[1]) || "div";
      var node = document.createElement(tag);
      var rest = (m && m[2]) || "";
      rest.replace(/([.#])([\w-]+)/g, function (_, t, v) {
        if (t === ".") node.classList.add(v); else node.id = v;
        return "";
      });
      if (attrs) Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null) return;
        if (k === "text") node.textContent = v;
        else if (k === "html") node.innerHTML = v;
        else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
        else if (k.slice(0, 2) === "on" && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v);
      });
      if (children != null) {
        (Array.isArray(children) ? children : [children]).forEach(function (c) {
          if (c == null) return;
          node.appendChild(typeof c === "string" ? document.createTextNode(c) : c);
        });
      }
      return node;
    },
    esc: function (s) {
      return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
        return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
      });
    },
    /* 统一存储（带命名空间，避免污染） */
    store: {
      get: function (k, d) {
        try { var v = localStorage.getItem("zyext_" + k); return v == null ? d : JSON.parse(v); }
        catch (e) { return d; }
      },
      set: function (k, v) {
        try { localStorage.setItem("zyext_" + k, JSON.stringify(v)); return true; }
        catch (e) { return false; }
      }
    },
    /* 统一 toast（复用画布已有的 toast，没有则降级） */
    toast: function (msg, isErr) {
      try {
        if (typeof window.toast === "function") return window.toast(msg, isErr);
      } catch (e) { /* ignore */ }
      console.log("[ZYExt]", msg);
    },
    /* 统一卡片样式（各模块共用，保证视觉一致） */
    card: function (title, sub) {
      var c = util.el("div.zyx-card", {
        style: {
          background: "#131316", border: "1px solid rgba(255,255,255,.08)",
          borderRadius: "10px", padding: "14px", marginBottom: "10px"
        }
      });
      if (title) c.appendChild(util.el("div", {
        text: title,
        style: { fontSize: "12.5px", fontWeight: "600", color: "#dfe3ea", marginBottom: sub ? "4px" : "10px" }
      }));
      if (sub) c.appendChild(util.el("div", {
        text: sub,
        style: { fontSize: "10.5px", color: "#7b818e", lineHeight: "1.65", marginBottom: "10px" }
      }));
      return c;
    },
    btn: function (label, onClick, kind) {
      var colors = {
        primary: { bg: "#1655e0", bd: "#1655e0", fg: "#fff" },
        ghost: { bg: "transparent", bd: "rgba(255,255,255,.14)", fg: "#c9cdd5" },
        warn: { bg: "rgba(200,90,60,.18)", bd: "rgba(220,120,90,.4)", fg: "#ffb59c" }
      };
      var c = colors[kind || "ghost"];
      return util.el("button", {
        type: "button", text: label,
        style: {
          padding: "7px 14px", borderRadius: "7px", border: "1px solid " + c.bd,
          background: c.bg, color: c.fg, fontSize: "11.5px", cursor: "pointer",
          fontFamily: "inherit", marginRight: "6px", marginBottom: "6px"
        },
        onclick: onClick
      });
    },
    /* 调用预留 AI 接口（走画布已有的多通道 LLM） */
    aiText: async function (system, user) {
      if(!window.ZYCreditsGateway)throw new Error('积分服务尚未加载，已阻止模型调用');
      return ZYCreditsGateway.text(system,user);

    }
  };

  window.ZYExt = { register: register, list: list, get: get, mount: mount, unmountCurrent:function(){MOUNTED?.unmount?.();MOUNTED_HOST?.replaceChildren();MOUNTED=null;MOUNTED_HOST=null;}, util: util, MOUNTED: function () { return MOUNTED; } };
  console.log("[ZYExt] 契约层就绪");
})();
