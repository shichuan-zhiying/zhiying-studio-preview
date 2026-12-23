/* Deterministic, editable blocking. Metres, Y-up, actor forward +Z. */
(function(g){
 'use strict';
 const H=g.ZYHumanMotion||(typeof require==='function'?require('./人体步态.js'):null);
 const copy=x=>JSON.parse(JSON.stringify(x));
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const ease=u=>u*u*u*(10+u*(-15+6*u));
 const derivative=u=>30*u*u*(1-u)*(1-u);
 const angle=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
 function plan(actor,points,options={}){
  if(!actor||![actor.x,actor.z,actor.yaw||0].every(Number.isFinite))throw Error('请选择有效人物');
  if(!Array.isArray(points)||!points.length||points.length>12)throw Error('请设置 1–12 个目的地');
  const mode=options.mode==='run'?'run':'walk',speed=Number(options.speed??(mode==='run'?2.6:1.1));
  if(!Number.isFinite(speed)||speed<.2||speed>5)throw Error('速度应在 0.2–5 米/秒之间');
  let x=actor.x,z=actor.z,yaw=actor.yaw||0,t=0;const segments=[];
  for(const p of points){
   if(!p||![p.x,p.z].every(n=>Number.isFinite(n)&&Math.abs(n)<=9999))throw Error('目的地坐标无效');
   const distance=Math.hypot(p.x-x,p.z-z);if(distance<.025)continue;
   const heading=yaw+angle(yaw,Math.atan2(p.x-x,p.z-z));
   const turn=Math.abs(heading-yaw)>.02?Math.max(.25,Math.abs(heading-yaw)/1.8):0;
   if(turn){segments.push({kind:'turn',start:t,duration:turn,x,z,yaw,toYaw:heading});t+=turn;}
   const duration=Math.max(.8,1.875*distance/speed);
   segments.push({kind:'move',start:t,duration,x,z,toX:p.x,toZ:p.z,yaw:heading,distance});
   t+=duration+.2; x=p.x;z=p.z;yaw=heading;
  }
  if(!segments.length)throw Error('目的地距离人物太近');
  if(t>.0+38)throw Error('路径过长，请缩短路线或分段制作（每段最长 38 秒）');
  return {mode,speed,segments,duration:t+.25,end:{x,z,yaw}};
 }
 function at(route,actor,time){
  const t=clamp(time,0,route.duration);let x=actor.x,z=actor.z,yaw=actor.yaw||0,distance=0,speed=0,turning=false,turnPhase=0;
  for(const s of route.segments){
   if(t<s.start)break;
   const u=clamp((t-s.start)/s.duration,0,1),f=ease(u);
   if(s.kind==='turn'){x=s.x;z=s.z;yaw=s.yaw+(s.toYaw-s.yaw)*f;turning=u>0&&u<1;turnPhase=u;}
   else{x=s.x+(s.toX-s.x)*f;z=s.z+(s.toZ-s.z)*f;yaw=s.yaw;distance+=s.distance*f;speed=u<1?s.distance/s.duration*derivative(u):0;turning=false;}
  }
  const cfg={...actor,motion:{mode:route.mode,speed:route.speed,stride:route.mode==='run'?1.7:1.0,phase:0}};
  const gait=H.sample(cfg,t,{distance,speed});
  // A small alternating knee lift cues a deliberate turn rather than a rigid slide.
  if(turning){const w=Math.sin(Math.PI*turnPhase)**2;gait.joints['spine:y']=-.05*w;
   for(const [side,p] of [['L',0],['R',Math.PI]]){const lift=Math.max(0,Math.sin(turnPhase*Math.PI*4+p))*.025*w;const ik=H.leg(0,.09+lift,gait.rootY-.045);gait.joints['hip'+side+':x']=ik.hip;gait.joints['knee'+side+':x']=ik.knee;gait.joints['ankle'+side+':x']=ik.ankle;}}
  return {...copy(actor),x,z,yaw,pose:'站立',joints:gait.joints,rootY:gait.rootY,lift:0,contactMotion:true,motion:{mode:'none',speed:1,stride:1,phase:0}};
 }
 function bake(scene,actorId,points,options={}){
  const actor=scene.actors.find(a=>a.id===actorId),route=plan(actor,points,options),fps=30,samples=[];
  const obstacles=options.obstacles||[],radius=.22*(actor.height||1);
  // Expanded AABBs conservatively reject a crossing. Door openings and complex meshes
  // need a dedicated navigation representation; do not silently walk through them.
  for(const s of route.segments.filter(s=>s.kind==='move'))for(const b of obstacles){
   let lo=0,hi=1;for(const axis of ['x','z']){const delta=s[axis==='x'?'toX':'toZ']-s[axis],min=b.min[axis]-radius,max=b.max[axis]+radius;
    if(Math.abs(delta)<1e-9){if(s[axis]<min||s[axis]>max){lo=2;break;}}
    else{const a=(min-s[axis])/delta,c=(max-s[axis])/delta;lo=Math.max(lo,Math.min(a,c));hi=Math.min(hi,Math.max(a,c));}}
   if(lo<=hi&&hi>=0&&lo<=1)throw Error('路线经过障碍，请添加绕行目的地或调整布景');
  }
  const n=Math.ceil(route.duration*fps);
  for(let i=0;i<=n;i++){const t=Math.min(route.duration,i/fps);samples.push({...copy(scene.camera),t,actors:scene.actors.map(a=>a.id===actorId?at(route,actor,t):copy(a)),props:copy(scene.props),...(scene.crowd?{crowd:copy(scene.crowd)}:{})});}
  return {id:options.id||(g.crypto?.randomUUID?.()||'route_'+Date.now()),name:options.name||'路径走位 · 起步/转向/停稳',duration:route.duration,samples,routeSource:{actorId,points:copy(points),mode:route.mode,speed:route.speed}};
 }
 const api={plan,at,bake};g.ZYDirectorRoute=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
