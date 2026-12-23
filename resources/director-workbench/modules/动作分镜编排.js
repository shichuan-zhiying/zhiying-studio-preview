/* Original short rehearsal phrases. Each is saved as a separate editable take.
   No third-party motion assets, learned weights or practical combat instruction. */
(function(g){
 'use strict';const H=g.ZYHumanMotion||(typeof require==='function'?require('./人体步态.js'):null),clone=x=>JSON.parse(JSON.stringify(x)),clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),smo=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
 function bake(scene,kind,id){
  if(!['chase','fight'].includes(kind))throw Error('未知动作试验');if(scene.actors.length<(kind==='fight'?2:1))throw Error('动作试验的人物数量不足');
  if((scene.takes||[]).length>=3)throw Error('已有 3 段录制，请先导出或删除一段再创建动作试验');
  const duration=6,fps=24,base=clone(scene.actors),a=base[0],b=base[1],vx=kind==='fight'&&b?b.x-a.x:Math.sin(a.yaw||0),vz=kind==='fight'&&b?b.z-a.z:Math.cos(a.yaw||0),len=Math.hypot(vx,vz)||1,u=[vx/len,vz/len],yaw=Math.atan2(u[0],u[1]),samples=[];
  for(let n=0;n<=duration*fps;n++){
   const t=n/fps,actors=clone(base);
   if(kind==='chase'){
    // Ease into and out of a six metre route. Gait phase follows travelled distance.
    const progress=smo(t/duration),d=6*progress,speed=6/duration*6*(t/duration)*(1-t/duration);
    actors.slice(0,Math.min(2,actors.length)).forEach((x,i)=>{x.yaw=yaw;x.x=base[i].x+u[0]*d;x.z=base[i].z+u[1]*d;const cfg={...x,motion:{mode:'run',speed:3.2,stride:2.1,phase:i*.25}},gait=H.sample(cfg,t,{distance:d,speed});x.pose='站立';x.motion={mode:'none',speed:1,stride:1,phase:0};x.joints=gait.joints;x.rootY=gait.rootY;x.contactMotion=true;});
   }else{
    const x=actors[0],y=actors[1],attack=smo((t-1.1)/.3)*(1-smo((t-1.5)/.65)),response=smo((t-1.37)/.16)*(1-smo((t-2)/.9)),recover=smo((t-3.5)/1.5),entry=smo(t/1.1),away=.16*smo((t-1.45)/.5);
    x.yaw=yaw;y.yaw=yaw+Math.PI;x.x=a.x;x.z=a.z;y.x=a.x+u[0]*(1.1-.28*entry+away);y.z=a.z+u[1]*(1.1-.28*entry+away);
    x.pose=y.pose='站立';x.motion=y.motion={mode:'none',speed:1,stride:1,phase:0};
    x.joints={'shoulderR:x':-.5-attack*1.05,'shoulderR:y':-.36*attack,'elbowR:x':-1.25*(1-attack),'shoulderL:x':-.6,'elbowL:x':-1.3,'spine:y':-.18*attack,'spine:x':.04+.09*attack,'hipL:x':-.12,'hipR:x':.12,'kneeL:x':.15,'kneeR:x':.18};
    y.joints={'shoulderL:x':-.7-.2*response,'elbowL:x':-1.5,'shoulderR:x':-.7,'elbowR:x':-1.45,'spine:x':-.16*response,'spine:y':.20*response,'hipL:x':-.12,'hipR:x':.12,'kneeL:x':.18,'kneeR:x':.2};
    if(recover)for(const z of [x,y])for(const k of Object.keys(z.joints))z.joints[k]*=1-.6*recover;
   }
   samples.push({...clone(scene.camera),t,actors,props:clone(scene.props),crowd:clone(scene.crowd||{enabled:false})});
  }
  return {id,name:kind==='chase'?'跑步追逐 · 步态与制动':'双人攻防 · 起势与回应',duration,samples};
 }
 const api={bake};g.ZYActionBlocking=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
