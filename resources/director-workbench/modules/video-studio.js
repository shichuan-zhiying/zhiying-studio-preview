/* 智影画布视频编辑器。维护说明及第三方核查见 docs/reviews/commercial-audit.md。
 * 本轮持久化、同步与原生录制逻辑独立编写。既有代码来源仍需按核查清单审计。 */
(function () {
  "use strict";

  if (!window.ZYExt || typeof ZYExt.register !== "function") {
    console.warn("[视频合成发布] ZYExt 契约层未就绪，跳过注册");
    return;
  }

  /* ================= 状态 ================= */
  var state = {
    clips: [],          // {id,type,name,url,dur,start,track,text,color,fontSize,x,y,scale,opacity}
    shots: [],          // 分镜直出：{id, clipId, dur, order}
    playing: false,
    currentTime: 0,
    duration: 0,
    exporting: false
  };
  var _raf = null;
  var _urls = [];       // 需释放的 objectURL
  var _host = null;
  var _els = {};
  var mediaCache = {};  // clipId -> {el, ready}（提升到模块级，unmount 也需访问）

  var files={},ready=false,loading=false,saveChain=Promise.resolve(),audioCtx=null,audioOut=null,recordCancel=null,lastTick=0;
  function reflow(track){let t=0;state.clips.filter(c=>c.track===track).forEach(c=>{c.start=t;t+=c.dur||0;});}
  function persist(){if(!ready)return;const snapshot={clips:state.clips.map(c=>Object.assign({},c,{url:'',blob:files[c.id]})),shots:state.shots.slice()};saveChain=saveChain.catch(()=>{}).then(()=>ZYMediaStore.put('videoStudio_project',snapshot)).catch(e=>ZYExt.util.toast('视频项目未保存：'+e.message,true));}
  function cacheClip(c){
    if(c.type==='text')return;
    const el=document.createElement(c.type==='image'?'img':c.type==='audio'?'audio':'video');
    mediaCache[c.id]={el,ready:false};el.preload='auto';el.playsInline=true;el.muted=true;
    const loaded=()=>{mediaCache[c.id].ready=true;if(c.type!=='image')c.dur=c.dur||(Number.isFinite(el.duration)&&el.duration>0?el.duration:5);if(_host)renderAll();};
    el.onload=loaded;el.onloadeddata=loaded;el.onseeked=()=>{if(_host)renderFrame();};el.onerror=()=>ZYExt.util.toast('素材无法读取：'+c.name,true);el.src=c.url;
  }
  function importMedia(blob,name){
    if(!ready||state.exporting){ZYExt.util.toast('项目加载或导出中，请稍后导入',true);return false;}
    if(!['image','video','audio'].includes(blob.type.split('/')[0])){ZYExt.util.toast('不支持的素材类型',true);return false;}
    const type=blob.type.split('/')[0],c={id:uid(),type,name:name||'导入素材',url:URL.createObjectURL(blob),dur:type==='image'?5:0,start:type==='audio'?0:state.duration,track:type==='image'?'V2':type==='audio'?'A':'V1',scale:1,opacity:1};
    files[c.id]=blob;_urls.push(c.url);state.clips.push(c);cacheClip(c);renderAll();return true;
  }
  async function initAudio(){
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    if(!audioCtx){audioCtx=new AC();audioOut=audioCtx.createMediaStreamDestination();}
    await audioCtx.resume();
    state.clips.forEach(c=>{const m=mediaCache[c.id];if(m&&c.type!=='image'&&c.type!=='text'&&!m.source){m.source=audioCtx.createMediaElementSource(m.el);m.source.connect(audioOut);m.source.connect(audioCtx.destination);m.el.muted=false;}});
  }
  function syncMedia(play){state.clips.forEach(c=>{const m=mediaCache[c.id];if(!m||!['video','audio'].includes(c.type))return;const v=m.el,t=state.currentTime-(c.start||0),active=c.track!=='HOLD'&&t>=0&&t<c.dur;
    if(!active){v.pause();return;}const target=Math.max(0,Math.min(t,Number.isFinite(v.duration)?Math.max(0,v.duration-.02):t));
    if(Math.abs(v.currentTime-target)>(play?.2:.02))try{v.currentTime=target;}catch(_){}
    if(play&&v.paused)v.play().catch(()=>{});else if(!play)v.pause();});}
  var TRACKS = [
    { id: "V1", label: "视频轨 V1", color: "#5b9bd5" },
    { id: "V2", label: "叠加轨 V2", color: "#7a6fd0" },
    { id: "T", label: "文字轨 T", color: "#e8a33d" },
    { id: "A", label: "音频轨 A", color: "#3dbf8a" }
  ];

  /* ================= 工具 ================= */
  function uid() { return "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function fmt(t) { t = Math.max(0, t); var m = Math.floor(t / 60), s = (t % 60).toFixed(1); return m + ":" + (s < 10 ? "0" : "") + s; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; }); }

  /* ================= 模块挂载 ================= */
  function mount(host) {
    _host = host;
    host.innerHTML =
      '<div class="vs-wrap" style="max-width:1120px;margin:0 auto;font:14px/1.6 system-ui,-apple-system,sans-serif;color:#dfe3ea">' +
        /* 头部 */
        '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid rgba(255,255,255,.1);flex-wrap:wrap;gap:10px">' +
          '<div><div style="font-size:18px;font-weight:700;color:#fff">🎬 视频合成发布 <span style="font-size:11px;font-weight:400;color:#8e949f;margin-left:8px">多轨时间轴 · canvas 合成 · WebM/MP4 导出</span></div>' +
          '<div style="font-size:12px;color:#8e949f;margin-top:4px">本地多轨合成 · 草稿自动保存到当前浏览器</div></div>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
            '<button id="vsPlay" type="button" style="padding:7px 14px;border-radius:8px;font-size:13px;cursor:pointer;background:rgba(91,155,213,.18);border:1px solid rgba(91,155,213,.5);color:#8db6ff">▶ 播放</button>' +
            '<button id="vsExportWebm" type="button" style="padding:7px 14px;border-radius:8px;font-size:13px;cursor:pointer;background:rgba(61,191,138,.16);border:1px solid rgba(61,191,138,.5);color:#3dbf8a">⬇ 导出 WebM</button>' +
            '<button id="vsExportMp4" type="button" style="padding:7px 14px;border-radius:8px;font-size:13px;cursor:pointer;background:rgba(232,163,61,.14);border:1px solid rgba(232,163,61,.5);color:#e8a33d">⬇ 导出 MP4</button>' +
            '<button id="vsClear" type="button" style="padding:7px 14px;border-radius:8px;font-size:13px;cursor:pointer;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.14);color:#8e949f">🗑 清空</button>' +
          '</div>' +
        '</div>' +
        '<div style="display:grid;grid-template-columns:240px 1fr;gap:14px">' +
          /* 左：素材库 */
          '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px">' +
            '<div style="font-size:13px;font-weight:600;color:#9fb3d1;margin-bottom:10px">📦 素材库</div>' +
            '<label for="vsFile" style="display:block;padding:14px;text-align:center;background:rgba(91,155,213,.08);border:1px dashed rgba(91,155,213,.4);border-radius:10px;cursor:pointer;font-size:12px;color:#8db6ff">⬆ 上传图片/视频/音频</label>' +
            '<input id="vsFile" type="file" accept="image/*,video/*,audio/*" multiple style="display:none">' +
            '<div id="vsLib" style="margin-top:10px;font-size:11px;color:#5b6069">暂无素材，上传后显示。点击素材添加到时间轴。</div>' +
          '</div>' +
          /* 右：预览 + 时间轴 */
          '<div style="display:flex;flex-direction:column;gap:12px">' +
            '<div style="background:#0a0a0e;border:1px solid rgba(255,255,255,.08);border-radius:12px;overflow:hidden">' +
              '<canvas id="vsCanvas" width="640" height="360" style="display:block;width:100%;background:#000"></canvas>' +
              '<div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:rgba(255,255,255,.02);border-top:1px solid rgba(255,255,255,.06)">' +
                '<input id="vsSeek" type="range" min="0" max="1000" value="0" style="flex:1;accent-color:#5b9bd5">' +
                '<span id="vsTime" style="font-size:11px;color:#8e949f;min-width:70px;text-align:right">0:00.0 / 0:10.0</span>' +
              '</div>' +
            '</div>' +
            '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
                '<div style="font-size:13px;font-weight:600;color:#9fb3d1">🎞 时间轴</div>' +
                '<div style="font-size:11px;color:#5b6069">片段可调时长 · 排序 · 删除</div>' +
              '</div>' +
              '<div id="vsTracks" style="min-height:120px"></div>' +
            '</div>' +
            /* 分镜直出（借鉴 WorkRally Rally-Video「分镜直出成片」） */
            '<div style="background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:14px">' +
              '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
                '<div style="font-size:13px;font-weight:600;color:#9fb3d1">🎞 分镜直出 <span style="font-size:11px;font-weight:400;color:#5b6069;margin-left:6px">分镜格按顺序直出成片 · 按镜头顺序合成</span></div>' +
                '<div style="display:flex;gap:6px">' +
                  '<button id="vsShotAdd" type="button" style="padding:5px 10px;border-radius:7px;font-size:12px;cursor:pointer;background:rgba(91,155,213,.16);border:1px solid rgba(91,155,213,.5);color:#8db6ff">＋ 添加分镜</button>' +
                  '<button id="vsShotGo" type="button" style="padding:5px 10px;border-radius:7px;font-size:12px;cursor:pointer;background:rgba(61,191,138,.16);border:1px solid rgba(61,191,138,.5);color:#3dbf8a">⚡ 直出成片</button>' +
                '</div>' +
              '</div>' +
              '<div id="vsShotGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;min-height:40px"></div>' +
              '<div style="font-size:11px;color:#5b6069;margin-top:8px">每个分镜格 = 一个镜头（引用素材库中的片段 + 时长）。「直出成片」按格子顺序把分镜串到时间轴并导出 WebM。</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
        /* 说明 */
        '<div style="margin-top:12px;padding:10px 14px;background:rgba(255,255,255,.02);border:1px solid rgba(255,255,255,.06);border-radius:10px;font-size:12px;color:#8e949f;line-height:1.8">' +
          '<b style="color:#9fb3d1">技术说明：</b>' +
          '合成用单 canvas 逐帧绘制（drawImage/fillText），零重库依赖。导出 WebM 用浏览器原生 MediaRecorder + canvas.captureStream，无需服务器、不上传文件。' +
          'MP4 使用浏览器原生编码；不支持时请选择 WebM。' +
          '<br>⚠ 生成内容合规（版权/肖像/商标）请先走「内容合规自查」模块再发布。' +
        '</div>' +
      '</div>';

    /* 缓存元素 */
    _els = {
      canvas: host.querySelector("#vsCanvas"),
      ctx: host.querySelector("#vsCanvas").getContext("2d"),
      lib: host.querySelector("#vsLib"),
      tracks: host.querySelector("#vsTracks"),
      seek: host.querySelector("#vsSeek"),
      time: host.querySelector("#vsTime"),
      file: host.querySelector("#vsFile"),
      play: host.querySelector("#vsPlay"),
      exportWebm: host.querySelector("#vsExportWebm"),
      exportMp4: host.querySelector("#vsExportMp4"),
      clear: host.querySelector("#vsClear"),
      shotAdd: host.querySelector("#vsShotAdd"),
      shotGo: host.querySelector("#vsShotGo"),
      shotGrid: host.querySelector("#vsShotGrid")
    };


    /* ---------- 外部导入（供 3D 产品展示台等模块调用） ---------- */
    window.ZYExtVideoImport=importMedia;
    _els.file.onchange=e=>{Array.from(e.target.files).forEach(f=>importMedia(f,f.name));e.target.value='';};
    if(!ready&&!loading){loading=true;ZYMediaStore.get('videoStudio_project').then(saved=>{if(saved){state.clips=saved.clips||[];state.shots=saved.shots||[];state.clips.forEach(c=>{if(c.blob){files[c.id]=c.blob;c.url=URL.createObjectURL(c.blob);_urls.push(c.url);delete c.blob;}cacheClip(c);});}ready=true;if(_host)renderAll();}).catch(e=>ZYExt.util.toast('视频草稿恢复失败，请刷新重试：'+e.message,true)).finally(()=>loading=false);}
    /* ---------- 播放控制 ---------- */
    _els.play.onclick = togglePlay;
    _els.seek.oninput = function () { state.currentTime = (this.value / 1000) * state.duration; syncMedia(state.playing); renderFrame(); };
    _els.clear.onclick = function () {
      if(state.exporting)return;syncMedia(false);
      state.clips = [];
      state.currentTime = 0;
      state.playing = false;
      stopAnim();
      renderAll();
    };

    /* ---------- 导出 WebM（原生） ---------- */
    _els.exportWebm.onclick = exportWebm;
    _els.exportMp4.onclick = exportMp4;
    /* ---------- 分镜直出 ---------- */
    _els.shotAdd.onclick = addShot;
    _els.shotGo.onclick = shotDirectExport;

    renderAll();
  }

  /* ================= 时间轴渲染 ================= */
  function renderTracks() {
    var html = "";
    TRACKS.forEach(function (tr) {
      var cls = state.clips.filter(function (c) { return c.track === tr.id; });
      html += '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.04)">' +
        '<div style="min-width:70px;font-size:11px;color:' + tr.color + ';font-weight:600">' + tr.label + '</div>' +
        '<div style="flex:1;display:flex;gap:6px;flex-wrap:wrap;min-height:32px">';
      if (!cls.length) {
        html += '<span style="font-size:10px;color:#4b5058;align-self:center">（空）</span>';
      }
      cls.forEach(function (c) {
        html += '<div data-id="' + c.id + '" style="display:inline-flex;align-items:center;gap:5px;padding:4px 8px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);border-radius:6px;font-size:11px;color:#c9cdd5">' +
          '<span style="max-width:80px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(c.name || (c.type === "text" ? c.text : c.type)) + '</span>' +
          '<input data-act="dur" data-id="' + c.id + '" type="number" min="0.5" max="30" step="0.5" value="' + c.dur + '" style="width:42px;background:#12141a;border:1px solid rgba(255,255,255,.1);border-radius:4px;color:#e6e9ef;font-size:10px;padding:1px 3px" title="时长(秒)">' +
          '<button data-act="up" data-id="' + c.id + '" type="button" style="border:none;background:none;color:#8db6ff;cursor:pointer;font-size:11px" title="上移">▲</button>' +
          '<button data-act="down" data-id="' + c.id + '" type="button" style="border:none;background:none;color:#8db6ff;cursor:pointer;font-size:11px" title="下移">▼</button>' +
          '<button data-act="del" data-id="' + c.id + '" type="button" style="border:none;background:none;color:#e06666;cursor:pointer;font-size:11px" title="删除">✕</button>' +
          '</div>';
      });
      html += '</div></div>';
    });
    _els.tracks.innerHTML = html;

    /* 绑定事件 */
    _els.tracks.querySelectorAll("[data-act]").forEach(function (btn) {
      if(btn.dataset.act==="dur")return;
      btn.onclick = function (e) {
        e.stopPropagation();
        var id = btn.dataset.id, act = btn.dataset.act;
        var idx = state.clips.findIndex(function (c) { return c.id === id; });
        if (idx < 0) return;
        if (act === "up" && idx > 0) { var t = state.clips[idx]; state.clips[idx] = state.clips[idx - 1]; state.clips[idx - 1] = t; }
        if (act === "down" && idx < state.clips.length - 1) { var t2 = state.clips[idx]; state.clips[idx] = state.clips[idx + 1]; state.clips[idx + 1] = t2; }
        if (act === "del") { const m=mediaCache[id];if(m&&m.el.pause)m.el.pause();state.clips.splice(idx, 1); }
        if(act==='up'||act==='down')reflow(state.clips.find(c=>c.id===id).track);
        renderAll();
      };
    });
    _els.tracks.querySelectorAll('[data-act="dur"]').forEach(function (inp) {
      inp.onchange = function () {
        var id = inp.dataset.id;
        var c = state.clips.find(function (x) { return x.id === id; });
        if (c) { c.dur = Math.max(0.5, Math.min(30, parseFloat(inp.value) || c.dur)); }
        if(c)reflow(c.track);
        calcDuration();
        renderAll();
      };
    });
  }

  /* ---------- 素材库渲染 ---------- */
  function renderLib() {
    if (!state.clips.length) {
      _els.lib.innerHTML = '<div style="font-size:11px;color:#5b6069">暂无素材，上传后显示。点击素材添加到时间轴。</div>';
      return;
    }
    var html = "";
    state.clips.forEach(function (c) {
      html += '<div data-lib="' + c.id + '" style="display:flex;align-items:center;gap:6px;padding:5px 8px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.08);border-radius:6px;margin-bottom:4px;cursor:pointer;font-size:11px;color:#c9cdd5">' +
        '<span style="font-size:13px">' + (c.type === "video" ? "🎥" : c.type === "text" ? "📝" : "🖼") + '</span>' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(c.name || c.type) + '</span>' +
        '<span style="font-size:10px;color:#5b6069">' + c.dur.toFixed(1) + 's</span>' +
        '</div>';
    });
    _els.lib.innerHTML = html;
    _els.lib.querySelectorAll("[data-lib]").forEach(function (el) {
      el.onclick = function () {
        var c = state.clips.find(function (x) { return x.id === el.dataset.lib; });
        if (c) {
          /* 添加文字片段 */
          if (c.type === "text") {
            var tc = { id: uid(), type: "text", name: "文字", text: "输入文字", track: "T", start: state.duration, dur: 3, x: 0, y: 0, color: "#ffffff", fontSize: 32 };
            state.clips.push(tc);
          }
          renderAll();
        }
      };
    });
  }

  /* ================= 时长计算（仅统计可渲染轨道 V1/V2/T） ================= */
  function calcDuration() {
    var max = 0;
    state.clips.forEach(function (c) {
      if (c.track === "HOLD") return; /* 隐藏轨不计入 */
      max = Math.max(max, (c.start || 0) + (c.dur || 0));
    });
    state.duration = Math.max(0, max);
    _els.seek.max = 1000;
  }

  /* ================= 分镜直出（借鉴 WorkRally Rally-Video「分镜直出成片」） ================= */
  /* 分镜 = 有序镜头序列。每个分镜引用一个已有素材 clip + 时长，
     「直出成片」按分镜顺序把素材串到 V1 时间轴并一键导出 WebM。 */
  function renderShots() {
    persist();
    if (!_els.shotGrid) return;
    if (!state.shots.length) {
      _els.shotGrid.innerHTML = '<div style="font-size:11px;color:#5b6069;padding:8px">暂无分镜。点「＋ 添加分镜」从素材库挑选镜头，按顺序直出成片。</div>';
      return;
    }
    var html = "";
    state.shots.forEach(function (s, i) {
      var c = state.clips.find(function (x) { return x.id === s.clipId; });
      var thumb = (c && c.type === "image" && c.url) ? '<img src="' + c.url + '" style="width:100%;height:64px;object-fit:cover;border-radius:4px">' : '<div style="width:100%;height:64px;display:grid;place-items:center;background:#12141a;border-radius:4px;font-size:11px;color:#8e949f">' + (c ? (c.type === "video" ? "🎥 视频" : c.type) : "空") + '</div>';
      html += '<div style="position:relative;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:6px">' +
        '<div style="font-size:10px;color:#8db6ff;font-weight:600;margin-bottom:4px">分镜 ' + (i + 1) + ' · ' + s.dur + 's</div>' +
        thumb +
        '<div style="display:flex;gap:4px;margin-top:6px">' +
          '<input data-sd="' + i + '" type="number" min="0.5" max="30" step="0.5" value="' + s.dur + '" style="width:46px;background:#12141a;border:1px solid rgba(255,255,255,.1);border-radius:4px;color:#e6e9ef;font-size:10px;padding:1px 3px" title="分镜时长">' +
          '<button data-su="' + i + '" type="button" style="border:none;background:none;color:#8db6ff;cursor:pointer;font-size:11px;opacity:' + (i === 0 ? .3 : 1) + '">◀</button>' +
          '<button data-sd2="' + i + '" type="button" style="border:none;background:none;color:#e06666;cursor:pointer;font-size:11px">✕</button>' +
        '</div>' +
        '</div>';
    });
    _els.shotGrid.innerHTML = html;
    /* 事件 */
    _els.shotGrid.querySelectorAll("[data-sd]").forEach(function (inp) {
      inp.onchange = function () { var i = +inp.dataset.sd; state.shots[i].dur = Math.max(0.5, Math.min(30, parseFloat(inp.value) || state.shots[i].dur)); renderShots(); };
    });
    _els.shotGrid.querySelectorAll("[data-su]").forEach(function (btn) {
      btn.onclick = function () { var i = +btn.dataset.su; if (i > 0) { var t = state.shots[i]; state.shots[i] = state.shots[i - 1]; state.shots[i - 1] = t; renderShots(); } };
    });
    _els.shotGrid.querySelectorAll("[data-sd2]").forEach(function (btn) {
      btn.onclick = function () { var i = +btn.dataset.sd2; state.shots.splice(i, 1); renderShots(); };
    });
  }
  /* 添加分镜：从素材库选一个未占用的素材，或新增文字分镜 */
  function addShot() {
    /* 优先引用一个未被任何分镜使用的媒体素材（图片/视频） */
    var used = state.shots.map(function (s) { return s.clipId; });
    var c = state.clips.find(function (x) { return x.type !== "text" && used.indexOf(x.id) < 0; });
    if (!c) {
      /* 没有空闲媒体素材，新建一个独立文字分镜 */
      c = { id: uid(), type: "text", name: "分镜文字", text: "第 " + (state.shots.length + 1) + " 镜", track: "T", dur: 3, start: 0, color: "#fff", fontSize: 30 };
      state.clips.push(c);
    }
    state.shots.push({ id: uid(), clipId: c.id, dur: c.type === "text" ? 3 : (c.dur || 3) });
    renderShots();
    ZYExt.util.toast("已添加分镜（引用：" + (c.name || c.type) + "），可调时长/排序");
  }
  /* 直出成片：按分镜顺序把素材串到 V1 时间轴 + 导出 WebM */
  function shotDirectExport() {
    if (!state.shots.length) { ZYExt.util.toast("先添加分镜再直出", true); return; }
    var shotIds = state.shots.map(function (s) { return s.clipId; });
    /* 重排：非分镜素材移到 HOLD 轨（隐藏），分镜素材按序串到 V1 */
    var t = 0;
    state.clips.forEach(function (c) { if (shotIds.indexOf(c.id) < 0) { c.track = "HOLD"; c.start = 0; } });
    state.shots.forEach(function (s) {
      var c = state.clips.find(function (x) { return x.id === s.clipId; });
      if (!c) return;
      c.track = (c.type === "text") ? "T" : "V1"; c.start = t; c.dur = s.dur;
      t += s.dur;
    });
    calcDuration();
    renderAll();
    /* 自动导出 */
    setTimeout(exportWebm, 200);
  }

  /* ================= 合成帧绘制 ================= */
  function renderFrame() {
    var cw = _els.canvas.width, ch = _els.canvas.height, ctx = _els.ctx;
    var t = state.currentTime;
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, cw, ch);

    /* 按轨道顺序绘制（V1 先，V2 叠加，T 文字最后） */
    ["V1", "V2", "T"].forEach(function (track) {
      state.clips.filter(function (c) { return c.track === track; }).forEach(function (c) {
        if (t < (c.start || 0) || t >= (c.start || 0) + c.dur) return;
        var local = t - (c.start || 0);
        var m = mediaCache[c.id];
        if (c.type === "text") {
          drawText(ctx, c, cw, ch, local);
        } else if (c.type === "image" && m && m.ready) {
          drawImageFit(ctx, m.el, c, cw, ch, local);
        } else if (c.type === "video" && m && m.el) {
          var v = m.el;
          if (v.readyState >= 2) drawImageFit(ctx, v, c, cw, ch, local);
        }
      });
    });

    /* 更新时间显示 */
    _els.time.textContent = fmt(t) + " / " + fmt(state.duration);
    _els.seek.value = Math.round((t / (state.duration||1)) * 1000);
  }

  function drawImageFit(ctx, el, c, cw, ch, local) {
    var iw = el.videoWidth || el.naturalWidth || el.width, ih = el.videoHeight || el.naturalHeight || el.height;
    if (!iw || !ih) return;
    var s = c.scale || 1;
    var r = Math.min(cw / iw, ch / ih) * s;
    var dw = iw * r, dh = ih * r;
    var dx = (cw - dw) / 2 + (c.x || 0), dy = (ch - dh) / 2 + (c.y || 0);
    ctx.globalAlpha = c.opacity != null ? c.opacity : 1;
    ctx.drawImage(el, dx, dy, dw, dh);
    ctx.globalAlpha = 1;
  }

  function drawText(ctx, c, cw, ch, local) {
    ctx.save();
    ctx.globalAlpha = c.opacity != null ? c.opacity : 1;
    ctx.font = "700 " + (c.fontSize || 32) + "px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = c.color || "#fff";
    ctx.shadowColor = "rgba(0,0,0,.6)";
    ctx.shadowBlur = 8;
    ctx.fillText(c.text || "", cw / 2 + (c.x || 0), ch / 2 + (c.y || 0));
    ctx.restore();
  }

  /* ================= 播放循环 ================= */
  function tick() {
    _raf = null;
    if (!state.playing) return;
    const now=performance.now();state.currentTime+=(now-lastTick)/1000;lastTick=now;
    if (state.currentTime >= state.duration) {
      state.currentTime = 0;
      /* 循环播放 */
    }
    syncMedia(true);
    renderFrame();
    _raf = requestAnimationFrame(tick);
  }
  function startAnim() { lastTick=performance.now();if (!_raf) _raf = requestAnimationFrame(tick); }
  function stopAnim() { if (_raf) { cancelAnimationFrame(_raf); _raf = null; } }

  async function togglePlay(){if(state.exporting)return;state.playing=!state.playing;await initAudio();_els.play.textContent=state.playing?'⏸ 暂停':'▶ 播放';syncMedia(state.playing);if(state.playing)startAnim();else stopAnim();}
  function download(blob,ext){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='canvas-video-'+Date.now()+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
  async function exportWebm(){if(state.exporting)return;state.exporting=true;try{download(await recordWebm(),'webm');}catch(e){ZYExt.util.toast('导出失败：'+e.message,true);}finally{state.exporting=false;}}

  /* ---------- MP4 导出（FFmpeg.wasm） ----------
   * 流程：canvas 逐帧渲染 → MediaRecorder 录 WebM（vp9）→ FFmpeg.wasm 转 MP4(H.264)。
   * 首次点击才从 CDN 加载 @ffmpeg/ffmpeg + @ffmpeg/util（jsdelivr，CSP 白名单内）。
   * 加载或转码失败自动降级为 WebM 导出，不报错阻断。
   * 参考：ffmpegwasm.net（MIT），自创实现。
   */
  async function recordWebm(preferred){
    if(!ready||!state.clips.length)throw Error('请先添加已加载的素材');
    if(state.clips.some(c=>c.type!=='text'&&(!mediaCache[c.id]||!mediaCache[c.id].ready)))throw Error('素材尚未解码完成，请稍后再导出');
    calcDuration();await initAudio();
    const choices=preferred?[preferred]:['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'];
    const mime=choices.find(t=>MediaRecorder.isTypeSupported(t));if(!mime)throw Error('浏览器不支持所选导出格式');
    const stream=_els.canvas.captureStream(30);if(audioOut)audioOut.stream.getAudioTracks().forEach(t=>stream.addTrack(t.clone()));
    stopAnim();state.playing=false;state.currentTime=0;syncMedia(false);renderFrame();
    return new Promise((resolve,reject)=>{const rec=new MediaRecorder(stream,{mimeType:mime}),chunks=[];let timer,failed=false;
      const cleanup=()=>{clearInterval(timer);recordCancel=null;stream.getTracks().forEach(t=>t.stop());syncMedia(false);};
      rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
      rec.onstop=()=>{cleanup();if(!failed)resolve(new Blob(chunks,{type:mime}));};
      rec.onerror=e=>{failed=true;cleanup();reject(e.error||Error('录制失败'));};
      recordCancel=()=>{failed=true;cleanup();if(rec.state!=='inactive')rec.stop();reject(Error('已取消导出'));};
      syncMedia(true);rec.start();renderFrame();const track=stream.getVideoTracks()[0];if(track.requestFrame)track.requestFrame();const start=performance.now();
      timer=setInterval(()=>{state.currentTime=(performance.now()-start)/1000;if(state.currentTime>=state.duration){rec.stop();return;}syncMedia(true);renderFrame();},1000/30);
    });
  }
  async function exportMp4(){
    if(state.exporting)return;
    const mime=['video/mp4;codecs=avc1.42001E,mp4a.40.2','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime){ZYExt.util.toast('此浏览器不支持原生 MP4，请导出 WebM；转码服务尚未配置',true);return;}
    state.exporting=true;try{download(await recordWebm(mime),'mp4');}catch(e){ZYExt.util.toast('MP4 导出失败：'+e.message,true);}finally{state.exporting=false;}
  }

  /* ================= 汇总渲染 ================= */
  function renderAll() {
    if(!_host)return;
    calcDuration();
    renderTracks();
    renderLib();
    renderShots();
    renderFrame();
  }

  /* ================= 卸载清理 ================= */
  function unmount(){if(recordCancel)recordCancel();state.playing=false;stopAnim();syncMedia(false);persist();_host=null;}

  /* ================= 注册 ================= */
  ZYExt.register({
    id: "videoStudio",
    name: "视频合成发布",
    icon: "🎬",
    order: 58,
    mount: mount,
    unmount: unmount
  });
})();
