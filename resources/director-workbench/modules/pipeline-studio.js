/* ============================================================================
 * 模块 1 · 制片流水线  (复刻 OpenMontage 思路)
 * ----------------------------------------------------------------------------
 * 学习来源：calesthio/OpenMontage（62k★ AGPLv3，开源 Agentic 视频制片系统）
 * ── 许可声明（AGPLv3 合规边界）──
 * 本模块为【学习设计思路后的自创实现】（用画布自有 ZYExt 工具类与状态机），
 * 未复制 OpenMontage 的源代码。AGPL copyleft 针对代码复制/衍生作品，
 * 不针对功能思想；若未来直接复制其源码，则整个衍生作品须以 AGPLv3 开源。
 * 参考来源：https://github.com/calesthio/OpenMontage (AGPLv3)
 * ──────────────────────────
 * 复刻的四个核心设计：
 *   1) 七阶段流水线 research→proposal→script→scene_plan→assets→edit→compose
 *      （每阶段有"输入/产出/验收标准"，状态可保存、可回放，而非一把梭）
 *   2) 质量门（Quality Gate）：每阶段产出必须过检查才能进入下一阶段
 *   3) 预算闸门（Budget Gate）：默认 10 元封顶，单笔 >0.5 元需人工批准
 *   4) Backlot 实时看板：阶段进度灯 + 当前产出预览 + 费用明细
 *
 * 与 OpenMontage 的差异（诚实说明）：
 *   - 它用 Python + Remotion + FFmpeg 真渲染；本模块是纯前端编排层，
 *     真正出片交给画布已有的 Generator / Seedance 通道。
 *   - 它没有中央编排器（AI 助手即编排器）；本模块用状态机显式编排，
 *     更适合浏览器里可视化追踪。
 * ============================================================================ */
