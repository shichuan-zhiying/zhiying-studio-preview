
/* =====================================================================
 * 智影画布 · 模块化架构 v2.0.0
 * 独立模块：EventBus / Config / Services / Generator / Canvas / UI / App
 * 解耦原则：模块间不共享可变全局状态；生成核心不知画布存在；
 *           画布通过注入接口请求生成；异步通知一律走 EventBus。
 * ===================================================================== */

/* ============ 0.0 版本信息（单一来源；本地要改版本号只动这里） ============ */
const APP_VERSION="2.0.0";

/* ============ 0. 基础设施：DOM / 安全存储 / 提示 / 转义 / 事件总线 ============ */
const $ = id => document.getElementById(id);
const esc = v => String(v==null?"":v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const store = (()=>{
  const mem={}; let ok=false;
  try{ const k="__zy_probe__"; localStorage.setItem(k,"1"); localStorage.removeItem(k); ok=true; }catch(_){ ok=false; }
  return {
    get(k){ try{ return k in mem?mem[k]:(ok?localStorage.getItem(k):null); }catch(_){ return k in mem?mem[k]:null; } },
    set(k,v){ try{ if(!ok)throw Error('本机存储不可用');localStorage.setItem(k,v);delete mem[k];return true;}catch(e){mem[k]=v;if(!this.warned){this.warned=true;setTimeout(()=>toast('本机存储不可用或空间已满，当前修改仅保留到关闭页面，请先导出备份',true),0);}return false;} }
  };
})();
function toast(m,e){ const t=$("toast"); t.textContent=m; t.className="on"+(e?" err":""); clearTimeout(t._h); t._h=setTimeout(()=>t.className="",3400); }
window.addEventListener("error",ev=>{ try{ toast("页面脚本异常："+(ev.message||"未知错误"),true); }catch(_){} });
window.addEventListener("unhandledrejection",ev=>{ try{ toast("异步异常："+((ev.reason&&ev.reason.message)||"未知"),true); }catch(_){} });

/* EventBus —— 模块间唯一异步通信通道（进度、结果、作品、最近生成等横切通知） */
const bus=(()=>{
  const map=new Map();
  return {
    on(ev,fn){ if(!map.has(ev)) map.set(ev,new Set()); map.get(ev).add(fn); return ()=>map.get(ev).delete(fn); },
    off(ev,fn){ const s=map.get(ev); if(s) s.delete(fn); },
    emit(ev,payload){ const s=map.get(ev); if(s) [...s].forEach(fn=>{ try{ fn(payload); }catch(e){ console.error("[bus]",ev,e); } }); }
  };
})();

/* ============ 1. Config 设置中心（响应式配置快照，不承载运行时状态） ============ */
const Config=(()=>{
  const DEF={engine:"platform",apiBase:"",apiKey:"",apiModel:"",llm:"glm-5.3-flash",share:"private",
  videoApiBase:"",videoApiPath:"/videos/generations",videoApiModel:"",videoProtocol:"openai",videoResolution:"768P",comfyBase:"http://127.0.0.1:8188",comfyDiffusion:"moss_image_sft_int8_convrot.safetensors",comfyTextEncoder:"qwen3.5_9b_int8_convrot.safetensors",comfyVae:"flux2-vae.safetensors",agentApiBase:"",agentApiKey:"",agentApiModel:"",agentApiProtocol:"responses",gateway:"",moderationUrl:"",auditUrl:"",maxConcurrency:6,
  /* 模型接入路由表：为后续接入外部模型（Kimi/DeepSeek/豆包/GLM/即梦等）预留的统一映射。
     每条 {id,label,provider,engine,kind,model,base} 声明该模型走哪个引擎/通道与模型名，
     Services 的 ModelAdapter 依此把 spec.model 解析为具体路由。 */
  modelRouting:[
    {id:"jimeng-seedance-2.5",label:"即梦 Seedance 2.5",provider:"jimeng",engine:"platform",kind:"video",model:"seedance-2.5",base:""},
    {id:"doubao-seedream-5.0-flash",label:"Doubao Seedream 5.0-flash",provider:"doubao",engine:"custom",kind:"image",model:"doubao-seedream-5.0-flash",base:""},
    {id:"glm-5.3-flash",label:"GLM-5.3-Flash",provider:"zhipu",engine:"custom",kind:"image",model:"glm-5.3-flash",base:""},
    {id:"deepseek-v4.1-flash",label:"DeepSeek-V4.1-Flash经济版",provider:"deepseek",engine:"custom",kind:"image",model:"deepseek-v4.1-flash",base:""},
    {id:"kimi-k3.1-pro",label:"Kimi-K3.1-Pro",provider:"moonshot",engine:"custom",kind:"image",model:"kimi-k3.1-pro",base:""},
    {id:"comfy-moss",label:"ComfyUI MOSS-Image",provider:"comfy",engine:"comfyui",kind:"image",model:"moss_image_sft_int8_convrot",base:"http://127.0.0.1:8188"}
  ]};
  let s, volatileKey="", volatileAgentKey="", volatileVideoKey="";
  try{
    const saved=JSON.parse(store.get("zy_settings")||"{}");
    if(saved&&typeof saved==="object"){
      if(saved.apiKey){ try{ sessionStorage.setItem("zy_session_api_key",saved.apiKey); }catch(_){} delete saved.apiKey; }
      if(saved.agentApiKey){ try{ sessionStorage.setItem("zy_agent_session_key",saved.agentApiKey); }catch(_){} delete saved.agentApiKey; }
      if(saved.videoApiKey){ try{ sessionStorage.setItem("zy_video_session_key",saved.videoApiKey); }catch(_){} delete saved.videoApiKey; }
      store.set("zy_settings",JSON.stringify(saved));
      s=Object.assign({},DEF,saved);
    }else s=Object.assign({},DEF);
  }catch(_){ s=Object.assign({},DEF); }
  try{ volatileKey=sessionStorage.getItem("zy_session_api_key")||""; volatileAgentKey=sessionStorage.getItem("zy_agent_session_key")||""; volatileVideoKey=sessionStorage.getItem("zy_video_session_key")||""; }catch(_){}
  s.apiKey=volatileKey; s.agentApiKey=volatileAgentKey; s.videoApiKey=volatileVideoKey;
  return {
    get(k){ return k?s[k]:Object.assign({},s); },
    set(patch){
      patch=patch||{}; Object.assign(s,patch);
      if(Object.prototype.hasOwnProperty.call(patch,"apiKey")){
        volatileKey=String(patch.apiKey||"");
        try{ if(volatileKey) sessionStorage.setItem("zy_session_api_key",volatileKey); else sessionStorage.removeItem("zy_session_api_key"); }catch(_){}
      }
      if(Object.prototype.hasOwnProperty.call(patch,"agentApiKey")){
        volatileAgentKey=String(patch.agentApiKey||"");
        try{ if(volatileAgentKey) sessionStorage.setItem("zy_agent_session_key",volatileAgentKey); else sessionStorage.removeItem("zy_agent_session_key"); }catch(_){}
      }
      if(Object.prototype.hasOwnProperty.call(patch,"videoApiKey")){
        volatileVideoKey=String(patch.videoApiKey||"");
        try{ if(volatileVideoKey) sessionStorage.setItem("zy_video_session_key",volatileVideoKey); else sessionStorage.removeItem("zy_video_session_key"); }catch(_){}
      }
      const persisted=Object.assign({},s); delete persisted.apiKey; delete persisted.agentApiKey; delete persisted.videoApiKey;
      store.set("zy_settings",JSON.stringify(persisted));
      bus.emit("config:changed",Object.assign({},s));
    },
    onChange(fn){ return bus.on("config:changed",fn); }
  };
})();

/* ============ 2. Services 云服务（SDK / 认证 / 存储 / 数据库 / LLM / 作品持久化） ============ */
const Services=(()=>{
  const PUBLIC={
    endpoint:"https://zhiying-canvas.app.workbuddy.host",
    oauthRelayBaseUrl:"https://www.workbuddy.cn/v2/as/genie-baas/oauth",
    publishableKey:"wbpk_9cNDQ3mi0KAW6ClH2LjwoH_1vVee0UdWwjOqqC4e6fTKITgIwQNpgrg"
  };
  const SDK_SOURCES=[
    "https://fastly.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@1.4.0/lib/index.global.js",
    "https://cdn.jsdelivr.net/npm/@tencent-ai/workbuddy-cloud-sdk@1.4.0/lib/index.global.js",
    "https://unpkg.com/@tencent-ai/workbuddy-cloud-sdk@1.4.0/lib/index.global.js"
  ];
  let cloud=null, session=null;
  function loadOneSrc(url,timeout){
    return new Promise(res=>{
      const s=document.createElement("script"); s.src=url; s.async=true;
      const t=setTimeout(()=>done(false),timeout);
      function done(ok){ clearTimeout(t); s.onload=s.onerror=null; if(!ok) s.remove(); res(ok); }
      s.onload=()=>done(true); s.onerror=()=>done(false);
      document.head.appendChild(s);
    });
  }
  async function loadSdk(){
    if(typeof WorkBuddyCloud!=="undefined") return true;
    for(const u of SDK_SOURCES){ if(await loadOneSrc(u,8000)){ if(typeof WorkBuddyCloud!=="undefined") return true; } }
    return false;
  }
  async function init(){
    $("stateTag").textContent="连接云服务…";
    if(!(await loadSdk())){ $("stateTag").textContent="离线模式";
      toast("平台云服务未连接：当前本机工作台可用，云端保存尚未接入",true); return false; }
    cloud=WorkBuddyCloud.createWorkBuddyCloud({endpoint:PUBLIC.endpoint,oauthRelayBaseUrl:PUBLIC.oauthRelayBaseUrl,publishableKey:PUBLIC.publishableKey});
    await restoreAuth();
    return true;
  }
  async function continueNormalStartup(){
    const s=await cloud.auth.getSession();
    if(s.error){ $("stateTag").textContent="云服务未连接"; return; }
    session=s.data; bus.emit("auth:changed",session); if(session) bus.emit("works:reload-mine");
  }
  async function restoreAuth(){
    const url=new URL(location.href);
    if(!url.searchParams.has("code")&&!url.searchParams.has("error")){ await continueNormalStartup(); return; }
    const provider=url.searchParams.get("provider");
    if(provider!=="wechat"&&provider!=="workbuddy"){ bus.emit("auth:error","授权回调缺少有效登录方式，请重新登录。"); return; }
    const h=provider==="wechat"?cloud.auth.handleWechatWebCallback:cloud.auth.handleWorkBuddyCallback;
    if(typeof h!=="function"){ bus.emit("auth:error","当前 SDK 不支持该登录方式。"); return; }
    const r=await h.call(cloud.auth);
    if(r.error){ bus.emit("auth:error",r.error.message); return; }
    if(r.data){ ["code","state","provider"].forEach(k=>url.searchParams.delete(k)); history.replaceState(null,"",url.pathname+url.search+url.hash);
      session=r.data; bus.emit("auth:changed",session); bus.emit("works:reload-mine"); } else await continueNormalStartup();
  }
  function requireLogin(){
    if(window.ZYCreditsGateway?.hasSession())return true;
    window.ZYCreditsGateway?.openLogin();toast('请先登录积分账户；AI 生成需要积分',true);return false;
  }
  async function sendOtp(phone){ return cloud.auth.sendOtp({phone}); }
  async function verifyOtp(payload){
    const d=await cloud.auth.verifyOtp(payload);
    if(!d.error){ session={user:d.data.user}; bus.emit("auth:changed",session); bus.emit("works:reload-mine"); }
    return d;
  }
  async function wechatLogin(){
    const r=await cloud.auth.signInWithOAuth({provider:"wechat",redirectTo:location.origin});
    if(!r.error) location.assign(r.data.url); return r;
  }
  async function signOut(){ await cloud.auth.signOut(); session=null; bus.emit("auth:changed",null); }
  async function llmText(system,user,model,signal){
    if(!window.ZYCreditsGateway)throw Error('积分服务尚未加载，已阻止模型调用');
    return ZYCreditsGateway.text(system,user,signal,model);
  }
  function toBlob(src){
    if(src.startsWith("data:")){
      const [h,b]=src.split(","); const mime=(h.match(/data:([^;]+)/)||[,"image/png"])[1];
      const bin=atob(b); const arr=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++) arr[i]=bin.charCodeAt(i);
      return Promise.resolve(new Blob([arr],{type:mime}));
    }
    return fetch(src).then(r=>{ if(!r.ok) throw new Error("下载图片失败"); return r.blob(); });
  }
  /* 保存时显式「AI生成」标识（合规留痕的一部分，与生成审核解耦） */
  async function labelAI(b){
    if(!b||!b.type||!b.type.startsWith("image/")) return b;
    try{ const bm=await createImageBitmap(b),c=document.createElement("canvas"); c.width=bm.width; c.height=bm.height; const x=c.getContext("2d"); x.drawImage(bm,0,0);
      const f=Math.max(14,Math.round(bm.width/40)); x.font="600 "+f+"px sans-serif"; const w=x.measureText("AI生成").width+f;
      x.fillStyle="rgba(0,0,0,.45)"; x.fillRect(c.width-w-8,c.height-f*1.8-8,w,f*1.8); x.fillStyle="#fff"; x.fillText("AI生成",c.width-w-8+f/2,c.height-8-f*.5);
      return await new Promise(r=>c.toBlob(r,"image/png")); }catch(e){ return b; }
  }
  /* 作品持久化：纯数据契约 {src,prompt,meta} → record；不读全局、不读画布 DOM */
  async function saveWork({src,prompt,meta}){
    meta=meta||{};
    let blob=await toBlob(src); blob=await labelAI(blob);
    const cfg=Config.get();
    const path=cloud.storage.userPath(session.user.id,"works/"+Date.now()+"-"+Math.random().toString(36).slice(2,8)+".png");
    const up=await cloud.storage.upload(path,blob,{contentType:blob.type||"image/png",upsert:false});
    if(up.error) throw new Error(up.error.message);
    const ins=await cloud.database.from("works").insert({
      prompt, enhanced_prompt:prompt, image_path:path,
      ratio:meta.ratio||"1:1", style:meta.style||null, pos:meta.pos||null,
      model:meta.model||(cfg.engine==="platform"?"hunyuan-image-alpha":cfg.apiModel),
      shared:(meta.shared!=null?meta.shared:cfg.share==="public"), owner_name:session.user.name||null
    }).select();
    if(ins.error){ try{ const st=cloud.storage,f=st.remove||st.delete; if(f) await f.call(st,[path]); }catch(e){} throw new Error(ins.error.message); }
    const row=ins.data[0];
    if(row&&row.shared){ try{ const sp=cloud.storage.sharedPath(session.user.id,"works/"+row.id+".png");
      await cloud.storage.copy(path,sp); await cloud.database.from("works").update({shared_path:sp}).eq("id",row.id).select(); }catch(e){} }
    bus.emit("work:saved",row);
    return row;
  }
  async function updatePos(id,pos){
    const u=await cloud.database.from("works").update({pos}).eq("id",id).select();
    if(u.error||!u.data||!u.data.length) toast("布局未保存云端",true);
  }
  async function deleteWork(id){
    const d=await cloud.database.from("works").delete().eq("id",id).select();
    if(d.error||!d.data||!d.data.length) return false;
    try{ const row=d.data[0]; if(row.image_path) await cloud.storage.remove([row.image_path]); }catch(e){}
    return true;
  }
  async function listWorks(own){
    let q=cloud.database.from("works").select("*").order("created_at",{ascending:false}).limit(60);
    if(!own) q=q.eq("shared",true);
    const r=await q; if(r.error) throw new Error(r.error.message); return r.data;
  }
  async function setShared(r,shared){
    if(shared){ const sp=cloud.storage.sharedPath(session.user.id,"works/"+r.id+".png");
      await cloud.storage.copy(r.image_path,sp);
      const u=await cloud.database.from("works").update({shared:true,shared_path:sp}).eq("id",r.id).select();
      if(!u.data||!u.data.length) throw new Error("无权修改该作品"); }
    else{ const u=await cloud.database.from("works").update({shared:false}).eq("id",r.id).select();
      if(!u.data||!u.data.length) throw new Error("无权修改该作品"); }
  }
  async function signedMap(paths){
    const map={}; if(!paths.length) return map;
    try{ const r=await cloud.storage.createSignedUrls(paths,900); (r.data||[]).forEach((it,i)=>{
      const u=it.signedUrl||it.url||it.signed_url; const p=it.path||it.key||it.name||paths[i]; if(p&&u) map[p]=u; }); }catch(e){}
    return map;
  }
  return { init, requireLogin, sendOtp, verifyOtp, wechatLogin, signOut, llmText,
    saveWork, updatePos, deleteWork, listWorks, setShared, signedMap,
    getCloud:()=>cloud, getSession:()=>session, isReady:()=>!!cloud };
})();
/* ============ 3. Generator 生成核心（纯参数驱动，不感知画布，不读写任何全局） ============
 * 借鉴 freemocap 的「显式 pipeline + 统一数据契约 + 阶段级取消/错误处理」：
 *   校验 → 合规审核 → 组装参数 → 通道分发 → 解析结果 → 合规留痕
 * 每一步有独立输入输出；任何生成方（顶部生成条 / 节点图 / 工具流）都以同一契约调用。
 */
const Generator=(()=>{
  const SIZE={"1:1":"1024x1024","3:4":"768x1024","4:3":"1024x768","16:9":"1280x720","9:16":"720x1280"};

  /* 合规审核（扩充词库；正式上线时可配置远程审核服务，见 Config.moderationUrl） */
  function complyCheck(text){
    const deny=[
      /* 涉黄 */
      "色情","裸体","淫秽","成人影片","av","porn","nude","naked","sex",
      /* 暴力恐怖 */
      "枪支制造","炸药配方","恐怖袭击","爆炸物","生化武器","杀人","屠杀",
      /* 赌博毒品 */
      "赌博","毒品","冰毒","海洛因","大麻","可卡因","摇头丸",
      /* 危害国家安全 */
      "颠覆国家","分裂国家","恐怖组织","邪教","法轮功",
      /* 侵权 */
      "迪士尼","漫威","皮克斯","任天堂","米老鼠","冰雪奇缘","奥特曼",
      /* 其他 */
      "儿童色情","未成年性","校园暴力","网络诈骗","传销"
    ];
    if(deny.some(w=>String(text||"").toLowerCase().includes(w.toLowerCase()))) throw new Error("提示词包含不允许生成的内容，请修改后重试");
    const mu=Config.get("moderationUrl");
    if(mu){ return (async()=>{ let j; try{ j=await (await fetch(mu,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({text})})).json(); }catch(e){ throw new Error("内容审核服务不可用，已暂停生成"); }
      if(!j.pass) throw new Error("内容未通过审核"+(j.reason?"："+j.reason:"")); })(); }
    return Promise.resolve();
  }
  function audit(kind,prompt){
    const au=Config.get("auditUrl"), sess=Services.getSession();
    if(au&&navigator.sendBeacon) navigator.sendBeacon(au,JSON.stringify({t:Date.now(),kind,prompt,uid:sess&&sess.user&&sess.user.id}));
  }

  /* 网关 / HTTP 客户端（带并发闸与 429/5xx 指数退避） */
  const http=(()=>{
    let active=0;
    function gw(){ return (Config.get("gateway")||"").replace(/\/+$/,""); }
    function base(k){ const g=gw(); if(g) return g+"/v1"; return ((k==="video"&&Config.get("videoApiBase"))||Config.get("apiBase")||"").replace(/\/+$/,""); }
    function auth(scope){ const sess=Services.getSession(); if(gw()){ const t=sess&&(sess.access_token||(sess.session&&sess.session.access_token)); return t?"Bearer "+t:""; } const cfg=Config.get(),videoSecret=scope==="video"&&cfg.videoProtocol==="minimax-h3"?cfg.videoApiKey:""; return "Bearer "+(videoSecret||cfg.apiKey||""); }
    async function fetchRetry(u,o){ while(active>=Math.min(10,Math.max(2,TaskQueue.getMax()))) await new Promise(r=>setTimeout(r,120)); active++;
      try{ for(let i=0;;i++){ try{ const r=await fetch(u,o); if((r.status===429||r.status>=500)&&i<2){ await new Promise(r=>setTimeout(r,1000*2**i)); continue; } return r; }
        catch(e){ if((e&&e.name==="AbortError")||i>=2) throw e; await new Promise(r=>setTimeout(r,1000*2**i)); } } }
      finally{ active--; } }
    return { gw, base, auth, fetch:fetchRetry };
  })();

  function extractImage(t){
    const md=t.match(/!\[[^\]]*\]\((https?:[^)\s]+|data:image\/[^)\s]+)\)/); if(md) return md[1];
    const dt=t.match(/data:image\/[a-zA-Z+]+;base64,[A-Za-z0-9+/=]+/); if(dt) return dt[0];
    const u=t.match(/https?:\/\/[^\s"'）)]+\.(?:png|jpe?g|webp)(?:\?[^\s"'）)]*)?/); if(u) return u[0];
    const j=t.match(/"(?:url|image_url|b64_json)"\s*:\s*"([^"]+)"/); if(j) return /^(https?:|data:)/.test(j[1])?j[1]:"data:image/png;base64,"+j[1];
    return null;
  }

  /* 平台通道（云服务模型） */
  async function genPlatform(spec,signal){
    if(!Services.isReady()||!Services.getCloud()) throw new Error("平台云 SDK 未连接；请在设置中切换到自定义 API，或恢复平台 SDK 访问");
    const sys="你是一个图像生成助手。根据用户描述生成一张图片，并直接输出图片。";
    const full=spec.style?spec.prompt+"，风格："+spec.style:spec.prompt;
    let out="";
    const stream=await Services.getCloud().llm.chat.completions.create({model:"hunyuan-image-alpha",
      messages:[{role:"system",content:sys},{role:"user",content:full+"，画面比例 "+spec.ratio}],stream:true,signal});
    for await(const ch of stream){ const d=ch.choices&&ch.choices[0]&&ch.choices[0].delta; if(d&&d.content) out+=d.content; }
    const img=extractImage(out);
    if(!img) throw new Error("平台通道未返回图片（"+((out||"空响应").slice(0,80))+"）");
    return img;
  }

  /* 本机 ComfyUI 原生 MOSS-Image 工作流（不在浏览器下载或加载权重） */
  async function genComfyImage(spec,signal){
    const cfg=Config.get(), base=String(cfg.comfyBase||"http://127.0.0.1:8188").replace(/\/+$/,"");
    if(spec.refImage) throw new Error("当前 ComfyUI MOSS-Image 文生图工作流不接收参考图；请在本机 ComfyUI 使用图像编辑工作流");
    if(!spec.prompt||!spec.prompt.trim()) throw new Error("请先填写图像提示词");
    const files=[cfg.comfyDiffusion,cfg.comfyTextEncoder,cfg.comfyVae];
    if(files.some(x=>!x||!/[.]safetensors$/i.test(x)||/[\\/]|\.\./.test(x))) throw new Error("请在设置中填写三个有效的 .safetensors 文件名（不能包含路径）");
    let endpoint; try{endpoint=new URL(base);if(!/^https?:$/.test(endpoint.protocol))throw 0;}catch(_){throw new Error("ComfyUI 地址无效，请使用 http://127.0.0.1:8188 格式");}
    const ratio=String(spec.ratio||"1:1").split(":").map(Number), r=ratio.length===2&&ratio[0]>0&&ratio[1]>0?ratio[0]/ratio[1]:1;
    const width=r>=1?1024:Math.max(256,Math.round(1024*r/16)*16), height=r<=1?1024:Math.max(256,Math.round(1024/r/16)*16);
    const seed=spec.seed!=null?Number(spec.seed):Math.floor(Math.random()*2147483647), prompt=[spec.prompt,spec.style].filter(Boolean).join("，");
    const steps=spec.steps!=null?Number(spec.steps):50, cfgv=spec.cfg!=null?Number(spec.cfg):3, sampler_name=spec.sampler||"euler", scheduler=spec.scheduler||"sgm_uniform", denoise=spec.denoise!=null?Number(spec.denoise):1;
    const wf={
      "1":{class_type:"UNETLoader",inputs:{unet_name:cfg.comfyDiffusion,weight_dtype:"default"}},
      "2":{class_type:"CLIPLoader",inputs:{clip_name:cfg.comfyTextEncoder,type:"moss_image",device:"default"}},
      "3":{class_type:"VAELoader",inputs:{vae_name:cfg.comfyVae}},
      "4":{class_type:"CLIPTextEncode",inputs:{text:prompt,clip:["2",0]}},
      "5":{class_type:"CLIPTextEncode",inputs:{text:spec.negative||"",clip:["2",0]}},
      "6":{class_type:"EmptyFlux2LatentImage",inputs:{width,height,batch_size:1}},
      "10":{class_type:"ModelSamplingAuraFlow",inputs:{shift:5,sampling:"flow",model:["1",0]}},
      "7":{class_type:"KSampler",inputs:{seed,steps,cfg:cfgv,sampler_name,scheduler,denoise,model:["10",0],positive:["4",0],negative:["5",0],latent_image:["6",0]}},
      "8":{class_type:"VAEDecode",inputs:{samples:["7",0],vae:["3",0]}},
      "9":{class_type:"SaveImage",inputs:{filename_prefix:"zhiying_moss",images:["8",0]}}
    };
    const clientId=(crypto.randomUUID?crypto.randomUUID():"zy-"+Date.now()+"-"+Math.random().toString(36).slice(2));
    const checkAbort=()=>{if(signal&&signal.aborted)throw new DOMException("aborted","AbortError");};
    const request=async(path,opts={})=>{checkAbort();let res;try{res=await fetch(base+path,Object.assign({signal,headers:{"Content-Type":"application/json"}},opts));}catch(e){if(e&&e.name==="AbortError")throw e;throw new Error("无法连接 ComfyUI；请确认服务已启动，且已允许浏览器跨域访问（CORS）");}if(!res.ok)throw new Error("ComfyUI 返回 "+res.status+"："+(await res.text()).slice(0,240));return res;};
    const submitted=await request("/prompt",{method:"POST",body:JSON.stringify({prompt:wf,client_id:clientId})});
    const ack=await submitted.json(); if(!ack.prompt_id){const detail=ack.error&&ack.error.message||ack.node_errors&&JSON.stringify(ack.node_errors).slice(0,300);throw new Error("ComfyUI 没有接受工作流"+(detail?"："+detail:"；请核对 MOSS 节点支持及三个模型文件名"));}
    const promptId=ack.prompt_id, started=Date.now();
    const pause=ms=>new Promise((resolve,reject)=>{if(signal&&signal.aborted){reject(new DOMException("aborted","AbortError"));return;}const t=setTimeout(()=>{if(signal)signal.removeEventListener("abort",stop);resolve();},ms);const stop=()=>{clearTimeout(t);signal.removeEventListener("abort",stop);reject(new DOMException("aborted","AbortError"));};if(signal)signal.addEventListener("abort",stop,{once:true});});
    try{
      while(Date.now()-started<20*60*1000){await pause(1400);const hres=await request("/history/"+encodeURIComponent(promptId),{headers:{}});const all=await hres.json(),job=all[promptId];if(!job)continue;
        const st=job.status||{};if(String(st.status_str||"").toLowerCase()==="error"){const msg=(st.messages||[]).flat().find(x=>Array.isArray(x)&&x[0]==="execution_error");throw new Error("ComfyUI 执行失败"+(msg&&msg[1]&&msg[1].exception_message?"："+msg[1].exception_message:"；请检查显存、版本和模型文件"));}
        const outs=job.outputs||{};const img=Object.values(outs).flatMap(o=>o.images||[])[0];if(img){const q=new URLSearchParams({filename:img.filename,subfolder:img.subfolder||"",type:img.type||"output"});const res=await fetch(base+"/view?"+q.toString());if(!res.ok)throw new Error("ComfyUI 已完成，但取回图片失败（"+res.status+"）");return URL.createObjectURL(await res.blob());}
        if(st.completed===true)throw new Error("ComfyUI 任务结束但没有返回图片");
      }
      throw new Error("MOSS-Image 生成超过 20 分钟仍未完成；可在 ComfyUI 查看队列和运行状态");
    }catch(e){if(e&&e.name==="AbortError"){fetch(base+"/queue",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({delete:[promptId]})}).catch(()=>{});}throw e;}
  }

  /* 自定义通道（OpenAI 兼容） */
  async function genCustom(spec,signal){
    const cfg=Config.get();
    if(!http.gw()&&!(cfg.apiBase&&cfg.apiKey&&cfg.apiModel)) throw new Error("请先在「设置」里填写自定义 API 的 Base URL、Key 和模型名");
    const base=http.base("image");
    const full=spec.style?spec.prompt+", "+spec.style:spec.prompt;
    if(spec.refImage){
      const blob=await (await fetch(spec.refImage)).blob();
      const fd=new FormData(); fd.append("image",blob,"ref.png"); fd.append("prompt",full);
      if(spec.negative) fd.append("negative_prompt",spec.negative);
      fd.append("n","1"); fd.append("size",SIZE[spec.ratio]||"1024x1024"); fd.append("model",spec.model||cfg.apiModel);
      const res=await http.fetch(base+"/images/edits",{method:"POST",headers:{Authorization:http.auth()},body:fd,signal});
      if(!res.ok) throw new Error("图生图接口返回 "+res.status+"："+(await res.text()).slice(0,120));
      const j=await res.json(); const it=j.data&&j.data[0];
      if(!it) throw new Error("图生图未返回数据（该模型可能不支持图生图）");
      return it.b64_json?("data:image/png;base64,"+it.b64_json):it.url;
    }
    const body={model:spec.model||cfg.apiModel,prompt:full,n:1,size:SIZE[spec.ratio]||"1024x1024",response_format:"b64_json"};
    if(spec.negative) body.negative_prompt=spec.negative;
    const res=await http.fetch(base+"/images/generations",{method:"POST",headers:{"Content-Type":"application/json",Authorization:http.auth()},body:JSON.stringify(body),signal});
    if(!res.ok) throw new Error("出图接口返回 "+res.status+"："+(await res.text()).slice(0,120));
    const j=await res.json(); const it=j.data&&j.data[0];
    if(!it) throw new Error("出图接口未返回图片数据");
    return it.b64_json?("data:image/png;base64,"+it.b64_json):it.url;
  }

  /* 视频通道（OpenAI 兼容 /videos/generations + 轮询） */
  async function genVideo(spec,signal){
    const cfg=Config.get();
    const base=http.base("video");
    if(!base) throw new Error("视频生成需在「设置」里填写视频 API Base URL（留空则无法产出真实视频）");
    const taskPath="/"+String(cfg.videoApiPath||"/videos/generations").split("/").filter(Boolean).join("/");
    const body={prompt:spec.prompt,n:1}; const model=spec.model||cfg.videoApiModel; if(model) body.model=model;
    if(spec.dur) body.duration=+spec.dur; if(spec.ratio) body.aspect_ratio=spec.ratio; if(spec.refImage) body.image=spec.refImage;
    const headers={"Content-Type":"application/json",Authorization:http.auth("video")};
    const pause=ms=>new Promise((resolve,reject)=>{
      if(signal&&signal.aborted){ reject(new DOMException("aborted","AbortError")); return; }
      const done=()=>{ if(signal) signal.removeEventListener("abort",abort); resolve(); };
      const abort=()=>{ clearTimeout(timer); if(signal) signal.removeEventListener("abort",abort); reject(new DOMException("aborted","AbortError")); };
      const timer=setTimeout(done,ms); if(signal) signal.addEventListener("abort",abort,{once:true});
    });
    if(cfg.videoProtocol==="minimax-h3"){
      if(!cfg.videoApiKey&&!cfg.apiKey&&!http.gw()) throw new Error("请在设置中填写 MiniMax H3 API Key");
      const h3model=model||"MiniMax-H3";
      const allowed=["MiniMax-H3","MiniMax-H3-Highspeed","MiniMax-H3-Lite","MiniMax-H3-Max"];
      if(!allowed.includes(h3model)) throw new Error("MiniMax H3 模式请选择官方模型名（MiniMax-H3 / Highspeed / Lite / Max）");
      const duration=Math.max(h3model==="MiniMax-H3-Max"?5:4,Math.min(15,Math.round(Number(spec.dur)||5)));
      let resolution=cfg.videoResolution||"768P";
      if(h3model!=="MiniMax-H3"&&resolution==="2K") throw new Error(h3model+" 不支持 2K，请在设置里改为 768P 或 480P");
      if((h3model==="MiniMax-H3"||h3model==="MiniMax-H3-Highspeed")&&resolution==="480P") throw new Error(h3model+" 不支持 480P，请在设置里选择 768P");
      const content=[{type:"text",text:spec.prompt}];
      if(spec.refImage){
        if(!/^https?:\/\//i.test(spec.refImage)) throw new Error("MiniMax H3 参考帧需要公网可访问的图片 URL；请先将画布图片上传到素材服务");
        content.push({type:"image_url",image_url:{url:spec.refImage},role:"first_frame"});
      }
      const root=base.replace(/\/+$/,"");
      const ratio=spec.refImage&&h3model!=="MiniMax-H3-Lite"?"adaptive":(spec.ratio||"16:9");
      const create=await http.fetch(root+"/v2/video_generation",{method:"POST",headers,body:JSON.stringify({model:h3model,content,resolution,duration,ratio,aigc_watermark:true}),signal});
      if(!create.ok) throw new Error("MiniMax H3 创建任务失败 "+create.status+"："+(await create.text()).slice(0,180));
      const created=await create.json(),tid=created.task_id;
      if(!tid) throw new Error("MiniMax H3 未返回 task_id");
      for(let i=0;i<240;i++){
        if(signal&&signal.aborted) throw new DOMException("aborted","AbortError");
        await pause(3000);
        const pr=await http.fetch(root+"/v2/query/video_generation/"+encodeURIComponent(tid),{headers:{Authorization:http.auth("video")},signal});
        if(!pr.ok) throw new Error("MiniMax H3 查询任务失败 "+pr.status+"："+(await pr.text()).slice(0,160));
        const j=await pr.json(),task=j.task||j,status=String(task.status||"").toLowerCase(),url=task.content&&(task.content.url||task.content.video_url);
        if(url) return {url,thumbnail:task.content.thumbnail||null};
        if(["failed","cancelled","expired"].includes(status)) throw new Error("MiniMax H3 任务"+status+"："+((task.error&&task.error.message)||"请检查额度、区域与任务参数"));
      }
      throw new Error("MiniMax H3 任务等待超时（12 分钟）；可在开放平台查询任务状态");
    }
    if(cfg.videoProtocol==="ark"){
      const content=[{type:"text",text:spec.prompt}];
      if(spec.refImage){
        if(/^data:/i.test(spec.refImage)) throw new Error("火山方舟参考图需要可公开访问的图片 URL；请先上传到素材服务或改用兼容网关");
        content.push({type:"image_url",image_url:{url:spec.refImage},role:"first_frame"});
      }
      const arkBody={model: model||"doubao-seedance-2-5-260628",content,ratio:spec.ratio||"16:9",duration:+(spec.dur||5),watermark:true};
      const res=await http.fetch(base+"/contents/generations/tasks",{method:"POST",headers,body:JSON.stringify(arkBody),signal});
      if(!res.ok) throw new Error("火山方舟视频接口返回 "+res.status+"："+(await res.text()).slice(0,180));
      let j=await res.json(), tid=j.id||j.task_id;
      if(!tid) throw new Error("火山方舟未返回任务 ID");
      for(let i=0;i<180;i++){
        const status=String(j.status||"").toLowerCase();
        const c=j.content||{}; const url=c.video_url||j.video_url;
        if(url) return {url,thumbnail:c.last_frame_url||j.thumbnail||null};
        if(status==="failed"||status==="expired"||status==="cancelled") throw new Error("Seedance 任务"+status+"："+((j.error&&j.error.message)||"请检查模型额度与请求参数"));
        if(signal&&signal.aborted) throw new DOMException("aborted","AbortError");
        await pause(3000);
        const pr=await http.fetch(base+"/contents/generations/tasks/"+encodeURIComponent(tid),{headers:{Authorization:http.auth()},signal});
        if(!pr.ok) throw new Error("查询 Seedance 任务失败 "+pr.status+"："+(await pr.text()).slice(0,160));
        j=await pr.json();
      }
      throw new Error("Seedance 任务等待超时（9 分钟）；可在服务商控制台检查任务状态");
    }
    const res=await http.fetch(base+taskPath,{method:"POST",headers,body:JSON.stringify(body),signal});
    if(!res.ok) throw new Error("视频接口返回 "+res.status+"："+(await res.text()).slice(0,160));
    let j=await res.json();
    const readVideo=x=>x&&(x.url||x.video_url||x.uri||(x.b64_json?("data:video/mp4;base64,"+x.b64_json):null));
    const downloadVideo=async()=>{
      const pr=await http.fetch(base+taskPath+"/"+encodeURIComponent(tid)+"/content",{headers:{Authorization:http.auth()},signal});
      if(!pr.ok) throw new Error("下载已完成的视频失败 "+pr.status+"："+(await pr.text()).slice(0,140));
      const blob=await pr.blob(); if(!blob.size) throw new Error("视频下载结果为空");
      return URL.createObjectURL(blob.type?blob:new Blob([blob],{type:"video/mp4"}));
    };
    let it=(j.data&&j.data[0])||j, url=readVideo(it), tid=j.id||j.task_id||it.id||it.task_id;
    if(url) return {url,thumbnail:it.thumbnail||it.poster||null};
    if(tid&&/^(completed|succeeded|success)$/i.test(String(j.status||it.status||""))) return {url:await downloadVideo(),thumbnail:it.thumbnail||it.poster||null};
    for(let i=0;tid&&i<100;i++){
      if(signal&&signal.aborted) throw new DOMException("aborted","AbortError");
      await pause(3000);
      const pr=await http.fetch(base+taskPath+"/"+encodeURIComponent(tid),{headers:{Authorization:http.auth()},signal});
      if(!pr.ok) throw new Error("查询视频任务失败 "+pr.status+"："+(await pr.text()).slice(0,160));
      j=await pr.json(); it=(j.data&&j.data[0])||j;
      const status=String(j.status||it.status||"").toLowerCase();
      if(/fail|error|cancel|expired/.test(status)) throw new Error("视频任务失败："+((j.error&&j.error.message)||(it.error&&it.error.message)||status));
      url=readVideo(it); if(url) return {url,thumbnail:it.thumbnail||it.poster||null};
      if(/^(completed|succeeded|success)$/.test(status)) return {url:await downloadVideo(),thumbnail:it.thumbnail||it.poster||null};
    }
    throw new Error("视频接口没有返回视频地址（任务仍在生成、超时或接口协议不匹配）");
  }

  /* 关系解析（RelateAnything 式）：需自有网关部署 /v1/relations，返回三元组 */
  async function genRelations(spec,signal){
    if(!http.gw()) throw new Error("需在设置填写自有 AI 网关，并部署 RelateAnything 服务（POST /v1/relations）");
    const fd=new FormData(); fd.append("image",await (await fetch(spec.refImage)).blob(),"in.png");
    const r=await http.fetch(http.gw()+"/v1/relations",{method:"POST",headers:{Authorization:http.auth()},body:fd,signal});
    if(!r.ok) throw new Error("关系解析接口返回 "+r.status);
    const j=await r.json();
    return (j.triplets||[]).slice(0,20).map(t=>t.subject+" — "+t.relation+" — "+t.object).join("；")||"未检出关系";
  }

  /* 外接 Codex / Agent API：使用独立配置，不复用图像生成密钥 */
  async function agentCall(instructions,input,signal,modelOverride){
    if(!window.ZYCreditsGateway)throw Error('积分服务尚未加载，已阻止模型调用');
    return ZYCreditsGateway.text(instructions,input,signal,modelOverride||Config.get('agentApiModel'));
  }

  /* ============ ModelAdapter 统一模型接入层 ============
   * 目标：为后续接入外部模型（Kimi/DeepSeek/豆包/GLM/即梦等）预留统一接口。
   * 约定：上层只传 spec，本层负责 ① 解析模型路由 ② 规范化请求 ③ 解析响应 ④ 统一错误。
   * 后续替换具体模型实现时，只需在 Config.modelRouting 增补路由 + 在 dispatch 扩展 provider 分支。
   */
  const MODEL_ADAPTER=(()=>{
    function routeFor(spec){
      const routes=Config.get("modelRouting")||[];
      const mid=spec&&spec.model;
      if(!mid) return null;
      return routes.find(r=>r.id===mid||r.model===mid||r.label===mid)||null;
    }
    /* ① 把画布/生成台的 spec 规范化为标准请求 {kind,prompt,negative,ratio,model,steps,cfg,sampler,seed,dur,refImage,style} */
    function normalizeRequest(spec){
      const p=spec||{};
      return {
        kind:p.kind||"image", prompt:String(p.prompt||"").trim(),
        negative:String(p.negative||"").trim(),
        ratio:String(p.ratio||"1:1"), style:String(p.style||""),
        model:String(p.model||""), dur:p.dur?Number(p.dur):undefined,
        steps:p.steps!=null?Number(p.steps):undefined, cfg:p.cfg!=null?Number(p.cfg):undefined,
        sampler:p.sampler?String(p.sampler):undefined, seed:p.seed!=null?Number(p.seed):undefined,
        scheduler:p.scheduler||undefined,denoise:p.denoise!=null?Number(p.denoise):undefined,refImage:p.refImage||null
      };
    }
    /* ② 统一响应：任何通道返回 → {url, dataUrl, meta:{width,height,engine,model,ms}} */
    function normalizeResponse(raw,meta){
      const m=meta||{};
      if(typeof raw==="string"){ // 已有 dataUrl 或 objectURL
        const isData=/^data:/.test(raw);
        return {url:raw, dataUrl:isData?raw:null, meta:{engine:m.engine||"unknown",model:m.model||"",ms:m.ms||0}};
      }
      if(raw&&raw.url) return {url:raw.url, dataUrl:raw.dataUrl||null, meta:Object.assign({engine:m.engine||"unknown",model:m.model||""},raw.meta||{})};
      if(raw&&raw.b64_json) return {url:"data:image/png;base64,"+raw.b64_json, dataUrl:"data:image/png;base64,"+raw.b64_json, meta:{engine:m.engine||"unknown",model:m.model||""}};
      throw new Error("模型返回了无法识别的响应结构");
    }
    /* ③ 统一错误：把各类底层错误收敛为 {code,message,status}，便于上层按类型提示 */
    function normalizeError(err){
      const e=err||{};
      const msg=String(e.message||e||"未知错误");
      let code="UNKNOWN", status=0;
      if(/abort|AbortError|停止/i.test(msg)){ code="ABORTED"; }
      else if(/连接|fetch|network|ECONN|超时|timeout/i.test(msg)){ code="CONNECT"; }
      else if(/401|403|密钥|Key|auth|授权|未授权/i.test(msg)){ code="AUTH"; status=401; }
      else if(/404|没有找到|不存在/i.test(msg)){ code="NOT_FOUND"; status=404; }
      else if(/429|配额|额度|rate|limit|余额|超限/i.test(msg)){ code="QUOTA"; status=429; }
      else if(/400|参数|prompt|提示词|必填/i.test(msg)){ code="PARAM"; status=400; }
      const nErr=new Error(msg); nErr.code=code; nErr.status=status; nErr.cause=e; return nErr;
    }
    /* ④ 路由分发：根据 spec.model 或全局 engine 选择具体实现 */
    async function dispatch(spec,signal){
      if(!window.ZYCreditsGateway)throw Error('积分服务尚未加载，已阻止模型调用');
      const result=await ZYCreditsGateway.generate(spec,signal);
      return {url:result.url||result.text,meta:{engine:'credits-gateway',model:spec.model||'',job_id:result.job_id,credits:result.credits}};
    }
    /* ⑤ 增强：按 route.provider 路由（当前平台统一走 platform；后续接入外部 provider 时扩展） */
    async function dispatchByProvider(spec,signal){return dispatch(spec,signal);}
    return { routeFor, normalizeRequest, normalizeResponse, normalizeError, dispatch, dispatchByProvider };
  })();

  /* 统一入口：spec = {kind:'image'|'video'|'relations', prompt, ratio, style, negative, refImage, model, dur} */
  async function generate(spec,signal){
    await complyCheck(spec.prompt);
    const normalized=MODEL_ADAPTER.normalizeRequest(spec);
    const out=await MODEL_ADAPTER.dispatchByProvider(normalized,signal);
    audit(spec.kind,spec.prompt);
    return out.url;
  }

  return { generate, agentCall, SIZE, extractImage, http, modelAdapter:MODEL_ADAPTER };
})();
/* ============ 3.5 TaskQueue 并发任务调度器（画布级并发执行） ============
 * 设计目标：满足「画布并发任务」的五个硬要求
 *   ① 多任务同时执行（不同节点/多次生成互不阻塞）
 *   ② 并发上限（默认 4，可按服务额度调整，最高 10）
 *   ③ 独立取消（单任务 abort 不影响其他）
 *   ④ 状态可观测（pending/running/done/failed/canceled + 队列位次 + 耗时）
 *   ⑤ 可嵌套编排（节点图按拓扑层并发调用）
 */
const TaskQueue=(()=>{
  let seq=0, running=0, max=6;
  const tasks=[];   // {id,kind,label,status,ctrl,nodeId,exec,spec,t0,t1,error,result,queue}

  function snap(){
    return tasks.map(t=>({
      id:t.id, kind:t.kind, label:t.label, status:t.status, nodeId:t.nodeId,
      error:t.error||"", ms:t.t1?(t.t1-t.t0):(t.status==="running"?Date.now()-t.t0:0),
      queue:t.status==="pending"?(tasks.filter(x=>x.status==="pending").indexOf(t)+1):0
    }));
  }
  function stats(){ return {running, max, pending:tasks.filter(t=>t.status==="pending").length, total:tasks.length}; }
  function emit(){ bus.emit("tasks:changed",{list:snap(), stats:stats()}); }

  /* 提交任务：exec(spec, signal) 决定实际执行体；默认走 Generator.generate */
  function add(spec,opts){
    opts=opts||{};
    const t={
      id:++seq, spec:spec||{}, kind:(spec&&spec.kind)||"image",
      label:opts.label||("任务 "+seq), status:"pending",
      ctrl:new AbortController(), nodeId:opts.nodeId||null,
      exec:opts.exec||((s,sig)=>Generator.generate(s,sig)),
      t0:Date.now(), t1:0, error:"", result:null
    };
    t.promise=new Promise((res,rej)=>{ t._res=res; t._rej=rej; });
    t.promise.catch(()=>{});   // 防止未捕获导致 unhandledrejection
    tasks.push(t); emit(); pump(); return t;
  }
  async function run(t){
    running++; t.status="running"; t.t0=Date.now(); emit(); bus.emit("task:start",t);
    try{
      const res=await t.exec(t.spec, t.ctrl.signal);
      t.result=res; t.status="done"; t.t1=Date.now(); bus.emit("task:done",t);
      t._res(res);
    }catch(e){
      const aborted=(e&&(e.name==="AbortError"||/abort/i.test(e.message||"")));
      t.status=aborted?"canceled":"failed";
      t.error=aborted?"已取消":((e&&e.message)||String(e));
      t.t1=Date.now(); bus.emit("task:fail",t);
      t._rej(e);
    }finally{ running--; emit(); pump(); }
  }
  function pump(){
    while(running<max){
      const t=tasks.find(x=>x.status==="pending");
      if(!t) break;
      run(t);   // 不 await：立即调度下一个，形成并发
    }
  }
  function cancel(id){
    const t=tasks.find(x=>x.id===id); if(!t) return;
    if(t.status==="pending"){
      t.status="canceled"; t.error="已取消"; t.t1=Date.now(); emit();
      t._rej(new DOMException("aborted","AbortError")); pump();
    }else if(t.status==="running"){
      try{ t.ctrl.abort(); }catch(_){}
    }
  }
  function cancelAll(){
    tasks.slice().forEach(t=>{ if(t.status==="pending"||t.status==="running") cancel(t.id); });
  }
  function clearDone(){
    for(let i=tasks.length-1;i>=0;i--){
      const s=tasks[i].status;
      if(s==="done"||s==="failed"||s==="canceled") tasks.splice(i,1);
    }
    emit();
  }
  function setMax(n){ max=Math.max(1,Math.min(10,parseInt(n,10)||6)); emit(); pump(); }
  function getMax(){ return max; }
  function list(){ return tasks; }

  return { add, cancel, cancelAll, clearDone, setMax, getMax, list, stats, snap };
})();

/* ============ 4. Canvas 画布模块（独立：不引用 Generator/Services 内部，只收注入的接口） ============
 * 借鉴 RelateAnything 数据模型 + Vientiane 节点交互：
 *   - 节点图 = 节点集合 + 有向边集合；边可带语义层（image→video 参考关系）
 *   - 拓扑排序一键执行、单节点重跑、预设教程、@引用、双击建节点、左侧工具栏
 * 生成请求一律通过注入的 ctx.gen（参数化），结果通过 bus 事件回传。
 */
const Canvas=(()=>{
  let cv, world, canvasEl, ctx;         // ctx = { gen, saveWork, requireLogin, ... } 由 App 注入
  let NG={nodes:[],edges:[],svg:null,seq:0,ac:null,W:230,hist:[],histIdx:-1,histTimer:0,dockRaf:0,restoring:false};
  let projectData=null, projectTimer=0, projectMenu=null;
  let ctxShowMenu=null;                  // 右键单击时弹出建节点菜单（由 buildCtxMenu 注入）

  /* ---------- 节点类型注册表（插件化：外部可通过 Canvas.registerNodeType 扩展） ---------- */
  const NT={};
  function registerNodeType(def){ if(!def||!def.type) return; NT[def.type]=def; }
  registerNodeType({type:"text", t:"文本", ph:"输入提示词/想法"});
  registerNodeType({type:"llm", t:"LLM 扩写", ph:"系统提示词", def:"你是电影级提示词工程师，把输入扩写成一条中文提示词，只输出提示词。"});
  registerNodeType({type:"image", t:"出图"});
  registerNodeType({type:"video", t:"视频"});
  registerNodeType({type:"relate", t:"关系解析"});
  /* 演示插件：提示词精炼（走 LLM 执行，验证「节点即插件」机制端到端可用） */
  registerNodeType({type:"refine", t:"提示词精炼", ph:"粘贴提示词由其优化", def:"你是提示词精炼师，把输入的中文提示词优化为更专业、更具画面感的版本，只输出优化后的提示词。"});
  /* ComfyUI 导入的只读参考节点（模型/解码/开关等自定义节点降级为此类灰卡） */
  registerNodeType({type:"comfy", t:"ComfyUI", ph:"只读参考"});
  /* 节点卡片图标与副标题（即梦式节点卡） */
  const NODE_ICON={text:"📝",llm:"✦",image:"🖼",video:"▶",relate:"🔗",refine:"✨"};
  const NODE_SUB={text:"输入想法 / 提示词",llm:"上游文本 → 扩写",image:"上游文本 → 图片",video:"上游文本/图片 → 视频",relate:"上游图片 → 关系三元组",refine:"粘贴提示词 → 优化"};

  /* ---------- 坐标 / 变换 ---------- */
  function applyTransform(){ world.style.transform="translate("+cv.tx+"px,"+cv.ty+"px) scale("+cv.scale+")"; const z=Math.round(cv.scale*100)+"%"; const hz=$("hudZoom"); if(hz) hz.textContent=z; const zv=$("zVal"); if(zv) zv.textContent=z; const g=24*cv.scale; canvasEl.style.backgroundSize=g+"px "+g+"px"; canvasEl.style.backgroundPosition=(cv.tx%g)+"px "+(cv.ty%g)+"px"; const selected=NG.nodes.find(x=>x.el.classList.contains("sel")); if(selected){ cancelAnimationFrame(NG.dockRaf); NG.dockRaf=requestAnimationFrame(()=>positionDock(selected,selected.dock||selected.el.querySelector(".fdock"))); }  if(projectData&&!NG.restoring){ clearTimeout(projectTimer); projectTimer=setTimeout(saveProjectViewport,180); } }
  function screenToWorld(cx,cy){ const r=canvasEl.getBoundingClientRect(); return {x:(cx-r.left-cv.tx)/cv.scale, y:(cy-r.top-cv.ty)/cv.scale}; }
  function ctrPos(){ const r=canvasEl.getBoundingClientRect(); return screenToWorld(r.left+r.width/2,r.top+r.height/2); }
  function zoomAt(cx,cy,f){
    const before=screenToWorld(cx,cy);
    cv.scale=Math.min(3,Math.max(.2,cv.scale*f));
    const r=canvasEl.getBoundingClientRect();
    cv.tx=cx-r.left-before.x*cv.scale; cv.ty=cy-r.top-before.y*cv.scale;
    applyTransform();
  }
  function fitView(){
    const ns=[...world.querySelectorAll(".fnode:not(.generation-shell), :scope > .node, :scope > .fdock.active")];
    if(!ns.length){ cv.scale=1; cv.tx=0; cv.ty=0; applyTransform(); return; }
    let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;
    ns.forEach(n=>{ const l=parseFloat(n.style.left)||0,t=parseFloat(n.style.top)||0; const w=n.offsetWidth||240,h=n.offsetHeight||240;
      x1=Math.min(x1,l); y1=Math.min(y1,t); x2=Math.max(x2,l+w); y2=Math.max(y2,t+h); });
    const r=canvasEl.getBoundingClientRect(); const pad=60;
    const s=Math.min((r.width-pad*2)/(x2-x1),(r.height-pad*2)/(y2-y1),1.5);
    cv.scale=Math.max(.2,s);
    cv.tx=(r.width-(x2-x1)*cv.scale)/2-x1*cv.scale;
    cv.ty=(r.height-(y2-y1)*cv.scale)/2-y1*cv.scale;
    applyTransform();
  }
  function resetView(){ const r=canvasEl.getBoundingClientRect(); cv.scale=1; cv.tx=r.width/2; cv.ty=r.height/2; applyTransform(); }
  function restoreViewport(){ const p=currentProject(); if(p&&p.viewport){cv=Object.assign({scale:1,tx:0,ty:0},p.viewport);applyTransform();}else fitView(); }

  /* ---------- 节点图：边 / 连线 ---------- */
  function ngSvg(){ if(!NG.svg){ const s=document.createElementNS("http://www.w3.org/2000/svg","svg"); s.setAttribute("class","fsvg"); s.innerHTML='<path id="flink" class="flink"/>'; world.prepend(s); NG.svg=s; } return NG.svg; }
  const ngPort=(n,k)=>{const el=n.dock?.classList.contains("active")?n.dock:n.resultEl?.isConnected?n.resultEl:n.el;return {x:(parseFloat(el.style.left)||n.x)+(k==="out"?(el.offsetWidth||NG.W):0),y:(parseFloat(el.style.top)||n.y)+25};};
  function ngPath(a,b){ const d=Math.max(40,Math.abs(b.x-a.x)/2); return "M"+a.x+","+a.y+" C"+(a.x+d)+","+a.y+" "+(b.x-d)+","+b.y+" "+b.x+","+b.y; }
  function ngDraw(){ const s=ngSvg(); s.querySelectorAll(".fedge").forEach(p=>p.remove());
    NG.edges.forEach(e=>{ if((e.from.el.classList.contains("generation-shell")&&!e.from.dock?.classList.contains("active")&&!e.from.resultEl?.isConnected)||(e.to.el.classList.contains("generation-shell")&&!e.to.dock?.classList.contains("active")&&!e.to.resultEl?.isConnected))return;const p=document.createElementNS("http://www.w3.org/2000/svg","path"); p.setAttribute("class","fedge"); p.setAttribute("d",ngPath(ngPort(e.from,"out"),ngPort(e.to,"in")));
      p.onclick=()=>{ NG.edges=NG.edges.filter(x=>x!==e); ngDraw(); ngSave(); }; s.appendChild(p); }); }
  const CanvasAssetDB=(()=>{
    let opening=null;
    function db(){if(!window.indexedDB)return Promise.reject(new Error("浏览器不支持 IndexedDB"));if(!opening)opening=new Promise((resolve,reject)=>{const req=indexedDB.open("zy_canvas_assets",1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains("assets"))req.result.createObjectStore("assets");};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error("画布素材库不可用"));});return opening;}
    async function put(id,value){const d=await db();return new Promise((resolve,reject)=>{const tx=d.transaction("assets","readwrite");tx.objectStore("assets").put(value,id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error||new Error("保存画布素材失败"));});}
    async function get(id){const d=await db();return new Promise((resolve,reject)=>{const req=d.transaction("assets","readonly").objectStore("assets").get(id);req.onsuccess=()=>resolve(req.result||"");req.onerror=()=>reject(req.error||new Error("读取画布素材失败"));});}
    return {put,get};
  })();
  const writtenCanvasAssets=new WeakMap();
  function graphJSON(){
    const assets=[...world.querySelectorAll(":scope > .node")].map(el=>{const img=el.querySelector("img"),video=el.querySelector("video"),media=img||video;if(!media)return null;const src=media.currentSrc||media.src||"",key=el.dataset.assetKey||("asset_"+Date.now().toString(36)+Math.random().toString(36).slice(2,8));el.dataset.assetKey=key;const isData=/^(data:|blob:)/i.test(src);if(isData&&writtenCanvasAssets.get(el)!==src){writtenCanvasAssets.set(el,src);(src.startsWith('blob:')?fetch(src).then(r=>r.blob()):Promise.resolve(src)).then(value=>CanvasAssetDB.put(key,value)).catch(e=>{writtenCanvasAssets.delete(el);toast('素材未能保存到本机，请勿关闭页面：'+e.message,true);});}return {key,workflowKey:el.dataset.workflowKey||null,kind:video?"video":"image",src:isData?"":src,stored:isData,prompt:el.querySelector(".cap")?.textContent||"",x:parseFloat(el.style.left)||0,y:parseFloat(el.style.top)||0,poster:video&&video.poster||""};}).filter(Boolean);
    return JSON.stringify({n:NG.nodes.map(n=>({id:n.id,type:n.type,x:n.x,y:n.y,text:n.ta?n.ta.value:null,p:n.p?Object.assign({},n.p,{refs:[],refImage:n.p.directorRefKey?"":n.p.refImage}):null})),e:NG.edges.map(e=>[e.from.id,e.to.id]),a:assets});
  }
  function syncHistoryButtons(){ const u=$("cvUndo"),r=$("cvRedo"); if(u) u.disabled=NG.histIdx<=0; if(r) r.disabled=NG.histIdx<0||NG.histIdx>=NG.hist.length-1; }
  function ngSave(){
    if(NG.restoring) return;
    try{ const state=graphJSON(); store.set("zy_graph",state); saveProjectGraph(state); clearTimeout(NG.histTimer);
      NG.histTimer=setTimeout(()=>{ if(NG.hist[NG.histIdx]===state) return; NG.hist=NG.hist.slice(0,NG.histIdx+1); NG.hist.push(state); if(NG.hist.length>60) NG.hist.shift(); NG.histIdx=NG.hist.length-1; syncHistoryButtons(); saveProjectHistory(); },260);
    }catch(e){}
  }
  function loadGraphJSON(raw){
    const g=JSON.parse(raw); if(!g||!Array.isArray(g.n)||!Array.isArray(g.e)) throw new Error("节点记录格式无效");
    const assetToken=NG.assetRestoreToken=(NG.assetRestoreToken||0)+1;
    NG.restoring=true;
    try{
      NG.nodes.forEach(n=>{n.el.remove();if(n.dock){n.panelControls?.destroy();n.dock.remove();}});world.querySelectorAll(":scope > .node").forEach(n=>n.remove()); NG.nodes=[]; NG.edges=[]; const map={};
      g.n.forEach(x=>{ if(!x||!NT[x.type]) return; const n=ngAdd(x.type,Number.isFinite(+x.x)?+x.x:0,Number.isFinite(+x.y)?+x.y:0,x.text,x.p); map[x.id]=n;if(n.p&&n.p.directorRefKey)CanvasAssetDB.get(n.p.directorRefKey).then(value=>{if(value){n.p.refImage=value instanceof Blob?URL.createObjectURL(value):value;renderDockRefs(n);}}).catch(e=>toast("导演参考图恢复失败："+e.message,true)); });
      g.e.forEach(e=>{ if(Array.isArray(e)&&map[e[0]]&&map[e[1]]&&map[e[0]]!==map[e[1]]) NG.edges.push({from:map[e[0]],to:map[e[1]]}); });
      ngDraw(); if(ctx&&ctx.onHud) ctx.onHud();
    }finally{ NG.restoring=false; }
    (Array.isArray(g.a)?g.a:[]).forEach(a=>{const restore=value=>{if(!value||assetToken!==NG.assetRestoreToken)return;const src=value instanceof Blob?URL.createObjectURL(value):value;const pos={x:Number(a.x)||0,y:Number(a.y)||0};NG.restoring=true;try{const el=a.kind==="video"?addVideoNode({url:src,thumbnail:a.poster||null},a.prompt,a.key,pos):addNode(src,a.prompt,null,pos,a.key);if(a.workflowKey){const n=NG.nodes.find(n=>n.p?.workflowKey===a.workflowKey);if(n){n.resultEl=el;n.out=a.kind==="video"?{url:src}:src;attachWorkflowResult(n,el);}}}finally{NG.restoring=false;}};if(a.src)restore(a.src);else if(a.stored&&a.key)CanvasAssetDB.get(a.key).then(restore).catch(e=>console.warn("画布素材恢复失败",e));});
  }
  function moveHistory(delta){
    clearTimeout(NG.histTimer); const next=NG.histIdx+delta;
    if(next<0||next>=NG.hist.length) return;
    try{ NG.histIdx=next; loadGraphJSON(NG.hist[next]); store.set("zy_graph",NG.hist[next]); saveProjectGraph(NG.hist[next]); saveProjectHistory(); syncHistoryButtons(); }
    catch(e){ toast("无法恢复节点记录："+(e.message||e),true); }
  }
  function attachWorkflowResult(n,el){
    el.dataset.workflowKey=n.p.workflowKey;
    if(!el.querySelector('[data-a="edit-generation"]')){const b=document.createElement('button');b.dataset.a='edit-generation';b.textContent='编辑生成';b.onclick=e=>{e.stopPropagation();selectNode(n.id);};el.querySelector('.bar').appendChild(b);}
  }
  function ngShow(n){const o=n.out;if(o==null)return;
    if(n.type==='image'||n.type==='video'){
      const src=typeof o==='string'?o:o.url;if(!src)return;
      n.p.workflowKey=n.p.workflowKey||'workflow_'+Date.now()+'_'+n.id;
      if(n.resultEl?.isConnected){const media=n.resultEl.querySelector('img,video');media.src=src;const caption=n.resultEl.querySelector('.cap');if(caption)caption.textContent=n.p.prompt||'';}
      else n.resultEl=n.type==='video'?addVideoNode({url:src,thumbnail:o.thumbnail||null},n.p.prompt,null,{x:n.x,y:n.y}):addNode(src,n.p.prompt,null,{x:n.x,y:n.y});
      attachWorkflowResult(n,n.resultEl);ngDraw();ngSave();return;
    }
    const r=n.el.querySelector('.fres');if(r)r.textContent=String(o).slice(0,200);
  }
  function ngSt(n,c,m){n.el.classList.remove('run','ok','err','queued');if(c)n.el.classList.add(c);n.el.querySelector('.fst').textContent=m||'';
    const status=n.dock?.querySelector('.fd-generation-status');if(status){status.textContent=m||'准备就绪';status.dataset.state=c||'';}
    const go=n.dock?.querySelector('.fd-go');if(go)go.disabled=c==='run'||c==='queued';
  }
  function renderDockRefs(n){if(!n.dock)return;const box=n.dock.querySelector('.fd-refs');box.querySelectorAll('img').forEach(i=>i.remove());const refs=[...(n.p.refImage?[n.p.refImage]:[]),...(n.p.refs||[])];refs.forEach(src=>{const image=new Image();image.src=src;image.alt='生成参考图，点击移除';image.title='点击移除参考图';image.onclick=()=>{if(src===n.p.refImage){n.p.refImage='';delete n.p.directorRefKey;}else{const i=n.p.refs.indexOf(src);n.p.refs.splice(i,1);if(n.p.refAssetKeys)n.p.refAssetKeys.splice(i,1);}renderDockRefs(n);ngSave();};box.appendChild(image);});n.dock.querySelector('.fd-ref-count').textContent=refs.length+' / 5';}
  function refreshGenerationDrafts(){for(const n of NG.nodes){const list=n.dock?.querySelector('.fd-draft-select');if(!list)continue;list.innerHTML=NG.nodes.filter(v=>v.dock).map(v=>'<option value="'+v.id+'">'+(v.type==='video'?'视频':'图像')+' #'+v.id+' · '+esc((v.p.prompt||'未命名草稿').slice(0,22))+'</option>').join('');list.value=String(n.id);}}

  /* ---------- 节点内嵌生成对话框（fdock，即梦式纵向分层 + Moke 分类） ---------- */
  function ngDock(n,p){
    const NS={ratio:["1:1","3:4","4:3","16:9","9:16","2:3","3:2","21:9"],style:["不限","扁平插画","科技感","写实摄影","国风","3D渲染"],color:["不限","暖色调","冷色调","高饱和","低饱和","黑白"],move:["不限","推镜","拉镜","摇镜","跟拍","环绕","固定机位"],dur:["5","10","15"]};
    n.p=Object.assign({prompt:"",model:"",ratio:window.ZYCreatorExperience?.preferences().ratio||"16:9",style:"不限",color:"不限",move:"不限",dur:"5",cat:""},p||{}); n.p.refs=[];
    const v=n.type==="video", d=document.createElement("div"); d.className="fdock";d.setAttribute("role","dialog");d.setAttribute("aria-label",v?"视频生成对话框":"图像生成对话框");
    /* Moke 电影化分类（对应 cinematique.html?section=image 的分类体系） */
    const MOKE_CATS=[
      {k:"",t:"不限"},
      {k:"电影感",t:"电影感"},
      {k:"世界观九方面",t:"世界观九方面"},
      {k:"视觉构图九拍",t:"视觉构图九拍"},
      {k:"杜可风技法",t:"杜可风技法"}
    ];
    const sel=(k,arr,lb)=>'<label><span>'+lb+'</span><select data-k="'+k+'">'+arr.map(o=>'<option'+(String(n.p[k])===o?" selected":"")+'>'+o+'</option>').join("")+'</select></label>';
    /* 即梦式卡片选择按钮：点击弹出卡片网格弹窗（仅布局理念参考，原创实现） */
    const PICK_GROUPS={color:NS.color,style:NS.style,move:NS.move};
    const pickBtn=(k,lb,cur)=>'<button type="button" class="fd-pick" data-pick="'+k+'" title="选择'+lb+'"><span class="fd-pick-lb">'+lb+'</span><span class="fd-pick-val" data-pickval="'+k+'">'+esc(cur||"不限")+'</span><span class="fd-pick-arrow">▾</span></button>';
    const fdPicks=[];
    function openPick(k,d){
      /* 卡片网格弹窗（即梦式）：缩略图用 CSS 渐变生成，不依赖外部素材 */
      const opts=PICK_GROUPS[k]||[]; if(!opts.length) return;
      const m=document.createElement("div"); m.className="fd-pick-mask"; m.style.cssText="position:fixed;inset:0;background:rgba(4,5,8,.82);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;z-index:60";
      const box=document.createElement("div"); box.className="fd-pick-pop"; box.style.cssText="width:min(620px,92vw);max-height:78vh;overflow:auto;background:linear-gradient(165deg,#191c24,#10121a);border:1px solid rgba(150,170,210,.2);border-radius:18px;padding:18px;box-shadow:0 30px 90px rgba(0,0,0,.6)";
      const title={color:"配色",style:"风格",move:"运镜"}[k]||k;
      box.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px"><b style="font-size:15px;color:#f2f3f7">'+title+'</b><button type="button" class="fd-pick-x" style="background:none;border:0;color:#8a8f9a;font-size:20px;cursor:pointer">×</button></div><div class="fd-pick-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px"></div>';
      const grid=box.querySelector(".fd-pick-grid");
      /* 卡片配色梯度（原创生成，非即梦素材） */
      const GRADS={color:["linear-gradient(135deg,#f5e6c8,#d9a95c)","linear-gradient(135deg,#bcd8f5,#5c86d9)","linear-gradient(135deg,#f5a6b8,#c95c7c)","linear-gradient(135deg,#8ef5c8,#3a9e6e)","linear-gradient(135deg,#e8e8f0,#9a9aa8)","linear-gradient(135deg,#3a3a4a,#1a1a24)"],style:["linear-gradient(135deg,#5c86d9,#1d3f8f)","linear-gradient(135deg,#d95c7c,#8f1d3f)","linear-gradient(135deg,#5cd9c8,#1d8f7c)","linear-gradient(135deg,#d9b45c,#8f6e1d)","linear-gradient(135deg,#9a5cd9,#3f1d8f)","linear-gradient(135deg,#5cd97c,#2a8f3f)"],move:["linear-gradient(135deg,#4a4a5c,#2a2a38)","linear-gradient(135deg,#d9d95c,#8f8f2a)","linear-gradient(135deg,#5cb8d9,#2a6e8f)","linear-gradient(135deg,#d95c9a,#8f2a5c)","linear-gradient(135deg,#5cd9a8,#2a8f6e)","linear-gradient(135deg,#b8b8c8,#5c5c74)"]};
      opts.forEach((o,idx)=>{
        const c=document.createElement("button"); c.type="button"; c.className="fd-pick-card"+(String(n.p[k])===o?" on":"");
        c.style.cssText="border-radius:12px;overflow:hidden;border:1px solid "+(String(n.p[k])===o?"#5c8dd9":"rgba(255,255,255,.1)")+";cursor:pointer;background:transparent;padding:0;text-align:center;transition:.15s";
        const g=(GRADS[k]&&GRADS[k][idx%GRADS[k].length])||GRADS.style[idx%GRADS.style.length];
        c.innerHTML='<div style="height:76px;background:'+g+';display:flex;align-items:center;justify-content:center;font-size:22px;color:rgba(255,255,255,.85)">'+(k==="move"?"🎥":(k==="color"?"🎨":"✦"))+'</div><div style="padding:7px 4px;font-size:11px;color:'+(String(n.p[k])===o?"#8db6ff":"#c9cdd5")+'">'+esc(o)+'</div>';
        c.onclick=()=>{ n.p[k]=o; const selEl=d.querySelector('[data-k="'+k+'"]'); if(selEl) selEl.value=o; updatePickVal(d,k,o); ngSave(); m.remove(); };
        grid.appendChild(c);
      });
      box.querySelector(".fd-pick-x").onclick=()=>m.remove();
      m.appendChild(box); m.onclick=(e)=>{ if(e.target===m) m.remove(); };
      document.body.appendChild(m);
    }
    function updatePickVal(d,k,val){
      const el=d.querySelector('[data-pickval="'+k+'"]'); if(el) el.textContent=val||"不限";
      const st=d.querySelector('[data-st="'+k+'"]'); if(st) st.textContent=val||"不限";
    }
    const modelOptions=v?'videoModelChoices':'imageModelChoices';
    const modelLabel=v?"视频模型 ID":"图像模型 ID";
    const COMFY_SAMPLERS=["euler","euler_ancestral","heun","dpm_2","dpm_2_ancestral","dpmpp_2s_ancestral","dpmpp_2m","dpmpp_2m_sde","dpmpp_3m_sde","dpmpp_sde","lcm","ddpm","er_sde","res_2s_ancestral","res_multistep"];
    const COMFY_SCHEDULERS=["normal","karras","exponential","sgm_uniform","simple","ddim_uniform","beta"];
    d.innerHTML=
      '<div class="fd-draftbar"><label>生成草稿 <select class="fd-draft-select" aria-label="生成草稿"></select></label><span class="fd-generation-status" role="status">准备就绪</span><button type="button" class="fd-delete-draft">删除草稿</button></div><div class="fd-head"><div class="fd-kind"><span class="fd-kind-icon">'+(v?"▶":"✦")+'</span><div class="fd-kind-copy"><b>'+(v?"视频生成":"图像生成")+'</b><small>'+(v?"描述主体动作、镜头运动与节奏":"写下主体、场景与光线，逐步完善画面")+'</small></div></div><div class="fd-head-actions"><button type="button" class="fd-director">🎬 导演台</button><button type="button" class="fd-close" title="收起创作面板" aria-label="收起创作面板">×</button></div></div>'+
      (v?'':'<div class="fd-cats">'+MOKE_CATS.map(c=>'<div class="fd-cat'+(n.p.cat===c.k?" on":"")+'" data-cat="'+c.k+'">'+c.t+'</div>').join("")+'</div>')+
      '<div class="fd-editor"><div class="fd-prompt-head"><span>创作描述</span><span class="fd-prompt-hint">'+(v?"主体 · 动作 · 运镜 · 氛围":"主体 · 场景 · 光线 · 风格")+'</span><span class="fd-count">0 / 2000</span></div><textarea rows="5" maxlength="2000" placeholder="'+(v?"描述谁在什么场景里做什么动作，再补充镜头如何运动、光线和节奏……":"描述画面主体、环境、构图与光线；可用 @ 引用其他节点内容……")+'"></textarea><div class="fd-reference"><div class="fd-ref-label"><b>参考素材</b><small>'+(v?"支持的参考类型以所选模型为准":"为主体外观或画面风格提供参照")+'</small></div><div class="fd-refs"><button class="fd-add" type="button" title="添加参考图" aria-label="添加参考图">+</button></div><span class="fd-ref-count">0 / 5</span></div></div>'+
      '<div class="fd-chips">'+sel("color",NS.color,"配色")+sel("style",NS.style,"风格")+(v?sel("move",NS.move,"运镜"):"")+'</div>'+
      /* 即梦式卡片选择器：配色/风格/运镜（点击弹出卡片网格弹窗，参考即梦风格选择器布局理念） */
      '<div class="fd-pickrow">'+
        pickBtn("color","配色",n.p.color)+pickBtn("style","风格",n.p.style)+(v?pickBtn("move","运镜",n.p.move):"")+
      '</div>'+
      '<div class="fd-row"><div class="fd-model"><label>'+modelLabel+'</label><input type="text" data-k="model" list="'+modelOptions+'" placeholder="选择或填写服务商提供的模型 ID"></div><div class="fd-select"><label>画面比例</label>'+sel("ratio",NS.ratio,"").replace('<label><span></span>','').replace('</select></label>','</select>')+'</div>'+(v?'<div class="fd-select"><label>时长</label>'+sel("dur",NS.dur,"").replace('<label><span></span>','').replace('</select></label>','</select>')+'</div>':'')+'<select class="fd-at" title="引用上游节点" aria-label="引用上游节点"><option value="">@ 引用</option></select><button class="fd-go" type="button"><span>生成</span><span aria-hidden="true">↑</span></button></div>'+
      /* 即梦式底部状态栏：显示当前参数摘要 + 参数图标 */
      '<div class="fd-status"><span class="fd-st-item" data-st="model">'+(v?"视频模型":"图片模型")+'</span><span class="fd-st-sep">·</span><span class="fd-st-item" data-st="ratio">'+esc(n.p.ratio||"16:9")+'</span><span class="fd-st-sep">·</span><span class="fd-st-item" data-st="style">'+esc(n.p.style||"不限")+'</span><span class="fd-st-sep">·</span><span class="fd-st-item" data-st="color">'+esc(n.p.color||"不限")+'</span>'+(v?'<span class="fd-st-sep">·</span><span class="fd-st-item" data-st="move">'+esc(n.p.move||"不限")+'</span>':'')+'<span class="fd-st-spacer"></span><button class="fd-st-set" type="button" title="展开参数">⚙</button></div>';
    d.innerHTML += '<details class="fd-comfy"><summary>ComfyUI 高级参数（本地引擎生效）</summary>'
      + '<div class="fd-comfy-body">'
      + '<label class="fd-neg"><span>负向提示词</span><textarea data-k="negative" rows="3" placeholder="负向提示词：仅在使用本地 ComfyUI 引擎时生效"></textarea></label>'
      + '<div class="fd-grid">'
      + '<label class="fd-num">步数<input type="number" data-k="steps" min="1" max="150" step="1"></label>'
      + '<label class="fd-num">CFG<input type="number" data-k="cfg" min="0" max="30" step="0.1"></label>'
      + sel("sampler",COMFY_SAMPLERS,"采样器")
      + sel("scheduler",COMFY_SCHEDULERS,"调度器")
      + '<label class="fd-num">去噪<input type="number" data-k="denoise" min="0" max="1" step="0.01"></label>'
      + '<label class="fd-num">种子<input type="number" data-k="seed" step="1"></label>'
      + '</div></div></details>';
    const ta=d.querySelector("textarea"), count=d.querySelector(".fd-count"), refCount=d.querySelector(".fd-ref-count"); ta.value=n.p.prompt; count.textContent=ta.value.length+" / 2000"; ta.oninput=()=>{ n.p.prompt=ta.value; count.textContent=ta.value.length+" / 2000"; ngSave(); };
    d.querySelectorAll("[data-k]").forEach(x=>{ if(x.tagName==="INPUT") x.value=n.p[x.dataset.k]||""; x.onchange=()=>{ n.p[x.dataset.k]=x.value; ngSave(); const st=d.querySelector('[data-st="'+x.dataset.k+'"]'); if(st) st.textContent=x.value||"不限"; }; });
    const negTa=d.querySelector('[data-k="negative"]'); if(negTa){ negTa.value=n.p.negative||""; negTa.oninput=()=>{ n.p.negative=negTa.value; ngSave(); }; }
    d.querySelector(".fd-director").onclick=()=>Stage3D.openForNode(n);
    d.querySelector(".fd-close").onclick=()=>{n.el.classList.remove("sel");d.classList.remove("active","is-selected");n.p.dockLayout=Object.assign({},n.p.dockLayout,{closed:true});ngSave();};
    d.querySelector(".fd-draft-select").onfocus=refreshGenerationDrafts;d.querySelector(".fd-draft-select").onchange=e=>selectNode(e.target.value);d.querySelector(".fd-delete-draft").onclick=()=>{if(n.el.classList.contains("run")||n.el.classList.contains("queued"))return toast("请先停止当前任务",true);if(confirm("删除此生成草稿？已生成的作品会保留。"))n.el.querySelector(".fdel").click();};
    /* 即梦式卡片选择器绑定 */
    d.querySelectorAll(".fd-pick").forEach(b=>b.onclick=()=>openPick(b.getAttribute("data-pick"),d));
    const stSet=d.querySelector(".fd-st-set"); if(stSet) stSet.onclick=()=>{ const row=d.querySelector(".fd-row"); if(row) row.classList.toggle("expanded"); };
    /* Moke 分类点击：把分类标签填入提示词前缀（提升提示词组织） */
    d.querySelectorAll(".fd-cat").forEach(c=>c.onclick=()=>{ d.querySelectorAll(".fd-cat").forEach(x=>x.classList.remove("on")); c.classList.add("on"); n.p.cat=c.dataset.cat;
      if(c.dataset.cat&&c.dataset.cat!=="不限"){ const tag="【"+c.dataset.cat+"】"; if(!ta.value.startsWith(tag)){ ta.value=tag+" "+ta.value.replace(/^【[^】]*】\s*/,""); n.p.prompt=ta.value; ngSave(); } } });
    const at=d.querySelector(".fd-at"); at.onmousedown=at.onfocus=()=>{ at.innerHTML='<option value="">@</option>'+NG.nodes.filter(m=>m!==n&&(m.ta||typeof m.out==="string")).map(m=>'<option value="'+m.id+'">'+esc(NT[m.type].t+"#"+m.id)+'</option>').join(""); };
    at.onchange=()=>{ const m=NG.nodes.find(x=>String(x.id)===at.value); if(m){ ta.value+=(ta.value?"，":"")+String(m.ta?m.ta.value:m.out).slice(0,120); n.p.prompt=ta.value; ngSave(); } at.value=""; };
    const fi=document.createElement("input"); fi.type="file"; fi.accept="image/*"; fi.style.display="none"; d.appendChild(fi); d.querySelector(".fd-add").onclick=()=>fi.click();
    fi.onchange=async()=>{const f=fi.files[0];if(!f)return;try{if(!f.type.startsWith('image/'))throw Error('请上传图片文件');if(f.size>8*1024*1024)throw Error('单张参考图不能超过8MB');if(n.p.refs.length+(n.p.refImage?1:0)>=5)throw Error('最多添加5张参考图');const key='ref_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);await CanvasAssetDB.put(key,f);n.p.refAssetKeys=n.p.refAssetKeys||[];n.p.refAssetKeys.push(key);n.p.refs.push(URL.createObjectURL(f));renderDockRefs(n);ngSave();}catch(e){toast(e.message,true);}finally{fi.value='';}};
    d.querySelector(".fd-go").onclick=()=>ngRun([n]); d.addEventListener("pointerdown",e=>e.stopPropagation());d.addEventListener("wheel",e=>{e.stopPropagation();if(e.ctrlKey){e.preventDefault();zoomAt(e.clientX,e.clientY,e.deltaY<0?1.12:1/1.12);}},{passive:false}); world.appendChild(d); n.dock=d;n.panelControls=ZYComposerPanel.attach(d,{getViewport:()=>({scale:cv.scale,center:ctrPos(),legacyToWorld:(x,y)=>{const r=canvasEl.parentElement.getBoundingClientRect();return screenToWorld(r.left+x,r.top+y);}}),getAnchor:()=>({x:n.x,y:n.y}),getLayout:()=>n.p.dockLayout,setLayout:(layout,persist=true)=>{n.p.dockLayout=layout;if(layout.space==="world"){n.x=layout.x;n.y=layout.y;n.el.style.left=n.x+"px";n.el.style.top=n.y+"px";ngDraw();}if(persist)ngSave();},onClose:()=>d.querySelector(".fd-close").click()});if(!n.p.dockLayout?.closed){d.classList.add("active");n.panelControls.place();}d.addEventListener("pointerdown",()=>{document.querySelectorAll(".fdock.is-selected").forEach(e=>e.classList.remove("is-selected"));d.classList.add("is-selected");document.querySelectorAll(".fnode.sel").forEach(e=>e.classList.remove("sel"));n.el.classList.add("sel");});renderDockRefs(n);
    if(Array.isArray(n.p.refAssetKeys)&&n.p.refAssetKeys.length)Promise.all(n.p.refAssetKeys.map(key=>CanvasAssetDB.get(key))).then(values=>{n.p.refs=values.map(v=>v instanceof Blob?URL.createObjectURL(v):v).filter(Boolean);renderDockRefs(n);}).catch(e=>toast("参考素材恢复失败："+e.message,true));
  }
  function positionDock(n,d){
    if(!n||!d||!n.el.classList.contains("sel")) return;
    if(n.panelControls)n.panelControls.place();
  }

  /* ---------- 节点执行：通过注入的 ctx.gen 参数化生成，不读全局 ---------- */
  const ngUpImg=n=>{ const e=NG.edges.find(e=>e.to===n&&e.from.type==="image"&&typeof e.from.out==="string"); return e?e.from.out:null; };
  const ngUps=n=>NG.edges.filter(e=>e.to===n&&["text","llm","relate"].includes(e.from.type)).map(e=>e.from.out).filter(o=>typeof o==="string"&&o);

  function makeSpec(n,upstream){
    const p=n.p||{};
    const style=[p.style,p.color,p.move&&"运镜："+p.move].filter(x=>x&&!/^不限$/.test(x.replace(/^运镜：/,""))).join("，");
    if(p.directorRefKey&&!p.refImage)throw new Error("导演参考图正在恢复，请稍后重试");
    const refs=p.refImage||(p.refs&&p.refs[0])||ngUpImg(n);
    const prompt=[...upstream,p.director&&p.director.prompt,(p.prompt)||""].filter(Boolean).join("，");
    return { kind:n.type==="video"?"video":n.type==="relate"?"relations":"image",
      prompt, ratio:p.ratio||"1:1", style, refImage:n.type==="image"?refs:refs,
      model:p.model||"", dur:p.dur, negative:p.negative||"",
      steps:p.steps, cfg:p.cfg, sampler:p.sampler, scheduler:p.scheduler, seed:p.seed, denoise:p.denoise };
  }

  const NX={
    text:async n=>n.ta.value.trim(),
    llm:async(n,u,sg)=>{ if(!u.length) throw new Error("LLM 节点需要上游文本"); return String(await ctx.llmText(n.ta.value||NT.llm.def,u.join("\n"),sg)).trim(); },
    refine:async(n,u,sg)=>{ if(!n.ta.value.trim()) throw new Error("提示词精炼节点需要文本"); return String(await ctx.llmText(NT.refine.def, n.ta.value, sg)).trim(); },
    image:(n,u,sg)=>ctx.gen(makeSpec(n,u),sg),
    video:(n,u,sg)=>ctx.gen(makeSpec(n,u),sg),
    relate:(n,u,sg)=>ctx.gen(makeSpec(n,u),sg),
    comfy:async()=>null
  };

  /* 拓扑分层：Kahn 排序 + DP 分层，用于「同层并发、层间串行」 */
  function computeLayers(nodes,edges){
    const indeg=new Map(nodes.map(n=>[n,0]));
    edges.forEach(e=>{ if(indeg.has(e.to)) indeg.set(e.to,indeg.get(e.to)+1); });
    const layer=new Map(nodes.map(n=>[n,0]));
    const q=nodes.filter(n=>indeg.get(n)===0);
    const order=[];
    while(q.length){
      const n=q.shift(); order.push(n);
      edges.filter(e=>e.from===n).forEach(e=>{
        if(!indeg.has(e.to)) return;
        layer.set(e.to, Math.max(layer.get(e.to)||0,(layer.get(n)||0)+1));
        indeg.set(e.to, indeg.get(e.to)-1);
        if(indeg.get(e.to)===0) q.push(e.to);
      });
    }
    return {order, layer, cyclic: order.length<nodes.length};
  }

  /* 节点图执行：同层并发、层间串行；每个节点是一个独立可取消的并发任务 */
  async function ngRun(list){
    if(!ctx.requireLogin()) return;
    if(!NG.nodes.length) return toast("先添加节点",true);

    let plan;   // [[node,...], ...] 每层一组
    if(list){
      plan=[list.slice()];
    }else{
      const r=computeLayers(NG.nodes,NG.edges);
      if(r.cyclic) return toast("节点图存在环，请删除回路连线",true);
      NG.nodes.forEach(n=>{ n.out=null; ngSt(n,""); });
      const byL=new Map();
      r.order.forEach(n=>{ const L=r.layer.get(n)||0; if(!byL.has(L)) byL.set(L,[]); byL.get(L).push(n); });
      plan=[...byL.keys()].sort((a,b)=>a-b).map(k=>byL.get(k));
    }

    bus.emit("graph:state",{running:true});
    let total=plan.reduce((s,a)=>s+a.length,0), done=0;
    try{
      for(const layerNodes of plan){
        // 同一层内并发执行；层与层之间串行（下游依赖上游输出）
        await Promise.allSettled(layerNodes.map(n=>{
          ngSt(n,"queued","排队中");
          const t=TaskQueue.add({kind:n.type},{
            label:NT[n.type].t+" #"+n.id,
            nodeId:n.id,
            exec:(spec,sig)=>{
              const fn=NX[n.type]; if(!fn) throw new Error("该节点类型（"+n.type+"）未注册执行器");
              ngSt(n,"run","运行中"); return fn(n,ngUps(n),sig);
            }
          });
          return t.promise.then(async out=>{
            n.out=n.type==="video"&&typeof out==="string"?{url:out}:out; ngShow(n); ngSt(n,"ok","完成"); done++;const director=n.p?.director,shotId=director?.scene?.shotId,source=typeof n.out==='string'?n.out:n.out?.url;if(shotId&&source&&window.ZYShotWorkflow){try{await ZYShotWorkflow.addGenerated(source,shotId,{nodeId:n.id,requestedModel:n.p.model||Config.get(n.type==='video'?'videoApiModel':'apiModel')||'',prompt:n.p.prompt||director.prompt||'',ratio:n.p.ratio||'',providerReportedVersion:null,referenceAssetId:director.sourceReferenceAssetId||null});}catch(e){toast('生成已完成，但镜头保存失败：'+e.message,true);}}
          }).catch(e=>{
            ngSt(n,"err",(e&&e.name==="AbortError")?"已中止":"失败");
            const fr=n.el.querySelector(".fres"); if(fr) fr.textContent=(e&&e.message)||String(e);const status=n.dock?.querySelector(".fd-generation-status");if(status)status.textContent=(e&&e.message)||String(e);
            done++;
          });
        }));
      }
      toast("运行完成（"+done+"/"+total+"）");
    }catch(e){ toast("运行中断："+((e&&e.message)||e),true); }
    finally{ bus.emit("graph:state",{running:false}); }
  }

  function ngAdd(type,x,y,text,p){
    const n={id:++NG.seq,type,x,y,out:null}, el=document.createElement("div"), def=NT[type]; n.el=el; el.className="fnode f-"+type+((type==="image"||type==="video")?" generation-shell":""); el.style.left=x+"px"; el.style.top=y+"px";
    el.innerHTML='<div class="fh"><span class="fic">'+(NODE_ICON[type]||"◆")+'</span><div class="fht"><b>'+def.t+'</b>'+(type==="image"||type==="video"?'<i class="fsub" style="display:none">'+NODE_SUB[type]+'</i>':'<i class="fsub">'+NODE_SUB[type]+'</i>')+'</div><span class="fst"></span><button class="frun" title="只运行此节点">▶</button><button class="fdel" title="收起面板">×</button></div>'+
      ((type==="text"||type==="llm"||type==="refine")?'<textarea rows="3" placeholder="'+esc(def.ph)+'"></textarea>':type==="image"?'<div class="fres"></div>':'<div class="fnote" style="display:none">'+(type==="video"?"上游文本/图片 → 视频":"上游图片 → 关系三元组")+'</div><div class="fres"></div>')+(type==="text"||type==="refine"?'':'<i class="pin"></i>')+'<i class="pout"></i>';
    n.ta=el.querySelector("textarea"); if(type==="image"||type==="video") ngDock(n,p);
    /* 图像/视频节点创建后默认展开详细生成对话框（截图5：生图/生视频直接弹出框选对话框） */
    if((type==="image"||type==="video")&&!NG.restoring){
      document.querySelectorAll(".fnode.sel").forEach(x=>x.classList.remove("sel"));
      document.querySelectorAll(".fdock.active").forEach(x=>x.classList.remove("is-selected"));
      el.classList.add("sel");
      const dock=n.dock||el.querySelector(".fdock");
      if(dock){ dock.classList.add("active","is-selected"); requestAnimationFrame(()=>positionDock(n,dock)); }
    }
    if(type==="image"&&n.p){const r=n.p.ratio||"1:1",ratioEl=el.querySelector(".f-image-ratio"),preview=el.querySelector(".f-image-empty");if(ratioEl)ratioEl.textContent=r;if(preview)preview.style.aspectRatio=r.replace(":"," / ");}
    if(n.ta){ n.ta.value=text!=null?text:(def.def||""); n.ta.oninput=ngSave; n.ta.onpointerdown=e=>e.stopPropagation(); n.ta.onwheel=e=>e.stopPropagation(); }
    el.addEventListener("pointerdown",e=>{ e.stopPropagation(); document.querySelectorAll(".fnode.sel").forEach(x=>x.classList.remove("sel")); document.querySelectorAll(".fdock").forEach(x=>x.classList.remove("is-selected")); el.classList.add("sel"); const dock=n.dock||el.querySelector(".fdock"); if(dock)dock.classList.add("active"); if(e.target.closest(".fdock")) return; requestAnimationFrame(()=>positionDock(n,dock)); if(e.target.closest("button,textarea,.pout")) return; const sx=e.clientX,sy=e.clientY,ox=n.x,oy=n.y; el.setPointerCapture(e.pointerId);
      const mv=ev=>{ n.x=ox+(ev.clientX-sx)/cv.scale; n.y=oy+(ev.clientY-sy)/cv.scale; el.style.left=n.x+"px"; el.style.top=n.y+"px"; ngDraw(); };
      const up=()=>{ el.removeEventListener("pointermove",mv); el.removeEventListener("pointerup",up); ngSave(); }; el.addEventListener("pointermove",mv); el.addEventListener("pointerup",up); });
    el.querySelector(".pout").addEventListener("pointerdown",e=>{ e.stopPropagation(); e.preventDefault(); const tmp=ngSvg().querySelector("#flink"), a=ngPort(n,"out");
      const mv=ev=>tmp.setAttribute("d",ngPath(a,screenToWorld(ev.clientX,ev.clientY)));
      const up=ev=>{ removeEventListener("pointermove",mv); removeEventListener("pointerup",up); tmp.setAttribute("d","");
        const t=document.elementFromPoint(ev.clientX,ev.clientY), te=t&&t.closest(".fnode"), to=te&&NG.nodes.find(m=>m.el===te);
        if(to&&to!==n&&to.type!=="text"&&!NG.edges.some(x=>x.from===n&&x.to===to)){ NG.edges.push({from:n,to}); ngDraw(); ngSave(); } };
      addEventListener("pointermove",mv); addEventListener("pointerup",up); });
    el.querySelector(".fdel").onclick=()=>{ if(n.dock){n.panelControls?.destroy();n.dock.remove();} NG.nodes=NG.nodes.filter(m=>m!==n); NG.edges=NG.edges.filter(x=>x.from!==n&&x.to!==n); el.remove();refreshGenerationDrafts(); ngDraw(); ngSave(); try{ ctx.onHud&&ctx.onHud(); }catch(_){} };
    el.querySelector(".frun").onclick=()=>ngRun([n]);
    world.appendChild(el); NG.nodes.push(n);refreshGenerationDrafts(); try{ ctx.onHud&&ctx.onHud(); }catch(_){} if(!NG.restoring) ngSave(); return n;
  }

  /* ---------- 自由节点（生成结果落点） ---------- */
  function addNode(src,prompt,id,pos,assetKey){
    const n=document.createElement("div"); n.className="node"; if(id) n.dataset.id=id;n.dataset.assetKey=assetKey||("asset_"+Date.now().toString(36)+Math.random().toString(36).slice(2,8));
    const r=canvasEl.getBoundingClientRect(); let x,y;
    if(pos){ x=pos.x; y=pos.y; } else { const c=screenToWorld(r.left+r.width/2,r.top+r.height/2); x=c.x-120+(Math.random()*40-20); y=c.y-140+(Math.random()*40-20); }
    n.style.left=x+"px"; n.style.top=y+"px";
    n.innerHTML='<div class="bar"><button data-a="ref">参考</button><button data-a="dl">下载</button><button data-a="del">删除</button></div>';
    const img=document.createElement("img"); img.src=src; img.alt="作品"; n.appendChild(img);
    const cap=document.createElement("div"); cap.className="cap"; cap.textContent=prompt||""; n.appendChild(cap);
    n.addEventListener("pointerdown",e=>{
      if(e.target.closest("button")) return; e.stopPropagation();
      document.querySelectorAll(".node.sel").forEach(x=>x.classList.remove("sel")); n.classList.add("sel");
      const r2=canvasEl.getBoundingClientRect();
      const off={x:(e.clientX-r2.left-cv.tx)/cv.scale-parseFloat(n.style.left), y:(e.clientY-r2.top-cv.ty)/cv.scale-parseFloat(n.style.top)};
      const mv=ev=>{ const nx=(ev.clientX-r2.left-cv.tx)/cv.scale-off.x, ny=(ev.clientY-r2.top-cv.ty)/cv.scale-off.y; n.style.left=nx+"px"; n.style.top=ny+"px";if(n.dataset.workflowKey){const owner=NG.nodes.find(v=>v.p?.workflowKey===n.dataset.workflowKey);if(owner){owner.x=nx;owner.y=ny;}ngDraw();} };
      const up=()=>{ window.removeEventListener("pointermove",mv); window.removeEventListener("pointerup",up); ctx.onNodeMoved(n); ngSave(); };
      window.addEventListener("pointermove",mv); window.addEventListener("pointerup",up);
    });
    n.addEventListener("dblclick",()=>{ $("lbImg").src=src; $("lightbox").classList.add("on"); });
    n.querySelector('[data-a="del"]').onclick=async e=>{ e.stopPropagation(); await ctx.onNodeDelete(n); ngSave(); };
    n.querySelector('[data-a="dl"]').onclick=e=>{ e.stopPropagation(); const a=document.createElement("a"); a.href=src; a.download="智影画布-"+(id||Date.now())+".png"; a.click(); };
    n.querySelector('[data-a="ref"]').onclick=e=>{ e.stopPropagation(); bus.emit("canvas:set-ref",src); toast("已设为参考图，下一次生成将参考它"); };
    world.appendChild(n); if(!NG.restoring)ngSave();ctx.onHud(); return n;
  }
  function addVideoNode(result,prompt,assetKey,pos){
    const n=document.createElement("div"); n.className="node node-video";n.dataset.assetKey=assetKey||("asset_"+Date.now().toString(36)+Math.random().toString(36).slice(2,8));
    const r=canvasEl.getBoundingClientRect();
    const c=screenToWorld(r.left+r.width/2,r.top+r.height/2); const x=pos?pos.x:c.x-120,y=pos?pos.y:c.y-140;
    n.style.left=x+"px"; n.style.top=y+"px";
    const vid=document.createElement("video"); vid.src=result.url; vid.controls=false; vid.loop=false; vid.muted=true; vid.playsinline=true; vid.preload="metadata";
    if(result.thumbnail) vid.poster=result.thumbnail;
    n.appendChild(vid);
    const bar=document.createElement("div"); bar.className="bar";
    ["播放","下载","删除"].forEach(a=>{ const b=document.createElement("button"); b.dataset.a=a==="播放"?"play":a==="下载"?"dl":"del"; b.textContent=a; bar.appendChild(b); });
    n.appendChild(bar);
    const cap=document.createElement("div"); cap.className="cap"; cap.textContent=prompt||""; n.appendChild(cap);
    n.addEventListener("pointerdown",e=>{ if(e.target.closest("button"))return; e.stopPropagation();
      document.querySelectorAll(".node.sel").forEach(x=>x.classList.remove("sel")); n.classList.add("sel");
      const r2=canvasEl.getBoundingClientRect(); const off={x:(e.clientX-r2.left-cv.tx)/cv.scale-parseFloat(n.style.left),y:(e.clientY-r2.top-cv.ty)/cv.scale-parseFloat(n.style.top)};
      const mv=ev=>{ n.style.left=((ev.clientX-r2.left-cv.tx)/cv.scale-off.x)+"px"; n.style.top=((ev.clientY-r2.top-cv.ty)/cv.scale-off.y)+"px"; };
      const up=()=>{ window.removeEventListener("pointermove",mv); window.removeEventListener("pointerup",up); ctx.onNodeMoved(n); ngSave(); };
      window.addEventListener("pointermove",mv); window.addEventListener("pointerup",up);
    });
    n.querySelector('[data-a="play"]').onclick=e=>{ e.stopPropagation(); const v=n.querySelector("video"); v.paused?v.play():v.pause(); };
    n.querySelector('[data-a="dl"]').onclick=e=>{ e.stopPropagation(); const a=document.createElement("a"); a.href=result.url; a.download="智影画布-"+(Date.now())+".mp4"; a.click(); };
    n.querySelector('[data-a="del"]').onclick=e=>{ e.stopPropagation(); n.remove(); ctx.onHud(); ngSave(); };
    world.appendChild(n); if(!NG.restoring)ngSave();ctx.onHud(); return n;
  }
  function removeNode(n){ n.remove(); ctx.onHud(); }

  /* ---------- 预设教程（Vientiane 式） ---------- */
  const PRESET={
    "入门：一句话出图":{n:[["text",-420,-60,"一只在雨夜霓虹街头喝茶的熊猫"],["llm",-130,-80],["image",180,-80,null,{ratio:"1:1",style:"扁平插画"}]],e:[[0,1],[1,2]],t:[[0,"在文本节点写下你的想法"],[1,"LLM 节点把想法扩写成完整的中文提示词，系统提示词可以改"],[2,"选中出图节点，用下方对话框调整风格与比例，点 ↑ 或「运行节点图」生成"]]},
    "短剧分镜：剧情→画面→视频":{n:[["text",-560,-60,"雨夜，女主在出租车后座回望，司机从后视镜里看她。"],["llm",-280,-80,"你是分镜师。把输入压缩成一个镜头的画面提示词：景别、运镜、光线、主体动作，只输出提示词。"],["image",20,-80,null,{ratio:"16:9"}],["video",360,-80,null,{ratio:"16:9",dur:"5",move:"推镜"}]],e:[[0,1],[1,2],[2,3]],t:[[0,"写一个镜头的剧情"],[1,"LLM 扩写成镜头画面提示词"],[2,"出图节点先出分镜图，确认构图后再往下"],[3,"视频节点会把上游分镜图作为参考图，选好运镜与时长后生成"]]},
    "电商主图：卖点→双风格并行":{n:[["text",-480,-40,"便携榨汁杯，磨砂白，USB-C 充电，适合办公室"],["llm",-200,-60,"你是电商视觉策划。把商品卖点写成一条主图提示词：主体、背景、光线、构图，只输出提示词。"],["image",120,-200,null,{ratio:"1:1",style:"写实摄影"}],["image",120,120,null,{ratio:"1:1",style:"扁平插画"}]],e:[[0,1],[1,2],[1,3]],t:[[0,"填写商品卖点"],[1,"LLM 生成统一的主图提示词"],[2,"两个出图节点各设一种风格，对比效果"]]}
  };
  function tour(P,ns){ let i=0; let bar=$("tour");
    if(!bar){ bar=document.createElement("div"); bar.id="tour"; bar.className="tour"; document.body.appendChild(bar); }
    const show=()=>{ const st=P.t[i]; document.querySelectorAll(".fnode.tour,.fnode.sel").forEach(x=>x.classList.remove("tour","sel")); const nd=ns[st[0]]; nd.el.classList.add("tour","sel"); bar.style.display="flex";
      bar.innerHTML='<span>教程 '+(i+1)+'/'+P.t.length+'：'+esc(st[1])+'</span><button id="tPrev">上一步</button><button id="tNext">'+(i===P.t.length-1?"完成":"下一步")+'</button><button id="tX">退出</button>';
      $("tPrev").onclick=()=>{ i=Math.max(0,i-1); show(); }; $("tNext").onclick=()=>{ if(i>=P.t.length-1) end(); else{ i++; show(); } }; $("tX").onclick=end; };
    const end=()=>{ bar.style.display="none"; document.querySelectorAll(".fnode.tour").forEach(x=>x.classList.remove("tour")); }; show(); }
  function presetLoad(name){ const P=PRESET[name]; ctx.go("canvas"); try{ const prev=store.get("zy_graph"); if(prev&&NG.nodes.length) store.set("zy_graph_prev",prev); }catch(e){}
    NG.nodes.forEach(n=>{n.el.remove();if(n.dock)n.dock.remove();}); NG.nodes=[]; NG.edges=[]; resetView();
    const ns=P.n.map(([t,x,y,tx,p])=>ngAdd(t,x,y,tx,p)); P.e.forEach(([a,b])=>NG.edges.push({from:ns[a],to:ns[b]})); ngDraw(); ngSave(); toast("已载入预设，原节点图已备份"); tour(P,ns); }

  /* ---------- Agent 应用节点图（AI 编排 → 画布，Vientiane AI 智能编排对齐） ---------- */
  function applyGraph(g){
    const ns=(g.nodes||[]).filter(n=>n&&NT[n.type]).slice(0,12), id={}, dep={}; if(!ns.length) return toast("没有可应用的节点",true);
    const es=(g.edges||[]).filter(e=>Array.isArray(e)&&ns.some(n=>n.id===e[0])&&ns.some(n=>n.id===e[1]));
    ns.forEach(n=>dep[n.id]=0); for(let k=0;k<ns.length;k++) es.forEach(([a,b])=>{ dep[b]=Math.max(dep[b],dep[a]+1); });
    ctx.go("canvas"); const c=ctrPos(), row={};
    ns.forEach(n=>{ const d=dep[n.id]; row[d]=(row[d]||0)+1; id[n.id]=ngAdd(n.type,c.x-300+d*270,c.y-200+(row[d]-1)*210,n.type==="image"||n.type==="video"?null:String(n.text||"").slice(0,500)); });
    es.forEach(([a,b])=>{ if(id[b].type!=="text") NG.edges.push({from:id[a],to:id[b]}); }); ngDraw(); ngSave(); toast("已应用到画布，点「运行节点图」执行"); }

  function addDramaBatch(scenes,options){
    const list=(Array.isArray(scenes)?scenes:[]).slice(0,50),cfg=options||{};
    if(!list.length) throw new Error("没有可批量生成的分镜");
    const c=ctrPos(),videos=[],stamp=Date.now();
    list.forEach((s,i)=>{
      const col=i%2,row=Math.floor(i/2),x=c.x-330+col*650,y=c.y-190+row*250;
      const label="第"+(s.episode||1)+"集 · 镜头"+String((s.index||i+1)).padStart(2,"0");
      const prompt=String(s.prompt||s.body||"").trim();
      const text=ngAdd("text",x,y,label+"\n"+String(s.title||"")+"\n"+String(s.body||"").slice(0,500),null);
      const assetContext=(s.assetIds||[]).map(id=>(cfg.assets||[]).find(a=>a.id===id)).filter(Boolean).map(a=>a.type+"："+a.name+(a.description?"，"+a.description:""));
      const fullPrompt=[prompt,assetContext.length?"连续性资产参考（供模型理解，参考图需在节点中单独上传）："+assetContext.join("；"):""].filter(Boolean).join("；");
      const video=ngAdd("video",x+280,y,null,{ratio:cfg.ratio||"9:16",dur:String(s.seconds||8),prompt:fullPrompt,model:cfg.model||""});
      video.p.prompt=fullPrompt; video.p.ratio=cfg.ratio||"9:16"; video.p.dur=String(s.seconds||8); video.p.batchId="drama-"+stamp;
      video.p.dramaProjectId=cfg.projectId||""; video.p.dramaShotId=s.id; video.p.dramaAssetIds=(s.assetIds||[]).slice(); video.p.dramaAssetVersions=Object.fromEntries((s.assetIds||[]).map(id=>{const a=(cfg.assets||[]).find(x=>x.id===id);return [id,a&&a.version||1];}));
      video.p.dramaAssets=(cfg.assets||[]).filter(a=>(s.assetIds||[]).includes(a.id)).map(a=>({id:a.id,type:a.type,name:a.name,description:a.description||"",referenceUrl:a.referenceUrl||"",version:a.version||1}));
      NG.edges.push({from:text,to:video}); videos.push(video);
    });
    ngDraw(); ngSave(); return videos;
  }

  async function createDirectorWorkflow(kind,data,src,target){
    const key='director_ref_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);
    await CanvasAssetDB.put(key,await fetch(src).then(r=>r.blob()));
    let node=target&&NG.nodes.find(n=>n.id===target.id&&n.type===kind);
    if(!node){const c=ctrPos();const text=ngAdd('text',c.x-350,c.y-80,data.prompt);node=ngAdd(kind,c.x-40,c.y-80,null,{prompt:data.prompt,ratio:data.scene.ratio});NG.edges.push({from:text,to:node});}
    node.p.director=data;node.p.directorRefKey=key;node.p.refImage=src;node.p.ratio=data.scene.ratio;renderDockRefs(node);ngDraw();ngSave();selectNode(node.id);return node;
  }

  async function setReference(node,src){if(!node||!NG.nodes.includes(node))throw Error('目标节点不存在');const response=await fetch(src);if(!response.ok)throw Error('图片读取失败');const blob=await response.blob();if(!blob.type.startsWith('image/'))throw Error('仅支持图片参考');if(blob.size>8*1024*1024)throw Error('单张参考图不能超过8MB');const key='asset_ref_'+Date.now()+'_'+node.id;await CanvasAssetDB.put(key,blob);node.p.refImage=src;node.p.directorRefKey=key;renderDockRefs(node);ngSave();return node;}
  function selectNode(id){ const n=NG.nodes.find(x=>String(x.id)===String(id)); if(!n)return null; document.querySelectorAll(".fnode.sel").forEach(x=>x.classList.remove("sel"));document.querySelectorAll(".fdock").forEach(x=>x.classList.remove("is-selected"));n.el.classList.add("sel");const d=n.dock||n.el.querySelector(".fdock");if(d){d.classList.add("active","is-selected");n.p.dockLayout=Object.assign({},n.p.dockLayout,{closed:false});}requestAnimationFrame(()=>{positionDock(n,d);if(d){const r=d.getBoundingClientRect(),v=canvasEl.getBoundingClientRect();if(r.right<v.left+40||r.left>v.right-40||r.bottom<v.top+40||r.top>v.bottom-40){cv.tx=v.width/2-(n.x+d.offsetWidth/2)*cv.scale;cv.ty=v.height/2-(n.y+Math.min(d.offsetHeight,560)/2)*cv.scale;applyTransform();}}});if(d)ngSave();return n; }
  function applyDirectorData(id,data){
    const n=NG.nodes.find(x=>String(x.id)===String(id));if(!n)return false;
    n.p=n.p||{};n.p.director=JSON.parse(JSON.stringify(data||{}));
    if(n.ta&&data&&data.prompt){const tag="【导演台姿势/行为】";if(!n.ta.value.includes(tag))n.ta.value+=(n.ta.value.trim()?"\n\n":"")+tag+"\n"+data.prompt;else n.ta.value=n.ta.value.slice(0,n.ta.value.indexOf(tag))+tag+"\n"+data.prompt;}
    selectNode(n.id);ngSave();if(ctx&&ctx.onHud)ctx.onHud();return n;
  }

  /* ---------- 初始化（注入 ctx + 绑定画布事件 + 建工具栏/运行条/Agent 面板） ---------- */
  function init(_ctx){
    ctx=_ctx;
    cv={scale:1,tx:0,ty:0}; world=$("world"); canvasEl=$("canvas");
    resetView(); applyTransform();

    /* 滚轮缩放 / 缩放按钮 / 适应 */
    canvasEl.addEventListener("wheel",e=>{ e.preventDefault(); zoomAt(e.clientX,e.clientY,e.deltaY<0?1.12:1/1.12); },{passive:false});
    $("zIn").onclick=()=>{ const r=canvasEl.getBoundingClientRect(); zoomAt(r.left+r.width/2,r.top+r.height/2,1.2); };
    $("zOut").onclick=()=>{ const r=canvasEl.getBoundingClientRect(); zoomAt(r.left+r.width/2,r.top+r.height/2,1/1.2); };
    $("zFit").onclick=()=>fitView();
    if($("zVal")) $("zVal").onclick=()=>{ const r=canvasEl.getBoundingClientRect(); zoomAt(r.left+r.width/2,r.top+r.height/2,1/cv.scale); };

    /* ═══ Seko 式工具栏附加按钮 ═══ */
    const stbHand=$("stbHand"), stbGrid=$("stbGrid");
    /* 抓手模式：切换后左键拖空白即可平移（默认已支持），这里加视觉态 + 光标 */
    if(stbHand) stbHand.onclick=()=>{
      const on=!stbHand.classList.contains("on");
      stbHand.classList.toggle("on",on);
      canvasEl.classList.toggle("handmode",on);
      canvasEl.style.cursor=on?"grab":"";
      toast(on?"抓手模式：左键拖拽平移画布":"已退出抓手模式");
    };
    /* 网格开关：给画布切换背景网格 */
    if(stbGrid) stbGrid.onclick=()=>{
      const on=!stbGrid.classList.contains("on");
      stbGrid.classList.toggle("on",on);
      canvasEl.classList.toggle("nogrid",!on);
      toast(on?"已显示网格":"已隐藏网格");
    };
    /* 侧栏开关：切换左侧节点库 */
    const stbPanel=$("stbPanel");
    if(stbPanel) stbPanel.onclick=()=>{
      const on=!stbPanel.classList.contains("on");
      stbPanel.classList.toggle("on",on);
      const lb=document.querySelector(".canvas-left, .left-bar, #nodeLib, .nodelib");
      if(lb) lb.style.display=on?"":"none";
      toast(on?"侧栏已打开":"侧栏已收起");
    };
    /* 小地图：显示/隐藏右下角缩略图 */
    const stbMap=$("stbMap");
    if(stbMap) stbMap.onclick=()=>{
      const on=!stbMap.classList.contains("on");
      stbMap.classList.toggle("on",on);
      let mm=document.getElementById("sekoMinimap");
      if(on){
        if(!mm){
          mm=document.createElement("div"); mm.id="sekoMinimap";
          mm.style.cssText="position:absolute;right:18px;bottom:78px;width:168px;height:110px;border-radius:12px;background:rgba(16,17,21,.92);border:1px solid rgba(255,255,255,.12);box-shadow:0 12px 32px rgba(0,0,0,.5);z-index:30;overflow:hidden;backdrop-filter:blur(10px)";
          mm.innerHTML='<canvas width="168" height="110" style="width:100%;height:100%"></canvas>';
          canvasEl.appendChild(mm);
          /* 绘制所有节点缩略 */
          const cvs=mm.querySelector("canvas"), c2=cvs.getContext("2d");
          const nodes=[...canvasEl.querySelectorAll(".node, .fnode")];
          if(nodes.length){
            let minX=1e9,minY=1e9,maxX=-1e9,maxY=-1e9;
            nodes.forEach(n=>{ const x=parseFloat(n.style.left)||n.offsetLeft||0, y=parseFloat(n.style.top)||n.offsetTop||0;
              minX=Math.min(minX,x); minY=Math.min(minY,y); maxX=Math.max(maxX,x+(n.offsetWidth||160)); maxY=Math.max(maxY,y+(n.offsetHeight||120)); });
            const pad=20, sw=(maxX-minX)+pad*2, sh=(maxY-minY)+pad*2, sc=Math.min(168/sw,110/sh);
            c2.fillStyle="#0c0d11"; c2.fillRect(0,0,168,110);
            nodes.forEach(n=>{ const x=parseFloat(n.style.left)||n.offsetLeft||0, y=parseFloat(n.style.top)||n.offsetTop||0;
              c2.fillStyle="rgba(90,150,255,.65)";
              c2.fillRect((x-minX+pad)*sc,(y-minY+pad)*sc,(n.offsetWidth||160)*sc,(n.offsetHeight||120)*sc); });
          } else { c2.fillStyle="#2a2f3a"; c2.font="10px sans-serif"; c2.fillText("暂无节点",56,58); }
        }
      } else if(mm){ mm.remove(); }
      toast(on?"小地图已开启":"小地图已关闭");
    };
    /* 快捷键提示 */
    const stbKeys=$("stbKeys");
    if(stbKeys) stbKeys.onclick=()=>{
      let kd=document.getElementById("sekoKeysPop");
      if(kd){ kd.remove(); return; }
      kd=document.createElement("div"); kd.id="sekoKeysPop";
      kd.style.cssText="position:absolute;left:20px;bottom:70px;width:250px;padding:14px 16px;border-radius:12px;background:rgba(18,19,24,.96);border:1px solid rgba(255,255,255,.12);box-shadow:0 16px 44px rgba(0,0,0,.55);z-index:32;backdrop-filter:blur(14px);font-size:11.5px;color:#b9c1cf;line-height:2.1";
      kd.innerHTML='<div style="font-weight:600;color:#e6ebf5;margin-bottom:8px;font-size:12.5px">快捷键</div>'+
        [["滚轮","缩放画布"],["左键拖空白","平移画布"],["空格+拖拽","抓手平移"],["右键单击","新建节点菜单"],["右键节点","节点操作"],["Del / Backspace","删除选中节点"],["Esc","关闭面板"]]
        .map(([k,v])=>'<div style="display:flex;justify-content:space-between;gap:12px"><span style="color:#8db6ff;font-family:var(--mono);font-size:10.5px">'+k+'</span><span style="color:#8b94a3">'+v+'</span></div>').join("");
      canvasEl.appendChild(kd);
    };

    /* 无限画布：左键拖空白平移；右键长按拖动平移；右键单击空白建节点，右键单击节点弹节点菜单 */
    let pan=null, rightPan=null;
    const stopPan=()=>{ pan=null; rightPan=null; canvasEl.classList.remove("panning"); };

    canvasEl.addEventListener("pointerdown",e=>{
      if(e.target.closest(".fdock"))return;
      if(e.button===2){                                   // 右键
        e.stopPropagation(); e.preventDefault();
        const hit=e.target.closest(".fnode,.node");
        if(hit){ showNodeMenu(hit, e.clientX, e.clientY); return; }   // 节点上右键 → 节点菜单（不进入平移）
        rightPan={sx:e.clientX,sy:e.clientY,tx:cv.tx,ty:cv.ty,moved:false};
        try{ canvasEl.setPointerCapture(e.pointerId); }catch(_){}
        return;
      }
      if(e.button!==0) return;
      if(!e.target.closest(".fnode,.node")){ document.querySelectorAll(".fnode.sel").forEach(x=>x.classList.remove("sel")); document.querySelectorAll(".fdock.active").forEach(x=>x.classList.remove("is-selected")); }
      if(e.target.closest(".fnode,.node")) return;        // 节点上左键交给节点自身拖动
      hideNodeMenu();
      pan={sx:e.clientX,sy:e.clientY,tx:cv.tx,ty:cv.ty};
      canvasEl.classList.add("panning");
      try{ canvasEl.setPointerCapture(e.pointerId); }catch(_){}
    },true);

    window.addEventListener("pointermove",e=>{
      if(rightPan){
        const dx=e.clientX-rightPan.sx, dy=e.clientY-rightPan.sy;
        if(!rightPan.moved && (Math.abs(dx)>3||Math.abs(dy)>3)){ rightPan.moved=true; canvasEl.classList.add("panning"); }
        if(rightPan.moved){ cv.tx=rightPan.tx+dx; cv.ty=rightPan.ty+dy; applyTransform(); }
        return;
      }
      if(!pan) return;
      cv.tx=pan.tx+(e.clientX-pan.sx); cv.ty=pan.ty+(e.clientY-pan.sy);
      applyTransform();
    });
    window.addEventListener("pointerup",e=>{
      if(e.button===2 && rightPan){
        const wasMoved=rightPan.moved, sx=rightPan.sx, sy=rightPan.sy;
        stopPan();
        if(!wasMoved && ctxShowMenu) ctxShowMenu(sx,sy,null);   // 空白右键单击 → 建节点菜单
        return;
      }
      stopPan();
    });
    window.addEventListener("pointercancel",stopPan);

    /* 左侧工具栏 */
    buildRail();

    /* 双击建节点 */
    buildDblMenu();

    /* 右键建节点 + 空态快捷创建 */
    buildCtxMenu();
    buildNodeMenu();
    buildQuickCreate();

    /* 顶部运行条 + 预设按钮 */
    buildRunbar();

    /* Agent 对话面板 */
    buildAgent();

    /* 恢复已保存节点图 */
    restoreGraph();
  }

  function buildRail(){
    const wrap=canvasEl.parentElement; if(getComputedStyle(wrap).position==="static") wrap.style.position="relative";
    const mkEl=(tag,id,html)=>{ const e=document.createElement(tag); e.id=id; if(html) e.innerHTML=html; wrap.appendChild(e); return e; };
    const rail=mkEl("div","rail",""), inp=mkEl("input","upFile",""); inp.type="file"; inp.accept="image/*"; inp.style.display="none";
    [["text","T","文本节点"],["image","🖼","出图节点"],["video","▶","视频节点"],["llm","✦","LLM 扩写节点"],["up","⇪","上传图片到画布"],["mine","📁","我的作品"]].forEach(([k,ic,tt])=>{
      const b=document.createElement("button"); b.textContent=ic; b.title=tt; rail.appendChild(b);
      b.onclick=()=>{ if(k==="up") inp.click(); else if(k==="mine") ctx.go("mine"); else { const c=ctrPos(), j=NG.nodes.length%5*24; addAt(k,c.x+j,c.y+j); } }; });
    inp.onchange=()=>{ const f=inp.files[0]; if(!f) return; const fr=new FileReader(); fr.onload=()=>{ addNode(fr.result,f.name); }; fr.readAsDataURL(f); inp.value=""; };
  }
  const addAt=(k,x,y)=>{ ngAdd(k,x-((k==="image"||k==="video")?360:115),y-((k==="image"||k==="video")?240:30)); ngDraw(); ngSave(); };

  /* 右键菜单建节点（右键单击触发；右键长按拖动则平移画布，不弹菜单） */
  function buildCtxMenu(){
    const m=$("ctxMenu"); if(!m) return;
    const wrap=canvasEl.parentElement;

    ctxShowMenu=(cx,cy,tgt)=>{
      if(tgt&&tgt.closest&&tgt.closest(".node,.fnode")) return;   // 节点上右键不弹建节点菜单
      const pos=screenToWorld(cx,cy);
      const r=wrap.getBoundingClientRect();
      m.style.left=(cx-r.left)+"px"; m.style.top=(cy-r.top)+"px";
      m.dataset.wx=pos.x; m.dataset.wy=pos.y;
      m.classList.add("on");
    };

    /* 彻底禁用浏览器原生右键菜单（避免与右键拖动冲突） */
    canvasEl.addEventListener("contextmenu",e=>e.preventDefault());

    addEventListener("pointerdown",e=>{ if(!e.target.closest("#ctxMenu")) m.classList.remove("on"); },true);
    m.querySelectorAll("button[data-c]").forEach(b=>b.onclick=()=>{
      m.classList.remove("on");
      addAt(b.dataset.c, parseFloat(m.dataset.wx)||0, parseFloat(m.dataset.wy)||0);
      toast("已创建 "+NT[b.dataset.c].t+" 节点");
    });
  }

  /* 节点右键菜单：复制 / 设为参考 / 删除（同时支持流程节点 .fnode 与作品节点 .node） */
  function buildNodeMenu(){
    const m=$("nodeMenu"); if(!m) return;
    m.querySelectorAll("button[data-a]").forEach(b=>b.onclick=()=>{
      const el=m._el; hideNodeMenu(); if(!el) return;
      const a=b.dataset.a;
      if(a==="del") nodeDelete(el);
      else if(a==="dup") nodeDup(el);
      else if(a==="ref") nodeSetRef(el);
    });
    addEventListener("pointerdown",e=>{ if(!e.target.closest("#nodeMenu")) hideNodeMenu(); },true);
  }
  function showNodeMenu(el,cx,cy){
    const m=$("nodeMenu"); if(!m) return;
    const cm=$("ctxMenu"); if(cm) cm.classList.remove("on");   // 关掉建节点菜单，避免重叠
    m._el=el;
    const r=canvasEl.parentElement.getBoundingClientRect();
    m.style.left=(cx-r.left)+"px"; m.style.top=(cy-r.top)+"px";
    m.classList.add("on");
  }
  function hideNodeMenu(){ const m=$("nodeMenu"); if(m) m.classList.remove("on"); }
  function nodeDelete(el){
    if(el.classList.contains("fnode")){
      const n=NG.nodes.find(m=>m.el===el); if(!n) return;
      NG.nodes=NG.nodes.filter(m=>m!==n); NG.edges=NG.edges.filter(x=>x.from!==n&&x.to!==n);
      el.remove(); ngDraw(); ngSave(); try{ ctx.onHud&&ctx.onHud(); }catch(_){}
    } else { ctx.onNodeDelete(el); }
  }
  function nodeDup(el){
    if(el.classList.contains("fnode")){
      const n=NG.nodes.find(m=>m.el===el); if(!n) return;
      ngAdd(n.type, n.x+44/cv.scale, n.y+44/cv.scale, n.ta?n.ta.value:null, n.p?JSON.parse(JSON.stringify(n.p)):null);
      toast("已复制 "+NT[n.type].t+" 节点");
    } else if(el.classList.contains("node-video")){
      const v=el.querySelector("video"), cap=el.querySelector(".cap");
      addVideoNode({url:v.src, thumbnail:v.poster}, cap?cap.textContent:"");
      toast("已复制视频节点");
    } else {
      const img=el.querySelector("img"), cap=el.querySelector(".cap");
      const x=parseFloat(el.style.left)||0, y=parseFloat(el.style.top)||0;
      addNode(img?img.src:"", cap?cap.textContent:"", null, {x:x+44, y:y+44});
      toast("已复制节点");
    }
  }
  function nodeSetRef(el){
    if(el.classList.contains("fnode")){
      const n=NG.nodes.find(m=>m.el===el); if(!n) return;
      if(n.type==="image" && n.out){ bus.emit("canvas:set-ref", n.out); toast("已把出图节点结果设为参考"); }
      else if(n.type==="video" && n.out && n.out.url){ bus.emit("canvas:set-ref", n.out.url); toast("已把视频节点设为参考"); }
      else toast("该节点暂无可设为参考的内容", true);
    } else if(el.classList.contains("node-video")){
      const v=el.querySelector("video"); bus.emit("canvas:set-ref", v.poster||v.src); toast("已设为参考");
    } else {
      const img=el.querySelector("img"); bus.emit("canvas:set-ref", img?img.src:""); toast("已设为参考图，下一次生成将参考它");
    }
  }
  /* 空态快捷创建（Seko 式技能卡片） */
  function buildQuickCreate(){
    document.querySelectorAll("#cvEmpty .se-card").forEach(b=>{
      b.onclick=()=>{
        /* 「更多 Skill」→ 打开视觉工坊 */
        if(b.classList.contains("more")){
          document.querySelectorAll(".mode-tab").forEach(t=>{ if(t.dataset.mode==="visual") t.click(); });
          return;
        }
        const q=b.dataset.q;
        /* director → 切到导演台模式 */
        if(q==="director"){
          document.querySelectorAll(".mode-tab").forEach(t=>{ if(t.dataset.mode==="director") t.click(); });
          toast("已切换到导演台");
          return;
        }
        if(!NT[q]){ toast("该节点类型暂不可用",true); return; }
        const c=ctrPos(), j=NG.nodes.length%5*24;
        addAt(q,c.x-160+j,c.y-60+j);
        toast("已创建 "+NT[q].t+" 节点");
      };
    });
  }

  function buildDblMenu(){
    const wrap=canvasEl.parentElement;
    const m=document.createElement("div"); m.id="dblMenu"; wrap.appendChild(m); let pos=null;
    Object.keys(NT).forEach(k=>{ const b=document.createElement("button"); b.textContent="+ "+NT[k].t; b.dataset.c=k; b.onclick=()=>{ addAt(k,pos.x,pos.y); m.style.display="none"; }; m.appendChild(b); });
    canvasEl.addEventListener("dblclick",e=>{ if(e.target.closest(".node,.fnode,.fdock")) return; const r=wrap.getBoundingClientRect(); pos=screenToWorld(e.clientX,e.clientY); m.style.left=(e.clientX-r.left)+"px"; m.style.top=(e.clientY-r.top)+"px"; m.style.display="flex"; });
    addEventListener("pointerdown",e=>{ if(!e.target.closest("#dblMenu")) m.style.display="none"; });
  }

  function buildRunbar(){
    const wrap=canvasEl.parentElement;
    const mkEl=(tag,id,html)=>{ const e=document.createElement(tag); e.id=id; if(html) e.innerHTML=html; wrap.appendChild(e); return e; };
    const bar=mkEl("div","runbar","");
    const addBtn=(id,txt,fn)=>{ const b=document.createElement("button"); b.id=id; b.textContent=txt; b.onclick=fn; bar.appendChild(b); return b; };
    const run=addBtn("ngRun","▶ 运行节点图",()=>ngRun());
    const stop=addBtn("ngStop","■ 停止",()=>{ TaskQueue.cancelAll(); }); stop.disabled=true;
    addBtn("ngDemo","示例",demoGraph);
    addBtn("ngClear","清空",()=>{ NG.nodes.forEach(n=>{n.el.remove();if(n.dock)n.dock.remove();}); NG.nodes=[]; NG.edges=[]; ngDraw(); ngSave(); });
    addBtn("presetBtn","预设教程",openPresetMenu);
    bus.on("graph:state",s=>{ run.disabled=s.running; stop.disabled=!s.running; });
  }
  function demoGraph(){ ctrPos(); resetView();
    const a=ngAdd("text",-420,-80,"一只在雨夜霓虹街头喝茶的熊猫"), b=ngAdd("llm",-120,-100), c=ngAdd("image",200,-100); NG.edges.push({from:a,to:b},{from:b,to:c}); ngDraw(); ngSave(); }
  function openPresetMenu(e){
    let m=$("presetMenu");
    if(!m){ m=document.createElement("div"); m.id="presetMenu";
      Object.keys(PRESET).forEach(k=>{ const x=document.createElement("button"); x.textContent=k; x.onclick=()=>{ m.style.display="none"; presetLoad(k); }; m.appendChild(x); });
      document.body.appendChild(m); }
    if(e) e.stopPropagation();
    if(m.style.display==="flex"){ m.style.display="none"; return; }
    m.style.display="flex"; m.style.position="fixed";
    const a=$("presetBtn").getBoundingClientRect();
    m.style.left=(a.left+a.width/2)+"px"; m.style.transform="translateX(-50%)";
    m.style.top=Math.max(112,Math.min(a.bottom+8,innerHeight-m.offsetHeight-12))+"px";
  }
  addEventListener("pointerdown",e=>{ const m=$("presetMenu"); if(m&&!e.target.closest("#presetMenu,#presetBtn")) m.style.display="none"; });

  function currentProject(){ return projectData&&projectData.projects.find(x=>x.id===projectData.currentId)||null; }
  function persistProjects(){
    if(!projectData) return;
    try{ projectData.version=1; projectData.projects=projectData.projects.slice(-24); store.set("zy_canvas_projects",JSON.stringify(projectData)); }
    catch(e){ toast("项目保存失败：本机存储空间可能已满",true); }
  }
  function flushProjectState(){ clearTimeout(NG.histTimer); const state=graphJSON(); if(NG.hist[NG.histIdx]!==state){NG.hist=NG.hist.slice(0,NG.histIdx+1);NG.hist.push(state);if(NG.hist.length>60)NG.hist.shift();NG.histIdx=NG.hist.length-1;} saveProjectGraph(state);saveProjectHistory();saveProjectViewport();syncHistoryButtons(); }
  function saveProjectGraph(raw){ const p=currentProject(); if(!p) return; p.graph=raw; p.updatedAt=Date.now(); persistProjects(); }
  function saveProjectHistory(){ const p=currentProject(); if(!p) return; p.history=NG.hist.slice(-30); p.updatedAt=Date.now(); persistProjects(); }
  function saveProjectViewport(){ const p=currentProject(); if(!p||!cv) return; p.viewport={scale:cv.scale,tx:cv.tx,ty:cv.ty}; persistProjects(); }
  function loadProjectStore(){
    try{ projectData=JSON.parse(store.get("zy_canvas_projects")||"null"); }catch(_){ projectData=null; }
    if(!projectData||!Array.isArray(projectData.projects)){ const raw=store.get("zy_graph"); projectData={version:1,currentId:"p_"+Date.now().toString(36),folders:[],projects:[{id:"p_"+Date.now().toString(36),name:"无标题项目",folderId:null,graph:raw||null,viewport:null,history:[],updatedAt:Date.now()}]}; projectData.currentId=projectData.projects[0].id; persistProjects(); }
    projectData.folders=Array.isArray(projectData.folders)?projectData.folders:[];
    projectData.projects=projectData.projects.filter(p=>p&&p.id).slice(-24);
    if(!currentProject()) projectData.currentId=projectData.projects[0]?.id||null;
    if(!projectData.projects.length) createProject("无标题项目",null,store.get("zy_graph")||null);
  }
  function createProject(name,folderId,graph){
    if(!projectData) projectData={version:1,currentId:null,folders:[],projects:[]};
    if(projectData.projects.length>=24){ toast("最多保存 24 个画布项目，请先删除旧项目",true); return null; }
    const id="p_"+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    const p={id,name:String(name||"未命名项目").trim().slice(0,48)||"未命名项目",folderId:folderId||null,graph:graph||JSON.stringify({n:[],e:[]}),viewport:{scale:1,tx:0,ty:0},history:[graph||JSON.stringify({n:[],e:[]})],updatedAt:Date.now()};
    projectData.projects.push(p); projectData.currentId=id; persistProjects(); return p;
  }
  function projectName(p){ const n=$("cvProj"); if(n&&n.firstElementChild) n.firstElementChild.textContent=p?p.name:"无标题项目"; }
  function switchProject(id){
    const target=projectData.projects.find(p=>p.id===id); if(!target||target.id===projectData.currentId) return;
    flushProjectState();
    projectData.currentId=id; NG.nodes.forEach(n=>{n.el.remove();if(n.dock)n.dock.remove();}); NG.nodes=[]; NG.edges=[]; NG.histTimer&&clearTimeout(NG.histTimer);
    try{ loadGraphJSON(target.graph||JSON.stringify({n:[],e:[]})); }catch(e){ toast("项目数据损坏，已打开空白画布",true); loadGraphJSON(JSON.stringify({n:[],e:[]})); }
    cv=Object.assign({scale:1,tx:0,ty:0},target.viewport||{}); NG.hist=Array.isArray(target.history)&&target.history.length?target.history.slice(-60):[graphJSON()]; NG.histIdx=NG.hist.length-1;
    store.set("zy_graph",graphJSON()); projectName(target); applyTransform(); ngDraw(); syncHistoryButtons(); if(ctx&&ctx.onHud) ctx.onHud(); persistProjects(); renderProjectMenu();
  }
  function buildProjectMenu(){
    const trigger=$("cvProj"), top=document.querySelector("#view-canvas .cv-topbar"); if(!trigger||!top) return;
    projectMenu=document.createElement("div"); projectMenu.id="cvProjectMenu"; projectMenu.className="cv-project-menu"; projectMenu.setAttribute("role","dialog");
    projectMenu.innerHTML='<div class="cvpm-head">画布项目</div><div class="cvpm-actions"><button type="button" data-act="new">＋ 新建项目</button><button type="button" data-act="folder">＋ 新建文件夹</button></div><div class="cvpm-list"></div><div class="cvpm-foot">项目、节点图、撤销记录与视口保存在本机</div>';
    top.appendChild(projectMenu); trigger.onclick=e=>{ e.stopPropagation(); const on=projectMenu.classList.toggle("on"); trigger.setAttribute("aria-expanded",String(on)); if(on) renderProjectMenu(); };
    projectMenu.addEventListener("click",e=>{ e.stopPropagation(); const b=e.target.closest("button[data-act]"); if(!b)return; const act=b.dataset.act;
      if(act==="new"){ const name=prompt("新项目名称","未命名项目"); if(name===null)return; flushProjectState(); const p=createProject(name,null,JSON.stringify({n:[],e:[]})); if(p){ NG.nodes.forEach(n=>{n.el.remove();if(n.dock)n.dock.remove();});NG.nodes=[];NG.edges=[];NG.hist=[p.graph];NG.histIdx=0;cv={scale:1,tx:0,ty:0};projectName(p);applyTransform();ngDraw();syncHistoryButtons();renderProjectMenu(); } }
      if(act==="folder"){ const name=prompt("文件夹名称","新建文件夹"); if(name===null)return; const clean=name.trim().slice(0,40); if(!clean)return; if(projectData.folders.length>=12){toast("最多创建 12 个文件夹",true);return;} const f={id:"f_"+Date.now().toString(36),name:clean};projectData.folders.push(f);persistProjects();renderProjectMenu(); }
      if(act==="open") switchProject(b.dataset.id);
      if(act==="rename"){ const p=projectData.projects.find(x=>x.id===b.dataset.id); if(!p)return; const name=prompt("项目名称",p.name);if(name===null)return;p.name=name.trim().slice(0,48)||p.name;persistProjects();projectName(currentProject());renderProjectMenu(); }
      if(act==="duplicate"){ const p=projectData.projects.find(x=>x.id===b.dataset.id);if(!p)return;const previousId=projectData.currentId;flushProjectState();const copy=createProject(p.name+" 副本",p.folderId,p.graph);if(copy){copy.viewport=JSON.parse(JSON.stringify(p.viewport||{scale:1,tx:0,ty:0}));copy.history=(p.history||[p.graph]).slice(-30);projectData.currentId=previousId;persistProjects();switchProject(copy.id);renderProjectMenu();} }
      if(act==="delete"){ const p=projectData.projects.find(x=>x.id===b.dataset.id);if(!p)return;if(projectData.projects.length<2){toast("至少保留一个画布项目",true);return;}if(!confirm("删除项目「"+p.name+"」？此操作不可撤销。"))return;projectData.projects=projectData.projects.filter(x=>x.id!==p.id);if(projectData.currentId===p.id){projectData.currentId=projectData.projects[0].id;const t=projectData.projects[0];loadGraphJSON(t.graph||JSON.stringify({n:[],e:[]}));cv=Object.assign({scale:1,tx:0,ty:0},t.viewport||{});NG.hist=t.history||[graphJSON()];NG.histIdx=NG.hist.length-1;projectName(t);applyTransform();syncHistoryButtons();}persistProjects();renderProjectMenu(); }
    });
    projectMenu.addEventListener("change",e=>{ if(e.target.matches("select[data-folder]")){const p=projectData.projects.find(x=>x.id===e.target.dataset.folder);if(p){p.folderId=e.target.value||null;persistProjects();renderProjectMenu();}} });
    document.addEventListener("pointerdown",e=>{if(!projectMenu.classList.contains("on")||e.target.closest("#cvProjectMenu,#cvProj"))return;projectMenu.classList.remove("on");trigger.setAttribute("aria-expanded","false");});
    renderProjectMenu();
  }
  function renderProjectMenu(){
    if(!projectMenu||!projectData)return; const list=projectMenu.querySelector(".cvpm-list");list.textContent="";
    const folders=[{id:"__root",name:"未分类"},...projectData.folders];
    folders.forEach(f=>{const ps=projectData.projects.filter(p=>(p.folderId||"__root")===f.id);if(!ps.length&&f.id!=="__root")return;const h=document.createElement("div");h.className="cvpm-group";h.textContent=f.name;list.appendChild(h);
      ps.forEach(p=>{const row=document.createElement("div");row.className="cvpm-row"+(p.id===projectData.currentId?" active":"");const open=document.createElement("button");open.type="button";open.className="cvpm-open";open.dataset.act="open";open.dataset.id=p.id;open.textContent=p.name;const small=document.createElement("small");let count=0;try{count=(JSON.parse(p.graph||'{"n":[]}').n||[]).length;}catch(_){}small.textContent=count+" 个节点 · "+new Date(p.updatedAt||Date.now()).toLocaleDateString();open.appendChild(small);row.appendChild(open);
        const sel=document.createElement("select");sel.dataset.folder=p.id;sel.title="移动到文件夹";sel.setAttribute("aria-label","移动项目到文件夹");[...folders].forEach(x=>{const o=document.createElement("option");o.value=x.id==="__root"?"":x.id;o.textContent=x.name;o.selected=(p.folderId||"")===o.value;sel.appendChild(o);});row.appendChild(sel);
        [["rename","改名"],["duplicate","复制"],["delete","删除"]].forEach(([act,label])=>{const b=document.createElement("button");b.type="button";b.dataset.act=act;b.dataset.id=p.id;b.textContent=label;row.appendChild(b);});list.appendChild(row);});
    });
    projectName(currentProject());
  }

  function restoreGraph(){
    loadProjectStore(); const p=currentProject();
    try{ const raw=p&&p.graph || store.get("zy_graph"); if(raw) loadGraphJSON(raw); }catch(e){ console.warn("节点自动保存记录无法读取",e); }
    if(p&&p.viewport&&Number.isFinite(+p.viewport.scale)){ cv.scale=Math.max(.2,Math.min(3,+p.viewport.scale)); cv.tx=+p.viewport.tx||0; cv.ty=+p.viewport.ty||0; applyTransform(); }
    NG.hist=p&&Array.isArray(p.history)&&p.history.length?p.history.slice(-60):[graphJSON()]; const currentState=graphJSON(); if(NG.hist[NG.hist.length-1]!==currentState) NG.hist.push(currentState); NG.histIdx=NG.hist.length-1; syncHistoryButtons();
    if(!p){ createProject("无标题项目",null,graphJSON()); }
    buildProjectMenu();
  }

  /* Agent 对话（AI 编排） */
  function buildAgent(){
    const wrap=canvasEl.parentElement;
    const mkEl=(tag,id,html)=>{ const e=document.createElement(tag); e.id=id; if(html) e.innerHTML=html; wrap.appendChild(e); return e; };
    const SKILLS={"/创作分镜":"你是分镜导演。把用户的故事或场景拆成镜头列表（景别、运镜、画面、台词、时长），并为每个镜头给出可直接生图的中文提示词。",
      "/剧本开发":"你是短剧编剧。根据用户的想法产出人物小传、三幕结构和分场大纲，节奏紧凑，每场有冲突和钩子。",
      "/视频反解":"你是视频拉片分析师。根据用户对视频的描述，反推其镜头语言、节奏、转场和可复用的生成提示词。",
      "/全流程广告片导演":"你是广告片导演。从洞察、创意、脚本、分镜到成片提示词，给出完整的广告片制作方案。",
      "/剧情短片":"你是短片导演。把用户的故事压缩成3到5分钟的短片方案，包含分镜与画面提示词。"};
    const SYS="你是智影画布的创作 Agent，用简洁的中文回答。当用户希望在画布上搭建工作流时，请在回答末尾附一个 ```graph 代码块，内容是 JSON：{\"nodes\":[{\"id\":\"a\",\"type\":\"text|llm|image|video\",\"text\":\"节点文本\"}],\"edges\":[[\"a\",\"b\"]]}。type 只能取这四种；image 和 video 节点从上游文本取提示词，不要写 text；不要编造其他字段。";
    let hist=[], ac=null;

    const pill=mkEl("button","agPill","与 AI 对话");
    const P=mkEl("div","agPanel",'<div class="ag-h"><b>Agent 对话</b><button id="agNew">新会话</button><button id="agX">收起</button></div><div id="agMsgs"></div><div class="ag-f"><textarea id="agIn" rows="3" placeholder="输入想法或剧本，输入 / 使用技能；Enter 发送，Shift+Enter 换行"></textarea><div class="ag-r"><label><input type="checkbox" id="agCtx" checked> 引用画布</label><input type="text" id="agModel" list="agModels" title="对话模型"><datalist id="agModels"><option value="glm-5.3-flash"></option></datalist><button id="agSend">发送</button></div></div>');
    const M=$("agMsgs"), I=$("agIn");
    $("agModel").value=ctx.getLLM()||""; $("agModel").onchange=()=>{ ctx.setLLM($("agModel").value.trim()||ctx.getLLM()); };
    const empty=()=>{ M.innerHTML='<div class="ag-empty"><h4>探索更多专业创作模式</h4><div class="ag-chips"></div></div>'; Object.keys(SKILLS).forEach(k=>{ const b=document.createElement("button"); b.textContent=k; b.onclick=()=>{ I.value=k+" "; I.focus(); }; M.querySelector(".ag-chips").appendChild(b); }); }; empty();
    const add=(r,t)=>{ const e=M.querySelector(".ag-empty"); if(e) e.remove(); const d=document.createElement("div"); d.className="ag-m "+(r==="u"?"ag-u":"ag-a"); d.textContent=t; M.appendChild(d); M.scrollTop=M.scrollHeight; return d; };
    const open=v=>{ P.classList.toggle("on",v); pill.style.display=v?"none":"block"; }; pill.onclick=()=>open(true); $("agX").onclick=()=>open(false);
    $("agNew").onclick=()=>{ hist=[]; empty(); };
    const gctx=()=>NG.nodes.slice(0,20).map((n,i)=>{const base="["+n.type+"#"+(i+1)+"] "+String(n.ta?n.ta.value:(typeof n.out==="string"?n.out:"" )).slice(0,160),d=n.p&&n.p.director;return base+(d?"\n导演台姿势："+(d.poseText||"")+(d.actionName?"；行为："+d.actionName:"")+"；关键帧："+((d.actionFrames||[]).length):"");}).join("\n");
    async function send(){ if(ac){ ac.abort(); return; } let q=I.value.trim(); if(!q||!(ctx.agentAvailable?ctx.agentAvailable():ctx.requireLogin())) return;
      const m=q.match(/^(\/\S+)\s*/), sk=m&&SKILLS[m[1]]?m[1]:""; if(sk) q=q.slice(m[0].length)||sk; I.value=""; add("u",(sk?sk+" ":"")+q);
      const sys=SYS+(sk?"\n当前技能："+SKILLS[sk]:"")+($("agCtx").checked&&NG.nodes.length?"\n画布现状：\n"+gctx():""), h=hist.slice(-6).map(x=>(x.r==="u"?"用户：":"助手：")+x.t).join("\n");
      const out=add("a","思考中…"); ac=new AbortController(); $("agSend").textContent="停止";
      try{ const t=await ctx.agentCall(sys,(h?h+"\n":"")+"用户："+q,ac.signal,$("agModel").value.trim()); hist.push({r:"u",t:q},{r:"a",t}); out.textContent=t.replace(/```graph[\s\S]*?```/,"").trim()||"已生成节点图方案";
        const g=t.match(/```graph\s*([\s\S]*?)```/); if(g){ let j=null; try{ j=JSON.parse(g[1]); }catch(e){} if(j){ const b=document.createElement("button"); b.textContent="应用到画布"; b.style.marginTop="8px"; b.style.display="block"; b.onclick=()=>applyGraph(j); out.appendChild(b); } } }
      catch(e){ out.textContent=e&&e.name==="AbortError"?"已停止":"出错："+((e&&e.message)||e); }
      finally{ ac=null; $("agSend").textContent="发送"; M.scrollTop=M.scrollHeight; } }
    $("agSend").onclick=send; I.onkeydown=e=>{ if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){ e.preventDefault(); send(); } };
    I.onpointerdown=I.onwheel=e=>e.stopPropagation(); P.addEventListener("wheel",e=>e.stopPropagation()); P.addEventListener("pointerdown",e=>e.stopPropagation());
  }

  /* 导出当前画布为 PNG（把 #world 内所有节点按世界坐标绘制到离屏画布） */
  function exportPNG(){
    const ns=[...world.querySelectorAll(":scope > .node")];
    if(!ns.length){ toast("画布还是空的，先创建一些节点",true); return; }
    let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9;
    ns.forEach(el=>{ const l=parseFloat(el.style.left)||0, t=parseFloat(el.style.top)||0; const w=el.offsetWidth||240, h=el.offsetHeight||240;
      x1=Math.min(x1,l); y1=Math.min(y1,t); x2=Math.max(x2,l+w); y2=Math.max(y2,t+h); });
    const pad=60, W=Math.ceil(x2-x1+pad*2), H=Math.ceil(y2-y1+pad*2);
    const c=document.createElement("canvas"); c.width=W*2; c.height=H*2;
    const g=c.getContext("2d"); g.scale(2,2); g.translate(-x1+pad, -y1+pad);
    g.fillStyle=getComputedStyle(document.querySelector("#view-canvas .cv-wrap")||document.body).backgroundColor||"#0a0a0d"; g.fillRect(x1-pad,y1-pad,W,H);
    const drawEl=async el=>{ if(!el||el.nodeType!==1) return;
      try{ const html=new XMLSerializer().serializeToString(el); const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+el.offsetWidth+'" height="'+el.offsetHeight+'"><foreignObject width="100%" height="100%">'+html.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+'</foreignObject></svg>';
        const url="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg); const img=new Image();
        await new Promise((res,rej)=>{ img.onload=res; img.onerror=rej; img.src=url; });
        g.drawImage(img, parseFloat(el.style.left)||0, parseFloat(el.style.top)||0, el.offsetWidth, el.offsetHeight);
      }catch(e){} };
    const jobs=ns.map(drawEl);
    Promise.all(jobs).then(()=>{ const a=document.createElement("a"); a.download="zhiying-canvas-"+(currentProject()?currentProject().name:"export")+".png"; a.href=c.toDataURL("image/png"); a.click(); toast("已导出画布 PNG（"+W+"×"+H+"）"); }).catch(()=>toast("导出失败",true));
  }

  /* ---------- ComfyUI 工作流导入（A 可视化还原 + B 语义映射到画布原生节点） ---------- */
  function comfyWidgetText(node){
    const wv=node.widgets_values_named||{}, w=node.widgets_values||[];
    if(wv.text!=null) return String(wv.text);
    if(wv.value!=null) return String(wv.value);
    if(typeof w[0]==="string") return w[0];
    return "";
  }
  function comfySummary(node){
    const p=node.properties||{}, wv=node.widgets_values_named||{};
    const picks=[];
    ["unet_name","clip_name","vae_name","preset","aspect_ratio","megapixels","steps","cfg","sampler_name","scheduler","seed","denoise","filename_prefix","image","switch"].forEach(k=>{ if(wv[k]!=null) picks.push(esc(k)+"="+esc(JSON.stringify(wv[k]))); });
    if(wv.text!=null) picks.push("text="+(String(wv.text).slice(0,48)+(String(wv.text).length>48?"…":"")));
    const head=p["Node name for S&R"]?("【"+esc(p["Node name for S&R"])+"】"):"";
    return (head+(picks.length?picks.join(" · "):"自定义节点"));
  }
  function importComfy(text){
    let wf; try{ wf=JSON.parse(text); }catch(e){ toast("JSON 解析失败："+e.message,true); return; }
    const nodes=wf&&wf.nodes, links=wf&&wf.links;
    if(!Array.isArray(nodes)||!Array.isArray(links)){ toast("不是有效的 ComfyUI 工作流（缺少 nodes/links 字段）",true); return; }
    const idToNode={}; nodes.forEach(n=>{ if(n&&n.id!=null) idToNode[n.id]=n; });
    ctx.go("canvas");
    try{ const prev=store.get("zy_graph"); if(prev&&NG.nodes.length) store.set("zy_graph_prev",prev); }catch(e){}
    NG.nodes.forEach(n=>{ n.el.remove(); if(n.dock) n.dock.remove(); }); NG.nodes=[]; NG.edges=[];
    const VALID_RATIOS=["1:1","3:4","4:3","16:9","9:16"];
    const xs=nodes.map(n=>n.pos&&n.pos[0]||0), ys=nodes.map(n=>n.pos&&n.pos[1]||0);
    const minX=Math.min.apply(null,xs), minY=Math.min.apply(null,ys), maxX=Math.max.apply(null,xs), maxY=Math.max.apply(null,ys);
    const bw=Math.max(200,maxX-minX), bh=Math.max(200,maxY-minY), c=ctrPos();
    const sc=Math.min(1, 1300/bw, 820/bh), offX=c.x-((minX+maxX)/2)*sc, offY=c.y-((minY+maxY)/2)*sc;
    const map={}; let imageNode=null;
    nodes.forEach(n=>{
      let x=(n.pos[0]-minX)*sc+offX, y=(n.pos[1]-minY)*sc+offY, cn=map[n.id];
      if(n.type==="KSampler"){ cn=ngAdd("image",x,y,null,null); imageNode=cn; }
      else if(n.type==="CLIPTextEncode"){ cn=ngAdd("text",x,y,comfyWidgetText(n).slice(0,800),null); }
      else { cn=ngAdd("comfy",x,y,null,null);
        const fn=cn.el.querySelector(".fnote"); if(fn) fn.innerHTML='<b style="color:#cfd3dc">'+esc(n.type)+'</b><br><span style="color:#8a8f9a;font-size:11px;line-height:1.45">'+comfySummary(n)+'</span>';
        const ru=cn.el.querySelector(".frun"); if(ru) ru.title="只读参考节点（不可执行）"; }
      map[n.id]=cn;
    });
    if(imageNode){
      imageNode.p=imageNode.p||{};
      const ks=nodes.find(n=>n.type==="KSampler"), wv=ks&&ks.widgets_values_named||{};
      if(wv.steps!=null) imageNode.p.steps=Number(wv.steps);
      if(wv.cfg!=null) imageNode.p.cfg=Number(wv.cfg);
      if(wv.sampler_name) imageNode.p.sampler=String(wv.sampler_name);
      if(wv.scheduler) imageNode.p.scheduler=String(wv.scheduler);
      if(wv.seed!=null) imageNode.p.seed=Number(wv.seed);
      if(wv.denoise!=null) imageNode.p.denoise=Number(wv.denoise);
      let posSlot=-1, negSlot=-1; (ks.inputs||[]).forEach((inp,i)=>{ if(inp.name==="positive") posSlot=i; if(inp.name==="negative") negSlot=i; });
      if(posSlot>=0){ const L=links.find(l=>l[0]===ks.inputs[posSlot].link); if(L){ const s=idToNode[L[1]]; if(s&&s.type==="CLIPTextEncode") imageNode.p.prompt=comfyWidgetText(s).slice(0,1200); } }
      if(negSlot>=0){ const L=links.find(l=>l[0]===ks.inputs[negSlot].link); if(L){ const s=idToNode[L[1]]; if(s&&s.type==="CLIPTextEncode") imageNode.p.negative=comfyWidgetText(s).slice(0,2000); } }
      const res=nodes.find(n=>n.type==="ResolutionSelector");
      if(res){ const ar=String((res.widgets_values_named&&res.widgets_values_named.aspect_ratio)||"").split(/\s|\(/)[0]; if(VALID_RATIOS.indexOf(ar)>=0){ imageNode.p.ratio=ar; const sel=imageNode.dock&&imageNode.dock.querySelector('[data-k="ratio"]'); if(sel) sel.value=ar; } }
      /* 同步出图节点 dock：import 写入的 p.* 需在已生成的表单里回填，否则打开面板时字段为空 */
      if(imageNode.dock){
        const d=imageNode.dock, pp=imageNode.p;
        d.querySelectorAll("[data-k]").forEach(x=>{ const k=x.dataset.k, v=pp[k]; if(x.tagName==="TEXTAREA") x.value=v||""; else if(x.tagName==="SELECT"){ if(v!=null) x.value=String(v); } else x.value=v!=null?v:""; });
        const pta=d.querySelector("textarea"); if(pta){ pta.value=pp.prompt||""; const c=d.querySelector(".fd-count"); if(c) c.textContent=(pp.prompt||"").length+" / 2000"; }
      }
    }
    links.forEach(l=>{
      const from=map[l[1]], to=map[l[3]]; if(!from||!to||from===to) return;
      const tl=idToNode[l[3]];
      if(tl&&tl.type==="KSampler"){ const negSlot=(tl.inputs||[]).findIndex(i=>i.name==="negative"); if(l[4]===negSlot) return; }
      if(!NG.edges.some(e=>e.from===from&&e.to===to)) NG.edges.push({from,to});
    });
    ngDraw(); ngSave();
    /* 自动适配视口：把导入的节点图居中并缩放到可见范围（节点系统使用 .fnode，而非通用 .node） */
    (function(){ const ns=Array.prototype.slice.call(world.querySelectorAll(".fnode")); if(!ns.length) return; let x1=1e9,y1=1e9,x2=-1e9,y2=-1e9; ns.forEach(n=>{ const l=parseFloat(n.style.left)||0,t=parseFloat(n.style.top)||0,w=n.offsetWidth||240,h=n.offsetHeight||200; if(l<x1)x1=l; if(t<y1)y1=t; if(l+w>x2)x2=l+w; if(t+h>y2)y2=t+h; }); if(x2<=x1||y2<=y1) return; const r=canvasEl.getBoundingClientRect(), pad=70; const s=Math.max(.2,Math.min((r.width-pad*2)/(x2-x1),(r.height-pad*2)/(y2-y1),1.4)); cv.scale=s; cv.tx=(r.width-(x2-x1)*s)/2-x1*s; cv.ty=(r.height-(y2-y1)*s)/2-y1*s; applyTransform(); })();
    const cnt={text:0,image:0,comfy:0}; NG.nodes.forEach(n=>cnt[n.type]++);
    toast("已导入 ComfyUI 工作流："+cnt.text+" 提示词 · "+cnt.image+" 出图 · "+cnt.comfy+" 参考节点（模型/解码需在 ComfyUI 后端配置）");
  }

  return { getProjectContext:()=>{if(!projectData)loadProjectStore();const p=currentProject();return p?{id:p.id,name:p.name}:null;},activateProject:id=>{if(!projectData)loadProjectStore();if(!projectData.projects.some(p=>p.id===id))throw Error('原画布项目已不存在，请先选择新的交付目标');switchProject(id);},init, addNode, addVideoNode, removeNode, fitView, restoreViewport, applyTransform, resetView, screenToWorld, applyGraph, addDramaBatch, runNodes:ngRun, getSelectedNode:()=>NG.nodes.find(n=>n.el.classList.contains("sel"))||null, applyDirectorData, selectNode,
    exportPNG, importComfy,
    undo:()=>moveHistory(-1), redo:()=>moveHistory(1),
    createDirectorWorkflow, setReference, getNodes:()=>NG.nodes, getEdges:()=>NG.edges, NT, registerNodeType, PRESET };
})();
/* ============ 4.8 短剧工作室：本机项目 / 场次拆分 / 镜头提示词 ============ */
const DramaStudio=(()=>{
  const empty=()=>({schemaVersion:2,projectId:"",title:"",genre:"都市情感",episode:1,ratio:"9:16",idea:"",characters:"",script:"",scenes:[],selected:"",batchSelection:[],assets:{characters:[],locations:[],props:[]},assetLibrary:[],musicPrompt:"",review:null});
  let state=empty(),ready=false,saveTimer=0;
  const $=id=>document.getElementById(id);
  const makeId=()=>"a"+(crypto.randomUUID?crypto.randomUUID().replace(/-/g,""):Date.now().toString(36)+Math.random().toString(36).slice(2));
  function normalizeProject(){
    state.schemaVersion=2;state.projectId=state.projectId||("drama-"+(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)));
    state.scenes=(state.scenes||[]).filter(Boolean).map((s,i)=>Object.assign({id:"legacy-"+i,episode:1,index:i+1,title:"镜头 "+(i+1),body:"",shot:"中景",move:"固定机位",seconds:"8",status:"待生成",assetIds:[],assetVersions:{},continuityStatus:"一致"},s,{assetIds:Array.isArray(s.assetIds)?s.assetIds:[],assetVersions:s.assetVersions||{}}));
    if(!Array.isArray(state.assetLibrary))state.assetLibrary=[];
    const legacy=state.assets||empty().assets,groups=[["角色",legacy.characters||[]],["场景",legacy.locations||[]],["道具",legacy.props||[]]];
    groups.forEach(([type,names])=>names.forEach(name=>{if(!state.assetLibrary.some(a=>a.type===type&&a.name===name))state.assetLibrary.push({id:makeId(),type,name:String(name),description:"",referenceUrl:"",version:1,status:"待确认",appearances:[]});}));
    const textFor=s=>s.title+" "+s.body;
    state.assetLibrary.forEach(a=>{a.appearances=state.scenes.filter(s=>a.name.length>1&&textFor(s).includes(a.name)).map(s=>s.id);});
    state.scenes.forEach(s=>{s.assetIds=s.assetIds.filter(id=>state.assetLibrary.some(a=>a.id===id));if(!s.assetIds.length)s.assetIds=state.assetLibrary.filter(a=>a.name.length>1&&textFor(s).includes(a.name)).map(a=>a.id);});
  }
  const stripFence=s=>String(s||"").trim().replace(/^```(?:\w+)?\s*/i,"").replace(/```$/," ").trim();
  function cnNumber(s){if(/^\d+$/.test(s))return +s;const d={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};if(s.includes("十")){const p=s.split("十");return (p[0]?d[p[0]]:1)*10+(p[1]?d[p[1]]:0);}return d[s]||1;}
  function musicCueFor(text,genre){const t=(String(text||"")+" "+String(genre||"")).toLowerCase();if(/悬疑|反转|追查|秘密|失踪|危险/.test(t))return "悬疑短剧配乐：低音弦乐与稀疏钢琴，约 72 BPM，前段留白，中段加入脉冲节奏，转折处短促上扬，台词清晰优先，不盖对白。";if(/古装|仙侠|传奇|历史/.test(t))return "古风短剧配乐：古琴与箫做稀疏动机，弦乐柔和铺底，约 82 BPM，保留呼吸感，冲突处加入克制鼓点，台词清晰优先。";if(/奇幻|科幻|未来|超能/.test(t))return "奇幻短剧配乐：合成器氛围与低频脉冲，约 90 BPM，加入轻微空间质感，情绪转折时渐强，避免旋律遮盖对白。";if(/喜剧|搞笑|轻松/.test(t))return "轻喜剧短剧配乐：轻快木吉他、拨弦与柔和打击乐，约 100 BPM，节奏明亮但不过度跳脱，对白段落自动留白。";return "都市情感短剧配乐：温暖钢琴与柔和弦乐，约 76 BPM，开场克制，情绪推进时渐强，转场自然，保留对白空间。";}
  function save(immediate){
    if(!ready) return;
    state.title=$("dramaTitle").value.trim().slice(0,80); state.genre=$("dramaGenre").value;
    state.episode=Math.max(1,Math.min(200,parseInt($("dramaEpisode").value,10)||1)); state.ratio=$("dramaRatio").value; state.script=$("dramaScript").value.slice(0,100000);
    state.idea=$("dramaIdea").value.slice(0,1200);state.characters=$("dramaCharacters").value.slice(0,1200);
    const s=state.scenes.find(x=>x.id===state.selected);
    if(s){ ["shot","move","seconds","prompt","musicCue"].forEach(k=>{ const el=$("dramaField-"+k); if(el) s[k]=el.value; }); }
    clearTimeout(saveTimer); $("dramaSaveState").textContent="本机自动保存中…";
    const persist=()=>{ try{ store.set("zy_drama_project",JSON.stringify(Object.assign({},state,{savedAt:Date.now()}))); $("dramaSaveState").textContent="已保存到本机 · "+new Date().toLocaleTimeString(); }
      catch(e){ $("dramaSaveState").textContent="保存失败：浏览器不允许本地存储"; } };
    if(immediate) persist(); else saveTimer=setTimeout(persist,350);
  }
  function sceneTitle(line,index){ const t=(line||"").trim(); return t.slice(0,72)||("场次 "+(index+1)); }
  function parse(){
    const raw=$("dramaScript").value.trim(); if(!raw){ toast("先写入剧本，再拆分分集与镜头",true); return; } if(raw.length>100000){ toast("剧本上限为 10 万字符，请拆分项目后再分析",true); return; }
    const episodeHead=/^第\s*([\d零〇一二两三四五六七八九十]+)\s*集(?:\s*[:：、.-]?\s*(.*))?$/i,sceneHead=/^(?:第\s*[\d零〇一二两三四五六七八九十]+\s*场(?:\s*[:：、.-]?\s*.*)?|场景\s*\d+\s*[:：]?\s*.*|(?:内景|外景)\s*[:：].*|(?:INT\.|EXT\.).*)$/i;
    const groups=[];let current=null,ep=state.episode||1,sceneCountByEp={},foundSceneHeading=false;
    const startScene=(title)=>{const num=(sceneCountByEp[ep]||0)+1;sceneCountByEp[ep]=num;current={episode:ep,index:num,title:sceneTitle(title,num-1),body:[]};groups.push(current);};
    raw.split(/\r?\n/).forEach(line=>{const t=line.trim();if(!t){if(current&&current.body.length)current.body.push("");return;}const em=t.match(episodeHead);if(em){ep=cnNumber(em[1]);current=null;return;}if(sceneHead.test(t)){foundSceneHeading=true;startScene(t);return;}if(!current)startScene("第"+ep+"集 · 场次 "+((sceneCountByEp[ep]||0)+1));current.body.push(t);});
    let blocks=groups.filter(g=>g.body.some(x=>x.trim()));
    if(!foundSceneHeading){const paras=[];let para=[],pEpisode=state.episode||1;const flush=()=>{if(para.length){paras.push({episode:pEpisode,title:"第"+pEpisode+"集 · 场次 "+(paras.filter(x=>x.episode===pEpisode).length+1),body:para});para=[];}};raw.split(/\r?\n/).forEach(line=>{const t=line.trim(),em=t.match(episodeHead);if(em){flush();pEpisode=cnNumber(em[1]);}else if(!t)flush();else para.push(t);});flush();blocks=paras;}
    const truncated=blocks.length>300, usable=blocks.slice(0,300), prefix=Date.now().toString(36), perEp={};
    state.scenes=usable.map((g,i)=>{const text=g.body.join(" ").trim(),n=(perEp[g.episode]||0)+1;perEp[g.episode]=n;const title=sceneTitle(g.title,n-1);const s={id:"s"+prefix+"_"+i,episode:g.episode,index:n,title,body:text,shot:"中景",move:"固定机位",seconds:"8",status:"待生成",assetIds:[],assetVersions:{},continuityStatus:"一致",musicCue:musicCueFor(text,state.genre)};s.prompt=["短剧镜头；第",g.episode,"集，",title,"；",text.slice(0,280),"；景别：",s.shot,"；运镜：",s.move,"；人物动作连续，情绪明确，电影级布光，画幅 ",state.ratio].join("");return s;});
    state.batchSelection=state.scenes.map(s=>s.id);state.selected=state.scenes[0]?.id||"";state.musicPrompt=musicCueFor(raw,state.genre);state.assets=extractAssets();syncAssetLibrary();normalizeProject();render();review(false);save(true);toast("已拆分 "+new Set(state.scenes.map(s=>s.episode)).size+" 集 / "+state.scenes.length+" 个镜头"+(truncated?"（只显示前 300 镜头）":""));
  }
  function extractAssets(){const chars=new Set(),locs=new Set(),props=new Set(),cast=String(state.characters||""),cr=/(?:^|[，,、；;\n])\s*([^：:\n，,、；;]{1,16})[：:]/g;let cm;while((cm=cr.exec(cast))){const n=cm[1].trim();if(n)chars.add(n);}(state.script||"").split(/\r?\n/).forEach(line=>{const m=line.match(/^\s*([^：:（）()]{1,12})[：:]/);if(m&&!/^(旁白|画外音|OS|VO|镜头|场景|第\d+场)$/i.test(m[1].trim()))chars.add(m[1].trim());});state.scenes.forEach(s=>{let place=String(s.title||"").replace(/^第\s*[\d零〇一二两三四五六七八九十]+\s*场\s*/,"").replace(/^(?:(?:日|夜|早|晚|黄昏|清晨)\s*[/／-]?\s*)?(?:内|外|室内|室外)\s+/,"").replace(/^(?:内景|外景|INT\.|EXT\.)\s*/i,"").split(/[，,。；;]/)[0].trim();if(place&&place.length<40)locs.add(place);});const all=(state.script||"");["手机","钥匙","信封","照片","药瓶","刀","手枪","公文包","戒指","车钥匙","录音笔","文件","项链"].forEach(x=>{if(all.includes(x))props.add(x);});return {characters:[...chars].slice(0,80),locations:[...locs].slice(0,80),props:[...props]};}
  function syncAssetLibrary(){
    const groups=[["角色",state.assets.characters||[]],["场景",state.assets.locations||[]],["道具",state.assets.props||[]]];
    groups.forEach(([type,names])=>names.forEach(name=>{let a=state.assetLibrary.find(x=>x.type===type&&x.name===name);if(!a){a={id:makeId(),type,name,description:"",referenceUrl:"",version:1,status:"待确认",appearances:[]};state.assetLibrary.push(a);}}));
    state.assetLibrary.forEach(a=>{a.appearances=state.scenes.filter(s=>(s.title+" "+s.body).includes(a.name)&&a.name.length>1).map(s=>s.id);});
    state.scenes.forEach(s=>{s.assetIds=(s.assetIds||[]).filter(id=>state.assetLibrary.some(a=>a.id===id));const inferred=state.assetLibrary.filter(a=>a.name.length>1&&(s.title+" "+s.body).includes(a.name)).map(a=>a.id);s.assetIds=[...new Set([...s.assetIds,...inferred])];});
  }
  function review(showToast=true){
    const text=$("dramaScript").value.trim(),issues=[],good=[];if(!text){state.review=null;issues.push("剧本为空，先粘贴剧本或点击 AI 起草。");renderReview(good,issues,0);return {score:0,issues};}
    const length=text.replace(/\s/g,"").length,heads=(text.match(/(?:^|\n)\s*(?:第\s*[\d零〇一二两三四五六七八九十]+\s*(?:集|场)|场景\s*\d+|内景[:：]|外景[:：])/g)||[]).length;
    const lines=text.split(/\r?\n/),dialogues=lines.filter(x=>/^\s*[^：:]{1,12}[：:]/.test(x)).length,opening=text.slice(0,220),ending=text.slice(-260);
    const hook=/你是谁|为什么|竟然|突然|失踪|死亡|倒计时|秘密|救命|不可能|追杀|门外|真相|婚礼|怀孕|遗嘱/.test(opening),conflict=/冲突|反对|威胁|误会|背叛|拒绝|争吵|追查|阻止|必须|却|但是|然而|不许|离开/.test(text),turn=/反转|真相|原来|竟然|发现|身份|录音|证据|误会/.test(text),cliff=/未完|下一集|是谁|门开|身后|电话|短信|突然|真相|悬念|倒下|消失|看见/.test(ending);
    if(length<300)issues.push("篇幅偏短（"+length+" 字），冲突铺垫与人物动机可能不够。");else good.push("篇幅 "+length+" 字，适合继续核对目标时长。");
    if(heads<2)issues.push("未识别到足够的分集 / 场次标题；建议按“第1集”“第1场 夜/外 地点”组织。");else good.push("识别到 "+heads+" 个分集或场次标题。");
    if(!hook)issues.push("开场钩子较弱：前 220 字中未找到明显疑问、危机或反常事件。");else good.push("开场有冲突 / 悬念信号。");
    if(!conflict)issues.push("主要冲突不明显；建议明确主角目标、阻力与失败代价。");else good.push("正文出现目标阻力或对抗信号。");
    if(dialogues<3)issues.push("有效对白较少；可增加角色对话、行动或可视化场面。");else good.push("检测到 "+dialogues+" 行对白格式。");
    if(!turn)issues.push("未检测到明确的剧情转折信号；可在中段加入新证据、误判或关系变化。");else good.push("出现转折 / 揭示信息。");
    if(!cliff)issues.push("结尾悬念信号偏弱；建议留下未完成行动、身份揭示或下一集问题。");else good.push("结尾包含续看钩子信号。");
    const score=Math.max(0,Math.min(100,Math.round(100-issues.length*12+Math.min(10,Math.floor(length/500)))));state.review={score,issues,good,at:Date.now(),kind:"本地规则审阅"};renderReview(good,issues,score);if(showToast)toast("本地剧本审阅完成 · "+score+" 分");return state.review;
  }
  function renderReview(good,issues,score){const box=$("dramaReviewReport");if(!box)return;box.textContent="";const title=document.createElement("b");title.textContent=state.review?"本地规则审阅 · "+score+" / 100":"审核结果";box.appendChild(title);const all=[...(good||[]).map(x=>["good","✓ "+x]),...(issues||[]).map(x=>[x.includes("为空")?"bad":"warn","• "+x])];if(!all.length)all.push(["","检查开场钩子、冲突、人物、场次和结尾悬念。"]);const ul=document.createElement("ul");all.forEach(([cls,msg])=>{const li=document.createElement("li");li.className=cls;li.textContent=msg;ul.appendChild(li);});box.appendChild(ul);const note=document.createElement("span");note.textContent="此结果是写作结构提示，不是法律、版权或平台内容合规结论。";box.appendChild(note);}
  function renderAssets(){const box=$("dramaAssets");if(!box)return;box.textContent="";const lib=state.assetLibrary||[];if(!lib.length){const s=document.createElement("span");s.textContent="角色、场景与道具资产待提取";box.appendChild(s);return;}const title=document.createElement("b");title.textContent="连续性资产 · "+lib.length+"（描述与参考地址随项目保存）";box.appendChild(title);lib.forEach(a=>{const card=document.createElement("div");card.className="drama-asset-card";const name=document.createElement("strong");name.textContent=a.type+" · "+a.name;const stateLabel=document.createElement("small");stateLabel.textContent=(a.status||"待确认")+" · "+(a.appearances||[]).length+" 镜头";const desc=document.createElement("input");desc.value=a.description||"";desc.maxLength=240;desc.placeholder="外观/场景连续性描述";desc.setAttribute("aria-label",a.name+"资产描述");desc.onchange=()=>{a.description=desc.value.trim();a.version=(a.version||1)+1;a.status="已更新";a.appearances.forEach(id=>{const s=state.scenes.find(x=>x.id===id);if(s)s.continuityStatus="需复核";});save(true);render();};const ref=document.createElement("input");ref.value=a.referenceUrl||"";ref.maxLength=2000;ref.placeholder="参考图 URL（生成服务支持时手动配置）";ref.setAttribute("aria-label",a.name+"参考图地址");ref.onchange=()=>{a.referenceUrl=ref.value.trim();a.version=(a.version||1)+1;a.status="已更新";a.appearances.forEach(id=>{const s=state.scenes.find(x=>x.id===id);if(s)s.continuityStatus="需复核";});save(true);render();};const confirm=document.createElement("button");confirm.type="button";confirm.textContent=a.status==="已确认"?"已确认":"确认资产";confirm.onclick=()=>{a.status="已确认";save(true);renderAssets();};card.append(name,stateLabel,desc,ref,confirm);box.appendChild(card);});}
  async function requestText(system,user){return Generator.agentCall(system,user);}
  async function draft(){const b=$("dramaDraft"),old=b.textContent;b.disabled=true;b.textContent="AI 正在写作…";try{const brief=$("dramaIdea").value.trim(),cast=$("dramaCharacters").value.trim();if(!brief&&!$("dramaScript").value.trim())throw new Error("先填写故事梗概，或在剧本框中留一段待续写内容。");const sys="你是专业短剧编剧。输出可拍摄、节奏快、人物动机清楚的中文短剧剧本，不要解释创作过程。格式：第N集；第N场 日/夜·内/外·地点；动作与对白分行，角色对白用‘角色名：台词’。开场尽早出现钩子，单集结尾留下具体悬念。不能声称审核通过。";const user=["项目："+(state.title||"短剧项目"),"题材："+state.genre,"集数：第"+state.episode+"集","画幅："+state.ratio,"故事梗概："+(brief||"沿用现有剧本续写"),"主要人物："+(cast||"请从梗概中设计并保持人物一致"),"已有内容（有则续写并打磨，无则新写）：\n"+$("dramaScript").value.trim()].join("\n");const out=stripFence(await requestText(sys,user));if(!out)throw new Error("模型返回内容为空");$("dramaScript").value=out;state.script=out;parse();review(false);toast("AI 剧本已写入，可继续修改和审核");}catch(e){toast(e.message||"AI 起草失败",true);}finally{b.disabled=false;b.textContent=old;}}
  function runShots(batch){if(!batch.length)return;UI.go("canvas");setTimeout(()=>{try{const vids=Canvas.addDramaBatch(batch,{ratio:state.ratio,model:Config.get("videoApiModel"),projectId:state.projectId,assets:state.assetLibrary});batch.forEach((s,i)=>{s.status="排队中";s.lastNodeId=vids[i]&&vids[i].id;s.error="";s.assetVersions=Object.fromEntries((s.assetIds||[]).map(id=>{const a=state.assetLibrary.find(x=>x.id===id);return [id,a&&a.version||1];}));});save(true);toast("已建立 "+vids.length+" 个独立镜头任务；运行并发由任务队列配置控制");Promise.resolve(Canvas.runNodes(vids)).then(()=>{batch.forEach((s,i)=>{const node=vids[i];if(node&&node.out){s.status="已完成";s.error="";}else{s.status="失败 / 需检查画布任务";const fr=node&&node.el&&node.el.querySelector(".fres");s.error=fr?fr.textContent:"生成未返回结果；可在画布查看任务状态后重试";}});save(true);if($("view-drama")?.classList.contains("on"))render();});}catch(e){batch.forEach(s=>{s.status="未启动";s.error=e.message||"节点创建失败";});save(true);toast(e.message||"批量节点创建失败",true);}},90);}
  function batchVideo(){if(!state.scenes.length){parse();if(!state.scenes.length)return;}const picked=state.scenes.filter(s=>(state.batchSelection||[]).includes(s.id));if(!picked.length){toast("先在分镜列表勾选要生成的镜头",true);return;}if(picked.length>50){toast("单批上限为 50 个镜头，已按列表顺序处理前 50 个",true);}runShots(picked.slice(0,50));}
  function runSelectedShot(){const s=state.scenes.find(x=>x.id===state.selected);if(!s)return;save(true);runShots([s]);}
  async function oneClick(){if(!state.scenes.length)parse();if(!state.script.trim())return;if(!state.scenes.length){toast("先拆分剧本镜头",true);return;}state.musicPrompt=state.musicPrompt||musicCueFor(state.script,state.genre);save(true);/* 短剧一键出片 → 跳短剧工作室并切到 Pixelle 出片 tab */var dnav=document.querySelector('.navitem[data-view="drama"]');if(dnav)dnav.click();else UI.goTo("drama");var ptab=document.querySelector('.agg-tab[data-t="pixelle"]');if(ptab)ptab.click();await PixelleStudio.generateFromDrama({title:state.title||"短剧第"+state.episode+"集",script:state.script,genre:state.genre,ratio:state.ratio,sceneCount:state.scenes.length,musicPrompt:state.musicPrompt});}
  function matchMusic(){if(!state.script.trim()){toast("先写入或生成剧本，再匹配音乐",true);return;}state.musicPrompt=musicCueFor(state.script,state.genre);state.scenes.forEach(s=>s.musicCue=musicCueFor(s.body,state.genre));save(true);renderInspector();toast("已生成整集配乐方案与分场情绪提示；真实音乐合成需连接 Pixelle 并选择可用 BGM");}
  function render(){
    const box=$("dramaScenes"); if(!box) return; box.textContent="";
    $("dramaSceneCount").textContent=new Set(state.scenes.map(s=>s.episode)).size+" 集 · "+state.scenes.length+" 镜头";
    renderAssets();if(!state.scenes.length){ box.innerHTML='<div class="drama-empty">写入剧本后点击“分集拆镜”<br>再逐集审核、提取资产并批量生成。</div>'; renderInspector(); return; }
    state.scenes.forEach((s,i)=>{ const card=document.createElement("article"); card.className="drama-scene"+(s.id===state.selected?" on":""); card.tabIndex=0; card.setAttribute("role","button");
      const top=document.createElement("div"); top.className="drama-scene-top";
      const check=document.createElement("input");check.type="checkbox";check.className="drama-shot-check";check.checked=(state.batchSelection||[]).includes(s.id);check.title="加入批量生成";check.onclick=e=>{e.stopPropagation();const set=new Set(state.batchSelection||[]);check.checked?set.add(s.id):set.delete(s.id);state.batchSelection=[...set];save();};
      const no=document.createElement("span"); no.className="drama-scene-no"; no.textContent="E"+String(s.episode||1).padStart(2,"0")+" · "+String(s.index||i+1).padStart(2,"0");
      const title=document.createElement("span"); title.className="drama-scene-title"; title.textContent=s.title;
      const time=document.createElement("span"); time.className="drama-scene-time"; time.textContent=(s.seconds||8)+"s · "+(s.status||"待生成")+(s.continuityStatus&&s.continuityStatus!=="一致"?" · "+s.continuityStatus:"");
      const desc=document.createElement("div"); desc.className="drama-scene-desc"; desc.textContent=s.body||"补充本场动作与对白";
      top.append(check,no,title,time); card.append(top,desc); const select=()=>{ state.selected=s.id; render(); save(); };
      card.onclick=select; card.onkeydown=e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); select(); } }; box.appendChild(card);
    }); renderInspector();
  }
  function renderInspector(){
    const box=$("dramaInspector"); if(!box) return; const s=state.scenes.find(x=>x.id===state.selected);
    if(!s){ box.innerHTML='<h3>选择一个场次</h3><div class="drama-tip">每张场次卡可补充景别、运镜、时长和生图/生视频提示词；服务商支持情况以你配置的 API 为准。</div>'; return; }
    box.innerHTML='<h3></h3><label>景别<input id="dramaField-shot" maxlength="40"></label><label>运镜<input id="dramaField-move" maxlength="40"></label><label>时长（秒）<input id="dramaField-seconds" type="number" min="1" max="60"></label><label>镜头提示词<textarea id="dramaField-prompt" maxlength="2000"></textarea></label><label>本场配乐 / 音效提示<textarea id="dramaField-musicCue" maxlength="500"></textarea></label><div class="drama-shot-assets"><b>本镜头连续性资产</b></div><button id="dramaShotGenerate" type="button" class="primary">生成 / 重跑本镜头</button><div class="drama-task-error" role="status"></div><div class="drama-tip">单镜头重跑会建立独立视频节点；批量任务默认并发 6（设置中最高 10），服务商额度或本地 ComfyUI 会限制实际并发。素材描述随节点保存，参考图由服务商 API 决定是否可用。</div>';
    box.querySelector("h3").textContent=s.title;
    ["shot","move","seconds","prompt","musicCue"].forEach(k=>{ const el=$("dramaField-"+k); el.value=s[k]||""; el.oninput=save; });
    const assets=box.querySelector(".drama-shot-assets");(state.assetLibrary||[]).forEach(a=>{const label=document.createElement("label");label.className="drama-shot-asset-option";const check=document.createElement("input");check.type="checkbox";check.checked=(s.assetIds||[]).includes(a.id);check.onchange=()=>{const set=new Set(s.assetIds||[]);check.checked?set.add(a.id):set.delete(a.id);s.assetIds=[...set];s.assetVersions=s.assetVersions||{};s.assetVersions[a.id]=a.version||1;save(true);};const text=document.createElement("span");text.textContent=a.type+" · "+a.name;label.append(check,text);assets.appendChild(label);});const err=box.querySelector(".drama-task-error");if(s.error){err.textContent="最近任务："+s.status+" · "+s.error;}else{err.remove();}$("dramaShotGenerate").onclick=runSelectedShot;
  }
  function show(){ if(!ready) init(); else render(); }
  function init(){
    if(ready) return; ready=true;
    try{ const d=JSON.parse(store.get("zy_drama_project")||"null"); if(d&&typeof d==="object"){ state=Object.assign(empty(),d); if(!Array.isArray(state.scenes)) state.scenes=[];if(!Array.isArray(state.batchSelection))state.batchSelection=state.scenes.map(s=>s.id);if(!state.assets||typeof state.assets!=="object")state.assets=empty().assets; } }catch(_){} normalizeProject();
    $("dramaTitle").value=state.title||""; $("dramaGenre").value=state.genre||"都市情感"; $("dramaEpisode").value=state.episode||1; $("dramaRatio").value=state.ratio||"9:16"; $("dramaScript").value=state.script||"";$("dramaIdea").value=state.idea||"";$("dramaCharacters").value=state.characters||"";
    ["dramaTitle","dramaGenre","dramaEpisode","dramaRatio","dramaScript","dramaIdea","dramaCharacters"].forEach(id=>$(id).addEventListener("input",save));
    $("dramaParse").onclick=parse;$("dramaReviewBtn").onclick=()=>review(true);$("dramaDraft").onclick=draft;$("dramaBatchVideo").onclick=batchVideo;$("dramaOneClick").onclick=oneClick;$("dramaMusicMatch").onclick=matchMusic;$("dramaExtractAssets").onclick=()=>{state.assets=extractAssets();syncAssetLibrary();render();save(true);toast("已更新资产清单；旧资产描述与引用地址会保留，请人工核对");};
    $("dramaExport").onclick=()=>{ save(true); const blob=new Blob([JSON.stringify(state,null,2)],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a"); a.href=url; a.download=(state.title||"短剧项目").replace(/[\\/:*?\"<>|]/g,"_")+".json"; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); };
    $("dramaToPrompt").onclick=()=>{ const s=state.scenes.find(x=>x.id===state.selected); if(!s){ toast("请先解析并选择一个场次",true); return; } save(true); $("prompt").value=s.prompt||s.body; UI.go("create"); $("prompt").focus(); };
    render();
  }
  return {init,show};
})();

const PixelleStudio=(()=>{
 const $=id=>document.getElementById(id);let ready=false,busy=false,taskId="",lastUrl="",timer=0,dramaAutoCanvas=false;
 const base=()=>String($("pixBase").value||"http://127.0.0.1:8000").trim().replace(/\/+$/,"");
 const status=(t,k)=>{$("pixStatus").textContent=t;$("pixStatus").className="px-status"+(k?" "+k:"");};
 async function req(path,opt={}){let r;try{r=await fetch(base()+path,Object.assign({headers:{"Content-Type":"application/json"}},opt));}catch(e){throw Error("Pixelle API 连接失败；检查服务、地址和 CORS。"+(e.message?" "+e.message:""));}if(!r.ok)throw Error("Pixelle API "+r.status+"："+(await r.text()).slice(0,220));return r.json();}
 function fill(id,list,empty){const e=$(id),old=e.value;e.textContent="";let o=document.createElement("option");o.value="";o.textContent=empty;e.append(o);list.forEach(x=>{o=document.createElement("option");o.value=x.v;o.textContent=x.t;e.append(o);});if(list.some(x=>x.v===old))e.value=old;}
 async function resources(){const a=await Promise.allSettled([req("/api/resources/templates"),req("/api/resources/workflows/media"),req("/api/resources/workflows/tts"),req("/api/resources/bgm")]);let n=0;if(a[0].status==="fulfilled"){const l=(a[0].value.templates||[]).map(x=>({v:x.key||x.path,t:(x.orientation==="portrait"?"竖屏":x.orientation==="landscape"?"横屏":"方形")+" · "+(x.display_name||x.name)+"（"+x.width+"×"+x.height+"）"}));if(l.length){fill("pixTemplate",l,"选择视频模板");const d=l.find(x=>/1080x1920\/image_default\.html/.test(x.v))||l.find(x=>/1080x1920/.test(x.v));if(d&&!$("pixTemplate").value)$("pixTemplate").value=d.v;n++;}}if(a[1].status==="fulfilled"){fill("pixMedia",(a[1].value.workflows||[]).map(x=>({v:x.key||x.path,t:x.display_name||x.name})),"服务端默认画面工作流");n++;}if(a[2].status==="fulfilled"){fill("pixTts",(a[2].value.workflows||[]).map(x=>({v:x.key||x.path,t:x.display_name||x.name})),"服务端默认配音工作流");n++;}if(a[3].status==="fulfilled"){fill("pixBgm",(a[3].value.bgm_files||[]).map(x=>({v:x.path,t:x.name+(x.source==="custom"?" · 自定义":"")})),"不添加 BGM");n++;}$("pixResourceState").textContent=n?"已读取 "+n+" 类服务端资源":"资源列表不可用，请检查 Pixelle 版本";}
 async function connect(){$("pixConnect").disabled=true;status("连接中");try{const h=await req("/health");status((h.service||"Pixelle-Video")+" · "+(h.version||"在线"),"ok");store.set("zy_pixelle_base",base());await resources();$("pixTaskState").textContent="服务就绪。选择模式、模板和工作流后提交任务。";return true;}catch(e){status("连接失败","bad");$("pixTaskState").textContent=e.message;return false;}finally{$("pixConnect").disabled=false;}}
 function busySet(v){busy=v;$("pixGenerate").disabled=v;$("pixCancel").disabled=!v;}
 function message(t,p){$("pixTaskState").textContent=t;$("pixProgress").classList.toggle("running",!p);$("pixProgress").firstElementChild.style.width=Math.max(0,Math.min(100,p||0))+"%";}
 function done(r){lastUrl=String(r.video_url||"");if(lastUrl&&!/^https?:\/\//i.test(lastUrl))lastUrl=base()+"/"+lastUrl.replace(/^\/+/,"");if(!lastUrl)throw Error("完成结果未包含 video_url");const v=document.createElement("video");v.src=lastUrl;v.controls=true;v.playsInline=true;v.preload="metadata";$("pixOutput").replaceChildren(v);$("pixDownload").href=lastUrl;$("pixDownload").hidden=false;$("pixToCanvas").disabled=false;message("已生成 · "+(Number(r.duration||0).toFixed(1))+" 秒 · "+(Number(r.file_size||0)?(Number(r.file_size)/1048576).toFixed(1)+" MB":"成片可预览"),100);store.set("zy_pixelle_last_result",JSON.stringify({url:lastUrl,title:$("pixTitle").value,time:Date.now()}));if(dramaAutoCanvas){dramaAutoCanvas=false;const title=$("pixTitle").value.trim()||"短剧成片";setTimeout(()=>{Canvas.addVideoNode({url:lastUrl,thumbnail:r.thumbnail||null},title);UI.go("canvas");toast("短剧成片已加入画布");},120);}}
 async function watch(id){for(let i=0;i<720&&busy;i++){await new Promise(r=>timer=setTimeout(r,2500));if(!busy)return;const j=await req("/api/tasks/"+encodeURIComponent(id)),s=String(j.status||"pending").toLowerCase(),p=j.progress||{};let n=Number(p.percentage)||0;if(n>0&&n<1)n*=100;message((p.message||({pending:"等待任务队列",running:"Pixelle 正在生成视频",completed:"生成完成",failed:"生成失败",cancelled:"任务已取消"}[s]||s))+" · "+(n?Math.round(n)+"%":"处理中"),n);if(s==="completed"){busySet(false);done(j.result||{});return;}if(s==="failed"||s==="cancelled")throw Error(j.error||"任务"+s);}if(busy){busySet(false);throw Error("轮询超过 30 分钟；请检查 Pixelle 服务端任务状态。");}}
 async function generate(){if(busy)return;const text=$("pixText").value.trim();if(!text){$("pixText").focus();message("先输入主题或完整文案。",0);return;}if(!$("pixTemplate").value){message("先连接服务并选择有效模板。",0);return;}try{const mode=$("pixMode").value,g=$("pixGenre").value,p={text:mode==="generate"?"视频类型："+g+"\n创作主题："+text:text,mode,n_scenes:Math.min(20,Math.max(1,parseInt($("pixScenes").value,10)||5)),title:$("pixTitle").value.trim()||null,frame_template:$("pixTemplate").value,video_fps:Number($("pixFps").value)||30,bgm_path:$("pixBgm").value||null,bgm_volume:Number($("pixBgmVolume").value)/100,prompt_prefix:[g,$("pixStyle").value.trim()].filter(Boolean).join("；")||null,media_workflow:$("pixMedia").value||null,tts_workflow:$("pixTts").value||null,ref_audio:$("pixRefAudio").value.trim()||null};Object.keys(p).forEach(k=>p[k]===null&&delete p[k]);$("pixToCanvas").disabled=true;$("pixDownload").hidden=true;$("pixOutput").innerHTML='<div class="px-output-empty">正在提交任务…</div>';busySet(true);message("提交 Pixelle 异步任务…",3);const a=await req("/api/video/generate/async",{method:"POST",body:JSON.stringify(p)});if(!a.task_id)throw Error(a.message||"服务端没有返回任务 ID");taskId=a.task_id;store.set("zy_pixelle_last_task",taskId);message("已排队 · "+taskId,6);await watch(taskId);}catch(e){busySet(false);message("生成失败："+e.message,0);}}
 async function cancel(){if(!busy||!taskId)return;clearTimeout(timer);try{await req("/api/tasks/"+encodeURIComponent(taskId),{method:"DELETE"});}catch(e){$("pixTaskState").textContent="取消请求失败："+e.message;}busySet(false);message("已发送取消请求；以服务端状态为准。",0);}
 function autoMatchBgm(genre){const sel=$("pixBgm");if(!sel)return "";const q=String(genre||"");const map=q.includes("悬疑")?["悬疑","紧张","氛围","dark","suspense"]:q.includes("古装")||q.includes("仙侠")?["古风","国风","古琴","东方"]:q.includes("喜剧")?["轻快","喜剧","欢乐","upbeat"]:q.includes("奇幻")?["奇幻","科幻","氛围","ambient"]:["情感","温暖","钢琴","治愈","柔和"];const choices=[...sel.options].filter(o=>o.value);let best=null,score=0;choices.forEach(o=>{const t=(o.textContent+" "+o.value).toLowerCase();const n=map.reduce((s,k)=>s+(t.includes(k.toLowerCase())?1:0),0);if(n>score){score=n;best=o;}});if(!best&&choices.length)best=choices[0];if(best)sel.value=best.value;return best?best.textContent:"";}
 async function generateFromDrama(d){init();const p=d||{};$("pixGenre").value="短剧故事";$("pixMode").value="fixed";$("pixText").value=String(p.script||"");$("pixTitle").value=String(p.title||"短剧项目").slice(0,100);$("pixScenes").value=String(Math.max(1,Math.min(20,Number(p.sceneCount)||5)));$("pixStyle").value="剧情类型："+(p.genre||"短剧")+"；分镜情绪按剧本转折推进；保持人物、场景与服装连续。";if(!$("pixBgm").value)autoMatchBgm(p.genre);const ok=await connect();if(!ok){dramaAutoCanvas=false;return false;}if(!$("pixBgm").value){const selected=autoMatchBgm(p.genre);if(selected)$("pixTaskState").textContent="已按题材匹配 BGM："+selected+"。正在提交整剧任务。";else $("pixTaskState").textContent="服务已连接，但没有可用 BGM 资源；将按服务端默认音频配置提交。";}dramaAutoCanvas=true;await generate();if(!busy&&!lastUrl)dramaAutoCanvas=false;return true;}
 function init(){if(ready)return;ready=true;try{const b=store.get("zy_pixelle_base");if(b)$("pixBase").value=b;const d=JSON.parse(store.get("zy_pixelle_draft")||"{}");["pixGenre","pixMode","pixText","pixTitle","pixScenes","pixStyle","pixRefAudio"].forEach(k=>{if(d[k]!=null)$(k).value=d[k];});}catch(_){}const save=()=>{const d={};["pixGenre","pixMode","pixText","pixTitle","pixScenes","pixStyle","pixRefAudio"].forEach(k=>d[k]=$(k).value);store.set("zy_pixelle_draft",JSON.stringify(d));};["pixGenre","pixMode","pixText","pixTitle","pixScenes","pixStyle","pixRefAudio"].forEach(k=>$(k).addEventListener("input",save));$("pixBgmVolume").oninput=()=>$("pixBgmPct").textContent=$("pixBgmVolume").value+"%";$("pixConnect").onclick=connect;$("pixGenerate").onclick=generate;$("pixCancel").onclick=cancel;$("pixBase").onkeydown=e=>{if(e.key==="Enter")connect();};$("pixToCanvas").onclick=()=>{if(!lastUrl)return;UI.go("canvas");setTimeout(()=>Canvas.addVideoNode({url:lastUrl},$("pixTitle").value.trim()||$("pixText").value.trim().slice(0,120)),80);};try{const r=JSON.parse(store.get("zy_pixelle_last_result")||"null");if(r&&r.url){lastUrl=r.url;const v=document.createElement("video");v.src=lastUrl;v.controls=true;v.playsInline=true;v.preload="metadata";$("pixOutput").replaceChildren(v);$("pixDownload").href=lastUrl;$("pixDownload").hidden=false;$("pixToCanvas").disabled=false;}}catch(_){}}
 return {show:init,connect,generateFromDrama};
})();
/* ============ 5. UI 视图层（首页 / 导航 / 生成台 / 导演台 / 提示词库 / 作品 / 设置 / 认证弹窗） ============ */
const UI=(()=>{
  /* ---------- 视频首页 ---------- */
  let authMode="login", landingTimer=null;
  function initLanding(){
    const landing=$("landing"), appEl=document.querySelector(".app"), heroVideo=$("heroVideo");
    const enterStudio=(view)=>{ if(view) goTo(view); else { clearTimeout(landingTimer); appEl.classList.remove("app-hidden"); landing.classList.add("is-leaving"); landingTimer=setTimeout(()=>{ landing.classList.add("is-hidden"); heroVideo.pause(); },460); } };
    const showLanding=()=>{ clearTimeout(landingTimer); landing.classList.remove("is-hidden"); requestAnimationFrame(()=>landing.classList.remove("is-leaving")); appEl.classList.add("app-hidden"); heroVideo.play().catch(()=>{}); };
    const openAuth=mode=>{ if(!Services.isReady()){ toast("平台云 SDK 未连接，登录暂不可用；可在设置中配置自定义 API",true); return; } authMode=mode==="register"?"register":"login"; $("loginErr").textContent="";
      $("authTitle").textContent=authMode==="register"?"创建智影账号":"登录智影画布";
      $("authSub").textContent=authMode==="register"?"平台服务可用后，使用手机号验证注册并同步云端作品":"平台服务可用后登录，生成与云端保存按账号权限开放";
      $("doLogin").textContent=authMode==="register"?"注册并登录":"登录";
      $("mask").classList.add("on"); setTimeout(()=>$("phone").focus(),60); };
    $("enterStudio").onclick=()=>enterStudio("canvas");
    $("enterGallery").onclick=()=>enterStudio("gallery");
    $("homeBtn").onclick=showLanding;
    $("homeLogin").onclick=()=>openAuth("login");
    $("homeRegister").onclick=()=>openAuth("register");
    $("closeMask").onclick=()=>$("mask").classList.remove("on");
    $("mask").onclick=e=>{ if(e.target===$("mask")) $("mask").classList.remove("on"); };
    $("videoToggle").onclick=()=>{ if(heroVideo.paused){ heroVideo.play().catch(()=>{}); $("videoToggle").textContent="PAUSE"; } else{ heroVideo.pause(); $("videoToggle").textContent="PLAY"; } };
    $("soundToggle").onclick=()=>{ heroVideo.muted=!heroVideo.muted; $("soundToggle").textContent=heroVideo.muted?"SOUND OFF":"SOUND ON"; };
    (function(){ const v=heroVideo, src=[...v.querySelectorAll("source")], tp=()=>v.play().catch(()=>{}); let bad=0;
      v.preload=(navigator.connection&&navigator.connection.saveData)?"none":"auto";
      src.forEach(x=>x.addEventListener("error",()=>{ if(++bad>=src.length) landing.classList.add("no-video"); }));
      v.addEventListener("playing",()=>landing.classList.remove("no-video")); v.addEventListener("loadeddata",tp);
      ["pointerdown","keydown"].forEach(e=>addEventListener(e,()=>{ if(v.paused&&!landing.classList.contains("is-hidden")&&$("videoToggle").textContent==="PAUSE") tp(); },{once:true}));
    })();
    heroVideo.addEventListener("play",()=>$("videoToggle").textContent="PAUSE");
    heroVideo.addEventListener("pause",()=>$("videoToggle").textContent="PLAY");
    if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches) heroVideo.pause();
  }

  /* ---------- 视图导航 ---------- */
  function go(v){ const route={mine:'space',gallery:'space',prompts:'knowledge',tutorials:'knowledge'}[v]||v;const el=document.querySelector('.navitem[data-view="'+route+'"]');if(el)el.click();else toast('该功能入口暂不可用',true); }
  /* 统一入口：从任意页面（含落地页）跳转到功能视图。修复「入口链接只在主页面生效」问题：
     确保先退出落地页、再激活目标 navitem、并恢复对应视图的画布视口。 */
  function goTo(view){
    const appEl=document.querySelector(".app"), landing=$("landing");
    if(landing&&!landing.classList.contains("is-hidden")){
      clearTimeout(landingTimer);
      if(appEl) appEl.classList.remove("app-hidden");
      landing.classList.add("is-leaving");
      landingTimer=setTimeout(()=>{ landing.classList.add("is-hidden"); const hv=$("heroVideo"); if(hv) hv.pause(); },460);
    }
    const nav=document.querySelector('.navitem[data-view="'+view+'"]');
    if(nav) nav.click();
    else { document.querySelectorAll(".view").forEach(x=>x.classList.remove("on")); const v=$("view-"+view); if(v) v.classList.add("on"); }
    if(view==="canvas") setTimeout(()=>{ try{Canvas.restoreViewport();}catch(e){} },80);
  }
  function initNav(){
    const items=document.querySelectorAll(".navitem");
    /* 聚合视图：知识中心 = 提示词库 + 教程；我的空间 = 我的作品 + 灵感广场。
       通过 Tab 切换子视图，原子视图 section 保留不动，仅导航收敛。 */
    function showKnowledge(tab){
      var vp=$("view-prompts"), vt=$("view-tutorials");
      if(!vp||!vt) return;
      /* 首次注入聚合 Tab 条（插在 view-prompts 之前） */
      if(!vp.previousElementSibling || !vp.previousElementSibling.classList.contains("agg-tabbar")){
        var bar=document.createElement("div");
        bar.className="agg-tabbar";
        bar.innerHTML='<button class="agg-tab on" data-t="prompts">提示词库</button><button class="agg-tab" data-t="tutorials">教程</button>';
        vp.parentNode.insertBefore(bar, vp);
        bar.querySelectorAll(".agg-tab").forEach(function(b){
          b.onclick=function(){
            document.querySelectorAll(".agg-tab").forEach(x=>x.classList.toggle("on",x===b));
            vp.classList.toggle("on", b.dataset.t==="prompts");
            vt.classList.toggle("on", b.dataset.t==="tutorials");
            if(b.dataset.t==="prompts") renderPrompts(); else renderTutorials();
          };
        });
      }
      /* 激活时：只显示对应子视图，另一个隐藏 */
      document.querySelectorAll(".agg-tabbar .agg-tab").forEach(function(b){
        b.classList.toggle("on", b.dataset.t===(tab||"prompts"));
      });
      vp.classList.toggle("on", (tab||"prompts")==="prompts");
      vt.classList.toggle("on", (tab||"prompts")==="tutorials");
      if((tab||"prompts")==="prompts") renderPrompts(); else renderTutorials();
    }
    function showSpace(tab){
      var vm=$("view-mine"), vg=$("view-gallery");
      if(!vm||!vg) return;
      if(!vm.previousElementSibling || !vm.previousElementSibling.classList.contains("agg-tabbar")){
        var bar=document.createElement("div");
        bar.className="agg-tabbar";
        bar.innerHTML='<button class="agg-tab on" data-t="mine">我的作品</button><button class="agg-tab" data-t="gallery">灵感广场</button>';
        vm.parentNode.insertBefore(bar, vm);
        bar.querySelectorAll(".agg-tab").forEach(function(b){
          b.onclick=function(){
            document.querySelectorAll(".agg-tab").forEach(x=>x.classList.toggle("on",x===b));
            vm.classList.toggle("on", b.dataset.t==="mine");
            vg.classList.toggle("on", b.dataset.t==="gallery");
            if(b.dataset.t==="mine") loadMine(); else loadGallery();
          };
        });
      }
      document.querySelectorAll(".agg-tabbar .agg-tab").forEach(function(b){
        b.classList.toggle("on", b.dataset.t===(tab||"mine"));
      });
      vm.classList.toggle("on", (tab||"mine")==="mine");
      vg.classList.toggle("on", (tab||"mine")==="gallery");
      if((tab||"mine")==="mine") loadMine(); else loadGallery();
    }
    /* 短剧工作室 = 短剧（分镜/剧本）+ Pixelle 短视频（出片） */
    function showDrama(tab){
      var vd=$("view-drama"), vp=$("view-pixelle");
      if(!vd||!vp) return;
      if(!vd.previousElementSibling || !vd.previousElementSibling.classList.contains("agg-tabbar")){
        var bar=document.createElement("div");
        bar.className="agg-tabbar";
        bar.innerHTML='<button class="agg-tab on" data-t="drama">短剧工作室</button><button class="agg-tab" data-t="pixelle">Pixelle 出片</button>';
        vd.parentNode.insertBefore(bar, vd);
        bar.querySelectorAll(".agg-tab").forEach(function(b){
          b.onclick=function(){
            document.querySelectorAll(".agg-tab").forEach(x=>x.classList.toggle("on",x===b));
            vd.classList.toggle("on", b.dataset.t==="drama");
            vp.classList.toggle("on", b.dataset.t==="pixelle");
            if(b.dataset.t==="drama") DramaStudio.show(); else PixelleStudio.show();
          };
        });
      }
      document.querySelectorAll(".agg-tabbar .agg-tab").forEach(function(b){
        b.classList.toggle("on", b.dataset.t===(tab||"drama"));
      });
      vd.classList.toggle("on", (tab||"drama")==="drama");
      vp.classList.toggle("on", (tab||"drama")==="pixelle");
      if((tab||"drama")==="drama") DramaStudio.show(); else PixelleStudio.show();
    }
    const activate=n=>{
      items.forEach(x=>{ x.classList.remove("on"); x.setAttribute("aria-current","false"); });
      n.classList.add("on"); n.setAttribute("aria-current","true");
      const v=n.dataset.view;
      /* 聚合视图：先关闭所有 .view，再按聚合逻辑显示子视图 */
      if(v==="knowledge"||v==="space"||v==="drama"){
        document.querySelectorAll(".view").forEach(x=>x.classList.remove("on"));
        if(v==="knowledge") showKnowledge("prompts");
        else if(v==="space") showSpace("mine");
        else showDrama("drama");
        return;
      }
      document.querySelectorAll(".view").forEach(x=>x.classList.remove("on")); $("view-"+v).classList.add("on");
      if(v==="canvas") setTimeout(()=>Canvas.restoreViewport(),30);
      if(v==="world") WorldStudio.show();
      if(v==="zyext" && window.ZYExtPages) window.ZYExtPages.show();
    };
    items.forEach(n=>{
      n.setAttribute("role","button"); n.tabIndex=0;
      const lb=n.querySelector(".lb"); if(lb) n.setAttribute("aria-label",lb.textContent.trim()+" 视图");
      n.onclick=()=>activate(n);
      n.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); activate(n); } });
    });
    const on=document.querySelector(".navitem.on"); if(on) on.setAttribute("aria-current","true");

    /* 创作页 · 实验工具次级入口（世界演播室 / 扩展工具箱） */
    document.querySelectorAll(".stool[data-go]").forEach(function(btn){
      btn.addEventListener("click",function(ev){
        ev.preventDefault();
        var target=btn.dataset.go;
        var sec=document.getElementById("view-"+target);
        if(sec){
          document.querySelectorAll(".view").forEach(function(x){ x.classList.remove("on"); });
          sec.classList.add("on");
          if(target==="world" && window.WorldStudio) WorldStudio.show();
          if(target==="zyext" && window.ZYExtPages) ZYExtPages.show();
        }
      });
    });
  }

  /* ---------- 生成台（多模态 + 导演台） ---------- */
  let genMode="visual", ratio="1:1", style="", num=1, refImage=null;
  function getGenState(){ return {mode:genMode,ratio,style,num,refImage}; }
  /* ---------- 首页内嵌视觉工坊（Seko 式技能卡片） ---------- */
  const HOME_VISUAL_TABS=[
    {id:"gaussianStudio",icon:"◌",label:"高斯场景特效台",desc:"3DGS 场景导入 · 运镜 · 图片 / 视频导出"},
    {id:"spatialWindow",icon:"▣",label:"空间橱窗",desc:"真实三维空间 · 鼠标 / 本机头部跟踪 · 模型导入"},
    {id:"motionStudio",icon:"◈",label:"原创动效短片",desc:"七款模板 · 悬浮手机 / 三角揭幕 / 几何空间 · 本地视频导出"},
    {id:"livingPhoto",icon:"🪄",label:"3D 动态照片",desc:"单图深度视差 · 导入 / 涂抹深度 · 循环视频"},
    {id:"product3d",icon:"🧊",label:"3D 产品台",desc:"glTF 模型 / 图片转 3D · 360° 转台 · 白膜示例"},
    {id:"wallpaper3d",icon:"🌌",label:"3D 动态壁纸",desc:"星空 / 禅意 / 图片粒子 · 可自定义上传"},
    {id:"parallaxStudio",icon:"🖼",label:"视差海报工作室",desc:"多层视差 · 分层叠图 · 一键出片"},
    {id:"lichtfeldBridge",icon:"◇",label:"LichtFeld 桥接台",desc:"3DGS 桌面工具部署门控 · 只读 MCP 状态 · 导出校验"}
  ];
  let homeVisualMounted=null;
  function showHomeVisual(on){
    const box=$("homeVisual"); if(!box) return;
    $("view-create").classList.toggle("visual-active",!!on);
    box.style.display=on?"block":"none";
    if(!on) return;
    /* 渲染 Seko 式技能卡片网格 */
    const bar=$("homeVisualTabs");
    if(bar && !bar.children.length){
      bar.innerHTML =
        '<div class="hv-title">开启视觉创作之旅</div>'+
        '<div class="hv-sub">选择一种视觉工具，开始你的作品</div>'+
        '<div class="hv-grid">'+
          HOME_VISUAL_TABS.map(function(t){
            return '<button class="hv-card" data-hv="'+t.id+'" type="button">'+
              '<span class="hv-ic">'+t.icon+'</span>'+
              '<span class="hv-name">'+t.label+'</span>'+
              '<span class="hv-desc">'+t.desc+'</span>'+
              '<span class="hv-add">＋ 进入</span>'+
            '</button>';
          }).join("")+
        '</div>';
      bar.querySelectorAll(".hv-card").forEach(function(c){
        c.onclick=function(){ mountHomeVisual(c.dataset.hv); };
      });
      $("homeVisualClose").onclick=function(){ showHomeVisual(false);
        document.querySelectorAll(".mode-tab").forEach(function(x){ x.classList.toggle("on",x.dataset.mode==="image"); });
        /* ★ 恢复 jm-composer（收起视觉工坊后回到生成台） */
        const jmC3=document.querySelector(".jm-composer"); if(jmC3) jmC3.style.display="";
      };
    }
    if(!homeVisualMounted) mountHomeVisual("product3d");
    else mountHomeVisual(homeVisualMounted);
  }
  function mountHomeVisual(id){
    homeVisualMounted=id;
    const bar=$("homeVisualTabs");
    if(bar) bar.querySelectorAll(".hv-card").forEach(function(b){
      const on=b.dataset.hv===id;
      b.classList.toggle("on",on);
    });
    const host=$("homeVisualHost");
    if(host && window.ZYExt) ZYExt.mount(id,host);
  }
  window.ZYOpenVisual=function(id){UI.goTo('create');showHomeVisual(true);mountHomeVisual(id);};

  function initGenTabs(){
    const setMode=mode=>{
      /* 视觉工坊：在创作页内嵌展开（不跳页） */
      if(mode==="visual"){
        document.querySelectorAll(".mode-tab").forEach(t=>{ t.classList.toggle("on",t.dataset.mode==="visual"); t.setAttribute("aria-pressed",t.dataset.mode==="visual"); });
        genMode="image";
        showHomeVisual(true);
        /* 视觉工坊下隐藏导演台空态卡片与导演稿，避免残留遮挡（截图1/2 修复） */
        $("dirEmpty").classList.remove("on");
        $("directorBar").classList.remove("on"); $("directorBar").style.display="none";
        $("dirOutput").classList.remove("on");
        /* ★ 修复「创作页与导演台重合」：视觉工坊模式下隐藏 jm-composer（视频预览+输入面板），
           避免底部大块残留占位（截图4/5 修复） */
        const jmC=document.querySelector(".jm-composer"); if(jmC) jmC.style.display="none";
        return;
      }
      showHomeVisual(false);
      genMode=mode;
      /* ★ 恢复 jm-composer（退出视觉工坊回到生成台时） */
      const jmC2=document.querySelector(".jm-composer"); if(jmC2) jmC2.style.display="";
      document.querySelectorAll(".mode-tab").forEach(t=>{ t.classList.toggle("on",t.dataset.mode===mode); t.setAttribute("aria-pressed",t.dataset.mode===mode); });
      const isDir=mode==="director";
      $("dirEmpty").classList.toggle("on",isDir);
      $("directorBar").classList.remove("on"); $("directorBar").style.display="none";
      $("dirOutput").classList.remove("on");
      const hint={image:"图像 · 文生图 / 图生图",video:"视频 · 文生视频",director:"导演台 · MOKE 电影提示词"}[mode];
      $("modeHint").textContent=hint;
      $("prompt").placeholder={image:"描述主体、场景、光线与氛围，让灵感成为可见的画面……",video:"描述镜头、主体动作、运镜与时间变化，生成一段动态视频……",director:"输入一句灵感 / 一个场景 / 一种氛围，让导演台展开为电影提示词……"}[mode];
      const lbl=$("genBtn").querySelector?$("genBtn").querySelector(".jm-send-label"):null;
      if(lbl) lbl.textContent={image:"生成",video:"生成视频",director:"生成"}[mode]; };
    document.querySelectorAll(".mode-tab").forEach(t=>t.onclick=()=>setMode(t.dataset.mode));
    /* 创作界面只保留视觉工坊：默认激活视觉工坊（截图4/5 修复） */
    const defaultVisual=$("modeTabs")&&$("modeTabs").querySelector('[data-mode="visual"]');
    if(defaultVisual) setMode("visual");
    $("dirSkillSel").onchange=()=>{ const s=DIR_SKILLS[$("dirSkillSel").value]; $("dirTitle").textContent=s.title; $("dirDesc").textContent=s.desc; };
  }

  function bindChips(id,cb){ const b=$(id); b.querySelectorAll(".chip").forEach(c=>{ c.onclick=()=>{ b.querySelectorAll(".chip").forEach(x=>x.classList.remove("on")); c.classList.add("on"); cb(c.dataset.v); }; }); }
  function initPromptBar(){
    bindChips("ratioChips",v=>ratio=v);
    bindChips("styleChips",v=>style=v);
    bindChips("numChips",v=>num=parseInt(v,10));
    const advBtn=$("advBtn"); const negRow=$("negative")&&$("negative").closest(".jm-hrow");
    if(advBtn) advBtn.onclick=()=>{ if(negRow) negRow.classList.toggle("on"); const b=$("advBox"); if(b) b.classList.toggle("on"); };
    $("libBtn").onclick=()=>go("prompts");
    $("clearBtn").onclick=()=>{ $("prompt").value=""; };
    $("refClear").onclick=()=>{ refImage=null; $("refBadge").classList.remove("on"); };
    bus.on("canvas:set-ref",src=>{ refImage=src; $("refThumb").src=src; $("refBadge").classList.add("on"); });
    /* 即梦式对话框：折叠/齿轮切换高级选项抽屉；胶囊与底部参数同步状态 */
    const jmHidden=$("jmHidden");
    const toggleAdv=()=>{ if(jmHidden) jmHidden.classList.toggle("on"); };
    const gear=$("jmGear"); if(gear) gear.onclick=toggleAdv;
    const fold=$("pillFold"); if(fold) fold.onclick=toggleAdv;
    const bindJmParam=(selId,onPick)=>{ const el=$(selId); if(el&&onPick) el.onclick=onPick; };
    bindJmParam("ratioSel",()=>{ if(jmHidden) jmHidden.classList.toggle("on"); });
    bindJmParam("resSel",()=>toast("分辨率：720P / 1080P / 4K（后续模型接入）"));
    bindJmParam("numSel",()=>toast("生成数量：1 / 2 / 4 张"));
    bindJmParam("durSel",()=>toast("时长：5s / 10s / 15s（视频模式）"));
    bindJmParam("refSel",()=>toast("参考模式：全能参考 / 角色参考 / 风格参考"));
    /* 胶囊与底部参数在选中后回写文本 */
    const pills={pillColor:"配色",pillStyle:"风格"};
    Object.keys(pills).forEach(k=>{ const el=$(k); if(el) el.onclick=()=>{ el.classList.toggle("on"); toast(pills[k]+"已切换（后续模型接入）"); }; });
    const imgBtn=$("pillImg"); if(imgBtn) imgBtn.onclick=()=>{ const f=document.createElement("input"); f.type="file"; f.accept="image/*"; f.onchange=()=>{ if(f.files[0]){ const r=new FileReader(); r.onload=()=>{ refImage=r.result; const rb=$("refBadge"); if(rb){ rb.classList.add("on"); const rt=$("refThumb"); if(rt) rt.src=r.result; } }; r.readAsDataURL(f.files[0]); } }; f.click(); };
    const plusBtn=$("jmPlus"); if(plusBtn) plusBtn.onclick=()=>{ const h=$("jmHidden"); if(h) h.classList.toggle("on"); };
    const atBtn=$("jmAt"); if(atBtn) atBtn.onclick=()=>$("prompt").focus();
    const at2=$("jmAt2"); if(at2) at2.onclick=()=>$("prompt").focus();
    const starBtn=$("jmStar"); if(starBtn) starBtn.onclick=()=>toast("灵感：从提示词库或历史作品引用（后续接入）");
  }

  /* ---------- 提示词库（三级结构：一级分类 → 分类组 → 子项，对齐 Moke 站提示词库二级目录） ---------- */
  const PROMPT_LIB=[
    {id:"image",name:"图像",groups:[
      {id:"pc",name:"摄影与构图",c1:"#1d3f8f",c2:"#0d1c46",subs:["摄影·镜头","摄影·光线","摄影·色彩","摄影·材质","摄影·构图"],items:[
        {sub:"摄影·镜头",t:"24mm 广角夜街",d:"强透视、边缘拉伸，霓虹实用光，胶片颗粒",p:"电影剧照，霓虹夜街，潮湿夜色，青红撞色，广角畸变贴近面孔，拥挤的亚洲夜市，霓虹招牌作为实用光源，shot on a 24mm lens，胶片颗粒，高对比，2.39:1，no clean digital sharpness, no CGI look"},
        {sub:"摄影·镜头",t:"18mm 史诗地景",d:"超广角夸张纵深，晨雾尘埃，层叠剪影",p:"史诗地景，低角度仰拍远古巨石建筑，18mm 超广角夸张透视纵深，晨雾与尘埃被逆光穿透，层叠剪影，渺小人物作为尺度参照，电影级真实感，16:9，胶片颗粒"},
        {sub:"摄影·镜头",t:"85mm 肖像压缩",d:"中长焦浅景深，真实皮肤质感，侧逆光",p:"肖像特写，85mm 中长焦浅景深，面部占画面三分之二，柔和侧逆光勾勒轮廓，真实皮肤毛孔、细纹与细微瑕疵，背景虚化为暖色光斑，电影剧照，2.39:1"},
        {sub:"摄影·镜头",t:"135mm 远距压缩",d:"极致压缩，巨物与人的关系",p:"135mm 长焦压缩远景，远处巨物被拉到人物身后，人物极小作为尺度参照，极浅景深，层叠剪影，黄昏暖调，电影剧照，16:9"},
        {sub:"摄影·光线",t:"硬单光源",d:"明暗对照，深阴影，戏剧张力",p:"Hard single key light，单侧光源，人物半边脸陷入深阴影，强烈明暗对照，空气中可见尘埃，背景纯黑，85mm，高对比，电影剧照，2.39:1"},
        {sub:"摄影·光线",t:"金色时刻逆光",d:"低角度夕阳，发丝轮廓光，暖雾",p:"Golden hour backlight，低角度夕阳从背后射入，发丝与肩膀产生轮廓光，空气中有暖色薄雾与光晕，暖橙色调，中景，浅景深，35mm 胶片，16:9"},
        {sub:"摄影·色彩",t:"黑白高对比",d:"单光源硬阴影，经典黑白电影",p:"Black and white cinematic still，单侧硬光源产生强烈明暗对照，深阴影占画面一半，烟雾在光束中可见，50mm，胶片颗粒，高对比，2.39:1，no color"},
        {sub:"摄影·材质",t:"金属微距质感",d:"金属反射，浅景深，商业级",p:"产品微距摄影，金属表面反射冷色环境光，边缘高光锐利，浅景深，暗色背景，工业设计感，棚拍布光，高清细节，方形构图"},
        {sub:"摄影·构图",t:"极简负空间",d:"主体偏置，大面积留白，克制",p:"极简摄影，单一主体置于画面右下三分之一，大面积负空间，柔和渐变背景，克制低饱和色，宁静，方形构图"},
        {sub:"摄影·构图",t:"建筑仰角几何",d:"低角度，重复结构，天空留白",p:"建筑摄影，低角度仰拍，强调几何线条与重复结构，大片天空留白，硬光高对比，极简构图，16:9"}
      ]},
      {id:"light",name:"光影与氛围",c1:"#b07a1e",c2:"#3d2606",subs:["光影·氛围","光影·光位","光影·光质"],items:[
        {sub:"光影·氛围",t:"冷夜车内",d:"仪表盘实用光，窗外雨夜霓虹",p:"夜间车内景，仪表盘与中控台发出冷蓝色实用光源，窗外是模糊的雨夜霓虹，人物侧脸被车内微光描绘，浅景深，85mm，高对比低饱和，电影剧照，2.39:1"},
        {sub:"光影·氛围",t:"冷月暖室",d:"窗外冷月光，室内暖灯，经典夜景对比",p:"冷月光从窗外射入与室内暖色台灯形成冷暖对比，人物站在窗前形成剪影，室内细节在暖光中可见，50mm，电影剧照，16:9"},
        {sub:"光影·氛围",t:"雨夜车窗反射",d:"雨痕玻璃，街灯反射，迷离层次",p:"雨夜车窗，玻璃布满雨痕与反射街灯，人物轮廓透过水珠变形，双重层次叠加，冷青与暖橙撞色，50mm，浅景深，胶片颗粒，电影剧照，16:9"},
        {sub:"光影·光位",t:"过肩框景光",d:"门框遮挡，画中画，隐秘见证",p:"过肩取景与门框遮挡，画中画构图，前景处于暗部，主体被侧后方窗光照亮，隐秘与见证的氛围，50mm，浅景深，电影剧照"},
        {sub:"光影·光位",t:"底光压迫",d:"下方硬光，阴影向上，不安",p:"底光照明，硬光从下方打亮面孔，阴影向上延伸，形成不安与压迫感，背景纯黑，50mm，高对比，电影剧照，2.39:1"},
        {sub:"光影·光质",t:"体积光丁达尔",d:"光束穿透烟雾，神圣感，纵深",p:"Volumetric light，强光束从高窗斜射穿透烟雾与尘埃，形成清晰丁达尔光柱，地面有光斑，深色环境衬托，广角纵深，电影感，16:9"},
        {sub:"光影·光质",t:"阴天柔光",d:"顶部均匀散射，低对比，克制",p:"Overcast soft light，顶部均匀散射光，无明显硬阴影，低对比，色彩克制偏冷灰，面部细节柔和，中景，50mm，写实电影感，16:9"}
      ]},
      {id:"style",name:"摄影与艺术风格",c1:"#a8324a",c2:"#3a0a17",subs:["摄影·电影","摄影·胶片","摄影·3D","摄影·插画","摄影·概念","摄影·动漫","摄影·商业","摄影·国风","摄影·写实","摄影·纯艺术"],items:[
        {sub:"摄影·电影",t:"雨后旧城书店",d:"35mm 胶片，冷窗光暖台灯，克制的墨绿琥珀",p:"A cinematic photograph, Arri 65mm camera, Cooke anamorphic lenses, analog film stock, 雨后旧城书店，穿深棕色工作围裙的修复师低头观察手中灰白旧信封，桌面有修复工具和湿伞，冷色窗光与暖色台灯对照，人物位于画面左三分之一，书架通道延伸至有雨痕的后窗，shot on a 35mm lens，安静而悬疑的电影剧照，16:9，克制的墨绿与琥珀色，no clean digital sharpness, no CGI look, no poster composition"},
        {sub:"摄影·电影",t:"霓虹夜街美学",d:"Neon Asian Nightscape，潮湿夜色，青红撞色",p:"Neon Asian Nightscape，霓虹灯下潮湿的亚洲夜色，青红撞色，招牌光映在积水路面，雾气弥漫，广角，胶片颗粒，电影剧照，2.39:1"},
        {sub:"摄影·胶片",t:"叠帧拖影",d:"Step-Printing Smear，动作残影",p:"Step-Printing Smear，印片机叠帧拖影效果，人物动作产生多层残影，画面轻微错位，迷离失焦，暖黄与冷蓝交错，电影剧照，16:9"},
        {sub:"摄影·胶片",t:"怀旧琥珀",d:"60 年代香港，暖黄褪色",p:"Nostalgic Amber & 1960s Hong Kong，怀旧黄调，六十年代香港街景，老式招牌与霓虹，胶片颗粒与褪色感，暖琥珀主色，35mm，电影剧照"},
        {sub:"摄影·3D",t:"3D 渲染角色",d:"盲盒质感，PBR 材质，柔和棚光",p:"3D 渲染角色，盲盒玩具质感，PBR 材质，柔和三点棚光，圆润造型，纯色渐变背景，Octane 渲染，高清细节，方形构图"},
        {sub:"摄影·插画",t:"扁平矢量插画",d:"无描边，双色块，大量留白",p:"扁平矢量插画，无描边，双色块造型，几何块面构成，大量留白，米白背景，友好简洁，方形构图"},
        {sub:"摄影·概念",t:"场景气氛图",d:"大气透视，光线方向，世界观暗示",p:"场景气氛图，广阔环境中一组建筑与人物剪影，明确的光线方向与大气透视，色调统一，暗示世界观的细节，电影概念设计，21:9"},
        {sub:"摄影·动漫",t:"赛璐璐动画风",d:"清晰线稿，平涂，发光高光",p:"日本动画赛璐璐风格，清晰线稿，平涂上色，眼睛高光，柔和背景虚化，天空与云层，16:9"},
        {sub:"摄影·商业",t:"商业肖像",d:"柔和自然光，浅景深，暖调肤色",p:"商业肖像摄影，柔和自然光从侧前方照射，浅景深虚化背景，暖调肤色，极简背景，专业棚拍，85mm，高清"},
        {sub:"摄影·国风",t:"国风水墨山水",d:"远山层叠，留白，淡墨纸纹",p:"国风水墨山水，远山层叠，留白构图，淡墨色调，纸纹质感，东方意境，无人，横幅，宣纸肌理"},
        {sub:"摄影·写实",t:"写实产品场景",d:"金属质感，科技光效，深色背景",p:"写实产品摄影，金属外壳设备，蓝色科技光效，深色背景，产品摄影棚布光，高清细节，景深虚化，方形"},
        {sub:"摄影·纯艺术",t:"双重曝光梦境",d:"Double Exposure，层叠影像",p:"Double Exposure & Dream Layers，人物轮廓内叠加城市与水面影像，双重曝光形成梦境层次，柔焦，冷蓝与暖橙过渡，电影剧照，16:9"}
      ]},
      {id:"charnarr",name:"角色与叙事",c1:"#7a3a9e",c2:"#2a1140",subs:["角色·人物","角色·服装","角色·场景","角色·故事","角色·身份","角色·表情","角色·道具"],items:[
        {sub:"角色·人物",t:"角色三视图",d:"正面/侧面/背面，白底转面，服装道具完整",p:"角色三视图，同一角色正面、侧面、背面三个角度并排，纯白背景，全身站姿，服装与道具细节完整，等距光照无明显阴影，设定稿风格，清晰轮廓，16:9"},
        {sub:"角色·人物",t:"角色设定卡",d:"年龄气质、服装材质、随身道具",p:"角色设定卡，人物半身像居中，右侧列出年龄、气质、职业、服装材质与随身道具的视觉细节，暗灰背景，柔和棚拍光，写实渲染，设定稿排版，16:9"},
        {sub:"角色·服装",t:"服装细节特写",d:"面料纹理，磨损痕迹，金属扣件",p:"角色服装细节特写，聚焦外套面料纹理、缝线、磨损边缘与金属扣件，浅景深，侧光强调材质，背景虚化，写实，微距质感，16:9"},
        {sub:"角色·场景",t:"群像站位",d:"五人群体，前后层次，统一光调",p:"五人角色群像，前后两层站位形成纵深，统一服装色系但各自细节不同，中性背景，柔和大面积光源，中景全身，电影海报式构图，16:9"},
        {sub:"角色·故事",t:"反派角色",d:"压迫感轮廓，暗色服装，不祥光效",p:"反派角色设定，高挑压迫感轮廓，深色多层服装带金属配件，面部大半隐于阴影，只有眼睛被冷光点亮，低角度仰拍强化威胁感，暗调背景，写实电影感，2.39:1"},
        {sub:"角色·身份",t:"拟人化动物",d:"动物特征+人类姿态，工装与配饰",p:"拟人化动物角色设定，保留动物头部特征与尾巴，身体为人类比例穿着工装外套与战术裤，站立姿态，两个角度展示，中性灰背景，立体渲染，商品级质感"},
        {sub:"角色·表情",t:"压抑的沉默",d:"下颌收紧，眼神回避，柔和侧光",p:"人物特写，压抑的沉默，下颌微微收紧，眼神回避镜头，嘴唇紧抿，面部肌肉细微紧张，柔和侧光，浅景深，85mm，电影剧照，2.39:1"},
        {sub:"角色·道具",t:"随身道具陈列",d:"道具与角色关系，背景虚化",p:"角色随身道具陈列，道具按使用顺序平铺，旁边有角色手部入画作为尺度与关系提示，中性背景，柔和顶光，写实细节，16:9"}
      ]},
      {id:"charact",name:"角色与表演",c1:"#4a5a9e",c2:"#131a3a",subs:["角色·表情","角色·情绪","角色·动作","角色·台词"],items:[
        {sub:"角色·表情",t:"挑衅的笑",d:"单侧嘴角，直视，硬光",p:"人物特写，挑衅的笑，单侧嘴角上扬，眼神直视镜头，硬光从下方打亮，阴影向上，不安氛围，50mm，电影剧照，2.39:1"},
        {sub:"角色·情绪",t:"克制的悲伤",d:"泪光，颤抖嘴角，低饱和",p:"人物特写，克制的悲伤，眼眶含泪未落，嘴角轻微颤抖，低饱和冷调，柔和逆光，85mm，浅景深，电影剧照"},
        {sub:"角色·情绪",t:"爆发的愤怒",d:"面部紧绷，青筋，强烈侧光",p:"人物特写，爆发的愤怒，面部肌肉紧绷，颈侧青筋可见，眼神直视，强烈侧光制造硬阴影，背景暗，高对比，85mm，电影剧照"},
        {sub:"角色·动作",t:"疲惫的凝视",d:"眼周疲劳，肩线下垂，冷顶光",p:"人物半身，疲惫的凝视，眼周有疲劳痕迹，肩膀下垂，眼神失焦，冷色顶光，浅景深，50mm，写实电影感，2.39:1"},
        {sub:"角色·台词",t:"对话双人过肩",d:"过肩构图，一方虚化，情绪对峙",p:"双人对话过肩镜头，前景人物肩部虚化，焦点在对面人物的表情上，室内暖色实用光，浅景深，50mm，电影剧照，2.39:1"}
      ]},
      {id:"post",name:"后期与特效",c1:"#3a6e8e",c2:"#0a2233",subs:["后期·合成","后期·调色","后期·特效","后期·修复"],items:[
        {sub:"后期·调色",t:"青橙电影调色",d:"teal-orange，肤色暖，阴影青",p:"电影调色，青橙对比（teal and orange），肤色保持暖橙，阴影偏青蓝，高光柔和滚降，胶片颗粒，2.39:1，电影剧照"},
        {sub:"后期·调色",t:"低饱和北欧犯罪",d:"muted，冷灰，高对比暗调",p:"低饱和北欧犯罪片调色，冷灰蓝色调，高对比暗部，肤色偏冷，克制的绿灰色，35mm 胶片颗粒，电影剧照，2.39:1"},
        {sub:"后期·合成",t:"双重曝光合成",d:"两层影像叠加，柔焦过渡",p:"双重曝光合成，人物剪影内叠加城市天际线与水面倒影，两层影像以柔焦过渡，冷蓝与暖橙，电影海报感，16:9"},
        {sub:"后期·特效",t:"体积光与光晕",d:"halation，镜头光晕，薄雾",p:"后期光效，高光处 halation 光晕溢出，镜头轻微耀斑，空气中薄雾，暖色氛围，胶片质感，电影剧照，2.39:1"},
        {sub:"后期·修复",t:"老照片修复质感",d:"划痕，褪色，颗粒，轻度模糊",p:"老照片风格，边缘轻微划痕与褪色，颗粒感，轻度模糊与暗角，暖褐主色，怀旧氛围，方形构图"}
      ]},
      {id:"props",name:"道具与展示",c1:"#6e5a1e",c2:"#2a2206",subs:["道具·产品","道具·静物","道具·场景","道具·展示","道具·材质"],items:[
        {sub:"道具·产品",t:"金属质感产品",d:"冷光反射，工业设计",p:"产品摄影，金属外壳设备，表面反射冷色环境光，边缘高光锐利，工业设计感，深灰背景，棚拍布光，高清细节，方形"},
        {sub:"道具·静物",t:"旧信封与湿伞",d:"灰白信封，未开启，雨痕",p:"静物特写，桌面上一封灰白色未开启的旧信封与一把带水痕的湿伞，冷色窗光，信封边缘微卷，浅景深，安静而悬疑，50mm，16:9"},
        {sub:"道具·场景",t:"东方茶器",d:"陶土质感，蒸汽，暖光",p:"静物摄影，东方陶土茶器置于木桌，杯口升起细微蒸汽，暖色侧光，材质粗糙有手感，背景虚化，留白构图，50mm"},
        {sub:"道具·展示",t:"机械零件陈列",d:"俯拍平铺，精密排列",p:"俯拍平铺，精密机械零件按大小整齐排列，金属质感与螺丝细节清晰，中性灰背景，均匀柔光，极简秩序感，16:9"},
        {sub:"道具·材质",t:"磨损工具特写",d:"手部，磨损细节，浅景深",p:"道具特写，一双粗糙的手握着使用多年的工具，金属表面有磨损与油污，浅景深，柔和侧光，背景虚化为工作台，写实，85mm，16:9"}
      ]},
      {id:"story",name:"故事与叙事",c1:"#8e3a1e",c2:"#3a1406",subs:["故事·剧本","故事·分镜","故事·情节"],items:[
        {sub:"故事·剧本",t:"单镜头设定",d:"景别+运镜+光线+动作",p:"雨夜，女主在出租车后座回望，司机从后视镜里看她。中景过肩，缓慢推镜，仪表盘冷蓝实用光，窗外霓虹虚化，35mm，电影剧照，2.39:1"},
        {sub:"故事·分镜",t:"三镜头短片",d:"建立—推进—收束",p:"三镜头短片分镜：①大远景建立雨夜城市，②中景人物走入书店门廊，③特写手推开木门。统一冷青色调，35mm，电影剧照，三个画面并排，16:9"},
        {sub:"故事·情节",t:"悬疑开场",d:"遮挡，局部信息，不安构图",p:"悬疑开场，前景遮挡只露出局部信息，人物背对镜头站在走廊尽头，顶部单光源产生长阴影，不安构图，广角，电影剧照，2.39:1"},
        {sub:"故事·情节",t:"情感高潮",d:"近景，逆光，情绪峰值",p:"情感高潮，人物近景，逆光形成轮廓，眼中含光，背景是模糊的暖色光斑，情绪峰值的一瞬，85mm，浅景深，电影剧照，2.39:1"}
      ]},
      {id:"assets",name:"美术资产",c1:"#2a6e3a",c2:"#0a2a14",subs:["美术·资产","美术·场景","美术·角色","美术·道具","美术·UI","美术·界面"],items:[
        {sub:"美术·资产",t:"几何字母标",d:"字母构成图形，科技蓝单色，留白",p:"极简几何字母标，品牌首字母构成图形，科技蓝单色，纯白背景，大量留白，扁平矢量，标志设计感，适合缩略识别"},
        {sub:"美术·资产",t:"企业字构标识",d:"中文字符几何化，圆角笔画，深蓝",p:"企业 logo 设计，中文字符几何化构成，圆角笔画，深蓝主色，白色底，专业克制，适合缩略识别，矢量扁平"},
        {sub:"美术·角色",t:"IP 吉祥物",d:"圆头圆身，双色块，正面坐姿",p:"可爱扁平风的品牌吉祥物，圆头圆身，双色块造型，正面坐姿，友好表情，无描边，无渐变，米白背景，大量留白"},
        {sub:"美术·角色",t:"扁平熊猫 IP",d:"熊猫捧茶杯，蒸汽化光线",p:"圆滚滚的卡通熊猫端坐，双手捧着科技蓝小茶杯，杯口蒸汽化为一道淡蓝光线，扁平极简矢量，米白背景，大量留白，无描边无渐变"},
        {sub:"美术·场景",t:"科幻载具概念",d:"工业设计，结构分解，冷蓝轮廓光",p:"科幻载具概念设计，工业设计语言，结构分解视角展示推进器与舱体，深色渐变背景，冷蓝轮廓光，写实渲染，16:9"},
        {sub:"美术·道具",t:"道具概念设计",d:"结构说明，材质标注，多角度",p:"道具概念设计稿，同一道具的正视、侧视、俯视三角度并排，标注材质与结构，中性灰背景，柔和棚光，写实渲染，16:9"},
        {sub:"美术·UI",t:"暗色 UI 界面",d:"深色卡片，细线分割，蓝色强调",p:"暗色 UI 界面设计，深色卡片与细线分割，单一科技蓝强调色，等宽字体数字，克制留白，高保真界面稿，16:9"},
        {sub:"美术·界面",t:"App 界面稿",d:"移动端，卡片列表，圆角",p:"移动端 App 界面稿，卡片式列表，大圆角，柔和阴影，深色主题，单一强调色，清晰层级，9:16"}
      ]},
      {id:"pro",name:"专业服务与创作",c1:"#5e3a8e",c2:"#1e0a3a",subs:["专业·摄影指导","专业·灯光师","专业·导演","专业·AI","专业·视效"],items:[
        {sub:"专业·摄影指导",t:"摄影指导方案",d:"镜头组、焦段、光比、调色",p:"作为摄影指导输出方案：镜号、景别、焦段、机位高度、光比与光源方向、调色方向。保持同一场景内光线关系连贯，避免正打平光。"},
        {sub:"专业·灯光师",t:"布光方案",d:"主光、辅光、轮廓光、实用光",p:"作为灯光师输出布光方案：主光方向与色温、辅光比例、轮廓光位置、实用光源清单，说明每个光源的作用与遮挡关系。"},
        {sub:"专业·导演",t:"导演阐述",d:"故事焦点、情绪曲线、镜头节奏",p:"作为导演输出阐述：本场的叙事焦点、情绪曲线、镜头节奏与关键调度，指出必须被看清的信息与可以留白的部分。"},
        {sub:"专业·AI",t:"提示词工程审校",d:"八段式结构，负面项一致，去堆砌",p:"作为提示词工程师审校：按八段式（景别/主体/环境/光线/焦段/调色/质感/画幅）逐项检查，删除形容词堆叠，确保负面项与正面描述不冲突。"},
        {sub:"专业·视效",t:"视效拆解",d:"实拍层、合成层、特效层",p:"作为视效指导拆解镜头：实拍层需要什么素材、合成层需要什么元素、特效层需要什么模拟，说明各层的边缘处理与光比匹配。"}
      ]}
    ]},
    {id:"video",name:"视频",groups:[
      {id:"vidgen",name:"视频生成",c1:"#1e5a7a",c2:"#062a3a",subs:["视频·文生","视频·图生","视频·运镜","视频·转场"],items:[
        {sub:"视频·文生",t:"雨夜缓推",d:"缓慢推镜，雨滴落下，霓虹反射",p:"雨夜街道，镜头缓慢向前推进，雨滴持续落下，霓虹在积水中反射晃动，人物背影逐渐清晰，35mm，电影感运镜，8 秒"},
        {sub:"视频·图生",t:"人物轻微转头",d:"基于分镜图，轻微动作，保持构图",p:"以参考图为第一帧，人物缓慢转头看向镜头，发丝轻动，背景雨丝持续，镜头固定不动，保持原构图与光比，5 秒"},
        {sub:"视频·运镜",t:"环绕主体",d:"环绕运镜，主体居中，背景旋转",p:"环绕运镜，镜头围绕主体旋转 180 度，主体保持居中，背景产生视差旋转，中等速度，稳定器拍摄，6 秒"},
        {sub:"视频·转场",t:"光影擦除转场",d:"前景遮挡擦除，自然过渡",p:"转场镜头，前景人物肩部扫过画面完成擦除，下一场景从同一方向进入，光线方向保持连续，自然过渡，3 秒"}
      ]}
    ]},
    {id:"anim",name:"动画",groups:[
      {id:"anim",name:"动画",c1:"#7a5a1e",c2:"#2a1e06",subs:["动画·2D","动画·3D","动画·动作","动画·镜头"],items:[
        {sub:"动画·2D",t:"2D 赛璐璐镜头",d:"清晰线稿，平涂，背景虚化",p:"2D 动画镜头，赛璐璐上色，清晰线稿，人物平涂，背景为柔和渐变并虚化，镜头缓慢横移，日本动画质感，16:9"},
        {sub:"动画·3D",t:"3D 角色动画",d:"PBR 材质，柔和棚光，稳定节奏",p:"3D 角色动画，PBR 材质，柔和三点棚光，角色做出自然的呼吸与微小重心变化，镜头固定，稳定帧率，16:9"},
        {sub:"动画·动作",t:"动作连招",d:"预备—发力—收势，动态模糊",p:"动画动作设计，预备动作清晰，发力瞬间有动态模糊与速度线，收势稳定，重心变化合理，侧面视角，24 帧节奏，16:9"},
        {sub:"动画·镜头",t:"动画镜头调度",d:"跟随移动，轻微手持",p:"动画镜头调度，镜头跟随角色横向移动，轻微手持晃动，前景元素快速掠过制造速度感，广角，16:9"}
      ]}
    ]},
    {id:"storyboard",name:"故事与分镜",groups:[
      {id:"sb",name:"故事与分镜",c1:"#8e5a1e",c2:"#3a2006",subs:["故事·剧本","故事·分镜","故事·情节"],items:[
        {sub:"故事·剧本",t:"三幕短片大纲",d:"人物小传，三幕结构，分场",p:"作为编剧输出三幕短片大纲：人物小传、三幕结构（建置/对抗/解决）、分场列表，每场含地点、冲突与钩子，总时长 3 分钟。"},
        {sub:"故事·分镜",t:"分镜表结构",d:"镜号、景别、运镜、画面、时长",p:"输出分镜表：镜号、景别、运镜、画面描述、台词、时长。画面描述需可直接转成生图提示词，包含主体、构图、光线。"},
        {sub:"故事·情节",t:"悬念埋设",d:"信息不对称，误导，回收",p:"设计悬念：明确观众比角色多知道什么、少知道什么，安排一次误导与一次信息回收，说明每个节点对应的镜头语言。"}
      ]}
    ]},
    {id:"text",name:"文本",groups:[
      {id:"txt",name:"文本",c1:"#3a5a7a",c2:"#0a1e2a",subs:["文本·文案","文本·脚本","文本·台词"],items:[
        {sub:"文本·文案",t:"产品文案",d:"卖点提炼，一句话主张，克制",p:"为产品撰写文案：提炼三个核心卖点，给出一句话主张，语气克制不夸张，避免形容词堆叠，适配电商详情页首屏。"},
        {sub:"文本·脚本",t:"短视频脚本",d:"钩子，展开，收束，时长控制",p:"撰写 60 秒短视频脚本：前 3 秒钩子、中段展开（三个信息点）、结尾收束与行动号召，标注每段对应画面。"},
        {sub:"文本·台词",t:"人物台词",d:"口语化，符合身份，潜台词",p:"为角色撰写台词：口语化，符合年龄与职业身份，每句带潜台词，避免直白解释情绪，控制在 30 字内。"}
      ]}
    ]},
    {id:"game",name:"游戏",groups:[
      {id:"game",name:"游戏",c1:"#1e6e4a",c2:"#062a1a",subs:["游戏·角色","游戏·场景","游戏·道具","游戏·UI","游戏·原画"],items:[
        {sub:"游戏·角色",t:"游戏角色原画",d:"三视图，装备分层，剪影清晰",p:"游戏角色原画，正面与侧面三视图，装备按层分解（外衣/护甲/配件），剪影清晰可辨，中性背景，均匀光，写实渲染，16:9"},
        {sub:"游戏·场景",t:"游戏场景概念",d:"关卡视线引导，地标，可玩性",p:"游戏场景概念设计，明确的关卡视线引导，一至两个地标建筑，可识别的高低差与通路，大气透视，电影级构图，21:9"},
        {sub:"游戏·道具",t:"游戏道具图标",d:"等距视角，材质区分，深色底",p:"游戏道具图标，等距俯视角度，材质区分清晰（金属/皮革/木材），轻微高光，深色渐变背景，统一光源，方形构图"},
        {sub:"游戏·UI",t:"游戏 UI 界面",d:"HUD 布局，信息层级，克制装饰",p:"游戏 HUD 界面设计，信息分区明确（生命/技能/小地图），克制的装饰边框，暗色底配单一强调色，16:9"},
        {sub:"游戏·原画",t:"Boss 原画",d:"体量压迫，剪影独特，光源戏剧",p:"Boss 角色原画，巨大体量产生压迫感，独特剪影，戏剧性顶光，暗色环境，细节集中在头部与武器，写实渲染，21:9"}
      ]}
    ]},
    {id:"music",name:"音乐",groups:[
      {id:"music",name:"音乐",c1:"#6e3a7a",c2:"#260a2a",subs:["音乐·风格","音乐·情绪","音乐·乐器","音乐·节奏"],items:[
        {sub:"音乐·风格",t:"电影配乐风格",d:"弦乐铺底，克制，悬疑",p:"电影配乐风格：低音弦乐持续铺底，中段加入轻微不协和音程制造悬疑，避免旋律化主导，整体克制，2 分钟。"},
        {sub:"音乐·情绪",t:"潮湿忧郁",d:"缓慢，低频，雨声采样",p:"情绪为潮湿忧郁：缓慢节拍（60bpm），低频为主，混入雨声与远处车流采样，避免明亮音色，3 分钟。"},
        {sub:"音乐·乐器",t:"东方器乐",d:"古琴，箫，留白",p:"以古琴与箫为主的东方器乐编制，大量留白与呼吸，避免打击乐堆叠，自然空间混响，2 分钟。"},
        {sub:"音乐·节奏",t:"紧张推进",d:"渐强，脉冲，短促",p:"紧张推进节奏：以短促脉冲音符逐步加强，每 8 小节提升一层配器，结尾突然收束，1 分 30 秒。"}
      ]}
    ]},
    {id:"vocal",name:"人声",groups:[
      {id:"vocal",name:"人声",c1:"#7a3a5a",c2:"#2a0a1e",subs:["人声·风格","人声·情绪","人声·音色"],items:[
        {sub:"人声·风格",t:"低声呢喃式",d:"贴近麦克风，气声，私密",p:"低声呢喃式演唱风格，贴近麦克风的近距离拾音，大量气声，私密感，避免高音与炫技，2 分钟。"},
        {sub:"人声·情绪",t:"压抑克制",d:"情绪内收，尾音下沉",p:"情绪压抑克制，音量内收，句尾音下沉，避免情绪爆发，保留呼吸声与细微瑕疵，2 分钟。"},
        {sub:"人声·音色",t:"沙哑中性",d:"中低音区，沙哑质感",p:"沙哑中性音色，集中在中低音区，带轻微颗粒感，不过度修音，自然动态，2 分钟。"}
      ]}
    ]},
    {id:"sfx",name:"声音音效",groups:[
      {id:"sfx",name:"声音音效",c1:"#3a6e6e",c2:"#0a2a2a",subs:["声音·环境","声音·特效","声音·氛围"],items:[
        {sub:"声音·环境",t:"雨夜街道",d:"雨声层次，远处车流，脚步回声",p:"雨夜街道环境音：近处雨滴打在遮雨棚，中景雨声铺底，远处车流与偶尔鸣笛，人物脚步有湿地面回声，30 秒。"},
        {sub:"声音·特效",t:"金属门推开",d:"摩擦，吱呀，回响",p:"金属门被推开的音效：门轴摩擦的吱呀声，门板轻微碰撞，室内空间回响，尾音自然衰减，3 秒。"},
        {sub:"声音·氛围",t:"空房间低频",d:"低频嗡鸣，细微电流",p:"空房间氛围音：低频嗡鸣铺底，细微电流声，偶发远处水管声，整体安静但有压力，30 秒。"}
      ]}
    ]},
    {id:"digital",name:"数字人",groups:[
      {id:"digital",name:"数字人",c1:"#4a3a8e",c2:"#140a3a",subs:["数字人·形象","数字人·口播","数字人·动作"],items:[
        {sub:"数字人·形象",t:"数字人形象设定",d:"正面半身，中性表情，均匀光",p:"数字人形象设定，正面半身，中性表情，均匀柔光无硬阴影，清晰五官与发丝，纯色背景，写实渲染，16:9"},
        {sub:"数字人·口播",t:"口播镜头",d:"正面机位，轻微手势，自然节奏",p:"数字人口播镜头，正面机位与视线平齐，轻微手势配合语气，自然眨眼与呼吸，中性背景，柔和正面光，16:9"},
        {sub:"数字人·动作",t:"数字人动作",d:"站姿，自然重心，循环动作",p:"数字人全身站姿动作，自然重心交替，轻微手臂摆动，动作循环无缝，中性背景，均匀光，16:9"}
      ]}
    ]}
  ];

  /* ---------- 教程（对齐 Moke 视频教程页 + 开源代码知识体系） ---------- */
  const TUTORIALS=[
    {no:"01",badge:"基础",title:"电影化提示词公式",sub:"八段式结构：景别 → 主体 → 环境 → 光线 → 焦段 → 调色 → 质感 → 画幅",dur:"1H 20M",c1:"#1d3f8f",c2:"#0d1c46",
      steps:[
        {b:"为什么需要公式",p:"模型在缺少电影信号时，会默认输出「干净、均匀打光、对称」的素材图审美。公式的作用是逐项覆盖这些默认值。"},
        {b:"八段式结构",p:"① 景别与机位（大远景/中景/特写、低角度/高角度）② 主体与动作 ③ 环境与时间 ④ 光线（方向、光质、对比）⑤ 焦段与景深 ⑥ 调色与胶片 ⑦ 质感与氛围（颗粒、光晕、雨雾）⑧ 画幅比例。"},
        {b:"典型错误",p:"形容词堆叠（epic stunning masterpiece 不增加信息）、主体过多、没有光线方向、过度锐化、忽略画幅。"},
        {b:"实战写法",p:"A cinematic film still, medium close-up of a weary detective in a rain-soaked alley, 1980s noir city, 85mm lens at f/1.8, hard backlit streetlamp creating rim light through rain, palette of sodium orange and cold cyan, 35mm grain, 2.39:1."},
        {b:"复用建议",p:"锁定一个「风格块」（镜头+调色+颗粒），在整个镜头列表里复用，保证一致性；每次只改一个变量。"}
      ]},
    {no:"02",badge:"世界观",title:"模式 A · 世界观九方面构建",sub:"把一句灵感扩展成九个可信的视觉切面",dur:"1H 40M",c1:"#3a3a8e",c2:"#12123a",
      steps:[
        {b:"定位",p:"接收一个想法、氛围、文化或地点，展开为世界观设定，再转化为九张视觉连贯的电影静帧提示词。"},
        {b:"九个方面",p:"居民 Inhabitants / 动物 Animals / 建筑 Architecture / 地景 Landscapes / 日常 Daily Life / 迁徙运动 Travel or Motion / 声音文化 Sound or Culture / 权力张力 Power or Intensity / 肖像 Portrait。"},
        {b:"焦段分配",p:"居民 35-50mm 带环境；动物 24-35mm 群体或 100mm+ 单只压缩；建筑 18-28mm 仰角吞没；地景 18-24mm 超广角或 135mm 压缩；日常 50-85mm；迁徙 28-35mm 动态；声音 35-50mm 画中画；权力 24mm 仰角或 85-135mm 对峙；肖像 85mm。"},
        {b:"固定串",p:"相机预设：Arri 65mm + Cooke anamorphic + analog film stock；负面项：no clean digital sharpness, no CGI look, no poster composition, no centered portrait, no black bars。"},
        {b:"使用方式",p:"同一条主体描述 + 九个方面的差异词，产出九张彼此不同但世界统一的画面。"}
      ]},
    {no:"03",badge:"构图",title:"模式 C · 视觉构图九拍",sub:"同一个想法，九种不同的电影化拍法",dur:"1H 15M",c1:"#8e1e6e",c2:"#3a0830",
      steps:[
        {b:"与模式 A 的区别",p:"模式 A 变的是叙事方面（一个世界的不同切面）；模式 C 始终是同一个核心想法，变的是构图与镜头位置。"},
        {b:"九个维度",p:"角度高度（低角度贴地/平视/高角度俯瞰/鸟瞰/荷兰角）、构图结构（对角线/对称/三分法/前景遮挡/负空间）、景别距离（大远景/全景/中景/近景/局部特写）、纵深与焦段（广角夸张/长焦压缩/浅景深/深焦）、调度（主体偏置/过肩/画中画/剪影/倒影）。"},
        {b:"书写规则",p:"每条必须写出具体焦段（shot on a 18mm lens / a 100mm lens），并让焦段服务于该条的构图意图；每条都要像电影剧照，不是海报或摆拍。"},
        {b:"输出要求",p:"九条必须彼此不同，每条聚焦构图、镜头高度、主体位置、前中后景、光线、氛围与叙事。"}
      ]},
    {no:"04",badge:"风格",title:"杜可风摄影十技法",sub:"霓虹夜街到双重曝光，构建潮湿的东方影像",dur:"1H 30M",c1:"#a8324a",c2:"#3a0a17",
      steps:[
        {b:"十种技法",p:"霓虹夜街美学 / 印片机叠帧拖影 / 湿润色彩心理学 / 广角畸变贴脸 / 即兴主义 / 窗框镜面玻璃反射 / 慢门长曝光拖影 / 怀旧琥珀与六十年代香港 / 双重曝光梦境层 / 东方武侠色彩分章。"},
        {b:"选取原则",p:"每次只选 2-3 种技法组合，写成可观察的光源方向、光质、构图、景深、色彩与材质；不要把所有关键词堆进一条提示词。"},
        {b:"图片与视频差异",p:"图片描述单一可见瞬间；视频再加入主体动作、运镜与时间变化。景深、镜头运动、黑白/彩色与负面词必须与正面描述一致。"},
        {b:"常见误用",p:"只堆「电影感」而不写具体光源；同时用黑白与高饱和撞色；运镜描述与镜头焦段矛盾。"}
      ]},
    {no:"05",badge:"镜头",title:"焦段速查与镜头语言",sub:"18mm 到 135mm+，每个焦段解决什么问题",dur:"50M",c1:"#b07a1e",c2:"#3d2606",
      steps:[
        {b:"18-24mm 超广角",p:"极强透视、纵深夸张、边缘拉伸；适合史诗地景、大场面、狭窄室内、环境吞没主体。"},
        {b:"28-35mm 广角",p:"环境叙事、自然临场、轻微透视；适合建筑全景、群体迁徙、纪实性生活场景。"},
        {b:"40-50mm 标准",p:"接近人眼、透视中性；适合通用叙事镜头、单人带环境、平衡中景。"},
        {b:"65-85mm 中长焦",p:"轻压缩、悦目焦外、主体从背景剥离；适合肖像、面部特写、亲密单人、浅景深情绪。"},
        {b:"100-135mm 长焦",p:"强压缩、远背景拉近、极浅景深；适合远处主体特写、压缩巨物与人的关系。"},
        {b:"135mm+ 望远",p:"极致压缩与虚化；适合极远处巨物被拉到眼前、层叠剪影压缩。"}
      ]},
    {no:"06",badge:"角色",title:"角色三视图与一致性",sub:"让同一个角色在每一帧都长得一样",dur:"1H 05M",c1:"#7a3a9e",c2:"#2a1140",
      steps:[
        {b:"三视图的作用",p:"正面/侧面/背面同框，白底，等距光照，完整展示服装与道具，作为后续所有镜头的视觉基准。"},
        {b:"一致性约束",p:"固定三件事：①同一件服装与材质 ②同一件核心道具 ③同一光线关系。在每条提示词末尾重复这三条约束。"},
        {b:"参考图策略",p:"用三视图作为参考图（图生图），并且每次只改场景与动作，不改角色描述词。"},
        {b:"常见失败",p:"每个镜头重新描述角色导致细节漂移；参考图与文字描述冲突；光照方向不统一。"}
      ]},
    {no:"07",badge:"后期",title:"负面提示词与调色收尾",sub:"把「AI 感」压下去的最后一步",dur:"55M",c1:"#2a6e3a",c2:"#0a2a14",
      steps:[
        {b:"默认负面项",p:"no clean digital sharpness, no CGI look, no poster composition, no centered portrait, no black bars —— 这五项能显著降低素材图感。"},
        {b:"负面词的正确用法",p:"负面词必须与正面描述一致：正面说胶片颗粒，负面就不要写 no grain；正面说浅景深，负面不要写 no blur。"},
        {b:"后期顺序",p:"先在高分辨率生成，再在后期加颗粒与轻微暗角，而不是用提示词强行要求颗粒。"},
        {b:"LUT 与统一调色",p:"整套图使用同一套调色（例如 teal-orange 或 muted earth），比单张精修更能形成「一部片」的观感。"}
      ]},
    {no:"08",badge:"工作流",title:"Agent + Skill + MCP 短片全流程",sub:"从一句想法到分镜、画面、视频的完整链路",dur:"2H 16M",c1:"#1e7a6e",c2:"#06302b",
      steps:[
        {b:"整体链路",p:"想法 → LLM 扩写提示词 → 分镜拆解 → 逐镜出图 → 视频生成 → 一致性检查 → 剪辑。"},
        {b:"画布节点编排",p:"文本节点写入想法 → LLM 节点扩写 → 出图节点生成画面 → 视频节点以分镜图为参考生成动态 → 运行节点图按拓扑顺序执行。"},
        {b:"Skill 的作用",p:"把「分镜师」「世界观导演」「构图设计师」等固定角色写成系统提示词，重复调用，保证输出结构稳定。"},
        {b:"MCP 与外部能力",p:"通过 MCP 接入检索、素材库、部署在自有网关上的模型能力（如关系解析 /v1/relations），让画布不只是出图。"},
        {b:"交付检查",p:"①角色是否跨镜头一致 ②光线关系是否连贯 ③每镜是否仍有干净叙事焦点 ④负面项是否与正面一致。"}
      ]}
  ];

  const libState={lvl1:"all",group:"",sub:"",q:"",sort:"default",open:{}};

  function libItems(){
    const out=[];
    PROMPT_LIB.forEach(l1=>l1.groups.forEach(g=>{
      const c1=g.c1||"#1d3f8f", c2=g.c2||"#0d1c46";
      g.items.forEach((it,i)=>out.push(Object.assign({},it,{
        l1:l1.id,l1Name:l1.name,gid:g.id,gName:g.name,c1:c1,c2:c2,
        no:g.id.slice(0,2).toUpperCase()+"-"+String(i+1).padStart(2,"0")
      })));
    }));
    return out;
  }

  function renderLibCats(){
    const box=$("libCats"); if(!box) return;
    const all=libItems();
    let html='<div class="lib-cat'+(libState.lvl1==="all"?" on":"")+'" data-l1="all"><span>全部</span><span class="n">'+all.length+'</span></div>';
    PROMPT_LIB.forEach(l1=>{
      const total=l1.groups.reduce((s,g)=>s+g.items.length,0);
      if(!total) return;
      const on=libState.lvl1===l1.id;
      html+='<div class="lib-cat'+(on?" on":"")+'" data-l1="'+l1.id+'"><span>'+esc(l1.name)+'</span><span class="n">'+total+'</span></div>';
      if(on){
        html+='<div class="lib-groups">';
        l1.groups.forEach(g=>{
          if(!g.items.length) return;
          const open=libState.group===g.id||libState.open[g.id];
          html+='<div class="lib-group'+(open?" open":"")+'" data-g="'+g.id+'">'+
            '<div class="gh"><span>'+esc(g.name)+'</span><span class="n">'+g.items.length+'</span><span class="ar">▸</span></div>'+
            '<div class="lib-subs">'+g.subs.map(sb=>{
              const n=g.items.filter(x=>x.sub===sb).length;
              return '<div class="lib-sub'+(libState.sub===sb?" on":"")+'" data-sub="'+esc(sb)+'"><span>'+esc(sb)+'</span><span class="n">'+(n||"")+'</span></div>';
            }).join("")+'</div></div>';
        });
        html+='</div>';
      }
    });
    box.innerHTML=html;
    box.querySelectorAll(".lib-cat").forEach(el=>el.onclick=()=>{
      libState.lvl1=el.dataset.l1; libState.group=""; libState.sub="";
      renderLibCats(); renderLibChips(); renderLibCards();
    });
    box.querySelectorAll(".lib-group .gh").forEach(el=>el.onclick=e=>{
      e.stopPropagation();
      const wrap=el.parentElement, g=wrap.dataset.g;
      const willOpen=!wrap.classList.contains("open");
      libState.open[g]=willOpen;
      libState.group=willOpen?g:""; libState.sub="";
      renderLibCats(); renderLibCards();
    });
    box.querySelectorAll(".lib-sub").forEach(el=>el.onclick=e=>{
      e.stopPropagation(); libState.sub=el.dataset.sub; renderLibCats(); renderLibCards();
    });
  }

  function renderLibChips(){
    const box=$("libChips"); if(!box) return;
    const rows=[{id:"all",name:"全部"}].concat(PROMPT_LIB.filter(l=>l.groups.some(g=>g.items.length)).map(l=>({id:l.id,name:l.name})));
    box.innerHTML=rows.map(r=>'<div class="lib-chip'+(libState.lvl1===r.id?" on":"")+'" data-l1="'+r.id+'">'+esc(r.name)+'</div>').join("");
    box.querySelectorAll(".lib-chip").forEach(el=>el.onclick=()=>{
      libState.lvl1=el.dataset.l1; libState.group=""; libState.sub="";
      renderLibCats(); renderLibChips(); renderLibCards();
    });
  }

  function renderLibCards(){
    const g=$("libGrid"); if(!g) return;
    let items=libItems();
    if(libState.lvl1!=="all") items=items.filter(x=>x.l1===libState.lvl1);
    if(libState.group) items=items.filter(x=>x.gid===libState.group);
    if(libState.sub) items=items.filter(x=>x.sub===libState.sub);
    const q=libState.q.trim().toLowerCase();
    if(q) items=items.filter(x=>((x.t+" "+x.d+" "+x.p+" "+x.gName+" "+x.sub+" "+x.l1Name).toLowerCase().includes(q)));
    if(libState.sort==="az") items.sort((a,b)=>a.t.localeCompare(b.t,"zh"));
    let title="全部提示词";
    if(libState.sub) title=libState.sub;
    else if(libState.group){ const l1=PROMPT_LIB.find(l=>l.id===libState.lvl1); const gg=l1&&l1.groups.find(x=>x.id===libState.group); title=gg?gg.name:"提示词"; }
    else if(libState.lvl1!=="all"){ const l1=PROMPT_LIB.find(l=>l.id===libState.lvl1); title=l1?l1.name:"提示词"; }
    $("libTitle").textContent=title;
    $("libCount").textContent=items.length+" 条";
    if(!items.length){ g.innerHTML='<div class="lib-empty">没有匹配的提示词，换个分类或关键词试试</div>'; return; }
    g.innerHTML=items.map((it,i)=>'<div class="pcard2">'+
      '<div class="ph" style="background:linear-gradient(135deg,'+it.c1+','+it.c2+')"><span class="no">'+esc(it.no)+'</span><span class="cn">'+esc(it.sub||it.gName)+'</span></div>'+
      '<div class="pb"><div class="pt">'+esc(it.t)+'</div><div class="pd">'+esc(it.d)+'</div>'+
      '<div class="pa"><button class="pri" data-a="use" data-i="'+i+'">使用</button><button data-a="copy" data-i="'+i+'">复制</button></div></div></div>').join("");
    g.querySelectorAll("button[data-a]").forEach(b=>{
      const it=items[+b.dataset.i];
      b.onclick=()=>{
        if(b.dataset.a==="use"){ $("prompt").value=it.p; go("create"); setTimeout(()=>$("prompt").focus(),80); toast("已填入创作框："+it.t); }
        else{ const t=document.createElement("textarea"); t.value=it.p; document.body.appendChild(t); t.select(); try{ document.execCommand("copy"); toast("已复制提示词"); }catch(e){ toast("复制失败，请手动选择",true); } t.remove(); }
      };
    });
  }
  function renderPrompts(){ renderLibCats(); renderLibChips(); renderLibCards(); }
  function initLibrary(){
    const s=$("libSearch"); if(s) s.oninput=()=>{ libState.q=s.value; renderLibCards(); };
    const so=$("libSort"); if(so) so.onchange=()=>{ libState.sort=so.value; renderLibCards(); };
  }

  function renderTutorials(){
    const g=$("tutGrid"); if(!g||g.dataset.built) return; g.dataset.built="1";
    $("tutCount").textContent=String(TUTORIALS.length).padStart(2,"0");
    g.innerHTML=TUTORIALS.map((t,i)=>'<div class="tut-card">'+
      '<div class="th" style="background:linear-gradient(135deg,'+t.c1+','+t.c2+')"><span class="badge">'+esc(t.badge)+'</span><span class="tno">'+esc(t.no)+'</span></div>'+
      '<div class="tb"><div class="tt">'+esc(t.title)+'</div><div class="ts">'+esc(t.sub)+'</div><div class="td">'+esc(t.steps[0].p)+'</div>'+
      '<div class="tm"><span>'+esc(t.dur)+'</span><button data-i="'+i+'">阅读教程 →</button></div></div></div>').join("");
    g.querySelectorAll("button[data-i]").forEach(b=>b.onclick=()=>openTut(TUTORIALS[+b.dataset.i]));
    const m=$("tutModal"); if(m&&!m.dataset.bound){ m.dataset.bound="1"; m.onclick=e=>{ if(e.target===m) m.classList.remove("on"); }; }
  }
  function openTut(t){
    const dlg=$("tutDlg");
    dlg.innerHTML='<button class="x" id="tutX">×</button><h3>'+esc(t.no)+" · "+esc(t.title)+'</h3><div class="meta">'+esc(t.badge)+" · "+esc(t.dur)+" · "+esc(t.sub)+'</div>'+
      t.steps.map(s=>'<div class="step"><b>'+esc(s.b)+'</b><p>'+esc(s.p)+'</p></div>').join("");
    $("tutModal").classList.add("on");
    $("tutX").onclick=()=>$("tutModal").classList.remove("on");
  }

  /* ---------- 导演台（MOKE 知识库） ---------- */
  function initDirector(){
    $("dirRun").onclick=()=>{
      const subject=$("prompt").value.trim()||"雨永不停歇的世界";
      const skill=$("dirSkillSel").value, platform=$("dirPlatformSel").value;
      const out=mokeCompose(subject,skill,platform);
      $("dirOutTitle").textContent=DIR_SKILLS[skill].name+" · "+subject.slice(0,24);
      const body=$("dirOutBody"); body.innerHTML="";
      out.split(/\n\n(?=——|\n导演技能)/).forEach(seg=>{
        if(!seg.trim()) return; const d=document.createElement("div"); d.className="dir-block";
        const lines=seg.split("\n"); const bh=document.createElement("div"); bh.className="dir-bh"; bh.textContent=lines[0].replace(/^——\s*/,"").replace(/^导演技能/,"导演技能"); d.appendChild(bh);
        const spec=document.createElement("div"); spec.className="dir-spec"; spec.textContent=lines.slice(1).join("\n"); d.appendChild(spec); body.appendChild(d); });
      $("dirOutput").classList.add("on"); toast("导演稿已展开，可在其中选用提示词"); };
    $("dirClose").onclick=()=>$("dirOutput").classList.remove("on");
    const dp=$("dePrompt");
    if(dp) dp.onclick=()=>{ $("directorBar").classList.add("on"); $("directorBar").style.display="flex"; toast("已切换到 MOKE 提示词导演"); };
    const de=$("deEdit"); if(de) de.onclick=()=>{ Stage3D.open(); };
  }

  /* ---------- 认证弹窗 ---------- */
  function initAuth(){
    let pendingOtp=null;
    $("sendCode").onclick=async()=>{
      const phone=$("phone").value.trim();
      if(!/^1\d{10}$/.test(phone)){ $("loginErr").textContent="请输入正确的 11 位手机号"; return; }
      if(!Services.isReady()){ $("loginErr").textContent="云服务尚未连接，请稍后重试"; return; }
      $("loginErr").textContent=""; $("sendCode").disabled=true; $("sendCode").textContent="发送中";
      const s=await Services.sendOtp(phone);
      $("sendCode").disabled=false; $("sendCode").textContent="获取验证码";
      if(s.error){ $("loginErr").textContent=s.error.message; return; }
      pendingOtp={phone,verificationId:s.data.verificationId,isExistingUser:s.data.isExistingUser}; toast(authMode==="register"?"验证码已发送，验证后完成注册":"验证码已发送");
    };
    $("doLogin").onclick=async()=>{
      const phone=$("phone").value.trim(), code=$("code").value.trim();
      if(!pendingOtp||pendingOtp.phone!==phone){ $("loginErr").textContent="请先为当前手机号获取验证码"; return; }
      if(!code){ $("loginErr").textContent="请输入验证码"; return; }
      $("doLogin").disabled=true; $("doLogin").textContent=authMode==="register"?"注册中…":"登录中…";
      const d=await Services.verifyOtp({phone:pendingOtp.phone,verificationId:pendingOtp.verificationId,isExistingUser:pendingOtp.isExistingUser,token:code});
      $("doLogin").disabled=false; $("doLogin").textContent=authMode==="register"?"注册并登录":"登录";
      if(d.error){ $("loginErr").textContent=d.error.message; return; }
      pendingOtp=null; toast(authMode==="register"?"注册成功，已进入画布":"登录成功"); go("canvas");
    };
    $("wxLogin").onclick=async()=>{ if(!Services.isReady()){ $("loginErr").textContent="云服务尚未连接，请稍后重试"; return; }
      const r=await Services.wechatLogin(); if(r.error){ $("loginErr").textContent=r.error.message; } };
    $("loginBtn").onclick=()=>{ $("loginErr").textContent=""; $("mask").classList.add("on"); };
    $("logoutBtn").onclick=async()=>{ await Services.signOut(); };
  }

  function renderUser(session){
    if(session&&session.user){
      const name=session.user.name||("用户"+String(session.user.id||"").slice(0,4));
      $("uname").textContent=name; $("avatar").textContent=(name[0]||"U").toUpperCase();
      $("userChip").style.display="flex"; $("loginBtn").style.display="none"; $("logoutBtn").style.display="inline-block";
      $("stateTag").textContent="已登录"; $("mask").classList.remove("on");
    }else{
      $("userChip").style.display="none"; $("loginBtn").style.display="inline-block"; $("logoutBtn").style.display="none";
      $("stateTag").textContent="未登录";
    }
  }

  /* ---------- 我的作品 / 广场 ---------- */
  async function renderWorks(rows,gid,eid,nid,own){
    const g=$(gid); g.innerHTML="";
    if(!rows||!rows.length){ $(eid).style.display="block"; if(nid) $(nid).textContent=""; return; }
    $(eid).style.display="none"; if(nid) $(nid).textContent=rows.length+" 件";
    const map=await Services.signedMap(rows.map(r=>r.image_path).filter(Boolean));
    rows.forEach(r=>{
      const url=map[r.image_path];
      const d=document.createElement("div"); d.className="card";
      d.innerHTML='<div class="thumb">'+(url?'<img src="'+esc(url)+'" alt="" loading="lazy" decoding="async">':'<span style="color:#5c6577;font-size:12px">加载失败</span>')+'</div>'+
        '<div class="card-body"><div class="p"></div><div class="m">'+esc(r.ratio||"1:1")+" · "+(r.shared?"已分享":"私有")+'</div></div>';
      d.querySelector(".p").textContent=r.prompt;
      if(own){
        const act=document.createElement("div"); act.className="card-act";
        const open=document.createElement("button"); open.className="mini"; open.textContent="上画布";
        open.onclick=()=>{ if(!url){ toast("图片未加载",true); return; } Canvas.addNode(url,r.prompt,r.id,r.pos); go("canvas"); setTimeout(()=>Canvas.fitView(),60); };
        const sh=document.createElement("button"); sh.className="mini"; sh.textContent=r.shared?"取消分享":"分享";
        sh.onclick=async()=>{ try{ await Services.setShared(r,!r.shared); r.shared=!r.shared; sh.textContent=r.shared?"取消分享":"分享"; toast(r.shared?"已分享到广场":"已取消分享"); }catch(e){ toast(e.message||"操作失败",true); } };
        const del=document.createElement("button"); del.className="mini"; del.textContent="删除";
        del.onclick=async()=>{ if(!(await Services.deleteWork(r.id))){ toast("删除失败或不是你的作品",true); return; } d.remove(); loadMine(); };
        act.appendChild(open); act.appendChild(sh); act.appendChild(del); d.appendChild(act);
      }
      g.appendChild(d);
    });
  }
  async function loadMine(){ const s=Services.getSession(); if(!s||!s.user) return;
    try{ await renderWorks(await Services.listWorks(true),"mineGrid","mineEmpty","mineN",true); }catch(e){ toast("读取作品失败："+e.message,true); } }
  async function loadGallery(){ try{ await renderWorks(await Services.listWorks(false),"galGrid","galEmpty","galN",false); }catch(e){} }

  /* ---------- 设置 ---------- */
  function initSettings(){
    const cfg=Config.get();
    $("engineSel").value=cfg.engine; $("apiBase").value=cfg.apiBase; $("apiKey").value=cfg.apiKey;
    $("apiModel").value=cfg.apiModel; $("llmSel").value=cfg.llm; $("shareSel").value=cfg.share||"private";
    $("comfyBase").value=cfg.comfyBase||"http://127.0.0.1:8188"; $("comfyDiffusion").value=cfg.comfyDiffusion||"moss_image_sft_int8_convrot.safetensors"; $("comfyTextEncoder").value=cfg.comfyTextEncoder||"qwen3.5_9b_int8_convrot.safetensors"; $("comfyVae").value=cfg.comfyVae||"flux2-vae.safetensors";
    $("agentApiBase").value=cfg.agentApiBase||""; $("agentApiKey").value=cfg.agentApiKey||""; $("agentApiModel").value=cfg.agentApiModel||""; $("agentApiProtocol").value=cfg.agentApiProtocol||"responses";
    $("videoProtocol").value=cfg.videoProtocol||"openai";
    $("videoApiBase").value=cfg.videoApiBase||""; $("videoApiPath").value=cfg.videoApiPath||"/videos/generations"; $("videoApiModel").value=cfg.videoApiModel||"";
    $("videoApiKey").value=cfg.videoApiKey||""; $("videoResolution").value=cfg.videoResolution||"768P";
    const syncVideoHint=()=>{
      const protocol=$("videoProtocol").value,ark=protocol==="ark",h3=protocol==="minimax-h3";
      $("videoApiHint").textContent=ark?"使用火山方舟原生任务接口 /contents/generations/tasks；模型 ID 使用 doubao-seedance-…；参考帧需公网 URL。":h3?"MiniMax H3 原生 API：POST /v2/video_generation，查询 /v2/query/video_generation/{task_id}。默认官方国内端点；图片参考需公网 URL。":"兼容模式使用自定义创建路径；不同服务商的请求/查询协议可能不同，请核对服务端文档。";
      $("videoApiPath").disabled=ark||h3; $("videoApiKey").closest(".field").style.display=h3?"block":"none"; $("videoResolutionWrap").style.display=h3?"block":"none";
      $("h3Links").style.display=h3?"block":"none";
      if(h3){
        if(!$("videoApiBase").value.trim()) $("videoApiBase").value="https://api.minimax.cn";
        if(!$("videoApiModel").value.trim()) $("videoApiModel").value="MiniMax-H3";
        const mdl=$("videoApiModel").value, lite=mdl==="MiniMax-H3-Lite"||mdl==="MiniMax-H3-Max", fast=mdl==="MiniMax-H3-Highspeed";
        [...$("videoResolution").options].forEach(o=>{o.disabled=(o.value==="2K"&&(lite||fast))||(o.value==="480P"&&(!lite));});
        if($("videoResolution").selectedOptions[0]?.disabled) $("videoResolution").value="768P";
      }
    };
    $("videoProtocol").onchange=syncVideoHint; $("videoApiModel").addEventListener("input",syncVideoHint); $("videoApiModel").addEventListener("change",syncVideoHint); syncVideoHint();
    const syncProviderBox=()=>{ $("customBox").style.display=$("engineSel").value==="custom"?"block":"none"; $("comfyBox").style.display=$("engineSel").value==="comfyui"?"block":"none"; };
    syncProviderBox(); $("engineSel").onchange=syncProviderBox;
    $("checkComfy").onclick=async()=>{const status=$("comfyStatus");status.textContent="连接中…";const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),7000);try{const r=await fetch(($("comfyBase").value.trim()||"http://127.0.0.1:8188").replace(/\/+$/,"")+"/system_stats",{signal:ctl.signal});if(!r.ok)throw new Error("HTTP "+r.status);await r.json();status.textContent="ComfyUI 已连接";status.style.color="#63d99b";}catch(e){status.textContent=e.name==="AbortError"?"连接超时":"连接失败：检查服务、地址与 CORS";status.style.color="#ff8b84";}finally{clearTimeout(timer);}};
    $("saveSet").onclick=()=>{
      Config.set({ engine:$("engineSel").value, apiBase:$("apiBase").value.trim(), apiKey:$("apiKey").value.trim(),
        apiModel:$("apiModel").value.trim(), llm:$("llmSel").value, share:$("shareSel").value,
        comfyBase:$("comfyBase").value.trim().replace(/\/+$/, ""),comfyDiffusion:$("comfyDiffusion").value.trim(),comfyTextEncoder:$("comfyTextEncoder").value.trim(),comfyVae:$("comfyVae").value.trim(),
        videoApiBase:$("videoApiBase").value.trim(), videoApiPath:$("videoApiPath").value.trim()||"/videos/generations", videoApiModel:$("videoApiModel").value.trim(),videoProtocol:$("videoProtocol").value,videoApiKey:$("videoApiKey").value.trim(),videoResolution:$("videoResolution").value,
        agentApiBase:$("agentApiBase").value.trim().replace(/\/+$/, ""),agentApiKey:$("agentApiKey").value.trim(),agentApiModel:$("agentApiModel").value.trim(),agentApiProtocol:$("agentApiProtocol").value });
      toast("设置已保存");
    };
    /* 自有 AI 网关（RelateAnything 等服务经此部署） */
    const ab=$("apiBase"); if(ab){ const f=document.createElement("div"); f.className="field";
      f.innerHTML='<label>自有 AI 网关（推荐）</label><input id="gateway" placeholder="https://你的域名/ai，留空则浏览器直连下方 API"><div class="hint">填写后模型请求走你的服务端网关，浏览器不再保存第三方 Key；也可挂载关系解析 /v1/relations 等自部署能力</div>';
      ab.closest(".field").before(f); const g=$("gateway"); g.value=cfg.gateway||""; g.onchange=()=>Config.set({gateway:g.value.trim()}); }
    syncEngineTag(cfg);
    Config.onChange(syncEngineTag);
  }
  function syncEngineTag(cfg){
    const label=cfg.engine==="platform"?"平台通道":cfg.engine==="comfyui"?"ComfyUI · MOSS-Image":"自定义 API";
    $("engineTag").textContent=label; $("genEngineTag").textContent=label;
  }

  return { initLanding, initNav, initGenTabs, initPromptBar, initDirector, initAuth, initSettings, initLibrary,
    renderUser, renderWorks, loadMine, loadGallery, renderPrompts, renderTutorials, getGenState, go, goTo };
})();

/* ============ 6. MOKE 导演知识库（纯数据，供 UI 导演台使用） ============ */
const MOKE={
  camera:"A cinematic photograph, Arri 65mm camera, Cooke anamorphic lenses, analog film stock,",
  negative:"no clean digital sharpness, no CGI look, no poster composition, no centered portrait, no black bars",
  skin:"real human detailed natural looking skin and textures, visible pores, freckles, fine lines, small blemishes, subtle acne and pimple marks, scars, pore level detail, skin grain, real skin tones, peach fuzz facial hair softly catching the light, and realistic highlights on the skin,",
  sciFiMinimal:"no clutter, no busy detail, no high-saturation neon, no crowded frame, no excessive props, no complex HUD, no symmetrical dead-center unless intentional",
  focal:{
    "18-24mm 超广角":"极强透视、纵深夸张、边缘拉伸；史诗地景、大场面、狭窄室内、环境吞没主体",
    "28-35mm 广角":"环境叙事、自然临场、轻微透视；建筑全景、群体/迁徙、纪实性生活场景",
    "40-50mm 标准":"接近人眼、透视中性；通用叙事镜头、单人带环境、平衡中景",
    "65-85mm 中长焦":"轻压缩、悦目焦外、主体从背景剥离；肖像、面部特写、亲密单人、浅景深情绪",
    "100-135mm 长焦":"强压缩、远背景拉近、极浅景深；远处主体特写、压缩巨物与人的关系",
    "135mm+ 望远":"极致压缩与虚化；极远处巨物被拉到眼前、层叠剪影压缩"
  },
  worldAspects:[
    {en:"Inhabitants",zh:"居民",q:"谁生活在这里？身份、姿态、身体覆盖物、角色、肢体语言",fl:"35-50mm 人物带环境"},
    {en:"Animals",zh:"动物",q:"还有什么生命共享世界？劳作、休憩、迁徙、被照料、被猎捕",fl:"24-35mm 群体全景 或 100mm+ 单只压缩特写"},
    {en:"Architecture",zh:"建筑",q:"在哪里栖身、聚集、统治？「使用中」的建成空间",fl:"18-28mm 仰角吞没体量"},
    {en:"Landscapes",zh:"地景",q:"什么土地塑造了文明？地理、气候、地形作为力量",fl:"18-24mm 超广角 或 135mm 压缩远景"},
    {en:"Daily Life",zh:"日常",q:"什么平凡行为重复上演？劳作、食物、手工、交易",fl:"50mm 特写可到 85mm"},
    {en:"Travel or Motion",zh:"迁徙/运动",q:"生命如何在各地之间移动？",fl:"28-35mm 动态临场带环境"},
    {en:"Sound or Culture",zh:"声音/文化",q:"世界听起来如何、记住了什么、在表演什么？",fl:"35-50mm 画中画取景/群体"},
    {en:"Power or Intensity",zh:"权力/张力",q:"什么压力在考验这个世界？",fl:"24mm 戏剧仰角 或 85-135mm 压缩对峙"},
    {en:"Portrait",zh:"肖像",q:"什么私密瞬间承载了世界灵魂？",fl:"85mm 默认人像焦段"}
  ],
  compShots:[
    {t:"低角度贴地",c:"低角度/贴地/前景放大，制造巨人、神性尺度与威胁感"},
    {t:"高角度俯瞰",c:"高角度/俯瞰/负空间，表达孤立、仪式秩序、迁徙与社会"},
    {t:"近景局部",c:"近景/局部面孔/手部/磨损工具/浅景深，亲密、劳作、情感与张力"},
    {t:"过肩/框景",c:"过肩/门框取景/遮挡/画中画，隐秘、发现、等级与见证"},
    {t:"纵深与氛围",c:"纵深、剪影、倒影、烟、尘、雨、火光，营造迁徙、压力与神秘"},
    {t:"对角线引导",c:"对角线引导视线，营造动态与不安"},
    {t:"三分法偏置",c:"主体置于画面三分之一，负空间留白，电影化构图"},
    {t:"对称破题",c:"对称/居中破题，库布里克式庄重感"},
    {t:"荷兰角",c:"荷兰角倾斜，制造心理失衡与张力"}
  ],
  doyle:[
    {t:"霓虹夜街美学",c:"Neon Asian Nightscape，霓虹灯下潮湿夜色，青红撞色"},
    {t:"叠帧拖影",c:"Step-Printing Smear，印片机叠帧拖影，动作残影与迷离感"},
    {t:"湿润色彩心理学",c:"Humid Color Psychology，潮湿环境下的色彩情绪"},
    {t:"广角贴脸",c:"Wide-Angle Face Distortion，广角畸变贴近面孔的张力"},
    {t:"即兴主义",c:"Improvisational，手持随性的即兴摄影感"},
    {t:"窗框镜面反射",c:"Frames, Mirrors & Glass，窗框、镜面、玻璃反射的层次"},
    {t:"慢门拖影",c:"Long Exposure & Drag Shutter，慢门长曝光的拖影"},
    {t:"怀旧琥珀",c:"Nostalgic Amber & 1960s Hong Kong，怀旧黄调与六十年代香港"},
    {t:"双重曝光梦境",c:"Double Exposure & Dream Layers，双重曝光的梦境层次"},
    {t:"东方武侠色彩",c:"Wuxia Color Chapters，东方武侠的色彩分章"}
  ]
};
const DIR_SKILLS={
  world:{name:"A · 世界观构建导演",eyebrow:"MOKE DIRECTOR · WORLD-BUILDING",title:"从一句灵感，构建一个可信的想象世界。",desc:"把灵感、氛围、文化、地点或参考图展开为世界观设定，再转化为视觉连贯的九张电影静帧提示词（居民/动物/建筑/地景/日常/迁徙/声音/权力/肖像）。"},
  composition:{name:"C · 视觉构图探索",eyebrow:"MOKE DIRECTOR · COMPOSITION",title:"同一个想法，九种电影化拍法。",desc:"锁定同一个核心画面，用九种不同的构图与镜头位置反复探索——角度、景别、焦段、调度各不同，每条都含具体焦段与中英双语提示词。"},
  doyle:{name:"杜可风摄影风格",eyebrow:"MOKE DIRECTOR · DOYLE STYLE",title:"用杜可风的摄影语言，讲一个潮湿的故事。",desc:"从霓虹夜街、叠帧拖影、湿润色彩、广角贴脸等十种技法中选取 2–3 种，写成可观察的光源方向、光质、构图与色彩。"},
  shot:{name:"单张电影画面 Brief",eyebrow:"MOKE DIRECTOR · SINGLE SHOT",title:"一张画面，一个干净的叙事焦点。",desc:"输出含主体、构图、光线与色彩的文字 brief，附可复制提示词与三项一致性约束，适合单张电影感画面。"}
};
function mokeCompose(subject,skill,platform){
  const cam=MOKE.camera,neg=MOKE.negative;
  const ratioTag=platform==="mj"?"":"（请在工具中设置画幅）";
  const lines=[];
  lines.push("导演技能："+DIR_SKILLS[skill].name);
  lines.push("目标平台："+platform+" "+ratioTag);
  lines.push("");
  if(skill==="world"){
    lines.push("【世界概念】"+subject); lines.push("【核心相机预设】"+cam); lines.push("【负面附加项】"+neg); lines.push("");
    MOKE.worldAspects.forEach((a,i)=>{ lines.push("—— "+(i+1)+". "+a.zh+"（"+a.en+"）· "+a.fl); lines.push("叙事功能："+a.q);
      lines.push("提示词："+cam+" "+subject+"，聚焦"+a.zh+"，"+(a.fl||"50mm")+"，"+(a.en==="Portrait"||a.en==="Inhabitants"?MOKE.skin:"")+" "+neg); lines.push(""); });
  }else if(skill==="composition"){
    lines.push("【核心想法】"+subject); lines.push("【相机预设】"+cam+" 【负面项】"+neg); lines.push("");
    MOKE.compShots.forEach((s,i)=>{ lines.push("—— "+(i+1)+". "+s.t); lines.push("构图："+s.c);
      lines.push("提示词："+cam+" "+subject+"，"+"shot on a 35mm lens，"+s.c+"，电影剧照，"+neg); lines.push(""); });
  }else if(skill==="doyle"){
    lines.push("【主体】"+subject); lines.push("【摄影预设】"+cam); lines.push("");
    MOKE.doyle.forEach((d,i)=>{ lines.push("—— "+(i+1)+". "+d.t+"："+d.c); }); lines.push("");
    lines.push("建议选取 2–3 种技法组合为一条提示词，写明光源方向、光质、构图、景深与材质。");
  }else if(skill==="shot"){
    lines.push("【故事焦点】"+subject); lines.push("构图：16:9，主体置于画面三分之一，前景留引导，后景交代环境。");
    lines.push("光线与色彩：左冷右暖的光线对照，主色克制。");
    lines.push("可复制提示词："+cam+" "+subject+"，电影剧照，写实材质，16:9，"+neg);
    lines.push("固定约束：①主体一致性；②核心道具一致性；③光线关系一致性。");
  }
  return lines.join("\n");
}

/* ============ 6.5 Stage3D 导演台（即梦式：骨骼姿势编辑 + 纯 Canvas 透视渲染，不依赖外部库） ============ */
const Stage3D=(()=>{
  /* ---------------- 角色库 ---------------- */
  const ROLES=[
    {no:"001",name:"男性·写实",skin:"#d8c0a0"},{no:"002",name:"女性·写实",skin:"#e8cdb0"},
    {no:"003",name:"男性·少年",skin:"#d8c9a3"},{no:"004",name:"女性·少年",skin:"#e8d5b8"},
    {no:"005",name:"男性·卡通",skin:"#cfd6e8"},{no:"006",name:"女性·卡通",skin:"#e0d0e8"},
    {no:"007",name:"男性·AI",skin:"#b8d8e8"},{no:"008",name:"女性·AI",skin:"#d8c8e8"},
    {no:"009",name:"男性·鬼泣",skin:"#c0c8d8"},{no:"010",name:"女性·卡漫",skin:"#e8d8c8"}
  ];

  const OUTFIT_COLORS=["#52657f","#87536b","#517660","#836849","#495f84","#75618c","#52646b","#8a604e","#73554a","#526d84"];
  const SCENE_PRESETS=[
    {id:"studio",name:"中性摄影棚",description:"中性摄影棚，柔和顶光，干净地面",top:"#343947",bottom:"#10141d",accent:"#91b7ff",kind:"studio"},
    {id:"city",name:"雨夜霓虹街",description:"雨夜城市街道，蓝红霓虹反射与楼宇",top:"#202b45",bottom:"#080e1a",accent:"#68bfff",kind:"city"},
    {id:"sunset",name:"日落荒野",description:"暖橙天光与开阔地平线",top:"#7b5148",bottom:"#211923",accent:"#ffbf79",kind:"sunset"},
    {id:"forest",name:"薄雾森林",description:"深绿树影与柔和漫射光",top:"#244239",bottom:"#0b1715",accent:"#8ad3aa",kind:"forest"},
    {id:"interior",name:"暖光室内",description:"暖光室内场景与窗格",top:"#58443b",bottom:"#1d1919",accent:"#e6bd8d",kind:"interior"},
    {id:"scifi",name:"科幻舱室",description:"深色舱室、青蓝光带与机械地面",top:"#193b4a",bottom:"#071018",accent:"#59d8ed",kind:"scifi"}
  ];
  let customScenes=[],customRoles=[],sceneId="studio";
  function currentScene(){return customScenes.find(x=>x.id===sceneId)||SCENE_PRESETS.find(x=>x.id===sceneId)||SCENE_PRESETS[0];}
  /* ---------------- 骨架：bone = 父关节 → 子关节，局部欧拉 (ry 左右摆 / rx 前后摆，单位：度) ---------------- */
  const BONES=[
    {id:"spine", from:"hip",  to:"chest", base:[0,1,0],  len:0.52, w:0.13, label:"躯干",  ctl:true},
    {id:"neck",  from:"chest",to:"neck",  base:[0,1,0],  len:0.20, w:0.08, label:"颈部",  ctl:true},
    {id:"head",  from:"neck", to:"head",  base:[0,1,0],  len:0.23, w:0.15, label:"头部",  ctl:true},
    {id:"clavL", from:"chest",to:"shoL",  base:[-1,0,0], len:0.18, w:0.09, label:"左肩",  ctl:false},
    {id:"clavR", from:"chest",to:"shoR",  base:[1,0,0],  len:0.18, w:0.09, label:"右肩",  ctl:false},
    {id:"armL",  from:"shoL", to:"elbL",  base:[-1,0,0], len:0.30, w:0.08, label:"左上臂",ctl:true},
    {id:"foreL", from:"elbL", to:"hndL",  base:[-1,0,0], len:0.28, w:0.07, label:"左小臂",ctl:true},
    {id:"armR",  from:"shoR", to:"elbR",  base:[1,0,0],  len:0.30, w:0.08, label:"右上臂",ctl:true},
    {id:"foreR", from:"elbR", to:"hndR",  base:[1,0,0],  len:0.28, w:0.07, label:"右小臂",ctl:true},
    {id:"thighL",from:"hipL", to:"kneL",  base:[0,-1,0], len:0.44, w:0.10, label:"左大腿",ctl:true},
    {id:"shinL", from:"kneL", to:"fotL",  base:[0,-1,0], len:0.42, w:0.08, label:"左小腿",ctl:true},
    {id:"thighR",from:"hipR", to:"kneR",  base:[0,-1,0], len:0.44, w:0.10, label:"右大腿",ctl:true},
    {id:"shinR", from:"kneR", to:"fotR",  base:[0,-1,0], len:0.42, w:0.08, label:"右小腿",ctl:true}
  ];
  const BONE_BY_ID={}; BONES.forEach(b=>BONE_BY_ID[b.id]=b);
  const JOINT_LIMITS={
    spine:[[-45,45],[-60,60]], neck:[[-55,55],[-45,45]], head:[[-55,55],[-45,45]],
    clavL:[[-110,110],[-145,145]], clavR:[[-110,110],[-145,145]],
    armL:[[-145,145],[-145,145]], armR:[[-145,145],[-145,145]],
    foreL:[[-145,145],[-100,150]], foreR:[[-145,145],[-100,150]],
    thighL:[[-85,85],[-140,140]], thighR:[[-85,85],[-140,140]],
    shinL:[[-65,65],[-135,65]], shinR:[[-65,65],[-135,65]]
  };
  function limitAngle(id,axis,value){ const pair=(JOINT_LIMITS[id]||[[-170,170],[-170,170]])[axis]||[-170,170]; return clamp(Number(value)||0,pair[0],pair[1]); }
  /* 关节拖拽控制点：关节 → 所属骨骼 */
  const CTL=[
    {j:"chest",b:"spine",t:"躯干"},{j:"neck",b:"neck",t:"颈部"},{j:"head",b:"head",t:"头部"},
    {j:"elbL",b:"armL",t:"左肘"},{j:"hndL",b:"foreL",t:"左手"},
    {j:"elbR",b:"armR",t:"右肘"},{j:"hndR",b:"foreR",t:"右手"},
    {j:"kneL",b:"thighL",t:"左膝"},{j:"fotL",b:"shinL",t:"左脚"},
    {j:"kneR",b:"thighR",t:"右膝"},{j:"fotR",b:"shinR",t:"右脚"}
  ];

  /* ---------------- 姿势库（预设：骨骼局部角度，单位：度） ---------------- */
  const POSES=[
    {n:"T 姿态",   tag:"T-POSE",  hipY:0,    p:{}},
    {n:"A 姿态",   tag:"A-POSE",  hipY:0,    p:{clavL:[0,-40],clavR:[0,-40],armL:[0,-6],armR:[0,-6],thighL:[6,0],thighR:[-6,0]}},
    {n:"男性·站立",tag:"STAND",   hipY:0,    p:{clavL:[0,-72],clavR:[0,-72],armL:[0,-10],armR:[0,-10],foreL:[6,-8],foreR:[-6,-8],thighL:[3,0],thighR:[-3,0]}},
    {n:"女性·站立",tag:"STAND",   hipY:0,    p:{clavL:[6,-66],clavR:[-6,-66],armL:[8,-14],armR:[-8,-14],foreL:[14,-16],foreR:[-14,-16],thighL:[-4,0],thighR:[4,0],spine:[0,-2]}},
    {n:"男性·行走",tag:"WALK",    hipY:0,    p:{clavL:[8,-60],clavR:[-8,-60],armL:[0,-20],armR:[0,-20],thighL:[0,-26],thighR:[0,22],shinL:[0,20],shinR:[0,-8],spine:[0,4],neck:[0,-4]}},
    {n:"女性·跑步",tag:"RUN",     hipY:0.04, p:{spine:[0,22],clavL:[10,-70],clavR:[-10,-70],armL:[0,-62],armR:[0,-62],foreL:[0,-30],foreR:[0,-30],thighL:[0,-46],thighR:[0,38],shinL:[0,58],shinR:[0,-14],neck:[0,-14]}},
    {n:"男性·抬腿",tag:"KICK",    hipY:-0.02,p:{thighL:[0,62],shinL:[0,-30],thighR:[0,-10],clavL:[0,-30],clavR:[0,-30],armL:[0,-12],armR:[0,-12],spine:[-6,-4]}},
    {n:"女性·下蹲",tag:"SQUAT",   hipY:-0.30,p:{thighL:[-16,72],thighR:[16,72],shinL:[0,-86],shinR:[0,-86],spine:[0,26],clavL:[0,-30],clavR:[0,-30],armL:[0,-46],armR:[0,-46],foreL:[0,-30],foreR:[0,-30]}},
    {n:"男性·伸展",tag:"STRETCH", hipY:0.02, p:{clavL:[0,96],clavR:[0,96],armL:[0,14],armR:[0,14],spine:[0,-10],neck:[0,-12],thighL:[8,0],thighR:[-8,0]}},
    {n:"女性·舞蹈",tag:"DANCE",   hipY:0,    p:{spine:[-10,-8],clavL:[0,110],clavR:[0,-40],armL:[0,40],armR:[0,-20],foreL:[0,40],foreR:[0,-30],thighL:[14,-18],thighR:[-10,10],shinL:[0,26],shinR:[0,-10],neck:[8,-8]}},
    {n:"男性·挥手",tag:"WAVE",    hipY:0,    p:{clavL:[0,112],clavR:[0,-66],armL:[0,30],armR:[0,-12],foreL:[0,-56],foreR:[0,-10],thighL:[4,0],thighR:[-4,0]}},
    {n:"女性·坐姿",tag:"SIT",     hipY:-0.40,p:{thighL:[0,86],thighR:[0,86],shinL:[0,-88],shinR:[0,-88],spine:[0,-4],clavL:[0,-52],clavR:[0,-52],armL:[0,-20],armR:[0,-20],foreL:[0,-34],foreR:[0,-34]}},
    {n:"男性·武术",tag:"MARTIAL", hipY:-0.06,p:{spine:[0,10],thighL:[-22,34],thighR:[18,-16],shinL:[0,-52],shinR:[0,12],clavL:[14,-46],clavR:[-14,-46],armL:[0,-56],armR:[0,-52],foreL:[0,-40],foreR:[0,44],neck:[0,-6]}},
    {n:"女性·躺卧",tag:"LIE",     hipY:-0.80,p:{spine:[0,76],thighL:[0,-86],thighR:[0,-86],clavL:[0,-14],clavR:[0,-14],neck:[0,-14]}}
  ];
  const D2R=Math.PI/180;

  /* ---------------- 向量工具 ---------------- */
  const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
  const mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const len=v=>Math.sqrt(dot(v,v));
  const norm=v=>{ const l=len(v)||1; return [v[0]/l,v[1]/l,v[2]/l]; };
  function rotAxis(v,k,a){
    const c=Math.cos(a),s=Math.sin(a),d=dot(k,v);
    const cr=cross(k,v);
    return [v[0]*c+cr[0]*s+k[0]*d*(1-c), v[1]*c+cr[1]*s+k[1]*d*(1-c), v[2]*c+cr[2]*s+k[2]*d*(1-c)];
  }
  const rotY=(v,a)=>{ const c=Math.cos(a),s=Math.sin(a); return [v[0]*c+v[2]*s, v[1], -v[0]*s+v[2]*c]; };
  function rotBetween(a,b){
    const cr=cross(a,b), s=len(cr), d=dot(a,b);
    if(s<1e-8) return d>0?null:{axis:[1,0,0],ang:Math.PI};
    return {axis:norm(cr),ang:Math.atan2(s,d)};
  }
  const applyRot=(v,r)=>r?rotAxis(v,r.axis,r.ang):v.slice();
  /* 局部摆动：ry 沿 v 摆（左右/水平），rx 沿 u 摆（前后/俯仰）；u、v 固定于 base 的正交基 */
  function swing(base,ry,rx){
    let u=cross(base,[0,1,0]);
    u=len(u)<1e-6?[1,0,0]:norm(u);
    const v=norm(cross(base,u));
    return rotAxis(rotAxis(base,v,ry),u,rx);
  }
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

  /* ---------------- 正向运动学：算所有关节世界坐标 ---------------- */
  function angleOf(ch,id){ const a=(ch.pose||{})[id]; return [a?a[0]:0, a?a[1]:0]; }
  function fk(ch){
    const s=ch.scale||1, P={}, D={};
    const hipY=(0.92+(ch.hipY||0))*s;
    P.hip=[ch.x,hipY,ch.z];
    P.hipL=add(P.hip,rotY([-0.11*s,0,0],ch.rot||0));
    P.hipR=add(P.hip,rotY([0.11*s,0,0],ch.rot||0));
    BONES.forEach(b=>{
      const a=angleOf(ch,b.id);
      let dir=swing(b.base,a[0]*D2R,a[1]*D2R);
      if(b.id==="spine"||b.id==="thighL"||b.id==="thighR") dir=rotY(dir,ch.rot||0);
      else{
        const pb=BONES.find(x=>x.to===b.from);
        if(pb&&D[pb.id]) dir=applyRot(dir,rotBetween(pb.base,D[pb.id]));
      }
      D[b.id]=dir;
      P[b.to]=add(P[b.from],mul(dir,b.len*s*boneScale(ch,b.id)));
    });
    return {P,D};
  }

  /* ---------------- 视图与渲染 ---------------- */
  const view={yaw:-0.62,pitch:0.34,dist:8.6};
  let W=0,H=0,canvas=null,ctx=null,camCanvas=null;
  let chars=[], sel=-2, selJoint=null, hoverJoint=null;
  let camTrack=[]; /* 相机运动关键帧轨道：{t,yaw,pitch,dist}，供运镜预设与整场时间线使用 */
  let drag=null, inited=false, tool="pose", animTimer=null, actionTimer=null, animT=0, animBackup=null, sceneSaveTimer=0, targetNodeId=null, autoRotTimer=null;

  function saveScene(immediate){
    if(animTimer||actionTimer) return;
    clearTimeout(sceneSaveTimer);
    const persist=()=>{ try{ store.set("zy_stage3d_scene",JSON.stringify({version:4,sceneId,customScenes,customRoles,chars:chars.map(c=>({x:c.x,z:c.z,name:c.name,color:c.color,outfit:c.outfit,no:c.no,rot:c.rot,scale:c.scale,pose:c.pose,hipY:c.hipY,poseName:c.poseName,actionName:c.actionName||"",actionFrames:Array.isArray(c.actionFrames)?c.actionFrames.slice(0,30):[]})),camTrack:camTrack.map(f=>({t:Number(f.t)||0,yaw:Number(f.yaw)||0,pitch:Number(f.pitch)||0,dist:Number(f.dist)||0})).slice(0,60),sel,targetNodeId,view:{yaw:view.yaw,pitch:view.pitch,dist:view.dist},at:Date.now()})); }
      catch(e){ console.warn("导演台自动保存失败",e); } };
    if(immediate) persist(); else sceneSaveTimer=setTimeout(persist,180);
  }
  function restoreScene(){
    try{
      const d=JSON.parse(store.get("zy_stage3d_scene")||"null"); if(!d||!Array.isArray(d.chars)) return; if(Array.isArray(d.customRoles))customRoles=d.customRoles.filter(x=>x&&typeof x.name==="string"&&/^#[0-9a-f]{6}$/i.test(x.skin||"")&&/^#[0-9a-f]{6}$/i.test(x.outfit||"")).slice(0,20).map((x,i)=>({no:String(x.no||("C"+String(i+1).padStart(2,"0"))),name:x.name.slice(0,32),skin:x.skin,outfit:x.outfit})); if(Array.isArray(d.customScenes))customScenes=d.customScenes.filter(x=>x&&typeof x.name==="string"&&/^#[0-9a-f]{6}$/i.test(x.top||"")&&/^#[0-9a-f]{6}$/i.test(x.bottom||"")).slice(0,12).map(x=>({id:String(x.id),name:x.name.slice(0,32),description:String(x.description||"自定义场景").slice(0,180),top:x.top,bottom:x.bottom,accent:/^#[0-9a-f]{6}$/i.test(x.accent||"")?x.accent:"#91b7ff",kind:"custom"})); if(typeof d.sceneId==="string"&&(SCENE_PRESETS.some(x=>x.id===d.sceneId)||customScenes.some(x=>x.id===d.sceneId)))sceneId=d.sceneId;
      chars=d.chars.slice(0,14).filter(c=>c&&typeof c==="object").map((c,i)=>{
        const pose={}; BONES.forEach(b=>{ const a=c.pose&&c.pose[b.id]; if(Array.isArray(a)) pose[b.id]=[limitAngle(b.id,0,a[0]),limitAngle(b.id,1,a[1])]; });
        return {x:clamp(Number(c.x)||0,-20,20),z:clamp(Number(c.z)||0,-20,20),name:String(c.name||("角色 "+(i+1))).slice(0,40),color:/^#[0-9a-f]{6}$/i.test(c.color||"")?c.color:"#d8c9a3",outfit:/^#[0-9a-f]{6}$/i.test(c.outfit||"")?c.outfit:OUTFIT_COLORS[i%OUTFIT_COLORS.length],no:String(c.no||"").slice(0,16),rot:Number(c.rot)||0,scale:clamp(Number(c.scale)||1,.3,3),pose,hipY:clamp(Number(c.hipY)||0,-1.5,1.5),poseName:String(c.poseName||"").slice(0,32),actionName:String(c.actionName||"").slice(0,120),actionFrames:Array.isArray(c.actionFrames)?c.actionFrames.slice(0,30):[],selected:false};
      });
      if(d.view){ view.yaw=Number.isFinite(+d.view.yaw)?+d.view.yaw:view.yaw; view.pitch=clamp(Number.isFinite(+d.view.pitch)?+d.view.pitch:view.pitch,-.12,1.15); view.dist=clamp(Number(d.view.dist)||view.dist,3.2,26); }
      if(Array.isArray(d.camTrack))camTrack=d.camTrack.slice(0,60).map(f=>({t:Math.max(0,Number(f.t)||0),yaw:Number(f.yaw)||0,pitch:clamp(Number(f.pitch)||0,-.12,1.15),dist:clamp(Number(f.dist)||0,3.2,26)}));
      sel=chars.length?clamp(Number.isInteger(+d.sel)?+d.sel:0,0,chars.length-1):-2; targetNodeId=d.targetNodeId==null?null:d.targetNodeId; markSel();
    }catch(e){ console.warn("导演台自动保存记录无效",e); chars=[]; }
  }

  function project(p,w,h,v){
    /* 关节坐标既可能是 [x,y,z] 数组（fk 输出），也可能是 {x,y,z} 对象（静态机位），两种都支持 */
    const isArr=p.length!==undefined;
    const px=isArr?p[0]:p.x, py=isArr?p[1]:p.y, pz=isArr?p[2]:p.z;
    const cy=Math.cos(v.yaw), sy=Math.sin(v.yaw);
    const x1=px*cy-pz*sy, z1=px*sy+pz*cy;
    const cp=Math.cos(v.pitch), sp=Math.sin(v.pitch);
    const y1=py*cp-z1*sp, z2=py*sp+z1*cp+v.dist;
    if(z2<0.25) return null;
    const f=Math.min(w,h)*0.92;
    return {sx:w/2+x1*f/z2, sy:h/2-y1*f/z2, k:f/z2, z:z2};
  }
  function boneScale(ch,id){
    const n=String(ch.name||""); const youth=n.includes("少年"), female=n.includes("女性"), toon=/卡通|卡漫|鬼泣/.test(n);
    if(id==="head") return (youth?1.16:1)*(toon?1.13:1);
    if(id==="spine") return (youth ? 0.92 : 1)*(female ? 0.96 : 1);
    if(id==="neck") return youth ? 0.9 : 1;
    if(id.startsWith("clav")) return female ? 0.9 : (toon ? 1.12 : 1.04);
    if(id.startsWith("arm")||id.startsWith("fore")) return youth ? 0.88 : (female ? 0.91 : 1);
    if(id.startsWith("thigh")) return youth ? 0.94 : (female ? 1.04 : 1.02);
    if(id.startsWith("shin")) return youth ? 0.92 : (female ? 1.02 : 1);
    return 1;
  }
  function depthOf(ch){ const p=project(fk(ch).P.hip,W||1,H||1,view); return p?p.z:Infinity; }
  function seg(c2,w,h,a,b,col,wd){
    const A=project(a,w,h,view),B=project(b,w,h,view);
    if(!A||!B) return;
    c2.strokeStyle=col; c2.lineWidth=wd||1;
    c2.beginPath(); c2.moveTo(A.sx,A.sy); c2.lineTo(B.sx,B.sy); c2.stroke();
  }
  function drawGrid(c2,w,h){
    for(let i=-8;i<=8;i++){
      const a=Math.abs(i)<=2?0.17:0.085;
      seg(c2,w,h,{x:i,y:0,z:-8},{x:i,y:0,z:8},"rgba(255,255,255,"+a+")",1);
      seg(c2,w,h,{x:-8,y:0,z:i},{x:8,y:0,z:i},"rgba(255,255,255,"+a+")",1);
    }
  }
  function drawAxes(c2,w,h){
    seg(c2,w,h,{x:0,y:0,z:0},{x:1.3,y:0,z:0},"rgba(255,70,70,.8)",2);
    seg(c2,w,h,{x:0,y:0,z:0},{x:0,y:1.3,z:0},"rgba(70,210,100,.8)",2);
    seg(c2,w,h,{x:0,y:0,z:0},{x:0,y:0,z:1.3},"rgba(80,140,255,.8)",2);
  }
  function shadow(c2,w,h,ch){
    const A=project({x:ch.x,y:0,z:ch.z},w,h,view); if(!A) return;
    c2.save(); c2.globalAlpha=.28; c2.fillStyle="#000";
    c2.beginPath(); c2.ellipse(A.sx,A.sy,A.k*0.26*(ch.scale||1),A.k*0.09*(ch.scale||1),0,0,Math.PI*2); c2.fill(); c2.restore();
  }
  function jointStyle(ch,j){
    const isSel=sel>=0&&chars[sel]===ch&&selJoint===j;
    const isHov=hoverJoint&&hoverJoint.ch===ch&&hoverJoint.j===j;
    if(isSel) return {r:6.5,fill:"#ffd94a",ring:"#ffffff"};
    if(isHov) return {r:6,fill:"#5ee0d0",ring:"#ffffff"};
    return {r:4.2,fill:ch.selected?"#e9ecf3":"#b9bcc6",ring:"rgba(0,0,0,.45)"};
  }
  /* 胶囊体肢体：从关节A到关节B画有粗细的圆角线段，模拟人体四肢体积（即梦式）。
     3D 立体光照：渐变沿【垂直肢体方向】（横截面受光），高光在受光侧、暗部在背光侧，
     使四肢呈现真实圆柱体积感（原先沿轴线渐变导致"扁平色块"）。
     透视收缩：近端(A)略粗、远端(B)略细，产生纵深。 */
  function drawLimb(c2,A,B,rBase,k,mat,hot,toon){
    if(!A||!B) return;
    const rA=Math.max(2.5,rBase*k*(toon?1.35:1.1));      /* 近端半径 */
    const rB=Math.max(2.2,rA*(A.k<B.k?0.86:0.94));        /* 远端收缩（近大远小） */
    const dx=B.sx-A.sx, dy=B.sy-A.sy, d=Math.sqrt(dx*dx+dy*dy)||1;
    const ux=-dy/d, uy=dx/d;                               /* 单位法线 */
    /* 受光方向（屏幕左上偏上），决定高光侧 */
    const lightX=-0.62, lightY=-0.78;
    const side=(ux*lightX+uy*lightY)>=0?1:-1;
    /* 体积轮廓：近端宽→远端窄，圆角四边形（梯形胶囊） */
    const hwA=rA*0.82, hwB=rB*0.82;
    c2.beginPath();
    c2.moveTo(A.sx+ux*hwA,A.sy+uy*hwA);
    c2.quadraticCurveTo((A.sx+B.sx)/2+ux*((hwA+hwB)/2)*1.12,(A.sy+B.sy)/2+uy*((hwA+hwB)/2)*1.12,B.sx+ux*hwB,B.sy+uy*hwB);
    c2.lineTo(B.sx-ux*hwB,B.sy-uy*hwB);
    c2.quadraticCurveTo((A.sx+B.sx)/2-ux*((hwA+hwB)/2)*1.12,(A.sy+B.sy)/2-uy*((hwA+hwB)/2)*1.12,A.sx-ux*hwA,A.sy-uy*hwA);
    c2.closePath();
    /* 圆柱光照：渐变横跨肢体（受光侧亮 → 背光侧暗），而非沿轴线 */
    const cx=(A.sx+B.sx)/2, cy=(A.sy+B.sy)/2;
    const gx1=cx+ux*((hwA+hwB)/2)*side, gy1=cy+uy*((hwA+hwB)/2)*side;
    const gx2=cx-ux*((hwA+hwB)/2)*side, gy2=cy-uy*((hwA+hwB)/2)*side;
    const g=c2.createLinearGradient(gx1,gy1,gx2,gy2);
    g.addColorStop(0,shade(mat,.34));      /* 高光 */
    g.addColorStop(.26,shade(mat,.12));
    g.addColorStop(.54,mat);               /* 本体色 */
    g.addColorStop(.85,shade(mat,-.24));   /* 背光 */
    g.addColorStop(1,shade(mat,-.38));     /* 边缘暗 */
    c2.fillStyle=g; c2.fill();
    c2.strokeStyle=hot?"#a9caff":"rgba(4,6,10,.9)"; c2.lineWidth=hot?1.8:1.2; c2.stroke();
    /* 受光侧细高光线（提升立体感） */
    c2.beginPath(); c2.moveTo(A.sx+ux*hwA*0.46*side,A.sy+uy*hwA*0.46*side);
    c2.quadraticCurveTo((A.sx+B.sx)/2+ux*((hwA+hwB)/2)*0.52*side,(A.sy+B.sy)/2+uy*((hwA+hwB)/2)*0.52*side,B.sx+ux*hwB*0.46*side,B.sy+uy*hwB*0.46*side);
    c2.strokeStyle=hot?"rgba(224,240,255,.82)":"rgba(255,255,255,.34)"; c2.lineWidth=Math.max(.6,rA*.17); c2.stroke();
    /* 背光侧暗边线（收拢体积） */
    c2.beginPath(); c2.moveTo(A.sx-ux*hwA*0.72*side,A.sy-uy*hwA*0.72*side);
    c2.quadraticCurveTo((A.sx+B.sx)/2-ux*((hwA+hwB)/2)*0.78*side,(A.sy+B.sy)/2-uy*((hwA+hwB)/2)*0.78*side,B.sx-ux*hwB*0.72*side,B.sy-uy*hwB*0.72*side);
    c2.strokeStyle="rgba(0,0,0,.28)"; c2.lineWidth=Math.max(.5,rA*.1); c2.stroke();
    /* 关节端圆润（胶囊头），带球面高光 */
    [[A,rA],[B,rB]].forEach(function(pair){
      const P1=pair[0], rr=pair[1];
      c2.beginPath(); c2.arc(P1.sx,P1.sy,rr*0.64,0,Math.PI*2);
      const jg=c2.createRadialGradient(P1.sx+ux*rr*0.3*side,P1.sy+uy*rr*0.3*side,rr*0.1,P1.sx,P1.sy,rr*0.72);
      jg.addColorStop(0,shade(mat,.34)); jg.addColorStop(.58,mat); jg.addColorStop(1,shade(mat,-.30));
      c2.fillStyle=jg; c2.fill();
      c2.strokeStyle=hot?"#a9caff":"rgba(4,6,10,.65)"; c2.lineWidth=.9; c2.stroke();
    });
  }
  /* 颜色明暗调整（用于立体渐变） */
  function shade(hex,amt){
    const m=/^#?([0-9a-f]{6})$/i.exec(String(hex||"#888")); if(!m) return hex;
    const n=parseInt(m[1],16), r=Math.min(255,Math.max(0,(n>>16)+Math.round(255*amt))), g=Math.min(255,Math.max(0,((n>>8)&255)+Math.round(255*amt))), b=Math.min(255,Math.max(0,(n&255)+Math.round(255*amt)));
    return "rgb("+r+","+g+","+b+")";
  }
  function drawActor(c2,w,h,ch){
    const {P}=fk(ch),hot=ch.selected,cloth=ch.outfit||"#52657f",skin=ch.color||"#d8c9a3",toon=/卡通|卡漫|鬼泣/.test(String(ch.name||""));shadow(c2,w,h,ch);
    /* 躯干：立体柱体（肩→臀），横向受光渐变 + 侧边暗部，产生圆柱体积感 */
    const q={a:project(P.shoL,w,h,view),b:project(P.shoR,w,h,view),c:project(P.hipR,w,h,view),d:project(P.hipL,w,h,view)};
    if(q.a&&q.b&&q.c&&q.d){
      /* 躯干中心轴（肩中点→臀中点）与横向法线 */
      const midTop={sx:(q.a.sx+q.b.sx)/2,sy:(q.a.sy+q.b.sy)/2}, midBot={sx:(q.c.sx+q.d.sx)/2,sy:(q.c.sy+q.d.sy)/2};
      const ax=midBot.sx-midTop.sx, ay=midBot.sy-midTop.sy, ad=Math.sqrt(ax*ax+ay*ay)||1;
      const ux=-ay/ad, uy=ax/ad; /* 躯干横向法线 */
      const halfW=Math.max(6,(Math.abs(q.b.sx-q.a.sx)+Math.abs(q.d.sx-q.c.sx))/4);
      const lightX=-0.62, lightY=-0.78, side=(ux*lightX+uy*lightY)>=0?1:-1;
      /* 轮廓：肩线（圆润）→ 右腰 → 臀线（圆润）→ 左腰 */
      c2.beginPath();
      c2.moveTo(q.a.sx,q.a.sy);
      c2.quadraticCurveTo((q.a.sx+q.b.sx)/2,q.a.sy-(q.a.sy-q.c.sy)*.12,q.b.sx,q.b.sy);
      c2.lineTo(q.c.sx,q.c.sy);
      c2.quadraticCurveTo((q.c.sx+q.d.sx)/2,q.d.sy+(q.a.sy-q.c.sy)*.1,q.d.sx,q.d.sy);
      c2.closePath();
      /* 横向圆柱光照：受光侧亮 → 背光侧暗 */
      const gx1=midTop.sx+ux*halfW*side, gy1=midTop.sy+uy*halfW*side;
      const gx2=midTop.sx-ux*halfW*side, gy2=midTop.sy-uy*halfW*side;
      const g=c2.createLinearGradient(gx1,gy1,gx2,gy2);
      g.addColorStop(0,shade(cloth,.24)); g.addColorStop(.3,shade(cloth,.08));
      g.addColorStop(.58,cloth); g.addColorStop(.88,shade(cloth,-.20)); g.addColorStop(1,shade(cloth,-.32));
      c2.fillStyle=g; c2.fill();
      c2.strokeStyle=hot?"#a9caff":"rgba(4,6,10,.9)"; c2.lineWidth=hot?2:1.4; c2.stroke();
      /* 躯干中线高光（胸腔/腹部隆起） */
      c2.beginPath(); c2.moveTo(midTop.sx+ux*halfW*0.34*side,midTop.sy+uy*halfW*0.34*side);
      c2.quadraticCurveTo((midTop.sx+midBot.sx)/2+ux*halfW*0.42*side,(midTop.sy+midBot.sy)/2+uy*halfW*0.42*side,midBot.sx+ux*halfW*0.30*side,midBot.sy+uy*halfW*0.30*side);
      c2.strokeStyle=hot?"rgba(220,238,255,.7)":"rgba(255,255,255,.26)"; c2.lineWidth=Math.max(.8,halfW*.13); c2.stroke();
    }
    /* 四肢：胶囊体体积（即梦式），先画被遮挡的（后），再画前景 */
    const LIMB_ORDER=["foreR","armR","shinR","thighR","foreL","armL","shinL","thighL"];
    LIMB_ORDER.forEach(id=>{ const b=BONE_BY_ID[id]; if(!b) return;
      const A=project(P[b.from],w,h,view),B=project(P[b.to],w,h,view);
      const limb=/^(arm|fore|thigh|shin)/.test(id), mat=limb?cloth:skin;
      drawLimb(c2,A,B,b.w,A.k,mat,hot,toon);
      if(selJoint&&hot&&CTL.some(c=>c.j===b.to&&b.id===BONE_BY_ID[c.b].id)){ c2.beginPath();c2.moveTo(A.sx,A.sy);c2.lineTo(B.sx,B.sy);c2.strokeStyle="#ffd94a";c2.lineWidth=2;c2.stroke(); }
    });
    /* 颈部（皮肤） */
    {const A=project(P.chest,w,h,view),B=project(P.neck,w,h,view);drawLimb(c2,A,B,.07,A.k,skin,hot,toon);}
    /* 头部：立体球体（径向渐变 + 朝向高光 + 下颌暗部） */
    const Hd=project(P.head,w,h,view);if(Hd){const r=Math.max(6,Hd.k*.13*boneScale(ch,"head")),g=c2.createRadialGradient(Hd.sx-r*.38,Hd.sy-r*.42,1,Hd.sx,Hd.sy,r*1.5);g.addColorStop(0,"#fff6e4");g.addColorStop(.3,shade(skin,.16));g.addColorStop(.62,skin);g.addColorStop(.88,shade(skin,-.22));g.addColorStop(1,"#5a4a3a");c2.beginPath();c2.ellipse(Hd.sx,Hd.sy,r*.82,r,0,0,Math.PI*2);c2.fillStyle=g;c2.fill();c2.strokeStyle=hot?"#4c8dff":"rgba(0,0,0,.55)";c2.lineWidth=1.5;c2.stroke();
    /* 面部朝向高光（鼻梁/额头受光） */
    c2.beginPath();c2.ellipse(Hd.sx-r*.2,Hd.sy-r*.18,r*.34,r*.4,-.5,0,Math.PI*2);c2.fillStyle="rgba(255,255,255,.20)";c2.fill();
    /* 头部名字 */
    c2.font="10px system-ui,-apple-system,sans-serif";c2.textAlign="center";c2.fillStyle=hot?"#a8c7ff":"rgba(235,238,244,.82)";c2.fillText(ch.name,Hd.sx,Hd.sy-r-7);}
    /* 关节控制点 */
    CTL.forEach(c=>{const p=project(P[c.j],w,h,view);if(!p)return;const st=jointStyle(ch,c.j);c2.beginPath();c2.arc(p.sx,p.sy,st.r+1.2,0,Math.PI*2);c2.fillStyle="rgba(4,6,10,.75)";c2.fill();c2.beginPath();c2.arc(p.sx,p.sy,st.r,0,Math.PI*2);c2.fillStyle=st.fill;c2.fill();c2.strokeStyle=st.ring;c2.lineWidth=1.2;c2.stroke();});
  }
  /* 3D 模式专用：仅画地面阴影 + 关节拖拽控制点（跳过纸片人主体，让 3D 蒙皮模型作为主视觉）。
     保留阴影：增强角色落地感。保留关节控制点：3D 模式下仍可点击/拖拽关节摆姿势。
     保留角色名：悬浮于头顶辅助多角色识别。 */
  function drawActorShadowOnly(c2,w,h,ch){
    shadow(c2,w,h,ch);
    var pData=fk(ch), P=pData.P;
    var Hd=project(P.head,w,h,view);
    if(Hd){
      c2.font="10px system-ui,-apple-system,sans-serif";
      c2.textAlign="center";
      var hot=ch.selected;
      c2.fillStyle=hot?"#a8c7ff":"rgba(235,238,244,.55)";
      c2.fillText(ch.name,Hd.sx,Hd.sy-14);
    }
    /* 关节拖拽控制点（保持互动性） */
    CTL.forEach(function(c){
      var p=project(P[c.j],w,h,view); if(!p) return;
      var st=jointStyle(ch,c.j);
      c2.beginPath(); c2.arc(p.sx,p.sy,st.r+1.2,0,Math.PI*2); c2.fillStyle="rgba(4,6,10,.6)"; c2.fill();
      c2.beginPath(); c2.arc(p.sx,p.sy,st.r,0,Math.PI*2); c2.fillStyle=st.fill; c2.fill();
      c2.strokeStyle=st.ring; c2.lineWidth=1.2; c2.stroke();
    });
  }
  function drawCamRig(c2,w,h){
    const A=project({x:2.2,y:2.15,z:3.5},w,h,view); if(!A) return;
    const k=A.k, s=Math.max(6,k*0.11), hot=sel===-2;
    c2.fillStyle=hot?"#9dc0ff":"#e2e7f0";
    c2.fillRect(A.sx-s/2,A.sy-s*0.4,s,s*0.8);
    c2.strokeStyle=hot?"#4c8dff":"rgba(255,255,255,.35)"; c2.lineWidth=1.2;
    c2.strokeRect(A.sx-s/2,A.sy-s*0.4,s,s*0.8);
    [{x:2.2,y:0,z:2.1},{x:1.0,y:0,z:2.1},{x:3.4,y:0,z:2.1}].forEach(t=>{
      const T=project(t,w,h,view); if(T){ c2.strokeStyle="rgba(200,212,232,.26)"; c2.lineWidth=1; c2.beginPath(); c2.moveTo(A.sx,A.sy); c2.lineTo(T.sx,T.sy); c2.stroke(); }
    });
    c2.font="9px ui-monospace,monospace"; c2.textAlign="center"; c2.fillStyle="rgba(200,212,232,.6)";
    c2.fillText("CAM 1",A.sx,A.sy-s*0.6);
  }
  function drawLight(c2,w,h){
    const A=project({x:-2.6,y:2.9,z:-1.4},w,h,view); if(!A) return;
    const hot=sel===-1, r=Math.max(5,A.k*0.085);
    c2.beginPath(); c2.arc(A.sx,A.sy,r,0,Math.PI*2);
    c2.fillStyle=hot?"#ffe9a8":"rgba(240,220,150,.9)"; c2.fill();
    c2.strokeStyle=hot?"#4c8dff":"rgba(255,255,255,.3)"; c2.lineWidth=1.4; c2.stroke();
    c2.font="9px ui-monospace,monospace"; c2.textAlign="center"; c2.fillStyle="rgba(240,220,150,.65)";
    c2.fillText("LIGHT",A.sx,A.sy-r-5);
  }
  function render(){
    if(!ctx||!W||!H) return;
    ctx.clearRect(0,0,W,H);
    const scene=currentScene(),g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,scene.top);g.addColorStop(.58,scene.bottom);g.addColorStop(1,"#080a0e");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    const hz=H*.57;ctx.save();ctx.globalAlpha=.2;ctx.fillStyle=scene.accent;
    if(scene.kind==="sunset"){ctx.beginPath();ctx.arc(W*.74,hz*.68,Math.min(W,H)*.11,0,Math.PI*2);ctx.fill();}
    if(["city","scifi","interior"].includes(scene.kind)){for(let i=0;i<12;i++){const bw=W*(.025+(i%3)*.012),bh=H*(.08+(i*37%19)/100),x=i*W/11-bw/2;ctx.fillRect(x,hz-bh,bw,bh);}}
    if(scene.kind==="forest"){for(let i=0;i<14;i++){const x=i*W/13,th=H*(.12+(i*17%16)/100);ctx.beginPath();ctx.moveTo(x,hz-th);ctx.lineTo(x-W*.035,hz);ctx.lineTo(x+W*.035,hz);ctx.closePath();ctx.fill();}}
    ctx.restore();ctx.fillStyle="rgba(4,6,9,.25)";ctx.fillRect(0,hz,W,H-hz);ctx.font="10px ui-monospace,monospace";ctx.textAlign="left";ctx.fillStyle=scene.accent;ctx.globalAlpha=.72;ctx.fillText("SCENE / "+scene.name,18,24);ctx.globalAlpha=1;
    drawGrid(ctx,W,H);drawAxes(ctx,W,H);drawLight(ctx,W,H);drawCamRig(ctx,W,H);
    /* 3D 模式且引擎已就绪：跳过纸片人主体，只画地面阴影 + 关节控制点（保持互动性）。
       2D 模式 或 Three.js/WebGL 不可用时：完整绘制 2D 纸片人。 */
    if(_3dMode&&_3d){
      chars.slice().sort(function(a,b){return depthOf(b)-depthOf(a);}).forEach(function(ch){ drawActorShadowOnly(ctx,W,H,ch); });
    } else {
      chars.slice().sort(function(a,b){return depthOf(b)-depthOf(a);}).forEach(function(ch){ drawActor(ctx,W,H,ch); });
    }
    drawDistLabels(ctx,W,H);
    drawMoveRing(ctx,W,H);
    renderCam();
    /* 3D 真人建模叠加层：仅 3D 模式且引擎就绪时渲染 */
    if(_3dMode&&_3d){ try{ render3D(); }catch(e){ console.warn("[Stage3D] 3D 渲染失败",e); } }
    /* 3D 模式但引擎未就绪（Three.js/WebGL 失败）：触发加载，显示一次提示 */
    if(_3dMode&&!_3d&&!_3dFailed){ ensure3D(); }
  }
  /* 角色间距标注（对齐灰豆导演台「距离 X.Xm」）：多角色时显示两两间距 */
  function drawDistLabels(c2,w,h){
    if(!chars||chars.length<2) return;
    for(let i=0;i<chars.length;i++){
      for(let j=i+1;j<chars.length;j++){
        const a=chars[i],b=chars[j];
        const dx=(a.x||0)-(b.x||0), dz=(a.z||0)-(b.z||0);
        const dist=Math.sqrt(dx*dx+dz*dz);
        if(dist<0.01) continue;
        const mid=project({x:(a.x+b.x)/2,y:0,z:(a.z+b.z)/2},w,h,view);
        if(!mid) continue;
        c2.save();
        c2.font="9px ui-monospace,monospace"; c2.textAlign="center";
        c2.fillStyle="rgba(10,14,22,.72)"; 
        const tw=Math.max(46,c2.measureText("距离 "+dist.toFixed(1)+"m").width+12);
        c2.fillRect(mid.sx-tw/2,mid.sy-9,tw,16);
        c2.strokeStyle="rgba(120,180,255,.5)"; c2.lineWidth=1; c2.strokeRect(mid.sx-tw/2,mid.sy-9,tw,16);
        c2.fillStyle="#a8d4ff";
        c2.fillText("距离 "+dist.toFixed(1)+"m",mid.sx,mid.sy+3);
        c2.restore();
      }
    }
  }
  /* 移动/旋转模式的地面指示环（对齐灰豆「绿色圆环」移动手柄）：选中角色脚下画圆环 + 箭头 */
  function drawMoveRing(c2,w,h){
    if((tool!=="move"&&tool!=="rotate")||sel<0||!chars[sel]) return;
    const ch=chars[sel];
    const A=project({x:ch.x,y:0,z:ch.z},w,h,view); if(!A) return;
    const r=Math.max(26,A.k*0.34*(ch.scale||1));
    c2.save();
    /* 地面圆环（透视椭圆）：移动模式绿色、旋转模式橙色 */
    const col=tool==="move"?"#4ce07a":"#ffb84c";
    c2.strokeStyle=col; c2.lineWidth=2; c2.globalAlpha=.9;
    c2.beginPath(); c2.ellipse(A.sx,A.sy,r,r*0.32,0,0,Math.PI*2); c2.stroke();
    c2.globalAlpha=.28; c2.fillStyle=col;
    c2.beginPath(); c2.ellipse(A.sx,A.sy,r,r*0.32,0,0,Math.PI*2); c2.fill();
    c2.globalAlpha=1;
    /* 中心小点 */
    c2.fillStyle=col; c2.beginPath(); c2.arc(A.sx,A.sy,3,0,Math.PI*2); c2.fill();
    /* 四向箭头（移动） */
    if(tool==="move"){
      c2.strokeStyle=col; c2.lineWidth=1.6;
      const mk=(ang)=>{ const dx=Math.cos(ang)*r, dy=Math.sin(ang)*r*0.32;
        c2.beginPath(); c2.moveTo(A.sx+dx,A.sy+dy);
        c2.lineTo(A.sx+dx*0.82,A.sy+dy*0.82);
        const ax=Math.cos(ang), ay=Math.sin(ang)*0.32;
        const px=-ay, py=ax;
        c2.moveTo(A.sx+dx*0.82+px*4,A.sy+dy*0.82+py*4);
        c2.lineTo(A.sx+dx*0.82,A.sy+dy*0.82);
        c2.lineTo(A.sx+dx*0.82-px*4,A.sy+dy*0.82-py*4);
        c2.stroke();
      };
      [0,Math.PI/2,Math.PI,Math.PI*1.5].forEach(mk);
    } else {
      /* 旋转弧线 + 顺时针箭头 */
      c2.strokeStyle=col; c2.lineWidth=2;
      c2.beginPath(); c2.arc(A.sx,A.sy,r*0.62,0,Math.PI*1.4); c2.stroke();
      const ex=A.sx+Math.cos(Math.PI*1.4)*r*0.62, ey=A.sy+Math.sin(Math.PI*1.4)*r*0.62;
      c2.beginPath(); c2.moveTo(ex,ey); c2.lineTo(ex-5,ey-7); c2.moveTo(ex,ey); c2.lineTo(ex+7,ey-2); c2.stroke();
    }
    c2.font="9px ui-monospace,monospace"; c2.textAlign="center";
    c2.fillStyle=col; c2.fillText(tool==="move"?"MOVE":"ROTATE",A.sx,A.sy-r-6);
    c2.restore();
  }
  function renderCam(){
    if(!camCanvas) return;
    const cw=camCanvas.clientWidth, chh=camCanvas.clientHeight;
    if(!cw||!chh) return;
    const dpr=window.devicePixelRatio||1;
    if(camCanvas.width!==Math.round(cw*dpr)){ camCanvas.width=Math.round(cw*dpr); camCanvas.height=Math.round(chh*dpr); }
    const c=camCanvas.getContext("2d");
    c.setTransform(dpr,0,0,dpr,0,0); c.clearRect(0,0,cw,chh);
    const scene=currentScene(),bg=c.createLinearGradient(0,0,0,chh); bg.addColorStop(0,scene.top); bg.addColorStop(1,scene.bottom);
    c.fillStyle=bg; c.fillRect(0,0,cw,chh);
    const hz=chh*0.56;
    c.strokeStyle="rgba(255,255,255,.14)"; c.lineWidth=1;
    c.beginPath(); c.moveTo(0,hz); c.lineTo(cw,hz); c.stroke();
    for(let i=-4;i<=4;i++){
      c.strokeStyle="rgba(255,255,255,.07)";
      c.beginPath(); c.moveTo(cw/2+i*cw*0.11,hz); c.lineTo(cw/2+i*cw*0.42,chh); c.stroke();
    }
    chars.slice(0,4).forEach(ch2=>{
      const {P}=fk(ch2);
      const pt=k=>{ const A=project(P[k],cw,chh,view); return A?[A.sx,A.sy]:null; };
      const pts=["head","chest","hip","hndL","hndR","fotL","fotR"].map(pt);
      c.strokeStyle=ch2.selected?"#9dc0ff":"#d8c9a3"; c.lineWidth=1.6; c.lineCap="round";
      const L=(a,b)=>{ if(pts[a]&&pts[b]){ c.beginPath(); c.moveTo(pts[a][0],pts[a][1]); c.lineTo(pts[b][0],pts[b][1]); c.stroke(); } };
      L(0,1); L(1,2); L(1,3); L(1,4); L(2,5); L(2,6);
      if(pts[0]){ c.beginPath(); c.arc(pts[0][0],pts[0][1],Math.max(2.5,chh*0.04*(ch2.scale||1)),0,Math.PI*2); c.stroke(); }
    });
    c.strokeStyle="rgba(255,255,255,.1)"; c.strokeRect(0.5,0.5,cw-1,chh-1);
  }
  function resize(){
    if(!canvas) return;
    const dpr=window.devicePixelRatio||1;
    W=canvas.clientWidth; H=canvas.clientHeight;
    if(!W||!H) return;
    canvas.width=Math.round(W*dpr); canvas.height=Math.round(H*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    render();
    if(_3dMode&&_3d){ try{ render3D(); }catch(e){} }
  }

  /* ================================================================
   * 3D 真人建模渲染层（Three.js 蒙皮人体，叠加在 Canvas 2D 之上）
   * ----------------------------------------------------------------
   * 目的：消除导演台的"纸片感"，用真实 3D 蒙皮网格渲染角色。
   * 设计：透明 WebGL canvas 叠加层 + Three.js，仅渲染角色人体（背景/地面/
   *       关节控制点仍由 Canvas 2D 负责）。骨骼由现有 fk(ch) 关节坐标驱动，
   *       每个肢体生成"胶囊+球"蒙皮网格，绑定到对应骨骼。
   * 注意：Three.js 按需从 CDN 加载（首次开启 3D 模式才拉取）。
   * ================================================================ */
  let _3d=null;
  /* 3D 模式默认启用（用户可在导演台切换）；首次未设置时默认 3D */
  let _3dMode=!!(localStorage&&localStorage.getItem("zy_stage3d_3d")!=="0");
  var _3dFailed=false; /* true once Three.js/WebGL fails — triggers 2D fallback notice */
  let _3dThreeLoaded=false;
  /* Three.js 本地优先（不依赖网络），CDN 兜底 */
  const THREE_SOURCES=["resources/vendor/three.min.js","https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js"];
  function loadThree(cb,err){
    if(_3dThreeLoaded||(window.THREE&&THREE.Scene)){ _3dThreeLoaded=true; cb&&cb(window.THREE); return; }
    let i=0;
    const next=()=>{
      if(i>=THREE_SOURCES.length){ err&&err(); return; }
      const u=THREE_SOURCES[i++];
      const s=document.createElement("script");
      s.src=/^https?:/i.test(u)?u:(()=>{try{return new URL(u,document.baseURI).href;}catch(e){return u;}})();
      s.async=true;
      s.onload=()=>{ if(!window.THREE||!THREE.Scene){ next(); return; } _3dThreeLoaded=true; cb&&cb(window.THREE); };
      s.onerror=()=>{ next(); };
      document.head.appendChild(s);
    };
    next();
  }
  function ensure3D(cb){
    if(_3d){ cb&&cb(); return; }
    loadThree(function(THREE){
      if(_3d||!THREE) return;
      /* 容器：复用导演台主 canvas 的父元素，创建透明 WebGL 叠加层 */
      let host=canvas&&canvas.parentElement;
      if(!host) return;
      let glc=host.querySelector(".stage3d-gl");
      if(!glc){
        glc=document.createElement("canvas");
        glc.className="stage3d-gl";
        glc.style.cssText="position:absolute;inset:0;pointer-events:none;z-index:2;width:100%;height:100%";
        host.appendChild(glc);
      }      const renderer=new THREE.WebGLRenderer({canvas:glc,alpha:true,antialias:true});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
      renderer.setSize(W||canvas.clientWidth,H||canvas.clientHeight);
      renderer.setClearColor(0x000000,0);
      renderer.shadowMap.enabled=true;
      renderer.shadowMap.type=THREE.PCFSoftShadowMap;
      const scene=new THREE.Scene();
      const camera=new THREE.PerspectiveCamera(45,(W||640)/(H||360),0.1,200);
      /* 背景：深蓝灰渐变（对齐即梦 3D 导演台氛围），用 scene.background 加雾效增强纵深 */
      scene.fog=new THREE.Fog(0x141a28,14,42);
      /* 光照：环境 + 方向（模拟顶光）+ 补光 + 轮廓光，增强立体感 */
      const amb=new THREE.AmbientLight(0xffffff,0.7);
      const dir=new THREE.DirectionalLight(0xffffff,0.9); dir.position.set(-3,6,4);
      dir.castShadow=true;
      dir.shadow.mapSize.set(1024,1024);
      dir.shadow.camera.near=0.5; dir.shadow.camera.far=20;
      dir.shadow.camera.left=-5; dir.shadow.camera.right=5;
      dir.shadow.camera.top=8; dir.shadow.camera.bottom=-2;
      dir.shadow.bias=-0.0006;
      const fill=new THREE.DirectionalLight(0x88aaff,0.35); fill.position.set(4,2,-3);
      const rim=new THREE.DirectionalLight(0xffeedd,0.3); rim.position.set(0,3,-5); /* 轮廓光 */
      scene.add(amb); scene.add(dir); scene.add(fill); scene.add(rim);
      /* 地面阴影（ShadowMaterial 平面，让角色落地有影子） */
      const ground=new THREE.Mesh(
        new THREE.PlaneGeometry(6,6),
        new THREE.ShadowMaterial({opacity:0.22})
      );
      ground.rotation.x=-Math.PI/2; ground.position.y=0;
      ground.receiveShadow=true;
      scene.add(ground);
      /* 地面网格线（对齐即梦 3D 导演台：透视网格增强空间感） */
      const grid=new THREE.GridHelper(8,16,0x3a4a66,0x232d42);
      grid.position.y=0.002;
      scene.add(grid);
      /* 坐标轴指示（X红/Z蓝，对齐即梦左下角轴标） */
      const axes=new THREE.AxesHelper(1.2);
      axes.position.set(-2.5,0.02,-2.5);
      axes.material.transparent=true; axes.material.opacity=0.7;
      scene.add(axes);
      /* 世界根：随 view.yaw/pitch 旋转（与 Canvas 2D 投影一致） */
      const world=new THREE.Group(); scene.add(world);
      _3d={THREE,renderer,scene,camera,world,glc,mats:{},meshes:new Map(),lastChars:[],ground,grid,axes,xbot:null,xbotBones:null,xbotReady:false,xbotAnims:[],xbotMixer:null,xbotIsQuaternius:false};
      /* 预建材质（写实：皮肤次表面散射感、布料织物感） */
      _3d.mats.cloth=new THREE.MeshStandardMaterial({roughness:.82,metalness:.02,bumpScale:.02});
      _3d.mats.skin=new THREE.MeshStandardMaterial({roughness:.48,metalness:0});
      _3d.mats.hair=new THREE.MeshStandardMaterial({roughness:.65,metalness:.05});
      _3d.mats.eye=new THREE.MeshStandardMaterial({roughness:.25,metalness:.1});
      /* 加载 Mixamo 蒙皮人体模型（Xbot.glb，Three.js 官方示例，MIT 可商用） */
      loadXbotModel(THREE);
      cb&&cb();
    },function(){ _3dFailed=true; console.warn("[Stage3D] Three.js 加载失败，回退 2D 渲染"); try{ toast("3D 引擎加载失败，已切换为 2D 模式",true); }catch(e){} });
  }
  /* ★ 骨骼名规范化：three.js 的 GLTFLoader 会把 glTF 节点名里的冒号(:)转成下划线或去掉
     （PropertyBinding 不允许 ':'，自动 sanitize），所以 'mixamorig:Hips' 可能变成
     'mixamorigHips' 或 'mixamorig_Hips'。此函数同时兼容三种形态，返回规范骨骼名（去前缀）。 */
  function normalizeBoneName(raw){
    if(!raw) return null;
    var n=String(raw);
    /* 优先匹配带冒号 */
    if(n.indexOf("mixamorig:")===0) return n.slice("mixamorig:".length);
    /* 兼容无冒号 / 下划线形式 */
    if(n.indexOf("mixamorig_")===0) return n.slice("mixamorig_".length);
    if(n.indexOf("mixamorig")===0) return n.slice("mixamorig".length);
    return null;
  }
  function isMixamoBoneName(raw){ return normalizeBoneName(raw)!==null; }
  /* 各模型骨骼 → 画布导演台关节 映射表（多模型兼容） */
  /* Mixamo（Xbot 使用 mixamorig: 命名） */
  const MIXAMO_MAP={
    Hips:"hip", Spine:"hip", Spine1:"chest", Spine2:"chest",
    Neck:"neck", Head:"head", HeadTop_End:"head",
    LeftShoulder:"shoL", LeftArm:"armL", LeftForeArm:"foreL", LeftHand:"hndL",
    RightShoulder:"shoR", RightArm:"armR", RightForeArm:"foreR", RightHand:"hndR",
    LeftUpLeg:"hipL", LeftLeg:"thighL", LeftFoot:"shinL", LeftToeBase:"fotL",
    RightUpLeg:"hipR", RightLeg:"thighR", RightFoot:"shinR", RightToeBase:"fotR",
    LeftToe_End:"fotL", RightToe_End:"fotR"
  };
  /* Quaternius（灰豆同款，CC0 可商用；Blender 命名 .L/.R） */
  const QUATERNIUS_MAP={
    Hips:"hip", Abdomen:"chest", Torso:"chest", Neck:"neck", Head:"head",
    "Shoulder.L":"shoL", "Shoulder.R":"shoR",
    "UpperArm.L":"armL", "UpperArm.R":"armR",
    "LowerArm.L":"foreL", "LowerArm.R":"foreR",
    "Fist.L":"hndL", "Fist.R":"hndR",
    "UpperLeg.L":"thighL", "UpperLeg.R":"thighR",
    "LowerLeg.L":"shinL", "LowerLeg.R":"shinR",
    "Foot.L":"fotL", "Foot.R":"fotR",
    "PoleTarget.L":"shinL", "PoleTarget.R":"shinR"
  };
  /* 通用解析：骨骼名 → 画布关节 key（依次查 Mixamo→Quaternius→关键字兜底） */
  function resolveBoneMapKey(name){
    if(!name) return null;
    if(MIXAMO_MAP[name]) return MIXAMO_MAP[name];
    if(QUATERNIUS_MAP[name]) return QUATERNIUS_MAP[name];
    /* 关键字兜底（Humanoid 标准命名） */
    var L=name.toUpperCase();
    if(L.indexOf("HEAD")>=0) return "head";
    if(L.indexOf("NECK")>=0) return "neck";
    if(L.indexOf("TORSO")>=0||L.indexOf("SPINE")>=0) return "chest";
    if(L.indexOf("HIP")>=0||L.indexOf("ABDOMEN")>=0) return "hip";
    var sideL=L.indexOf("L")>0&&L.indexOf("R")<0, sideR=L.indexOf("R")>0&&L.indexOf("L")<0;
    if(L.indexOf("SHOULDER")>=0) return sideL?"shoL":(sideR?"shoR":"shoL");
    if(L.indexOf("UPPERARM")>=0||L.indexOf("ARM")===0&&L.indexOf("HAND")<0) return sideL?"armL":"armR";
    if(L.indexOf("FOREARM")>=0||L.indexOf("LOWERARM")>=0) return sideL?"foreL":"foreR";
    if(L.indexOf("HAND")>=0||L.indexOf("FIST")>=0) return sideL?"hndL":"hndR";
    if(L.indexOf("UPPERLEG")>=0||L.indexOf("THIGH")>=0) return sideL?"thighL":"thighR";
    if(L.indexOf("LOWERLEG")>=0||L.indexOf("SHIN")>=0||L.indexOf("KNEE")>=0) return sideL?"shinL":"shinR";
    if(L.indexOf("FOOT")>=0||L.indexOf("TOE")>=0) return sideL?"fotL":"fotR";
    return null;
  }
  /* 加载 quaternius / Xbot 蒙皮模型，建立骨骼引用 + 动画播放器（驱动写实人物） */
  function loadXbotModel(THREE){
    if(_3d.xbotReady) return;
    var loadGLTF=function(){
      if(!window.GLTFLoader){ console.warn("[Stage3D] GLTFLoader 未就绪"); return; }
      try{
        var loader=new window.GLTFLoader();
        /* 优先 quaternius（灰豆同款 CC0，自带24动画+材质可改色），失败回退 Xbot */
        var base=new URL("resources/vendor/quaternius-character.glb",document.baseURI).href;
        loader.load(base,function(gltf){
          setupCharacterModel(THREE,gltf);
        },undefined,function(){
          /* quaternius 加载失败 → 回退 Xbot */
          var base2=new URL("resources/vendor/Xbot.glb",document.baseURI).href;
          loader.load(base2,function(gltf2){
            setupCharacterModel(THREE,gltf2);
          },undefined,function(err){
            console.warn("[Stage3D] 人物模型加载失败，回退程序化人体",err&&err.message||err);
          });
        });
      }catch(e){ console.warn("[Stage3D] GLTFLoader 异常",e&&e.message||e); }
    };
    /* 动态加载 UMD GLTFLoader（依赖 window.THREE，须在 Three 后） */
    if(window.GLTFLoader){ loadGLTF(); return; }
    var s=document.createElement("script");
    var u=null;
    try{ u=new URL("resources/vendor/GLTFLoader.umd.js",document.baseURI).href; }catch(e){ u="resources/vendor/GLTFLoader.umd.js"; }
    s.src=u; s.async=true;
    s.onload=loadGLTF;
    s.onerror=function(){ console.warn("[Stage3D] GLTFLoader.umd.js 加载失败，回退程序化人体"); };
    document.head.appendChild(s);
  }
  /* 建立人物模型：收集骨骼 + 建立 AnimationMixer 动画播放器 */
  function setupCharacterModel(THREE,gltf){
    if(!_3d) return;
    var model=gltf.scene;
    /* 收集骨骼（用通用解析，兼容 quaternius/mixamo/standard） */
    var bones={};
    model.traverse(function(o){
      if(o.isBone&&o.name){
        var key=resolveBoneMapKey(o.name);
        if(key){
          /* 同名关节取左侧优先（L 优先 R），避免覆盖已有 */
          if(!(key in bones)||String(o.name).indexOf(".L")>0){ bones[key]=o; }
        }
      }
    });
    _3d.xbot=model;
    _3d.xbotBones=bones;
    _3d.xbotReady=true;
    _3d.xbotAnims=gltf.animations||[];
    /* 识别是否 quaternius 模型（骨骼名含居中的 Abdomen/Torso 或材质含 Shirt/Pants） */
    _3d.xbotIsQuaternius=Object.keys(bones).length>0 && (!!bones.chest||!!bones.hip);
    if(gltf.animations&&gltf.animations.length) _3d.xbotIsQuaternius=true;
    /* 建立 AnimationMixer（供角色克隆时复用动作） */
    try{
      _3d.xbotMixer=new THREE.AnimationMixer(model);
      _3d.xbotAction=null;
      var idle=null;
      _3d.xbotAnims.forEach(function(a){
        var nm=String(a.name||"").toLowerCase();
        if(nm==="idle"||nm==="characterarmature|idle") idle=a;
      });
      if(idle){ _3d.xbotAction=_3d.xbotMixer.clipAction(idle); _3d.xbotAction.play(); }
    }catch(e){ console.warn("[Stage3D] 动画播放器建立失败",e&&e.message); }
    /* ★ 修复「纸片人」：清空中胶囊人体缓存，角色重建为真实人体 */
    if(_3d.groups){
      _3d.groups.forEach(function(grp,key){
        try{ if(_3d.world&&grp) _3d.world.remove(grp); }catch(e){}
      });
      _3d.groups.clear();
    }
    console.log("[Stage3D] 人物模型已加载，骨骼映射:",Object.keys(bones).length,"| 动画:",_3d.xbotAnims.length);
    if(_3dMode) render3D();
  }
  /* 构建单个角色的蒙皮人体（胶囊肢体 + 球关节），返回 group */
  function buildBody3D(THREE,ch,clothColor,skinColor){
    const g=new THREE.Group();
    const skinM=_3d.mats.skin.clone(); skinM.color.set(skinColor);
    const clothM=_3d.mats.cloth.clone(); clothM.color.set(clothColor);
    /* 衣物材质：稍高粗糙度，布料感 */
    clothM.roughness=Math.max(0.5,clothM.roughness||0.7);
    clothM.metalness=0;
    const addMesh=(geo,mat)=>{ const m=new THREE.Mesh(geo,mat); m.castShadow=true; m.receiveShadow=true; g.add(m); return m; };
    /* ── 躯干：写实体块（对齐即梦人物建模，非单一胶囊）── */
    /* 胸部（上宽下窄的倒梯形，用缩放球体近似胸廓） */
    const chest=addMesh(new THREE.SphereGeometry(.155,18,14),clothM);
    chest.scale.set(1.15,0.82,0.72); chest.position.y=0.12;
    /* 腹部（收窄） */
    const abdomen=addMesh(new THREE.SphereGeometry(.13,16,12),clothM);
    abdomen.scale.set(0.95,0.85,0.68); abdomen.position.y=-0.12;
    /* 胸肌左右（体块，增强男性轮廓） */
    const pecL=addMesh(new THREE.SphereGeometry(.075,12,10),clothM);
    pecL.scale.set(1,0.72,0.62); pecL.position.set(-0.075,0.10,0.075);
    const pecR=addMesh(new THREE.SphereGeometry(.075,12,10),clothM);
    pecR.scale.set(1,0.72,0.62); pecR.position.set(0.075,0.10,0.075);
    /* 肩部球（三角肌体块，让肩线更立体） */
    const shoulderL=addMesh(new THREE.SphereGeometry(.085,14,12),clothM);
    const shoulderR=addMesh(new THREE.SphereGeometry(.085,14,12),clothM);
    /* 骨盆球（臀部体块） */
    const pelvis=addMesh(new THREE.SphereGeometry(.155,16,14),clothM);
    pelvis.scale.set(1.05,0.9,0.78);
    /* 髋部球（让髋线更立体） */
    const hipL=addMesh(new THREE.SphereGeometry(.095,12,10),clothM);
    const hipR=addMesh(new THREE.SphereGeometry(.095,12,10),clothM);
    /* 头（写实：略椭球） */
    const head=addMesh(new THREE.SphereGeometry(.155,22,18),skinM);
    head.scale.set(0.92,1.06,0.95);
    /* 下颌（让脸部有轮廓） */
    const jaw=addMesh(new THREE.SphereGeometry(.09,14,10),skinM);
    jaw.scale.set(0.9,0.72,0.8); jaw.position.y=-0.09;
    /* 头发（发盖：略大半球，覆盖头顶后侧） */
    const hairM=_3d.mats.hair.clone();
    const hair=addMesh(new THREE.SphereGeometry(.165,18,14),hairM);
    hair.scale.set(1.0,0.78,1.02); hair.position.y=0.06; hair.position.z=-0.02;
    /* 眼睛（两个小黑点，提升表情立体感） */
    const eyeM=_3d.mats.eye.clone(); eyeM.color.set(0x2a2a33);
    const eyeL=addMesh(new THREE.SphereGeometry(.02,8,6),eyeM);
    eyeL.position.set(-0.06,0.03,0.135);
    const eyeR=addMesh(new THREE.SphereGeometry(.02,8,6),eyeM);
    eyeR.position.set(0.06,0.03,0.135);
    /* 颈部 */
    const neck=addMesh(new THREE.CylinderGeometry(.062,.07,.16,12),skinM);
    /* 四肢（胶囊），皮肤/衣物材质——粗细按真实人体比例 */
    const limbs={};
    const limbDefs={
      armL:{r:.07,mat:clothM},foreL:{r:.058,mat:skinM},armR:{r:.07,mat:clothM},foreR:{r:.058,mat:skinM},
      thighL:{r:.09,mat:clothM},shinL:{r:.068,mat:clothM},thighR:{r:.09,mat:clothM},shinR:{r:.068,mat:clothM}
    };
    Object.keys(limbDefs).forEach(id=>{
      const d=limbDefs[id];
      limbs[id]=addMesh(new THREE.CapsuleGeometry(d.r,Math.max(.05,d.r*3),8,14),d.mat);
    });
    /* 手/脚（真实比例：手较小、脚略扁） */
    const handL=addMesh(new THREE.SphereGeometry(.052,12,10),skinM);
    const handR=addMesh(new THREE.SphereGeometry(.052,12,10),skinM);
    const footL=addMesh(new THREE.SphereGeometry(.058,12,10),clothM);
    footL.scale.set(1.1,0.72,1.35);
    const footR=addMesh(new THREE.SphereGeometry(.058,12,10),clothM);
    footR.scale.set(1.1,0.72,1.35);
    /* 接触阴影 AO 圆盘（脚下，对齐即梦人物落地感） */
    const aoTex=makeAOTexture(THREE);
    const ao=new THREE.Mesh(
      new THREE.PlaneGeometry(0.9,0.9),
      new THREE.MeshBasicMaterial({map:aoTex,transparent:true,opacity:0.42,depthWrite:false})
    );
    ao.rotation.x=-Math.PI/2; ao.position.y=0.015; ao.renderOrder=1;
    g.add(ao);
    g.userData={limbs,skinM,clothM,scale:ch.scale||1,chest,abdomen,pecL,pecR,head,jaw,hair,eyeL,eyeR,neck,handL,handR,footL,footR,shoulderL,shoulderR,hipL,hipR,pelvis,ao};
    return g;
  }
  /* 生成 AO 接触阴影贴图（径向渐变） */
  function makeAOTexture(THREE){
    var c=document.createElement("canvas"); c.width=c.height=128;
    var x=c.getContext("2d");
    var g=x.createRadialGradient(64,64,4,64,64,62);
    g.addColorStop(0,"rgba(0,0,0,.5)"); g.addColorStop(.45,"rgba(0,0,0,.26)");
    g.addColorStop(.75,"rgba(0,0,0,.07)"); g.addColorStop(1,"rgba(0,0,0,0)");
    x.fillStyle=g; x.fillRect(0,0,128,128);
    var t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; return t;
  }
  /* 把角色骨骼（现有 fk 输出的关节坐标）同步到 3D 蒙皮网格 */
  function syncBody3D(THREE,grp,ch){
    const ud=grp.userData, s=ud.scale||1;
    const P=fk(ch).P;
    const pos=(k)=>P[k]?[P[k][0],P[k][1],P[k][2]]:[0,0,0];
    /* Mixamo 蒙皮模型：直接驱动 mixamorig 骨骼（用 MIXAMO_MAP 映射 + fk 关节位置） */
    if(ud.mixamo&&ud.bones){
      syncMixamoBones(THREE,grp,ch,P,ud);
      /* 接触阴影随角色 x/z */
      if(ud.ao) ud.ao.position.set((ch.x||0),0.015,(ch.z||0));
      return;
    }
    const setPos=(m,pt)=>{ if(m&&pt) m.position.set(pt[0],pt[1],pt[2]); };
    const orient=(m,a,b)=>{
      if(!m||!a||!b) return;
      const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2];
      const d=Math.sqrt(dx*dx+dy*dy+dz*dz);
      if(d<0.001) return;
      const q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(dx/d,dy/d,dz/d));
      m.quaternion.copy(q);
      /* 胶囊长度自适应：让 mesh 拉伸到骨骼长度 */
      const desired=Math.max(.08,d);
      m.scale.y=desired/((m.geometry.parameters&&m.geometry.parameters.length)||1);
    };
    /* 躯干、骨盆、头、颈定位 */
    const hip=pos("hip"),chest=pos("chest"),neck=pos("neck"),head=pos("head");
    setPos(ud.chest,[(chest[0]+hip[0])/2,(chest[1]+hip[1])/2,(chest[2]+hip[2])/2]);
    orient(ud.chest,hip,chest);
    /* 腹部位於胸与髋之间 */
    setPos(ud.abdomen,[(chest[0]*0.35+hip[0]*0.65),(chest[1]*0.35+hip[1]*0.65),(chest[2]*0.35+hip[2]*0.65)]);
    orient(ud.abdomen,hip,chest);
    /* 胸肌随胸廓，略前 */
    setPos(ud.pecL,[(chest[0]-0.075),(chest[1]+0.02),(chest[2]+0.09)]);
    setPos(ud.pecR,[(chest[0]+0.075),(chest[1]+0.02),(chest[2]+0.09)]);
    setPos(ud.pelvis,hip);
    setPos(ud.head,head);
    setPos(ud.jaw,[(head[0]),(head[1]-0.09),(head[2]+0.02)]);
    /* 头发/眼睛随头部 */
    if(ud.hair) setPos(ud.hair,[(head[0]),(head[1]+0.06),(head[2]-0.02)]);
    if(ud.eyeL) setPos(ud.eyeL,[(head[0]-0.06),(head[1]+0.03),(head[2]+0.135)]);
    if(ud.eyeR) setPos(ud.eyeR,[(head[0]+0.06),(head[1]+0.03),(head[2]+0.135)]);
    setPos(ud.neck,[(neck[0]+head[0])/2,(neck[1]+head[1])/2,(neck[2]+head[2])/2]);
    orient(ud.neck,neck,head);
    /* 肩部/髋部球同步（增强立体感） */
    if(ud.shoulderL) setPos(ud.shoulderL,pos("shoL"));
    if(ud.shoulderR) setPos(ud.shoulderR,pos("shoR"));
    if(ud.hipL) setPos(ud.hipL,pos("hipL"));
    if(ud.hipR) setPos(ud.hipR,pos("hipR"));
    /* 四肢 */
    const bonePts={
      armL:["shoL","elbL"],foreL:["elbL","hndL"],armR:["shoR","elbR"],foreR:["elbR","hndR"],
      thighL:["hipL","kneL"],shinL:["kneL","fotL"],thighR:["hipR","kneR"],shinR:["kneR","fotR"]
    };
    Object.keys(ud.limbs).forEach(id=>{
      const mesh=ud.limbs[id],pts=bonePts[id];
      const a=pos(pts[0]),b=pos(pts[1]);
      setPos(mesh,[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2]);
      orient(mesh,a,b);
    });
    /* 手/脚 */
    setPos(ud.handL,pos("hndL"));
    setPos(ud.handR,pos("hndR"));
    setPos(ud.footL,pos("fotL"));
    setPos(ud.footR,pos("fotR"));
    /* 接触阴影随角色 x/z */
    if(ud.ao) setPos(ud.ao,[(ch.x||0),0.015,(ch.z||0)]);
    /* 整体：缩放与角色 scale 对齐（fk 已含 scale，无需再乘） */
  }
  /* 用 fk 关节坐标驱动 Mixamo 蒙皮骨骼（保持默认 T-pose 站姿，仅整体定位+缩放）
     对齐灰豆白膜标准人体：模型保持原始姿态（T-pose），不强制骨骼 position
     （glTF 子骨骼 position 是相对父骨骼的局部坐标，直接设世界坐标会破坏蒙皮层级导致扭曲） */
  function syncMixamoBones(THREE,grp,ch,P,ud){
    const bones=ud.bones, s=ud.scale||1;
    /* 模型整体定位到角色 x/z，缩放——保持默认姿态（T-pose） */
    grp.position.set((ch.x||0)*s, 0, (ch.z||0)*s);
    grp.scale.setScalar(s);
    /* 骨骼保持默认姿态，不做 position 强制驱动（避免破坏蒙皮父子层级） */
    /* 若要摆姿势，应驱动骨骼 rotation（局部欧拉），而非 position（世界坐标） */
  }
  function render3D(){
    if(!_3d) return;
    const T=_3d.THREE, r=_3d.renderer, scene=_3d.scene, camera=_3d.camera, world=_3d.world;
    if(!world) return;
    /* ★ 尺寸兜底：canvas 尺寸为 0 时（导演台刚打开/未布局），用父容器或窗口尺寸，
       否则 WebGL canvas 会是 0×0，模型根本渲染不出来（灰豆重制修复） */
    let vw=W, vh=H;
    if(!vw||!vh){
      const c=canvas||$("stCanvas");
      if(c){ vw=c.clientWidth||c.offsetWidth||0; vh=c.clientHeight||c.offsetHeight||0; }
    }
    if(!vw||!vh){
      const host=(canvas||$("stCanvas")||{}).parentElement;
      if(host){ vw=host.clientWidth||0; vh=host.clientHeight||0; }
    }
    if(!vw||!vh){
      /* 最后兜底：用窗口尺寸 */
      vw=Math.max(640,(window.innerWidth||960)*0.8);
      vh=Math.max(360,(window.innerHeight||600)*0.7);
    }
    W=vw; H=vh;
    /* 动画时钟：驱动 Idle 呼吸等循环动作 */
    if(!_3d.clock) _3d.clock=new T.Clock();
    const dt=_3d.clock.getDelta();
    r.setSize(W,H);
    camera.aspect=W/H; camera.updateProjectionMatrix();
    /* 相机：从现有 view(yaw/pitch/dist) 换算成球面坐标环绕原点，视线朝向角色中心 */
    const targetY=0.95;
    const cy=Math.cos(view.yaw), sy=Math.sin(view.yaw);
    const cp=Math.cos(view.pitch), sp=Math.sin(view.pitch);
    const dist=Math.max(3.2,view.dist*0.85);
    camera.position.set(dist*sy*cp, targetY+dist*sp*0.9, dist*cy*cp);
    camera.lookAt(0,targetY,0);
    /* 世界组不旋转：角色已是世界坐标（fk 输出含 ch.x/ch.z） */
    world.rotation.set(0,0,0);
    /* 复用 mesh：按角色 key 缓存 3D group，仅首次构建，后续同步骨骼（对齐即梦平滑渲染，避免每帧重建） */
    if(!_3d.groups) _3d.groups=new Map();
    const seen=new Set();
    chars.forEach((ch,ci)=>{
      const key=ch.no||("ch"+ci);
      let grp=_3d.groups.get(key);
      /* ★ 双保险：Xbot 已就绪但缓存仍是程序化胶囊人（无 mixamo 标记）→ 强制替换为蒙皮人体 */
      if(grp && _3d.xbotReady && _3d.xbot && (!grp.userData || !grp.userData.mixamo)){
        try{ _3d.world.remove(grp); }catch(e){}
        _3d.groups.delete(key);
        grp=null;
      }
      if(!grp){
        /* 优先用 Mixamo 蒙皮模型（Xbot），否则回退程序化人体 */
        if(_3d.xbotReady&&_3d.xbot){
          grp=buildMixamoBody3D(T,ch,ch.outfit||"#52657f",ch.color||"#d8c9a3");
        } else {
          grp=buildBody3D(T,ch,ch.outfit||"#52657f",ch.color||"#d8c9a3");
        }
        world.add(grp);
        _3d.groups.set(key,grp);
      }
      syncBody3D(T,grp,ch);
      /* 驱动角色动画（Idle / 选定动作） */
      if(grp.userData&&grp.userData.mixer){ try{ grp.userData.mixer.update(dt); }catch(e){} }
      seen.add(key);
    });
    /* 移除已删除角色 */
    _3d.groups.forEach((grp,key)=>{
      if(!seen.has(key)){ world.remove(grp); _3d.groups.delete(key); }
    });
    /* 移动/旋转模式的绿色圆环手柄（Three.js 环，叠加在角色脚下） */
    syncMoveRing3D(T,world);
    r.render(scene,camera);
  }
  /* 3D 移动圆环手柄：选中角色脚下渲染绿色/橙色环，随角色移动 */
  function syncMoveRing3D(T,world){
    if(!_3d.ring){
      const ring=new T.Mesh(
        new T.RingGeometry(0.9,1.0,48),
        new T.MeshBasicMaterial({color:0x4ce07a,transparent:true,opacity:0.85,side:T.DoubleSide})
      );
      ring.rotation.x=-Math.PI/2; ring.position.y=0.02;
      const inner=new T.Mesh(
        new T.RingGeometry(0.55,0.62,48),
        new T.MeshBasicMaterial({color:0x4ce07a,transparent:true,opacity:0.25,side:T.DoubleSide})
      );
      inner.rotation.x=-Math.PI/2; inner.position.y=0.021;
      ring.userData.inner=inner;
      _3d.ring=ring; world.add(ring); world.add(inner);
    }
    if((tool==="move"||tool==="rotate")&&sel>=0&&chars[sel]){
      _3d.ring.visible=true; _3d.ring.userData.inner.visible=true;
      _3d.ring.position.x=chars[sel].x||0; _3d.ring.position.z=chars[sel].z||0;
      _3d.ring.userData.inner.position.x=chars[sel].x||0; _3d.ring.userData.inner.position.z=chars[sel].z||0;
      const col=tool==="move"?0x4ce07a:0xffb84c;
      _3d.ring.material.color.set(col); _3d.ring.userData.inner.material.color.set(col);
      _3d.ring.userData.inner.material.opacity=0.25;
    } else {
      _3d.ring.visible=false; _3d.ring.userData.inner.visible=false;
    }
  }
  /* 构建蒙皮人体：克隆 quaternius/Xbot 模型，按材质分项着色（肤色/服装/头发可独立改色），建立骨骼+动画 */
  function buildMixamoBody3D(THREE,ch,clothColor,skinColor){
    const g=new THREE.Group();
    /* 克隆模型（保留蒙皮），并重新收集骨骼 */
    const model=_3d.xbot.clone(true);
    const bones={};
    model.traverse(function(o){
      if(o.isBone&&o.name){
        const key=resolveBoneMapKey(o.name);
        /* L 侧优先（避免 R 覆盖 L） */
        if(key && (!(key in bones) || String(o.name).indexOf(".L")>0)) bones[key]=o;
      }
      /* 按材质名分项着色（quaternius 有 Skin/Shirt/Pants/Hair/Boots/Eye 等独立材质） */
      if(o.isMesh&&o.material){
        const mats=Array.isArray(o.material)?o.material:[o.material];
        mats.forEach(function(m){
          if(!m) return;
          const mn=String(m.name||"").toLowerCase();
          if(m.color){
            if(mn.indexOf("skin")>=0){
              /* 肤色：用角色 color（可自定义） */
              m.color.set(skinColor||"#e8cdb0");
            } else if(mn.indexOf("hair")>=0){
              m.color.set(ch.hairColor||"#3a2a1a");
            } else if(mn.indexOf("eye")>=0||mn.indexOf("pupil")>=0){
              /* 眼睛保持深色 */
              if(mn.indexOf("pupil")>=0) m.color.set(0x0a0a0a);
            } else if(mn.indexOf("shirt")>=0||mn.indexOf("pants")>=0||mn.indexOf("boot")>=0||mn.indexOf("undershirt")>=0||mn.indexOf("detail")>=0){
              /* 服装：用角色 outfit 色（可自定义） */
              m.color.set(ch.outfit||clothColor||"#52657f");
            } else if(mn.indexOf("white")>=0){
              /* 白色部件（眼睛白/牙等）保留白 */
              m.color.set(0xf0f0f0);
            } else {
              /* 其他/无材质的网格（Xbot 白膜）：用服装色 */
              m.color.set(_3d.xbotIsQuaternius ? (ch.outfit||clothColor||"#52657f") : 0xaab4c0);
            }
            if(m.roughness!==undefined) m.roughness=0.62;
            if(m.metalness!==undefined) m.metalness=0.04;
          }
        });
      }
    });
    g.add(model);
    /* ★ 不做 Box3 归一化：quaternius 模型真实身高约 2.0 单位（骨骼世界坐标实证：
       Hips y≈0.99, Head y≈2.02），本身即合理尺度。
       之前的 Box3.setFromObject 会把异常大的 IK 极向量目标（PoleTarget, Z≈-274）
       也算进包围盒，导致缩放系数错成 0.02、位置错位 → 身体被推出视野（只剩头）。
       直接保持原始尺寸，由下方 syncMixamoBones 定位 group 即可。 */
    model.updateMatrixWorld(true);
    /* 接触阴影 AO 圆盘 */
    const aoTex=makeAOTexture(THREE);
    const ao=new THREE.Mesh(
      new THREE.PlaneGeometry(0.9,0.9),
      new THREE.MeshBasicMaterial({map:aoTex,transparent:true,opacity:0.42,depthWrite:false})
    );
    ao.rotation.x=-Math.PI/2; ao.position.y=0.015; ao.renderOrder=1;
    g.add(ao);
    /* 每个角色独立的动画播放器（克隆时复用原始 clip，避免共享骨骼冲突） */
    let mixer=null, action=null;
    try{
      if(THREE.AnimationMixer && _3d.xbotAnims && _3d.xbotAnims.length){
        mixer=new THREE.AnimationMixer(model);
        const idle=_3d.xbotAnims.find(function(a){ const n=String(a.name||"").toLowerCase(); return n==="idle"||n.endsWith("|idle"); });
        if(idle){ action=mixer.clipAction(idle); action.play(); }
      }
    }catch(e){}
    g.userData={skinM:null,clothM:null,scale:ch.scale||1,mixamo:true,bones:bones,ao:ao,mixer:mixer,action:action};
    return g;
  }
  function ensure3DOnDemand(){
    if(_3dMode) ensure3D(function(){ render3D(); });
  }
  /* 暴露：供 render() 调用（注意：IIFE 内不能引用 const Stage3D 名——TDZ；
     用局部 api 对象，return 时随对象导出，避免 "Cannot access 'Stage3D' before initialization"） */
  var api = {};
  api._3d={ensure3D,render3D,ensure3DOnDemand,get mode(){return _3dMode;},set mode(v){_3dMode=!!v;try{localStorage.setItem("zy_stage3d_3d",_3dMode?"1":"0");}catch(e){} if(_3dMode){ if(_3d&&_3d.glc)_3d.glc.style.display="block"; ensure3D(function(){render3D();}); } else if(_3d&&_3d.glc){ _3d.glc.style.display="none"; }},dispose(){if(_3d){_3d.renderer.dispose();_3d=null;}}};

  /* ---------------- 拾取与拖拽（关节 IK） ---------------- */
  function screenJoints(){
    const out=[];
    chars.forEach(ch=>{
      const {P}=fk(ch);
      CTL.forEach(c=>{
        const p=project(P[c.j],W,H,view); if(!p) return;
        out.push({ch,j:c.j,b:c.b,t:c.t,sx:p.sx,sy:p.sy,z:p.z});
      });
    });
    return out.sort((a,b)=>b.z-a.z);
  }
  function pick(x,y){
    let best=null,bd=1e9;
    screenJoints().forEach(o=>{ const d=Math.hypot(o.sx-x,o.sy-y); if(d<bd||(d===bd&&best&&o.z<best.z)){ bd=d; best=o; } });
    return bd<=18?best:null;
  }
  /* 骨链：从末端骨骼向上追溯父链（拖手时肩肘跟随，拖脚时大腿跟随） */
  function chainOf(id){
    const out=[id]; let cur=BONE_BY_ID[id];
    for(let i=0;i<4;i++){
      if(cur.id==="spine") break;
      const pb=BONES.find(x=>x.to===cur.from&&x.id!==cur.id);
      if(!pb||pb.id==="spine"||out.indexOf(pb.id)>=0) break;
      out.push(pb.id); cur=pb;
    }
    return out;
  }
  /* 单骨骼一步：阻尼最小二乘，把 endJoint 的投影推向目标（奇异时也不发散） */
  function ikStep(ch,bid,endJoint,tx,ty,maxStep){
    const pose=ch.pose||(ch.pose={});
    if(!pose[bid]) pose[bid]=[0,0];
    const step=2; /* 差分步长（度） */
    const cur=project(fk(ch).P[endJoint],W,H,view); if(!cur) return;
    const ex=tx-cur.sx, ey=ty-cur.sy;
    if(Math.hypot(ex,ey)<1.2) return;
    const g=[];
    [[1,0],[0,1]].forEach(d=>{
      const old=[pose[bid][0],pose[bid][1]];
      pose[bid]=[old[0]+d[0]*step,old[1]+d[1]*step];
      const p2=project(fk(ch).P[endJoint],W,H,view);
      pose[bid]=old;
      g.push(p2?[(p2.sx-cur.sx)/step,(p2.sy-cur.sy)/step]:[0,0]);
    });
    const j00=g[0][0], j10=g[0][1], j01=g[1][0], j11=g[1][1];
    const b0=j00*ex+j10*ey, b1=j01*ex+j11*ey;
    let A00=j00*j00+j10*j10, A01=j00*j01+j10*j11, A11=j01*j01+j11*j11;
    const lam=0.05*(A00+A11)+1e-6;
    A00+=lam; A11+=lam;
    const det=A00*A11-A01*A01;
    if(!isFinite(det)||Math.abs(det)<1e-12) return;
    const d0=(b0*A11-b1*A01)/det, d1=(A00*b1-A01*b0)/det;
    const cl=v=>clamp(v,-maxStep,maxStep);
    pose[bid]=[limitAngle(bid,0,pose[bid][0]+cl(d0)),limitAngle(bid,1,pose[bid][1]+cl(d1))];
  }
  /* 链式 IK：整条肢体协同，拖哪动哪 */
  function ikSolve(ch,boneId,tx,ty){
    const b=BONE_BY_ID[boneId];
    const chain=chainOf(boneId);
    for(let round=0;round<3;round++){
      for(let i=0;i<chain.length;i++){
        for(let k=0;k<3;k++) ikStep(ch,chain[i],b.to,tx,ty,10);
      }
    }
  }
  /* 屏幕→地面（y=0）反投影：把画布像素坐标反算世界 x/z（供移动模式拖拽角色用） */
  function unprojectGround(sx,sy,w,h,v){
    const cy=Math.cos(v.yaw), sy0=Math.sin(v.yaw);
    const cp=Math.cos(v.pitch), sp=Math.sin(v.pitch);
    const f=Math.min(w,h)*0.92;
    const a=sx-w/2, b=h/2-sy;
    let z2;
    if(Math.abs(sp)>1e-4){ z2=v.dist/(1+b*cp/(f*sp)); }
    else{ z2=v.dist; }
    const x1=a*z2/f;
    const z1=Math.abs(sp)>1e-4?-b*z2/(f*sp):0;
    /* 反旋：x1=px*cy-pz*sy, z1=px*sy+pz*cy → px=x1*cy+z1*sy, pz=-x1*sy+z1*cy */
    const px=x1*cy+z1*sy0;
    const pz=-x1*sy0+z1*cy;
    return {x:px,z:pz,z2};
  }
  /* 拾取角色（髋部投影附近，供移动/旋转模式选中角色用） */
  function pickActorNear(x,y){
    let best=null,bd=48;
    chars.forEach((ch,idx)=>{
      const {P}=fk(ch);
      const p=project(P.hip,W,H,view); if(!p) return;
      const d=Math.hypot(p.sx-x,p.sy-y);
      if(d<bd){ bd=d; best=idx; }
    });
    return best;
  }
  function bindView(){
    canvas.addEventListener("pointerdown",e=>{
      if(animTimer) stopAnim();
      const r=canvas.getBoundingClientRect();
      const mx=e.clientX-r.left, my=e.clientY-r.top;
      const hit=tool==="pose"?pick(mx,my):null;
      if(hit){
        sel=chars.indexOf(hit.ch); selJoint=hit.j; markSel(); syncJoint(); syncTrans(); renderTree(); render();
        drag={mode:"ik",ch:hit.ch,b:hit.b};
      }else if(tool==="move"){
        /* 移动模式：点角色或地面圆环 → 移动该角色（点空白则移动当前选中） */
        const ai=pickActorNear(mx,my);
        let ch=(ai!=null)?chars[ai]:(chars[sel]||null);
        if(!ch){ toast("先选中要移动的角色，或点击角色身上",true); drag={mode:"view",x:e.clientX,y:e.clientY,yaw:view.yaw,pitch:view.pitch}; }
        else{
          sel=chars.indexOf(ch); selJoint=null; markSel(); syncTrans(); renderTree(); render();
          drag={mode:"move",ch:ch,x:e.clientX,y:e.clientY,startX:ch.x,startZ:ch.z};
        }
      }else if(tool==="rotate"){
        /* 旋转模式：拖拽左右旋转选中角色朝向 */
        const ai=pickActorNear(mx,my);
        let ch=(ai!=null)?chars[ai]:(chars[sel]||null);
        if(!ch){ toast("先选中要旋转的角色，或点击角色身上",true); drag={mode:"view",x:e.clientX,y:e.clientY,yaw:view.yaw,pitch:view.pitch}; }
        else{
          sel=chars.indexOf(ch); selJoint=null; markSel(); syncTrans(); renderTree(); render();
          drag={mode:"rotate",ch:ch,x:e.clientX,rot0:(ch.rot||0)};
        }
      }else{
        drag={mode:"view",x:e.clientX,y:e.clientY,yaw:view.yaw,pitch:view.pitch};
      }
      try{ canvas.setPointerCapture(e.pointerId); }catch(_){}
    });
    canvas.addEventListener("pointermove",e=>{
      if(!drag){
        const r=canvas.getBoundingClientRect();
        const h=tool==="pose"?pick(e.clientX-r.left,e.clientY-r.top):null;
        const changed=(!!h)!==(!!hoverJoint)||(h&&hoverJoint&&(h.j!==hoverJoint.j||h.ch!==hoverJoint.ch));
        hoverJoint=h;
        canvas.style.cursor=h?"grab":(tool==="move"||tool==="rotate"?"grab":(tool==="pose"?"default":"grab"));
        if(changed) render();
        return;
      }
      if(drag.mode==="ik"){
        const r=canvas.getBoundingClientRect();
        ikSolve(drag.ch,drag.b,e.clientX-r.left,e.clientY-r.top);
        syncJoint(); render();
      }else if(drag.mode==="move"&&drag.ch){
        const r=canvas.getBoundingClientRect();
        const g=unprojectGround(e.clientX-r.left,e.clientY-r.top,W,H,view);
        drag.ch.x=clamp(g.x,-16,16); drag.ch.z=clamp(g.z,-16,16);
        syncTrans(); render();
      }else if(drag.mode==="rotate"&&drag.ch){
        drag.ch.rot=drag.rot0+(e.clientX-drag.x)*0.012;
        syncTrans(); render();
      }else{
        view.yaw=drag.yaw+(e.clientX-drag.x)*0.008;
        view.pitch=clamp(drag.pitch-(e.clientY-drag.y)*0.006,-0.12,1.15);
        render();
      }
    });
    const end=()=>{ if(drag){ drag=null; saveScene(); } };
    canvas.addEventListener("pointerup",end);
    canvas.addEventListener("pointercancel",end);
    canvas.addEventListener("pointerleave",()=>{ if(hoverJoint){ hoverJoint=null; render(); } });
    canvas.addEventListener("wheel",e=>{ e.preventDefault(); view.dist=clamp(view.dist*(1+e.deltaY*0.0012),3.2,26); render(); saveScene(); },{passive:false});
  }

  /* ---------------- 左侧资产库 / 底部姿势条 ---------------- */
  function poseThumb(p){
    const g=id=>{ const a=p.p[id]; return a?[a[0],a[1]]:[0,0]; };
    const f=(x,n)=>Number(x).toFixed(n||1);
    const mk=(baseDeg,axis,l)=>{
      const a=g(baseDeg);
      /* 缩略图平面：手臂用 rx 上下摆，腿用 ry 前后摆（近似） */
      const dx=axis==="arm"?(baseDeg.indexOf("L")>=0?-Math.cos(a[1]*D2R):Math.cos(a[1]*D2R)):Math.sin(a[0]*D2R);
      const dy=axis==="arm"?Math.sin(a[1]*D2R):-Math.cos(a[0]*D2R);
      return [dx*l, dy*l];
    };
    const aL=mk("clavL","arm",12), aR=mk("clavR","arm",12);
    const lL=mk("thighL","leg",14), lR=mk("thighR","leg",14);
    const path=(x1,y1,x2,y2,c)=>'<path d="M'+f(x1)+' '+f(y1)+' L'+f(x2)+' '+f(y2)+'" stroke="'+c+'" stroke-width="2.3" stroke-linecap="round" fill="none"/>';
    return '<svg viewBox="-20 -4 40 60" width="30" height="42">'+
      '<circle cx="0" cy="6" r="4.6" fill="#cfd4de"/>'+
      path(0,11,0,28,"#cfd4de")+
      path(0,15,aL[0],15+aL[1],"#cfd4de")+
      path(0,15,aR[0],15+aR[1],"#cfd4de")+
      path(0,28,lL[0],28+lL[1],"#cfd4de")+
      path(0,28,lR[0],28+lR[1],"#cfd4de")+
      '</svg>';
  }
  function silhouette(r){
    return '<svg viewBox="0 0 40 56" width="26" height="36">'+
      '<circle cx="20" cy="10" r="5" fill="'+r.skin+'"/>'+
      '<path d="M20 15 L20 34 M20 20 L10 26 M20 20 L30 26 M20 34 L14 50 M20 34 L26 50" stroke="'+r.skin+'" stroke-width="3" stroke-linecap="round" fill="none"/></svg>';
  }
  function renderRoleLibrary(box){
    box.textContent="";const form=document.createElement("div");form.className="st-scene-maker st-role-maker";const title=document.createElement("b");title.textContent="新建角色模型";const name=document.createElement("input");name.maxLength=32;name.placeholder="角色名称 / 外观类型";const colors=document.createElement("div");colors.className="st-scene-colors";const skin=document.createElement("input");skin.type="color";skin.value="#d8c0a0";skin.title="肤色";const outfit=document.createElement("input");outfit.type="color";outfit.value="#52657f";outfit.title="服装材质";const add=document.createElement("button");add.type="button";add.textContent="+ 添加到角色库";
    add.onclick=()=>{const n=name.value.trim();if(!n){toast("先填写角色名称",true);name.focus();return;}if(customRoles.length>=20){toast("自定义角色最多 20 个",true);return;}customRoles.push({no:"C"+String(customRoles.length+1).padStart(2,"0"),name:n,skin:skin.value,outfit:outfit.value});saveScene(true);renderLib();toast("角色模型已加入资产库："+n);};
    colors.append(skin,outfit);form.append(title,name,colors,add);box.appendChild(form);
    ROLES.concat(customRoles).forEach((r,i)=>{const item=document.createElement("button");item.type="button";item.className="libitem";item.dataset.i=String(i);item.innerHTML='<div class="th"><span class="no">'+esc(r.no)+'</span>'+silhouette(r)+'</div><div class="nm">'+esc(r.name)+'</div>';item.onclick=()=>addActor(i);box.appendChild(item);});
  }  function chooseScene(id){sceneId=id;render();saveScene(true);renderLib();toast("已切换场景："+currentScene().name);}
  function renderSceneLibrary(box){
    box.textContent="";
    const form=document.createElement("div");form.className="st-scene-maker";
    const title=document.createElement("b");title.textContent="新建场景";
    const name=document.createElement("input");name.maxLength=32;name.placeholder="场景名称";
    const desc=document.createElement("input");desc.maxLength=180;desc.placeholder="场景描述（同步到画布提示词）";
    const colors=document.createElement("div");colors.className="st-scene-colors";
    const top=document.createElement("input");top.type="color";top.value="#343947";top.title="环境主色";
    const bottom=document.createElement("input");bottom.type="color";bottom.value="#10141d";bottom.title="地面与暗部颜色";
    const add=document.createElement("button");add.type="button";add.textContent="+ 保存自定义场景";
    add.onclick=()=>{const n=name.value.trim();if(!n){toast("先填写场景名称",true);name.focus();return;}if(customScenes.length>=12){toast("自定义场景最多 12 个",true);return;}const x={id:"custom-"+Date.now().toString(36),name:n,description:desc.value.trim()||n,top:top.value,bottom:bottom.value,accent:top.value,kind:"custom"};customScenes.push(x);sceneId=x.id;saveScene(true);renderLib();render();toast("场景已保存并应用："+n);};
    colors.append(top,bottom);form.append(title,name,desc,colors,add);box.appendChild(form);
    SCENE_PRESETS.concat(customScenes).forEach(sc=>{const card=document.createElement("button");card.type="button";card.className="st-scene-card"+(sceneId===sc.id?" on":"");card.style.background="linear-gradient(145deg,"+sc.top+","+sc.bottom+")";const nm=document.createElement("b");nm.textContent=sc.name;const ds=document.createElement("small");ds.textContent=sc.description;card.append(nm,ds);card.onclick=()=>chooseScene(sc.id);box.appendChild(card);});
  }  let libTab="role";
  function renderLib(){
    const box=$("stLib"); if(!box) return;
    if(libTab==="role"){
      renderRoleLibrary(box);
    }else if(libTab==="pose"){
      box.innerHTML=POSES.map((p,i)=>'<div class="libitem pose" data-p="'+i+'"><div class="th"><span class="no">'+String(i+1).padStart(3,"0")+'</span>'+poseThumb(p)+'</div><div class="nm">'+esc(p.n)+'</div></div>').join("");
      box.querySelectorAll(".libitem").forEach(el=>el.onclick=()=>applyPose(+el.dataset.p));
    }else if(libTab==="gallery"){
      /* 姿势参考库：73 组 AI 姿势（ai-pose-gallery-zh），点击缩略图应用骨骼预设到选中角色 */
      const G=(window.POSE_GALLERY||[]);
      box.innerHTML='<div class="pg-hint">点击姿势缩略图，把该姿势的骨骼预设应用到选中角色</div>'+
        G.map((g,i)=>'<div class="libitem pose pg-item" data-g="'+i+'" title="'+esc(g.名称)+'"><div class="th"><img src="'+esc(g.img)+'" alt="'+esc(g.名称)+'" loading="lazy"><span class="no">'+esc(g.编号)+'</span><span class="pg-cat">'+esc(g.分类)+'</span></div><div class="nm">'+esc(g.名称)+'</div></div>').join("");
      box.querySelectorAll(".pg-item").forEach(el=>el.onclick=()=>applyGalleryPose(+el.dataset.g));
    }else if(libTab==="canvas"){
      const nodes=Canvas.getNodes().filter(n=>["image","video","text"].includes(n.type));box.textContent="";
      if(!nodes.length){box.innerHTML='<div class="drama-empty">画布上还没有可引用的图片、视频或文本节点。先在画布创建资产，再回到这里选择。</div>';return;}
      nodes.forEach(n=>{const item=document.createElement("div");item.className="libitem canvas-asset"+(String(targetNodeId)===String(n.id)?" target":"");const th=document.createElement("div");th.className="th";const no=document.createElement("span");no.className="no";no.textContent="#"+n.id;th.appendChild(no);let src=n.type==="image"&&typeof n.out==="string"?n.out:n.type==="video"&&n.out?(n.out.thumbnail||n.out.url):null;if(!src&&n.p&&Array.isArray(n.p.refs))src=n.p.refs[0]||null;if(src&&(n.type!=="video"||n.out&&n.out.thumbnail)){const im=document.createElement("img");im.src=src;im.alt="";th.appendChild(im);}else{const ic=document.createElement("span");ic.className="asset-icon";ic.textContent=n.type==="video"?"▶":n.type==="text"?"T":"▧";th.appendChild(ic);}const nm=document.createElement("div");nm.className="nm";nm.textContent=(n.ta&&n.ta.value?n.ta.value.slice(0,35):n.type+" 节点");item.append(th,nm);item.onclick=()=>setTargetNode(n);box.appendChild(item);});
    }else if(libTab==="scene"){
      renderSceneLibrary(box);
    }else{
      const items=libTab==="cam"?[["▣","相机 1"],["▣","相机 2"]]:[["☀","主光"],["☀","补光"]];
      box.innerHTML=items.map((it,i)=>'<div class="libitem"><div class="th"><span class="no">'+(i+1)+'</span><span style="font-size:20px;color:#cfd4de">'+it[0]+'</span></div><div class="nm">'+esc(it[1])+'</div></div>').join("");
      box.querySelectorAll(".libitem").forEach(el=>el.onclick=()=>toast("已选择："+el.querySelector(".nm").textContent));
    }
  }
  function renderPoseBar(){
    const box=$("stPoseBar"); if(!box) return;
    box.innerHTML=POSES.map((p,i)=>'<button type="button" data-p="'+i+'">'+esc(p.n)+'</button>').join("");
    box.querySelectorAll("button").forEach(b=>b.onclick=()=>applyPose(+b.dataset.p));
    markPoseBar();
  }
  function markPoseBar(){
    const box=$("stPoseBar"); if(!box) return;
    const cur=chars[sel]&&chars[sel].poseName;
    box.querySelectorAll("button").forEach(b=>b.classList.toggle("on",POSES[+b.dataset.p].n===cur));
  }
  function applyPose(i){
    if(animTimer||actionTimer) stopAnim();
    const p=POSES[i];
    if(sel<0||!chars[sel]){ toast("请先在右侧「层级」里选中一个角色",true); return; }
    chars[sel].pose={}; BONES.forEach(b=>{ const a=p.p[b.id]; if(Array.isArray(a)) chars[sel].pose[b.id]=[limitAngle(b.id,0,a[0]),limitAngle(b.id,1,a[1])]; });
    chars[sel].hipY=p.hipY||0;
    chars[sel].poseName=p.n;
    selJoint=null; render(); syncJoint(); markPoseBar(); updateStatus(); updateFrameState();
    saveScene(); toast("已应用姿势："+p.n);
  }
  /* 应用姿势参考库的骨骼预设（来自 ai-pose-gallery 中文版） */
  function applyGalleryPose(i){
    if(animTimer||actionTimer) stopAnim();
    const G=(window.POSE_GALLERY||[]), g=G[i];
    if(!g){ toast("姿势数据未加载",true); return; }
    if(sel<0||!chars[sel]){ toast("请先在右侧「层级」里选中一个角色",true); return; }
    chars[sel].pose={}; BONES.forEach(b=>{ const a=g.pose[b.id]; if(Array.isArray(a)) chars[sel].pose[b.id]=[limitAngle(b.id,0,a[0]),limitAngle(b.id,1,a[1])]; });
    chars[sel].hipY=g.hipY||0;
    chars[sel].poseName=g.名称;
    selJoint=null; render(); syncJoint(); markPoseBar(); updateStatus(); updateFrameState();
    saveScene(); toast("已应用姿势："+g.名称+"（"+g.分类+"）");
  }
  function resetPose(){
    if(animTimer||actionTimer) stopAnim();
    if(sel<0||!chars[sel]){ toast("请先选中角色",true); return; }
    chars[sel].pose={}; chars[sel].hipY=0; chars[sel].poseName="T 姿态"; selJoint=null;
    render(); syncJoint(); markPoseBar(); updateStatus(); updateFrameState(); saveScene(); toast("姿势已复位为 T 姿态");
  }
  /* 左右镜像当前角色姿势（交换左右骨骼并取反左右摆角度，对齐灰豆「镜像」） */
  function mirrorPose(){
    if(sel<0||!chars[sel]){ toast("请先选中角色",true); return; }
    const c=chars[sel];
    const SWAP={clavL:"clavR",clavR:"clavL",armL:"armR",armR:"armL",foreL:"foreR",foreR:"foreL",thighL:"thighR",thighR:"thighL",shinL:"shinR",shinR:"shinL"};
    const np={};
    for(const k in (c.pose||{})){
      const v=c.pose[k]; if(!Array.isArray(v)) continue;
      if(SWAP[k]) np[SWAP[k]]=[-(v[0]||0),v[1]||0]; /* 左右摆(ry)取反，前后摆(rx)不变 */
      else np[k]=[v[0]||0,v[1]||0];
    }
    c.pose=np; c.poseName=null;
    render(); syncJoint(); markPoseBar(); updateStatus(); saveScene(); toast("已左右镜像当前姿势");
  }

  /* ---------------- 层级 / 变换 / 关节面板 ---------------- */
  function addActor(i){
    if(animTimer) stopAnim();
    if(chars.length>=14){ toast("场景最多添加 14 个角色，避免拖拽与渲染过慢",true); return; }
    const r=ROLES.concat(customRoles)[i]; if(!r){toast("找不到该角色模型",true);return;} const n=chars.length; const ang=n*0.95;
    chars.push({x:+(Math.cos(ang)*1.7).toFixed(2), z:+(Math.sin(ang)*1.7).toFixed(2), name:r.name, color:r.skin, outfit:r.outfit||OUTFIT_COLORS[i%OUTFIT_COLORS.length], no:r.no,
      rot:0, scale:1, pose:{}, hipY:0, poseName:"T 姿态", actionName:"", actionFrames:[], selected:false});
    sel=chars.length-1; selJoint=null; markSel(); renderTree(); syncTrans(); syncJoint(); markPoseBar(); updateStatus(); syncActionControls(); render(); saveScene();
    toast("已加入场景："+r.name);
  }
  function markSel(){ chars.forEach((c,i)=>c.selected=(i===sel)); }
  function renderTree(){
    const box=$("stTree"); if(!box) return;
    let h='<div class="row'+(sel===-2?" on":"")+'" data-k="cam"><span class="ic">▣</span>相机 1<span class="n2">1</span></div>';
    h+='<div class="row'+(sel===-1?" on":"")+'" data-k="light"><span class="ic">☀</span>光源<span class="n2">1</span></div>';
    chars.forEach((c,i)=>{ h+='<div class="row'+(sel===i?" on":"")+'" data-k="'+i+'"><span class="ic">A</span>'+esc(c.name)+'<span class="n2">'+esc(c.no)+'</span><button class="st-del" type="button" data-del="'+i+'" aria-label="删除 '+esc(c.name)+'" title="删除角色">×</button></div>'; });
    box.innerHTML=h;
    box.querySelectorAll(".row").forEach(el=>el.onclick=()=>{
      const k=el.dataset.k; sel=k==="cam"?-2:k==="light"?-1:+k;
      selJoint=null; markSel(); renderTree(); syncTrans(); syncJoint(); markPoseBar(); syncActionControls(); render(); saveScene();
    });
    box.querySelectorAll(".st-del").forEach(btn=>btn.onclick=e=>{ e.stopPropagation(); if(animTimer||actionTimer) stopAnim(); const i=+btn.dataset.del; if(!Number.isInteger(i)||!chars[i]) return; chars.splice(i,1); sel=chars.length?Math.min(i,chars.length-1):-2; selJoint=null; markSel(); renderTree(); syncTrans(); syncJoint(); markPoseBar(); updateStatus(); render(); saveScene(); });
  }
  function syncTrans(){
    const c=chars[sel];
    const set=(id,v)=>{ const el=$(id); if(el) el.value=Number(v).toFixed(2); };
    if(!c){ ["stPx","stPy","stPz","stRx","stRy","stRz"].forEach(id=>set(id,0)); ["stSx","stSy","stSz"].forEach(id=>set(id,1)); return; }
    set("stPx",c.x); set("stPy",c.hipY||0); set("stPz",c.z);
    set("stRx",0); set("stRy",(c.rot||0)/D2R); set("stRz",0);
    set("stSx",c.scale||1); set("stSy",c.scale||1); set("stSz",c.scale||1); const outfit=$("stOutfit"),skin=$("stSkin");if(outfit)outfit.value=c.outfit||"#52657f";if(skin)skin.value=c.color||"#d8c9a3";
  }
  function bindTrans(){
    const map={stPx:"x",stPz:"z",stPy:"hipY",stRy:"rot",stSx:"scale"};
    [["stOutfit","outfit"],["stSkin","color"]].forEach(([id,key])=>{const el=$(id);if(el)el.oninput=()=>{const c=chars[sel];if(c){c[key]=el.value;render();saveScene();}};});
    Object.keys(map).forEach(id=>{
      const el=$(id); if(!el) return;
      el.oninput=()=>{
        if(animTimer) stopAnim();
        const c=chars[sel]; if(!c) return;
        const v=parseFloat(el.value); if(isNaN(v)) return;
        if(map[id]==="scale") c.scale=clamp(v,0.3,3);
        else if(map[id]==="rot") c.rot=v*D2R;
        else c[map[id]]=v;
        render(); saveScene();
      };
    });
  }
  function syncJoint(){
    const c=chars[sel], nm=$("stJointName"), jy=$("stJy"), jx=$("stJx");
    if(!nm||!jy||!jx) return;
    if(!c||!selJoint){ nm.textContent="未选中"; jy.value=0; jx.value=0; $("stJyv").textContent="0°"; $("stJxv").textContent="0°"; return; }
    const ctl=CTL.find(x=>x.j===selJoint); if(!ctl) return;
    const a=(c.pose&&c.pose[ctl.b])||[0,0];
    nm.textContent=ctl.t+" · "+BONE_BY_ID[ctl.b].label;
    const lim=JOINT_LIMITS[ctl.b]||[[-170,170],[-170,170]]; jy.min=lim[0][0]; jy.max=lim[0][1]; jx.min=lim[1][0]; jx.max=lim[1][1];
    jy.value=Math.round(limitAngle(ctl.b,0,a[0])); jx.value=Math.round(limitAngle(ctl.b,1,a[1]));
    $("stJyv").textContent=Math.round(a[0])+"°";
    $("stJxv").textContent=Math.round(a[1])+"°";
  }
  function bindJoint(){
    const jy=$("stJy"), jx=$("stJx");
    if(!jy||!jx) return;
    const up=()=>{
      if(animTimer) stopAnim();
      const c=chars[sel]; if(!c||!selJoint) return;
      const ctl=CTL.find(x=>x.j===selJoint); if(!ctl) return;
      if(!c.pose) c.pose={};
      c.pose[ctl.b]=[limitAngle(ctl.b,0,jy.value),limitAngle(ctl.b,1,jx.value)];
      c.poseName=null; markPoseBar(); updateStatus(); render(); saveScene();
      $("stJyv").textContent=jy.value+"°"; $("stJxv").textContent=jx.value+"°";
    };
    jy.oninput=up; jx.oninput=up;
  }
  function updateStatus(){
    const el=$("stStatTxt"); if(!el) return;
    const cur=chars[sel];
    el.textContent=chars.length+" 个角色 · "+(cur?(cur.poseName||"自定义姿势"):"未选中角色");
  }

  /* ---------------- 姿势 → 提示词 ---------------- */
  const DESC={spine:"躯干",neck:"颈部",head:"头部",clavL:"左肩",clavR:"右肩",armL:"左上臂",armR:"右上臂",
    foreL:"左小臂",foreR:"右小臂",thighL:"左大腿",thighR:"右大腿",shinL:"左小腿",shinR:"右小腿"};
  function poseToText(c){
    const parts=[];
    ["clavL","armL","foreL","clavR","armR","foreR"].forEach(id=>{
      const a=(c.pose&&c.pose[id])||[0,0];
      if(Math.abs(a[0])<10&&Math.abs(a[1])<10) return;
      let s=DESC[id];
      if(a[1]>10) s+="上抬"; else if(a[1]<-10) s+="下垂";
      if(Math.abs(a[0])>10) s+=(a[0]>0?"并外展":"并内收");
      parts.push(s);
    });
    ["thighL","shinL","thighR","shinR"].forEach(id=>{
      const a=(c.pose&&c.pose[id])||[0,0];
      if(Math.abs(a[0])<10&&Math.abs(a[1])<10) return;
      let s=DESC[id];
      if(a[1]>10) s+="向后"; else if(a[1]<-10) s+="向前抬起";
      if(Math.abs(a[0])>10) s+=(a[0]>0?"、向外张开":"、向内收拢");
      parts.push(s);
    });
    const sp=(c.pose&&c.pose.spine)||[0,0];
    if(sp[1]>10) parts.push("上身前倾"); else if(sp[1]<-10) parts.push("上身挺立微后仰");
    return parts.length?parts.join("，"):"自然站姿，四肢放松";
  }
  function applyToComposer(){
    const c=chars[sel]; if(!c){ toast("请先选中一个角色",true); return; }
    const action=$("stActionName")&&$("stActionName").value.trim();
    const txt=c.name+"，"+(c.poseName?c.poseName+"姿势":"自定义姿势")+"："+poseToText(c)+(action?"；行为："+action:"")+"；全身入镜，中景，柔和侧光，浅景深，电影质感。";
    const p=document.getElementById("prompt");
    if(p){ p.value=txt; try{ p.dispatchEvent(new Event("input")); }catch(e){} }
    close();
    const nav=document.querySelector('.navitem[data-view="create"]'); if(nav) nav.click();
    setTimeout(()=>{ if(p){ p.focus(); try{ p.setSelectionRange(p.value.length,p.value.length); }catch(e){} } },140);
    toast("姿势已同步到创作台提示词");
  }

  function framePose(c){const p={};BONES.forEach(b=>{const a=c.pose&&c.pose[b.id];p[b.id]=Array.isArray(a)?[limitAngle(b.id,0,a[0]),limitAngle(b.id,1,a[1])]:[0,0];});return p;}
  function updateFrameState(){const c=chars[sel],count=c&&Array.isArray(c.actionFrames)?c.actionFrames.length:0,el=$("stFrameState");if(el)el.textContent=count+" 帧 · "+(count<2?"记录至少 2 帧可预览动作":"点击“预览动作”查看关键帧插值");}
  function syncActionControls(){const input=$("stActionName"),c=chars[sel];if(input&&document.activeElement!==input)input.value=c&&c.actionName||"";updateFrameState();}
  function captureFrame(){if(animTimer||actionTimer)stopAnim();const c=chars[sel];if(!c){toast("先选中一个角色，再记录动作帧",true);return;}c.actionName=$("stActionName").value.trim().slice(0,120);c.actionFrames=Array.isArray(c.actionFrames)?c.actionFrames:[];if(c.actionFrames.length>=30){toast("单段动作最多记录 30 帧",true);return;}/* 关键帧记录走位(x/z/rot)+姿势，供整场时间线编排使用 */c.actionFrames.push({t:c.actionFrames.length*0.8,x:+Number(c.x).toFixed(2),z:+Number(c.z).toFixed(2),rot:+Number(c.rot||0).toFixed(3),pose:framePose(c),hipY:clamp(Number(c.hipY)||0,-1.5,1.5)});updateFrameState();if(window.__stRenderTl)window.__stRenderTl();saveScene();toast("已记录关键帧 "+c.actionFrames.length+"（含走位）");}
  function clearFrames(){if(actionTimer||animTimer)stopAnim();const c=chars[sel];if(!c){toast("请先选中角色",true);return;}c.actionFrames=[];if(window.__stRenderTl)window.__stRenderTl();updateFrameState();saveScene();toast("已清除动作关键帧");}
  /* 关键帧插值工具：按时间 t 在 frames 中取插值（走位 x/z/rot + 姿势 + 髋高） */
  function frameLerp(frames,t){
    if(!Array.isArray(frames)||!frames.length) return null;
    if(frames.length===1){const f0=frames[0];return {x:Number(f0.x)||0,z:Number(f0.z)||0,rot:Number(f0.rot)||0,pose:f0.pose||{},hipY:Number(f0.hipY)||0};}
    let i=0; while(i<frames.length-2&&frames[i+1].t<t)i++;
    const a=frames[i],b=frames[Math.min(i+1,frames.length-1)],f=b.t===a.t?1:clamp((t-a.t)/(b.t-a.t),0,1);
    const pose={};BONES.forEach(bone=>{const av=(a.pose&&a.pose[bone.id])||[0,0],bv=(b.pose&&b.pose[bone.id])||[0,0];pose[bone.id]=[av[0]+(bv[0]-av[0])*f,av[1]+(bv[1]-av[1])*f];});
    return {x:Number(a.x||0)+((Number(b.x||0)-Number(a.x||0))*f),z:Number(a.z||0)+((Number(b.z||0)-Number(a.z||0))*f),rot:Number(a.rot||0)+((Number(b.rot||0)-Number(a.rot||0))*f),pose,hipY:Number(a.hipY||0)+((Number(b.hipY||0)-Number(a.hipY||0))*f)};
  }
  function applyFrameToChar(c,fr){ if(!c||!fr) return; c.x=fr.x; c.z=fr.z; c.rot=fr.rot||0; c.pose=fr.pose||{}; c.hipY=fr.hipY||0; }
  /* 相机关键帧插值（运镜）：按时间 t 在 camTrack 取 yaw/pitch/dist */
  function camLerp(track,t){
    if(!Array.isArray(track)||!track.length) return null;
    if(track.length===1){return {yaw:Number(track[0].yaw)||0,pitch:Number(track[0].pitch)||0,dist:Number(track[0].dist)||0};}
    let i=0; while(i<track.length-2&&track[i+1].t<t)i++;
    const a=track[i],b=track[Math.min(i+1,track.length-1)],f=b.t===a.t?1:clamp((t-a.t)/(b.t-a.t),0,1);
    return {yaw:Number(a.yaw||0)+((Number(b.yaw||0)-Number(a.yaw||0))*f),pitch:Number(a.pitch||0)+((Number(b.pitch||0)-Number(a.pitch||0))*f),dist:Number(a.dist||0)+((Number(b.dist||0)-Number(a.dist||0))*f)};
  }
  function applyCamToView(cv){ if(!cv) return; view.yaw=cv.yaw; view.pitch=clamp(cv.pitch,-.12,1.15); view.dist=clamp(cv.dist,3.2,26); }
  function playAction(){const c=chars[sel],frames=c&&c.actionFrames;if(!c||!Array.isArray(frames)||frames.length<2){toast("先摆好角色并记录至少 2 帧",true);return;}if(animTimer)stopAnim();if(actionTimer)clearInterval(actionTimer);const start=performance.now(),duration=frames[frames.length-1].t||0.8;const tick=()=>{const t=Math.min(duration,(performance.now()-start)/1000);applyFrameToChar(c,frameLerp(frames,t));render();syncJoint();syncTrans();if(t>=duration){clearInterval(actionTimer);actionTimer=null;applyFrameToChar(c,frameLerp(frames,frames[frames.length-1].t));render();syncJoint();syncTrans();updateStatus();saveScene();}};tick();actionTimer=setInterval(tick,33);toast("正在预览关键帧动作（含走位）");}
  /* 整场时间线：共享时钟同时播放所有角色的走位+姿势关键帧 */
  function playAll(){
    const ready=chars.filter(c=>Array.isArray(c.actionFrames)&&c.actionFrames.length>=2);
    const hasCam=Array.isArray(camTrack)&&camTrack.length>=2;
    if(!ready.length&&!hasCam){toast("请先为至少一个角色记录 ≥2 帧，或为相机记录运镜",true);return;}
    if(animTimer)stopAnim();if(actionTimer)clearInterval(actionTimer);
    const backup=chars.map(c=>({c,x:c.x,z:c.z,rot:c.rot,pose:JSON.parse(JSON.stringify(c.pose||{})),hipY:c.hipY}));
    const camBack={yaw:view.yaw,pitch:view.pitch,dist:view.dist};
    const durs=[...ready.map(c=>c.actionFrames[c.actionFrames.length-1].t||0.8)];
    if(hasCam)durs.push(camTrack[camTrack.length-1].t||0.8);
    const maxDur=Math.max(1,...durs);
    const start=performance.now();
    const tick=()=>{const t=Math.min(maxDur,(performance.now()-start)/1000);
      chars.forEach(c=>{const fr=frameLerp(c.actionFrames,t);if(fr)applyFrameToChar(c,fr);});
      const cv=camLerp(camTrack,t);if(cv)applyCamToView(cv);
      render();syncJoint();syncTrans();
      if(t>=maxDur){clearInterval(actionTimer);actionTimer=null;chars.forEach((c,i)=>{const b=backup[i];if(b){c.x=b.x;c.z=b.z;c.rot=b.rot;c.pose=b.pose;c.hipY=b.hipY;}});applyCamToView(camBack);render();syncJoint();syncTrans();updateStatus();saveScene();toast("整场时间线播放完毕，已回位");}};
    tick();actionTimer=setInterval(tick,33);toast("正在播放整场时间线（"+(ready.length?"角色"+ready.length:"")+(ready.length&&hasCam?" + ":"")+(hasCam?"运镜":"")+"）");
  }
  /* 运镜预设：生成相机关键帧序列 */
  const CAM_PRESETS=[
    {id:"orbit",name:"环绕 orbit",desc:"相机绕场景中心旋转一周",build:(dur)=>{const n=8;return Array.from({length:n},(_,i)=>({t:dur*i/(n-1),yaw:-0.62+Math.PI*2*i/(n-1),pitch:0.34,dist:8.6}));}},
    {id:"pan",name:"横移 pan",desc:"相机水平平移扫过场景",build:(dur)=>{const n=6;return Array.from({length:n},(_,i)=>({t:dur*i/(n-1),yaw:-1.3+1.4*i/(n-1),pitch:0.3,dist:8.6}));}},
    {id:"dolly",name:"推拉 dolly",desc:"相机沿视线推近/拉远",build:(dur)=>{const n=6;return Array.from({length:n},(_,i)=>({t:dur*i/(n-1),yaw:-0.62,pitch:0.34,dist:12.5-6*i/(n-1)}));}},
    {id:"truck",name:"横移 truck",desc:"相机横向滑轨运动",build:(dur)=>{const n=6;return Array.from({length:n},(_,i)=>({t:dur*i/(n-1),yaw:-0.62,pitch:0.34,dist:8.6}));}},
    {id:"tilt",name:"俯仰 tilt",desc:"相机上下俯仰",build:(dur)=>{const n=6;return Array.from({length:n},(_,i)=>({t:dur*i/(n-1),yaw:-0.62,pitch:0.05+0.55*i/(n-1),dist:8.6}));}},
    {id:"follow",name:"跟随 follow",desc:"相机跟随选中角色移动",build:(dur)=>{const c=chars[sel];const frames=Array.from({length:6},(_,i)=>({t:dur*i/5,yaw:-0.62,pitch:0.34,dist:6.5}));return frames;}}
  ];
  function applyCamPreset(id){
    const p=CAM_PRESETS.find(x=>x.id===id); if(!p){toast("未知运镜预设",true);return;}
    const dur=Math.max(2,Math.max(...chars.map(c=>Array.isArray(c.actionFrames)&&c.actionFrames.length?c.actionFrames[c.actionFrames.length-1].t:0),1));
    camTrack=p.build(dur||4);
    saveScene(true); if(window.__stRenderTl)window.__stRenderTl(); render();
    toast("已应用运镜预设："+p.name+"（"+camTrack.length+" 帧，时长 "+(dur||4).toFixed(1)+"s）");
  }
  function captureCamFrame(){
    camTrack=Array.isArray(camTrack)?camTrack:[];
    if(camTrack.length>=60){toast("相机轨道最多 60 帧",true);return;}
    const t=camTrack.length?(camTrack[camTrack.length-1].t+0.8):0;
    camTrack.push({t:+t.toFixed(2),yaw:+view.yaw.toFixed(3),pitch:+view.pitch.toFixed(3),dist:+view.dist.toFixed(3)});
    saveScene(true); if(window.__stRenderTl)window.__stRenderTl();
    toast("已记录相机关键帧 "+camTrack.length+"（t="+t.toFixed(2)+"s）");
  }
  function clearCamTrack(){camTrack=[];saveScene(true);if(window.__stRenderTl)window.__stRenderTl();toast("已清除相机运镜轨道");}
  /* 整场时间线面板：每个角色一条轨道，关键帧圆点可拖拽调时机 */
  let tlSelKey=null;
  function renderTimeline(){
    const panel=$("stTimelinePanel"),box=$("stTlTracks");
    if(!panel||!box) return;
    if(panel.hidden) return;
    const hasAny=chars.some(c=>Array.isArray(c.actionFrames)&&c.actionFrames.length)||(Array.isArray(camTrack)&&camTrack.length);
    if(!hasAny){box.innerHTML='<div style="font-size:9.5px;color:#7b818e;padding:8px 4px">先为角色「＋ 记录关键帧」，或为相机「＋ 记录运镜」，再在这里调整整场时序</div>';return;}
    box.textContent="";
    const allT=[...chars.flatMap(c=>Array.isArray(c.actionFrames)?c.actionFrames.map(f=>Number(f.t)||0):[]),...(camTrack||[]).map(f=>Number(f.t)||0)];
    const maxT=Math.max(1,...allT);
    chars.forEach((c,ci)=>{
      const row=document.createElement("div");row.className="st-tl-track";
      const lab=document.createElement("span");lab.className="st-tl-track-label";lab.textContent=c.name;row.appendChild(lab);
      (c.actionFrames||[]).forEach((f,fi)=>{
        const key=document.createElement("div");key.className="st-tl-key"+(tlSelKey&&tlSelKey.ci===ci&&tlSelKey.fi===fi?" sel":"");
        key.style.left=((Number(f.t)||0)/maxT*100)+"%";
        key.title="第 "+(fi+1)+" 帧 · t="+(Number(f.t).toFixed(2))+"s · 走位("+Math.round(f.x||0)+","+Math.round(f.z||0)+")";
        key.onpointerdown=(e)=>{
          e.preventDefault();const sx=e.clientX;const startT=Number(f.t)||0;const rowW=row.clientWidth;
          tlSelKey={ci,fi};
          const mv=(ev)=>{const dt=(ev.clientX-sx)/rowW*maxT;f.t=Math.max(0,Math.min(maxT,startT+dt));f.t=+f.t.toFixed(2);c.actionFrames.sort((a,b)=>a.t-b.t);renderTimeline();render();};
          const up=()=>{window.removeEventListener("pointermove",mv);window.removeEventListener("pointerup",up);saveScene();};
          window.addEventListener("pointermove",mv);window.addEventListener("pointerup",up);
        };
        row.appendChild(key);
      });
      box.appendChild(row);
    });
    /* 相机运镜轨道 */
    const camRow=document.createElement("div");camRow.className="st-tl-track st-tl-cam";
    const camLab=document.createElement("span");camLab.className="st-tl-track-label";camLab.textContent="🎥 相机";camRow.appendChild(camLab);
    (camTrack||[]).forEach((f,fi)=>{
      const key=document.createElement("div");key.className="st-tl-key st-tl-camkey"+(tlSelKey&&tlSelKey.cam===fi?" sel":"");
      key.style.left=((Number(f.t)||0)/maxT*100)+"%";
      key.title="运镜帧 "+(fi+1)+" · t="+(Number(f.t).toFixed(2))+"s · yaw="+Math.round(f.yaw*57)+"° dist="+Math.round(f.dist);
      key.onpointerdown=(e)=>{
        e.preventDefault();const sx=e.clientX;const startT=Number(f.t)||0;const rowW=camRow.clientWidth;
        tlSelKey={cam:fi};
        const mv=(ev)=>{const dt=(ev.clientX-sx)/rowW*maxT;f.t=Math.max(0,Math.min(maxT,startT+dt));f.t=+f.t.toFixed(2);camTrack.sort((a,b)=>a.t-b.t);renderTimeline();render();};
        const up=()=>{window.removeEventListener("pointermove",mv);window.removeEventListener("pointerup",up);saveScene();};
        window.addEventListener("pointermove",mv);window.addEventListener("pointerup",up);
      };
      camRow.appendChild(key);
    });
    box.appendChild(camRow);
    if(!box.querySelector(".st-tl-playhead")){const ph=document.createElement("div");ph.className="st-tl-playhead";ph.style.left="0%";box.appendChild(ph);}
  }
  function playAllTl(){playAll();}
  function setTargetNode(node){targetNodeId=node?node.id:null;const el=$("stTargetInfo");if(el){const label=node?(node.type+" 节点 #"+node.id+(node.ta&&node.ta.value?" · "+node.ta.value.slice(0,32):"")):"未选择画布引用目标";el.textContent=node?"引用目标："+label+"（骨骼元数据 + 文字提示词；模型支持度因接口而异）":label+"；模型遵循精度取决于所选生成接口";}renderLib();saveScene();}
  function applyToCanvas(){const c=chars[sel];if(!c){toast("请先选中一个导演台角色",true);return;}const nodes=Canvas.getNodes(),target=nodes.find(n=>String(n.id)===String(targetNodeId));if(!target){toast("请在导演台左侧“画布资产”页选择一个画布节点",true);return;}const action=$("stActionName").value.trim().slice(0,120)||c.actionName||"";c.actionName=action;const scene=currentScene(),prompt=c.name+"，"+(c.poseName?c.poseName+"姿势":"自定义姿势")+"："+poseToText(c)+(action?"；行为："+action:"")+"；场景："+scene.name+"，"+scene.description;const data={version:1,role:{name:c.name,id:c.no},poseName:c.poseName||"自定义姿势",pose:framePose(c),hipY:Number(c.hipY)||0,poseText:poseToText(c),actionName:action,actionFrames:(c.actionFrames||[]).slice(0,30),scene:{id:scene.id,name:scene.name,description:scene.description,top:scene.top,bottom:scene.bottom},prompt,coordinateSystem:"local-euler-degrees"};const applied=Canvas.applyDirectorData(target.id,data);if(!applied){toast("画布引用目标已不存在，请重新选择",true);return;}saveScene(true);close();UI.go("canvas");Canvas.selectNode(target.id);toast("导演台姿势与行为已引用到画布节点 #"+target.id);}
  /* 白模→Seedance 参考导出：把整场快照（场景 + 多角色位置/姿势/动作 + 相机运镜）打包为参考结构，落到画布文本/视频节点 */
  function exportSeedanceRef(){
    if(!chars.length){toast("先添加至少一个角色再导出",true);return;}
    const nodes=Canvas.getNodes(),target=nodes.find(n=>String(n.id)===String(targetNodeId));
    const scene=currentScene();
    const actors=chars.map((c,i)=>({idx:i,name:c.name,roleId:c.no,x:+Number(c.x).toFixed(2),z:+Number(c.z).toFixed(2),rot:+Number(c.rot||0).toFixed(3),scale:+Number(c.scale||1).toFixed(2),poseName:c.poseName||"自定义姿势",poseText:poseToText(c),actionName:c.actionName||"",actionFrames:(c.actionFrames||[]).slice(0,30)}));
    const camera={yaw:+view.yaw.toFixed(3),pitch:+view.pitch.toFixed(3),dist:+view.dist.toFixed(3),track:(camTrack||[]).map(f=>({t:+Number(f.t).toFixed(2),yaw:+Number(f.yaw).toFixed(3),pitch:+Number(f.pitch).toFixed(3),dist:+Number(f.dist).toFixed(3)}))};
    const prompt="3D白模预演（灰盒）：场景「"+scene.name+"」；角色 "+chars.length+" 个："+chars.map(c=>c.name+"("+(c.poseName||"T姿态")+(c.actionName?"；"+c.actionName:"")+")").join("，")+"；相机 yaw="+Math.round(view.yaw*57)+"° dist="+Math.round(view.dist)+"（运镜"+(camTrack.length?" "+camTrack.length+" 帧":"静态")+"）。白模确认无误后交 Seedance 生成正式视频。";
    const data={format:"zhiying-seedance-ref",version:1,workflow:"previs-3d→seedance",scene:{id:scene.id,name:scene.name,description:scene.description,top:scene.top,bottom:scene.bottom},actors,camera,prompt,coordinateSystem:"local-euler-degrees"};
    if(target){const applied=Canvas.applyDirectorData(target.id,{version:1,prompt,ref:{actors,camera},seedanceRef:data});if(applied){toast("白模参考已导出到画布节点 #"+target.id+"（Seedance 参考）");return;}}
    toast("请在导演台左侧「画布资产」页选择一个画布节点作为 Seedance 参考目标",true);
  }

  function exportPoseJSON(){
    const c=chars[sel]; if(!c){ toast("请先选中要导出的角色",true); return; }
    const data={format:"zhiying-canvas-pose",version:2,coordinateSystem:"local-euler-degrees",role:{name:c.name,id:c.no},poseName:c.poseName||"自定义姿势",pose:c.pose||{},hipY:c.hipY||0,actionName:c.actionName||"",actionFrames:Array.isArray(c.actionFrames)?c.actionFrames.slice(0,30):[],bones:BONES.map(b=>({id:b.id,from:b.from,to:b.to,label:b.label,length:b.len}))};
    const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"}), url=URL.createObjectURL(blob), a=document.createElement("a");
    a.href=url; a.download="zhiying-pose-"+String(c.no||"custom")+".json"; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); toast("姿势 JSON 已导出");
  }
  async function importPoseJSON(file){
    if(!file) return;
    try{
      const data=JSON.parse(await file.text()), raw=data&&data.pose;
      if(!raw||typeof raw!=="object"||Array.isArray(raw)) throw new Error("文件不是支持的姿势 JSON");
      const pose={}; let count=0;
      BONES.forEach(b=>{ const a=raw[b.id]; if(Array.isArray(a)&&a.length>=2&&Number.isFinite(+a[0])&&Number.isFinite(+a[1])){ pose[b.id]=[limitAngle(b.id,0,a[0]),limitAngle(b.id,1,a[1])]; count++; } });
      if(!count) throw new Error("没有可识别的骨骼角度");
      if(sel<0||!chars[sel]){ if(!chars.length) addActor(2); sel=chars.length?Math.max(0,sel):-2; }
      const c=chars[sel]; if(!c) throw new Error("请先添加并选中角色");
      c.pose=pose; c.poseName=String(data.poseName||"导入姿势").slice(0,32); c.hipY=clamp(Number(data.hipY)||0,-1.5,1.5);c.actionName=String(data.actionName||"").slice(0,120);c.actionFrames=Array.isArray(data.actionFrames)?data.actionFrames.slice(0,30).filter(f=>f&&f.pose&&typeof f.pose==="object").map((f,i)=>{const fp={};BONES.forEach(b=>{const a=f.pose[b.id];fp[b.id]=Array.isArray(a)&&a.length>1&&Number.isFinite(+a[0])&&Number.isFinite(+a[1])?[limitAngle(b.id,0,a[0]),limitAngle(b.id,1,a[1])]:[0,0];});return {t:Number.isFinite(+f.t)?Math.max(0,+f.t):i*.8,pose:fp,hipY:clamp(Number(f.hipY)||0,-1.5,1.5)};}):[];
      selJoint=null; markSel(); renderTree(); syncTrans(); syncJoint(); markPoseBar(); updateStatus(); syncActionControls(); render(); saveScene(); toast("已导入姿势 / 动作 JSON");
    }catch(e){ toast("导入失败："+(e.message||e),true); }
  }

  /* ---------------- 动画编辑（轻量待机循环） ---------------- */
  function startAnim(){
    const current=chars[sel];if(current&&Array.isArray(current.actionFrames)&&current.actionFrames.length>1){playAction();return;}
    if(animTimer) return;
    animBackup=chars.map(c=>({pose:JSON.parse(JSON.stringify(c.pose||{})),poseName:c.poseName}));
    animT=0;
    animTimer=setInterval(()=>{
      animT+=0.08;
      chars.forEach((c,i)=>{
        c.pose=JSON.parse(JSON.stringify((animBackup[i]&&animBackup[i].pose)||{}));
        const ph=animT+i*0.7;
        const base=(id,axis)=>((animBackup[i]&&animBackup[i].pose&&animBackup[i].pose[id])||[0,0])[axis];
        c.pose.spine=[base("spine",0)+Math.sin(ph)*3,base("spine",1)+Math.sin(ph*2)*2];
        c.pose.neck=[base("neck",0),base("neck",1)-Math.sin(ph)*2];
        c.pose.clavL=[base("clavL",0),base("clavL",1)+Math.sin(ph)*3];
        c.pose.clavR=[base("clavR",0),base("clavR",1)+Math.sin(ph)*3];
      });
      render();
    },60);
  }
  function stopAnim(){
    if(actionTimer){clearInterval(actionTimer);actionTimer=null;}
    if(animTimer){ clearInterval(animTimer); animTimer=null; }
    if(animBackup){ chars.forEach((c,i)=>{ const b=animBackup[i]; if(b){ c.pose=JSON.parse(JSON.stringify(b.pose)); c.poseName=b.poseName; } }); animBackup=null; }
    render(); syncJoint(); markPoseBar(); updateStatus(); saveScene();
  }

  /* ---------------- 生命周期 ---------------- */
  function open(){
    const el=$("stage3d"); if(!el) return;
    el.classList.add("on");
    requestAnimationFrame(()=>{
      if(!canvas){ canvas=$("stCanvas"); ctx=canvas.getContext("2d"); camCanvas=$("stCam"); bindView(); bindTrans(); bindJoint(); }
      document.querySelectorAll(".sa-tab").forEach(t=>t.classList.toggle("on",t.dataset.t===libTab));
      if(!chars.length){ restoreScene(); if(!chars.length){ chars.push({x:0,z:0,name:"男性·少年",color:"#d8c9a3",outfit:OUTFIT_COLORS[2],no:"003",rot:0,scale:1,pose:{},hipY:0,poseName:"T 姿态",actionName:"",actionFrames:[],selected:true}); sel=0; saveScene(true); } }
      markSel(); renderLib(); renderPoseBar(); renderTree(); syncTrans(); syncJoint(); updateStatus(); syncActionControls(); if(window.__stRenderTl)window.__stRenderTl(); const tn=Canvas.getNodes().find(n=>String(n.id)===String(targetNodeId)); const ti=$("stTargetInfo");if(ti)ti.textContent=tn?("引用目标："+tn.type+" 节点 #"+tn.id+"（骨骼元数据 + 文字提示词；模型支持度因接口而异）"):"未选择画布引用目标；从左侧画布资产页指定目标"; resize();
      /* 若上次开启 3D 模式，打开时自动恢复 */
      if(_3dMode){ ensure3D(function(){ render3D(); }); const t=$("st3dToggle"); if(t){ t.style.background="rgba(76,141,255,.28)"; t.style.color="#8db6ff"; } }
    });
  }
  function close(){
    const el=$("stage3d"); if(el) el.classList.remove("on");
    stopAnim(); saveScene(true);
  }
  function openForNode(node){if(node){targetNodeId=node.id;libTab="canvas";}open();}
  function init(){
    if(inited) return; inited=true;
    const enter=$("deEnter"); if(enter) enter.onclick=open;
    const stClose=$("stClose"); if(stClose) stClose.onclick=close;
    document.querySelectorAll(".st-menu .modes span").forEach(s=>s.onclick=()=>{
      document.querySelectorAll(".st-menu .modes span").forEach(x=>x.classList.remove("on"));
      s.classList.add("on");
      if(s.dataset.sv==="anim"){ const c=chars[sel];startAnim();toast(c&&c.actionFrames&&c.actionFrames.length>1?"动画编辑：关键帧预览已开启":"动画编辑：呼吸待机预览已开启"); }
      else{ stopAnim(); toast("姿势编辑：拖拽关节球控制四肢"); }
    });
    document.querySelectorAll(".sa-tab").forEach(t=>t.onclick=()=>{
      document.querySelectorAll(".sa-tab").forEach(x=>x.classList.remove("on")); t.classList.add("on");
      libTab=t.dataset.t||"role"; renderLib();
      const add=$("stAdd"); if(add) add.textContent=libTab==="role"?"+ 添加角色":(libTab==="pose"?"+ 应用到选中角色":(libTab==="gallery"?"+ 应用第一个姿势":(libTab==="canvas"?"选择画布资产":(libTab==="scene"?"场景在库内新建":"+ 添加对象"))));
    });
    document.querySelectorAll(".st-tools button").forEach(b=>b.onclick=()=>{
      const t=b.dataset.t;
      if(t==="reset"){ resetPose(); return; }
      tool=t;
      document.querySelectorAll(".st-tools button").forEach(x=>x.classList.toggle("on",x.dataset.t===tool));
      const tip=tool==="view"?"视角模式：拖拽空白处旋转相机":(tool==="move"?"移动模式：拖拽角色 / 地面圆环改变位置":(tool==="rotate"?"旋转模式：拖拽左右旋转角色朝向":"姿势模式：拖拽关节球调整四肢"));
      toast(tip);
    });
    /* 2D纸片 / 3D真人 建模渲染切换 */
    const st3dToggle=$("st3dToggle");
    if(st3dToggle){
      const syncBtn=()=>{ st3dToggle.style.background=_3dMode?"rgba(76,141,255,.28)":"rgba(255,255,255,.06)"; st3dToggle.style.color=_3dMode?"#8db6ff":"#9a9da6"; st3dToggle.title=_3dMode?"当前：3D 真人建模（点击切回 2D 纸片）":"当前：2D 纸片（点击切换 3D 真人建模）"; };
      syncBtn();
      st3dToggle.onclick=()=>{
        api._3d.mode=!_3dMode;
        if(_3dMode){ ensure3D(function(){ render3D(); }); toast("已切换到 3D 真人建模（Three.js 蒙皮人体）"); }
        else { if(_3d&&_3d.glc) _3d.glc.style.display="none"; toast("已切换到 2D 纸片渲染"); }
        syncBtn(); render();
      };
    }
    const add=$("stAdd"); if(add) add.onclick=()=>{
      if(libTab==="role") addActor(Math.floor(Math.random()*(ROLES.length+customRoles.length)));
      else if(libTab==="pose") applyPose(1);
      else if(libTab==="gallery") applyGalleryPose(0);
      else if(libTab==="canvas") toast("请在下方列表中点选一个画布资产"); else if(libTab==="scene"){const input=$("stLib").querySelector(".st-scene-maker input");if(input)input.focus();} else toast("相机 / 灯光已内置在场景中");
    };
    const srch=$("stSearch"); if(srch) srch.oninput=()=>{
      const q=srch.value.trim().toLowerCase();
      document.querySelectorAll("#stTree .row").forEach(r=>{ r.style.display=(!q||r.textContent.toLowerCase().includes(q))?"":"none"; });
    };
    const ap=$("stApply"); if(ap) ap.onclick=applyToCanvas;
    const tp=$("stToPrompt"); if(tp) tp.onclick=applyToComposer;
    const actionName=$("stActionName");if(actionName)actionName.oninput=()=>{const c=chars[sel];if(c){c.actionName=actionName.value.slice(0,120);saveScene();}};
    const cap=$("stCaptureFrame");if(cap)cap.onclick=captureFrame;const play=$("stPlayAction");if(play)play.onclick=playAction;const clear=$("stClearFrames");if(clear)clear.onclick=clearFrames;
    const playAll=$("stPlayAll");if(playAll)playAll.onclick=()=>{playAllTl();};
    const tlBtn=$("stTimeline"),tlPanel=$("stTimelinePanel");if(tlBtn&&tlPanel){tlBtn.onclick=()=>{tlPanel.hidden=!tlPanel.hidden;if(!tlPanel.hidden)renderTimeline();};}
    window.__stRenderTl=renderTimeline;
    document.querySelectorAll("[data-cam]").forEach(b=>b.onclick=()=>applyCamPreset(b.dataset.cam));
    const capCam=$("stCapCam");if(capCam)capCam.onclick=captureCamFrame;
    const clearCam=$("stClearCam");if(clearCam)clearCam.onclick=clearCamTrack;
    const ex=$("stExport"); if(ex) ex.onclick=exportPoseJSON;
    const im=$("stImport"), file=$("stPoseFile"); if(im&&file){ im.onclick=()=>file.click(); file.onchange=()=>{ importPoseJSON(file.files&&file.files[0]); file.value=""; }; }
    const sdRef=$("stSeedanceRef"); if(sdRef) sdRef.onclick=exportSeedanceRef;
    /* 底部工具：自动旋转 / 镜像 / 清除角色 */
    const autoRot=$("stAutoRotate");
    if(autoRot){
      autoRot.onclick=()=>{
        if(autoRotTimer){ clearInterval(autoRotTimer); autoRotTimer=null; autoRot.classList.remove("on"); autoRot.textContent="⟳ 自动旋转"; toast("已停止自动旋转"); }
        else{ autoRotTimer=setInterval(()=>{ view.yaw+=0.012; render(); },16); autoRot.classList.add("on"); autoRot.textContent="⟳ 停止旋转"; toast("相机自动环绕中"); }
      };
    }
    const mirrorBtn=$("stMirror");
    if(mirrorBtn) mirrorBtn.onclick=mirrorPose;
    const clearChar=$("stClearChar");
    if(clearChar) clearChar.onclick=()=>{
      if(sel<0||!chars[sel]){ toast("请先选中要清除的角色",true); return; }
      if(chars.length<=1){ toast("至少保留一个角色",true); return; }
      if(!confirm("确认清除角色「"+chars[sel].name+"」？")) return;
      chars.splice(sel,1); sel=Math.min(Math.max(0,sel-1),chars.length-1); selJoint=null;
      markSel(); syncTrans(); renderTree(); render(); saveScene(); toast("角色已清除");
    };
    window.addEventListener("resize",()=>{ if($("stage3d").classList.contains("on")) resize(); });
  }
  api.init = init; api.open = open; api.openForNode = openForNode; api.close = close; api.applyToComposer = applyToComposer; api.applyToCanvas = applyToCanvas;
  return api;
})();

/* ============ 6.8 WorldStudio 世界演播室（前端世界模型编排层） ============ */
/* 设计定位：把 Genie 式「状态→动作→动力学→渲染」管线搬到前端显式实现。
   与 Genie 的关键差异：世界状态是 JSON 变量（持久、可存档、可回放、可调试），
   而不是被神经网络隐式遗忘——这恰好补上 Genie 3 评测指出的「No Persistent World State」。 */
const WorldStudio=(()=>{
  const $=id=>document.getElementById(id);
  const clone=o=>JSON.parse(JSON.stringify(o));

  /* =====================================================================
   * v2.1 升级：
   * ① 场景配置化：场景以 SCENARIO_REGISTRY 注册，内核只认 init/actions/interlocks/render
   *    约定，可加载外部 JSON（内置默认，离线可用）；
   * ② 后端可插拔：动力学引擎抽象为 rule（本地规则）/ llm（DeepSeek 推理）/ neural
   *    （神经世界模型）。神经世界模型档对接国产开源（腾讯 Hunyuan-GameCraft /
   *    昆仑万维 Matrix-Game 3.0），以「可配置自托管端点」方式接入，无端点时明确
   *    提示而非伪造结果。
   * ===================================================================== */
  const SCENARIO_REGISTRY={};
  function registerScenario(id,def){ if(id&&def) SCENARIO_REGISTRY[id]=def; }
  function scenarioList(){ return Object.keys(SCENARIO_REGISTRY).map(id=>({id, name:SCENARIO_REGISTRY[id].name, icon:SCENARIO_REGISTRY[id].icon})); }
  function curScenario(){ return SCENARIO_REGISTRY[curScenarioId]||SCENARIO_REGISTRY["power"]; }

  /* 动力学后端三档 */
  const ENGINES=[
    {id:"rule", name:"规则引擎", tag:"RULE DYNAMICS", note:"内置确定性状态机，零外部依赖，可离线演练。"},
    {id:"llm", name:"DeepSeek", tag:"LLM REASONING", note:"用 DeepSeek 推理状态转移并解释每一步合规/违规，需已配置 API。"},
    {id:"neural", name:"神经世界模型", tag:"NEURAL WORLD", note:"对接国产开源世界模型（Hunyuan-GameCraft / Matrix-Game 3.0），需配置自托管端点。"}
  ];
  const ENGINE_NAME={rule:"规则引擎", llm:"DeepSeek", neural:"神经世界模型"};
  let engine="rule", svc=null, curScenarioId="power";

  /* 辅助：线路是否带电 / 到第一个断开点为止的带电终点（供电力场景使用） */
  const lineLive=s=> s.QF1.val==="closed" && s.QS1.val==="closed";
  const feederLiveTo=s=>{ if(s.QF1.val!=="closed") return "QF1"; if(s.QS1.val!=="closed") return "QS1"; return "LOAD"; };

  /* ---------- 场景 1：电力倒闸（变电站安规「五防」） ---------- */
  const SC_POWER={
    name:"电力倒闸", icon:"⚡",
    init:{
      QF1:{label:"QF1 断路器", desc:"进线断路器", val:"closed", kind:"breaker"},
      QS1:{label:"QS1 隔离开关", desc:"线路侧隔离", val:"closed", kind:"isolator"},
      BD:{label:"BD 接地线", desc:"检修接地", val:"off", kind:"ground"}
    }
  };
  SC_POWER.interlocks=function(s){
    const live=lineLive(s), bd=s.BD.val==="on", out=[];
    out.push({text:"运行状态："+(live?"运行 · 线路带电":"已停电 · 可检修"), sev:live?"warn":"ok", ok:!live});
    out.push({text:"接地保护："+(bd?"已装设（检修中）":"未装设"), sev:bd?"warn":"ok", ok:!bd});
    if(bd&&live) out.push({text:"⛔ 致命：带电且挂接地线", sev:"bad", ok:false});
    else if(bd) out.push({text:"⚠ 接地线未拆除 · 禁止合闸送电", sev:"bad", ok:false});
    else out.push({text:"五防自检：通过（可安全操作）", sev:"ok", ok:true});
    return out;
  };
  SC_POWER.actions=[
    {id:"openQF", name:"分闸 QF1", desc:"断开进线断路器", icon:"⏻",
      check:s=> s.QF1.val==="closed" ? {ok:true} : {ok:false,reason:"QF1 已在分闸位",lock:false},
      apply:s=>{ s.QF1.val="open"; }},
    {id:"closeQF", name:"合闸 QF1", desc:"合上进线断路器（送电）", icon:"⏻",
      check:s=>{
        if(s.BD.val==="on") return {ok:false,reason:"带接地线合闸（五防）",lock:true};
        if(s.QS1.val==="open") return {ok:false,reason:"隔离开关已断开，回路不通",lock:false};
        return s.QF1.val==="open" ? {ok:true} : {ok:false,reason:"QF1 已在合闸位",lock:false};
      },
      apply:s=>{ s.QF1.val="closed"; }},
    {id:"openQS", name:"拉开 QS1", desc:"断开线路侧隔离开关", icon:"⤬",
      check:s=>{
        if(s.QF1.val==="closed") return {ok:false,reason:"带负荷拉隔离开关（五防）",lock:true};
        return s.QS1.val==="closed" ? {ok:true} : {ok:false,reason:"QS1 已拉开",lock:false};
      },
      apply:s=>{ s.QS1.val="open"; }},
    {id:"closeQS", name:"合上 QS1", desc:"合上线路侧隔离开关", icon:"⤧",
      check:s=>{
        if(s.BD.val==="on") return {ok:false,reason:"带接地线合闸（五防）",lock:true};
        return s.QS1.val==="open" ? {ok:true} : {ok:false,reason:"QS1 已合上",lock:false};
      },
      apply:s=>{ s.QS1.val="closed"; }},
    {id:"setBD", name:"装设接地线", desc:"检修前挂接地线（须验电）", icon:"⏚",
      check:s=>{
        if(lineLive(s)) return {ok:false,reason:"带电挂接地线（五防）",lock:true};
        return s.BD.val==="off" ? {ok:true} : {ok:false,reason:"接地线已装设",lock:false};
      },
      apply:s=>{ s.BD.val="on"; }},
    {id:"rmBD", name:"拆除接地线", desc:"检修后拆除接地线", icon:"⏚",
      check:s=> s.BD.val==="on" ? {ok:true} : {ok:false,reason:"接地线未装设",lock:false},
      apply:s=>{ s.BD.val="off"; }}
  ];
  SC_POWER.rules="变电站倒闸「五防」：① 停电检修必须先验电、再装设接地线；② 带接地线严禁合闸送电；③ 严禁带负荷拉合隔离开关；④ 送电前必须拆除接地线、确认隔离开关状态。违反任一即视为安全闭锁。";
  SC_POWER.render=function(s){
    const live=feederLiveTo(s);
    const cLive="#ff9c5a", cDead="#3a4557", cGreen="#5fd39a", cRed="#ff8a8a";
    const seg=(y1,y2,on)=>'<line x1="320" y1="'+y1+'" x2="320" y2="'+y2+'" stroke="'+(on?cLive:cDead)+'" stroke-width="5" stroke-linecap="round"/>';
    const bus='<line x1="70" y1="70" x2="560" y2="70" stroke="'+cDead+'" stroke-width="5"/>';
    const src='<rect x="34" y="48" width="36" height="44" rx="7" fill="#13171f" stroke="#28303e"/><text x="52" y="104" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">电源</text><line x1="70" y1="70" x2="70" y2="70" stroke="'+cLive+'"/>';
    const qfY=130;
    const qfClosed=s.QF1.val==="closed";
    const qf='<g><rect x="296" y="'+(qfY-16)+'" width="48" height="32" rx="7" fill="#0e1117" stroke="'+(qfClosed?cGreen:cRed)+'" stroke-width="2"/>'+
      (qfClosed ? '<line x1="312" y1="'+qfY+'" x2="328" y2="'+qfY+'" stroke="'+cGreen+'" stroke-width="4"/>'
                 : '<line x1="312" y1="'+(qfY-7)+'" x2="328" y2="'+(qfY+7)+'" stroke="'+cRed+'" stroke-width="4"/>')+
      '<text x="320" y="'+(qfY+34)+'" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">QF1</text></g>';
    const qsY=210;
    const qsClosed=s.QS1.val==="closed";
    const qs='<g><line x1="296" y1="'+qsY+'" x2="296" y2="'+(qsY-14)+'" stroke="'+(qsClosed?cGreen:cRed)+'" stroke-width="3"/>'+
      '<line x1="344" y1="'+qsY+'" x2="344" y2="'+(qsY-14)+'" stroke="'+(qsClosed?cGreen:cRed)+'" stroke-width="3"/>'+
      (qsClosed ? '<line x1="296" y1="'+qsY+'" x2="344" y2="'+qsY+'" stroke="'+cGreen+'" stroke-width="3"/>'
                 : '<line x1="300" y1="'+(qsY+8)+'" x2="340" y2="'+(qsY-8)+'" stroke="'+cRed+'" stroke-width="3"/>')+
      '<text x="320" y="'+(qsY+30)+'" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">QS1</text></g>';
    const loadY=330;
    const loadLive=live==="LOAD";
    const load='<circle cx="320" cy="'+loadY+'" r="22" fill="#0e1117" stroke="'+(loadLive?cLive:"#28303e")+'" stroke-width="2"/>'+
      '<text x="320" y="'+(loadY+4)+'" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">线路</text>';
    const bdOn=s.BD.val==="on";
    const bd='<line x1="320" y1="270" x2="430" y2="270" stroke="'+(bdOn?cLive:"#28303e")+'" stroke-width="3" stroke-dasharray="'+(bdOn?"0":"4 4")+'"/>'+
      '<line x1="430" y1="270" x2="430" y2="300" stroke="'+(bdOn?cLive:"#28303e")+'" stroke-width="3"/>'+
      (bdOn?'<g stroke="'+cLive+'" stroke-width="3"><line x1="410" y1="300" x2="450" y2="300"/><line x1="416" y1="308" x2="444" y2="308"/><line x1="422" y1="316" x2="438" y2="316"/></g>'
           :'<g stroke="#4a5365" stroke-width="3"><line x1="410" y1="300" x2="450" y2="300"/><line x1="416" y1="308" x2="444" y2="308"/><line x1="422" y1="316" x2="438" y2="316"/></g>')+
      '<text x="430" y="338" fill="#98a2b3" font-size="10" text-anchor="middle" font-family="monospace">接地</text>';
    const liveTag=live==="LOAD" ? '<text x="500" y="74" fill="'+cLive+'" font-size="12" font-family="monospace">⚡ 线路带电</text>'
      : (live==="QF1" ? '<text x="500" y="74" fill="#ffc24d" font-size="12" font-family="monospace">⚠ QF1 已分</text>'
                       : '<text x="500" y="74" fill="#5c6577" font-size="12" font-family="monospace">○ 已停电</text>');
    return '<svg viewBox="0 0 620 380" width="620" height="380" role="img" aria-label="电气主接线示意图">'+bus+src+
      seg(70,qfY, true)+seg(qfY,qsY, live!=="QF1")+seg(qsY,loadY, live==="LOAD")+qf+qs+load+bd+liveTag+'</svg>';
  };
  registerScenario("power", SC_POWER);

  /* ---------- 场景 2：化工反应釜（工艺安全联锁） ---------- */
  const SC_CHEM={
    name:"化工反应釜", icon:"🧪",
    init:{
      FV:{label:"FV 进料阀", desc:"进料", val:"closed", kind:"valve"},
      DV:{label:"DV 出料阀", desc:"出料", val:"closed", kind:"valve"},
      CW:{label:"CW 冷却水", desc:"釜体冷却", val:"off", kind:"cooling"},
      M:{label:"M 搅拌", desc:"搅拌电机", val:"off", kind:"motor"},
      H:{label:"H 加热", desc:"电加热", val:"off", kind:"heater"}
    }
  };
  SC_CHEM.interlocks=function(s){
    const out=[], heat=s.H.val==="on";
    out.push({text:"运行状态："+(heat?"加热运行中":"停运"), sev:heat?"warn":"ok", ok:!heat});
    if(heat&&s.CW.val==="off") out.push({text:"⛔ 超温：加热中未开冷却水", sev:"bad", ok:false});
    else if(heat&&s.M.val==="off") out.push({text:"⚠ 受热不均：加热中未搅拌", sev:"bad", ok:false});
    else out.push({text:"热安全：通过", sev:"ok", ok:true});
    if(s.FV.val==="open"&&s.DV.val==="open") out.push({text:"⛔ 串料：进料与出料阀同时开启", sev:"bad", ok:false});
    else out.push({text:"物料隔离：通过", sev:"ok", ok:true});
    return out;
  };
  SC_CHEM.actions=[
    {id:"openFV", name:"开进料阀", desc:"打开进料阀 FV", icon:"⤓",
      check:s=> s.DV.val==="open" ? {ok:false,reason:"出料阀未关，禁止进料（防串料）",lock:true} : (s.FV.val==="closed"?{ok:true}:{ok:false,reason:"进料阀已开",lock:false}),
      apply:s=>{ s.FV.val="open"; }},
    {id:"closeFV", name:"关进料阀", desc:"关闭进料阀 FV", icon:"⤒",
      check:s=> s.FV.val==="open"?{ok:true}:{ok:false,reason:"进料阀已关",lock:false},
      apply:s=>{ s.FV.val="closed"; }},
    {id:"setCW", name:"开冷却水", desc:"开启釜体冷却水", icon:"❄",
      check:s=> s.CW.val==="off"?{ok:true}:{ok:false,reason:"冷却水已开",lock:false},
      apply:s=>{ s.CW.val="on"; }},
    {id:"offCW", name:"关冷却水", desc:"关闭釜体冷却水", icon:"❄",
      check:s=> s.H.val==="on" ? {ok:false,reason:"加热中，禁止关闭冷却水（超温）",lock:true} : (s.CW.val==="on"?{ok:true}:{ok:false,reason:"冷却水已关",lock:false}),
      apply:s=>{ s.CW.val="off"; }},
    {id:"setM", name:"开搅拌", desc:"启动搅拌 M", icon:"↻",
      check:s=> s.M.val==="off"?{ok:true}:{ok:false,reason:"搅拌已运行",lock:false},
      apply:s=>{ s.M.val="on"; }},
    {id:"offM", name:"停搅拌", desc:"停止搅拌 M", icon:"↻",
      check:s=> s.H.val==="on" ? {ok:false,reason:"加热中，禁止停搅拌（受热不均）",lock:true} : (s.M.val==="on"?{ok:true}:{ok:false,reason:"搅拌已停",lock:false}),
      apply:s=>{ s.M.val="off"; }},
    {id:"setH", name:"开加热", desc:"启动加热 H", icon:"🔥",
      check:s=>{
        if(s.CW.val==="off") return {ok:false,reason:"未开冷却水，禁止加热（超温）",lock:true};
        if(s.M.val==="off") return {ok:false,reason:"未开搅拌，禁止加热（受热不均）",lock:true};
        if(s.FV.val==="closed") return {ok:false,reason:"未进料，禁止加热",lock:false};
        return s.H.val==="off"?{ok:true}:{ok:false,reason:"加热已开",lock:false};
      },
      apply:s=>{ s.H.val="on"; }},
    {id:"offH", name:"停加热", desc:"停止加热 H", icon:"🔥",
      check:s=> s.H.val==="on"?{ok:true}:{ok:false,reason:"加热已停",lock:false},
      apply:s=>{ s.H.val="off"; }},
    {id:"openDV", name:"开出料阀", desc:"打开出料阀 DV（须先停加热/搅拌）", icon:"⤓",
      check:s=>{
        if(s.H.val==="on") return {ok:false,reason:"加热未停，禁止出料",lock:true};
        if(s.M.val==="on") return {ok:false,reason:"搅拌未停，禁止出料",lock:true};
        return s.DV.val==="closed"?{ok:true}:{ok:false,reason:"出料阀已开",lock:false};
      },
      apply:s=>{ s.DV.val="open"; }},
    {id:"closeDV", name:"关出料阀", desc:"关闭出料阀 DV", icon:"⤒",
      check:s=> s.DV.val==="open"?{ok:true}:{ok:false,reason:"出料阀已关",lock:false},
      apply:s=>{ s.DV.val="closed"; }}
  ];
  SC_CHEM.rules="反应釜工艺安全规程：① 进料前须关闭出料阀防止串料；② 加热前必须开启冷却水与搅拌，并已进料；③ 加热或搅拌运行时禁止关闭冷却水、禁止停搅拌；④ 出料前必须停止加热与搅拌。违反任一即视为安全闭锁。";
  SC_CHEM.render=function(s){
    const cSteel="#28303e", cLive="#ff9c5a", cDead="#3a4557", cGreen="#5fd39a", cRed="#ff8a8a", cBlue="#4fb8ff";
    const heat=s.H==="on", cw=s.CW==="on", mix=s.M==="on", fv=s.FV==="open", dv=s.DV==="open";
    const vessel='<rect x="250" y="70" width="120" height="200" rx="14" fill="#0e1117" stroke="'+cSteel+'" stroke-width="2"/><ellipse cx="310" cy="70" rx="60" ry="14" fill="#0e1117" stroke="'+cSteel+'" stroke-width="2"/>';
    const heater='<rect x="236" y="120" width="14" height="100" rx="6" fill="'+(heat?"#ff7a3d":"#1a1f2a")+'" stroke="'+(heat?"#ff9c5a":cSteel)+'" stroke-width="1.5"/>'+(heat?'<text x="208" y="178" fill="#ff9c5a" font-size="11" text-anchor="middle" font-family="monospace">加热</text>':'');
    const cool='<path d="M205 92 q-18 40 0 78 q18 40 0 78" fill="none" stroke="'+(cw?cBlue:cSteel)+'" stroke-width="4" stroke-linecap="round"/>'+(cw?'<text x="150" y="182" fill="'+cBlue+'" font-size="11" text-anchor="middle" font-family="monospace">冷却水</text>':'');
    const mixer='<line x1="310" y1="40" x2="310" y2="70" stroke="'+(mix?"#9aa6b8":cSteel)+'" stroke-width="3"/>'+(mix?'<path d="M294 64 l16 9 l16 -9" fill="none" stroke="#9aa6b8" stroke-width="3"/>':'');
    const feed='<line x1="310" y1="270" x2="310" y2="300" stroke="'+(fv?cLive:cDead)+'" stroke-width="4"/><rect x="298" y="300" width="24" height="20" rx="4" fill="#0e1117" stroke="'+(fv?cGreen:cRed)+'" stroke-width="2"/><text x="310" y="336" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">进料阀</text>';
    const disch='<line x1="370" y1="160" x2="412" y2="160" stroke="'+(dv?cLive:cDead)+'" stroke-width="4"/><rect x="412" y="148" width="24" height="20" rx="4" fill="#0e1117" stroke="'+(dv?cGreen:cRed)+'" stroke-width="2"/><text x="448" y="163" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">出料阀</text>';
    const tag='<text x="500" y="74" fill="'+((heat&&!cw)?"#ff8a8a":(heat?"#ff9c5a":"#5c6577"))+'" font-size="12" font-family="monospace">'+(heat&&!cw?"⛔ 超温":(heat?"· 加热中":"○ 停运"))+'</text>';
    return '<svg viewBox="0 0 620 380" width="620" height="380" role="img" aria-label="反应釜工艺示意图">'+vessel+heater+cool+mixer+feed+disch+tag+'</svg>';
  };
  registerScenario("chem", SC_CHEM);

  /* ---------- 场景 3：矿井通风（瓦斯与通风安全） ---------- */
  const SC_MINE={
    name:"矿井通风", icon:"⛏",
    init:{
      MF:{label:"MF 主通风机", desc:"主扇", val:"off", kind:"fan"},
      JF:{label:"JF 局部通风机", desc:"局扇", val:"off", kind:"fan"},
      DM:{label:"DM 风门", desc:"风门", val:"closed", kind:"door"},
      GAS:{label:"瓦斯状态", desc:"瓦斯浓度", val:"normal", kind:"gas"}
    }
  };
  SC_MINE.interlocks=function(s){
    const out=[];
    if(s.GAS==="over") out.push({text:"⛔ 瓦斯超限：禁止一切送电", sev:"bad", ok:false});
    else out.push({text:"瓦斯状态：正常", sev:"ok", ok:true});
    if(s.MF.val==="off") out.push({text:"⚠ 主扇停运：井下无新鲜风流", sev:"warn", ok:false});
    else out.push({text:"主通风：正常", sev:"ok", ok:true});
    if(s.JF.val==="on"&&s.DM.val==="open") out.push({text:"⛔ 风门开 + 局扇运行：风流短路", sev:"bad", ok:false});
    else out.push({text:"局部通风：通过", sev:"ok", ok:true});
    return out;
  };
  SC_MINE.actions=[
    {id:"startMF", name:"启动主扇", desc:"启动主通风机 MF", icon:"🌀",
      check:s=> s.GAS==="over" ? {ok:false,reason:"瓦斯超限，禁止送电（防爆）",lock:true} : (s.MF.val==="off"?{ok:true}:{ok:false,reason:"主扇已运行",lock:false}),
      apply:s=>{ s.MF.val="on"; }},
    {id:"stopMF", name:"停止主扇", desc:"停止主通风机 MF", icon:"🌀",
      check:s=> s.JF.val==="on" ? {ok:false,reason:"局扇运行中，禁止停主扇（窒息）",lock:true} : (s.MF.val==="on"?{ok:true}:{ok:false,reason:"主扇已停",lock:false}),
      apply:s=>{ s.MF.val="off"; }},
    {id:"startJF", name:"启动局扇", desc:"启动局部通风机 JF（须主扇运行、风门关闭）", icon:"🌀",
      check:s=>{
        if(s.MF.val==="off") return {ok:false,reason:"主扇未运行，禁止启动局扇",lock:true};
        if(s.DM.val==="open") return {ok:false,reason:"风门开启，禁止启动局扇（风流短路）",lock:true};
        return s.JF.val==="off"?{ok:true}:{ok:false,reason:"局扇已运行",lock:false};
      },
      apply:s=>{ s.JF.val="on"; }},
    {id:"stopJF", name:"停止局扇", desc:"停止局部通风机 JF", icon:"🌀",
      check:s=> s.JF.val==="on"?{ok:true}:{ok:false,reason:"局扇已停",lock:false},
      apply:s=>{ s.JF.val="off"; }},
    {id:"openDM", name:"开风门", desc:"打开风门 DM（须局扇已停）", icon:"⤬",
      check:s=> s.JF.val==="on" ? {ok:false,reason:"局扇运行中，禁止开风门",lock:true} : (s.DM.val==="closed"?{ok:true}:{ok:false,reason:"风门已开",lock:false}),
      apply:s=>{ s.DM.val="open"; }},
    {id:"closeDM", name:"关风门", desc:"关闭风门 DM", icon:"⤧",
      check:s=> s.DM.val==="open"?{ok:true}:{ok:false,reason:"风门已关",lock:false},
      apply:s=>{ s.DM.val="closed"; }},
    {id:"setGAS", name:"模拟瓦斯超限", desc:"演练：触发瓦斯超限", icon:"⚠",
      check:s=> s.GAS==="normal"?{ok:true}:{ok:false,reason:"瓦斯已超限",lock:false},
      apply:s=>{ s.GAS.val="over"; }},
    {id:"clrGAS", name:"排除瓦斯超限", desc:"演练：瓦斯恢复正常", icon:"✓",
      check:s=> s.GAS==="over"?{ok:true}:{ok:false,reason:"瓦斯本正常",lock:false},
      apply:s=>{ s.GAS.val="normal"; }}
  ];
  SC_MINE.rules="矿井通风安全规程：① 瓦斯超限时禁止任何设备送电；② 必须先启动主扇，再启动局部通风机；③ 风门开启时禁止启动局扇（风流短路）；④ 局扇运行期间禁止开风门，主扇运行期间禁止停主扇。违反任一即视为安全闭锁。";
  SC_MINE.render=function(s){
    const cLive="#ff9c5a", cDead="#3a4557", cGreen="#5fd39a", cRed="#ff8a8a";
    const mf=s.MF==="on", jf=s.JF==="on", dm=s.DM==="open", gas=s.GAS==="over";
    const shaft='<rect x="270" y="60" width="80" height="260" rx="8" fill="#0e1117" stroke="#28303e" stroke-width="2"/><text x="310" y="200" fill="#6b7280" font-size="12" text-anchor="middle" font-family="monospace">巷道</text>';
    const mainFan='<circle cx="150" cy="120" r="34" fill="#0e1117" stroke="'+(mf?cGreen:cRed)+'" stroke-width="2"/>'+(mf?'<path d="M150 96 v48 M126 120 h48" stroke="'+cGreen+'" stroke-width="3"/>':'<path d="M150 96 v48 M126 120 h48" stroke="#3a4557" stroke-width="3"/>')+'<text x="150" y="172" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">主通风机</text>';
    const localFan='<circle cx="150" cy="250" r="28" fill="#0e1117" stroke="'+(jf?cGreen:cRed)+'" stroke-width="2"/>'+(jf?'<path d="M150 230 v40 M132 250 h36" stroke="'+cGreen+'" stroke-width="3"/>':'<path d="M150 230 v40 M132 250 h36" stroke="#3a4557" stroke-width="3"/>')+'<text x="150" y="296" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">局部通风机</text>';
    const air='<line x1="184" y1="120" x2="270" y2="120" stroke="'+(mf?cLive:cDead)+'" stroke-width="4"/><line x1="184" y1="250" x2="270" y2="250" stroke="'+(jf?cLive:cDead)+'" stroke-width="4"/>';
    const door='<rect x="430" y="150" width="14" height="120" rx="3" fill="#0e1117" stroke="'+(dm?cRed:cGreen)+'" stroke-width="2"/><text x="437" y="292" fill="#98a2b3" font-size="11" text-anchor="middle" font-family="monospace">风门</text>';
    const gasTag=gas?'<text x="500" y="74" fill="#ff8a8a" font-size="12" font-family="monospace">⚠ 瓦斯超限</text>':'<text x="500" y="74" fill="#5c6577" font-size="12" font-family="monospace">○ 瓦斯正常</text>';
    return '<svg viewBox="0 0 620 380" width="620" height="380" role="img" aria-label="矿井通风示意图">'+shaft+mainFan+localFan+air+door+gasTag+'</svg>';
  };
  registerScenario("mine", SC_MINE);

  /* ---------- 高风险行业培训沙盒（定性状态，不是工程/临床仿真） ---------- */
  function registerSandbox(id, spec){
    const init={};
    Object.keys(spec.fields).forEach(k=>{ const f=spec.fields[k]; init[k]={label:f.label,desc:f.desc,val:f.initial,kind:"sensor"}; });
    const sc={name:spec.name,icon:spec.icon,init,rules:spec.note+" 本场景仅用于流程理解与界面联调，状态为定性演示数据，不构成临床、飞行、海事或工业操作建议。",valueOptions:{}};
    Object.keys(init).forEach(k=>{ sc.valueOptions[k]=[init[k].val]; });
    sc.valueOptions[spec.fault.key].push(spec.fault.value);
    sc.valueOptions[spec.response.key].push(spec.response.value);
    sc.interlocks=s=>{
      const fault=s[spec.fault.key].val===spec.fault.value;
      const recovered=s[spec.response.key].val===spec.response.value;
      return [
        {text:"模式：训练沙盒 · 定性状态",sev:"ok",ok:true},
        {text:spec.fault.label+"："+(fault?spec.fault.active:spec.fault.normal),sev:fault?"bad":"ok",ok:!fault},
        {text:spec.response.label+"："+(recovered?spec.response.safe:spec.response.pending),sev:recovered?"ok":"warn",ok:recovered}
      ];
    };
    sc.actions=[
      {id:"event",name:"注入演练事件",desc:spec.eventDesc,icon:"⚠",
        check:s=>s[spec.fault.key].val===spec.fault.value?{ok:false,reason:"事件已注入",lock:false}:{ok:true},
        apply:s=>{s[spec.fault.key].val=spec.fault.value;s[spec.response.key].val=spec.response.initial;}},
      {id:"response",name:"执行保护流程",desc:"记录保护动作，不连接真实设备",icon:"⛨",
        check:s=>s[spec.fault.key].val!==spec.fault.value?{ok:false,reason:"先注入演练事件",lock:false}:s[spec.response.key].val===spec.response.value?{ok:false,reason:"保护流程已记录",lock:false}:{ok:true},
        apply:s=>{s[spec.response.key].val=spec.response.value;}},
      {id:"clear",name:"复位演练状态",desc:"清除模拟事件并恢复初始状态",icon:"↺",
        check:s=>s[spec.fault.key].val===spec.fault.normal&&s[spec.response.key].val===spec.response.initial?{ok:false,reason:"当前已是初始状态",lock:false}:{ok:true},
        apply:s=>{s[spec.fault.key].val=spec.fault.normal;s[spec.response.key].val=spec.response.initial;}}
    ];
    sc.render=s=>{
      const fault=s[spec.fault.key].val===spec.fault.value;
      const color=fault?"#ff8a8a":"#5fd39a";
      const rows=Object.keys(s).map((k,i)=>'<g><rect x="'+(56+(i%2)*260)+'" y="'+(74+Math.floor(i/2)*104)+'" width="228" height="70" rx="12" fill="#121722" stroke="'+(k===spec.fault.key&&fault?"#813f49":"#28303e")+'"/><text x="'+(72+(i%2)*260)+'" y="'+(102+Math.floor(i/2)*104)+'" fill="#aeb8c8" font-size="12">'+esc(s[k].label)+'</text><text x="'+(72+(i%2)*260)+'" y="'+(128+Math.floor(i/2)*104)+'" fill="'+(k===spec.fault.key&&fault?"#ff8a8a":"#77b8ff")+'" font-size="14">'+esc(valTxt(s[k]))+'</text></g>').join("");
      return '<svg viewBox="0 0 620 380" width="620" height="380" role="img" aria-label="'+esc(spec.name)+'训练沙盒"><rect x="34" y="38" width="552" height="304" rx="18" fill="#0d1118" stroke="#28303e"/><text x="56" y="62" fill="'+color+'" font-size="11" font-family="monospace">'+(fault?"TRAINING EVENT ACTIVE":"SAFE TRAINING STATE")+'</text>'+rows+'<text x="56" y="326" fill="#778397" font-size="10">示意状态 · 不代表真实设备、患者或环境参数</text></svg>';
    };
    registerScenario(id,sc);
  }
  registerSandbox("medical",{name:"医学应急训练",icon:"✚",note:"医疗团队沟通、设备告警识别与升级路径演练。不得用于诊断、治疗或患者处置。",eventDesc:"模拟监护设备告警（不含真实生命体征）",fields:{monitor:{label:"监护告警",desc:"虚构训练事件",initial:"正常"},team:{label:"团队协同",desc:"沟通状态",initial:"待命"},equipment:{label:"设备状态",desc:"演示状态",initial:"可用"},record:{label:"记录状态",desc:"训练记录",initial:"未记录"}},fault:{key:"monitor",value:"模拟告警",normal:"正常",label:"训练告警",active:"模拟告警"},response:{key:"team",initial:"待命",value:"已升级",label:"协同响应",safe:"已记录升级",pending:"待升级"}});
  registerSandbox("embodied",{name:"具身智能实验室",icon:"🤖",note:"机器人感知、人员接近、急停与任务恢复的虚拟演练。",eventDesc:"模拟人员进入工作区",fields:{task:{label:"任务",desc:"仿真任务状态",initial:"待命"},human:{label:"人员感知",desc:"合成感知事件",initial:"区域清空"},safety:{label:"安全控制",desc:"急停状态",initial:"就绪"},link:{label:"模型连接",desc:"适配器状态",initial:"未连接"}},fault:{key:"human",value:"人员接近",normal:"区域清空",label:"安全事件",active:"人员接近"},response:{key:"safety",initial:"就绪",value:"急停保持",label:"保护响应",safe:"急停保持",pending:"待执行"}});
  registerSandbox("deepsea",{name:"深海探测",icon:"🌊",note:"AUV/ROV任务中通信丢失、传感器异常与返航决策的桌面演练。",eventDesc:"模拟水下通信中断",fields:{mission:{label:"任务阶段",desc:"虚拟任务",initial:"巡检"},comms:{label:"通信链路",desc:"模拟链路",initial:"在线"},vehicle:{label:"载具状态",desc:"虚拟载具",initial:"稳定"},recovery:{label:"回收计划",desc:"应急状态",initial:"待命"}},fault:{key:"comms",value:"中断",normal:"在线",label:"通信事件",active:"链路中断"},response:{key:"recovery",initial:"待命",value:"返航预案已记录",label:"应急响应",safe:"返航预案已记录",pending:"待制定"}});
  registerSandbox("sky",{name:"天空科技实验",icon:"☁",note:"气象观测、无人平台遥感与通信异常的情景推演，不连接真实飞行器。",eventDesc:"模拟观测窗口突变或链路丢失",fields:{mission:{label:"观测任务",desc:"虚拟任务",initial:"数据采集中"},weather:{label:"天气窗口",desc:"离散情景",initial:"可观测"},link:{label:"遥测链路",desc:"合成链路",initial:"稳定"},plan:{label:"任务调整",desc:"桌面演练",initial:"待命"}},fault:{key:"weather",value:"窗口关闭",normal:"可观测",label:"环境事件",active:"观测窗口关闭"},response:{key:"plan",initial:"待命",value:"安全暂停已记录",label:"保护响应",safe:"安全暂停已记录",pending:"待处理"}});
  registerSandbox("aerospace",{name:"航空航天测试",icon:"✈",note:"地面测试、任务中止、通信/遥测异常的流程桌面演练，不输出飞行控制参数。",eventDesc:"模拟遥测异常并触发中止评审",fields:{phase:{label:"任务阶段",desc:"虚拟状态",initial:"地面待命"},telemetry:{label:"遥测链路",desc:"合成信号",initial:"正常"},weather:{label:"环境评估",desc:"仅作情景标签",initial:"未评估"},review:{label:"中止评审",desc:"人工复核状态",initial:"待命"}},fault:{key:"telemetry",value:"异常",normal:"正常",label:"遥测事件",active:"异常"},response:{key:"review",initial:"待命",value:"已进入人工复核",label:"保护响应",safe:"已进入人工复核",pending:"待评审"}});
  registerSandbox("space",{name:"宇宙探索任务",icon:"🚀",note:"空间任务中的资源告警、通信延迟与乘组协同演练；参数均为虚构状态。",eventDesc:"模拟关键资源告警",fields:{power:{label:"能源状态",desc:"离散演示状态",initial:"正常"},comms:{label:"通信状态",desc:"任务链路",initial:"稳定"},crew:{label:"乘组协同",desc:"流程状态",initial:"待命"},plan:{label:"应急计划",desc:"桌面演练",initial:"未复核"}},fault:{key:"power",value:"资源告警",normal:"正常",label:"资源事件",active:"告警"},response:{key:"plan",initial:"未复核",value:"已复核",label:"计划复核",safe:"已复核",pending:"待复核"}});
  registerSandbox("exploration",{name:"极端环境探索",icon:"🧭",note:"极地、灾害现场与未知环境的任务规划、失联和撤离协同推演。",eventDesc:"模拟队员失联或环境突变",fields:{team:{label:"队伍状态",desc:"虚拟队伍",initial:"编组完成"},weather:{label:"环境状态",desc:"情景标签",initial:"可通行"},comms:{label:"通信状态",desc:"演练链路",initial:"在线"},evac:{label:"撤离计划",desc:"协同状态",initial:"待命"}},fault:{key:"comms",value:"失联演练",normal:"在线",label:"环境事件",active:"失联演练"},response:{key:"evac",initial:"待命",value:"撤离流程已记录",label:"协同响应",safe:"撤离流程已记录",pending:"待执行"}});

  /* ---------- 动力学引擎：三档后端统一接口 step(state, action) -> {ok,reason,lock,nextState} ---------- */
  function ruleStep(s,a){ const r=a.check(s); if(!r.ok) return r; const ns=clone(s); a.apply(ns); return {ok:true, reason:a.name, lock:false, nextState:ns}; }
  async function llmStep(s,a,sc){
    if(!svc||!svc.llmText) throw new Error("未注入 LLM 服务");
    const sys="你是严谨的工业安全仿真引擎。只输出一个 JSON 对象，不要解释、不要代码块。";
    const usr="当前世界状态(JSON):\n"+JSON.stringify(s)+"\n\n操作规程与五防约束:\n"+sc.rules+"\n\n操作员请求执行动作：「"+a.name+"」（"+a.desc+"）。\n请依据规程判断该动作当前是否允许，并给出执行后的完整新状态。\n输出 JSON: {\"ok\":布尔,\"reason\":\"中文解释\",\"lock\":布尔(是否安全闭锁违规),\"nextState\":{完整新状态对象}}。若不允许且属安全闭锁lock=true；若不允许但只是无需操作lock=false且nextState等于原状态。";
    const raw=await svc.llmText(sys,usr,null); let t=String(raw||"").trim();
    t=t.replace(/^```(?:json)?/i,"").replace(/```$/i,"").trim(); const m=t.match(/\{[\s\S]*\}/); if(m) t=m[0];
    let d; try{ d=JSON.parse(t); }catch(e){ throw new Error("模型返回无法解析："+t.slice(0,80)); }
    return { ok:!!d.ok, reason:d.reason||"", lock:!!d.lock, nextState:validateModelState(s,d.nextState,sc) };
  }
  async function neuralStep(s,a,sc){
    const ep=Config.get("wsEndpoint");
    if(!ep) return {ok:false, reason:"未配置神经世界模型端点（工具栏填写自托管地址）", lock:false, needConfig:true};
    const model=Config.get("wsNeuralModel")||"hunyuan-gamecraft";
    const ctrl=new AbortController(); const timer=setTimeout(()=>ctrl.abort(),20000);
    let res; try{ res=await fetch(ep,{method:"POST",headers:{"Content-Type":"application/json"},signal:ctrl.signal,body:JSON.stringify({protocol:"zhiying-world-step/v1",scenarioId:curScenarioId,scenario:sc.name,model,state:s,action:{id:a.id,name:a.name,desc:a.desc},rules:sc.rules})}); } finally { clearTimeout(timer); }
    if(!res.ok) throw new Error("端点返回 "+res.status);
    const d=await res.json();
    return { ok:!!d.ok, reason:d.reason||"", lock:!!d.lock, nextState:validateModelState(s,d.nextState,sc) };
  }

  function validateModelState(current,next,sc){
    if(!next||typeof next!=="object"||Array.isArray(next)||Object.keys(next).length!==Object.keys(current).length) throw new Error("模型状态结构不匹配，已拒绝应用");
    const out=clone(current);
    for(const k of Object.keys(current)){
      const n=next[k], c=current[k];
      if(!n||typeof n!=="object"||typeof n.val!==typeof c.val) throw new Error("模型状态字段无效："+k+"，已拒绝应用");
      if(typeof n.val==="string"&&n.val.length>100) throw new Error("模型状态值过长，已拒绝应用");
      if(typeof n.val==="number"&&!Number.isFinite(n.val)) throw new Error("模型返回非有限数值，已拒绝应用");
      if(sc.valueOptions&&sc.valueOptions[k]&&!sc.valueOptions[k].includes(n.val)) throw new Error("模型返回了未定义状态："+k+"，已拒绝应用");
      out[k].val=n.val;
    }
    return out;
  }

  let history=[], ptr=0, logList=[], bound=false;

  function freshState(){ return clone(curScenario().init); }
  function cur(){ return history[ptr]; }

  /* ---------- 渲染 ---------- */
  function valCls(d){
    if(d.kind==="gas") return d.val==="over"?"bad":"ok";
    if(d.kind==="ground") return d.val==="on"?"warn":"off";
    if(d.val==="closed"||d.val==="on") return "ok";
    if(d.val==="open"||d.val==="off") return "off";
    return "";
  }
  function valTxt(d){
    if(d.val==="normal") return "正常"; if(d.val==="over") return "超限";
    if(d.val==="closed") return "合闸"; if(d.val==="open") return "分闸";
    if(d.val==="on") return "开"; if(d.val==="off") return "关";
    return d.val;
  }
  function renderState(){
    const s=cur(); const box=$("wsState"); if(!box) return;
    box.innerHTML=Object.keys(s).map(k=>{
      const d=s[k];
      return '<div class="ws-srow"><span class="k"><b>'+d.label+'</b><i>'+d.desc+'</i></span><span class="ws-val '+valCls(d)+'">'+valTxt(d)+'</span></div>';
    }).join("");
  }

  function renderInterlock(){
    const s=cur(); const box=$("wsInterlock"); if(!box) return;
    box.innerHTML=curScenario().interlocks(s).map(r=>'<div class="ws-il '+(r.sev||(r.ok?"ok":"bad"))+'">'+(r.sev==="bad"?"✕":(r.sev==="warn"?"⚠":"✓"))+' '+r.text+'</div>').join("");
  }

  function renderSvg(){
    const s=cur(); const box=$("wsSvg"); if(!box) return;
    box.innerHTML=curScenario().render(s);
  }

  function renderActions(){
    const s=cur(); const box=$("wsActions"); if(!box) return;
    box.innerHTML=curScenario().actions.map(a=>{
      const r=a.check(s); const dis=(!r.ok&&!r.lock)?"disabled":"";
      return '<button class="ws-action" data-a="'+a.id+'" '+dis+' type="button"><span class="ai">'+a.icon+'</span><span><span class="at">'+a.name+'</span><span class="ad">'+a.desc+'</span></span></button>';
    }).join("");
    box.querySelectorAll(".ws-action").forEach(b=>b.onclick=()=>exec(b.dataset.a));
  }

  function renderTimeline(){
    const r=$("wsTlRange"); if(!r) return;
    r.max=history.length-1; r.value=ptr;
    $("wsTlFirst").disabled=ptr<=0;
    $("wsTlPrev").disabled=ptr<=0;
    $("wsTlNext").disabled=ptr>=history.length-1;
    $("wsTlLast").disabled=ptr>=history.length-1;
  }

  function renderLog(){
    const box=$("wsLog"); if(!box) return;
    box.innerHTML=logList.slice().reverse().map(l=>'<div class="lg '+(["sys","ok","bad"].includes(l.t)?l.t:"sys")+'"><span class="t">'+(l.step!=null?("#"+esc(l.step)):"··")+'</span><span class="m">'+esc(l.m)+'</span></div>').join("");
  }

  function setStatus(t,cls){
    const el=$("wsStatus"); if(!el) return;
    el.textContent=t; el.className="ws-status"+(cls?(" "+cls):"");
  }
  function flashAlarm(t){
    const el=$("wsAlarm"); if(!el) return;
    el.textContent="⛔ "+t; el.classList.add("on");
    clearTimeout(el._tm); el._tm=setTimeout(()=>el.classList.remove("on"),2600);
  }
  function log(m,type,step){ logList.push({m, t:type||"sys", step:step==null?null:step}); renderLog(); }

  /* ---------- 动力学执行（三档后端统一入口） ---------- */
  async function exec(id){
    const sc=curScenario(); const a=sc.actions.find(x=>x.id===id); if(!a) return;
    const s=cur(); const r=a.check(s);                 // 规则校验用于 UI 可达性 + 五防教学
    let step;
    if(!r.ok){ step=r; }
    else if(engine==="rule"){ step=ruleStep(s,a); }
    else if(engine==="llm"){ try{ step=await llmStep(s,a,sc); }catch(e){ toast("DeepSeek 推理失败，本步未执行："+e.message,true); step={ok:false,reason:e.message,lock:false}; } }
    else { try{ step=await neuralStep(s,a,sc); }catch(e){ toast("神经世界模型调用失败，本步未执行："+e.message,true); step={ok:false,reason:e.message,lock:false}; } }
    if(step.ok){
      history=history.slice(0,ptr+1); history.push(step.nextState); ptr=history.length-1;
      log("执行 "+a.name+(engine!=="rule"?(" · 引擎:"+ENGINE_NAME[engine]):""), "ok", ptr);
      setStatus("已执行 · "+a.name, "ok"); render();
    } else if(step.lock){
      log(a.name+" → 闭锁："+step.reason, "bad"); setStatus("⛔ "+step.reason, "alarm"); flashAlarm(step.reason);
    } else {
      log(a.name+" → "+step.reason, "sys"); setStatus(step.reason||"无需操作", "");
    }
  }

  function render(){ renderState(); renderInterlock(); renderSvg(); renderActions(); renderTimeline(); }

  /* ---------- 存档 / 读档 ---------- */
  function save(){
    try{ localStorage.setItem("ws_save_1", JSON.stringify({history, ptr, scenarioId:curScenarioId, name:curScenario().name, at:Date.now()})); toast("已存档（世界状态与操作历史）"); }
    catch(e){ toast("存档失败："+e.message,true); }
  }
  function load(){
    try{
      const raw=localStorage.getItem("ws_save_1"); if(!raw){ toast("没有可用存档",true); return; }
      const d=JSON.parse(raw);
      if(!d.history||!d.history.length){ toast("存档损坏",true); return; }
      if(d.scenarioId&&SCENARIO_REGISTRY[d.scenarioId]) curScenarioId=d.scenarioId;
      const expected=curScenario().init;
      if(!d.history.every(st=>st&&Object.keys(st).length===Object.keys(expected).length&&Object.keys(expected).every(k=>st[k]&&typeof st[k].val===typeof expected[k].val))){ toast("存档与当前场景不匹配，已拒绝读取",true); return; }
      history=clone(d.history); ptr=Math.min(d.ptr||0, history.length-1);
      logList=[]; log("读取存档 · "+d.name,"sys");
      const nm=$("wsScenarioName"); if(nm) nm.textContent=curScenario().name;
      const sel=$("wsScenario"); if(sel) sel.value=curScenarioId;
      setStatus("已读档 · "+d.name,"ok"); render();
    }catch(e){ toast("读档失败："+e.message,true); }
  }
  function loadScenario(id){
    if(!SCENARIO_REGISTRY[id]) return;
    curScenarioId=id; const sc=curScenario();
    history=[clone(sc.init)]; ptr=0; logList=[];
    const nm=$("wsScenarioName"); if(nm) nm.textContent=sc.name;
    const title=$("wsStageTitle"); if(title) title.textContent=(sc.name==="电力倒闸"?"电气主接线示意":(sc.name+" · 场景状态示意"));
    log("载入场景 · "+sc.name,"sys"); setStatus("就绪 · "+sc.name,""); render();
  }
  function reset(){
    loadScenario(curScenarioId);
  }

  /* ---------- 绑定 ---------- */
  function bind(){
    if(bound) return; bound=true;
    $("wsTlFirst").onclick=()=>{ ptr=0; render(); };
    $("wsTlPrev").onclick=()=>{ if(ptr>0) ptr--; render(); };
    $("wsTlNext").onclick=()=>{ if(ptr<history.length-1) ptr++; render(); };
    $("wsTlLast").onclick=()=>{ ptr=history.length-1; render(); };
    $("wsTlRange").oninput=e=>{ ptr=+e.target.value; render(); };
    $("wsReset").onclick=reset;
    $("wsSave").onclick=save;
    $("wsLoad").onclick=load;
    /* 场景下拉 */
    const scSel=$("wsScenario"); if(scSel){ scenarioList().forEach(o=>{ const op=document.createElement("option"); op.value=o.id; op.textContent=o.icon+" "+o.name; scSel.appendChild(op); }); scSel.value=curScenarioId; scSel.onchange=()=>loadScenario(scSel.value); }
    /* 后端三档 */
    const eng=$("wsEngine"); if(eng){ eng.querySelectorAll("button[data-engine]").forEach(b=>b.onclick=()=>{ engine=b.dataset.engine; eng.querySelectorAll("button").forEach(x=>x.classList.remove("on")); b.classList.add("on"); applyEngineUI(); }); }
    const ep=$("wsEndpoint"); if(ep){ ep.value=Config.get("wsEndpoint")||""; ep.onchange=()=>{ Config.set({wsEndpoint:ep.value.trim()}); }; }
    applyEngineUI();
  }
  function applyEngineUI(){
    const epw=$("wsEndpointWrap"), note=$("wsEngineNote"), tag=$("wsEngineTag");
    const e=ENGINES.find(x=>x.id===engine)||ENGINES[0];
    if(note) note.textContent=e.note;
    if(tag) tag.textContent=e.tag;
    if(epw) epw.style.display=(engine==="neural")?"flex":"none";
  }

  function init(_svc){
    svc=_svc||null;
    if(!$("view-world")) return;
    bind();
    if(!history.length) reset();
  }
  function show(){ if(!bound) init(); else { if(!history.length) reset(); } }

  return { init, show, reset, registerScenario };
})();


/* ============ 7. App 组装层（注入依赖 + 绑定横切事件 + 启动） ============ */
const App=(()=>{
  function init(){
    UI.initLanding();
    DramaStudio.init();
    UI.initNav();
    UI.initGenTabs();
    UI.initPromptBar();
    UI.initDirector();
    Stage3D.init();
    UI.initAuth();
    UI.initSettings();
    UI.initLibrary();
    WorldStudio.init({ llmText:(sys,user,sg)=>Services.llmText(sys,user,Config.get("llm"),sg) });

    /* 结构迁移：把画布容器搬进独立的「画布」视图（与生成台彻底分离，画布独占整屏）。
       原蓝本此步由脚本在顶层执行；模块化后收敛到 App 组装层，在 Canvas.init 之前完成，
       保证画布挂载位置正确、无限画布拥有独立视口空间。 */
    const cvWrap=$("canvas")&&$("canvas").parentElement;
    if(cvWrap&&$("view-canvas")) $("view-canvas").appendChild(cvWrap);
    const vEl=document.querySelector(".side .version"); if(vEl) vEl.textContent="SHICHUAN ZHIYING · V"+APP_VERSION;
    document.querySelectorAll(".navitem").forEach((x,i)=>{ const nm=x.querySelector(".num"); if(nm) nm.textContent=String(i+1).padStart(2,"0"); });

    /* 注入依赖：Canvas 通过此接口调用生成/云/LLM，反向依赖为零 */
    Canvas.init({
      requireLogin:()=>Services.requireLogin(),
      go:v=>UI.go(v),
      llmText:(sys,user,sg)=>Services.llmText(sys,user,Config.get("llm"),sg),
      agentAvailable:()=>Services.requireLogin(),
      agentCall:(sys,user,sg,model)=>Generator.agentCall(sys,user,sg,model),
      getLLM:()=>Config.get("agentApiBase" )?Config.get("agentApiModel"):Config.get("llm"),
      setLLM:v=>Config.set(Config.get("agentApiBase")?{agentApiModel:v}:{llm:v}),
      gen:(spec,signal)=>Generator.generate(spec,signal),
      onNodeMoved:n=>{ const id=n.dataset.id; if(!id) return; const pos={x:parseFloat(n.style.left)||0,y:parseFloat(n.style.top)||0}; Services.updatePos(id,pos); },
      onNodeDelete:async n=>{ const id=n.dataset.id; n.remove(); UI.getGenState(); refreshHud();
        if(!id) return; if(!(await Services.deleteWork(id))) toast("云端记录未删除（可能不是你的作品）",true); else toast("已删除"); },
      onHud:refreshHud
    });

    /* 顶部生成条 → 参数化生成 → 落画布（生成与画布经此解耦） */
    initTopGen();
    const gc=$("gotoCanvas"); if(gc){ gc.onclick=()=>UI.goTo("canvas"); gc.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); UI.goTo("canvas"); } }); }
    /* 画布独立后仍可从顶栏直达 3D 导演台（姿势编辑） */
    const cvTop=document.querySelector("#view-canvas .cv-topbar");
    if(cvTop&&!$("cvHistory")){
      const h=document.createElement("span"); h.id="cvHistory"; h.className="cv-history";
      const u=document.createElement("button"); u.id="cvUndo"; u.type="button"; u.title="撤销节点工作流（Ctrl+Z）"; u.setAttribute("aria-label","撤销节点工作流"); u.textContent="↶"; u.disabled=true;
      const r=document.createElement("button"); r.id="cvRedo"; r.type="button"; r.title="重做节点工作流（Ctrl+Shift+Z）"; r.setAttribute("aria-label","重做节点工作流"); r.textContent="↷"; r.disabled=true;
      u.onclick=()=>Canvas.undo(); r.onclick=()=>Canvas.redo(); h.append(u,r); cvTop.appendChild(h);
    }
    if(cvTop&&!$("cvStageBtn")){
      const sb=document.createElement("button");
      sb.id="cvStageBtn"; sb.type="button"; sb.className="cv-stage-btn";
      sb.innerHTML='<svg viewBox="0 0 24 24"><path d="M4 8l8-4 8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4"/></svg>导演台';
      sb.onclick=()=>Stage3D.openForNode(Canvas.getSelectedNode());
      cvTop.appendChild(sb);
    }
    /* 画布导出（即梦/灰豆式顶栏主操作：把当前项目整块画布导出为 PNG） */
    if(cvTop&&!$("cvExportBtn")){
      const eb=document.createElement("button");
      eb.id="cvExportBtn"; eb.type="button"; eb.className="cv-export-btn";
      eb.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 19h16"/></svg>导出';
      eb.title="把当前画布内容导出为 PNG 图片";
      eb.setAttribute("aria-label","导出画布为图片");
      eb.onclick=()=>Canvas.exportPNG();
      cvTop.appendChild(eb);
    }
    /* ComfyUI 工作流导入入口（A 可视化 + B 语义映射） */
    if(cvTop&&!$("cvImportBtn")){
      const ib=document.createElement("button");
      ib.id="cvImportBtn"; ib.type="button"; ib.className="cv-import-btn";
      ib.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg>导入';
      ib.title="导入 ComfyUI 工作流 JSON，转化为画布节点（A 可视化 + B 语义映射）";
      ib.setAttribute("aria-label","导入 ComfyUI 工作流");
      const fi=document.createElement("input"); fi.type="file"; fi.accept=".json,application/json"; fi.style.display="none"; fi.id="cvImportFile";
      fi.onchange=()=>{ const f=fi.files&&fi.files[0]; if(!f) return; const rd=new FileReader(); rd.onload=()=>Canvas.importComfy(String(rd.result||"")); fi.value=""; };
      document.body.appendChild(fi);
      ib.onclick=()=>fi.click();
      cvTop.appendChild(ib);
    }
    /* 并发任务面板 */
    initTaskUI();

    /* 快捷键 / 灯箱 */
    initGlobalKeys();

    /* 认证状态渲染 */
    bus.on("auth:changed",s=>UI.renderUser(s));
    bus.on("auth:required",()=>{ $("loginErr").textContent=""; $("mask").classList.add("on"); });
    bus.on("auth:error",m=>{ UI.renderUser(null); toast(m||"登录失败",true); });
    bus.on("works:reload-mine",()=>UI.loadMine());
    bus.on("work:saved",()=>{ if(document.querySelector('.navitem[data-view="mine"]').classList.contains("on")) UI.loadMine(); });

    /* 最近生成条（观察生成结果事件，不侵入画布内部） */
    initRecentStrip();

    /* 启动云服务 */
    Services.init();
  }

  function refreshHud(){
    const w=$("world");
    const cnt=w.querySelectorAll(".node, .fnode").length;
    $("hudCount").textContent=cnt+" 个节点";
    if($("cvNodesInfo")) $("cvNodesInfo").textContent=cnt+" 个节点";
    $("cvEmpty").style.display=cnt?"none":"block";
  }

  let genAbort=null;
  function initTopGen(){
    function busy(on,label){ const gb=$("genBtn"); gb.disabled=on; gb.classList.toggle("jm-sending",on); const snd=document.querySelector(".jm-send"); if(snd) snd.classList.toggle("jm-sending",on); $("stopBtn").style.display=on?"inline-block":"none"; if(label) toast(label); }

    $("genBtn").onclick=async()=>{
      const g=UI.getGenState();
      const prompt=$("prompt").value.trim();
      if(g.mode==="director"){ $("dirRun").click(); return; }
      if(!prompt){ toast(g.mode==="video"?"请先描述镜头与动作":"请先描述画面",true); return; }
      if(!Services.requireLogin()) return;

      /* 视频：单任务提交到队列 */
      if(g.mode==="video"){
        busy(true,"生成视频中…");
        try{
          const t=TaskQueue.add({kind:"video",prompt,ratio:g.ratio,model:Config.get("videoApiModel")},{label:"视频生成"});
          const r=await t.promise;
          if(!r||!r.url) throw new Error("视频接口未返回可播放地址");
          Canvas.addVideoNode(r,prompt); toast("视频已生成"); UI.go("canvas"); setTimeout(()=>Canvas.fitView(),80);
        }catch(e){
          if(e&&e.name==="AbortError") toast("已停止生成");
          else toast("视频生成失败："+((e&&e.message)||e),true);
        }finally{ busy(false,"生成视频"); }
        return;
      }

      if(g.refImage&&Config.get("engine")==="platform"){ toast("平台通道不支持参考图，请在设置里切换到自定义 API",true); return; }

      /* 图片：N 张同时入队，由 TaskQueue 按并发上限调度（互不阻塞） */
      const jobs=[];
      for(let i=0;i<g.num;i++){
        jobs.push(TaskQueue.add(
          {kind:"image",prompt,ratio:g.ratio,style:g.style,refImage:g.refImage,negative:$("negative").value.trim()},
          {label:"出图 "+(i+1)+"/"+g.num}
        ));
      }
      busy(true,"并发生成 0/"+g.num);
      let ok=0;
      try{
        await Promise.allSettled(jobs.map(t=>t.promise.then(async src=>{
          ok++; toast("并发生成 "+ok+"/"+g.num);
          const n=Canvas.addNode(src,prompt);
          const sess=Services.getSession();
          if(Services.isReady()&&sess&&sess.user){
            try{ await Services.saveWork({src,prompt,meta:{ratio:g.ratio,style:g.style||null,
              pos:{x:parseFloat(n.style.left)||0,y:parseFloat(n.style.top)||0}}}); }
            catch(e2){ toast("已出图，云端保存失败："+(e2.message||e2),true); }
          }
        }).catch(()=>{})));
        if(ok){ toast("生成完成（"+ok+"/"+g.num+"）"); UI.go("canvas"); setTimeout(()=>Canvas.fitView(),80); } else toast("生成失败",true);
        bus.emit("works:reload-mine");
      }finally{ busy(false,"生成"); }
    };

    /* 停止：取消队列中全部任务（含运行中与排队中） */
    $("stopBtn").onclick=()=>{ TaskQueue.cancelAll(); toast("已取消全部任务"); };

    $("enhanceBtn").onclick=async()=>{
      const raw=$("prompt").value.trim(); if(!raw){ toast("先写一句描述",true); return; }
      const b=$("enhanceBtn"); b.disabled=true; const old=b.textContent; b.textContent="优化中…";
      try{
        /* 预留 AI 接口：requestText 走 Agent API → 网关 → 平台云 SDK 多通道，后续可替换模型实现 */
        const sys="你是专业的 AI 绘画提示词工程师。把用户的中文简略描述扩写为高质量中文绘画提示词，包含主体、动作姿态、构图、光线、色彩、风格、背景。只输出提示词本身，不要解释、不要引号、不要分段，120 字以内。";
        const out=(await requestText(sys,raw)).trim();
        if(!out) throw new Error("模型返回为空"); $("prompt").value=out.replace(/^["'\s]+|["'\s]+$/g,""); toast("提示词已优化（AI 接口：预留多通道）");
      }catch(e){ toast("优化失败："+((e&&e.message)||"请检查网络或配额"),true); }
      finally{ b.disabled=false; b.textContent=old; } };
    /* 对话框可见的「✨ 优化」按钮：复用 enhanceBtn 的 AI 优化逻辑（预留 AI 接口） */
    const jmOpt=$("jmOptimize"); if(jmOpt){ jmOpt.onclick=()=>{ const eb=$("enhanceBtn"); if(eb){ eb.click(); } else { $("prompt").focus(); toast("请先启用隐藏区的 AI 优化按钮",true); } }; }
    $("refreshMine").onclick=()=>UI.loadMine(); $("refreshGal").onclick=()=>UI.loadGallery();
  }

  /* 并发任务面板：把队列状态可视化（并发数 / 队列位次 / 耗时 / 单任务取消） */
  function initTaskUI(){
    const panel=$("taskPanel");
    const toggle=$("cvConc");
    const limit=$("tpLimit"), savedLimit=Config.get("maxConcurrency")||6;
    const syncLocalLimit=()=>{const local=Config.get("engine")==="comfyui";TaskQueue.setMax(local?1:(Config.get("maxConcurrency")||savedLimit));if(limit){limit.value=String(TaskQueue.getMax());limit.disabled=local;limit.title=local?"本机 ComfyUI 单工作流执行，画布任务将排队串行":"这是本地任务并发上限；API 服务商的账户额度与速率限制可能更低。";}};
    syncLocalLimit(); Config.onChange(syncLocalLimit);
    if(limit) limit.onchange=()=>{ TaskQueue.setMax(limit.value); Config.set({maxConcurrency:TaskQueue.getMax()}); };
    if(toggle) toggle.onclick=()=>panel.classList.toggle("on");
    const stop=$("tpStop"); if(stop) stop.onclick=()=>{ TaskQueue.cancelAll(); toast("已取消全部任务"); };
    const clr=$("tpClear"); if(clr) clr.onclick=()=>TaskQueue.clearDone();

    bus.on("tasks:changed",s=>{
      const st=s.stats||TaskQueue.stats();
      if($("cvConcTxt")) $("cvConcTxt").textContent="并发 "+st.running+"/"+st.max;
      if($("cvQueueTxt")) $("cvQueueTxt").textContent=st.pending?("队列 "+st.pending):"";
      if($("cvDot")) $("cvDot").className="dot "+(st.running?"run":"idle");
      if($("tpCount")) $("tpCount").textContent=st.total;
      const box=$("tpList"); if(!box) return;
      const list=(s.list||[]);
      if(!list.length){ box.innerHTML='<div class="tp-empty">暂无任务<br>发起生成后会显示在这里</div>'; return; }
      box.innerHTML=list.slice().reverse().map(t=>{
        const ms=t.ms?(t.ms/1000).toFixed(1)+"s":"";
        const can=(t.status==="pending"||t.status==="running");
        return '<div class="tp-item '+t.status+'"><span class="st"></span><span class="lb">'+esc(t.label)+'</span>'+
          (t.queue?'<span class="q">#'+t.queue+'</span>':'')+
          (ms?'<span class="ms">'+ms+'</span>':'')+
          (can?'<button class="cx" data-t="'+t.id+'">×</button>':'')+'</div>';
      }).join("");
      box.querySelectorAll(".cx").forEach(b=>b.onclick=e=>{ e.stopPropagation(); TaskQueue.cancel(+b.dataset.t); });
    });
    bus.emit("tasks:changed",{list:[],stats:TaskQueue.stats()});
  }

  function initRecentStrip(){
    const strip=document.createElement("div"); strip.id="genStrip";
    strip.innerHTML='<div class="gs-h"><b>最近生成</b><span>结果已自动放到画布</span><button id="gsGo">前往画布 →</button></div><div class="gs-row"></div>';
    $("view-create").appendChild(strip);
    $("gsGo").onclick=()=>{ UI.go("canvas"); setTimeout(()=>Canvas.fitView(),60); };
    bus.on("canvas:image",src=>{ const row=strip.querySelector(".gs-row"); const im=new Image(); im.src=src; im.onclick=()=>$("gsGo").click(); row.prepend(im); while(row.children.length>12) row.lastChild.remove(); });
  }

  function initGlobalKeys(){
    document.addEventListener("keydown",e=>{
      if((e.ctrlKey||e.metaKey)&&e.key==="Enter"){ e.preventDefault(); $("genBtn").click(); }
      const editing=e.target&&e.target.closest&&e.target.closest("input,textarea,select,[contenteditable='true']");
      if(!editing&&(e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==="z"||e.key.toLowerCase()==="y")){
        e.preventDefault(); if(e.key.toLowerCase()==="y"||e.shiftKey) Canvas.redo(); else Canvas.undo();
      }
      if((e.key==="Delete"||e.key==="Backspace")&&document.activeElement.tagName!=="TEXTAREA"&&document.activeElement.tagName!=="INPUT"){
        const s=document.querySelector(".node.sel"); if(s){ e.preventDefault(); Canvas.removeNode(s); }
      }
      if(e.key==="Escape"){ $("lightbox").classList.remove("on"); $("mask").classList.remove("on"); }
    });
    $("lightbox").onclick=()=>$("lightbox").classList.remove("on");
  }

  return { init };
})();

/* ============ 启动 ============ */
App.init();

