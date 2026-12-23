/* ============================================================================
 * 模块 3 · 证据账本  (复刻 REA / Reverse Engineer Anything 思路)
 * ----------------------------------------------------------------------------
 * 学习来源：morluto/rea（35万★ MIT，"Reverse Engineer Anything"）
 * ── 许可声明（MIT 合规）──
 * 本模块为【学习设计思路后的自创实现】，未复制 morluto/rea 的源代码；
 * 如需引用其源码，须保留原作者版权声明与 MIT 许可全文。
 * 参考来源：https://github.com/morluto/rea (MIT License)
 * ──────────────────────────
 * 它最值钱的不是反编译引擎，而是把"让模型说真话"写进类型系统的工程约束：
 *   1) 证据契约：每条结论带 confidence(observed/derived/inferred)
 *      + limitations 必填（不写局限就 schema 校验失败 —— 强迫诚实）
 *   2) 副作用自报：动作执行前声明 mutatesArtifact / mayAccessNetwork /
 *      mayShowUi / requiresRoot 等（CapabilityDescriptor）
 *   3) 残留未知账本：unk_ 前缀登记未解决问题，带状态机
 *      open / investigating / blocked / contradicted / resolved
 *
 * 本模块：把该"可信度治理"机制搬到画布——对任何生成结论/参考依据/
 * 判断，强制登记：结论 + 可信度 + 依据 + 局限 + 副作用。无局限不入库。
 * ============================================================================ */
