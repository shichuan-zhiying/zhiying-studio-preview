/* Original geometry comparison and UTF-8 ZIP store codec. No model or template dependency. */
(function(g){
 'use strict';
 const clamp=(n,a=0,b=1)=>Math.max(a,Math.min(b,Number(n)||0));
 const copy=x=>JSON.parse(JSON.stringify(x));
 function box(b){if(!b||!['x','y','w','h'].every(k=>Number.isFinite(b[k])))throw Error('矩形数据无效');const x=clamp(b.x),y=clamp(b.y),r=clamp(b.x+b.w),d=clamp(b.y+b.h);if(r<=x||d<=y)throw Error('矩形没有有效面积');return{x,y,w:r-x,h:d-y};}
 function union(a,b,pad=.02){const x=clamp(Math.min(a.x,b.x)-pad),y=clamp(Math.min(a.y,b.y)-pad),r=clamp(Math.max(a.x+a.w,b.x+b.w)+pad),d=clamp(Math.max(a.y+a.h,b.y+b.h)+pad);return{x,y,w:r-x,h:d-y};}
 function compare(expected,observed,options={}){
   const threshold=options.threshold??.06,sizeThreshold=options.sizeThreshold??.3,W=options.width||16,H=options.height||9;
   return expected.map(e=>{const a=box(e.box),o=observed.find(v=>v.id===e.id);if(!o)return{id:e.id,name:e.name,status:'unannotated'};if(o.missing)return{id:e.id,name:e.name,status:'missing',region:a};const b=box(o.box),dx=(a.x+a.w/2-b.x-b.w/2)*W,dy=(a.y+a.h/2-b.y-b.h/2)*H,centerError=Math.hypot(dx,dy)/Math.hypot(W,H),sizeError=Math.max(Math.abs(b.w/a.w-1),Math.abs(b.h/a.h-1)),iw=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)),ih=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)),intersection=iw*ih,iou=intersection/(a.w*a.h+b.w*b.h-intersection);const changed=centerError>threshold||sizeError>sizeThreshold;return{id:e.id,name:e.name,status:changed?'deviation':'within',centerError,sizeError,iou,region:changed?union(a,b):null};});
 }
 // Compare editable white-model scene data only. A flagged change may be intentional;
 // generated pixels, rights and camera-axis continuity require separate human review.
 function compareSpatialScenes(reference,current,tolerance=.05){
   if(!reference||!current||!Array.isArray(reference.actors)||!Array.isArray(current.actors)||!Array.isArray(reference.props)||!Array.isArray(current.props))throw Error('请选择两个有效的白模场景');
   const limit=Number.isFinite(tolerance)?Math.max(0,Math.min(2,tolerance)):.05,changes=[];
   for(const kind of ['props','actors']){
     const before=new Map(reference[kind].map(x=>[x.id,x])),after=new Map(current[kind].map(x=>[x.id,x]));
     for(const [id,a] of before){
       const b=after.get(id),label=String(a.name||a.type||id);
       if(!b){changes.push({kind,id,label,type:'removed'});continue;}
       if(kind==='props'&&a.type!==b.type)changes.push({kind,id,label,type:'type-changed',from:a.type,to:b.type});
       const distance=Math.hypot((Number(b.x)||0)-(Number(a.x)||0),(Number(b.z)||0)-(Number(a.z)||0));
       if(distance>limit)changes.push({kind,id,label,type:'moved',meters:Number(distance.toFixed(3))});
       if(kind==='props'&&Math.abs((Number(b.yaw)||0)-(Number(a.yaw)||0))>.05)changes.push({kind,id,label,type:'rotated'});
     }
     for(const [id,b] of after)if(!before.has(id))changes.push({kind,id,label:String(b.name||b.type||id),type:'added'});
   }
   if(reference.environment!==current.environment)changes.push({kind:'scene',type:'environment-changed'});
   if(reference.bgMode!==current.bgMode)changes.push({kind:'scene',type:'background-mode-changed'});
   return{changes,checked:{actors:reference.actors.length,props:reference.props.length},toleranceMeters:limit,notice:'仅检查白模场景对象和环境字段；角色移动可能是剧情安排。未检查生成图像、门窗语义、遮挡、镜头轴线或授权。'};
 }
 const bytes=x=>x instanceof Uint8Array?x:new Uint8Array(x),enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
 async function hash(x){const a=x instanceof Blob?await x.arrayBuffer():typeof x==='string'?enc.encode(x):x;return Array.from(new Uint8Array(await g.crypto.subtle.digest('SHA-256',a))).map(n=>n.toString(16).padStart(2,'0')).join('');}
 function crc32(data){let c=0xffffffff;for(const n of data){c^=n;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return(c^0xffffffff)>>>0;}
 function validName(name){return typeof name==='string'&&name.length<200&&!name.startsWith('/')&&!name.includes('\\')&&!name.split('/').some(s=>s==='..'||s==='.'||s==='')&&!name.includes(':')&&!/[\x00-\x1f]/.test(name);}
 async function zip(files){let offset=0;const locals=[],central=[],names=new Set();for(const f of files){if(!validName(f.name)||names.has(f.name))throw Error('包内文件名无效或重复');names.add(f.name);const name=enc.encode(f.name),data=bytes(f.data instanceof Blob?await f.data.arrayBuffer():typeof f.data==='string'?enc.encode(f.data):f.data),crc=crc32(data),header=new Uint8Array(30+name.length),v=new DataView(header.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);header.set(name,30);locals.push(header,data);const c=new Uint8Array(46+name.length),d=new DataView(c.buffer);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);c.set(name,46);central.push(c);offset+=header.length+data.length;if(offset>200*1024*1024)throw Error('交付包超过 200MB，请拆分镜头导出');}const cs=central.reduce((s,x)=>s+x.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,cs,true);v.setUint32(16,offset,true);return new Blob([...locals,...central,end],{type:'application/zip'});}
 async function unzip(blob){
  if(blob.size>200*1024*1024)throw Error('文件过大');const data=new Uint8Array(await blob.arrayBuffer()),v=new DataView(data.buffer),out=new Map(),entries=new Map();let p=0;
  while(p+4<=data.length&&v.getUint32(p,true)===0x04034b50){if(p+30>data.length||out.size>=1000)throw Error('损坏的交付包');const flags=v.getUint16(p+6,true),method=v.getUint16(p+8,true),crc=v.getUint32(p+14,true),size=v.getUint32(p+18,true),n=v.getUint16(p+26,true),extra=v.getUint16(p+28,true),start=p+30+n+extra,end=start+size;if(method!==0||(flags&9)||end>data.length||v.getUint32(p+22,true)!==size)throw Error('仅支持本工作台导出的未压缩交付包');const name=dec.decode(data.slice(p+30,p+30+n));if(!validName(name)||out.has(name))throw Error('交付包包含危险路径或重复文件');const b=data.slice(start,end);if(crc32(b)!==crc)throw Error('ZIP 校验失败：'+name);out.set(name,b);entries.set(name,{offset:p,size,crc,flags});p=end;}
  if(!out.size)throw Error('未找到交付文件');const centralStart=p,seen=new Set();
  while(p+4<=data.length&&v.getUint32(p,true)===0x02014b50){if(p+46>data.length)throw Error('目录损坏');const n=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),end=p+46+n+extra+comment;if(end>data.length)throw Error('目录越界');const name=dec.decode(data.slice(p+46,p+46+n)),e=entries.get(name);if(!e||seen.has(name)||v.getUint16(p+8,true)!==e.flags||v.getUint16(p+10,true)!==0||v.getUint32(p+16,true)!==e.crc||v.getUint32(p+20,true)!==e.size||v.getUint32(p+24,true)!==e.size||v.getUint32(p+42,true)!==e.offset||v.getUint16(p+34,true)!==0)throw Error('目录与文件内容不一致');seen.add(name);p=end;}
  if(p+22>data.length||v.getUint32(p,true)!==0x06054b50||v.getUint16(p+4,true)!==0||v.getUint16(p+6,true)!==0||v.getUint16(p+8,true)!==out.size||v.getUint16(p+10,true)!==out.size||seen.size!==out.size||v.getUint32(p+12,true)!==p-centralStart||v.getUint32(p+16,true)!==centralStart||p+22+v.getUint16(p+20,true)!==data.length)throw Error('交付包目录数量、位置或尾部校验失败');return out;
 }
 function syntheticCases(){let out=[];for(let s=0;s<10;s++)for(let c=0;c<3;c++)for(const kind of ['position','size','missing']){const b={x:.1+s*.01,y:.15+c*.03,w:.18,h:.5},id='scene-'+s+'-camera-'+c+'-'+kind,observed=kind==='missing'?[{id:'actor',missing:true}]:[{id:'actor',box:{...b,...(kind==='position'?{x:b.x+.2}:{w:b.w*.5})}}];out.push({id,expected:[{id:'actor',name:'角色',box:b}],observed});}for(let i=0;i<15;i++){const b={x:.2,y:.15,w:.2,h:.5};out.push({id:'negative-'+i,expected:[{id:'actor',name:'角色',box:b}],observed:[{id:'actor',box:{...b}}]});}return out;}
 const api={box,union,compare,compareSpatialScenes,hash,crc32,zip,unzip,copy,syntheticCases};g.ZYShotCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