(function () {
  "use strict";
  var U = ZYExt.util, S = U.store;

  var STAGES = [
    { id: "research", name: "选题调研", icon: "①", out: "调研结论 + 参考坐标", gate: "至少 3 条可核验的参考依据" },
    { id: "proposal", name: "方案提案", icon: "②", out: "2-3 个差异化方案", gate: "每个方案含风格/时长/成本估算" },
    { id: "script", name: "脚本撰写", icon: "③", out: "分场脚本 + 旁白", gate: "每场有画面描述与时长" },
    { id: "scene_plan", name: "分镜规划", icon: "④", out: "逐镜分镜表", gate: "镜头数与总时长对得上" },
    { id: "assets", name: "素材生成", icon: "⑤", out: "图像/视频/配音资产", gate: "关键镜头素材齐备" },
    { id: "edit", name: "剪辑编排", icon: "⑥", out: "时间线 + 转场", gate: "无空镜、无超时长" },
    { id: "compose", name: "合成交付", icon: "⑦", out: "成片 + 自检报告", gate: "ffprobe 类自检通过" }
  ];

  var BUDGET_CAP = 10;      // 预算封顶（元）
  var APPROVE_LINE = 0.5;   // 单笔需批准阈值

  var state = S.get("pipeline", null) || {
    title: "",
    brief: "",
    stage: 0,
    stages: {},       // { [id]: { status, output, note, at } }
    spend: 0,
    approvals: [],    // 待批准
    log: []
  };

  function save() { S.set("pipeline", state); }

  function stageState(id) {
    return state.stages[id] || { status: "idle", output: "", note: "" };
  }

  function setStage(id, patch) {
    state.stages[id] = Object.assign(stageState(id), patch, { at: Date.now() });
    save();
  }

  /* 阶段推进（带质量门检查） */
  function canAdvance(idx) {
    var st = stageState(STAGES[idx].id);
    if (st.status !== "done") return "该阶段尚未完成，先产出内容";
    if (!String(st.output || "").trim()) return "产出为空，无法通过质量门";
    return null;
  }

  function advance() {
    if (state.stage >= STAGES.length - 1) { U.toast("已是最后阶段"); return; }
    var err = canAdvance(state.stage);
    if (err) { U.toast("质量门未通过：" + err, true); return; }
    state.stage++;
    save(); render(); U.toast("已进入阶段：" + STAGES[state.stage].name);
  }

  /* 预算闸门 */
  function spend(amount, reason) {
    if (state.spend + amount > BUDGET_CAP) {
      U.toast("预算闸门拦截：将超出 " + BUDGET_CAP + " 元封顶", true);
      return false;
    }
    if (amount >= APPROVE_LINE) {
      state.approvals.push({ amount: amount, reason: reason || "", at: Date.now() });
      save(); render();
      U.toast("单笔 " + amount + " 元已达批准线，请在「待批准」中确认");
      return false;
    }
    state.spend += amount;
    save(); render();
    return true;
  }

  function approve(i) {
    var a = state.approvals.splice(i, 1)[0];
    if (!a) return;
    state.spend += a.amount;
    save(); render();
    U.toast("已批准 " + a.amount + " 元");
  }

  /* 用 AI 生成某阶段产出（走画布预留的多通道 AI 接口） */
  async function generateStage(idx, btn) {
    var st = STAGES[idx];
    if (!state.brief && idx === 0) { U.toast("先填写创意简报", true); return; }
    var old = btn.textContent; btn.disabled = true; btn.textContent = "生成中…";
    try {
      var sys = "你是专业影视制片流程助手。只输出该阶段的正式产出，不要解释过程。";
      var user = [
        "创意简报：" + (state.brief || "（空）"),
        "当前阶段：" + st.name,
        "本阶段应产出：" + st.out,
        "验收标准：" + st.gate,
        "已完成的前序阶段：" + STAGES.slice(0, idx).map(function (s) {
          return s.name + "=" + String(stageState(s.id).output || "").slice(0, 300);
        }).join("\n") || "无",
        "请直接给出本阶段产出（300 字以内，条理清晰）。"
      ].join("\n");
      var out = (await U.aiText(sys, user)).trim();
      setStage(st.id, { status: "done", output: out });
      state.log.push({ at: Date.now(), text: "生成阶段：" + st.name });
      save(); render();
      U.toast("阶段产出已生成：" + st.name);
    } catch (e) {
      U.toast("生成失败：" + (e && e.message || e), true);
    } finally {
      btn.disabled = false; btn.textContent = old;
    }
  }

  function reset() {
    if (!confirm("清空整条流水线？")) return;
    state = { title: "", brief: "", stage: 0, stages: {}, spend: 0, approvals: [], log: [] };
    save(); render();
  }

  var ROOT = null; /* 由 mount 注入，避免多模块共用同一容器互相覆盖 */
  function render() {
    var host = ROOT;
    if (!host) return;
    host.textContent = "";

    var wrap = U.el("div", { style: { display: "grid", gridTemplateColumns: "1fr 320px", gap: "16px", alignItems: "start" } });
    var left = U.el("div");
    var right = U.el("div");

    /* ===== 顶部：简报 ===== */
    var head = U.card("制片简报", "OpenMontage 的入口是一句话需求。这里先定简报，后续七阶段都围绕它展开。");
    var ta = U.el("textarea", {
      placeholder: "例：做一条 60 秒的动画解说，讲清楚 AI 白模预演怎么减少抽卡浪费",
      style: {
        width: "100%", minHeight: "72px", background: "#0d0d10", color: "#dfe3ea",
        border: "1px solid rgba(255,255,255,.1)", borderRadius: "7px", padding: "9px",
        fontSize: "12px", lineHeight: "1.7", fontFamily: "inherit", resize: "vertical"
      }
    });
    ta.value = state.brief || "";
    ta.oninput = function () { state.brief = ta.value; save(); };
    head.appendChild(ta);
    var capRow = U.el("div", { style: { display: "flex", gap: "8px", marginTop: "8px", alignItems: "center" } });
    capRow.appendChild(U.el("span", {
      text: "预算 " + state.spend.toFixed(2) + " / " + BUDGET_CAP + " 元",
      style: { fontSize: "11px", color: state.spend > BUDGET_CAP * 0.8 ? "#ffb59c" : "#7b818e" }
    }));
    capRow.appendChild(U.el("span", { text: "·", style: { color: "#3a3f4a" } }));
    capRow.appendChild(U.el("span", {
      text: "单笔 ≥" + APPROVE_LINE + " 元需批准",
      style: { fontSize: "11px", color: "#7b818e" }
    }));
    head.appendChild(capRow);
    left.appendChild(head);

    /* ===== 七阶段 ===== */
    var pipeCard = U.card("七阶段流水线", "每阶段产出必须过质量门才能推进；状态自动保存，可随时回到任意阶段。");
    STAGES.forEach(function (st, idx) {
      var s = stageState(st.id);
      var isCur = idx === state.stage;
      var done = s.status === "done";

      var row = U.el("div", {
        style: {
          border: "1px solid " + (isCur ? "rgba(91,147,255,.45)" : "rgba(255,255,255,.07)"),
          background: isCur ? "rgba(22,85,224,.10)" : "#0f0f12",
          borderRadius: "8px", padding: "10px", marginBottom: "7px"
        }
      });

      var hd = U.el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
      hd.appendChild(U.el("span", {
        text: st.icon, style: { fontSize: "13px", color: done ? "#6ee7a8" : (isCur ? "#8db6ff" : "#5b6069") }
      }));
      hd.appendChild(U.el("span", {
        text: st.name,
        style: { fontSize: "12px", fontWeight: "600", color: done ? "#c8e9d6" : "#cfd4de", flex: "1" }
      }));
      hd.appendChild(U.el("span", {
        text: done ? "✓ 已通过" : (isCur ? "进行中" : "待开始"),
        style: { fontSize: "10px", color: done ? "#6ee7a8" : (isCur ? "#8db6ff" : "#5b6069") }
      }));
      row.appendChild(hd);

      row.appendChild(U.el("div", {
        text: "产出：" + st.out + "　|　门禁：" + st.gate,
        style: { fontSize: "10px", color: "#6a707c", marginTop: "5px", lineHeight: "1.6" }
      }));

      if (s.output) {
        row.appendChild(U.el("div", {
          text: s.output,
          style: {
            fontSize: "11px", color: "#a9b0bd", marginTop: "7px", padding: "8px",
            background: "#0b0b0e", borderRadius: "6px", lineHeight: "1.7",
            maxHeight: "120px", overflow: "auto", whiteSpace: "pre-wrap"
          }
        }));
      }

      if (isCur || done) {
        var act = U.el("div", { style: { marginTop: "8px" } });
        var gb = U.btn(done ? "重新生成" : "AI 生成产出", null, "primary");
        gb.onclick = function () { generateStage(idx, gb); };
        act.appendChild(gb);
        if (done) {
          var edit = U.btn("手动编辑", function () {
            var v = prompt("编辑产出：", s.output || "");
            if (v != null) { setStage(st.id, { status: "done", output: v }); render(); }
          });
          act.appendChild(edit);
        }
        row.appendChild(act);
      }

      pipeCard.appendChild(row);
    });

    var ctrl = U.el("div", { style: { marginTop: "10px" } });
    ctrl.appendChild(U.btn("▶ 推进到下一阶段", advance, "primary"));
    ctrl.appendChild(U.btn("清空流水线", reset, "warn"));
    pipeCard.appendChild(ctrl);
    left.appendChild(pipeCard);

    /* ===== 右栏：Backlot 看板 ===== */
    var back = U.card("Backlot 实时看板", "复刻 OpenMontage 的进度灯 + 费用明细：像看直播一样看制片进行到哪。");
    STAGES.forEach(function (st, idx) {
      var s = stageState(st.id);
      var dot = s.status === "done" ? "#6ee7a8" : (idx === state.stage ? "#ffd94a" : "#3a3f4a");
      var line = U.el("div", { style: { display: "flex", alignItems: "center", gap: "7px", marginBottom: "5px" } });
      line.appendChild(U.el("span", {
        style: {
          width: "7px", height: "7px", borderRadius: "50%", background: dot,
          boxShadow: idx === state.stage ? "0 0 8px " + dot : "none", flex: "none"
        }
      }));
      line.appendChild(U.el("span", {
        text: st.name, style: { fontSize: "10.5px", color: s.status === "done" ? "#a9b0bd" : "#6a707c" }
      }));
      back.appendChild(line);
    });
    var prog = Math.round((STAGES.filter(function (s) { return stageState(s.id).status === "done"; }).length / STAGES.length) * 100);
    back.appendChild(U.el("div", {
      text: "整体进度 " + prog + "%",
      style: { fontSize: "11px", color: "#8db6ff", marginTop: "8px", fontWeight: "600" }
    }));
    right.appendChild(back);

    /* 待批准 */
    if (state.approvals.length) {
      var ap = U.card("待批准支出", "单笔 ≥" + APPROVE_LINE + " 元的动作需人工确认（复刻 OpenMontage 预算闸门）。");
      state.approvals.forEach(function (a, i) {
        var r = U.el("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" } });
        r.appendChild(U.el("span", {
          text: a.amount.toFixed(2) + " 元 · " + (a.reason || "未说明"),
          style: { fontSize: "10.5px", color: "#ffb59c", flex: "1" }
        }));
        r.appendChild(U.btn("批准", function () { approve(i); }));
        ap.appendChild(r);
      });
      right.appendChild(ap);
    }

    /* 操作日志 */
    var lg = U.card("制片日志", "每次阶段生成都会留痕，可复盘。");
    if (!state.log.length) {
      lg.appendChild(U.el("div", { text: "暂无记录", style: { fontSize: "10.5px", color: "#5b6069" } }));
    } else {
      state.log.slice(-8).reverse().forEach(function (l) {
        var d = new Date(l.at);
        lg.appendChild(U.el("div", {
          text: (d.getMonth() + 1) + "/" + d.getDate() + " " + d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0") + "  " + l.text,
          style: { fontSize: "10px", color: "#7b818e", lineHeight: "1.8" }
        }));
      });
    }
    right.appendChild(lg);

    wrap.appendChild(left); wrap.appendChild(right);
    host.appendChild(wrap);

    /* 记录一次花费（示例按钮，接真实通道时用） */
    var spendCard = U.card("费用记录", "接真实生成通道后，每次调用都在这里记账。");
    spendCard.appendChild(U.btn("记一笔 0.3 元（直接过）", function () { spend(0.3, "单张图生成"); }));
    spendCard.appendChild(U.btn("记一笔 1.2 元（需批准）", function () { spend(1.2, "视频片段生成"); }));
    right.appendChild(spendCard);
  }

  ZYExt.register({
    id: "pipeline",
    name: "制片流水线",
    icon: "▤",
    order: 90,
    mount: function (host) {
      ROOT = host;
      render();
    }
  });
})();
