/* ============================================================================
 * 模块 2 · 提示词实验室  (复刻 linshenkx/prompt-optimizer 思路)
 * ----------------------------------------------------------------------------
 * 学习来源：linshenkx/prompt-optimizer（39k★ AGPL3，Web/桌面/扩展/Docker 四形态 + MCP）
 * ── 许可声明（AGPLv3 合规边界）──
 * 本模块为【学习设计思路后的自创实现】（用画布自有 AI 通道与结构化评分卡），
 * 未复制 prompt-optimizer 的源代码。AGPL copyleft 针对代码复制/衍生作品，
 * 不针对功能思想；若未来直接复制其源码，则整个衍生作品须以 AGPLv3 开源。
 * 参考来源：https://github.com/linshenkx/prompt-optimizer (AGPLv3)
 * ──────────────────────────
 * 复刻的四个核心设计：
 *   1) 不只改写，而是"优化 → 对比 → 评分"闭环：改完要证明真的更好
 *   2) 多轮迭代（可连续优化，而非一次成型）
 *   3) 系统提示词 / 用户提示词 双模式
 *   4) 图像提示词专属模式（文生图 / 图生图）
 *
 * 与 prompt-optimizer 的差异（诚实说明）：
 *   - 它是独立的完整应用（自己的模型管理、Prompt Garden 库）；
 *     本模块嵌入画布，复用画布已有的 AI 通道与提示词库。
 *   - 它的评分靠人工标注 + 模型自评；本模块用"结构化自评 + 可复现评分卡"，
 *     并明确标注这是启发式评分，不是客观质量结论。
 * ============================================================================ */
