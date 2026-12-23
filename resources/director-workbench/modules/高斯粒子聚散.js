/* Original reversible GPU displacement. Sorting remains in source space: experimental for large overlaps. */
(function(g){
 'use strict';
 function install(s){
  const box=document.createElement('details');box.innerHTML='<summary>粒子聚散 · 视频参考效果</summary><label>效果<select id="gsFxMode"><option value="none">关闭</option><option value="scatter">旋涡散开</option><option value="assemble">粒子聚合</option></select></label><label>进度<input id="gsFxProgress" type="range" min="0" max="1" step=".01" value="0"></label><label><input id="gsFxAuto" type="checkbox">循环演示聚散</label><p>对高斯中心施加可逆旋涡位移；导出视频包含效果。重叠较大时可能有透明排序瑕疵。原始 PLY 保留，下载原场景不含动态效果。</p>';
  s.host.querySelector('aside').prepend(box);const $=id=>box.querySelector('#'+id);s.fx={mode:'none',progress:0,auto:false};
  for(const [id,key]of [['gsFxMode','mode'],['gsFxProgress','progress'],['gsFxAuto','auto']])$(id).oninput=()=>{s.fx[key]=key==='mode'?$(id).value:key==='auto'?$(id).checked:+$(id).value;};
 }
 function update(s,t){
  const material=s.viewer?.getSplatMesh()?.material;if(!material)return;
  if(!material.uniforms.zyScatter){
   const anchor='vec3 splatCenter = uintBitsToFloat(uvec3(sampledCenterColor.gba));';
   if(!material.vertexShader.includes(anchor))return;
   material.uniforms.zyScatter={value:0};material.uniforms.zyRadius={value:1};material.uniforms.zyCenter={value:new s.T.Vector3()};
   material.vertexShader='uniform float zyScatter;\nuniform float zyRadius;\nuniform vec3 zyCenter;\n'+material.vertexShader.replace(anchor,anchor+`
    vec3 zyP=splatCenter-zyCenter;
    float zyHash=fract(sin(dot(zyP,vec3(12.9898,78.233,37.719)))*43758.5453);
    float zyAngle=zyScatter*(2.5+zyHash*2.0);
    zyP.xz=mat2(cos(zyAngle),-sin(zyAngle),sin(zyAngle),cos(zyAngle))*zyP.xz;
    splatCenter=zyCenter+zyP*(1.0+zyScatter*1.5)+zyScatter*zyRadius*vec3(sin(zyHash*31.0)*.35,zyHash*.9,cos(zyHash*23.0)*.35);
   `);material.needsUpdate=true;
  }
  const f=s.fx||{},progress=f.auto?.5-.5*Math.cos(t*2*Math.PI/s.duration):f.progress||0;
  material.uniforms.zyScatter.value=f.mode==='none'?0:f.mode==='assemble'?1-progress:progress;
  material.uniforms.zyRadius.value=s.data?.radius||1;material.uniforms.zyCenter.value.set(...(s.data?.center||[0,0,0]));
 }
 g.ZYGaussianParticles={install,update};
})(window);
