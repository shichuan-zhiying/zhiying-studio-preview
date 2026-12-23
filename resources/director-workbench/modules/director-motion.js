/* Original shared scene-keyframe interpolation; legacy camera frames remain readable. */
(function(global){
 'use strict';
 const clone=x=>JSON.parse(JSON.stringify(x)),num=(x,d=0)=>Number.isFinite(x)?x:d;
 const mix=(a,b,f)=>num(a)+(num(b,num(a))-num(a))*f;
 const angle=(a,b,f)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*f;
 const wrap=d=>Math.atan2(Math.sin(d),Math.cos(d));
 const rootY=p=>p==='坐姿'?.6:p==='下蹲'?.75:p==='单膝跪地'?.55:.94;
 function rotations(a,presets){const out={};for(const [k,v]of Object.entries({...presets[a.pose],...a.joints})){const [name,axis]=k.split(':');out[(name.startsWith('arm')?'shoulder'+name.slice(-1):name)+':'+(axis||(name.startsWith('arm')?'z':'x'))]=num(v);}return out;}
 // 录制片段可达 361 帧；预演每帧都会调用，已按时间递增的帧数组直接复用，避免反复 map+sort 分配。
 function frames(state){const list=state.frames||[];if(!list.length)return [];for(let i=1;i<list.length;i++)if(!(list[i].t>=list[i-1].t))return list.map((f,i)=>({...f,t:Math.max(0,num(f.t,i*2))})).sort((a,b)=>a.t-b.t);return list;}
 function capture(state,t){return {...clone(state.camera),t:Math.max(0,t),actors:clone(state.actors),props:clone(state.props),...(state.crowd?{crowd:clone(state.crowd)}:{})};}
 function continuous(keys,index,t,read){const a=keys[index],b=keys[index+1],h=b.t-a.t;if(h<=0)return read(b);const d=(read(b)-read(a))/h;const tangent=i=>{if(i===0)return(read(keys[1])-read(keys[0]))/(keys[1].t-keys[0].t||1);if(i===keys.length-1)return(read(keys[i])-read(keys[i-1]))/(keys[i].t-keys[i-1].t||1);const h0=keys[i].t-keys[i-1].t,h1=keys[i+1].t-keys[i].t;if(h0<=0||h1<=0)return 0;const d0=(read(keys[i])-read(keys[i-1]))/h0,d1=(read(keys[i+1])-read(keys[i]))/h1;if(d0*d1<=0)return 0;const w0=2*h1+h0,w1=h1+2*h0;return(w0+w1)/(w0/d0+w1/d1);};if(!d)return read(a);const u=Math.max(0,Math.min(1,(t-a.t)/h)),m0=tangent(index),m1=tangent(index+1);return(2*u**3-3*u*u+1)*read(a)+(u**3-2*u*u+u)*h*m0+(-2*u**3+3*u*u)*read(b)+(u**3-u*u)*h*m1;}
 /* 播放期局部三次 Hermite（Catmull-Rom 切线）：只读取相邻 4 帧，O(1)，
    在 30fps 录制采样点处保持一阶速度连续，消除线性插值的关节角台阶。
    角度值走最短弧展开。预览、定位和导出使用同一插值；原始线性采样仅供显式兼容选项。 */
 function hermite(keys,index,t,read,angular){
  const n=keys.length;if(!n)return 0;if(n<2)return num(read(keys[0]));
  const i=Math.max(0,Math.min(n-2,index)),a=keys[i],b=keys[i+1],prev=keys[Math.max(0,i-1)],next=keys[Math.min(n-1,i+2)];
  const h=b.t-a.t;if(!(h>0))return num(read(b));
  const u=Math.max(0,Math.min(1,(t-a.t)/h));
  let p0=num(read(prev)),p1=num(read(a)),p2=num(read(b)),p3=num(read(next));
  if(angular){p0=p1+wrap(p0-p1);p2=p1+wrap(p2-p1);p3=p1+wrap(p3-p1);}
  const h0=Math.max(1e-6,(a.t-prev.t)||h),h2=Math.max(1e-6,(next.t-b.t)||h);
  // 首尾区间没有外侧邻居，改用单侧切线；否则线性数据会被端点处的半斜率扭曲。
  const m1=i===0?p2-p1:(p2-p0)/(h0+h)*h,m2=i+2>=n?p2-p1:(p3-p1)/(h+h2)*h;
  const u2=u*u,u3=u2*u;
  return(2*u3-3*u2+1)*p1+(u3-2*u2+u)*m1+(-2*u3+3*u2)*p2+(u3-u2)*m2;
 }
 function evaluate(state,t,presets={},options={}){
  const keys=frames(state),base={camera:clone(state.camera),actors:clone(state.actors),props:clone(state.props),...(state.crowd?{crowd:clone(state.crowd)}:{})};
  if(!keys.length)return base;
  // 二分定位当前区间，取代 361 帧线性扫描（录制片段播放期每帧执行）。
  let index=0;
  if(t>=keys.at(-1).t)index=keys.length-1;
  else{let lo=0,hi=keys.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(keys[mid].t<=t)lo=mid;else hi=mid-1;}index=lo;}
  const a=keys[index],b=keys[Math.min(keys.length-1,index+1)];
  const linear=a===b?0:Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t||1))),f=state.motionEasing==='smooth'&&!state.activeTake?linear*linear*(3-2*linear):linear;
  const curved=state.motionEasing==='continuous'&&!state.activeTake&&a!==b,curve=read=>continuous(keys,index,t,read);
  const camera={};for(const k of ['yaw','pitch','distance','focal'])camera[k]=k==='yaw'?angle(a[k],b[k],f):mix(a[k],b[k],f);camera.target=a.target.map((v,i)=>mix(v,b.target[i],f));
  const interpolate=(kind,properties)=>base[kind].map(item=>{const x=a[kind]?.find(v=>v.id===item.id)||item,y=b[kind]?.find(v=>v.id===item.id)||item,out={...item,...clone(f<1?x:y)};for(const k of properties)out[k]=k==='yaw'?angle(num(x[k]),num(y[k]),f):mix(x[k]??(['sx','sy','sz'].includes(k)?1:0),y[k]??(['sx','sy','sz'].includes(k)?1:0),f);if(kind==='actors'){const rx=rotations(x,presets),ry=rotations(y,presets);out.joints=Object.fromEntries([...new Set([...Object.keys(rx),...Object.keys(ry)])].map(k=>[k,mix(rx[k],ry[k],f)]));out.rootY=mix(x.rootY??rootY(x.pose),y.rootY??rootY(y.pose),f);}return out;});
  const crowd=clone((f<1?a.crowd:b.crowd)||state.crowd||{enabled:false});if(a.crowd&&b.crowd)for(const k of ['originX','originY','originZ','spacing','speed','delay'])crowd[k]=mix(a.crowd[k],b.crowd[k],f);const result={camera,...(state.crowd||a.crowd||b.crowd?{crowd}:{}),actors:interpolate('actors',['x','z','yaw','height','lift','elevation']),props:interpolate('props',['x','y','z','yaw','scale','sx','sy','sz'])};
  if(curved){for(const kind of ['actors','props'])for(const item of result[kind]){const read=key=>frame=>num(frame[kind]?.find(v=>v.id===item.id)?.[key],num(item[key]));for(const key of kind==='actors'?['x','z','height','lift','elevation']:['x','y','z','scale','sx','sy','sz'])item[key]=curve(read(key));if(kind==='actors'){item.rootY=curve(frame=>{const v=frame.actors?.find(v=>v.id===item.id)||item;return v.rootY??rootY(v.pose);});for(const key of Object.keys(item.joints))item.joints[key]=curve(frame=>rotations(frame.actors?.find(v=>v.id===item.id)||item,presets)[key]||0);}}for(const key of ['pitch','distance','focal'])camera[key]=curve(frame=>frame[key]);camera.target=camera.target.map((v,i)=>curve(frame=>frame.target[i]));}
  // 所有消费端使用相同的确定性插值，采样点仍精确通过原值。
  if(options.interpolation!=='linear'&&state.activeTake&&!curved&&keys.length>2&&a!==b){
   const H=read=>hermite(keys,index,t,read),HA=read=>hermite(keys,index,t,read,true);
   for(const kind of ['actors','props'])for(const item of result[kind]){
    const field=(key,fallback)=>frame=>{const v=frame[kind]?.find(x=>x.id===item.id);return num(v?.[key],fallback);};
    const list=kind==='actors'?['x','z','height','lift','elevation','yaw']:['x','y','z','yaw','scale','sx','sy','sz'];
    for(const key of list){const fallback=['scale','sx','sy','sz'].includes(key)?1:(key==='height'?1:0);item[key]=key==='yaw'?HA(field(key,0)):H(field(key,fallback));}
    if(kind==='actors'){
     item.rootY=H(frame=>{const v=frame.actors?.find(x=>x.id===item.id)||item;return num(v.rootY,rootY(v.pose));});
     for(const key of Object.keys(item.joints))item.joints[key]=H(frame=>{const v=frame.actors?.find(x=>x.id===item.id)||item;return num(rotations(v,presets)[key],0);});
    }
   }
   for(const key of ['pitch','distance','focal'])camera[key]=H(frame=>num(frame[key],num(camera[key])));
   camera.yaw=HA(frame=>num(frame.yaw,num(camera.yaw)));
   camera.target=camera.target.map((v,i)=>H(frame=>num(frame.target?.[i],v)));
  }
  return result;
 }
 const api={capture,evaluate,frames,rotations,rootY,continuous,hermite};global.ZYDirectorMotion=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
