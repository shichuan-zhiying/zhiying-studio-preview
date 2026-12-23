/* Standalone website entry: one focused interface, shared local canvas modules. */
(function(){
 'use strict';
 const focused=document.body?.dataset.focusedStudio==='true'||new URLSearchParams(location.search).get('studio')==='1';
 if(!focused)return;
 function ready(){
   document.body.classList.add('focused-studio');
   const landing=document.getElementById('landing'),app=document.querySelector('.app'),main=document.querySelector('.main');
   landing?.classList.add('is-hidden');app?.classList.remove('app-hidden');document.getElementById('heroVideo')?.pause();
   if(!main||!window.ZYExtPages)return;
   const bar=document.createElement('header');bar.className='focused-bar';bar.innerHTML='<div class="focused-brand"><strong>镜头空间工作台</strong><small>白模预演 · 视觉样片 · 空间对照 · 修改交付</small></div><nav class="focused-nav" aria-label="镜头空间工作台导航"><button type="button" data-focus="shot">镜头交付</button><button type="button" data-focus="sequence">镜头编排</button><button type="button" data-focus="visual">视觉工作台</button><button type="button" data-focus="director">白模导演台</button></nav>';
   main.prepend(bar);
   const mark=id=>bar.querySelectorAll('[data-focus]').forEach(b=>b.classList.toggle('on',b.dataset.focus===id));
   const open=id=>{mark(id);if(id==='shot')ZYExtPages.open('shotWorkflow');else if(id==='sequence')ZYExtPages.open('shotSequence');else if(id==='visual')ZYExtPages.open('motionStudio');else if(id==='director'){mark('shot');window.ZYDirectorStudio.open().catch(e=>console.error(e));}};
   bar.querySelectorAll('[data-focus]').forEach(b=>b.onclick=()=>open(b.dataset.focus));
   window.ZYOpenVisual=id=>{mark('visual');ZYExtPages.open(id||'motionStudio');};
   open('shot');
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
})();