(function () {
  "use strict";
  var U = ZYExt.util, S = U.store;

  var state = S.get("promptlab", null) || {
    mode: "image",        // image | text | system
    input: "",
    rounds: [],           // [{ at, version, score, dims, text }]
    assets: []            // 存为可复用资产
  };

  function save() { S.set("promptlab", state); }

  /* 评分卡：把"更好的提示词"拆成可核对的维度（复刻 prompt-optimizer 评测思路） */
  var DIMS = [
    { id: "subject", name: "主体明确", hint: "主体/对象是否具体到可画" },
    { id: "action", name: "动作姿态", hint: "有无动作、姿态、状态描述" },
    { id: "camera", name: "构图运镜", hint: "机位、景别、构图信息" },
    { id: "light", name: "光线色彩", hint: "光源方向、色调、氛围" },
    { id: "style", name: "风格质感", hint: "风格、媒材、质感词" },
    { id: "negative", name: "负向约束", hint: "有无排除项，避免翻车" }
  ];

  /* 启发式评分（纯规则，不调模型，可离线跑，结果可复现） */
  function scoreText(txt) {
    var t = String(txt || "");
    var hit = {
      subject: /(人物|少女|少年|男子|女子|猫|狗|建筑|城市|街道|山|海|房间|产品|机器|角色)/.test(t),
      action: /(奔跑|站立|行走|坐着|挥手|转身|跳|飞|抱|握|望向|低垂|伸手)/.test(t),
      camera: /(特写|近景|中景|远景|全景|俯拍|仰拍|平视|推|拉|摇|移|跟拍|广角|长焦|构图|居中|三分)/.test(t),
      light: /(光|逆光|侧光|顶光|柔光|阴影|黄昏|清晨|夜晚|霓虹|暖色|冷色|色调)/.test(t),
      style: /(风格|写实|插画|扁平|水彩|油画|电影感|胶片|赛博|国风|3D|渲染|质感)/.test(t),
      negative: /(不要|避免|排除|无水印|无文字|负向|禁止)/.test(t)
    };
    var dims = DIMS.map(function (d) {
      return { id: d.id, name: d.name, hit: !!hit[d.id] };
    });
    var got = dims.filter(function (d) { return d.hit; }).length;
    var lenScore = Math.min(20, Math.round(t.length / 12));
    return {
      score: Math.round((got / DIMS.length) * 80 + lenScore),
      dims: dims,
      length: t.length,
      got: got
    };
  }

  var SYS = {
    image: "你是资深 AI 绘画提示词工程师。把用户描述改写为高质量中文绘画提示词，覆盖：主体、动作姿态、构图运镜、光线色彩、风格质感、负向约束。只输出提示词正文，不要解释、不要引号、不要分段，150 字以内。",
    text: "你是资深提示词工程师。把用户的请求改写为清晰、结构化、约束明确的高质量提示词：说明目标、给出上下文、明确输出格式与边界。只输出改写后的提示词，不要解释，200 字以内。",
    system: "你是系统提示词架构师。把用户的角色描述改写为专业的 system prompt：明确身份、能力边界、输出规范、拒答原则、语气风格。只输出 system prompt 正文，不要解释，250 字以内。"
  };

  async function optimize(btn) {
    var raw = state.input.trim();
    if (!raw) { U.toast("先写下你的原始提示词", true); return; }
    var old = btn.textContent; btn.disabled = true; btn.textContent = "优化中…";
    try {
      var before = scoreText(raw);
      var extra = "";
      if (state.rounds.length) {
        var last = state.rounds[state.rounds.length - 1];
        var weak = last.dims.filter(function (d) { return !d.hit; }).map(function (d) { return d.name; });
        if (weak.length) extra = "上一版缺失的维度（请补强）：" + weak.join("、");
      }
      var out = (await U.aiText(SYS[state.mode], raw + (extra ? "\n\n" + extra : "")))
        .replace(/^["'\s]+|["'\s]+$/g, "").trim();
      if (!out) throw new Error("模型返回为空");
      var after = scoreText(out);
      state.rounds.push({
        at: Date.now(), version: state.rounds.length + 1,
        score: after.score, dims: after.dims, text: out,
        beforeScore: before.score, beforeDims: before.dims
      });
      save(); render();
      U.toast("第 " + state.rounds.length + " 轮优化完成：评分 " + before.score + " → " + after.score);
    } catch (e) {
      U.toast("优化失败：" + (e && e.message || e), true);
    } finally {
      btn.disabled = false; btn.textContent = old;
    }
  }

  function useInComposer(text) {
    var ta = document.getElementById("prompt");
    if (ta) {
      ta.value = text;
      ta.dispatchEvent(new Event("input", { bubbles: true }));
      U.toast("已填入对话框提示词");
      try { UI.go("create"); } catch (e) { /* ignore */ }
    } else {
      U.toast("找不到创作对话框", true);
    }
  }

  function saveAsset(text, score) {
    state.assets.unshift({ at: Date.now(), text: text, score: score, mode: state.mode });
    state.assets = state.assets.slice(0, 50);
    save(); render();
    U.toast("已存为提示词资产");
  }

  var ROOT = null; /* 由 mount 注入，避免多模块共用同一容器互相覆盖 */
  function render() {
    var host = ROOT;
    if (!host) return;
    host.textContent = "";

    var wrap = U.el("div", { style: { display: "grid", gridTemplateColumns: "1fr 330px", gap: "16px", alignItems: "start" } });
    var left = U.el("div"), right = U.el("div");

    /* 输入区 */
    var inCard = U.card("原始提示词", "复刻 prompt-optimizer 的入口：先给原始描述，再跑优化并对比评分。");
    var tabs = U.el("div", { style: { display: "flex", gap: "6px", marginBottom: "9px", flexWrap: "wrap" } });
    [["image", "图像提示词"], ["text", "文本提示词"], ["system", "系统提示词"]].forEach(function (p) {
      var on = state.mode === p[0];
      var b = U.el("button", {
        type: "button", text: p[1],
        style: {
          padding: "5px 11px", borderRadius: "6px", fontSize: "11px", cursor: "pointer", fontFamily: "inherit",
          border: "1px solid " + (on ? "rgba(91,147,255,.5)" : "rgba(255,255,255,.1)"),
          background: on ? "rgba(22,85,224,.2)" : "transparent",
          color: on ? "#8db6ff" : "#8e949f"
        },
        onclick: function () { state.mode = p[0]; save(); render(); }
      });
      tabs.appendChild(b);
    });
    inCard.appendChild(tabs);

    var ta = U.el("textarea", {
      placeholder: state.mode === "image"
        ? "例：一个少女在雪夜奔跑"
        : (state.mode === "system" ? "例：你是电商客服助手" : "例：帮我写一条产品发布文案"),
      style: {
        width: "100%", minHeight: "86px", background: "#0d0d10", color: "#dfe3ea",
        border: "1px solid rgba(255,255,255,.1)", borderRadius: "7px", padding: "9px",
        fontSize: "12px", lineHeight: "1.7", fontFamily: "inherit", resize: "vertical"
      }
    });
    ta.value = state.input || "";
    ta.oninput = function () { state.input = ta.value; save(); };
    inCard.appendChild(ta);

    /* 实时基线评分 */
    var base = scoreText(state.input);
    var bar = U.el("div", { style: { marginTop: "8px", display: "flex", alignItems: "center", gap: "8px" } });
    bar.appendChild(U.el("span", { text: "原始评分 " + base.score, style: { fontSize: "11px", color: "#7b818e" } }));
    DIMS.forEach(function (d) {
      var hv = base.dims.filter(function (x) { return x.id === d.id; })[0];
      bar.appendChild(U.el("span", {
        title: d.name + (hv && hv.hit ? " ✓" : " ✗"),
        style: {
          width: "8px", height: "8px", borderRadius: "2px", flex: "none",
          background: hv && hv.hit ? "#6ee7a8" : "#2a2d35"
        }
      }));
    });
    inCard.appendChild(bar);

    var go = U.btn("✨ 优化（第 " + (state.rounds.length + 1) + " 轮）", null, "primary");
    go.onclick = function () { optimize(go); };
    inCard.appendChild(U.el("div", { style: { marginTop: "9px" } })).appendChild(go);
    left.appendChild(inCard);

    /* 对比结果 */
    if (state.rounds.length) {
      var cmp = U.card("优化对比", "复刻 prompt-optimizer 的核心价值：不只给新版本，还要能对比、能评分、能证明确实更好。");
      state.rounds.slice().reverse().forEach(function (r) {
        var row = U.el("div", {
          style: {
            border: "1px solid rgba(255,255,255,.07)", borderRadius: "8px",
            padding: "10px", marginBottom: "8px", background: "#0f0f12"
          }
        });
        var hd = U.el("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "6px" } });
        hd.appendChild(U.el("span", { text: "v" + r.version, style: { fontSize: "10px", color: "#8db6ff", fontWeight: "600" } }));
        var delta = r.score - (r.beforeScore || 0);
        hd.appendChild(U.el("span", {
          text: (r.beforeScore || 0) + " → " + r.score + "（" + (delta >= 0 ? "+" : "") + delta + "）",
          style: { fontSize: "10.5px", color: delta > 0 ? "#6ee7a8" : (delta < 0 ? "#ff9c9c" : "#7b818e") }
        }));
        hd.appendChild(U.el("span", { text: "", style: { flex: "1" } }));
        hd.appendChild(U.btn("填入对话框", function () { useInComposer(r.text); }, "primary"));
        hd.appendChild(U.btn("存为资产", function () { saveAsset(r.text, r.score); }));
        row.appendChild(hd);

        row.appendChild(U.el("div", {
          text: r.text,
          style: {
            fontSize: "11.5px", color: "#c9cdd5", lineHeight: "1.75", padding: "8px",
            background: "#0b0b0e", borderRadius: "6px", whiteSpace: "pre-wrap"
          }
        }));

        var dimRow = U.el("div", { style: { display: "flex", gap: "5px", marginTop: "7px", flexWrap: "wrap" } });
        (r.dims || []).forEach(function (d) {
          dimRow.appendChild(U.el("span", {
            text: d.name,
            style: {
              fontSize: "9.5px", padding: "2px 7px", borderRadius: "4px",
              background: d.hit ? "rgba(110,231,168,.13)" : "rgba(255,120,120,.1)",
              color: d.hit ? "#6ee7a8" : "#ff9c9c"
            }
          }));
        });
        row.appendChild(dimRow);
        cmp.appendChild(row);
      });
      left.appendChild(cmp);
    }

    /* 右栏：维度说明 + 资产 */
    var dimCard = U.card("评分维度（启发式）", "六维覆盖：主体/动作/构图/光线/风格/负向。这是可复现的规则评分，用于快速自查，不代表客观质量结论。");
    DIMS.forEach(function (d) {
      dimCard.appendChild(U.el("div", {
        text: "· " + d.name + " — " + d.hint,
        style: { fontSize: "10.5px", color: "#7b818e", lineHeight: "1.9" }
      }));
    });
    right.appendChild(dimCard);

    var asCard = U.card("提示词资产", "复刻 Prompt Garden：把好用的提示词存下来复用。");
    if (!state.assets.length) {
      asCard.appendChild(U.el("div", { text: "还没有资产", style: { fontSize: "10.5px", color: "#5b6069" } }));
    } else {
      state.assets.slice(0, 10).forEach(function (a) {
        var r = U.el("div", { style: { marginBottom: "7px" } });
        r.appendChild(U.el("div", {
          text: a.text.slice(0, 60) + (a.text.length > 60 ? "…" : ""),
          style: { fontSize: "10.5px", color: "#a9b0bd", lineHeight: "1.6", marginBottom: "3px" }
        }));
        var b = U.el("div");
        b.appendChild(U.btn("填入", function () { useInComposer(a.text); }));
        b.appendChild(U.btn("删", function () {
          state.assets = state.assets.filter(function (x) { return x !== a; });
          save(); render();
        }, "warn"));
        r.appendChild(b);
        asCard.appendChild(r);
      });
    }
    right.appendChild(asCard);

    wrap.appendChild(left); wrap.appendChild(right);
    host.appendChild(wrap);
  }

  ZYExt.register({
    id: "promptlab",
    name: "提示词实验室",
    icon: "✨",
    order: 91,
    mount: function (host) {
      ROOT = host;
      render();
    }
  });
})();
