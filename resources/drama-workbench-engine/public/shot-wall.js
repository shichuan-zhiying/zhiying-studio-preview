// One source of truth for preview and editing. Never issue a generation request when switching view.
(()=>{
 'use strict';
 const q=(s,p=document)=>p?.querySelector(s),all=(s,p=document)=>Array.from(p?.querySelectorAll(s)||[]);
 const el=(tag,cls,text)=>{const v=document.createElement(tag);v.className=cls;if(text)v.textContent=text;return v};
 const symbol={
  retrieve:'M12 3v12M7 10l5 5 5-5M4 16v4h16v-4',
  grid:'M3 4h7v7H3ZM14 4h7v7h-7ZM3 15h7v6H3ZM14 15h7v6h-7Z',
  list:'M3 5h3v3H3zM3 11h3v3H3zM3 17h3v3H3zM10 6h10m-10 6h10m-10 6h10',
  copy:'M8 8h12v13H8ZM4 16V4h11',
  edit:'M14 6l4 4M5 16 17 4q1-1 2 0l1 1q1 1 0 2L8 19l-5 1Z',
  play:'M8 5v14l11-7z', grow:'M3 9V4h5M3 15v5h5M16 4h5v5m0 6v5h-5',
  settings:'M3 7h6m4 0h8M3 17h9m5 0h4M9 4h4v6H9zM13 14h4v6h-4z',
  shot:'M3 6l17-3 1 4L4 10m0 0h17v11H4Zm2-4 3 3m3-4 3 3',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6'
 };
 const svg=(key,size=16)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65" aria-hidden="true"><path d="'+symbol[key]+'"/></svg>';
 const button=(key,txt,cls,fn)=>{const b=el('button',cls);b.type='button';b.innerHTML=svg(key,15);b.append(el('span','',txt));b.onclick=fn;return b};
 const get=(k,d)=>{try{return sessionStorage.getItem('sd.'+k)??d}catch{return d}};
 const keep=(k,n)=>{try{sessionStorage.setItem('sd.'+k,n)}catch{}};
 function foldSettings(bar,main,kind){
   const flags=q('.zy-subtop-params',bar);if(!flags||q('.sw-params',bar))return;
   let saved=get(kind+'-settings','0')==='1';
   const cfg=button('settings','生成设置','sw-params',()=>{saved=!saved;keep(kind+'-settings',saved?'1':'0');update()});
   const update=()=>{cfg.setAttribute('aria-expanded',String(saved));cfg.title=saved?'收起生成参数':'设置模型、质检与并发任务';flags.classList.toggle('sw-folded',!saved)};
   const primary=q(':scope > button.primary',main);
   if(primary)primary.before(cfg);else main.append(cfg);
   update();
 }
 function prepare(bar,main,gal){
   const data=typeof VID==='undefined'?null:VID;
   if(!data?.clips?.length||!P||!main||q('.sw-seg',main))return;
   const name=P.name, multi=data.clips.length>1;
   const source=()=>q('#main #vgal')===gal&&P?.name===name&&data===VID;
   let wall=(typeof VEDIT==='undefined'||VEDIT===null)&&multi&&get('video-view','grid')==='grid';
   let scroll=0, detailScroll=0;
   const sheet=el('section','sw-gallery');
   const segment=el('div','sw-seg');segment.setAttribute('role','group');segment.setAttribute('aria-label','分镜视图');
   const grid=button('grid','分镜墙','sw-mode',()=>apply(true));
   const list=button('list','镜头编辑','sw-mode',()=>apply(false));
   segment.append(grid,list);main.prepend(segment);
   const title=segment.nextElementSibling;if(title?.localName==='span'&&title.textContent.includes('视频分镜'))title.classList.add('sw-title');
   const stats=q('.zy-video-stats-pill',main);
   if(stats)stats.title=stats.textContent;
   const tip=q('.zy-video-tip-bar',gal);
   if(tip)tip.title='拖动分镜左侧的手柄可调整顺序，时间将随分组更新';
   const inputs=el('div','sw-filter');
   const filter=el('label','sw-query');
   const input=el('input','');input.type='search';input.placeholder='搜索镜头、场景或台词';input.setAttribute('aria-label',input.placeholder);
   filter.innerHTML=svg('search',15);filter.append(input);
   const badge=el('span','sw-count');
   const warnOnly=button('shot','只看需调整','sw-warnings',()=>{only=!only;paint()});
   let only=false;const warnings=data.clips.filter(c=>!!c.warn).length;
   warnOnly.hidden=!warnings;
   const style=el('div','sw-order');style.append(el('strong','',data.clips.length+' 组'),el('span','', data.groups.length+' 个分镜'));
   const total=data.clips.reduce((a,c)=>a+(c.dur||0),0);
   if(total>0)style.append(el('span','',Number(total.toFixed(3))+' 秒'));
   const size=el('label','sw-scale');size.title='分镜显示方式';
   const select=el('select','');select.setAttribute('aria-label','分镜显示方式');
   for(const [id,text] of [['source','原始画幅'],['compact','紧凑视图'],['large','大图视图']]){const option=el('option','',text);option.value=id;select.append(option)}
   select.value=get('wall-density','source');size.append(select);
   inputs.append(style,warnOnly,size,filter,badge);
   const cards=el('div','sw-grid');
   const empty=el('p','sw-empty','没有找到匹配的镜头。');
   const clear=button('list','查看全部','',()=>{input.value='';only=false;paint()});
   empty.append(clear);sheet.append(inputs,cards,empty);gal.prepend(sheet);
   const fit=()=>{cards.dataset.density=select.value;keep('wall-density',select.value)};
   select.onchange=fit;fit();
   cards.dataset.projects=String(data.clips.length);
   const dataRows=[];
   const taskUpdates=new Map();
   gal.updateShotTasks=()=>{if(source())for (const f of taskUpdates.values()) f()};
   const pendingVisits=[];
   let selected=null;
   function apply(mode,init=false){
     if(!source())return;
     if(mode&&!init&&typeof VEDIT!=='undefined'&&VEDIT!==null){window.toast?.('先保存或取消正在编辑的镜头。');return}
     if(!init)keep('video-view',mode?'grid':'list');
     if(wall)scroll=gal.scrollTop;else detailScroll=gal.scrollTop;
     wall=mode;gal.classList.toggle('sw-wall',wall);sheet.hidden=!wall;
     grid.setAttribute('aria-pressed',String(wall));list.setAttribute('aria-pressed',String(!wall));
     if(!init){gal.scrollTop=wall?scroll:detailScroll}
     if(wall&&selected&&!init){requestAnimationFrame(()=>selected.scrollIntoView({block:'nearest'}))}
   }
   function visit(id,box){
     selected=box;apply(false);
     requestAnimationFrame(()=>{if(!source())return;const clip=q('.clip[data-clip="'+id+'"]',gal);if(!clip)return;
       const jumps=q('.zy-vjump-bar',gal);const y=clip.getBoundingClientRect().top-gal.getBoundingClientRect().top+gal.scrollTop-(jumps?.offsetHeight||0)-19;
       gal.scrollTop=Math.max(0,y);clip.classList.add('sw-target');setTimeout(()=>clip.classList.remove('sw-target'),1150);
       clip.setAttribute('tabindex','-1');clip.focus({preventScroll:true})
     })
   }
   function paint(){
    const query=input.value.trim().toLowerCase();let hit=0;
    for(const item of dataRows){const yes=(!only||item.warn)&&(!query||item.search.includes(query));item.element.hidden=!yes;if(yes)hit++}
    badge.textContent=query||only?hit+' / '+dataRows.length:'';
    warnOnly.setAttribute('aria-pressed',String(only));empty.hidden=!!hit
   }
   input.oninput=paint;input.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();input.value='';paint()}};
   for(const c of data.clips){
     const clip=q('.clip[data-clip="'+c.idx+'"]',gal);
     const shots=c.shots.map(s=>data.groups[s-1]).filter(Boolean);
     const article=el('article','sw-item');
     const art=el('button','sw-picture');art.type='button';art.setAttribute('aria-label','查看第 '+c.idx+' 组');
     const no=el('span','sw-number',String(c.idx).padStart(2,'0'));
     const length=el('span','sw-run',Number(c.dur.toFixed(3))+'s');
     const visual=el('div','sw-art');
     visual.innerHTML=svg('shot',28);visual.append(el('span','','编辑分镜'));
     const label=el('span','sw-kind');
     const zoom=el('span','sw-zoom');zoom.innerHTML=svg('grow',15);
     art.append(visual,no,length,label,zoom);
     art.onclick=()=>visit(c.idx,article);
     const block=el('div','sw-text');
     const head=el('div','sw-line');
     const number=el('strong','', '第 '+c.idx+' 组');
     const time=el('span','sw-time',Number(c.start.toFixed(2))+' – '+Number(c.end.toFixed(2))+' 秒');
     const status=el('span','sw-note',shots.length+' 镜');if(c.warn){article.classList.add('sw-alert');status.textContent='需调整';status.title=c.warn}
     head.append(number,time,status);
     const line=shots.map(g=>q('.vcard[data-idx="'+g.idx+'"] .vmain pre',clip)?.textContent||g.text||'').join('　').replace(/^(?:画幅[:：]?)?(?:竖屏|竖版|横版|横屏)?\s*(?:9:16|16:9|1:1)[。 ·，,：:]*/,'').trim();
     const excerpt=el('button','sw-excerpt',line||c.intro||'打开镜头编辑查看完整提示词');
     excerpt.type='button';excerpt.onclick=()=>visit(c.idx,article);excerpt.title='打开第 '+c.idx+' 组';
     const foot=el('footer','sw-foot');
     const edit=button('edit','编辑','sw-edit',()=>visit(c.idx,article));edit.title='编辑';edit.setAttribute('aria-label','编辑');
     const copy=button('copy','复制提示词','sw-copy',()=>copyClip(c.idx,copy));
     foot.append(edit,copy);block.append(head,excerpt,foot);article.append(art,block);cards.append(article);
     dataRows.push({element:article,search:('第'+c.idx+'组 '+line+' '+(c.copyText||'')).toLowerCase(),warn:!!c.warn});
     const pv=shots.map(g=>g.preview).find(a=>a?.state==='完成'&&a.rel);
     const ref=(c.refs||[]).find(a=>a.ready&&a.rel);
     const applyMedia=(rel,video,tag,open,cacheTime,ratio)=>{
       const wh=/^(9:16|3:4|1:1|2:3|4:3|21:9|16:9)$/.test(ratio)?ratio:'16:9';
       article.dataset.portrait=['9:16','3:4','2:3'].includes(wh)?'1':'0';
       article.style.setProperty('--frame',wh.replace(':',' / '));
       const src=pFile(name,rel)+'&t='+(cacheTime||0);
       const media=el(video?'video':'img','');
       if(video){media.muted=true;media.playsInline=true;media.preload='metadata';art.onpointerleave=()=>{media.pause()};art.onpointerenter=()=>{if(!matchMedia('(prefers-reduced-motion:reduce)').matches)media.play().catch(()=>{})};zoom.innerHTML=svg('play',17)}
       else {media.alt='';media.loading='lazy'}
       media.onerror=()=>{if(media.isConnected){media.remove();label.textContent='文件不可用';visual.innerHTML=svg('shot',28);art.onclick=()=>visit(c.idx,article)}};
       const natural=()=>{
         const w=video?media.videoWidth:media.naturalWidth,h=video?media.videoHeight:media.naturalHeight;
         if(!media.isConnected||!w||!h)return;
         article.style.setProperty('--frame',w+' / '+h);article.dataset.portrait=w/h<.91?'1':'0';
       };
       media.addEventListener(video?'loadedmetadata':'load',natural,{once:true});
       media.src=src;visual.replaceChildren(media);
       label.textContent=tag;art.onclick=open;art.title=tag+'，点击查看';
     };
     if(pv||ref){const source=pv||ref;applyMedia(source.rel,false,pv?'预览图':'参考素材',()=>lightbox(source.rel,source.t||0),source.t)}
     // The wall and the detailed editor share one task table. Keep the
     // reference frame while a download is pending or interrupted.
     const key='clip:'+c.idx;
     const get=button('retrieve','取回视频','sw-fetch',null);
     get.dataset.retrieve=key;
     get.title='只查询并下载原任务，不重新生成';
     get.hidden=true;
     copy.title='复制提示词';
     copy.setAttribute('aria-label','复制提示词');
     foot.append(get);
     const originalNote=status.textContent,originalHelp=status.title;
     let shown='';
     const update=()=>{
       const task=vtask(key);
       const canGet=task?.state==='失败' && task.recoverable && task.taskId;
       const busy=task?.state==='排队中'||task?.state==='生成中';
       get.hidden=!canGet;
       if (canGet) { get.disabled=false;get.innerHTML=svg('retrieve',15);get.append(el('span','','取回视频')); }
       foot.classList.toggle('sw-can-fetch',!!canGet);
       const mark=canGet?'待取回':busy?(task.action==='downloading'?'保存中':task.action==='recovering'?'取回中':task.state):'';
       status.textContent=mark||originalNote;
       status.title=canGet ? task.error||'下载中断' : originalHelp;
       if(mark)status.dataset.task=canGet?'retry':'busy';else delete status.dataset.task;
       if(task?.state==='完成'&&!task.mock&&task.rel) {
         const stamp=task.doneAt||task.t;
         const id=task.rel+'|'+stamp;
         if(shown!==id) {
           shown=id;
           applyMedia(task.rel,true,'已保存视频',()=>{
             visit(c.idx,article);
             requestAnimationFrame(()=>{
               if(!source())return;
               const player=q('.clipvid video',clip);
               if(player) { player.scrollIntoView({block:'center'});player.focus({preventScroll:true}); }
             });
           },stamp);
         }
       }
     };
     taskUpdates.set(key,update);update();

     if(!pv)pendingVisits.push({c,article,applyMedia,clip,shots});
   }
   apply(wall,true);paint();
   if(!pendingVisits.length)return;
   api('/api/projects/'+enc(name)+'/review-frames').then(res=>{
    if(!source())return;
    const frames=res.frames||[];
    for(const entry of pendingVisits){
      const {c,applyMedia,clip,shots}=entry;
      const i=frames.findIndex(f=>f.group===c.idx);
      if(i<0)continue;
      const f=frames[i];const show=()=>window.creatorDesk?.reviewShot(frames,i,name);
      const tag=f.video?'画布片段':'画布参考';
      const saved=vtask('clip:'+c.idx);
      if(saved?.state!=='完成'||saved.mock||!saved.rel)applyMedia(f.rel,f.video,tag,show,f.t,f.ratio);
      if(shots.length!==1||shots[0]?.preview?.state==='失败')continue;
      const side=q('.vside',clip),box=q('.pvbox:not(.has)',side);if(!box||q('.spin',box))continue;
      const art=el('button','sw-side-visual');art.type='button';art.title='查看'+tag;art.onclick=show;
      const m=el(f.video?'video':'img','');m.src=pFile(name,f.rel)+'&t='+f.t;
      if(f.video){m.muted=true;m.preload='metadata'}else{m.alt='';m.loading='lazy'}
      art.append(m);box.replaceWith(art);const label=q(':scope > .small',side);if(label)label.textContent=tag;
      const create=q('button[onclick*="genPreview"]',side);if(create){create.textContent='另生成预览图…';create.classList.remove('primary')}
    }
   }).catch(()=>{});
 }
 function imageTools(main,bar,gal){
  const shelf=q('.gal-grid',gal);if(!shelf||q('.sw-image-controls',gal))return;
  const tools=el('div','sw-image-controls');
  const buttons=el('div','sw-seg');buttons.setAttribute('role','group');buttons.setAttribute('aria-label','素材视图');
  const search=el('label','sw-query');search.innerHTML=svg('search',15);const input=el('input','');input.type='search';input.placeholder='查找图片名称或编号';input.setAttribute('aria-label',input.placeholder);search.append(input);
  const grid=button('grid','网格','sw-mode',()=>setMode(false)),list=button('list','列表','sw-mode',()=>setMode(true));
  buttons.append(grid,list);tools.append(search,buttons);
  const existing=all('.gcard',shelf),size=el('span','sw-hits');tools.prepend(size);
  function setMode(shown){grid.setAttribute('aria-pressed',String(!shown));list.setAttribute('aria-pressed',String(shown));shelf.classList.toggle('sw-list',shown);keep('images-view',shown?'list':'grid')}
  setMode(get('images-view','grid')==='list');
  for(const node of existing){
   const image=q('.im img',node);if(!image)continue;
   const check=()=>{if(!image.isConnected||!image.naturalHeight)return;
    const ratio=image.naturalWidth/image.naturalHeight;
    node.dataset.portrait=ratio<.86?'1':'0'
   };
   if(image.complete)check();else image.addEventListener('load',check,{once:true})
  }
  const count=()=>{
    const term=input.value.toLowerCase().trim();let matches=0;
    for(const node of existing){
      const yes=!term||node.textContent.toLowerCase().includes(term);node.hidden=!yes;if(yes)matches++;
    }
    size.textContent=term?matches?'找到 '+matches+' 张':'没有匹配的图片':'素材 '+existing.length+' 张';
  };
  input.oninput=count;count();
  shelf.before(tools)
 }
 function refresh(){
   const top=q('#main .ed-top.zy-two-tier'),main=q('.zy-subtop-main',top),gal=q('#main .gal');
   if(!top||!main||!gal)return;
   const video=gal.id==='vgal';
   q('button[onclick*="renderChat"]',main)?.classList.add('sw-title');
   foldSettings(top,main,video?'video':'images');
   if(video)prepare(top,main,gal);
   else if(!gal.querySelector('.sw-image-controls'))imageTools(main,top,gal)
 }
 window.studioWall={refresh};
})();

