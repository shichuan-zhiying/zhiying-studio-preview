/* 独立实现的生成面板交互：画布节点使用世界坐标，屏幕手势按当前缩放换算。 */
(function(){
  'use strict';
  function attach(panel,{getLayout,setLayout,onClose,getViewport,getAnchor}){
    const host=panel.parentElement;
    let gesture=null;
    const numeric=(v,fallback)=>Number.isFinite(v)?v:fallback;
    const clamp=(v,a,b)=>Math.max(a,Math.min(Math.max(a,b),v));
    function place(){
      if(!panel.classList.contains('active'))return;
      const viewport=getViewport(),old=getLayout()||{};
      const legacyScale=old.space!=='world'&&Number.isFinite(old.x)&&Number.isFinite(old.y)?viewport.scale:1;
      const w=clamp(numeric(old.width,720)/legacyScale,320,1600),h=clamp(numeric(old.height,560)/legacyScale,200,1400);
      let l=old;
      if(old.space!=='world'){
        const anchor=getAnchor();let origin=anchor;
        if(Number.isFinite(old.x)&&Number.isFinite(old.y))origin=viewport.legacyToWorld(old.x,old.y);
        l=Object.assign({},old,{space:'world',x:origin.x,y:origin.y,width:w,height:h});setLayout(l,false);
      }
      const x=numeric(l.x,getAnchor().x),y=numeric(l.y,getAnchor().y);
      panel.classList.toggle('is-collapsed',!!l.collapsed);
      panel.style.position='absolute';panel.style.transform='none';panel.style.bottom='auto';
      panel.style.width=w+'px';panel.style.maxWidth='none';
      panel.style.maxHeight=h+'px';panel.style.height=l.collapsed?'auto':h+'px';
      panel.style.left=x+'px';panel.style.top=y+'px';
      panel.querySelector('.fd-collapse').textContent=l.collapsed?'展开':'折叠';
      panel.querySelector('.fd-collapse').setAttribute('aria-expanded',String(!l.collapsed));
      return {space:'world',x,y,width:w,height:h,collapsed:!!l.collapsed,closed:!!l.closed};
    }
    function finish(e){
      if(!gesture||e&&e.pointerId!==gesture.id)return;
      const captured=gesture.handle,id=gesture.id;gesture=null;
      panel.classList.remove('is-dragging','is-resizing');
      if(captured.hasPointerCapture?.(id))captured.releasePointerCapture(id);
      setLayout(Object.assign({},getLayout(),place()||{}));
    }
    function start(e,type,handle){
      if(gesture||e.button!==0||e.target.closest('button,input,textarea,select,a,label')&&type==='move')return;
      e.stopPropagation();e.preventDefault();
      const layout=place();if(!layout)return;
      gesture={id:e.pointerId,type,handle,startX:e.clientX,startY:e.clientY,scale:getViewport().scale,layout};
      handle.setPointerCapture(e.pointerId);
      panel.classList.add(type==='move'?'is-dragging':'is-resizing');
    }
    function move(e){
      if(!gesture||e.pointerId!==gesture.id)return;
      e.stopPropagation();e.preventDefault();
      const g=gesture,dx=(e.clientX-g.startX)/g.scale,dy=(e.clientY-g.startY)/g.scale;
      const layout=Object.assign({},getLayout(),g.layout,g.type==='move'?{x:g.layout.x+dx,y:g.layout.y+dy}:{width:g.layout.width+dx,height:g.layout.height+dy});
      // Update runtime state without writing storage on each pointer event.
      setLayout(layout,false);place();
    }
    const header=panel.querySelector('.fd-head'),draftbar=panel.querySelector('.fd-draftbar');
    for(const handle of [header,draftbar]){
      handle.addEventListener('pointerdown',e=>start(e,'move',handle));
      handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',finish);
      handle.addEventListener('pointercancel',finish);handle.addEventListener('lostpointercapture',finish);
    }
    const actions=panel.querySelector('.fd-head-actions');
    const reset=document.createElement('button');reset.type='button';reset.className='fd-reset-position';reset.textContent='复位';reset.title='恢复默认位置和大小';
    reset.onclick=()=>{const v=getViewport();setLayout({space:'world',x:v.center.x-360,y:v.center.y-280,width:720,height:560,collapsed:false,closed:false});place();};
    const collapse=document.createElement('button');collapse.type='button';collapse.className='fd-collapse';collapse.textContent='折叠';
    collapse.onclick=()=>{setLayout(Object.assign({},getLayout(),{collapsed:!getLayout()?.collapsed}));place();};
    actions.insertBefore(reset,actions.firstChild);actions.insertBefore(collapse,actions.lastChild);
    const resize=document.createElement('div');resize.className='fd-resize-handle';resize.tabIndex=0;resize.role='separator';resize.setAttribute('aria-label','调整生成对话框大小');resize.title='拖动调整大小；方向键微调，Shift 加速';
    resize.addEventListener('pointerdown',e=>start(e,'resize',resize));resize.addEventListener('pointermove',move);resize.addEventListener('pointerup',finish);resize.addEventListener('pointercancel',finish);resize.addEventListener('lostpointercapture',finish);
    resize.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();const l=place(),step=e.shiftKey?40:10;if(!l)return;setLayout(Object.assign({},l,{width:l.width+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),height:l.height+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0)}));place();};
    panel.appendChild(resize);
    header.title='拖动标题栏移动生成对话框';
    header.addEventListener('dblclick',e=>{if(!e.target.closest('button,input,select'))collapse.click();});
    panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();finish();onClose();}});
    return {place,destroy(){finish();}};
  }
  window.ZYComposerPanel={attach};
})();
