/* Original output-only settings; the working viewport is never masked by a film guide. */
(function(g){
 'use strict';let pending=false;
 const ratios=['16:9','9:16','4:3','3:4','1:1','2:3','21:9'];
 function dimensions(ratio,shortSide=720){if(!ratios.includes(ratio))throw Error('不支持的输出比例');const [a,b]=ratio.split(':').map(Number),n=[480,720,1080].includes(+shortSide)?+shortSide:720;return{width:Math.round(n*Math.max(1,a/b)/2)*2,height:Math.round(n*Math.max(1,b/a)/2)*2};}
 function choose(ratio='16:9',previous){if(pending)return Promise.resolve(null);pending=true;return new Promise(resolve=>{
  const d=document.createElement('dialog');d.id='dsOutputDialog';d.style.cssText='background:#102130;color:#e5f2ff;border:1px solid #45657a;border-radius:14px;padding:24px;max-width:min(420px,85vw)';
  d.innerHTML='<form method="dialog"><h2>视频输出设置</h2><p>编辑区保持完整视野。输出按所选比例，以镜头中心重新取景。</p><label>画面比例 <select name="ratio" aria-label="输出画面比例">'+ratios.map(r=>'<option>'+r+'</option>').join('')+'</select></label><p><label>短边分辨率 <select name="shortSide" aria-label="输出短边分辨率"><option value="480">480 像素 · 快速预览</option><option value="720">720 像素</option><option value="1080">1080 像素</option></select></label></p><p><label>帧率 <select name="fps" aria-label="输出帧率"><option value="24">24 帧/秒</option><option value="30" selected>30 帧/秒</option><option value="60">60 帧/秒</option></select></label></p><output></output><p>人物、道具和运镜保持当前时间线；视频不包含编辑网格以外的界面控件。</p><button value="cancel">取消</button> <button value="ok">确认</button></form>';
  document.body.append(d);const r=d.querySelector('[name=ratio]'),n=d.querySelector('[name=shortSide]');r.value=ratios.includes(ratio)?ratio:'16:9';n.value=String(previous?.shortSide||720);const fps=d.querySelector('[name=fps]');fps.value=String(previous?.fps||30);
  const update=()=>{const v=dimensions(r.value,n.value);d.querySelector('output').textContent=v.width+' × '+v.height+' 像素';};r.onchange=n.onchange=update;update();
  d.addEventListener('close',()=>{const answer=d.returnValue==='ok'?{ratio:r.value,shortSide:+n.value,fps:+fps.value}:null;d.remove();pending=false;resolve(answer);},{once:true});d.showModal();
 });}
 g.ZYDirectorExport={dimensions,choose};if(typeof module!=='undefined')module.exports={dimensions};
})(typeof window!=='undefined'?window:globalThis);