(function () {
  "use strict";
  var U = ZYExt.util, S = U.store;

  var CONFIDENCE = [
    { v: "observed", name: "观察到", desc: "我亲眼看到 / 实测验证过" },
    { v: "derived", name: "推导", desc: "从已知事实推导得出" },
    { v: "inferred", name: "推断", desc: "我的推测，未经验证" }
  ];
  var EFFECTS = [
    { v: "mutatesArtifact", name: "改写产物" },
    { v: "launchesProcess", name: "启动进程" },
    { v: "mayShowUi", name: "弹出界面" },
    { v: "mayAccessNetwork", name: "访问网络" },
    { v: "mayWriteFilesystem", name: "写文件" },
    { v: "requiresRoot", name: "需权限" }
  ];
  var UNK_STATES = ["open", "investigating", "blocked", "contradicted", "resolved"];

  var state = S.get("evidence", null) || { entries: [], unknowns: [] };

  function save() { S.set("evidence", state); }
  function now() { return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" }); }

  /* ---- 证据契约校验（对应 REA 的 zod .strict()：局限必填） ---- */
  function validate(e) {
    var problems = [];
    if (!String(e.claim || "").trim()) problems.push("缺少结论");
    if (!CONFIDENCE.some(function (c) { return c.v === e.confidence; })) problems.push("可信度未选");
    if (!String(e.authority || "").trim()) problems.push("缺少依据来源");
    if (!Array.isArray(e.limitations) || !e.limitations.filter(function (s) { return String(s).trim(); }).length)
      problems.push("局限说明（limitations）必填——不写局限无法入库（REA 契约）");
    return problems;
  }

  /* ---- 表单 ---- */
  var form = { claim: "", confidence: "inferred", authority: "", limitation: "", effects: [] };

  function submit() {
    var entry = {
      id: "ev_" + Date.now().toString(36),
      claim: form.claim.trim(), confidence: form.confidence,
      authority: form.authority.trim(),
      limitations: form.limitation.split("\n").map(function (s) { return s.trim(); }).filter(Boolean),
      effects: form.effects, at: now()
    };
    var problems = validate(entry);
    if (problems.length) { U.toast("证据契约未通过：" + problems.join("；"), true); return; }
    state.entries.unshift(entry);
    state.entries = state.entries.slice(0, 200);
    form = { claim: "", confidence: "inferred", authority: "", limitation: "", effects: [] };
    save(); render(); U.toast("已登记证据 " + entry.id + "（" + CONFIDENCE.filter(function (c) { return c.v === entry.confidence; })[0].name + "）");
  }

  /* ---- 残留未知账本 ---- */
  function addUnknown(text) {
    if (!String(text).trim()) { U.toast("先填写未知项描述", true); return; }
    state.unknowns.unshift({
      id: "unk_" + String(state.unknowns.length + 1).padStart(2, "0"),
      text: String(text).trim(), status: "open",
      suggestion: "建议下一步：换个可核验的对照场景重测", at: now()
    });
    save(); render(); U.toast("已登记未知项");
  }
  function nextUnknownStatus(u) {
    var i = UNK_STATES.indexOf(u.status);
    u.status = UNK_STATES[(i + 1) % UNK_STATES.length];
    save(); render();
  }

  /* ---- 渲染 ---- */
  var ROOT = null;
  function confBadge(v) {
    var c = CONFIDENCE.filter(function (x) { return x.v === v; })[0] || CONFIDENCE[2];
    var color = v === "observed" ? "#6ee7a8" : v === "derived" ? "#8db6ff" : "#ffd94a";
    return '<span style="font-size:9.5px;padding:2px 7px;border-radius:4px;background:' + color + '18;color:' + color + ';border:1px solid ' + color + '44">' + c.name + "</span>";
  }

  function render() {
    var host = ROOT; if (!host) return;
    host.textContent = "";

    var top = U.el("div", { style: { display: "flex", gap: "12px", flexWrap: "wrap" } });
    var formCard = U.card("登记一条证据", "复刻 REA 的强制契约：结论 + 可信度 + 依据 + 局限（必填）。缺局限无法入库。");

    var f = U.el("div", { style: { display: "flex", flexDirection: "column", gap: "7px" } });

    f.appendChild(U.el("input", {
      value: form.claim, placeholder: "结论：例「出图节点比例回填来自 KSampler 上游」",
      style: { background: "#0d0d10", border: "1px solid rgba(255,255,255,.1)", borderRadius: "6px", padding: "8px", color: "#dfe3ea", fontSize: "11.5px" },
      oninput: function (e) { form.claim = e.target.value; }
    }));
    f.appendChild(U.el("input", {
      value: form.authority, placeholder: "依据来源：例「MOSS JSON 第 29 节点 widgets_values」",
      style: { background: "#0d0d10", border: "1px solid rgba(255,255,255,.1)", borderRadius: "6px", padding: "8px", color: "#dfe3ea", fontSize: "11.5px" },
      oninput: function (e) { form.authority = e.target.value; }
    }));
    f.appendChild(U.el("textarea", {
      value: form.limitation, placeholder: "局限（必填，可多行）：例 仅单场景验证；未测试并发",
      style: { background: "#0d0d10", border: "1px solid rgba(255,217,74,.3)", borderRadius: "6px", padding: "8px", color: "#ffd94a", fontSize: "11.5px", minHeight: "42px", resize: "vertical" },
      oninput: function (e) { form.limitation = e.target.value; }
    }));

    var confRow = U.el("div", { style: { display: "flex", gap: "6px", alignItems: "center" } });
    confRow.appendChild(U.el("span", { text: "可信度", style: { fontSize: "10px", color: "#7b818e" } }));
    CONFIDENCE.forEach(function (c) {
      confRow.appendChild(U.el("button", {
        type: "button", text: c.name, title: c.desc,
        style: { padding: "4px 10px", borderRadius: "6px", fontSize: "10.5px", cursor: "pointer", border: "1px solid " + (form.confidence === c.v ? "#4c8dff" : "rgba(255,255,255,.1)"), background: form.confidence === c.v ? "rgba(76,141,255,.15)" : "#1b1b20", color: form.confidence === c.v ? "#a9c6ff" : "#bfc2ca" },
        onclick: function () { form.confidence = c.v; render(); }
      }));
    });
    f.appendChild(confRow);

    var effRow = U.el("div", { style: { display: "flex", gap: "5px", flexWrap: "wrap", alignItems: "center" } });
    effRow.appendChild(U.el("span", { text: "副作用声明", style: { fontSize: "10px", color: "#7b818e" } }));
    EFFECTS.forEach(function (e) {
      var on = form.effects.indexOf(e.v) >= 0;
      effRow.appendChild(U.el("button", {
        type: "button", text: e.name,
        style: { padding: "3px 8px", borderRadius: "5px", fontSize: "9.5px", cursor: "pointer", border: "1px solid " + (on ? "#ff9c9c" : "rgba(255,255,255,.1)"), background: on ? "rgba(255,120,120,.14)" : "#1b1b20", color: on ? "#ff9c9c" : "#8e949f" },
        onclick: function () { var i = form.effects.indexOf(e.v); if (i >= 0) form.effects.splice(i, 1); else form.effects.push(e.v); render(); }
      }));
    });
    f.appendChild(effRow);

    f.appendChild(U.btn("提交登记", submit, "primary"));
    formCard.appendChild(f);
    top.appendChild(formCard);

    var listCard = U.card("证据清单（" + state.entries.length + "）", "observed 越多越可信；inferred 需要补实验降为 observed。");
    if (!state.entries.length) {
      listCard.appendChild(U.el("div", { text: "还没有证据记录", style: { fontSize: "10.5px", color: "#5b6069" } }));
    } else {
      state.entries.forEach(function (en) {
        var row = U.el("div", { style: { border: "1px solid rgba(255,255,255,.07)", borderRadius: "8px", padding: "9px", marginBottom: "7px", background: "#0f0f12" } });
        var hd = U.el("div", { style: { display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" } });
        hd.appendChild(U.el("span", { text: en.id, style: { fontSize: "9px", color: "#5b6069", fontFamily: "monospace" } }));
        hd.innerHTML += confBadge(en.confidence);
        hd.appendChild(U.el("span", { text: en.at, style: { fontSize: "9px", color: "#5b6069", marginLeft: "auto" } }));
        row.appendChild(hd);
        row.appendChild(U.el("div", { text: en.claim, style: { fontSize: "11.5px", color: "#dfe3ea", marginTop: "5px", lineHeight: "1.6" } }));
        row.appendChild(U.el("div", { text: "依据：" + en.authority, style: { fontSize: "10px", color: "#8db6ff", marginTop: "3px" } }));
        row.appendChild(U.el("div", { text: "局限：" + en.limitations.join("；"), style: { fontSize: "10px", color: "#ffd94a", marginTop: "3px" } }));
        if (en.effects && en.effects.length) {
          row.appendChild(U.el("div", {
            text: "副作用：" + en.effects.map(function (v) { return EFFECTS.filter(function (e) { return e.v === v; })[0] && EFFECTS.filter(function (e) { return e.v === v; })[0].name; }).filter(Boolean).join("、"),
            style: { fontSize: "10px", color: "#ff9c9c", marginTop: "3px" }
          }));
        }
        listCard.appendChild(row);
      });
    }
    top.appendChild(listCard);

    var unkCard = U.card("残留未知账本（" + state.unknowns.length + "）", "RE 的 unk_ 机制：没搞清的问题登记并跟踪状态机，不假装懂。");
    var um = U.el("div", { style: { display: "flex", gap: "6px", marginBottom: "9px" } });
    um.appendChild(U.el("input", {
      id: "zyUnkInput", placeholder: "登记一个未解问题：例 双角色遮挡时运镜是否出框",
      style: { flex: "1", background: "#0d0d10", border: "1px solid rgba(255,255,255,.1)", borderRadius: "6px", padding: "7px", color: "#dfe3ea", fontSize: "11px" }
    }));
    um.appendChild(U.btn("登记", function () { addUnknown(document.getElementById("zyUnkInput").value); }));
    unkCard.appendChild(um);
    state.unknowns.forEach(function (u) {
      var stColor = { open: "#ffd94a", investigating: "#8db6ff", blocked: "#ff9c9c", contradicted: "#ff8f8f", resolved: "#6ee7a8" }[u.status] || "#7b818e";
      var r = U.el("div", { style: { display: "flex", alignItems: "center", gap: "7px", marginBottom: "6px" } });
      r.appendChild(U.el("span", { text: u.id, style: { fontSize: "9px", color: "#5b6069", fontFamily: "monospace" } }));
      var st = U.el("button", {
        type: "button", text: u.status,
        style: { fontSize: "9px", padding: "2px 7px", borderRadius: "4px", border: "1px solid " + stColor + "55", background: stColor + "18", color: stColor, cursor: "pointer", fontFamily: "monospace" }
      });
      st.title = "点击切到下一状态：" + UNK_STATES[(UNK_STATES.indexOf(u.status) + 1) % UNK_STATES.length];
      st.onclick = function () { nextUnknownStatus(u); };
      r.appendChild(st);
      r.appendChild(U.el("span", { text: u.text, style: { fontSize: "10.5px", color: "#cfd4de", flex: "1" } }));
      unkCard.appendChild(r);
    });
    top.appendChild(unkCard);

    host.appendChild(top);
  }

  ZYExt.register({
    id: "evidence", name: "证据账本", icon: "⚖", order: 92,
    mount: function (host) { ROOT = host; render(); }
  });
})();
