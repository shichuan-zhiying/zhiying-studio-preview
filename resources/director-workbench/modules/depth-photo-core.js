/* 智影原创：深度场视差与周期运镜。仅研究公开的通用方法，没有移植第三方实现。 */
(function(root){
 'use strict';
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 function motion(time,preset,duration){
  const a=2*Math.PI*time/Math.max(1,duration);
  if(preset==='horizontal')return {x:Math.sin(a),y:0,zoom:0};
  if(preset==='vertical')return {x:0,y:Math.sin(a)*.7,zoom:0};
  if(preset==='push')return {x:Math.sin(a)*.18,y:0,zoom:(1-Math.cos(a))*.035};
  return {x:Math.sin(a)*.8,y:Math.cos(a)*.45,zoom:0};
 }
 // A deliberately labelled approximation: brightness does not imply physical distance.
 function estimate(rgba,w,h){
  const result=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=(y*w+x)*4,lum=(rgba[i]*.299+rgba[i+1]*.587+rgba[i+2]*.114)/255;
   const center=Math.exp(-3.2*((x/w-.5)**2+(y/h-.53)**2));
   const d=Math.round(255*clamp(.15+center*.48+(y/h)*.18+lum*.12,0,1));
   result[i]=result[i+1]=result[i+2]=d;result[i+3]=255;
  }return result;
 }
 const vertex='attribute vec2 aPosition; varying vec2 vUv; void main(){vUv=aPosition*.5+.5;gl_Position=vec4(aPosition,0.,1.);}';
 const fragment=`precision highp float;
 varying vec2 vUv;
 uniform sampler2D uPhoto,uDepth;
 uniform vec2 uPointer,uFit;
 uniform float uStrength,uFocus,uZoom,uShowDepth;
 void main(){
  vec2 base=(vUv-.5)*uFit/uZoom+.5;
  vec2 ray=vec2(uPointer.x,-uPointer.y)*uStrength*.075;
  vec2 uv=base;
  for(int i=0;i<7;i++){
   float d=texture2D(uDepth,clamp(uv,.001,.999)).r;
   vec2 candidate=base+ray*(d-uFocus);
   uv=mix(uv,candidate,.65);
  }
  vec4 color=texture2D(uPhoto,clamp(uv,.001,.999));
  float depth=texture2D(uDepth,base).r;
  gl_FragColor=mix(vec4(color.rgb,1.),vec4(vec3(depth),1.),uShowDepth);
 }`;
 function renderer(canvas){
  const gl=canvas.getContext('webgl',{alpha:false,preserveDrawingBuffer:true,antialias:false});
  if(!gl)throw Error('此设备未开启 WebGL，仍可编辑和导出深度图；请在支持图形加速的浏览器中预览');
  function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
  const vs=shader(gl.VERTEX_SHADER,vertex),fs=shader(gl.FRAGMENT_SHADER,fragment),program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('深度渲染程序初始化失败');
  gl.useProgram(program);const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
  const location=gl.getAttribLocation(program,'aPosition');gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,2,gl.FLOAT,false,0,0);
  const uniforms={};['uPhoto','uDepth','uPointer','uFit','uStrength','uFocus','uZoom','uShowDepth'].forEach(k=>uniforms[k]=gl.getUniformLocation(program,k));
  const textures=[0,1].map(unit=>{const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);return t;});
  gl.uniform1i(uniforms.uPhoto,0);gl.uniform1i(uniforms.uDepth,1);
  let ratio=1,ready=false;const spatial=root.ZYSpatialPhotoCore?.renderer(canvas,gl);
  function upload(unit,source){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,textures[unit]);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);}
  return {
   sources(photo,depth){spatial?.sources(photo,depth);ratio=photo.width/photo.height;upload(0,photo);upload(1,depth);ready=true;},
   depth(source){spatial?.depth(source);upload(1,source);},
   draw(o){if(!ready)return;if(spatial&&['mesh','points'].includes(o.surface)){spatial.draw(o);return;}gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,2,gl.FLOAT,false,0,0);textures.forEach((t,unit)=>{gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t)});gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program);const aspect=canvas.width/canvas.height;gl.uniform2f(uniforms.uFit,aspect>ratio?1:aspect/ratio,aspect>ratio?ratio/aspect:1);gl.uniform2f(uniforms.uPointer,clamp(o.x,-1,1),clamp(o.y,-1,1));gl.uniform1f(uniforms.uStrength,o.strength);gl.uniform1f(uniforms.uFocus,o.focus);gl.uniform1f(uniforms.uZoom,1/(1-2*.075*o.strength*Math.max(o.focus,1-o.focus))+(o.zoom||0));gl.uniform1f(uniforms.uShowDepth,o.showDepth?1:0);gl.drawArrays(gl.TRIANGLES,0,6);},
   stats(){return spatial?.stats()||null;},
   dispose(){spatial?.dispose();textures.forEach(t=>gl.deleteTexture(t));gl.deleteBuffer(buffer);gl.deleteProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);gl.getExtension('WEBGL_lose_context')?.loseContext();}
  };
 }
 const api={clamp,motion,estimate,renderer};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ZYDepthPhotoCore=api;
})(typeof window!=='undefined'?window:globalThis);
