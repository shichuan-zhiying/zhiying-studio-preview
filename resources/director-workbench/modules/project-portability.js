/* 批量迁移镜头与素材；只导入本产品生成且通过逐文件摘要校验的 ZIP。 */
(function(){
 'use strict';
 const C=window.ZYShotCore,W=window.ZYShotWorkflow;
 if(!C||!W)return;
 async function exportBundle(){
   await W.ready;await W.flush();const project=W.get(),shots=project.shots;
   if(!shots.length)throw Error('项目中没有镜头');
   const entries=[],files=[];
   for(const shot of shots){
     const result=await W.packageFor(shot.id),name='shots/'+shot.id+'.zip';
     entries.push({path:name,shotId:shot.id,name:shot.name,bytes:result.blob.size,sha256:await C.hash(result.blob)});
     files.push({name,data:result.blob});
   }
   const manifest={schema:'zy-project-bundle/1',projectId:project.id,title:project.title,shots:entries,notice:'本包中的本机时间和权利填报不是第三方认证。'};
   files.push({name:'manifest.json',data:JSON.stringify(manifest,null,2)});
   return{manifest,blob:await C.zip(files)};
 }
 async function verifyBundle(blob){
   const files=await C.unzip(blob),bytes=files.get('manifest.json');if(!bytes)throw Error('缺少项目清单');
   const manifest=JSON.parse(new TextDecoder().decode(bytes));
   if(manifest.schema!=='zy-project-bundle/1'||!Array.isArray(manifest.shots)||manifest.shots.length<1||manifest.shots.length>50||files.size!==manifest.shots.length+1)throw Error('项目包格式无效');
   const seen=new Set();
   for(const row of manifest.shots){
     if(typeof row.shotId!=='string'||!/^[\w-]{1,100}$/.test(row.shotId)||row.path!=='shots/'+row.shotId+'.zip'||seen.has(row.path)||!Number.isInteger(row.bytes)||row.bytes<1||typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/.test(row.sha256))throw Error('项目清单含无效镜头');
     seen.add(row.path);const content=files.get(row.path);
     if(!content||content.length!==row.bytes||await C.hash(content)!==row.sha256)throw Error('镜头文件摘要不一致：'+row.name);
     const check=await W.verifyPackage(new Blob([content],{type:'application/zip'}));if(!check.valid)throw Error('镜头包校验未通过：'+row.name);
   }
   return{manifest,files};
 }
 async function importBundle(blob){
   await W.ready;const {manifest,files}=await verifyBundle(blob);
   if(W.get().shots.length+manifest.shots.length>50)throw Error('导入后超过本机 50 个镜头上限');
   let count=0,assets=0;const imported=[],mapping=new Map();
   for(const row of manifest.shots){
     const result=await W.importPackage(new Blob([files.get(row.path)],{type:'application/zip'}));count++;assets+=result.assets;imported.push(result);mapping.set(result.sourceShotId,result.shotId);
   }
   for(const item of imported)if(mapping.has(item.sourceSceneRootId))await W.edit({sceneRootId:mapping.get(item.sourceSceneRootId)},item.shotId);
   return{shots:count,assets,title:manifest.title};
 }
 window.ZYProjectPortability={exportBundle,verifyBundle,importBundle};
})();
