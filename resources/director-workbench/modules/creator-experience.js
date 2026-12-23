/* 智影创作体验：原创功能导航与可选问卷，不包含第三方站点资源或问卷后台。 */
(function(){
 'use strict';
 const questions=[
  {id:'role',title:'你通常以什么身份创作？',hint:'用于安排推荐入口，之后随时可以修改。',options:['个人创作者','导演 / 影视制作','设计师','品牌 / 电商营销','教育 / 学习','团队成员']},
  {id:'goal',title:'你最想先完成什么作品？',hint:'我们会据此推荐一条可实际使用的创作路径。',options:['图像设计','短视频','短剧分镜','电商广告','三维预演']},
  {id:'experience',title:'你对 AI 创作的熟悉程度？',hint:'所有功能始终可用，新手会优先看到基础工作流。',options:['刚开始尝试','偶尔使用','熟练创作']},
  {id:'ratio',title:'最常使用哪种画幅？',hint:'作为新建图像和视频节点的默认值，不改动已有作品。',options:['16:9','9:16','3:4','4:3','1:1','21:9']},
  {id:'source',title:'你是通过什么渠道了解智影画布的？',hint:'此项可跳过，回答仅保存在本机，不发送到统计服务。',options:['搜索引擎','B站 / 抖音','小红书','朋友推荐','AI 助手','其他','不愿回答']}
 ];
 const catalog=[
  ['image','图像生成','图像','文字或参考图生成画面，支持画布节点组合。','模型配置','image'],
  ['image-edit','参考图编辑','图像','上传参考图并描述修改方向，取决于所选图像模型。','模型配置','image'],
  ['canvas','无限画布','画布','组织提示词、素材和生成节点，建立可复用工作流。','本地可用','canvas'],
  ['director','空间导演台','电影制作','用骨骼白模、布景和镜头预演，再将构图传回画布。','本地可用','director'],
  ['video','视频生成','视频','文生视频或图生视频，输出由配置的服务提供。','模型配置','video'],
  ['script','稿转分镜','电影制作','拆解文字稿，逐镜生成并组织成画布工作流。','基础本地 / AI需配置','scriptVideo'],
  ['drama','短剧工作室','电影制作','剧本、角色与分镜项目，衔接已有制作流程。','按通道配置','drama'],
  ['edit','视频合成','视频','本地时间轴、音轨与画面组合，导出支持的格式。','本地可用','videoStudio'],
  ['ads','广告策划','营销','产品卖点、广告结构及创作提示词设计。','AI需配置','adDirector'],
  ['pipeline','制作流水线','画布','按阶段组织制作任务与质量检查。','按通道配置','pipeline'],
  ['motion','原创动效短片','视频','编辑文字、主题色和画幅，导出产品、数据、片头与几何动效短片。','本地可用','motionStudio'],
  ['living','空间照片 · 动态照片','图像','照片转三维可见表面，支持拖动、点云检查、本机高斯与离线交互导出。','本地可用','livingPhoto'],
  ['poster','视差海报','图像','多图层布景与动态预览。','本地可用','parallaxStudio'],
  ['product','三维产品台','三维','展示已有模型；AI建模需要另接服务。','展示可用 / AI待接入','product3d'],
  ['wallpaper','动态壁纸','三维','程序化粒子和视觉效果。','本地可用','wallpaper3d'],
  ['comfy','本地模型工作流','画布','连接自建 ComfyUI 并导入已有工作流。','外部服务','comfyBridge'],
  ['prompt','提示词实验室','学习','整理和比较提示词，AI优化需要文本模型。','AI需配置','promptlab'],
  ['assets','画布素材','素材','查看当前画布素材并复用为生成参考。','本地可用','assets'],
  ['library','我的作品','素材','登录后查看账号云端作品。','需云服务登录','space'],
  ['learn','入门与知识','学习','提示词、教程和使用说明。','本地可用','knowledge'],
  ['trust','创作记录','素材','记录创作过程；权威时间戳需外部服务。','记录可用 / 认证待接入','trustLedger'],
  ['safety','内容自查','设置','内容描述初筛及权利使用提示。','辅助自查','compliance'],
  ['settings','模型与连接','设置','配置图像、视频和文本模型服务。','本地可用','settings'],
  ['audio','语音与配音','待接入','需要语音合成、音色授权及音频服务适配器。视频编辑器已支持导入音频。','尚未接入',null],
  ['upscale','AI 超分与修复','待接入','需要超分模型或对应 ComfyUI 工作流；未把普通放大标为AI增强。','尚未接入',null],
  ['layers','智能分层 / 抠图','待接入','需要分割与透明背景处理服务。已有视差图层编辑可先使用。','尚未接入',null],
  ['performance','动作迁移 / 口型同步','待接入','需要专门的视频与音频模型，当前未集成。','尚未接入',null],
  ['collab','实时团队协作','待接入','需要共享项目、权限和同步服务。当前项目仍以本机草稿为主。','尚未接入',null],
  ['connectors','外部软件与发布集成','待接入','需要各平台接口、授权和明确的发布操作。当前不会自动发布作品。','尚未接入',null]
 ].map(([id,name,group,description,status,route])=>({id,name,group,description,status,route}));
 let scope='guest',profile={},wizard,hub,step=0,draft={},returnFocus,search='',category='全部',favoriteOnly=false,showAssets=false;
 const $=id=>document.getElementById(id),escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const key=()=> 'zy_creator_profile_v1_'+scope;
 function read(){try{const value=JSON.parse(localStorage.getItem(key())||'{}');profile=value&&typeof value==='object'&&!Array.isArray(value)?value:{};const answers={};questions.forEach(q=>{if(q.options.includes(profile.answers?.[q.id]))answers[q.id]=profile.answers[q.id];});profile.answers=answers;['favorites','recent'].forEach(field=>{profile[field]=Array.isArray(profile[field])?profile[field].filter(id=>catalog.some(t=>t.id===id)):[];});}catch(_){profile={};}}
 function write(patch){profile=Object.assign({},profile,patch);try{localStorage.setItem(key(),JSON.stringify(profile));return true;}catch(e){toast('偏好未能保存，本机空间可能不足',true);return false;}}
 function preferences(){const p=profile.answers||{};return {ratio:questions[3].options.includes(p.ratio)?p.ratio:'16:9',goal:p.goal||'',experience:p.experience||''};}
 function recommendation(){return ({图像设计:'image',短视频:'video',短剧分镜:'script',电商广告:'ads',三维预演:'director'})[preferences().goal]||'canvas';}
 function trap(e,container){if(e.key==='Escape'){e.preventDefault();if(container===wizard)skip();else closeHub();return;}if(e.key!=='Tab')return;const list=[...container.querySelectorAll('button,input,select,textarea,[tabindex="0"]')].filter(n=>!n.disabled&&n.getClientRects().length);if(!list.length)return;const first=list[0],last=list[list.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}
 function showWizard(force=false){read();if(!force&&(profile.completed||profile.skipped))return;returnFocus=document.activeElement;draft=Object.assign({},profile.answers);step=0;wizard.hidden=false;drawQuestion();}
 function closeWizard(){wizard.hidden=true;returnFocus?.focus?.();}
 function skip(){write({answers:draft,skipped:true});closeWizard();updateSummary();}
 function drawQuestion(){
  const q=questions[step],complete=step===questions.length;
  $('ceProgress').innerHTML=questions.map((_,i)=>'<span class="'+(i<=step?'on':'')+'"></span>').join('');
  $('ceStep').textContent=complete?'准备开始':'创作偏好 · '+(step+1)+' / '+questions.length;
  $('ceQuestion').textContent=complete?'为你安排好了起步路径':q.title;
  $('ceHint').textContent=complete?'这些推荐使用已有工具；模型生成仍需要对应的服务配置。':q.hint;
  $('ceAnswers').innerHTML=complete?'<div class="ce-plan"><b>'+escape(catalog.find(c=>c.id===recommendationFrom(draft))?.name||'无限画布')+'</b><p>默认画幅 '+escape(draft.ratio||'16:9')+' · '+escape(draft.experience||'随时探索')+'</p><p>先建立构图与提示词，再生成、保存和编辑。</p></div>':q.options.map(v=>'<button type="button" class="'+(draft[q.id]===v?'selected':'')+'" data-answer="'+escape(v)+'" aria-pressed="'+(draft[q.id]===v)+'">'+escape(v)+'</button>').join('');
  $('ceAnswers').querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{draft[q.id]=b.dataset.answer;write({answers:draft});drawQuestion();});
  $('ceBack').disabled=step===0;$('ceNext').textContent=complete?'保存并开始创作':'下一步';$('ceQuestionSkip').hidden=complete;
  if(complete)$('ceNext').focus();else ($('ceAnswers .selected')||$('ceAnswers button'))?.focus();
 }
 function recommendationFrom(a){return ({图像设计:'image',短视频:'video',短剧分镜:'script',电商广告:'ads',三维预演:'director'})[a.goal]||'canvas';}
 function finish(){if(!write({answers:draft,completed:true,skipped:false,updatedAt:new Date().toISOString()}))return;closeWizard();updateSummary();openHub();}
 function openHub(){returnFocus=document.activeElement;hub.hidden=false;search='';category='全部';showAssets=false;favoriteOnly=false;$('ceIntegration').hidden=true;$('ceSearch').value='';renderHub();$('ceSearch').focus();}
 function closeHub(){hub.hidden=true;returnFocus?.focus?.();}
 function renderHub(){
  const favorite=profile.favorites||[];const rec=recommendation();
  $('ceRecommended').textContent='建议从「'+catalog.find(t=>t.id===rec).name+'」开始 · 默认 '+preferences().ratio;
  const paths={image:['canvas','image','assets'],video:['director','video','edit'],script:['script','director','video'],ads:['ads','director','image'],director:['director','image','assets'],canvas:['canvas','image','edit']};
  $('cePath').innerHTML='<p>'+(preferences().experience==='刚开始尝试'?'新手起步：先完成一张图或一个镜头，熟悉后再批量制作。':'推荐创作路径：可自由选择任一步，素材通过画布衔接。')+'</p><div>'+(paths[rec]||paths.canvas).map((id,i)=>'<button data-path="'+id+'">'+(i+1)+'. '+catalog.find(t=>t.id===id).name+' →</button>').join('')+'</div>';
  $('cePath').querySelectorAll('button').forEach(b=>b.onclick=()=>launch(b.dataset.path));
  const groups=['全部','图像','视频','电影制作','营销','画布','三维','素材','学习','设置','待接入'];
  $('ceCategories').innerHTML=groups.map(g=>'<button class="'+(g===category?'selected':'')+'" data-group="'+g+'">'+g+'</button>').join('');
  $('ceCategories').querySelectorAll('button').forEach(b=>b.onclick=()=>{category=b.dataset.group;$('ceIntegration').hidden=true;renderHub();});
  const list=catalog.filter(t=>(category==='全部'||t.group===category)&&(!favoriteOnly||favorite.includes(t.id))&&(!search||(t.name+t.description+t.group).toLowerCase().includes(search.toLowerCase()))).sort((a,b)=>(b.id===rec)-(a.id===rec));
  $('ceToolCount').textContent=list.length+' 项工具';
  $('ceTools').innerHTML=list.length?list.map(t=>'<article class="ce-tool '+(!t.route?'pending':'')+'"><div><small>'+t.group+' · '+t.status+'</small><button data-favorite="'+t.id+'" aria-label="收藏'+t.name+'" aria-pressed="'+favorite.includes(t.id)+'">'+(favorite.includes(t.id)?'★':'☆')+'</button></div><h3>'+t.name+(t.id===rec?' <em>推荐</em>':'')+'</h3><p>'+t.description+'</p><button class="ce-launch" data-tool="'+t.id+'">'+(t.route?'打开工具':'查看接入条件')+' →</button></article>').join(''):'<p class="ce-empty">没有符合条件的工具，试试其他关键词。</p>';
  $('ceTools').querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>launch(b.dataset.tool));
  $('ceTools').querySelectorAll('[data-favorite]').forEach(b=>b.onclick=()=>{const id=b.dataset.favorite;const values=new Set(profile.favorites||[]);if(values.has(id))values.delete(id);else values.add(id);write({favorites:[...values]});renderHub();});
  $('ceFavoriteOnly').setAttribute('aria-pressed',String(favoriteOnly));$('ceRecent').textContent='最近使用：'+(profile.recent||[]).map(id=>catalog.find(t=>t.id===id)?.name).filter(Boolean).join('、');
 }
 function launch(id){
  const t=catalog.find(t=>t.id===id);if(!t)return;
  if(!t.route){$('ceIntegration').hidden=false;$('ceIntegration').innerHTML='<h3>'+t.name+' · 尚未接入</h3><p>'+t.description+'</p><p>需要选定服务、确认商用许可、接入接口并验证输入输出后，才能标记为可用。</p><button id="ceConfigurePending">查看现有服务设置</button>';$('ceConfigurePending').onclick=()=>{closeHub();UI.goTo('settings');};return;}
  write({recent:[id,...(profile.recent||[]).filter(x=>x!==id)].slice(0,6)});
  if(t.route==='assets'){showAssets=true;renderAssets();return;}
  closeHub();UI.goTo('canvas');
  if(t.route==='image'||t.route==='video'){Canvas.applyGraph({nodes:[{id:'create',type:t.route}],edges:[]});}
  else if(t.route==='director')Stage3D.openForNode(Canvas.getSelectedNode());
  else if(['canvas','drama','space','knowledge','settings'].includes(t.route))UI.goTo(t.route);
  else {UI.goTo('create');document.querySelector('.stool[data-go="zyext"]')?.click();document.querySelector('#zyextTabs [data-tab="'+t.route+'"]')?.click();}
 }
 function renderAssets(){
  const assets=[...document.querySelectorAll('#world>.node')].filter(n=>n.querySelector('img,video'));
  $('ceIntegration').hidden=false;$('ceIntegration').replaceChildren();const title=document.createElement('h3');title.textContent='当前画布素材 · '+assets.length+' 项';$('ceIntegration').appendChild(title);
  if(!assets.length){const p=document.createElement('p');p.textContent='当前画布还没有素材。先上传或生成作品，再来复用。';$('ceIntegration').appendChild(p);}
  assets.forEach(n=>{const button=document.createElement('button');button.textContent=(n.querySelector('.cap')?.textContent||'未命名素材').slice(0,50)+' · 用作参考';button.onclick=async()=>{try{const media=n.querySelector('img,video');if(media.tagName==='VIDEO'){toast('视频素材请在支持视频参考的模型中使用；当前入口只接收图片',true);return;}const src=media.currentSrc||media.src;closeHub();UI.goTo('canvas');Canvas.applyGraph({nodes:[{id:'reference-edit',type:'image'}],edges:[]});const node=Canvas.getNodes().at(-1);await Canvas.setReference(node,src);bus.emit('canvas:set-ref',src); }catch(e){toast('参考素材导入失败：'+e.message,true);}};$('ceIntegration').appendChild(button);});
 }
 function updateSummary(){if($('ceProfileSummary'))$('ceProfileSummary').textContent=(profile.answers?.role||'尚未设置身份')+' · '+(profile.answers?.goal||'自由探索')+' · 默认 '+preferences().ratio;if(hub&&!hub.hidden)renderHub();}
 function init(){
  read();
  wizard=document.createElement('section');wizard.id='creatorOnboarding';wizard.className='ce-overlay';wizard.hidden=true;wizard.setAttribute('role','dialog');wizard.setAttribute('aria-modal','true');wizard.setAttribute('aria-labelledby','ceQuestion');
  wizard.innerHTML='<aside class="ce-story"><small>智影画布 · CREATOR JOURNEY</small><div class="ce-art"><i></i><i></i><i></i><span>IDEA → FRAME → STORY</span></div><h2>让工具，适合你的创作。</h2><p>从第一张画面到一段故事，在同一个画布里完成构思、预演与制作。</p><small>问卷可跳过，回答只保存在当前浏览器。</small></aside><div class="ce-question-panel"><div id="ceProgress"></div><button id="ceSkipAll">暂时跳过 ×</button><div class="ce-question-content"><small id="ceStep"></small><h2 id="ceQuestion"></h2><p id="ceHint"></p><div id="ceAnswers"></div></div><div class="ce-question-footer"><button id="ceBack">上一步</button><button id="ceQuestionSkip">跳过此项</button><button id="ceNext" class="ce-primary">下一步</button></div></div>';
  document.body.appendChild(wizard);wizard.onkeydown=e=>{e.stopPropagation();trap(e,wizard);};$('ceBack').onclick=()=>{step=Math.max(0,step-1);drawQuestion();};$('ceNext').onclick=()=>{if(step===questions.length)finish();else {step++;drawQuestion();}};$('ceQuestionSkip').onclick=()=>{step++;drawQuestion();};$('ceSkipAll').onclick=skip;
  hub=document.createElement('section');hub.id='creatorHub';hub.className='ce-overlay';hub.hidden=true;hub.setAttribute('role','dialog');hub.setAttribute('aria-modal','true');hub.setAttribute('aria-label','创作功能中心');hub.innerHTML='<div class="ce-hub"><header><div><small>智影 · 创作工作台</small><h2>按你的目标，找到合适的工具。</h2><p id="ceRecommended"></p></div><button id="ceHubClose" aria-label="关闭功能中心">关闭 ×</button></header><section id="cePath" class="ce-path" aria-label="推荐创作路径"></section><div class="ce-searchbar"><input id="ceSearch" type="search" placeholder="搜索图像、视频、分镜、模型…" aria-label="搜索功能"><button id="ceFavoriteOnly" aria-pressed="false">只看收藏</button><button id="ceEditPreferences">修改创作偏好</button></div><nav id="ceCategories" aria-label="功能分类"></nav><div class="ce-hub-meta"><span id="ceToolCount"></span><small id="ceRecent"></small></div><section id="ceTools"></section><section id="ceIntegration" hidden></section><details class="ce-faq"><summary>使用与隐私常见问题</summary><p>问卷回答和收藏仅保存到当前浏览器，登录后按账号区分。不会把回答发送到模型服务。</p><p>本地编辑可直接使用；云端生成需要对应服务与额度。工具数量不代表所有模型已经接通。</p><p>本机草稿不等于云端备份；清除网站数据会清除本机偏好和草稿。</p></details></div>';
  document.body.appendChild(hub);hub.onkeydown=e=>{e.stopPropagation();trap(e,hub);};$('ceHubClose').onclick=closeHub;$('ceSearch').oninput=e=>{search=e.target.value.trim();$('ceIntegration').hidden=true;renderHub();};$('ceFavoriteOnly').onclick=()=>{favoriteOnly=!favoriteOnly;renderHub();};$('ceEditPreferences').onclick=()=>{closeHub();showWizard(true);};
  const entry=document.createElement('button');entry.id='creatorHubButton';entry.className='stool';entry.textContent='创作功能中心';entry.onclick=openHub;$('studioTools').prepend(entry);
  const canvasEntry=entry.cloneNode(true);canvasEntry.id='canvasHubButton';canvasEntry.onclick=openHub;document.querySelector('#view-canvas .cv-topbar')?.appendChild(canvasEntry);
  const settings=document.createElement('div');settings.className='set-card ce-preference-card';settings.innerHTML='<h3>创作偏好</h3><p id="ceProfileSummary"></p><p>问卷可选，仅保存于本机。修改后只影响新建节点。</p><button id="ceRevisit">重新设置</button> <button id="ceClear">清除本机偏好</button> <button id="ceOpenHub">查看全部工具</button>';$('view-settings').prepend(settings);$('ceRevisit').onclick=()=>showWizard(true);$('ceOpenHub').onclick=openHub;$('ceClear').onclick=()=>{if(!confirm('清除当前身份在本机的创作偏好和工具收藏？不会删除作品。'))return;localStorage.removeItem(key());profile={};updateSummary();};
  // Entry is optional and does not replace authentication or block existing canvas use.
  $('enterStudio')?.addEventListener('click',()=>showWizard());
  bus.on('auth:changed',session=>{if(wizard&&!wizard.hidden)closeWizard();if(hub&&!hub.hidden)closeHub();scope=session?.user?.id?'user_'+String(session.user.id):'guest';read();updateSummary();if(session?.user)showWizard();});
  const session=Services.getSession();if(session?.user){scope='user_'+String(session.user.id);read();showWizard();}updateSummary();
 }
 window.ZYCreatorExperience={openHub,showWizard:()=>showWizard(true),preferences,launch,getProfile:()=>JSON.parse(JSON.stringify(profile)),catalog:()=>catalog.map(t=>Object.assign({},t))};
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
