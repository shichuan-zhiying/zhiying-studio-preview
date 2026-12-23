/* ============================================================================
 * 模块 4 · 群体预演  (复刻 666ghj/MiroFish 思路)
 * ----------------------------------------------------------------------------
 * 学习来源：666ghj/MiroFish（73k★ AGPL3，群体智能预测引擎，"预测万物"）
 * ── 许可声明（AGPLv3 合规边界）──
 * 本模块为【学习设计思路后的自创实现】（用画布自有 ZYExt 工具类与简单模拟器），
 * 未复制 MiroFish 的源代码。AGPL copyleft 针对代码复制/衍生作品，
 * 不针对功能思想；若未来直接复制其源码，则整个衍生作品须以 AGPLv3 开源。
 * 参考来源：https://github.com/666ghj/MiroFish (AGPLv3)
 * ──────────────────────────
 * 复刻的四个核心设计：
 *   1) 角色 persona：给每个参与方设"立场 + 性格 + 记忆"，
 *      而不是让模型自由发挥（MiroFish 给每个 agent 独立人格）
 *   2) 上帝视角 what-if 变量注入：运行时插入一个变量（政策/事件），
 *      看局势如何演化 —— "在数字沙盘里彩排未来"
 *   3) 双平台并行 + 一致性置信度：同场景跑两次，两次结论一致才高置信，
 *      用一致性代替单一预测（MiroFish 的置信度机制）
 *   4) 推演报告：从互动结果自动汇总为可决策的预测报告
 *
 * 与 MiroFish 的差异（诚实说明）：
 *   - MiroFish 是 Python 后端 + 上万 agent + OASIS 仿真 + Zep 记忆 +
 *     GraphRAG，是服务端世界模型；本模块是浏览器端的轻量沙盘，
 *     agent 数量、轮次有上限，目的是"低成本预演判断"而非大规模仿真。
 *   - 没有真 GraphRAG，"关系图谱"用简单的立场关联代替。
 * ============================================================================ */
