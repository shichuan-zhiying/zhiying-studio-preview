// Interface enhancements for the desktop host. Writer, draft and media actions remain owned by the engine.
(()=>{
 'use strict';
 const q=(s,root=document)=>root?.querySelector(s);
 const all=(s,root=document)=>Array.from(root?.querySelectorAll(s)||[]);
 const el=(tag,cls,value)=>{const a=document.createElement(tag);a.className=cls;if(value)a.textContent=value;return a};
 const paths={
more:'M5 12h.2m6.8 0h.2m6.8 0h.2',
board:'M3 5h7v6H3zM14 13h7v6h-7zM10 8h4q3 0 3 3v2M7 11v3q0 2 2 2h5',
trash:'M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6',
  expand:'M4 10V5a1 1 0 0 1 1-1h5m4 16h5a1 1 0 0 0 1-1v-5M4 4l6 6m4 4 6 6',
  shrink:'M10 4v6H4m10 10v-6h6M4 4l6 6m4 4 6 6',
  close:'m6.5 6.5 11 11m-11 0 11-11',
  search:'M19 19l-4-4M17 10.5A6.5 6.5 0 1 1 4 10.5a6.5 6.5 0 0 1 13 0',
  pencil:'M16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5L16 4Zm-2 3 3.8 3.8M13 20h8',
  up:'m6 15 6-6 6 6',
  down:'m6 9 6 6 6-6',
  play:'m8 5 11 7-11 7V5Z',
  doc:'M7 3h7l5 5v12q0 1-1 1H6q-1 0-1-1V5q0-2 2-2Zm7 0v6h5M8 13h8m-8 4h6',
  chat:'M4 6q0-3 3-3h10q3 0 3 3v9q0 3-3 3h-6l-6 3v-4q-1-1-1-3V6Zm4 3h8m-8 4h5',
  folder:'M2.5 7.5q0-3 3-3h4l2.5 3h6.5q3 0 3 3v6q0 3-3 3h-13q-3 0-3-3Z M3 10h18',
  book:'M12 6v15m0-15Q8 3 2 5v14q6-1 10 2 3-3 10-2V5q-6-2-10 1',
  arrow:'M5 12h14m-6-6 6 6-6 6',
  add:'M5 12h14m-7-7v14',
  check:'M4 12l5 5L20 6',
  copy:'M7 9q0-2 2-2h9q2 0 2 2v10q0 2-2 2H9q-2 0-2-2ZM4 16V6q0-3 3-3h9',
  model:'M12 2l1.15 5.14A6.1 6.1 0 0 0 18 12l4 1-4 .8a6 6 0 0 0-4.85 4.4L12 22l-.9-3.8A6 6 0 0 0 6 13.8L2 13l4-1a6 6 0 0 0 5.1-4.86L12 2Z',
 };
 function ico(key,size=16){
  return '<svg width="'+size+'" height="'+size+'" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>'
 }
 const action=(title,icon,cls='sd-tool')=>{
 const b=el('button',cls);b.type='button';b.title=title;b.setAttribute('aria-label',title);if(icon)b.innerHTML=ico(icon);return b};
 const symbol='<svg viewBox="0 0 64 64" width="54" height="54" aria-hidden="true"><defs><linearGradient id="ribbon-a" x2=".85" y2=".92"><stop stop-color="#ffbc7e"/><stop offset="1" stop-color="#ff5933"/></linearGradient><linearGradient id="ribbon-b" x2=".68" y2="1"><stop stop-color="#ffddb8"/><stop offset="1" stop-color="#ff9363"/></linearGradient></defs><path d="M9 18q0-5 4-6L45 6q6-1 7 4l1 5-43 8Z" fill="url(#ribbon-b)"/><path d="M10 25l45-8q3 7-1 10L29 44h21q5 0 5 4.5T50 53H16q-6 0-6-6v-3l28-19-27 5Z" fill="url(#ribbon-a)"/><path d="M11 30l27-5-11 7L11 35z" fill="#c64d32"/><path d="M30 44l7-5 15 2-2 3Z" fill="#ab402a"/><path d="M18 12l5 7M30 9l5 8M42 7l5 8" stroke="#fff4" stroke-width="4" /></svg>';
 const here=()=>typeof P!=='undefined'?P:null;
 function blank(){
  const welcome=q('.welcome[data-cd]');
  if(!welcome||welcome.dataset.design)return;
  welcome.dataset.design='1';
  const icon=q('.cd-symbol',welcome);if(icon)icon.innerHTML=symbol;
  const bottom=el('div','sd-origin');
  const manual=action('直接写剧本','pencil','sd-manual');
  manual.append('直接写剧本');manual.title='无需模型，粘贴或输入文字后保存在本机';
  manual.onclick=()=>window.openWritingDoc('story');
  bottom.append(manual);
  const writer=q('#cd-writer',welcome);
  if(writer){const sep=el('i','sd-sep');bottom.append(sep,writer)}
  const video=q('.cd-video',welcome);
  if(video)video.before(bottom);else welcome.append(bottom);
  for(const [i,btn] of all('.cd-presets button',welcome).entries()){
    const symbol=q('svg',btn);const box=el('span','sd-idea-ico');if(symbol)box.append(symbol);
    const arrow=el('i','sd-idea-arrow');arrow.innerHTML=ico('arrow',14);
    btn.prepend(box);btn.append(arrow);
    btn.addEventListener('click',()=>{all('.cd-presets button',welcome).forEach(b=>b.classList.remove('used'));btn.classList.add('used');setTimeout(()=>btn.classList.remove('used'),600)})
  }
 }
 function editTag(){
  const input=q('#rawText'),row=q('.desk-editor-label');
  if(!input||!row||row.dataset.sd)return;
  row.dataset.sd='1';
  const d=docDesk.active();
  const h=here()?.docs?.find(a=>a.key===d?.key);
  const word=el('span','sd-word');
  row.prepend(word);
  const title=q('span:nth-child(2)',row);
  if(title)title.textContent=h?.title||'正文';
  input.placeholder=({story:'粘贴剧本，或从第一个场景开始写。',storyboard:'粘贴分镜表，或插入表头后按镜头填写。',image:'填写角色、道具、场景与镜头参考图。',video:'按镜头分组，写下画面、动作、运镜与声音。',sound:'写下角色的语气、台词和音乐入点。'})[d?.key]||'在此编写正文…';
  const templates={
    story:'# '+(here()?.name||'剧本')+'\n\n## 第一场\n\n',
    storyboard:'# 分镜表\n\n| 镜号 | 时间 | 景别与运镜 | 动作与衔接 | 声音 |\n|---|---|---|---|---|\n| 01 | 0–5 秒 |  |  |  |\n',
    image:'# 图片提示词\n\n### @图片1 · 场景设定\n\n```text\n\n```\n',
    video:'# 视频提示词\n\n## 第1组（0秒到5秒）\n\n### 分镜1（0秒到5秒）\n\n',
    sound:'# 配音与音乐\n\n## 分镜 01\n\n对白：\n环境声：\n音乐：\n'
  };
  const tpl=templates[d?.key];
  const insert=action('插入提纲','add','sd-insert');insert.append('插入提纲');
  if(tpl)row.append(insert);
  insert.onclick=()=>{
    if(input.value.trim()||!tpl)return;
    input.value=tpl;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
    const at=d.key==='image'?tpl.indexOf('text\n')+5:tpl.length;
    input.setSelectionRange(at,at)
  };
  const count=()=>{word.textContent=input.value.replace(/\s/g,'').length.toLocaleString()+' 字';insert.hidden=!!input.value.trim()};
  count();input.addEventListener('input',count);window.directImport?.mount(input,row);
 }

 function docReader(){
  const base=q('#docInner'),main=q('#doc'),tools=q('.ed-top #rawBtn');
  if(!base||!main||!tools)return;
  let size=16;
  try {size=Number(localStorage.getItem('sd.read-size'))||16}catch{}
  const apply=px=>{
   size=Math.max(13,Math.min(22,px));main.style.setProperty('--reader',size+'px');
   try{localStorage.setItem('sd.read-size',String(size))}catch{}
  };
  apply(size);
  if(q('#sd-type',tools.parentElement))return;
  const menu=el('div','sd-type');menu.id='sd-type';
  const b=action('正文与字号','','sd-aa');b.textContent='Aa';
  const pop=el('div','sd-read-pop');pop.hidden=true;
  const minus=action('缩小字号'),plus=action('增大字号'),reset=action('默认字号');
  minus.textContent='−';plus.textContent='＋';reset.textContent=size+' px';
  function change(n){apply(n);reset.textContent=size+' px';minus.disabled=size<=13;plus.disabled=size>=22}
  plus.onclick=()=>change(size+1);minus.onclick=()=>change(size-1);reset.onclick=()=>change(16);change(size);
  const copy=action('复制正文','copy','sd-read-copy');copy.append('复制正文');
  copy.onclick=async()=>{const text=q('#rawText')?.value??docDesk.active()?.text;if(!text){toast('文档还是空的');return}try{await navigator.clipboard.writeText(text);toast('已复制完整正文')}catch{toast('请选中正文后按 Ctrl + C 复制')}pop.hidden=true};
  const findBtn=action('查找正文　Ctrl+F','search','sd-read-copy');findBtn.append('查找正文');findBtn.onclick=()=>{pop.hidden=true;docFind()};
  const row=el('div','sd-size-row');row.append(minus,reset,plus);
  pop.append(row,findBtn,copy);menu.append(b,pop);tools.before(menu);
  b.onclick=()=>{pop.hidden=!pop.hidden;b.setAttribute('aria-expanded',String(!pop.hidden))};
  menu.addEventListener('focusout',e=>{if(!e.relatedTarget||!menu.contains(e.relatedTarget))pop.hidden=true});
  menu.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();pop.hidden=true;b.focus()}});
 }
 function changes(box){
 const doc=box.closest('#doc');if(!doc)return;
 q('.sd-changes',doc)?.remove();
 const hits=all('.chg:not(.desk-gap)',box);
 if(!hits.length)return;
 const bar=el('div','sd-changes'),text=el('span','');
 const up=action('上一行修改','up'),down=action('下一行修改','down'),close=action('结束核对','close');
 let at=0;
 function step(delta) {
   hits[at].classList.remove('sd-chg-at');
   at=(at+delta+hits.length)%hits.length;
   const active=hits[at];
   active.classList.add('sd-chg-at');
   text.textContent='改动行　'+(at+1)+' / '+hits.length;
   active.scrollIntoView({block:'center',inline:'nearest',behavior:delta?motion():'instant'});
 }
 up.onclick=()=>step(-1);down.onclick=()=>step(1);
 up.disabled=down.disabled=hits.length<2;
 close.onclick=()=>{edPrev=null;all('.chg',box).forEach(n=>n.classList.remove('chg','sd-chg-at'));bar.remove()};
 bar.setAttribute('role','group');bar.setAttribute('aria-label','核对新增或修改的行');
 bar.append(text,up,down,close);doc.insertBefore(bar,box);
 step(0);
}
function docFind(){
  const main=q('#doc');if(!main)return;
  if(q('.sd-find input')){q('.sd-find input').select();return}
  const box=el('div','sd-find sd-find-doc'),input=el('input','');input.type='search';input.placeholder='在正文中查找';input.setAttribute('aria-label',input.placeholder);
  const count=el('span','sd-total'),up=action('上一处','up'),down=action('下一处','down'),close=action('关闭查找','close');
  box.append(input,count,up,down,close);main.append(box);
  let index=0;let hits=[];const text=q('#rawText');
  function clear(){all('.sd-doc-hit',main).forEach(n=>n.classList.remove('sd-doc-hit'))}
  function select(activate=false){
   clear();count.textContent=hits.length?(index+1)+' / '+hits.length:input.value?'无结果':'';const hit=hits[index];if(hit==null)return;
   if(text){
    text.setSelectionRange(hit,hit+input.value.length);
    const lines=text.value.slice(0,hit).split(/\r?\n/).length;
    const avg=parseFloat(getComputedStyle(text).lineHeight)||26;
    text.scrollTop=Math.max(0,(lines-1)*avg-text.clientHeight/3);
    if(activate){text.focus({preventScroll:true});text.setSelectionRange(hit,hit+input.value.length);box.remove()}
   }else{
    hit.classList.add('sd-doc-hit');hit.scrollIntoView({block:'center',inline:'nearest',behavior:motion()})
   }
  }
  input.oninput=()=>{
    const v=input.value.toLowerCase();hits=[];index=0;
    if(v&&text){const raw=text.value.toLowerCase();let pos=raw.indexOf(v);while(pos>=0&&hits.length<10000){hits.push(pos);pos=raw.indexOf(v,pos+v.length)}}
    else if(v)hits=all('.ln:not(.desk-gap),td,th',main).filter(n=>!n.querySelector('.ln')&&n.textContent.toLowerCase().includes(v));
    select()
  };
  up.onclick=()=>{if(hits.length){index=(index-1+hits.length)%hits.length;select()}};
  down.onclick=()=>{if(hits.length){index=(index+1)%hits.length;select()}};
  close.onclick=()=>{clear();box.remove();text?.focus({preventScroll:true})};
  input.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close.click()}if(e.key==='Enter'){e.preventDefault();if(text&&!e.shiftKey)select(true);else (e.shiftKey?up:down).click()}};
  input.focus()
 }
 function documents(){
  const ref=q('#refBar .refbtn span:last-child');
  if(ref&&ref.textContent.includes('添加参考文件夹')){ref.textContent='参考文件夹';ref.insertAdjacentHTML('beforeend',ico('down',13));ref.closest('button').title='添加参考文件夹'}
  for(const row of all('#side .docrow[data-file]')){
   if(row.dataset.sd)continue;row.dataset.sd='1';
   row.title=(row.classList.contains('none')?'手动编写':'打开')+'文档';
   row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();row.click()}};
   const status=q('.st',row);
   if(row.classList.contains('none')&&status){status.textContent='编写';status.insertAdjacentHTML('afterbegin',ico('add',12))}
   if(status?.textContent==='已生成'){status.textContent='已保存';status.insertAdjacentHTML('afterbegin',ico('check',12))}
  }
  const doc=q('#side .zy-doc-list:has(.docrow[data-file])');
  if(doc&&!doc.dataset.sd){
    doc.dataset.sd='1';
    const track=el('div','sd-tracker');const rows=all('.docrow[data-file]',doc);
    track.setAttribute('aria-label','创作文档进度');
    for(const r of rows){const t=el('i',r.classList.contains('none')?'':'done');track.append(t)}
    doc.before(track)
  }
  for(const tab of all('.ed-top .tabs button[data-empty=true]')){tab.title='直接编写'+tab.textContent.trim()}
  editTag();docReader();
 }
 function composer(){
   const card=q('#composer .zy-composer-card');
   if(!card||card.dataset.sd)return;
   card.dataset.sd='1';
   const box=q('#composer'),input=q('#input',box);
   const grow=action('展开输入区','expand','sd-grow');
   grow.onclick=()=>{
      const big=box.classList.toggle('sd-large');
      grow.innerHTML=ico(big?'shrink':'expand');
      grow.title=big?'收起输入区　Esc':'展开输入区';
      grow.setAttribute('aria-label',grow.title);
      grow.setAttribute('aria-expanded',String(big));
      input?.focus({preventScroll:true})
   };
   card.append(grow);
   const model=q('.zy-model-pill',box);
   if(model){model.title='选择写作模型';model.setAttribute('aria-label','选择写作模型')}
   const refs=q('#refBar .refbtn span:last-child',box);
   if(refs&&refs.textContent.includes('添加参考文件夹')){refs.textContent='参考文件夹';refs.insertAdjacentHTML('beforeend',ico('down',13))}
   const send=q('#sendBtn',box);if(send)send.innerHTML=ico('up',18).replace('m6 15 6-6 6 6','M12 20V4M5 11l7-7 7 7');
   input?.addEventListener('input',()=>{if(!input.value&&box.classList.contains('sd-large')&&send?.disabled)grow.click()});
   q('.cd-foot span:last-child',box)?.setAttribute('title','按 Enter 发送，按 Shift+Enter 在消息中换行');
 }
 
