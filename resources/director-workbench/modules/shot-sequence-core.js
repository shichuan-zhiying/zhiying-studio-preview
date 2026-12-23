/* Original frame-based sequence evaluator and bounded transaction history. */
(function(g){
 'use strict';
 const copy=x=>JSON.parse(JSON.stringify(x)),fps=24;
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,Number(v)||0));
 function empty(){return {schema:'zy-sequence/1',fps,ratio:'16:9',clips:[]};}
 function validate(s){
   if(s?.schema!=='zy-sequence/1'||s.fps!==fps||!Array.isArray(s.clips)||s.clips.length>50||!['16:9','9:16','1:1','3:4','4:3'].includes(s.ratio))throw Error('编排格式无效');
   const ids=new Set(),uuid=/^[a-f0-9-]{36}$/i;for(const c of s.clips){if(!uuid.test(c.id)||ids.has(c.id)||!uuid.test(c.assetId)||!['image','video'].includes(c.type)||typeof c.name!=='string'||c.name.length>100||typeof c.caption!=='string'||c.caption.length>100)throw Error('镜头素材或编号无效');ids.add(c.id);
     if(!Number.isInteger(c.frames)||c.frames<1||c.frames>720||!Number.isInteger(c.inFrame)||c.inFrame<0||!Number.isInteger(c.sourceFrames)||c.sourceFrames<1||(c.type==='video'&&c.inFrame+c.frames>c.sourceFrames))throw Error('镜头裁切超出素材范围');
     if(!Array.isArray(c.keys)||c.keys.length>100)throw Error('关键帧过多');const times=new Set();for(const k of c.keys){if(!Number.isInteger(k.frame)||k.frame<0||k.frame>=c.frames||times.has(k.frame))throw Error('关键帧时间重复或越界');times.add(k.frame);for(const [p,a,b]of [['x',-100,100],['y',-100,100],['scale',.1,4],['opacity',0,1]])if(!Number.isFinite(k[p])||k[p]<a||k[p]>b)throw Error('关键帧数值无效');if(!['linear','smooth','spring','hold'].includes(k.ease))throw Error('缓动无效');}
   }return s;
 }
 function rows(s){let start=0;return s.clips.map(c=>{const r={clip:c,start,end:start+c.frames};start=r.end;return r;});}
 function duration(s){return s.clips.reduce((a,c)=>a+c.frames,0);}
 function at(s,frame){const r=rows(s).find(r=>frame>=r.start&&frame<r.end);return r?{...r,local:frame-r.start,source:r.clip.inFrame+frame-r.start}:null;}
 function value(c,frame){const ks=[...c.keys].sort((a,b)=>a.frame-b.frame);if(!ks.length)return {x:0,y:0,scale:1,opacity:1};let a=ks[0],b=a;if(frame>=ks.at(-1).frame)a=b=ks.at(-1);else for(let i=1;i<ks.length;i++)if(frame<=ks[i].frame){a=ks[i-1];b=ks[i];break;}
   let t=a===b?0:clamp((frame-a.frame)/(b.frame-a.frame),0,1);if(a.ease==='smooth')t=t*t*(3-2*t);if(a.ease==='spring'&&t>0&&t<1)t=1-Math.exp(-6*t)*(Math.cos(10*t)+.6*Math.sin(10*t));if(a.ease==='hold')t=frame>=b.frame?1:0;return Object.fromEntries(['x','y','scale','opacity'].map(p=>[p==='opacity'?clamp(a[p]+(b[p]-a[p])*t,0,1):a[p]+(b[p]-a[p])*t]));}
 function history(initial){let state=copy(initial),past=[],future=[];return {get:()=>copy(state),commit(next){validate(next);if(JSON.stringify(state)===JSON.stringify(next))return;past.push(copy(state));past=past.slice(-40);future=[];state=copy(next);},undo(){if(past.length){future.push(state);state=past.pop();}return copy(state);},redo(){if(future.length){past.push(state);state=future.pop();}return copy(state);},canUndo:()=>!!past.length,canRedo:()=>!!future.length};}
 const api={copy,fps,empty,validate,rows,duration,at,value,history,clamp};g.ZYSequenceCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
