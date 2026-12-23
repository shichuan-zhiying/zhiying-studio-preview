/* The server owns pricing, job execution and settlement. No client-side credit deduction. */
(function(g){
 'use strict';
 if(g.parent!==g){try{if(g.parent.ZYCreditsGateway){g.ZYCreditsGateway=g.parent.ZYCreditsGateway;return;}}catch{}}
 let service=localStorage.getItem('zy-commerce-url')||'http://127.0.0.1:8790',token='',user=null,models=[],chosen={};
 function validate(value){const u=new URL(value);if(u.username||u.password||u.search||u.hash||u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))throw Error('公网积分服务须使用 HTTPS');return u.toString().replace(/\/$/,'');}
 const emit=type=>g.dispatchEvent(new CustomEvent(type,{detail:{signedIn:!!token,user:user?{...user}:null}}));
 function clear(){token='';user=null;emit('zy-credits-session');}
 async function request(route,body,options={}){if(!route.startsWith('/v1/')&&route!=='/health')throw Error('积分接口路径无效');let response;try{response=await fetch(validate(service)+route,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:options.signal||AbortSignal.timeout(20000)});}catch(error){throw error;}const data=await response.json();if(!response.ok){if(response.status===401)clear();const err=Error(data.error||'积分服务请求失败');err.status=response.status;throw err;}return data;}
 async function catalog(){const data=await request('/v1/models');models=data.data||[];return models;}
 async function generate(spec,signal){
  if(signal?.aborted)throw new DOMException('已取消','AbortError');
  if(!token){g.ZYBilling?.open();throw Error('请先登录积分账户，充值后才能生成');}
  const kind=spec.kind==='image'||spec.kind==='video'?spec.kind:'text';await catalog();
  const selected=chosen[kind]?models.find(m=>m.id===chosen[kind]&&m.kind===kind):models.find(m=>m.id===spec.model&&m.kind===kind)||models.find(m=>m.kind===kind&&m.enabled&&m.ready);
  if(!selected||!selected.enabled||!selected.ready)throw Error('此类模型接口尚未配置或上架，未扣除积分；请在“授权与点数”查看模型目录');
  const input={prompt:String(spec.prompt||'').trim()};for(const key of ['instructions','negative','style','ratio','sampler','scheduler','dur','steps','cfg','seed','denoise','refImage','images'])if(spec[key]!==undefined&&spec[key]!==null)input[key]=spec[key];
  const submission={model_id:selected.id,kind,idempotency_key:crypto.randomUUID(),input};let job;
  try{
   try{job=await request('/v1/generations',submission);}catch(err){if(err.status)throw err;job=await request('/v1/generations',submission);}
   emit('zy-credits-updated');
   for(let i=0;i<1800;i++){
    if(signal?.aborted)throw new DOMException('已取消','AbortError');
    const current=await request('/v1/generations/'+job.id,undefined,{signal});
    if(current.status==='succeeded'){emit('zy-credits-updated');return {...current.result,job_id:job.id,credits:current.cost};}
    if(['failed','cancelled'].includes(current.status)){emit('zy-credits-updated');throw Error(current.error||'生成未完成，预留积分已释放');}
    if(current.status==='reconciling')throw Error('任务连接超时，后台正在核对；积分保持预留，请勿重复提交。任务 '+job.id);
    await new Promise((resolve,reject)=>{const onAbort=()=>{clearTimeout(timer);reject(new DOMException('已取消','AbortError'));};const timer=setTimeout(()=>{signal?.removeEventListener('abort',onAbort);resolve();},1000);if(signal?.aborted){clearTimeout(timer);reject(new DOMException('已取消','AbortError'));}else signal?.addEventListener('abort',onAbort,{once:true});});
   }
   throw Error('任务仍在后台执行，请在生成记录中查看结果，避免重复提交');
  }catch(error){if(job&&signal?.aborted){try{await request('/v1/generations/'+job.id+'/cancel',{});}catch{}emit('zy-credits-updated');}throw error;}
 }
 g.ZYCreditsGateway={request,catalog,generate,text:async(instructions,prompt,signal,model)=>(await generate({kind:'text',instructions,prompt,model},signal)).text,hasSession:()=>!!token,session:()=>({signedIn:!!token,user:user?{...user}:null}),configure(value){service=validate(value);localStorage.setItem('zy-commerce-url',service);models=[];chosen={};clear();return service;},setSession(value,accessToken,account){service=validate(value);token=String(accessToken||'');user=account?{id:account.id,email:account.email}:null;emit('zy-credits-session');},signOut:clear,selectModel(kind,id){const m=models.find(m=>m.id===id&&m.kind===kind);if(!m)throw Error('模型不存在');chosen[kind]=id;},selected:kind=>chosen[kind]||null,openLogin:()=>g.ZYBilling?.open()};
})(window);
