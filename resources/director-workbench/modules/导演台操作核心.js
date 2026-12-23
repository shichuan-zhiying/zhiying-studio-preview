/* Original bounded editor interaction math. Camera-facing screen motion avoids floor-ray singularities. */
(function(g){
 'use strict';
 const clamp=(n,a,b)=>Math.max(a,Math.min(b,Number(n)||0));
 function settings(v={}){return{move:clamp(v.move??.35,.05,2),pan:clamp(v.pan??.7,.05,2),orbit:clamp(v.orbit??.7,.05,2),mode:['ground','vertical','turn'].includes(v.mode)?v.mode:'ground'};}
 function rate(distance,fov,height,sensitivity=1,fine=false){return clamp(2*Math.max(.1,distance)*Math.tan(clamp(fov,1,170)*Math.PI/360)/Math.max(1,height),.00001,100)*clamp(sensitivity,.05,2)*(fine?.15:1);}
 function gridMetrics(distance){const step=Math.pow(10,Math.floor(Math.log10(Math.max(.1,distance/4))));return{step,extent:400000,fade:Math.max(30,distance*12)};}
 // Reconstruct each ground sample from a screen ray. Huge triangle interpolation is unstable near the horizon.
 function grid(T){
  const uniforms={uStep:{value:1},uFade:{value:100},uEye:{value:new T.Vector3()},uBackground:{value:new T.Color('#080e17')},uInverseProjection:{value:new T.Matrix4()},uCameraWorld:{value:new T.Matrix4()},uViewProjection:{value:new T.Matrix4()}};
  const material=new T.ShaderMaterial({uniforms,transparent:false,depthWrite:true,depthTest:true,extensions:{derivatives:true,fragDepth:true},
   vertexShader:'varying vec2 ndc;void main(){ndc=position.xy;gl_Position=vec4(position.xy,0.,1.);}',
   fragmentShader:`varying vec2 ndc;uniform float uStep;uniform float uFade;uniform vec3 uEye;uniform vec3 uBackground;uniform mat4 uInverseProjection,uCameraWorld,uViewProjection;
    float gridLine(vec2 p){vec2 footprint=max(fwidth(p),vec2(.00001));vec2 q=abs(fract(p-.5)-.5)/footprint;vec2 aa=1.-smoothstep(vec2(.35),vec2(1.35),q);aa*=1.-smoothstep(vec2(.25),vec2(.8),footprint);return max(aa.x,aa.y);}
    void main(){vec4 view=uInverseProjection*vec4(ndc,0.,1.);vec3 ray=normalize(mat3(uCameraWorld)*(view.xyz/view.w));if(abs(ray.y)<.000001)discard;float t=(-.01-uEye.y)/ray.y;if(t<=0.)discard;vec3 world=uEye+ray*t;vec4 clip=uViewProjection*vec4(world,1.);float depth=clip.z/clip.w*.5+.5;if(depth<0.||depth>1.)discard;gl_FragDepthEXT=depth;
     float fine=gridLine(world.xz/uStep);float major=gridLine(world.xz/(uStep*10.));float dist=length(world.xz-uEye.xz);float fade=1.-smoothstep(uFade*.2,uFade,dist);float a=max(fine*.32,major*.62)*fade;vec3 ground=mix(uBackground,vec3(.055,.085,.11),fade*.45);gl_FragColor=vec4(mix(ground,vec3(.22,.36,.44),a),1.);}`});
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),material);mesh.frustumCulled=false;mesh.renderOrder=-2;mesh.userData.infiniteGrid=true;
  mesh.onBeforeRender=(r,s,c)=>{uniforms.uEye.value.copy(c.position);uniforms.uCameraWorld.value.copy(c.matrixWorld);uniforms.uInverseProjection.value.copy(c.projectionMatrixInverse);uniforms.uViewProjection.value.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse);};return mesh;
 }
 function filmRect(width,height,aspect){const w=Math.min(width,height*aspect),h=w/aspect;return{x:(width-w)/2,y:(height-h)/2,w,h};}
 const api={settings,rate,gridMetrics,grid,filmRect};g.ZYDirectorInteraction=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