(function () {
  "use strict";
  var U = ZYExt.util, S = U.store;

  var TRAIT_WORDS = ["理性", "激进", "保守", "谨慎", "务实", "情绪化", "怀疑", "从众", "开拓", "谨慎保守"];

  var state = S.get("swarm", null) || {
    topic: "",
    personas: [
      { id: "p1", name: "导演组", stance: "支持 3D 白模预演能减少翻车", trait: "务实" },
      { id: "p2", name: "渲染组", stance: "担心白模阶段成本过高、节奏拖慢", trait: "谨慎" },
      { id: "p3", name: "发行方", stance: "只关心成片出得快不快、观感够不够", trait: "从众" }
    ],
    scenario: "是否采用『先白模排戏、再交 Seedance 出片』的工作流",
    injections: [
      { id: "i1", label: "预算收紧 30%", desc: "可用制作预算被削减" },
      { id: "i2", label: "竞品已上线同类功能", desc: "同行已有白模预演工具" },
      { id: "i3", label: "Seedance 出片质量提升", desc: "正式出片成功率变高" }
    ],
    runs: []
  };

  function save() { S.set("swarm", state); }

  /* 轻量立场演化：用规则推演每个 persona 在注入变量下的倾向变化
     （不是真 LLM 群体仿真，是可解释的规则沙盘；接真 LLM 时替换本函数）
     seed 参数：同一注入变量可跑多次，用不同随机种子产生轻微差异，
     用于检验结论稳健性（双跑一致性）。不传 seed 则用固定规则。 */
  function simulate(injectionId, seed) {
    var inj = state.injections.filter(function (i) { return i.id === injectionId; })[0];
    /* 伪随机：用 seed 生成一个 0~1 的确定性随机数（seed 相同 → 结果相同） */
    function rnd() {
      if (seed == null) return 0; /* 无 seed：确定性规则 */
      var x = Math.sin(seed * 9301 + 49297) * 233280;
      return x - Math.floor(x);
    }
    var jitter = seed != null ? (rnd() * 0.2 - 0.1) : 0; /* ±0.1 轻微抖动 */
    var result = state.personas.map(function (p) {
      var shift = 0, reason = "";
      var s = (p.stance || "");
      if (inj.id === "i1") {
        if (s.indexOf("成本") >= 0 || p.trait === "谨慎" || p.trait === "保守") { shift = -1 + jitter; reason = "预算收紧放大了其成本顾虑"; }
        else if (p.trait === "务实") { shift = -0.5 + jitter; reason = "预算紧时更倾向省成本的方案"; }
        else { shift = 0 + jitter * 0.5; reason = "立场未受直接影响"; }
      } else if (inj.id === "i2") {
        if (p.trait === "从众" || p.trait === "开拓") { shift = 1 + jitter; reason = "竞品上线触发跟随/抢占心理"; }
        else if (p.trait === "激进") { shift = 1 + jitter; reason = "竞争压力促使其更支持抢先落地"; }
        else { shift = 0.5 + jitter; reason = "外部压力部分改变倾向"; }
      } else {
        if (s.indexOf("翻车") >= 0 || s.indexOf("减少") >= 0) { shift = 1 + jitter; reason = "出片质量提升强化了『先排戏』的收益"; }
        else { shift = -0.5 + jitter; reason = "出片变好使预演阶段的相对价值被稀释"; }
      }
      return { id: p.id, name: p.name, shift: shift, reason: reason };
    });
    var consensus = result.reduce(function (a, b) { return a + b.shift; }, 0) / (result.length || 1);
    return { at: Date.now(), injection: inj ? inj.label : "", rows: result, consensus: consensus };
  }

  function dualRun() {
    /* 双平台并行 + 一致性置信度：跑两次（注入不同随机种子，检验结论稳健性） */
    var seed1 = (Date.now() % 100000) + 1;
    var seed2 = seed1 + 7919; /* 质数偏移，保证两次种子不同 */
    var r1 = simulate(state.injections[0].id, seed1);
    var r2 = simulate(state.injections[0].id, seed2);
    var sameDir = (r1.consensus >= 0.2) === (r2.consensus >= 0.2);
    var confidence = sameDir ? "高（两次同向）" : "中（两次结论方向不一致，需谨慎）";
    state.runs.unshift({ at: Date.now(), base: "未注入基线", rows: r1.rows, consensus: r1.consensus, note: "" });
    state.runs = state.runs.slice(0, 30);
    var conf = { at: Date.now(), label: "双跑一致性", sameDir: sameDir, confidence: confidence };
    state.runs.unshift({ at: Date.now(), base: "一致性检验", dual: conf, rows: [], consensus: 0, note: confidence });
    save(); render();
    U.toast("双跑完成：" + confidence);
  }

  function inject(id, btn) {
    var r = simulate(id);
    state.runs.unshift({
      at: Date.now(), base: "注入：" + (state.injections.filter(function (i) { return i.id === id; })[0] || {}).label,
      rows: r.rows, consensus: r.consensus, note: ""
    });
    state.runs = state.runs.slice(0, 30);
    save(); render();
    U.toast("已推演变量：" + id);
  }

  var ROOT = null;
  function render() {
    var host = ROOT; if (!host) return;
    host.textContent = "";

    var wrap = U.el("div", { style: { display: "grid", gridTemplateColumns: "330px 1fr", gap: "16px", alignItems: "start" } });
    var left = U.el("div"), right = U.el("div");

    /* 左栏：场景 + 角色 */
    var scCard = U.card("推演场景", "MiroFish 入口：给一个种子 + 你的问题。这里定问题与参与方。");
    var topic = U.el("textarea", {
      placeholder: "要推演什么？例：是否上『白模预演』工作流",
      value: state.scenario,
      style: {
        width: "100%", minHeight: "48px", background: "#0d0d10", color: "#dfe3ea", fontSize: "12px",
        border: "1px solid rgba(255,255,255,.1)", borderRadius: "6px", padding: "8px",
        fontFamily: "inherit", lineHeight: "1.6", resize: "vertical"
      }
    });
    topic.oninput = function () { state.scenario = topic.value; save(); };
    scCard.appendChild(topic);
    left.appendChild(scCard);

    var ppl = U.card("参与方 persona", "复刻 MiroFish：每个 agent 有立场+性格，行为由人格驱动，不靠模型自由发挥。");
    state.personas.forEach(function (p) {
      var r = U.el("div", { style: { border: "1px solid rgba(255,255,255,.07)", borderRadius: "8px", padding: "9px", marginBottom: "8px", background: "#0f0f12" } });
      r.appendChild(U.el("div", { text: p.name, style: { fontSize: "12px", fontWeight: "600", color: "#dfe3ea" } }));
      r.appendChild(U.el("div", {
        text: p.stance, style: { fontSize: "10.5px", color: "#a9b0bd", marginTop: "3px", lineHeight: "1.6" }
      }));
      r.appendChild(U.el("div", {
        text: "性格：" + p.trait, style: { fontSize: "9.5px", color: "#8db6ff", marginTop: "4px" }
      }));
      ppl.appendChild(r);
    });
    ppl.appendChild(U.btn("＋ 新增参与方", function () {
      var n = prompt("参与方名称："); if (!n) return;
      var s = prompt("其初始立场：") || "";
      var t = prompt("性格标签（理性/激进/保守/谨慎/务实/情绪化/从众/开拓）：") || "务实";
      state.personas.push({ id: "p" + Date.now().toString(36), name: n, stance: s, trait: t });
      save(); render();
    }));
    left.appendChild(ppl);

    var injCard = U.card("上帝视角变量", "MiroFish 的 what-if：注入一个变量，看局势怎么变。");
    state.injections.forEach(function (i) {
      var b = U.btn("注入：" + i.label, function () { inject(i.id, b); });
      b.title = i.desc;
      injCard.appendChild(b);
    });
    injCard.appendChild(U.el("div", { style: { marginTop: "6px" } })).appendChild(U.btn("⚖ 双跑一致性检验", dualRun, "primary"));
    left.appendChild(injCard);

    /* 右栏：推演结果 + 报告 */
    var rep = U.card("推演结果与报告", "每次注入都生成参与方立场移动 + 共识度；双跑给一致性置信度。");
    if (!state.runs.length) {
      rep.appendChild(U.el("div", { text: "还没有推演记录。先注入一个变量。", style: { fontSize: "11px", color: "#5b6069" } }));
    } else {
      state.runs.forEach(function (run) {
        var r = U.el("div", { style: { border: "1px solid rgba(255,255,255,.07)", borderRadius: "8px", padding: "10px", marginBottom: "9px", background: "#0f0f12" } });
        var hd = U.el("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "7px" } });
        hd.appendChild(U.el("span", { text: run.base, style: { fontSize: "11.5px", fontWeight: "600", color: "#8db6ff" } }));
        if (run.consensus) {
          hd.appendChild(U.el("span", {
            text: "共识度 " + run.consensus.toFixed(2),
            style: { fontSize: "10px", color: run.consensus > 0 ? "#6ee7a8" : (run.consensus < 0 ? "#ff9c9c" : "#7b818e") }
          }));
        }
        if (run.note) hd.appendChild(U.el("span", { text: run.note, style: { fontSize: "10px", color: "#ffd94a" } }));
        hd.appendChild(U.el("span", { text: "", style: { flex: "1" } }));
        hd.appendChild(U.btn("删", function () {
          state.runs = state.runs.filter(function (x) { return x !== run; });
          save(); render();
        }, "warn"));
        r.appendChild(hd);
        if (run.rows && run.rows.length) {
          run.rows.forEach(function (row) {
            var dir = row.shift > 0 ? "↑ 更支持" : (row.shift < 0 ? "↓ 更反对" : "→ 不变");
            var dirColor = row.shift > 0 ? "#6ee7a8" : (row.shift < 0 ? "#ff9c9c" : "#7b818e");
            var lr = U.el("div", { style: { display: "flex", gap: "8px", marginBottom: "4px", fontSize: "10.5px" } });
            lr.appendChild(U.el("span", { text: row.name, style: { color: "#cfd4de", width: "64px", flex: "none" } }));
            lr.appendChild(U.el("span", { text: dir, style: { color: dirColor, width: "60px", flex: "none" } }));
            lr.appendChild(U.el("span", { text: row.reason, style: { color: "#7b818e", flex: "1" } }));
            r.appendChild(lr);
          });
        }
        rep.appendChild(r);
      });
    }
    right.appendChild(rep);

    /* 提示：本模块是规则沙盘 */
    right.appendChild(U.el("div", {
      html: '说明：本模块复刻 MiroFish 的<strong>上帝视角推演 + 一致性置信度</strong>设计，' +
        '但沙盘用<strong>可解释的规则</strong>（非真 LLM 群体仿真）驱动，agent 数/轮次有限。' +
        '接真 LLM 群体仿真时替换 <code>simulate()</code> 即可。',
      style: {
        padding: "10px 12px", background: "rgba(141,182,255,.06)", border: "1px solid rgba(141,182,255,.18)",
        borderRadius: "8px", fontSize: "10.5px", color: "#9aa0ac", lineHeight: "1.8", marginBottom: "10px"
      }
    }));

    wrap.appendChild(left); wrap.appendChild(right);
    host.appendChild(wrap);
  }

  ZYExt.register({
    id: "swarm",
    name: "群体预演",
    icon: "🐟",
    order: 93,
    mount: function (host) { ROOT = host; render(); }
  });
})();
