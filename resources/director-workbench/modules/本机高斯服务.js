/* Original same-origin adapter for the loopback MoGe service. */
(function(){
 'use strict';
 const root='/api/gaussian/v1';
 async function request(path,options){const r=await fetch(root+path,options);if(!r.ok){let error;try{error=(await r.json()).error;}catch{}throw Error(error||'本机模型服务不可用，请先运行“启动模型后端.cmd”');}return r;}
 function abortError(){return new DOMException('已取消','AbortError');}
 async function generate(model,{image,signal=new AbortController().signal,onProgress=()=>{},output='result',quality='standard'}){
   if(signal.aborted)throw abortError();
   let id;let cancelled=false;
   const cancel=()=>{cancelled=true;if(id)fetch(root+'/jobs/'+id,{method:'DELETE',keepalive:true}).catch(()=>{});};
   signal.addEventListener('abort',cancel,{once:true});
   try{
     onProgress('正在上传到本机模型服务；图片不会发送到外部网站');
     // Do not abort the POST: retain its returned ID so cancellation cannot orphan a job.
     const created=await(await request('/jobs?model='+model+'&quality='+(quality==='detail'?'detail':'standard'),{method:'POST',headers:{'Content-Type':image.type||'application/octet-stream'},body:image})).json();id=created.id;
     if(cancelled){cancel();throw abortError();}
     const deadline=Date.now()+180000;
     while(Date.now()<deadline){
       const job=await(await request('/jobs/'+id,{signal})).json();
       if(job.state==='completed'){onProgress('深度与高斯转换完成，正在载入场景');return await(await request('/jobs/'+id+'/'+output,{signal})).blob();}
       if(job.state==='failed'||job.state==='cancelled')throw Error(job.message);
       onProgress(job.message);
       await new Promise((resolve,reject)=>{const abort=()=>{clearTimeout(timer);reject(abortError());};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},700);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
     }
     cancel();throw Error('生成超时，已请求取消任务');
   }catch(e){cancel();throw e;}finally{signal.removeEventListener('abort',cancel);}
 }
 window.ZYLocalGaussian={generate,async connect(){
   for(const name of ['small','base'])ZYGaussianStudio.unregisterProvider('moge2-'+name);
   const health=await(await request('/health')).json();
   for(const name of health.models||[])if(['small','base'].includes(name))ZYGaussianStudio.registerProvider('moge2-'+name,{name:'MoGe-2 '+(name==='small'?'轻量版':'标准版')+' · 本机 CPU',commercialAuthorization:true,generate:args=>generate(name,args)});
   if(!health.models?.length)throw Error('后端已启动，但没有校验通过的模型文件');
   return '本机模型已连接；选择模型并上传照片即可生成';
 }};
})();
