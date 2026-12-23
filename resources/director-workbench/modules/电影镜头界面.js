/* Shared film cards, local design controls and non-destructive cinematic preview. */
(function(){
 'use strict';const F=window.ZYFilmCore,cache=new WeakMap();let raf=null;
 const el=(tag,text,className)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;};
 function button(label,fn){const b=el('button',label);b.type='button';b.onclick=async()=>{try{await fn();}catch(e){window.toast?.(e.message,true);const status=document.querySelector('#caStatus');if(status)status.textContent=e.message;}};return b;}
 function stop(){if(raf)cancelAnimationFrame(raf);raf=null;ZYDirectorStudio.endFilmPreview?.();}
 async function ensureDirector(){if(ZYFocusedStudio.route()!=='previs')await ZYFocusedStudio.go('previs');}
 function play(film){stop();ZYDirectorStudio.beginFilmPreview(film);const start=performance.now();const tick=now=>{try{const t=Math.max(0,(now-start)/1000);const loop=ZYDirectorStudio.getPreviewLoop?.();if(t>=film.duration&&!loop){stop();return;}ZYDirectorStudio.seekFilmPreview(film,t);const target=document.querySelector('#dsFilmTime');if(target)target.textContent=F.sample(film,loop?t%film.duration:t).shot.name+(loop?' · 持续 ':' · ')+t.toFixed(1)+' / '+film.duration+'秒';raf=requestAnimationFrame(tick);}catch(e){stop();window.toast?.('分镜预演已恢复编辑：'+e.message,true);}};raf=requestAnimationFrame(tick);}
 function cards(host,film,{refresh=false,interactive=true}={}){
  film=F.validate(film);const signature=JSON.stringify(film)+':'+interactive;if(!refresh&&cache.get(host)===signature)return;cache.set(host,signature);host.replaceChildren();
  const header=el('div',undefined,'film-toolbar');header.append(el('strong',film.title),el('span',film.shots.length+' 个机位 · '+film.duration+' 秒 · '+film.ratio));host.append(header);
  const actions=el('div',undefined,'film-actions');
  if(interactive){actions.append(button('播放分镜预演',async()=>{await ensureDirector();play(film);}));const pause=button('暂停并恢复编辑',stop);pause.id=host.id==='dsFilmStrip'?'dsFilmStop':'caFilmStop';actions.append(pause,button('导出分镜视频',async()=>{await ensureDirector();return ZYDirectorStudio.exportCinematicVideo(film);}));}
  actions.append(button('刷新机位画面',()=>cards(host,film,{refresh:true,interactive})));header.append(actions);
  const list=el('div',undefined,'film-cards');host.append(list);
  film.shots.forEach((shot,index)=>{
   const card=el('article',undefined,'film-card'),pic=el('button',undefined,'film-shot-select');pic.type='button';pic.setAttribute('aria-label','切换机位：'+shot.name);
   const image=el('img');pic.disabled=!interactive;image.alt=shot.name+' 的白模构图';try{image.src=ZYDirectorStudio.captureFilmCard?ZYDirectorStudio.captureFilmCard(film,index):ZYDirectorStudio.captureCamera(shot.camera,film.look);}catch{image.alt='进入导演台后可刷新构图预览';}pic.append(image,el('strong',shot.name));
   pic.onclick=async()=>{try{stop();await ensureDirector();const at=film.shots.slice(0,index).reduce((n,s)=>n+s.seconds,0)+shot.seconds*.5;ZYDirectorStudio.seek(Math.min(at,ZYDirectorStudio.getState().duration));const state=ZYDirectorStudio.getState(),clip=state.takes?.find(t=>t.id===state.activeTake);ZYDirectorStudio.selectFilmCamera(clip?.type==='procedural'?ZYActionClips.cameraAt(clip,at,index,film.ratio):F.sample(film,at).camera,shot.name);document.querySelectorAll('.film-card.is-active').forEach(x=>x.classList.remove('is-active'));card.classList.add('is-active');}catch(e){window.toast?.(e.message,true);}};
   card.dataset.filmShot=index;card.append(pic,el('p',shot.camera.focal+'mm · 高 '+F.position(shot.camera)[1].toFixed(2)+'m · '+shot.seconds+'秒'),el('p',shot.story),el('p',shot.movement));
   const details=el('details'),summary=el('summary','完整镜头提示词与设计检查');details.append(summary);
   const text=el('textarea');text.value=shot.prompt;text.readOnly=true;text.rows=7;text.setAttribute('aria-label',shot.name+'提示词');details.append(text);
   details.append(button('复制提示词',()=>navigator.clipboard.writeText(shot.prompt)),button('下载提示词',()=>ZYMediaExport.download(new Blob([shot.prompt],{type:'text/plain;charset=utf-8'}),shot.name+'.txt')));
   const checks=F.audit(film)[index].checks;details.append(el('p',checks.map(c=>(c.ok?'✓ ':'待补：')+c.name).join(' · ')));card.append(details);list.append(card);
  });
  const status=el('p','提示词中的灯光、材质与景深是后续制作要求；白模预演展示机位、调度与运镜。原有动作关键帧保留，分镜预演按镜头边界切换。','film-boundary');host.append(status);
 }
 function sync(root,state){const host=root.querySelector('#dsFilmStrip');if(!host)return;root.classList.toggle('has-film',!!state.cinema);host.hidden=!state.cinema;if(state.cinema)cards(host,state.cinema);else{cache.delete(host);host.replaceChildren();}}
 function controls(host,{generate,scene}){
  const box=el('section',undefined,'film-design-controls');box.append(el('h3','电影镜头设计 · 本机可用'),el('p','选择叙事目标，生成可预览的机位和逐镜头提示词。保留当前人物、场景与原有动作时间线。'));
  const type=el('select');type.id='caFilmType';for(const p of F.presets){const o=el('option',p.name);o.value=p.id;type.append(o);}const look=el('select');look.id='caFilmLook';for(const[k,v]of Object.entries(F.looks)){const o=el('option',v.name);o.value=k;look.append(o);}const row=el('div',undefined,'film-actions');const seconds=el('input');seconds.type='number';seconds.min='1';seconds.value='20';seconds.id='caActionDuration';seconds.setAttribute('aria-label','动作预演时长（秒）');seconds.title='动作预演时长（秒），可自定义';row.append(type,look,seconds,button('生成电影分镜计划',()=>generate({type:type.value,look:look.value,duration:+seconds.value})));box.append(row,el('p','对白：建立关系 → 越肩正反打；情绪：观察 → 缓推 → 反应；空间：局部 → 拉开 → 高位关系。'));
  const resources=el('details'),title=el('summary','技能与参考资料');resources.append(title,el('p','本站内置模块为原创规则与几何算法。MOKE 的公开目录用于检索与参考；需要账户的正文、授权不明的原文与脚本不会被自动打包执行。'));
  const search=el('input');search.placeholder='搜索参考技能：camera / 表演 / lighting…';search.setAttribute('aria-label','搜索导演技能目录');const catalogStatus=el('p','读取本机参考目录…'),catalog=el('div',undefined,'film-reference-list');resources.append(search,catalogStatus,catalog);let items=[];
  function showReferences(){const query=search.value.trim().toLowerCase(),matches=items.filter(x=>(x.name+' '+x.slug+' '+x.category).toLowerCase().includes(query));catalog.replaceChildren();catalogStatus.textContent='公开目录 '+items.length+' 项；当前匹配 '+matches.length+' 项。目录索引不等于已安装技能，也不等于获得商用再发布授权。';for(const item of matches.slice(0,12)){const row=el('div',undefined,'film-reference-item'),name=el('a',item.name);name.href=item.url;name.target='_blank';name.rel='noopener noreferrer';row.append(name,el('small',item.category+' · '+item.review+' · '+(item.version||'无版本')));if(item.preset)row.append(button('选择相近的本机镜头方案',()=>{type.value=item.preset;box.scrollIntoView({block:'nearest'});}));catalog.append(row);}if(matches.length>12)catalog.append(el('p','显示前 12 项，请输入关键词缩小范围。'));}
  search.oninput=showReferences;fetch('./resources/导演技能参考目录.json').then(r=>{if(!r.ok)throw Error('目录未就绪');return r.json();}).then(v=>{items=v.items||[];showReferences();}).catch(e=>catalogStatus.textContent=e.message);
  const link=el('a','打开 MOKE 技能目录');link.href='https://www.mokeaigc.ai/skill.html';link.target='_blank';link.rel='noopener noreferrer';resources.append(link);
  const source=el('a','公开世界观与构图资料');source.href='https://github.com/MOKEAIGC/MOKEAIGC-work-V017';source.target='_blank';source.rel='noopener noreferrer';resources.append(source);
  const importLabel=el('label','导入你有权使用的技能参考文本（仅保存参考，不执行脚本）'),upload=el('input');upload.type='file';upload.accept='.md,.txt';importLabel.append(upload);const imported=el('p'),excerpt=el('textarea');excerpt.rows=5;excerpt.maxLength=200000;excerpt.setAttribute('aria-label','技能参考文本');resources.append(importLabel,imported,excerpt,button('把选中的参考摘记加入创作要求',()=>{const selected=excerpt.value.slice(excerpt.selectionStart,excerpt.selectionEnd).trim();if(!selected)throw Error('请先在参考文本中选中需要的事实或镜头要求');const prompt=document.querySelector('#caPrompt'),next=(prompt.value+'\n参考摘记：'+selected).trim();if(next.length>2000)throw Error('加入后超过 2000 字，请缩短摘记');prompt.value=next;}));
  async function showImport(value){if(!value)return;excerpt.value=value.text;imported.textContent='已保存参考：'+value.name+'。可选中片段加入创作简报；本机不会执行技能脚本，也不会自动理解其中全部规则。';}
  const licensedTitle=el('h4','开源镜头配方 · Apache-2.0 文本子集'),recipes=el('select');recipes.setAttribute('aria-label','开源镜头配方');let recipeCards=[];
  resources.append(licensedTitle,el('p','10 份相机配方来自 video-shotcraft，保留原文与归属。它们用于阅读和摘记；配方中依赖其他渲染器的效果尚未全部实现。'),recipes,button('读取所选镜头配方',async()=>{const card=recipeCards.find(c=>c.id===recipes.value);if(!card)throw Error('配方目录尚未就绪');const r=await fetch('./resources/skills/video-shotcraft-camera/'+card.path);if(!r.ok)throw Error('配方读取失败');const value={name:card.title+'（Apache-2.0）',text:await r.text(),at:Date.now(),purpose:'reference-only'};await ZYMediaStore.put('creator-skill-reference-v1',value);showImport(value);}));
  const license=el('a','查看许可与来源');license.href='./resources/skills/video-shotcraft-camera/本地使用说明.md';license.target='_blank';license.rel='noopener';resources.append(license);
  fetch('./resources/skills/video-shotcraft-camera/manifest.json').then(r=>r.json()).then(v=>{recipeCards=v.cards;for(const c of recipeCards){const o=el('option',c.title);o.value=c.id;recipes.append(o);}}).catch(()=>{recipes.append(el('option','配方未就绪'));});
  ZYMediaStore.get('creator-skill-reference-v1').then(showImport).catch(()=>{});
  upload.onchange=async()=>{try{const file=upload.files?.[0];if(!file)return;if(file.size>200000)throw Error('参考文本请控制在 200KB 以内');const value={name:file.name,text:await file.text(),at:Date.now(),purpose:'reference-only'};await ZYMediaStore.put('creator-skill-reference-v1',value);showImport(value);}catch(e){imported.textContent=e.message;}};
  box.append(resources);host.prepend(box);return{type,look};
 }
 window.ZYFilmUI={cards,sync,controls,play,stop};
})();
