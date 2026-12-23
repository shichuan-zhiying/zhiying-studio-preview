(function(){
 'use strict';if(parent===window)return;
 const style=document.createElement('style');style.textContent='#directorStudio footer #dsPreview,#directorStudio footer #dsImage,#directorStudio footer #dsVideo{display:inline-block!important}#directorStudio footer #dsSyncShot,#directorStudio footer #dsToMotion{display:none!important}body{visibility:hidden!important}#directorStudio{visibility:visible!important}#directorStudio{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;max-height:none!important;margin:0!important;border-radius:0!important;z-index:10!important}';document.head.append(style);
 async function snapshot(){const scene=ZYDirectorStudio.getState();const refs=[...(scene.props||[]),...(scene.frames||[]).flatMap(f=>f.props||[]),...(scene.takes||[]).flatMap(t=>[...(t.source?.props||[]),...(t.samples||[]).flatMap(f=>f.props||[])])];scene.embeddedAssets=await ZYDirectorAssets.bundle(refs);return scene;}
 function send(type,data){parent.postMessage({channel:'zy-director-v2',type,...data},'*');}
 window.addEventListener('message',async e=>{
  if(e.source!==parent||e.data?.channel!=='zy-director-v2')return;
  try{if(e.data.type==='open'){await ZYDirectorStudio.open();if(e.data.scene){await ZYDirectorAssets.restore(e.data.scene.embeddedAssets);await ZYDirectorAssets.prepare([...(e.data.scene.props||[]),...(e.data.scene.frames||[]).flatMap(f=>f.props||[]),...(e.data.scene.takes||[]).flatMap(t=>[...(t.source?.props||[]),...(t.samples||[]).flatMap(f=>f.props||[])])]);ZYDirectorStudio.replaceScene(e.data.scene);}}
  if(e.data.type==='close')ZYDirectorStudio.close();}catch(err){send('error',{message:err.message});}
 });
 Canvas.addNode=(src,prompt)=>send('preview',{src,prompt,scene:ZYDirectorStudio.getState()});
 Canvas.createDirectorWorkflow=async(kind,brief,src)=>{brief.scene=await snapshot();send('workflow',{kind,brief,src});};
 window.addEventListener('zy-director-open',()=>{const b=document.getElementById('dsClose');setTimeout(()=>{b.textContent='保存并返回画布';},0);if(b.dataset.embedClose)return;b.dataset.embedClose='true';b.addEventListener('click',async e=>{e.preventDefault();e.stopImmediatePropagation();if(ZYDirectorStudio.isBusy()){document.getElementById('dsStatus').textContent='请先暂停预演、停止录制或结束导出';return;}try{send('save',{scene:await snapshot()});ZYDirectorStudio.close();}catch(err){document.getElementById('dsStatus').textContent='保存失败：'+err.message;}},true);});
 window.addEventListener('keydown',async e=>{if(e.key==='Escape'&&!ZYDirectorStudio.isBusy())send('save',{scene:await snapshot()});});
 ZYDirectorStudio.open().then(()=>send('ready',{}));
})();