function projectMenu(b,list){
 if(window.parent===window)return;
 const row=b.closest('.prow'), proj=window._projects?.[Number(row?.dataset.i)];
 if(!row||!proj?.name)return;
 const name=proj.name;
 const post=(action)=>window.parent.postMessage({channel:'zy-workbench-bridge',type:'manage-project',projectName:name,action},'*');
 const more=action('项目操作','more','sd-project-more');
 more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');
 const show=(x,y)=>{
   if(more.getAttribute('aria-expanded')==='true'){q('#sd-proj-pop')?.hidePopover();return}
   const previous=q('#sd-proj-pop');if(previous){previous.hidePopover();previous.remove()}
   const pop=el('div','sd-project-menu');pop.id='sd-proj-pop';pop.popover='auto';
   pop.setAttribute('role','menu');pop.setAttribute('aria-label',name+' 的操作');
   const acts=[
    ['以此新建下一集','book',()=>void window.sequelFlow(name)],
    ['打开画布','board',()=>window.parent.postMessage({channel:'zy-workbench-bridge',type:'open-canvas',projectName:name,sync:false},'*')],
    ['复制项目','copy',()=>post('duplicate')],['重命名','pencil',()=>post('rename')],
    ['移入回收站','trash',()=>post('trash')]
   ];
   for(const [title,id,run] of acts){
    const item=action(title,id,'sd-menu-item');item.append(title);item.setAttribute('role','menuitem');
    item.onclick=()=>{pop.hidePopover();run()};pop.append(item);
   }
   const rect=more.getBoundingClientRect();
   document.body.append(pop);pop.showPopover();more.setAttribute('aria-expanded','true');
   pop.style.left=Math.max(7,Math.min(x??(rect.right-14),window.innerWidth-pop.offsetWidth-7))+'px';
   pop.style.top=Math.max(7,Math.min(y??(rect.bottom+5),window.innerHeight-pop.offsetHeight-7))+'px';
   pop.addEventListener('toggle',e=>{if(e.newState==='closed'){
     more.setAttribute('aria-expanded','false');pop.remove()
   }});
   const items=all('button',pop);
   pop.onkeydown=e=>{
    if(e.key==='Escape'){e.stopPropagation();e.preventDefault();pop.hidePopover();more.focus();return}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
     e.preventDefault();items[(items.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:items.length-1))%items.length]?.focus()
    }
    if(e.key==='Tab')pop.hidePopover();
   };
   items[0].focus({preventScroll:true});
 };
 more.onclick=()=>show();
 row.oncontextmenu=e=>{e.preventDefault();show(e.clientX,e.clientY)};
 b.ondblclick=e=>{e.preventDefault();post('rename')};
 row.append(more);
}
function outline(){
   const parent=q('aside.left'),list=q('#projList'),chat=q('#chat');
   if(!parent||!list)return;
   for(const b of all('.prow .proj',list)){
    if(b.dataset.sd)continue;b.dataset.sd='1';
    const dot=el('i','sd-proj-id');dot.innerHTML=ico('chat',15);b.prepend(dot);projectMenu(b,list);
   }
   const prior=q('#sd-outline',parent);
   const messages=all('.msg.user',chat);
   if(!chat||messages.length<2){prior?.remove();return}
   const key=(here()?.name||'')+':'+messages.length;
   if(prior?.dataset.key===key&&chat.dataset.outline===key)return;
   prior?.remove();
   const block=el('details','sd-outline');block.id='sd-outline';block.dataset.key=key;chat.dataset.outline=key;
   block.open=true;
   const sum=el('summary','', '对话大纲');sum.insertAdjacentHTML('beforeend',ico('down',14));block.append(sum);
   const area=el('div','sd-topics');
   for(const [i,m] of messages.entries()){
    const text=(q('.bubble',m)?.textContent||m.textContent||'').trim().replace(/\s+/g,' ').slice(0,90)||'参考素材';
    const b=el('button','sd-topic',text);b.title=text;b.type='button';
    b.onclick=()=>{
     m.scrollIntoView({block:'center',behavior:motion()});
     all('.sd-active',area).forEach(a=>a.classList.remove('sd-active'));b.classList.add('sd-active');
     m.classList.add('sd-hit');setTimeout(()=>m.classList.remove('sd-hit'),900)
    };
    area.append(b)
   }
   block.append(area);list.after(block);
 }
 function motion(){return matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'}
 function chats(){
  const root=q('#chatInner');if(!root)return;
  for(const a of all('.msg',root)){
   if(a.dataset.sd)continue;a.dataset.sd='1';
   if(a.classList.contains('assistant')){
    const heading=el('div','sd-writer-head');
    const sign=el('span','sd-sign');sign.innerHTML=ico('model',14);sign.setAttribute('aria-hidden','true');
    heading.append(sign,el('strong','', '创作助手'));a.prepend(heading);
   }
   if(a.classList.contains('user')){
    const repeat=action('放回输入框修改','pencil','sd-reuse');
    repeat.onclick=()=>{
      const box=q('#input'),text=q('.bubble',a)?.innerText?.trim();if(!box||!text)return;
      box.value=box.value.trim()?box.value+'\n'+text:text;
      box.dispatchEvent(new Event('input',{bubbles:true}));box.focus();box.setSelectionRange(box.value.length,box.value.length);
    };
    a.prepend(repeat);
   }
  }
 }
 function find(){
   const root=q('#chat');if(!root)return;
   const old=q('.sd-find');if(old){q('input',old)?.select();return}
   const pop=el('div','sd-find');
   const input=el('input','');input.type='search';input.placeholder='在对话中查找';input.setAttribute('aria-label','在对话中查找');
   const count=el('span','sd-total'),up=action('上一条','up'),down=action('下一条','down'),close=action('关闭查找','close');
   pop.append(input,count,up,down,close);root.after(pop);
   let hits=[],index=0;
   const clear=()=>{for(const el of all('.sd-found',root))el.classList.remove('sd-found')};
   function show(){clear();count.textContent=hits.length?(index+1)+'/'+hits.length:input.value?'无结果':'';
    const m=hits[index];if(!m)return;
    m.classList.add('sd-found');m.scrollIntoView({block:'center',behavior:motion()})
   }
   input.oninput=()=>{
    const t=input.value.trim().toLowerCase();
    hits=t?all('.msg .bubble',root).filter(m=>m.textContent.toLowerCase().includes(t)):[];index=0;show()
   };
   up.onclick=()=>{if(hits.length){index=(index-1+hits.length)%hits.length;show()}};
   down.onclick=()=>{if(hits.length){index=(index+1)%hits.length;show()}};
   close.onclick=()=>{clear();pop.remove();q('#input')?.focus({preventScroll:true})};
   input.onkeydown=e=>{if(e.isComposing)return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close.click()}else if(e.key==='Enter'){e.preventDefault();(e.shiftKey?up:down).click()}};
   input.focus()
 }
 function resize(){
   const root=document.documentElement,app=q('.app');
   if(!app||!innerWidth)return;
   const width=innerWidth;
   const narrow=width<1040,compact=width<825;
   const wantsLeft=app.dataset.sdLeft;
   const wantsRight=app.dataset.sdRight;
   const left=narrow&&wantsLeft!=='1', right=compact&&wantsRight!=='1';
   root.classList.toggle('sd-compact-left',left);root.classList.toggle('sd-compact-right',right);
   root.classList.toggle('sd-hide-other',narrow&&wantsLeft==='1');
   root.classList.toggle('sd-small',compact);
   if(width>=1040){delete app.dataset.sdRight;delete app.dataset.sdLeft}
 }
 function refresh(){
   blank();documents();composer();outline();chats();resize();window.studioWall?.refresh();
   const header=q('.zy-panel-header');
   if(header&&!header.dataset.sd){header.dataset.sd='1';const search=action('在对话中查找　Ctrl+F','search','sd-find-button');search.onclick=find;header.append(search)}
   document.documentElement.classList.toggle('sd-chat',!!q('#chat'))
 }
 document.addEventListener('keydown',e=>{
   if(e.isComposing||e.defaultPrevented||q('dialog[open]'))return;
   if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='f'){
    if(q('#doc')){e.preventDefault();docFind();return}
    const search=q('.sw-gallery:not([hidden]) .sw-query input,.sw-image-controls .sw-query input');if(search){e.preventDefault();search.select();return}
   }
   if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='f'&&q('#chat')){e.preventDefault();find();return}
   if(e.key==='Escape'&&q('#composer.sd-large')&&!q('#cd-popup')){e.preventDefault();q('.sd-grow')?.click()}
 });
 window.addEventListener('resize',resize);
 window.studioDesk={refresh,resize,find,changes,showPane:(dir,show)=>{
   const app=q('.app');if(!app)return;
   if(dir==='left')app.dataset.sdLeft=show?'1':'0';
   else {app.dataset.sdRight=show?'1':'0';if(show)app.dataset.sdLeft='0'}
   resize();
 }};
})();

