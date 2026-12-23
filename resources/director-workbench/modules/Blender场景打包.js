/* Export actual white-model meshes and sampled hierarchy animation using Three.js r160's MIT exporter. */
(function(){
 'use strict';
 async function create({T,actors,props,crowd,camera,state,applyTime,onProgress=()=>{},signal,animate=true}){
  const {GLTFExporter}=await import('../resources/vendor/GLTFExporter.js');
  const root=new T.Group();root.name='ZY_StudioScene';const pairs=[],saved=[],warnings=[];
  const clean=group=>{group.traverse(o=>{saved.push([o,o.userData]);o.userData=Object.fromEntries(Object.entries(o.userData||{}).filter(([k,v])=>['actorId','propId','joint'].includes(k)&&typeof v==='string'));});};
  function map(a,b){if(a.isGroup||!a.isMesh)pairs.push([a,b]);for(let i=0;i<a.children.length;i++)map(a.children[i],b.children[i]);}
  for(const [source,name]of [[actors,'ZY_Characters'],[props,'ZY_Props']]){clean(source);let clone;try{clone=source.clone(true);}finally{for(const[o,data]of saved)o.userData=data;saved.length=0;}clone.name=name;root.add(clone);map(source,clone);}
  camera.updateMatrixWorld(true);const main=camera.clone();main.name='ZY_MainCamera';main.userData={zyFocalMM:state.camera.focal};root.add(main);pairs.push([camera,main]);
  const aspect=state.ratio.split(':').map(Number).reduce((a,b)=>a/b);
  for(const item of state.cameras||[]){const c=new T.PerspectiveCamera(45,aspect,.02,50000),p=item.camera,t=new T.Vector3(...p.target);c.name='ZY_Camera_'+item.name;c.position.set(t.x+Math.sin(p.yaw)*Math.cos(p.pitch)*p.distance,t.y+Math.sin(p.pitch)*p.distance,t.z+Math.cos(p.yaw)*Math.cos(p.pitch)*p.distance);c.lookAt(t);c.setFocalLength(p.focal);c.userData={zyFocalMM:p.focal,zyCameraId:item.id};root.add(c);}
  if(state.crowd?.enabled&&crowd?.group){crowd.group.updateMatrixWorld(true);for(const part of crowd.group.children){if(!part.isInstancedMesh)continue;for(let i=0;i<part.count;i++){const m=new T.Matrix4();part.getMatrixAt(i,m);m.premultiply(part.matrixWorld);const mesh=new T.Mesh(part.geometry,part.material);m.decompose(mesh.position,mesh.quaternion,mesh.scale);mesh.name='ZY_Crowd_'+part.name+'_'+i;root.add(mesh);}}warnings.push('群演按起始帧静态导出；主角、道具与主镜头使用采样动画。');}
  const clips=[],duration=animate?(state.duration||6):.1,fps=state.activeTake||state.actors.some(a=>window.ZYHumanMotion?.active(a))?30:12,animated=animate&&(state.frames?.length>1||state.activeTake||state.actors.some(a=>window.ZYHumanMotion?.active(a))),focalSamples=[];
  if(animated){const n=Math.ceil(duration*fps),times=[],tracks=pairs.map(([source,target])=>({source,target,p:[],q:[],s:[]}));
   for(let i=0;i<=n;i++){if(signal?.aborted)throw new DOMException('已取消','AbortError');const t=Math.min(duration,i/fps);applyTime(t);times.push(t);for(const item of tracks){item.source.position.toArray(item.p,item.p.length);item.source.quaternion.toArray(item.q,item.q.length);item.source.scale.toArray(item.s,item.s.length);}focalSamples.push([Math.round(t*fps),camera.getFocalLength()]);if(i%12===0){onProgress('正在采样人物、道具与镜头 '+Math.round(i/n*100)+'%');await new Promise(r=>setTimeout(r,0));}}
   const result=[];for(const item of tracks)for(const[field,type,values]of [['position',T.VectorKeyframeTrack,item.p],['quaternion',T.QuaternionKeyframeTrack,item.q],['scale',T.VectorKeyframeTrack,item.s]])result.push(new type(item.target.uuid+'.'+field,times,values));clips.push(new T.AnimationClip('镜头预演',duration,result).optimize());
  }
  root.userData={zyStudioSchema:'zy-blender-scene/1',zyCameraFocalJSON:JSON.stringify(focalSamples),zyNotes:warnings.join('；'),zyDuration:duration};root.updateMatrixWorld(true);
  if(signal?.aborted)throw new DOMException('已取消','AbortError');onProgress('正在打包三维模型与动画…');const buffer=await new GLTFExporter().parseAsync(root,{binary:true,onlyVisible:true,animations:clips,maxTextureSize:2048});if(buffer.byteLength>80*1024*1024)throw Error('导出场景超过 80MB，请减少模型或动画时长');
  return{blob:new Blob([buffer],{type:'model/gltf-binary'}),warnings,duration,fps};
 }
 window.ZYBlenderBundle={create};
})();
