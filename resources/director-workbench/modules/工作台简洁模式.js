(function(){
 'use strict';
 function director(){const root=document.getElementById('directorStudio');if(!root||root.querySelector('#dsSimpleMode'))return;
  const top=root.querySelector('.ds-top'),more=document.createElement('details');more.className='studio-more';more.innerHTML='<summary>更多工具</summary><div></div>';top.append(more);
  const keep=new Set(['dsClose','dsQuickPreview','dsGuideToggle']);
  for(const b of [...top.querySelectorAll(':scope > button')])if(!keep.has(b.id))more.firstElementChild.nextElementSibling.append(b);
  const people=root.querySelector('[data-panel=people]'),continuous=root.querySelector('#dsContinuous');if(continuous)people.prepend(continuous);
  const boneTitle=[...people.querySelectorAll('h4')].find(e=>e.textContent==='骨骼编辑');
  if(boneTitle){const details=document.createElement('details');details.id='dsBoneFold';details.innerHTML='<summary>骨骼编辑与姿势</summary>';boneTitle.before(details);let next=boneTitle;while(next&&next.id!=='dsDuplicate'){const following=next.nextElementSibling;details.append(next);next=following;}}
  const b=document.createElement('button');b.id='dsSimpleMode';top.insertBefore(b,more);
  function set(simple){root.classList.toggle('studio-simple',simple);b.textContent=simple?'显示全部工具':'简洁界面';b.setAttribute('aria-pressed',String(simple));for(const e of root.querySelectorAll('.di-controls,#dsContinuous,#dsActionPanel,#dsBoneFold'))e.open=!simple;localStorage.setItem('zy-studio-simple',String(simple));window.dispatchEvent(new Event('resize'));}
  b.onclick=()=>set(!root.classList.contains('studio-simple'));set(localStorage.getItem('zy-studio-simple')!=='false');
  const observer=new MutationObserver(()=>{for(const v of [...top.children])if(v.tagName==='BUTTON'&&!keep.has(v.id)&&v!==b)more.lastElementChild.append(v);});observer.observe(top,{childList:true});
 }
 window.addEventListener('zy-director-open',director);
})();
