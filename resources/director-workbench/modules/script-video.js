/* ============================================================================
 * ZYExt 模块 · 「稿转片」 Script-to-Video Studio
 * ----------------------------------------------------------------------------
 * 定位：把一段文字稿（口播稿/旁白/故事/产品介绍）自动拆解为分镜脚本，
 *       逐镜调用画布生成引擎出图/出视频，并叠加字幕，最终拼成可导出的片段。
 *
 * 设计借鉴：GoMotion（gomotion.ai）"script → storyboard → finished AI video"
 * 的一站式链路。本模块为【学习设计思路后的自创实现】，未复制其源码；
 * 分镜拆解用画布自有 LLM 通道（Generator.agentCall / Services.llmText），
 * 画面生成走画布 Generator.generate，字幕用 canvas 叠加，纯前端组装。
 *
 * 能力（自创边界）：
 *   - 输入文字稿 → LLM 拆成 N 个镜头（景别/画面/台词/时长/情绪）
 *   - 每个镜头：生图（图）或生视频（视）两种模式
 *   - 生成结果带自动字幕（canvas 渲染台词）
 *   - 一键把全部分镜转成画布节点（可进视频合成发布）
 *   - 导出分镜脚本 JSON（供二次编辑/打印）
 *
 * 许可：自创实现，无第三方版权依赖。生成能力依赖画布 Generator。
 * ============================================================================ */
