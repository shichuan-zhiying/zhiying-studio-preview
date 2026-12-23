/* Original bridge to Blender's native Gaussian point-cloud renderer. No SHARP weights or plugin code. */
(function(){
 'use strict';
 async function run({blob,objectMatrix,cameraMatrix,focal,ratio,materialMode,lightDirection,signal,onProgress=()=>{}}){
  const [a,b]=ratio.split(':').map(Number),metadata={width:480,height:Math.max(200,Math.min(1280,Math.round(480*b/a/2)*2)),fps:12,duration:.1,objectMatrix,cameraMatrix,focal,materialMode,lightDirection};let id;
  const cancel=()=>{if(id)fetch('/api/blender/v1/jobs/'+id,{method:'DELETE',keepalive:true}).catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
  try{if(signal.aborted)throw new DOMException('已取消','AbortError');onProgress('正在提交原生高斯场景到本机 Blender…');const response=await fetch('/api/blender/v1/gaussian-jobs',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Studio-Export':btoa(JSON.stringify(metadata))},body:blob}),created=await response.json();if(!response.ok)throw Error(created.error||'高斯工程提交失败');id=created.id;if(signal.aborted){cancel();throw new DOMException('已取消','AbortError');}
   for(let i=0;i<400;i++){const response=await fetch('/api/blender/v1/jobs/'+id,{signal}),job=await response.json();if(!response.ok)throw Error(job.error||'无法读取任务');if(job.state==='completed')return job;if(['failed','cancelled'].includes(job.state))throw Error(job.message);onProgress('Blender 正在计算几何光照与预览，复杂场景需要更长时间…');await new Promise(r=>setTimeout(r,750));}cancel();throw Error('Blender 高斯预览超时，已请求停止');
  }catch(e){cancel();throw e;}finally{signal.removeEventListener('abort',cancel);}
 }
 window.ZYBlenderGaussian={run};
})();
