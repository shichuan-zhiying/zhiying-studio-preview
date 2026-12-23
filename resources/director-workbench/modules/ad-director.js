/* ============================================================================
 * ZYExt 模块 · 「商业广告导演」 Commercial Ad Director
 * ----------------------------------------------------------------------------
 * 来源：用户提供的 Higgsfield 技能包（归档(1).zip）
 *   - higgsfield-motion-skill.md       产品动态广告（Hyper/Classic/Commercial）
 *   - higgsfield-ugc-skill.md          UGC 达人带货广告
 *   - higgsfield-client-finder-skill.md 客户开发
 *
 * 本模块做什么：把三份「方法论文档」转成画布里的**可交互分步工作流** ——
 * 用户按步骤填选，模块按技能包的规则**自动生成结构化的高质量提示词**，
 * 可复制、可导入 ComfyUI（经 comfy-bridge）、可用于任何图/视频模型。
 *
 * ── 为什么这样设计 ──
 * 技能包本身是给 AI Agent 读的 Markdown（含大量"怎么做"的规则），
 * 直接塞进画布没用。真正有价值的是那套**方法论**：
 *   产品解读 7 项 → 3 套布光 → 8 格分镜节拍 → 质量校验清单
 * 把它做成向导，用户不用懂 prompt engineering 也能产出专业级提示词。
 *
 * ── 合规（严格遵守原技能包的 Responsible Use）──
 * - 产品必须与参考图一致，不得改设计/改色/美化
 * - 不用第三方商标、版权形象、真人肖像、授权音乐
 * - 不编造数据/奖项/代言，不做虚假用户评价（AI 演员不得冒充真实买家）
 * - 仅可对用户拥有或获授权的产品做广告
 * - 发布时须遵守平台的 AI 内容标识规则
 *
 * ── 关于"发送到渲染" ──
 * 本模块只产出**提示词/分镜脚本**（纯文本，不消耗算力）。
 * 实际渲染请：① 复制提示词到你的模型；② 或经「🧩 ComfyUI 工作流」提交。
 * 原技能包依赖 Higgsfield MCP 连接器，本画布不内置该连接器，故只做方法论落地。
 * ============================================================================ */