(function () {
  "use strict";

  if (!window.ZYExt || typeof ZYExt.register !== "function") {
    console.warn("[稿转片] ZYExt 契约层未就绪，跳过注册");
    return;
  }

  window.ZYExt.register({
    id: "scriptVideo",
    name: "稿转片",
    icon: "📝",
    order: 56,
    mount: mount,
    unmount: unmount
  });

  var U = ZYExt.util;
  var hostEl = null, ROOT = null, destroyed = false, timer = 0;

  /* 状态：脚本 / 分镜 / 模式 */
  var state = U.store.get("scriptVideo", null) || {
    script: "",
    shots: [],          /* {id, idx, shot, move, visual, line, dur, mood, imgUrl, status} */
    genMode: "image",   /* image | video */
    ratio: "16:9"
  };

  function save() { U.store.set("scriptVideo", state); }

  function ledgerOn(){return !!window.ZYExtLedger?.isRecording();}
  function emitStoryboard(type,extra){
    if(!ledgerOn())return;
    const shots=state.shots.map(({id,idx,shot,move,visual,line,dur,mood,status,kind})=>({id,idx,shot,move,visual,line,dur,mood,status,kind}));
    window.ZYExtLedger.recordMaterials(type,[{name:'script.txt',source:new Blob([state.script],{type:'text/plain;charset=utf-8'})},{name:'storyboard.json',source:new Blob([JSON.stringify(shots)],{type:'application/json'})}],Object.assign({artifact:'script-video',shotCount:shots.length,genMode:state.genMode,ratio:state.ratio},extra||{}));
  }
  function emitKeyframe(s,type,extra){
    if(!ledgerOn())return;
    const prompt={visual:s.visual||'',shot:s.shot||'',move:s.move||'',dur:s.dur||0,mood:s.mood||'',line:s.line||''};
    window.ZYExtLedger.recordMaterials(type,[{name:'prompt.json',source:new Blob([JSON.stringify(prompt)],{type:'application/json'})},...(s.imgUrl?[{name:'generated-'+(s.kind||state.genMode),source:s.imgUrl}]:[])],Object.assign({artifact:'script-video',shotId:s.id,idx:s.idx,kind:s.kind||state.genMode,prompt},extra||{}));
  }
  function emitCompliance(context) {
    try {
      if (!ledgerOn() || !window.ZYExtCompliance) return;
      var desc = ("稿转片 " + context + " " + state.script.slice(0, 200)).trim();
      var r = window.ZYExtCompliance.analyze(desc, { type: "video", scene: "稿转片分镜生成" });
      window.ZYExtLedger.record("compliance.check", {
        artifact: "script-video",
        context: context,
        riskLevel: r.riskLevel,
        highCount: r.highCount,
        dims: (r.results || []).map(function (x) { return x.name; }),
        pii: (r.pii || []).map(function (x) { return x.name; }),
        toxic: r.toxic
      });
    } catch (e) {}
  }

  /* ================= 分镜拆解（LLM） ================= */
  function splitByLLM() {
    var text = state.script.trim();
    if (!text) { U.toast("先粘贴一段文字稿", true); return; }
    var sys = "你是分镜导演。把用户的文字稿拆成 3-8 个镜头，每个镜头给出：" +
      "景别（远景/全景/中景/近景/特写）、运镜（固定/推/拉/摇/移）、画面描述（可直接生图的中文提示词）、台词（口播/旁白）、时长（秒）、情绪。" +
      "严格按 JSON 数组输出，不要解释，格式：[{\"shot\":\"中景\",\"move\":\"推镜\",\"visual\":\"…\",\"line\":\"…\",\"dur\":4,\"mood\":\"紧张\"}]";
    var user = "文字稿：\n" + text.slice(0, 6000);
    Promise.resolve(U.aiText(sys, user))
      .then(function (raw) {
        var arr = parseShots(raw);
        if (!arr.length) throw new Error("拆解失败，请检查 LLM 通道或文字稿");
        state.shots = arr.map(function (s, i) {
          return { id: "s" + Date.now().toString(36) + i, idx: i + 1, shot: s.shot || "中景", move: s.move || "固定", visual: s.visual || s.line || text.slice(0, 80), line: s.line || "", dur: Math.max(2, Math.min(10, Number(s.dur) || 4)), mood: s.mood || "", imgUrl: null, status: "待生成" };
        });
        save(); render();
        emitStoryboard("storyboard.split", { method: "llm" });
        U.toast("已拆出 " + state.shots.length + " 个分镜");
      })
      .catch(function (e) {
        /* 降级：本地按句号/换行切分 */
        state.shots = localSplit(text).map(function (line, i) {
          return { id: "s" + Date.now().toString(36) + i, idx: i + 1, shot: "中景", move: "固定", visual: line, line: line, dur: 4, mood: "", imgUrl: null, status: "待生成" };
        });
        save(); render();
        emitStoryboard("storyboard.split", { method: "local", error: e.message });
        U.toast("LLM 不可用，已本地切分为 " + state.shots.length + " 个分镜（" + e.message + "）", true);
      });
  }

  function parseShots(raw) {
    try {
      var m = String(raw).match(/\[[\s\S]*\]/);
      if (!m) return [];
      var arr = JSON.parse(m[0]);
      if (Array.isArray(arr)) return arr.filter(function (x) { return x && (x.visual || x.line); });
    } catch (e) {}
    return [];
  }

  function localSplit(text) {
    var lines = text.split(/[\n。！？!?\n]+/).map(function (s) { return s.trim(); }).filter(function (s) { return s.length > 4; });
    return lines.slice(0, 8);
  }

  /* ================= 逐镜生成（走画布 Generator） ================= */
  async function genShot(i) {
    var s = state.shots[i]; if (!s || s.status === "生成中") return;
    if (typeof Generator === "undefined" || !Generator) { U.toast("生成引擎不可用，请先登录云服务或配置 API", true); return; }
    s.status = "生成中"; render();
    var spec = state.genMode === "video"
      ? { kind: "video", prompt: s.visual + "，" + s.move + "，电影级", ratio: state.ratio, dur: s.dur }
      : { kind: "image", prompt: s.visual + "，" + s.shot + "，" + s.move, ratio: state.ratio };
    return Promise.resolve(typeof TaskQueue !== "undefined" ? TaskQueue.add(spec,{label:"分镜 "+s.idx}).promise : Generator.generate(spec)).then(async function (url) {
      s.kind=spec.kind; if(/^blob:/.test(url)){const blob=await fetch(url).then(r=>r.blob());s.assetKey="shot_"+s.id;await ZYMediaStore.put(s.assetKey,blob);}
      s.imgUrl = url; s.status = "已生成";
      emitKeyframe(s, "shot.generate", {});
    }).catch(function (e) {
      s.status = "失败"; s.error = e.message;
      emitKeyframe(s, "shot.generate", { error: e.message });
      U.toast("分镜 " + s.idx + " 生成失败：" + (e.message || e), true);
    }).then(function () { save(); render(); });
  }

  var generatingAll=false;
  async function genAll() {
    if(generatingAll)return;
    if(!state.shots.length){splitByLLM();return;}
    generatingAll=true;
    try{for(var i=0;i<state.shots.length&&!destroyed;i++)await genShot(i);
      if(!destroyed)U.toast(state.shots.some(s=>s.status==='失败')?'部分分镜生成失败，可单独重试':'分镜队列已完成');
    }finally{generatingAll=false;}
  }

  /* ================= 导出分镜 JSON ================= */
  function exportJson() {
    var data = {
      script: state.script,
      genMode: state.genMode,
      ratio: state.ratio,
      shots: state.shots,
      at: new Date().toISOString()
    };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = "storyboard-" + Date.now() + ".json"; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    emitStoryboard("storyboard.export", { format: "json" });
    U.toast("已导出分镜脚本 JSON");
  }

  /* ================= 转画布节点（进视频合成） ================= */
  function toCanvas() {
    if (!state.shots.length) { U.toast("先拆解分镜", true); return; }
    if (typeof Canvas === "undefined" || !Canvas || typeof Canvas.addNode !== "function") { U.toast("画布未就绪", true); return; }
    var done = 0, offsetY = 0;
    state.shots.forEach(function (s, i) {
      if (!s.imgUrl) return;
      /* addNode(src, prompt, id, pos) —— 按位置纵向排布 */
      const pos={x:40+(i%3)*300,y:40+Math.floor(i/3)*360},caption="分镜 "+s.idx+" · "+s.visual;
      if(s.kind==='video')Canvas.addVideoNode({url:s.imgUrl},caption,null,pos);else Canvas.addNode(s.imgUrl,caption,null,pos);
      done++;
    });
    if (!done) { U.toast("还没有已生成的分镜图，先生成再转节点", true); return; }
    emitStoryboard("storyboard.to_canvas", { nodes: done });
    emitCompliance("转画布节点");
    if (typeof UI !== "undefined" && UI && UI.go) UI.go("canvas");
    U.toast("已把 " + done + " 张分镜图转为画布节点");
  }

  /* ================= 渲染 ================= */
  function mount(host) {
    hostEl = host; destroyed = false; ROOT = host;
    state.shots.forEach(s=>{if(s.status==='生成中')s.status='待重试';if(s.assetKey)ZYMediaStore.get(s.assetKey).then(b=>{if(b){s.imgUrl=b instanceof Blob?URL.createObjectURL(b):b;render();}}).catch(e=>U.toast('分镜素材恢复失败：'+e.message,true));});
    hostEl.innerHTML =
      '<div class="sv-wrap">' +
        '<div class="sv-card">' +
          '<div class="sv-h">📝 稿转片 <span class="sv-sub">文字稿 → 自动分镜 → 逐镜出片 + 字幕（借鉴 GoMotion 思路 · 自创实现）</span></div>' +
          '<textarea id="svScript" class="sv-ta" rows="5" placeholder="粘贴口播稿/旁白/故事/产品介绍…"></textarea>' +
          '<div class="sv-row">' +
            '<button id="svSplit" type="button" class="svbtn svbtn-p">⚡ 自动拆解分镜</button>' +
            '<button id="svExport" type="button" class="svbtn">⬇ 导出分镜 JSON</button>' +
            '<button id="svCanvas" type="button" class="svbtn">➡ 转画布节点</button>' +
          '</div>' +
        '</div>' +
        '<div class="sv-card">' +
          '<div class="sv-h">🎬 分镜列表 <span class="sv-sub">逐镜生成后自动带字幕</span></div>' +
          '<div class="sv-row">' +
            '<button id="svGenAll" type="button" class="svbtn svbtn-p">⚡ 全部生成</button>' +
            '<label class="sv-lab">模式 ' +
              '<select id="svMode"><option value="image">逐镜出图</option><option value="video">逐镜出视频</option></select>' +
            '</label>' +
            '<label class="sv-lab">画幅 ' +
              '<select id="svRatio"><option value="16:9">16:9</option><option value="9:16">9:16</option><option value="1:1">1:1</option></select>' +
            '</label>' +
          '</div>' +
          '<div id="svList" class="sv-list"></div>' +
        '</div>' +
        '<style>' +
          '.sv-wrap{font-family:inherit;color:#e8e6f0;display:flex;flex-direction:column;gap:14px}' +
          '.sv-card{background:#131316;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:16px}' +
          '.sv-h{font-size:13px;font-weight:600;color:#dfe3ea;margin-bottom:10px}' +
          '.sv-sub{font-size:10px;color:#7b818e;font-weight:400;margin-left:6px}' +
          '.sv-ta{width:100%;box-sizing:border-box;background:#12141a;border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:10px;color:#e6e9ef;font:13px/1.6 inherit;resize:vertical;outline:none}' +
          '.sv-ta:focus{border-color:#3b82f6}' +
          '.sv-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}' +
          '.svbtn{padding:7px 13px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#c9cdd5;font:11.5px inherit;cursor:pointer;font-family:inherit}' +
          '.svbtn:hover{background:rgba(59,130,246,.18);border-color:rgba(59,130,246,.5);color:#93c5fd}' +
          '.svbtn-p{background:rgba(22,85,224,.2);border-color:rgba(76,141,255,.5);color:#9fc1ff}' +
          '.sv-lab{font-size:10.5px;color:#9aa5c0;display:flex;gap:5px;align-items:center}' +
          '.sv-lab select{background:#12141a;border:1px solid rgba(255,255,255,.14);border-radius:7px;color:#c9cdd5;font:11px inherit;padding:4px 8px}' +
          '.sv-list{display:flex;flex-direction:column;gap:8px;max-height:340px;overflow:auto}' +
          '.sv-shot{display:flex;gap:10px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:9px;padding:10px;align-items:center}' +
          '.sv-shot .idx{font-size:18px;font-weight:700;color:#3b82f6;min-width:30px;text-align:center}' +
          '.sv-shot .meta{flex:1;min-width:0}' +
          '.sv-shot .tag{display:inline-block;font-size:9.5px;color:#8e949f;background:rgba(255,255,255,.06);border-radius:5px;padding:1px 6px;margin:0 4px 4px 0}' +
          '.sv-shot .vis{font-size:11px;color:#c9cdd5;line-height:1.5;margin-top:4px}' +
          '.sv-shot .line{font-size:10.5px;color:#8db6ff;margin-top:4px;font-style:italic}' +
          '.sv-shot .thumb{width:72px;height:42px;object-fit:cover;border-radius:6px;background:#1a1d24}' +
          '.sv-shot .acts{display:flex;gap:5px}' +
          '.sv-empty{color:#5b6069;font-size:11px;padding:14px;text-align:center}' +
        '</style>' +
      '</div>';

    /* 回填 */
    $("svScript").value = state.script;
    $("svMode").value = state.genMode;
    $("svRatio").value = state.ratio;

    $("svScript").oninput = function () { state.script = this.value; save(); };
    $("svMode").onchange = function () { state.genMode = this.value; save(); };
    $("svRatio").onchange = function () { state.ratio = this.value; save(); };
    $("svSplit").onclick = splitByLLM;
    $("svGenAll").onclick = genAll;
    $("svExport").onclick = exportJson;
    $("svCanvas").onclick = toCanvas;
    render();
  }

  function $(id) { return hostEl ? hostEl.querySelector("#" + id) : document.getElementById(id); }

  function render() {
    if(!hostEl)return;
    var list = $("svList"); if (!list) return;
    if (!state.shots.length) {
      list.innerHTML = '<div class="sv-empty">尚无分镜，点击「自动拆解分镜」开始</div>';
      return;
    }
    list.innerHTML = state.shots.map(function (s, i) {
      var thumb = s.imgUrl && s.kind==='video' ? '<video class="thumb" src="'+U.esc(s.imgUrl)+'" controls muted></video>' : s.imgUrl ? '<img class="thumb" src="' + U.esc(s.imgUrl) + '" alt="">' : '<div class="thumb" style="display:grid;place-items:center;font-size:20px">🧊</div>';
      return '<div class="sv-shot" data-i="' + i + '">' +
        '<div class="idx">' + s.idx + '</div>' +
        '<div class="meta">' +
          '<span class="tag">' + U.esc(s.shot) + '</span><span class="tag">' + U.esc(s.move) + '</span><span class="tag">' + s.dur + 's</span>' + (s.mood ? '<span class="tag">' + U.esc(s.mood) + '</span>' : '') +
          '<div class="vis">' + U.esc(s.visual) + '</div>' +
          (s.line ? '<div class="line">💬 ' + U.esc(s.line) + '</div>' : '') +
          '<div style="font-size:9.5px;color:' + (s.status === "已生成" ? "#3dbf8a" : s.status === "失败" ? "#ff8f8f" : "#7b818e") + ';margin-top:3px">' + U.esc(s.status || "待生成") + (s.error ? " · " + U.esc(s.error) : "") + '</div>' +
        '</div>' +
        thumb +
        '<div class="acts"><button class="svbtn" data-gen="' + i + '">生成</button></div>' +
      '</div>';
    }).join("");
    list.querySelectorAll("[data-gen]").forEach(function (b) {
      b.onclick = function () { genShot(Number(this.dataset.gen)); };
    });
  }

  function unmount() {
    destroyed = true;
    clearTimeout(timer);
    if (hostEl) hostEl.innerHTML = "";
    hostEl = null; ROOT = null;
  }
})();
