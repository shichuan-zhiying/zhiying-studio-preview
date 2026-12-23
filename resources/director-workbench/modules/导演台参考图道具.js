/*
 * 参考图 → 程序化 Three.js 道具（本机确定性几何重建）
 *
 * 独立实现声明：本文件只包含本项目自行编写的像素分析与几何构建代码，
 * 未复制 img2threejs 或任何第三方的源码、模型、贴图、示例、Logo 或商标。
 * 仅参考其公开 README 中描述的「按代码重建 / 运行时层级与旋转节点 /
 * fail-closed 质量门控 / 诚实标注近似与不可见区域」这一方法论。
 * 上游：https://github.com/img2threejs/img2threejs （Apache-2.0）
 * 署名与商用注意事项见根目录 THIRD_PARTY_NOTICES.md。
 *
 * 合规设计：
 *  - 输入是调用方在本机内存里准备好的 RGBA 像素；本模块不读文件、不发起网络请求、
 *    不持久化原始图片；场景文件只保存可序列化的几何参数 spec。
 *  - 输出是基础几何体拼装的近似模型，不是生成式 AI 内容，不做「高保真/还原」宣称。
 *  - 单张图片无法得到遮挡面，depth 与不可见区域一律标注为低置信度推断。
 */
(function(global){
 'use strict';

 const SCHEMA='zy-director-ref-prop/1';
 const VERSION='1.0.0';
 const SAMPLE_MAX=128;
 const BANDS=12;
 const TRIANGLE_BUDGET=20000;
 const TARGET_HEIGHT=1.6;
 const MAX_PARTS=16;
 const HEX=/^#[0-9a-f]{6}$/i;

 const clamp=(v,a,b)=>Math.min(b,Math.max(a,Number.isFinite(v)?v:a));
 const round=(v,n=4)=>Number(v.toFixed(n));
 const hexOf=(r,g,b)=>'#'+[r,g,b].map(v=>clamp(Math.round(v),0,255).toString(16).padStart(2,'0')).join('');

 const LIMITATIONS=[
  '单张参考图无法还原被遮挡的背面、底部与内部结构，深度按可见轮廓对称推断，属低置信度区域。',
  '结果是基础几何体拼装的低模近似表达，不等于实物的精确尺寸、材质或工程结构。',
  '颜色受原图光照、白平衡与压缩影响，仅作视觉参考。',
  '本功能为确定性几何算法，不是生成式 AI，不宣称对原图内容做识别或语义理解。',
  '请自行核验生成结果的权利状态与适用性；不得用于侵犯他人著作权、商标权、肖像权或商业秘密。',
 ];

 /* ---------- 1. 本地像素分析（无 DOM、无网络、无依赖） ---------- */

 function sample(pixels,maxSide){
  const w=pixels.width,h=pixels.height,data=pixels.data;
  if(!(w>0&&h>0)||!data||data.length<w*h*4)throw Error('像素数据无效');
  const scale=Math.min(1,maxSide/Math.max(w,h)),sw=Math.max(1,Math.round(w*scale)),sh=Math.max(1,Math.round(h*scale));
  const out=new Uint8ClampedArray(sw*sh*4);
  for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){
    const sx=Math.min(w-1,Math.floor(x/sw*w)),sy=Math.min(h-1,Math.floor(y/sh*h)),s=(sy*w+sx)*4,d=(y*sw+x)*4;
    out[d]=data[s];out[d+1]=data[s+1];out[d+2]=data[s+2];out[d+3]=data[s+3];
  }
  return {width:sw,height:sh,data:out};
 }

 function backgroundOf(img){
  const {width:w,height:h,data}=img,band=Math.max(1,Math.min(6,Math.floor(Math.min(w,h)/12)));
  let r=0,g=0,b=0,n=0;
  const add=(x,y)=>{const i=(y*w+x)*4;r+=data[i];g+=data[i+1];b+=data[i+2];n++;};
  for(let y=0;y<band;y++)for(let x=0;x<w;x++){add(x,y);add(x,h-1-y);}
  for(let x=0;x<band;x++)for(let y=0;y<h;y++){add(x,y);add(w-1-x,y);}
  return n?[Math.round(r/n),Math.round(g/n),Math.round(b/n)]:[0,0,0];
 }

 function inspect(pixels,options={}){
  const img=sample(pixels,options.maxSide||SAMPLE_MAX),{width:w,height:h,data}=img,bg=backgroundOf(img);
  const mask=new Uint8Array(w*h);let x0=w,y0=h,x1=-1,y1=-1,count=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,alpha=data[i+3]/255;
    const diff=(Math.abs(data[i]-bg[0])+Math.abs(data[i+1]-bg[1])+Math.abs(data[i+2]-bg[2]))*alpha;
    if(diff>42&&alpha>.2){mask[y*w+x]=1;count++;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  }
  if(x1<x0)return emptySpec(pixels,bg,img);
  const bw=x1-x0+1,bh=y1-y0+1;
  const bands=[];
  for(let k=0;k<BANDS;k++){
    const from=y0+Math.floor(k*bh/BANDS),to=y0+Math.max(from+1,Math.floor((k+1)*bh/BANDS));
    let left=w,right=-1,fill=0,r=0,g=0,b=0,cr=0,cg=0,cb=0;
    for(let y=from;y<Math.min(h,to);y++)for(let x=x0;x<=x1;x++)if(mask[y*w+x]){
      const i=(y*w+x)*4;left=Math.min(left,x);right=Math.max(right,x);fill++;
      cr+=data[i];cg+=data[i+1];cb+=data[i+2];
    }
    if(right<left){bands.push({index:k,y:round(k/BANDS),left:0,right:0,width:0,center:.5,fill:0,color:hexOf(bg[0],bg[1],bg[2])});continue;}
    r=cr/fill;g=cg/fill;b=cb/fill;
    bands.push({index:k,y:round(k/BANDS),left:round((left-x0)/bw),right:round((right-x0)/bw),
      width:round((right-left+1)/bw),center:round((left+right)/2/bw),fill:round(fill/((Math.min(h,to)-from)*bw)),color:hexOf(r,g,b)});
  }
  const histogram=new Map();
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(mask[y*w+x]){
    const i=(y*w+x)*4,key=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4);
    const e=histogram.get(key)||{n:0,r:0,g:0,b:0};e.n++;e.r+=data[i];e.g+=data[i+1];e.b+=data[i+2];histogram.set(key,e);
  }
  const palette=[...histogram.values()].sort((a,b)=>b.n-a.n).slice(0,3).map(e=>{
    const r=Math.round(e.r/e.n),g=Math.round(e.g/e.n),b=Math.round(e.b/e.n),l=(r+g+b)/3;
    return {hex:hexOf(r,g,b),ratio:round(e.n/Math.max(1,count)),roughness:round(clamp(.82-l/900,.25,.95),2),metalness:round(clamp((Math.max(r,g,b)-Math.min(r,g,b))/510,.02,.35),2)};
  });
  let mirrored=0,overlap=0;
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
    const a=mask[y*w+x],b=mask[y*w+(x0+x1-x)];if(a)mirrored++;if(a&&b)overlap++;
  }
  const symmetry=mirrored?round(overlap/mirrored):0,coverage=round(bands.filter(b=>b.width>0).length/BANDS);
  const fillRatio=round(count/(bw*bh)),aspect=round(bw/bh);
  const componentTree=buildTree(bands,palette,aspect);
  const triangles=componentTree.reduce((sum,p)=>sum+(p.shape==='sphere'?352:p.shape==='cylinder'?48:12),0);
  const confidence=round(clamp(.35+.35*coverage+.15*symmetry+.15*Math.min(1,palette.length/2),0,.95),2);
  return {
    schema:SCHEMA,version:VERSION,
    source:{kind:'local-raster',width:pixels.width,height:pixels.height,sampledWidth:w,sampledHeight:h,background:bg},
    silhouette:{bbox:[x0,y0,x1,y1],aspect,fillRatio,symmetry,coverage,bands},
    palette,componentTree,
    metrics:{parts:componentTree.length,pivots:componentTree.filter(p=>p.pivot).length,triangles},
    confidence:{overall:confidence,silhouette:round(clamp(coverage,0,1),2),colour:round(clamp(palette.length/3,0,1),2),hiddenSurfaces:'low',depth:'inferred'},
    limitations:LIMITATIONS.slice(),
    // 只保存派生几何参数，绝不保存原始像素、文件名、URL 或 base64。
    privacy:{originalImageStored:false,networkRequests:0,thirdPartyAssets:false},
  };
 }

 function emptySpec(pixels,bg,img){
  return {schema:SCHEMA,version:VERSION,
   source:{kind:'local-raster',width:pixels.width,height:pixels.height,sampledWidth:img.width,sampledHeight:img.height,background:bg},
   silhouette:{bbox:[0,0,0,0],aspect:0,fillRatio:0,symmetry:0,coverage:0,bands:[]},
   palette:[],componentTree:[],metrics:{parts:0,pivots:0,triangles:0},
   confidence:{overall:0,silhouette:0,colour:0,hiddenSurfaces:'low',depth:'inferred'},
   limitations:LIMITATIONS.slice(),privacy:{originalImageStored:false,networkRequests:0,thirdPartyAssets:false}};
 }

 function nearColor(hex,palette){
  if(!palette.length)return '#73899d';
  const r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16);
  let best=palette[0].hex,d=Infinity;
  for(const p of palette){const pr=parseInt(p.hex.slice(1,3),16),pg=parseInt(p.hex.slice(3,5),16),pb=parseInt(p.hex.slice(5,7),16);const dd=(pr-r)**2+(pg-g)**2+(pb-b)**2;if(dd<d){d=dd;best=p.hex;}}
  return best;
 }

 function buildTree(bands,palette,aspect){
  const maxWidth=Math.max(.001,...bands.map(b=>b.width)),height=TARGET_HEIGHT;
  const width=clamp(height*aspect,.18,3.2),depth=clamp(width*.42,.12,1.6);
  const parts=[];
  for(let i=0;i<bands.length;i++){
    const b=bands[i];if(b.width<=0)continue;
    const partHeight=height/BANDS,rel=b.width/maxWidth;
    const shape=rel<.24?'cylinder':(i===0&&rel>.62?'sphere':'box');
    const partWidth=clamp(width*rel,.035,width),partDepth=clamp(depth*(.45+.55*rel),.035,depth);
    parts.push({id:'band_'+i,shape,size:[round(partWidth),round(partHeight*1.04),round(partDepth)],
      position:[round((b.center-.5)*width),round((i+.5)*partHeight),0],
      color:nearColor(b.color,palette),roughness:palette[0]?.roughness??.78,metalness:palette[0]?.metalness??.05,
      pivot:i===0||i===bands.length-1});
  }
  // 对称补齐不可见侧的结构，仅作占位，不伪造细节。
  if(parts.length){
    const last=parts.at(-1);
    parts.push({id:'base_socket',shape:'cylinder',size:[round(Math.max(.06,width*.12)),round(height*.06),round(Math.max(.06,width*.12))],
      position:[0,round(height*.03),0],color:last.color,roughness:last.roughness,metalness:last.metalness,pivot:false});
  }
  return parts.slice(0,MAX_PARTS);
 }

 /* ---------- 2. fail-closed 质量门控 ---------- */

 function gates(spec){
  const s=spec||{},sil=s.silhouette||{},m=s.metrics||{},c=s.confidence||{};
  const checks=[
   {id:'input',label:'输入契约',pass:s.schema===SCHEMA&&Array.isArray(s.componentTree)&&Array.isArray(sil.bands)&&sil.bands.length===BANDS,detail:'spec 结构与条带数量'},
   {id:'foreground',label:'前景占比',pass:sil.fillRatio>=.02&&sil.fillRatio<=.92,detail:`fillRatio=${sil.fillRatio}，需在 0.02–0.92`},
   {id:'aspect',label:'轮廓比例',pass:sil.aspect>=.05&&sil.aspect<=20,detail:`aspect=${sil.aspect}，需在 0.05–20`},
   {id:'silhouette',label:'轮廓连续性',pass:(sil.coverage||0)>=.6,detail:`coverage=${sil.coverage}，至少 60% 条带有前景`},
   {id:'components',label:'组件数量',pass:m.parts>=4&&m.parts<=MAX_PARTS,detail:`parts=${m.parts}，需 4–${MAX_PARTS}`},
   {id:'pivots',label:'旋转节点',pass:(m.pivots||0)>=1,detail:`pivots=${m.pivots||0}，模型需可动画的层级节点`},
   {id:'palette',label:'参考色证据',pass:Array.isArray(s.palette)&&s.palette.length>=1&&s.palette.every(p=>HEX.test(p.hex)),detail:'颜色必须全部取自图像像素'},
   {id:'triangleBudget',label:'三角面预算',pass:Number.isFinite(m.triangles)&&m.triangles>0&&m.triangles<=TRIANGLE_BUDGET,detail:`triangles=${m.triangles} ≤ ${TRIANGLE_BUDGET}`},
   {id:'honesty',label:'不可见区域标注',pass:c.hiddenSurfaces==='low'&&c.depth==='inferred'&&Array.isArray(s.limitations)&&s.limitations.length>=3,detail:'必须显式标注隐藏面低置信度'},
   {id:'privacy',label:'本地处理约束',pass:s.privacy?.originalImageStored===false&&s.privacy?.networkRequests===0&&!JSON.stringify(s).includes('data:image/'),detail:'不得内嵌原始图片或发起网络请求'},
  ];
  const passed=checks.every(c=>c.pass);
  return {passed,verdict:passed?'PASS':'BLOCKED',score:round(checks.filter(c=>c.pass).length/checks.length,2),checks,
   notes:passed?['质量门控通过；结果为低模近似表达，请在视口复核比例与颜色。']:checks.filter(c=>!c.pass).map(c=>`${c.label}：${c.detail}`)};
 }

 /* ---------- 3. 由 spec 构建带层级 / 旋转节点的 THREE.Group ---------- */

 function build(T,spec,options={}){
  if(!spec||spec.schema!==SCHEMA)throw Error('重建参数无效');
  const root=new T.Group();root.name=options.name||'参考图程序化道具';
  const runtime={nodes:{},pivots:[],colliders:[],triangleCount:0,tick:null};
  for(const part of spec.componentTree){
   const [w,h,d]=part.size,geometry=part.shape==='sphere'?new T.SphereGeometry(Math.min(w,h,d)/2,16,12)
    :part.shape==='cylinder'?new T.CylinderGeometry(w/2,w/2,h,12)
    :new T.BoxGeometry(w,h,d);
   const material=new T.MeshStandardMaterial({color:part.color,roughness:clamp(part.roughness??.78,0,1),metalness:clamp(part.metalness??.05,0,1)});
   const node=new T.Mesh(geometry,material);node.name=part.id;
   node.castShadow=false;node.receiveShadow=true;
   const pivot=new T.Group();pivot.name=(part.pivot?'pivot_':'node_')+part.id;pivot.position.set(...part.position);pivot.add(node);
   root.add(pivot);runtime.nodes[part.id]=pivot;
   if(part.pivot)runtime.pivots.push(part.id);
   runtime.triangleCount+=(geometry.index?geometry.index.count:geometry.attributes.position.count)/3;
  }
  const width=Math.max(.12,...spec.componentTree.map(p=>p.size[0])),height=TARGET_HEIGHT,depth=Math.max(.12,...spec.componentTree.map(p=>p.size[2]));
  const proxy=new T.Mesh(new T.BoxGeometry(width,height,depth),new T.MeshBasicMaterial());
  proxy.name='collision_proxy';proxy.position.y=height/2;proxy.visible=false;root.add(proxy);
  runtime.colliders.push('collision_proxy');
  // animation-ready：提供可选 idle 驱动，默认不自动播放，由调用方决定是否启用。
  runtime.tick=t=>{const a=runtime.pivots[0]&&runtime.nodes[runtime.pivots[0]];if(a)a.rotation.y=Math.sin(t)*.04;};
  root.userData.sculptRuntime=runtime;
  root.userData.proceduralProp=true;
  root.userData.schema=SCHEMA;
  return root;
 }

 /* ---------- 4. 来源与合规元数据（随导出可追溯） ---------- */

 function provenance(spec,gate,meta={}){
  return {
   schema:'zy-director-provenance/1',
   generator:'ZYDirectorRefProp '+VERSION,
   method:'本地确定性几何重建：轮廓条带 + 像素主色 + 基础几何体拼装',
   aiGenerated:false,
   localOnly:true,
   thirdPartyCode:false,thirdPartyAssets:false,thirdPartyTrademarks:false,
   methodologyReference:{name:'img2threejs',url:'https://github.com/img2threejs/img2threejs',license:'Apache-2.0',
    usage:'仅参考公开 README 所述方法论；未复制源码、模型、贴图、示例、图片或商标'},
   inputPolicy:'调用方须确认对参考图拥有合法使用权；原图仅在本机内存处理，不上传、不持久化、不写入场景文件',
   outputPolicy:'程序化几何近似表达；单张图片无法还原遮挡面与精确几何；商用前须人工复核权利与适用性',
   confidence:spec?.confidence||null,limitations:(spec?.limitations||[]).slice(),
   qualityGates:{verdict:gate?.verdict||'UNKNOWN',score:gate?.score??0,checks:(gate?.checks||[]).map(c=>({id:c.id,pass:c.pass}))},
   createdAt:meta.createdAt||new Date().toISOString(),
   disclaimer:'本记录为工程层面的来源说明，不构成法律意见；商业发布前请由法务复核。',
  };
 }

 /* ---------- 5. 场景存档白名单（防畸形 JSON / 注入 / 原图内嵌） ---------- */

 function sanitize(input){
  if(!input||input.schema!==SCHEMA||!Array.isArray(input.silhouette?.bands)||input.silhouette.bands.length>BANDS||!Array.isArray(input.componentTree)||input.componentTree.length>MAX_PARTS)return null;
  const num=(v,a,b,d)=>Number.isFinite(v)?round(clamp(v,a,b)):d;
  const colour=v=>HEX.test(v||'')?v:'#73899d';
  const bands=input.silhouette.bands.map(b=>({index:num(b.index,0,BANDS,0),y:num(b.y,0,1,0),left:num(b.left,0,1,0),right:num(b.right,0,1,0),
   width:num(b.width,0,1,0),center:num(b.center,0,1,.5),fill:num(b.fill,0,1,0),color:colour(b.color)}));
  const palette=(Array.isArray(input.palette)?input.palette:[]).slice(0,3).map(p=>({hex:colour(p.hex),ratio:num(p.ratio,0,1,0),
   roughness:num(p.roughness,0,1,.78),metalness:num(p.metalness,0,1,.05)}));
  const componentTree=input.componentTree.map((p,i)=>({id:'part_'+i,shape:['box','cylinder','sphere'].includes(p.shape)?p.shape:'box',
   size:[num(p.size?.[0],.01,4,.2),num(p.size?.[1],.01,4,.2),num(p.size?.[2],.01,4,.2)],
   position:[num(p.position?.[0],-4,4,0),num(p.position?.[1],0,4,0),num(p.position?.[2],-4,4,0)],
   color:colour(p.color),roughness:num(p.roughness,0,1,.78),metalness:num(p.metalness,0,1,.05),pivot:p.pivot===true}));
  const source=input.source||{};
  const spec={schema:SCHEMA,version:VERSION,
   source:{kind:'local-raster',width:num(source.width,1,100000,1),height:num(source.height,1,100000,1),
    sampledWidth:num(source.sampledWidth,1,SAMPLE_MAX,1),sampledHeight:num(source.sampledHeight,1,SAMPLE_MAX,1),
    background:(Array.isArray(source.background)?source.background:[0,0,0]).slice(0,3).map(v=>num(v,0,255,0))},
   silhouette:{bbox:(Array.isArray(input.silhouette.bbox)?input.silhouette.bbox:[0,0,0,0]).slice(0,4).map(v=>num(v,0,100000,0)),
    aspect:num(input.silhouette.aspect,0,20,1),fillRatio:num(input.silhouette.fillRatio,0,1,0),
    symmetry:num(input.silhouette.symmetry,0,1,0),coverage:num(input.silhouette.coverage,0,1,0),bands},
   palette,componentTree,
   metrics:{parts:componentTree.length,pivots:componentTree.filter(p=>p.pivot).length,triangles:componentTree.reduce((sum,p)=>sum+(p.shape==='sphere'?352:p.shape==='cylinder'?48:12),0)},
   confidence:{overall:num(input.confidence?.overall,0,1,0),silhouette:num(input.confidence?.silhouette,0,1,0),
    colour:num(input.confidence?.colour,0,1,0),hiddenSurfaces:'low',depth:'inferred'},
   limitations:LIMITATIONS.slice(),
   privacy:{originalImageStored:false,networkRequests:0,thirdPartyAssets:false}};
  return gates(spec).passed?spec:null;
 }

 function toProp(spec,id,position={}){
  return {id,type:'参考图程序化道具',refSpec:spec,x:position.x||0,y:position.y||0,z:position.z||0,
   yaw:0,scale:1,sx:1,sy:1,sz:1};
 }

 const api={SCHEMA,VERSION,BANDS,TRIANGLE_BUDGET,LIMITATIONS,inspect,gates,build,provenance,sanitize,toProp,sample,backgroundOf};
 global.ZYDirectorRefProp=api;
 if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