(function () {
  "use strict";

  if (!window.ZYExt || typeof ZYExt.register !== "function") {
    console.warn("[商业广告导演] ZYExt 契约层未就绪，跳过注册");
    return;
  }

  window.ZYExt.register({
    id: "adDirector",
    name: "🎬 商业广告导演",
    icon: "🎬",
    order: 54,
    mount: mount,
    unmount: unmount
  });

  var hostEl = null, destroyed = false;
  var S = {
    tab: "motion",            // motion | ugc | client
    // 通用
    product: "",              // 产品描述
    productPhoto: null,       // 参考图 dataURL
    length: "15",
    format: "9:16",
    mood: "dark premium",
    brand: "",
    tagline: "",
    // motion 专属
    mode: "hyper",            // hyper | classic | commercial
    lighting: "dark",
    beats: 8,
    // ugc 专属
    category: "Beauty & skincare",
    shoot: "At home",
    count: "3",
    // client 专属
    selling: "UGC videos",
    niche: "",
    leadCount: "10"
  };
  var OUT = { text: "", kind: "" };

  function $(s) { return hostEl.querySelector(s); }
  function log(msg, cls) {
    var l = $("#adLog"); if (!l) return;
    var d = document.createElement("div");
    d.style.color = cls === "err" ? "#e06666" : (cls === "ok" ? "#3dbf8a" : "");
    d.textContent = "[" + new Date().toLocaleTimeString() + "] " + msg;
    l.appendChild(d); l.scrollTop = l.scrollHeight;
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }

  /* ================= 技能包内置知识（来自三份 md） ================= */

  /* 三套命名布光（motion skill Step 3） */
  var LIGHTING = {
    dark: {
      name: "暗调高级感 Dark Premium",
      desc: "单支硬光从上方斜打，深阴影，一道细轮廓光勾出剪影。",
      prompt: "single hard key light from above at a steep angle, deep shadows filling the negative space, a thin rim light tracing the silhouette edge, background falls to near-black"
    },
    studio: {
      name: "影棚纯净 Studio Clean",
      desc: "左前方大面积柔光，明亮无缝背景，产品下方柔和投影。",
      prompt: "large soft key light from front-left, bright seamless background, gentle soft shadow pooling under the product, subtle gradient falloff toward the edges"
    },
    neon: {
      name: "霓虹描边 Neon Edge",
      desc: "暗场，左右各一支彩色轮廓光，台面有高光反射。",
      prompt: "dark set, two colored rim lights one on each side creating split-tone edges, glossy reflective surface below picking up the light streaks, moody atmospheric haze"
    }
  };

  /* 15 秒 Hyper Motion 的 8 个节拍（motion skill Step 5） */
  var HYPER_BEATS = [
    { n: "Macro tease", cn: "微距悬念", d: "极特写某个细节，不露全貌" },
    { n: "Hero reveal", cn: "主角登场", d: "在选定光线下完整呈现产品" },
    { n: "Physics moment", cn: "物理瞬间①", d: "符合该产品的动作（布料起伏/水珠滑落/金属反光扫过）" },
    { n: "Feature macro", cn: "质感微距", d: "材质、纹理或结构的特写" },
    { n: "Second physics moment", cn: "物理瞬间②", d: "更大更快的变体" },
    { n: "Reassembly / settle", cn: "归位安顿", d: "令人满足地回到静止状态" },
    { n: "Product in context", cn: "场景中的产品", d: "在手心/穿戴/置于台面" },
    { n: "End card", cn: "品牌尾板", d: "产品 + logo + 一句短文案" }
  ];

  /* Classic Motion 的 8 个节拍替换（motion skill Step 5 说明） */
  var CLASSIC_BEATS = [
    { n: "Logo tease", cn: "标识悬念", d: "极简几何运动引出品牌符号" },
    { n: "Reveal", cn: "揭示", d: "干净的推镜，产品/界面显现" },
    { n: "Transition beat", cn: "转场节拍", d: "平滑转场，形状延展为下一画面" },
    { n: "Typography", cn: "字体动画", d: "关键词逐字落位，节奏清晰" },
    { n: "Second transition", cn: "第二转场", d: "更快的变体，保持同一视觉语言" },
    { n: "Settle", cn: "定格", d: "画面归于整洁的构图" },
    { n: "Context", cn: "使用场景", d: "产品/App 在真实场景中运行" },
    { n: "End card", cn: "尾板", d: "logo + 品牌名 + 一句短文案" }
  ];

  /* UGC 常青格式库（ugc skill Step 2） */
  var UGC_FORMATS = [
    { k: "first-try", n: "初次体验反应", d: "镜头前试产品，第一秒反应到位" },
    { k: "problem", n: "痛点→演示→结果", d: "日常痛点、产品介入、可见结果" },
    { k: "silent", n: "静默演示再开口", d: "2-3 秒无声爽感演示，再讲解" },
    { k: "unbox", n: "开箱/初印象", d: "手部开箱，第一个惊喜细节做钩子" },
    { k: "three-ways", n: "三种用法", d: "快切三个使用场景，各一个利益点" },
    { k: "old-new", n: "旧方法 vs 新方法", d: "不提竞品名，只对比做法" },
    { k: "daylife", n: "一天中的一刻", d: "自然融入日常routine 的关键瞬间" },
    { k: "myth", n: "误区 vs 事实", d: "纠正一个常见误解" },
    { k: "friend", n: "像告诉朋友的话", d: "口语化干货，碎碎念式" },
    { k: "macro", n: "细节故事", d: "微距拍质感/结构，边讲为何重要" }
  ];

  /* UGC 钩子起手式（ugc skill Step 2） */
  var HOOKS = [
    "Okay, most people miss that it does this.",
    "Here's the part that surprises people.",
    "Watch what happens when you [action].",
    "If you have [specific problem], watch this.",
    "Here's what [product type] gets wrong — and this one doesn't."
  ];

  /* 禁用营销套话（ugc skill Step 3） */
  var BANNED = ["game-changer", "obsessed", "must-have", "elevate", "unlock", "say goodbye to",
    "look no further", "secret weapon", "holy grail", "revolutionary", "effortless", "seamless", "you NEED this"];

  /* ================= 挂载 ================= */
  function mount(host) {
    hostEl = host; destroyed = false;
    hostEl.innerHTML =
      '<div style="font-family:inherit;color:#e8e6f0">' +
        /* 顶部：技能 tab */
        '<div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:14px">' +
          '<button class="adstab on" data-t="motion" type="button">🎥 产品动态广告</button>' +
          '<button class="adstab" data-t="ugc" type="button">📱 UGC 达人带货</button>' +
          '<button class="adstab" data-t="client" type="button">🎯 客户开发</button>' +
        '</div>' +
        /* 合规提示 */
        '<div style="padding:10px 13px;margin-bottom:12px;border-radius:9px;background:rgba(224,102,102,.06);border:1px solid rgba(224,102,102,.22);font-size:10.5px;color:#c98b8b;line-height:1.75">' +
          '<b style="color:#e06666">⚠ 使用边界</b>：产品须与参考图完全一致；不用第三方商标/版权形象/真人肖像/授权音乐；不编造数据奖项；AI 演员不得冒充真实买家或写虚假评价；发布时遵守平台 AI 标识规则。' +
        '</div>' +
        '<div id="adsBody"></div>' +
        '<style>' +
          '.adstab{padding:7px 15px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#8e949f;font:12px inherit;cursor:pointer;font-family:inherit;transition:.15s}' +
          '.adstab:hover{background:rgba(255,255,255,.07);color:#c9cdd5}' +
          '.adstab.on{background:rgba(59,130,246,.24);border-color:#3b82f6;color:#93c5fd;font-weight:600;box-shadow:0 0 0 3px rgba(59,130,246,.16)}' +
          '.adc{background:#131316;border:1px solid rgba(255,255,255,.08);border-radius:11px;padding:13px;margin-bottom:11px}' +
          '.adh{font-size:12px;font-weight:600;color:#dfe3ea;margin-bottom:10px;display:flex;align-items:center;gap:6px}' +
          '.adh .n{width:17px;height:17px;border-radius:50%;background:rgba(59,130,246,.22);color:#8db6ff;font-size:9.5px;display:grid;place-items:center;font-weight:700}' +
          '.adl{display:block;font-size:10.5px;color:#9aa5c0;margin-bottom:9px}' +
          '.adin{width:100%;margin-top:5px;background:#0b0d12;border:1px solid rgba(255,255,255,.13);border-radius:8px;padding:7px 10px;color:#e6e9ef;font:11.5px/1.6 inherit;font-family:inherit;outline:none;resize:vertical}' +
          '.adin:focus{border-color:rgba(59,130,246,.55)}' +
          '.adsel{width:100%;margin-top:5px;background:#0b0d12;border:1px solid rgba(255,255,255,.13);border-radius:8px;padding:7px 10px;color:#e6e9ef;font:11.5px inherit;font-family:inherit;outline:none}' +
          '.adseg{display:flex;gap:5px;flex-wrap:wrap;margin-top:6px}' +
          '.adseg button{flex:1;min-width:80px;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.03);color:#8e949f;font:11px inherit;cursor:pointer;font-family:inherit;transition:.14s}' +
          '.adseg button.on{background:rgba(59,130,246,.24);border-color:#3b82f6;color:#93c5fd;font-weight:600}' +
          '.adbtn{padding:9px 16px;border-radius:9px;border:1px solid rgba(91,147,255,.5);background:linear-gradient(135deg,rgba(59,130,246,.3),rgba(99,102,241,.22));color:#cfe3ff;font:12px inherit;font-weight:600;cursor:pointer;font-family:inherit}' +
          '.adbtn:disabled{opacity:.45;cursor:not-allowed}' +
          '.adbtn2{padding:8px 14px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#b9c1cf;font:11.5px inherit;cursor:pointer;font-family:inherit}' +
          '.adbtn2:hover{background:rgba(255,255,255,.09);color:#e6ebf5}' +
        '</style>' +
      '</div>';

    hostEl.querySelectorAll(".adstab").forEach(function (b) {
      b.onclick = function () {
        hostEl.querySelectorAll(".adstab").forEach(function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        S.tab = b.dataset.t;
        render();
      };
    });
    render();
    log("已载入 3 个商业广告技能工作流");
  }

  /* ================= 按 tab 渲染 ================= */
  function render() {
    var box = $("#adsBody"); if (!box) return;
    if (S.tab === "motion") renderMotion(box);
    else if (S.tab === "ugc") renderUgc(box);
    else renderClient(box);
  }

  /* ---------- 🎥 产品动态广告 ---------- */
  function renderMotion(box) {
    box.innerHTML =
      card(1, "产品与模式", [
        field("产品是什么？（越具体越好）",
          '<textarea id="adProduct" class="adin" rows="2" placeholder="例：磨砂黑铝制保温杯，500ml，哑光表面，杯盖有品牌刻字">' + esc(S.product) + '</textarea>'),
        seg("广告模式", [
          { v: "hyper", l: "Hyper 物理质感", d: "实体产品" },
          { v: "classic", l: "Classic 动效", d: "App/服务/logo" },
          { v: "commercial", l: "Commercial 剧情", d: "完整广告片" }
        ], S.mode, "adMode"),
        seg("时长", [{ v: "5", l: "5 秒" }, { v: "10", l: "10 秒" }, { v: "15", l: "15 秒 ⭐" }, { v: "30", l: "30 秒" }], S.length, "adLen"),
        seg("画幅", [{ v: "16:9", l: "16:9 横" }, { v: "9:16", l: "9:16 竖" }, { v: "1:1", l: "1:1 方" }], S.format, "adFmt")
      ]) +
      card(2, "布光方案", [
        '<div style="font-size:10.5px;color:#6b7280;margin-bottom:8px">选定一套，所有镜头统一使用（技能包核心规则）</div>',
        Object.keys(LIGHTING).map(function (k) {
          var L = LIGHTING[k], on = S.lighting === k;
          return '<button type="button" class="adlight" data-l="' + k + '" style="display:block;width:100%;text-align:left;padding:10px 12px;margin-bottom:7px;border-radius:9px;cursor:pointer;font-family:inherit;' +
            'background:' + (on ? "rgba(59,130,246,.18)" : "rgba(255,255,255,.03)") + ';border:1px solid ' + (on ? "#3b82f6" : "rgba(255,255,255,.1)") + '">' +
            '<b style="font-size:11.5px;color:' + (on ? "#93c5fd" : "#c9cdd5") + '">' + L.name + '</b>' +
            '<div style="font-size:10px;color:#7b8494;margin-top:3px;line-height:1.6">' + L.desc + '</div></button>';
        }).join("")
      ]) +
      card(3, "氛围与品牌", [
        field("氛围关键词", '<input id="adMood" class="adin" type="text" value="' + esc(S.mood) + '" placeholder="dark premium / clean minimal / energetic / luxury">'),
        field("品牌名（可选）", '<input id="adBrand" class="adin" type="text" value="' + esc(S.brand) + '" placeholder="用于尾板">'),
        field("尾板短句（可选，2-4 词）", '<input id="adTagline" class="adin" type="text" value="' + esc(S.tagline) + '" placeholder="Keep it cold.">')
      ]) +
      '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">' +
        '<button id="adGen" class="adbtn" style="flex:1">✨ 生成广告方案</button>' +
        '<button id="adCopy" class="adbtn2">📋 复制</button>' +
        '<button id="adToComfy" class="adbtn2">🧩 送 ComfyUI</button>' +
      '</div>' +
      '<div id="adOutBox"></div>';

    bindCommon();
    hostEl.querySelectorAll(".adlight").forEach(function (b) {
      b.onclick = function () { S.lighting = b.dataset.l; render(); };
    });
    var g = $("#adGen"); if (g) g.onclick = genMotion;
    var c = $("#adCopy"); if (c) c.onclick = copyOut;
    var cf = $("#adToComfy"); if (cf) cf.onclick = sendToComfy;
    if (OUT.kind === "motion" && OUT.text) showOut(OUT.text);
  }

  /* ---------- 📱 UGC 达人带货 ---------- */
  function renderUgc(box) {
    box.innerHTML =
      card(1, "品类与拍摄", [
        field("产品是什么？", '<textarea id="adProduct" class="adin" rows="2" placeholder="例：便携榨汁杯，USB 充电，6 叶刀头">' + esc(S.product) + '</textarea>'),
        field("品类", '<select id="adCat" class="adsel">' +
          ["Beauty & skincare", "Fashion & apparel", "Food & drink", "Home & kitchen", "Tech & gadgets", "Fitness & wellness", "Other"]
            .map(function (x) { return '<option' + (S.category === x ? " selected" : "") + '>' + x + '</option>'; }).join("") + '</select>'),
        seg("拍摄场景", [{ v: "At home", l: "居家" }, { v: "Outdoors", l: "户外" }, { v: "Studio look", l: "影棚" }, { v: "You decide", l: "你定" }], S.shoot, "adShoot"),
        seg("画幅", [{ v: "9:16", l: "9:16 竖 ⭐" }, { v: "16:9", l: "16:9 横" }, { v: "1:1", l: "1:1 方" }], S.format, "adFmt"),
        seg("生成几条", [{ v: "1", l: "1" }, { v: "3", l: "3" }, { v: "5", l: "5" }, { v: "10", l: "10" }], S.count, "adCount")
      ]) +
      card(2, "常青格式库（技能包内置）", [
        '<div style="font-size:10.5px;color:#6b7280;margin-bottom:8px">每条视频用一个不同格式，避免同质化</div>',
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(155px,1fr));gap:6px">' +
        UGC_FORMATS.map(function (f) {
          return '<div style="padding:7px 9px;border-radius:7px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.07)">' +
            '<b style="font-size:10.5px;color:#c9cdd5">' + f.n + '</b>' +
            '<div style="font-size:9.5px;color:#6b7280;margin-top:2px;line-height:1.55">' + f.d + '</div></div>';
        }).join("") + '</div>'
      ]) +
      card(3, "钩子参考（前 2 秒决定成败）", [
        '<div style="font-size:10.5px;color:#6b7280;margin-bottom:7px">技能包规则：口播首句 ≤10 词、像给朋友发消息；画面第一帧就要有动作</div>' +
        HOOKS.map(function (h) {
          return '<div style="padding:6px 9px;margin-bottom:5px;border-radius:7px;background:rgba(59,130,246,.07);border-left:2px solid rgba(59,130,246,.5);font-size:10.5px;color:#9fb3d1;font-family:var(--mono);line-height:1.6">' + esc(h) + '</div>';
        }).join("") +
        '<div style="margin-top:8px;font-size:9.5px;color:#8a5a5a;line-height:1.7">✕ 禁用套话：' + BANNED.join(" · ") + '</div>'
      ]) +
      '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">' +
        '<button id="adGen" class="adbtn" style="flex:1">✨ 生成 UGC 方案</button>' +
        '<button id="adCopy" class="adbtn2">📋 复制</button>' +
        '<button id="adToComfy" class="adbtn2">🧩 送 ComfyUI</button>' +
      '</div>' +
      '<div id="adOutBox"></div>';

    bindCommon();
    var g = $("#adGen"); if (g) g.onclick = genUgc;
    var c = $("#adCopy"); if (c) c.onclick = copyOut;
    var cf = $("#adToComfy"); if (cf) cf.onclick = sendToComfy;
    if (OUT.kind === "ugc" && OUT.text) showOut(OUT.text);
  }

  /* ---------- 🎯 客户开发 ---------- */
  function renderClient(box) {
    box.innerHTML =
      card(1, "你在卖什么", [
        seg("服务类型", [{ v: "UGC videos", l: "UGC 视频" }, { v: "Product photos", l: "产品图" },
          { v: "Motion ads", l: "动态广告" }, { v: "Websites", l: "网站" }], S.selling, "adSell"),
        field("目标行业与地区", '<input id="adNiche" class="adin" type="text" value="' + esc(S.niche) + '" placeholder="例：成都的独立咖啡馆 / 跨境电商美妆卖家 / 民宿房东">'),
        seg("目标数量", [{ v: "10", l: "10 家" }, { v: "25", l: "25 家" }, { v: "50", l: "50 家（日上限）" }], S.leadCount, "adLeads")
      ]) +
      card(2, "痛点识别表（技能包内置）", [
        '<div style="font-size:10.5px;color:#6b7280;margin-bottom:8px">给每个潜客写一句"痛点注记"——这是让开发信不像群发的关键</div>' +
        [["UGC videos", "没有达人风格视频；广告像影棚摆拍；同样一两条视频挂了好几个月"],
         ["Product photos", "产品图平/暗；商品页视频位空着；图片风格不统一"],
         ["Motion ads", "只有静态图没有动态素材；促销期无新素材"],
         ["Websites", "没有官网只有社媒主页+电话；老站手机端打不开"]]
          .map(function (r) {
            return '<div style="display:flex;gap:8px;padding:6px 0;border-bottom:1px dashed #1e222a">' +
              '<b style="font-size:10px;color:#8db6ff;min-width:88px">' + r[0] + '</b>' +
              '<span style="font-size:10px;color:#7b8494;line-height:1.6">' + r[1] + '</span></div>';
          }).join("")
      ]) +
      card(3, "合规红线（务必遵守）", [
        '<div style="font-size:10.5px;color:#9a8a7a;line-height:1.85">' +
        '· 只用企业<b>自己公开发布</b>的商务联系方式（官网联系页/官方主页）<br>' +
        '· <b>不查个人</b>：不查老板/员工姓名、不看私人社交、不跨平台追踪<br>' +
        '· 不猜邮箱、不用 finder/WHOIS/买来的名单<br>' +
        '· 每天 ≤50 封；个性化，禁止同文群发<br>' +
        '· 必须写明身份、说明是商务推介、附opt-out<br>' +
        '· 德/奥等国需事先同意 → 跳过；其他地区先查当地规则<br>' +
        '· 对方说"不需要"即永久加入不联系名单' +
        '</div>'
      ]) +
      '<div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap">' +
        '<button id="adGen" class="adbtn" style="flex:1">✨ 生成开发模板与清单</button>' +
        '<button id="adCopy" class="adbtn2">📋 复制</button>' +
      '</div>' +
      '<div id="adOutBox"></div>';

    bindCommon();
    var g = $("#adGen"); if (g) g.onclick = genClient;
    var c = $("#adCopy"); if (c) c.onclick = copyOut;
    if (OUT.kind === "client" && OUT.text) showOut(OUT.text);
  }

  /* ---------- 通用控件 ---------- */
  function card(n, title, children) {
    return '<div class="adc"><div class="adh"><span class="n">' + n + '</span>' + title + '</div>' + children.join("") + '</div>';
  }
  function field(label, control) {
    return '<label class="adl">' + label + control + '</label>';
  }
  function seg(label, opts, cur, id) {
    return '<div class="adl" style="margin-bottom:9px">' + label +
      '<div class="adseg" data-seg="' + id + '">' +
      opts.map(function (o) {
        return '<button type="button" data-v="' + o.v + '" class="' + (cur === o.v ? "on" : "") + '">' + o.l + '</button>';
      }).join("") + '</div></div>';
  }
  function bindCommon() {
    /* 输入框回写 */
    var bindIn = function (id, key) {
      var el = $(id); if (!el) return;
      el.oninput = function () {
        if (key === "productPhoto") return;
        S[key] = el.value;
      };
    };
    bindIn("#adProduct", "product");
    bindIn("#adMood", "mood");
    bindIn("#adBrand", "brand");
    bindIn("#adTagline", "tagline");
    bindIn("#adNiche", "niche");
    var cat = $("#adCat"); if (cat) cat.onchange = function () { S.category = cat.value; };

    /* 分段选择 */
    hostEl.querySelectorAll("[data-seg]").forEach(function (g) {
      g.querySelectorAll("button").forEach(function (b) {
        b.onclick = function () {
          g.querySelectorAll("button").forEach(function (x) { x.classList.remove("on"); });
          b.classList.add("on");
          var seg = g.dataset.seg, v = b.dataset.v;
          if (seg === "adMode") S.mode = v;
          else if (seg === "adLen") S.length = v;
          else if (seg === "adFmt") S.format = v;
          else if (seg === "adShoot") S.shoot = v;
          else if (seg === "adCount") S.count = v;
          else if (seg === "adSell") S.selling = v;
          else if (seg === "adLeads") S.leadCount = v;
          if (seg === "adMode") render();
        };
      });
    });
  }

  /* ================= 生成：产品动态广告 ================= */
  function genMotion() {
    var p = (S.product || "").trim();
    if (!p) { log("请先填写产品是什么", "err"); return; }
    var L = LIGHTING[S.lighting];
    var beats = S.mode === "classic" ? CLASSIC_BEATS : HYPER_BEATS;
    var n = S.mode === "commercial" ? 6 : 8;
    var out = [];
    out.push("# 产品动态广告 · " + (S.mode === "hyper" ? "Hyper Motion" : S.mode === "classic" ? "Classic Motion" : "Commercial") + " 方案");
    out.push("");
    out.push("**产品**：" + p);
    out.push("**时长**：" + S.length + " 秒 ｜ **画幅**：" + S.format + " ｜ **氛围**：" + S.mood);
    out.push("");
    out.push("## ① 产品解读（先确认，保证后续一致性）");
    out.push("");
    out.push("- **品类定位**：需明确它是什么、给谁用");
    out.push("- **轮廓识别点**：一眼认出它的形状特征");
    out.push("- **材质与表面**：哑光/镜面/织物/透明/金属 —— 各如何受光");
    out.push("- **必须原样保留的细节**：logo、印花、标签、文字、缝线（**每一帧都不许变**）");
    out.push("- **最佳角度**：2-3 个它最好看的角度");
    out.push("- **适合的物理动作**：");
    if (/衣|服|裤|裙|布|cotton|fabric|cloth/i.test(p)) out.push("  → 布料起伏、垂坠、折叠、飘动");
    else if (/饮|水|酒|瓶|罐|饮|drink|bottle|can|juice/i.test(p)) out.push("  → 冷凝水珠、液体泼溅、气泡上升");
    else if (/金属|铝|钢|银|金|metal|steel|aluminum/i.test(p)) out.push("  → 光线扫过表面形成高光带、镜面反射");
    else out.push("  → 悬停轻旋、细微粒子、光影流动");
    out.push("");
    out.push("## ② 布光方案（全片统一）");
    out.push("");
    out.push("**" + L.name + "** —— " + L.desc);
    out.push("");
    out.push("```");
    out.push(L.prompt);
    out.push("```");
    out.push("");
    out.push("## ③ 分镜表（" + n + " 格）");
    out.push("");
    out.push("| # | 节拍 | 画面内容 | 镜头运动 |");
    out.push("|---|------|---------|---------|");
    for (var i = 0; i < n; i++) {
      var b = beats[i % beats.length];
      out.push("| " + (i + 1) + " | " + b.n + " / " + b.cn + " | " + b.d + " | " + (i === 0 ? "微距推近" : i === n - 1 ? "缓慢拉开定格" : "平滑跟移") + " |");
    }
    out.push("");
    out.push("## ④ 生成提示词（可直接用于视频模型）");
    out.push("");
    out.push("```text");
    out.push("Product: " + p);
    out.push("Lighting: " + L.prompt);
    out.push("Mood: " + S.mood + ", premium commercial quality, ultra-detailed product fidelity, the product must match the reference photo exactly in shape, color and every printed detail.");
    out.push("Camera: slow cinematic movement, shallow depth of field, macro detail on texture.");
    out.push("Format: " + S.format + ", " + S.length + "s, 24fps, film grain, no warping artifacts.");
    if (S.brand || S.tagline) out.push("End card: " + [S.brand, S.tagline].filter(Boolean).join(" — ") + " (text must be spelled correctly).");
    out.push("```");
    out.push("");
    out.push("## ⑤ 出片前自检（技能包质量门）");
    out.push("");
    out.push("- [ ] 产品每一镜都与参考图一致（形状/颜色/logo/文字）");
    out.push("- [ ] 受保护细节（logo/印花/标签）完整无变形");
    out.push("- [ ] 尾板文字拼写正确");
    out.push("- [ ] 运动过程中无撕裂、无扭曲瑕疵");
    out.push("- [ ] 无第三方商标/版权形象/真人肖像");
    out.push("- [ ] 画面文字 2-4 词以内且已校对");
    out.push("");
    out.push("> 修订原则：**先改分镜静帧，再重渲染**——静帧成本远低于视频。");

    OUT = { text: out.join("\n"), kind: "motion" };
    showOut(OUT.text);
    log("已生成产品动态广告方案", "ok");
  }

  /* ================= 生成：UGC ================= */
  function genUgc() {
    var p = (S.product || "").trim();
    if (!p) { log("请先填写产品是什么", "err"); return; }
    var cnt = parseInt(S.count, 10) || 1;
    var out = [];
    out.push("# UGC 达人带货广告 · " + cnt + " 条方案");
    out.push("");
    out.push("**产品**：" + p);
    out.push("**品类**：" + S.category + " ｜ **场景**：" + S.shoot + " ｜ **画幅**：" + S.format + " ｜ **时长**：15 秒");
    out.push("");
    out.push("## ① 竞品分析（技能包要求：必须做，不能凭记忆编）");
    out.push("");
    out.push("> ⚠️ 本模块不联网，请自行搜索补全（或接入联网搜索后自动填充）：");
    out.push("");
    out.push("| 竞品 | 他们的winning角度 | 开场钩子 | 形式 |");
    out.push("|---|---|---|---|");
    out.push("| （待填） | | | |");
    out.push("");
    out.push("**本赛道当前有效的钩子**（5-10 条，标明出处）：");
    out.push("- （待填）");
    out.push("");
    out.push("**反复出现的形式**（2-3 个）：（待填）");
    out.push("");
    out.push("**空位**：竞争对手没用、而你可以占的角度：（待填）");
    out.push("");
    out.push("## ② " + cnt + " 条脚本（每条不同格式，钩子在前 2 秒）");
    out.push("");
    for (var i = 0; i < cnt; i++) {
      var f = UGC_FORMATS[i % UGC_FORMATS.length];
      var h = HOOKS[i % HOOKS.length];
      out.push("### 视频 " + (i + 1) + " · " + f.n + "（" + f.d + "）");
      out.push("");
      out.push("**钩子（首句 ≤10 词，像给朋友发消息）**：");
      out.push("> " + h);
      out.push("");
      out.push("**画面（第一帧就要有动作，不能等人开口）**：");
      out.push("- 0-2s：产品入画/手部动作/反应进行中");
      out.push("- 2-8s：" + f.d);
      out.push("- 8-13s：一个具体使用瞬间说明一个利益点");
      out.push("- 13-15s：自然收尾（\"链接放下面了\"式软CTA，不用 BUY NOW）");
      out.push("");
      out.push("**口播风格**：缩略语、自然停顿、一口气能说完的短句");
      out.push("");
    }
    out.push("## ③ 素材构建顺序（技能包铁律：先图后视频）");
    out.push("");
    out.push("**绝不能直接出视频**——让视频模型同时编造人、房间和产品，必然「AI脸」且跨镜漂移。");
    out.push("");
    out.push("1. **人脸**（Soul 2.0 类写实模型）：每个演员出 4-6 张单脸参考，把视频的光线/色调/手机质感带进去");
    out.push("2. **服装**：若产品是服装/配饰，产品图就是服装参考；否则单独生成休闲装参考");
    out.push("3. **角色三视图**：纯灰底（非白非黑）、全身正/背 + 头肩特写、中性站姿空手、**删掉正面全身图的脸**（只留一个脸部参考）");
    out.push("4. **场景**（Soul 2.0）：**四分之三视角**展示空间布局、三层景深、单一明确光源、真实材质、2-3 个生活痕迹（充电线/隔夜水杯/歪的画框）");
    out.push("5. **命名引用**：`@Actor1Face` `@Actor1` `@Product` `@Location`，后续每条提示词都用这些名字");
    out.push("");
    out.push("## ④ 视频生成提示词模板");
    out.push("");
    out.push("```text");
    out.push("Shot on phone, slight handheld movement, phone-height framing, natural light.");
    out.push("Subject: @Actor1 (adult, fictional, natural skin texture with visible pores, light in the eyes, one small human imperfection like a flyaway hair).");
    out.push("Product: @Product (must match reference exactly — label, shape, color — handled with real physics: weight in the wrist, texture that deforms naturally).");
    out.push("Location: @Location.");
    out.push("Action: " + S.shoot + " setting, " + "natural interaction with the product, genuine micro-reaction toward camera.");
    out.push("Do not: waxy skin, poreless face, lifeless eyes, warped product, melted text, showroom look, wrong hand anatomy.");
    out.push("```");
    out.push("");
    out.push("## ⑤ 出片前自检");
    out.push("");
    out.push("- [ ] 无蜡感/无毛孔皮肤、眼睛有神");
    out.push("- [ ] 产品未被改型/改色，文字未糊");
    out.push("- [ ] 人脸与 @Actor1 一致（无跨镜漂移）");
    out.push("- [ ] 手部解剖正确、无多指");
    out.push("- [ ] 唇形与台词对齐");
    out.push("- [ ] 房间有生活感，非样板间");
    out.push("");
    out.push("## ⑥ 发布必读（技能包强制要求）");
    out.push("");
    out.push("> ⚠️ 这些是 AI 生成的广告，不是真实用户评价。片中人物为 AI 演员，**不得**作为真实买家证言发布：不加\"已验证买家\"、不用假名、不加星级评分。发布时开启平台的 AI 内容标识，所有宣称须对真实产品成立。");
    out.push("");
    out.push("**禁用**：假评价/假评分/假粉丝数/假售罄；编造统计与疗效承诺；真实品牌名、真人肖像、版权形象、授权音乐以外素材。");

    OUT = { text: out.join("\n"), kind: "ugc" };
    showOut(OUT.text);
    log("已生成 UGC 方案（" + cnt + " 条）", "ok");
  }

  /* ================= 生成：客户开发 ================= */
  function genClient() {
    var out = [];
    out.push("# 客户开发方案 · " + S.selling);
    out.push("");
    out.push("**目标行业与地区**：" + (S.niche || "（待填）"));
    out.push("**目标数量**：" + S.leadCount + " 家");
    out.push("");
    out.push("## ① 找谁（只用官方公开商务信息）");
    out.push("");
    out.push("- 企业官网的 contact / about / press 页");
    out.push("- 官网链接的官方社媒（用其主页公开的联系方式）");
    out.push("- 公开地图/本地商户名录里企业自己登记的官网或邮箱");
    out.push("");
    out.push("**禁用**：个人邮箱、私人社交、猜邮箱、finders/WHOIS/买来的名单、批量抓取、绕过登录/付费墙。");
    out.push("");
    out.push("## ② 痛点注记（每个潜客一行，决定这封信像不像群发）");
    out.push("");
    out.push("| 名称 | 链接 | 卖什么 | 国家 | 痛点注记 | 官方公开联系方式 | 来源与日期 |");
    out.push("|---|---|---|---|---|---|---|");
    for (var i = 0; i < Math.min(parseInt(S.leadCount, 10) || 10, 5); i++) {
      out.push("| （待填） | | | | | | |");
    }
    out.push("");
    out.push("## ③ 开发信模板（每条都要改写，禁止同文群发）");
    out.push("");
    out.push("```text");
    out.push("Subject: I made something for your [product / listing]");
    out.push("");
    out.push("Hi [name or team],");
    out.push("");
    out.push("I came across your [product / listing] and noticed [一句具体、尊重的观察，来自痛点注记].");
    out.push("");
    out.push("So I made [一张升级图 / 一段样例视频 / 一个快速 mockup] for it — here it is: [link]. It's yours to use either way.");
    out.push("");
    out.push("If it's useful, I make this kind of content for [type of business] — [服务简述]. Happy to show you more examples.");
    out.push("");
    out.push("This is a business pitch. I found your address on [来源]. Either way, keep the sample. And if you'd rather not hear from me, just reply \"no thanks\" and I won't write again.");
    out.push("");
    out.push("[真名] · [公司名] · [作品集链接] · [通信地址]");
    out.push("```");
    out.push("");
    out.push("**模板硬规则**：");
    out.push("- 真实身份：真名、公司名、通信地址");
    out.push("- 明说是商务推介，并说明地址从哪来");
    out.push("- 必带 opt-out，收到拒绝立即执行（美国法 10 个工作日内）");
    out.push("- 样例用链接而非附件");
    out.push("- 样例只给对方：不发布、不进作品集（除非对方书面同意）");
    out.push("- 无假紧迫感、无\"Re:\"伪造、不说\"你在亏钱\"");
    out.push("- 不承诺具体销售额/转化率");
    out.push("");
    out.push("## ④ 各国冷邮件规则（安全默认，非法律意见）");
    out.push("");
    out.push("| 收件方所在地 | 规则 |");
    out.push("|---|---|");
    out.push("| 美国 | CAN-SPAM 允许：真实发件人与主题、标明商务推介、附地址、10 工作日内执行 opt-out |");
    out.push("| 加拿大、澳洲 | 仅发给企业自己公开的地址，且无\"拒收\"声明，且只谈其业务 |");
    out.push("| 英国 | 公司与 LLP 允许（真实身份+opt-out）；个体户与普通合伙须先取得同意 → 无法判断就跳过 |");
    out.push("| 德国、奥地利 | 即使商务地址也需事先同意 → **跳过** |");
    out.push("| 其他欧盟/EEA | 规则不一，多数需同意 → 先查当地规则，不明确就跳过 |");
    out.push("| 其他地区 | 先查当地规则，不明确就跳过 |");
    out.push("");
    out.push("## ⑤ 发送纪律");
    out.push("");
    out.push("- 单邮箱每天 **≤50 封**（更多会训练垃圾邮件过滤器针对你）");
    out.push("- 每封必须个性化");
    out.push("- 4-5 天后最多一次礼貌跟进，之后停止；跟进前先在邮箱搜回复");
    out.push("- \"没兴趣\"即终局 → 加入不联系名单");
    out.push("- 发送前逐条核对所在国规则");
    out.push("");
    out.push("## ⑥ 本模块不代发邮件");
    out.push("");
    out.push("画布没有接入你的邮箱。请复制模板到你自己的邮箱客户端发送，逐封确认收件人与内容。");

    OUT = { text: out.join("\n"), kind: "client" };
    showOut(OUT.text);
    log("已生成客户开发方案", "ok");
  }

  /* ================= 输出区 ================= */
  function showOut(text) {
    var box = $("#adOutBox"); if (!box) return;
    box.innerHTML =
      '<div class="adc" style="border-color:rgba(59,130,246,.3)">' +
        '<div class="adh">📄 生成结果 <span style="font-size:10px;color:#6b7280;font-weight:400">（' + text.split("\n").length + ' 行）</span></div>' +
        '<pre id="adPre" style="margin:0;padding:12px;background:#08090c;border:1px solid rgba(255,255,255,.07);border-radius:9px;max-height:460px;overflow:auto;font:10.5px/1.85 Consolas,monospace;color:#a8b4c6;white-space:pre-wrap;word-break:break-word">' + esc(text) + '</pre>' +
      '</div>';
  }
  function copyOut() {
    if (!OUT.text) { log("请先生成方案", "err"); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(OUT.text).then(function () { log("已复制到剪贴板", "ok"); })
        .catch(function () { fallbackCopy(); });
    } else fallbackCopy();
    function fallbackCopy() {
      var ta = document.createElement("textarea");
      ta.value = OUT.text; ta.style.cssText = "position:fixed;left:-9999px";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); log("已复制到剪贴板", "ok"); }
      catch (e) { log("复制失败，请手动选中", "err"); }
      ta.remove();
    }
  }
  /* 送入 ComfyUI：把提示词写到 comfy-bridge 的输入框（若已挂载过） */
  function sendToComfy() {
    if (!OUT.text) { log("请先生成方案", "err"); return; }
    /* 提取 ```text 代码块里的提示词，没有就取全文 */
    var m = /```text\n([\s\S]*?)```/.exec(OUT.text);
    var prompt = m ? m[1].trim() : OUT.text;
    /* 存到全局，供 comfy-bridge 读取 */
    window.__zyAdPrompt = prompt;
    /* 尝试直接填入 */
    var ta = document.getElementById("cbPrompt");
    if (ta) {
      ta.value = prompt;
      log("已填入 ComfyUI 提示词框，请切到「🧩 ComfyUI 工作流」提交", "ok");
      if (window.toast) toast("已送入 ComfyUI 提示词框");
    } else {
      /* 未挂载 → 提示用户先打开一次 */
      if (navigator.clipboard) navigator.clipboard.writeText(prompt).catch(function () {});
      log("提示词已复制。请先打开「🛠 制作工具 → 🧩 ComfyUI 工作流」一次，再回来点击即可自动填入", "ok");
      if (window.toast) toast("提示词已复制，请先打开 ComfyUI 模块");
    }
  }

  function unmount() {
    destroyed = true;
    if (hostEl) hostEl.innerHTML = "";
    hostEl = null;
    OUT = { text: "", kind: "" };
  }
})();
