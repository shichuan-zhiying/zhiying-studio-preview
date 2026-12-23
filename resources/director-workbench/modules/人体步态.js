/* Original deterministic two-bone gait. World units: metres, Y up, actor forward +Z.
   A preview aid, not a biomechanics or dynamics simulator. */
(function(g){
 'use strict';
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),TAU=Math.PI*2,fract=x=>x-Math.floor(x),smooth=x=>x*x*(3-2*x);
 function normalize(v){
  if(!v)return null;if(!['walk','run','none'].includes(v.mode))throw Error('行动模式无效');
  const check=(k,d,a,b)=>{const n=v[k]??d;if(typeof n!=='number'||!Number.isFinite(n)||n<a||n>b)throw Error('行动参数无效：'+k);return n;};
  return {mode:v.mode,speed:check('speed',v.mode==='run'?3.2:1.2,.1,8),stride:check('stride',v.mode==='run'?2.1:1.15,.3,3),phase:check('phase',0,0,1)};
 }
 function active(a){return a.motion?.mode!=='none'&&!!(a.motion||['行走','跑步'].includes(a.pose));}
 function leg(z,ankleY,hipY){const l=.4,y=ankleY-hipY,d=clamp(Math.hypot(y,z),.04,.79999),k=Math.acos(clamp((d*d-2*l*l)/(2*l*l),-1,1)),h=Math.atan2(-z,-y)-Math.atan2(Math.sin(k),1+Math.cos(k));return{hip:h,knee:k,ankle:-h-k};}
 function sample(a,time,{distance,speed}={}){
  const cfg=normalize(a.motion||{mode:a.pose==='跑步'?'run':'walk'}),running=cfg.mode==='run';
  if(cfg.mode==='none')return null;const scale=clamp(a.height||1,.5,1.5),v=Number.isFinite(speed)?Math.max(0,speed):cfg.speed;
  const duty=running?.38:.62,stride=Math.min(clamp(cfg.stride*scale,.2,3.5),(running?.78:.58)*scale/duty),cycle=(Number.isFinite(distance)?distance:Math.max(0,time)*cfg.speed)/stride+cfg.phase,phase=fract(cycle);
  const fade=Number.isFinite(speed)?smooth(clamp(v/.35,0,1)):1,span=stride*duty/(2*scale),feet={};
  // During stance local foot travels backwards exactly as the root moves forwards.
  for(const [side,offset] of [['L',0],['R',.5]]){const p=fract(phase+offset),stance=p<duty,u=stance?p/duty:(p-duty)/(1-duty);feet[side]={phase:p,stance,z:fade*(stance?span*(1-2*u):(-span*(2*u*u*u-3*u*u+1)+span*(-2*u*u*u+3*u*u)-2*span*(1-duty)/duty*(2*u*u*u-3*u*u+u))),y:.09+(stance?0:(running?.22:.12)*Math.sin(Math.PI*u)**2)*fade};}
  const flight=!feet.L.stance&&!feet.R.stance,root=.92+((running?.77:.855)-.92)*fade+(running?.06:.018)*(1-Math.cos(phase*4*Math.PI))*.5*fade;
  const joints={'root:x':0,'root:y':0,'root:z':0,'spine:x':(running?.16:.04)*fade,'spine:y':-Math.sin(phase*TAU)*(running?.055:.025)*fade,'spine:z':Math.cos(phase*TAU)*.012*fade,'neck:x':-(running?.08:.025)*fade,'neck:y':Math.sin(phase*TAU)*(running?.035:.018)*fade,'head:z':-Math.cos(phase*TAU)*.008*fade};
  for(const side of ['L','R']){const foot=feet[side],ik=leg(foot.z,foot.y,root-.045),swing=Math.cos((phase+(side==='L'?0:.5))*TAU);joints['hip'+side+':x']=ik.hip;joints['hip'+side+':y']=0;joints['hip'+side+':z']=0;joints['knee'+side+':x']=ik.knee;joints['ankle'+side+':x']=ik.ankle;joints['shoulder'+side+':x']=swing*(running?.65:.32)*fade;joints['shoulder'+side+':z']=(side==='L'?-.08:.08);joints['elbow'+side+':x']=running?-1.30+.12*swing:-.24-.09*(1-swing)*fade;joints['wrist'+side+':x']=.055*Math.sin((phase+(side==='L'?0:.5))*TAU-.3)*fade;for(let finger=0;finger<5;finger++)for(let segment=0;segment<3;segment++)joints['finger'+side+finger+'_'+segment+':x']=-(running?.42:.18)*[.65,1,.8][segment]*fade;}
  return {joints,rootY:root,phase,feet,flight,speed:v,mode:cfg.mode};
 }
 /* 连续模式的弧长只依赖关键帧，不依赖播放时间：按 frames 引用缓存
    每段的 32 步积分结果，每帧只重算「当前所在区间」，从 O(帧数×32) 降到 O(32)。
    数值与原实现逐区间累加完全一致（步态相位不会漂移）。 */
 const travelCache=new WeakMap();
 function pathData(state,id){
  const frames=state.frames||[];let byId=travelCache.get(frames);
  if(!byId){byId=new Map();travelCache.set(frames,byId);}
  let d=byId.get(id);
  if(!d||d.length!==frames.length){d={keys:frames.filter(f=>f.actors?.some(a=>a.id===id)).sort((a,b)=>a.t-b.t),length:frames.length,segments:null,point:null,get:null};byId.set(id,d);}
  return d;
 }
 function travel(state,id,t){
  const data=pathData(state,id),keys=data.keys;let distance=0,speed=0;
  if(state.motionEasing==='continuous'&&keys.length>1){const M=g.ZYDirectorMotion||(typeof require==='function'?require('./director-motion.js'):null);if(M){
    if(!data.segments){
      const get=k=>f=>f.actors.find(a=>a.id===id)[k],point=(i,time)=>[M.continuous(keys,i,time,get('x')),M.continuous(keys,i,time,get('z'))],segments=[];
      for(let i=0;i<keys.length-1;i++){const a=keys[i],b=keys[i+1];if(!(b.t>a.t)){segments.push(null);continue;}let old=point(i,a.t),len=0;for(let n=1;n<=32;n++){const p=point(i,a.t+(b.t-a.t)*n/32);len+=Math.hypot(p[0]-old[0],p[1]-old[1]);old=p;}segments.push(len);}
      data.get=get;data.point=point;data.segments=segments;
    }
    const point=data.point,get=data.get;
    for(let i=0;i<keys.length-1;i++){const a=keys[i],b=keys[i+1];if(!(b.t>a.t))continue;const end=clamp(t,a.t,b.t),seg=data.segments[i];
      if(t>=a.t&&t<b.t){const e=.0001,lo=Math.max(a.t,t-e),hi=Math.min(b.t,t+e),p=point(i,lo),q=point(i,hi);speed=Math.hypot(q[0]-p[0],q[1]-p[1])/Math.max(hi-lo,1e-8);}
      if(end<=a.t)continue;if(end>=b.t){distance+=seg;continue;}
      let old=point(i,a.t);for(let n=1;n<=32;n++){const p=point(i,a.t+(end-a.t)*n/32);distance+=Math.hypot(p[0]-old[0],p[1]-old[1]);old=p;}}
    return{distance,speed,hasPath:keys.some(f=>{const a=get('x')(f),z=get('z')(f);return Math.hypot(a-get('x')(keys[0]),z-get('z')(keys[0]))>.001;})};
  }}
  for(let i=1;i<keys.length;i++){const a=keys[i-1],b=keys[i],x=a.actors.find(v=>v.id===id),y=b.actors.find(v=>v.id===id),span=b.t-a.t;if(span<=0)continue;const len=Math.hypot(y.x-x.x,y.z-x.z),u=clamp((t-a.t)/span,0,1),sm=state.motionEasing==='smooth',f=sm?smooth(u):u;distance+=len*f;if(t>=a.t&&t<b.t)speed=len/span*(sm?6*u*(1-u):1);}
  return {distance,speed,hasPath:keys.length>1&&keys.some((f,i)=>i&&Math.hypot(f.actors.find(a=>a.id===id).x-keys[0].actors.find(a=>a.id===id).x,f.actors.find(a=>a.id===id).z-keys[0].actors.find(a=>a.id===id).z)>.001)};
 }
 function pose(a,time,state){if(!active(a)||state?.activeTake)return null;const path=travel(state||{},a.id,time);return sample(a,time,path.hasPath?path:{});}
 const api={normalize,active,sample,pose,travel,leg};g.ZYHumanMotion=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
