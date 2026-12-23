/* Original canonical SHA-256 event chain. Integrity is not proof of authorship or time. */
(function(global){
  'use strict';
  const copy=x=>JSON.parse(JSON.stringify(x));
  function canonical(v){if(v===null||typeof v==='boolean'||typeof v==='string')return JSON.stringify(v);if(typeof v==='number'&&Number.isFinite(v))return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';if(v&&Object.getPrototypeOf(v)===Object.prototype)return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';throw Error('只支持有限数值及 JSON 数据');}
  async function digest(data){if(!global.crypto?.subtle)throw Error('SHA-256 不可用，请使用本机 localhost 或 HTTPS');const bytes=typeof data==='string'?new TextEncoder().encode(data):data;return Array.from(new Uint8Array(await global.crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');}
  async function fingerprint(source){try{source=await source;let blob=source;if(typeof source==='string'){if(!/^(blob:|data:|https?:)/.test(source))throw Error('素材引用无效');const r=await fetch(source,{signal:AbortSignal.timeout(15000),credentials:'omit'});if(!r.ok)throw Error('素材读取失败 '+r.status);const n=Number(r.headers.get('content-length'));if(n>200*1024*1024)throw Error('素材超过 200MB');blob=await r.blob();}if(!(blob instanceof Blob))throw Error('素材不可读');if(blob.size>200*1024*1024)throw Error('素材超过 200MB');return {status:'complete',algorithm:'SHA-256',hash:await digest(await blob.arrayBuffer()),bytes:blob.size,mime:blob.type};}catch(e){return {status:'unavailable',reason:String(e.message||e).slice(0,180)};}}
  async function verify(b,trustedRoot){try{if(b.schema!=='zy-canvas-ledger/2.0'||b.hashAlg!=='SHA-256'||!Array.isArray(b.events)||b.events.length>500||b.eventCount!==b.events.length)throw Error('格式、数量或算法不符');let prev='GENESIS';for(let i=0;i<b.events.length;i++){const e=b.events[i];if(Object.keys(e).sort().join()!=='at,hash,payload,prevHash,seq,session,type'||e.seq!==i+1||e.prevHash!==prev||!Number.isFinite(e.at)||typeof e.type!=='string'||typeof e.session!=='string'||!/^[a-f0-9]{64}$/.test(e.hash))throw Error('事件结构或链断裂 #'+(i+1));const {hash,...body}=e;if(await digest(canonical(body))!==hash)throw Error('内容校验失败 #'+e.seq);prev=hash;}if(prev!==b.finalHash)throw Error('最终摘要不符');if(trustedRoot&&trustedRoot!==prev)throw Error('与外部保留的摘要不符');return {valid:true,count:b.events.length,root:prev,externallyAnchored:!!trustedRoot};}catch(e){return {valid:false,reason:e.message};}}
  function create({onChange=()=>{},maxEvents=500}={}){
    let events=[],recording=false,session='',queue=Promise.resolve(),generation=0,reserved=0,error='';
    const snapshot=()=>({schema:'zy-canvas-ledger/2.0',hashAlg:'SHA-256',clock:'client-unverified',generatedAt:Date.now(),eventCount:events.length,events:copy(events),finalHash:events.at(-1)?.hash||'GENESIS'});
    function emit(){onChange({recording,pending:reserved,error,...snapshot()});}
    function enqueue(type,payload,prepare,force=false){
      if(!recording&&!force)return Promise.resolve(false);
      if(events.length+reserved>=maxEvents-(force?0:1)){error='已达记录上限，请停止、导出并清空';emit();return Promise.resolve(false);}
      let frozen;try{frozen=copy(payload??{});canonical(frozen);}catch(e){return Promise.reject(e);}
      const epoch=generation,at=Date.now(),sid=session;reserved++;const prep=prepare?Promise.resolve().then(prepare):Promise.resolve(null);prep.catch(()=>{});
      const task=queue.then(async()=>{try{const extra=await prep;if(epoch!==generation)return false;const body={seq:events.length+1,at,type:String(type).slice(0,100),session:sid,payload:extra?{...frozen,...extra}:frozen,prevHash:events.at(-1)?.hash||'GENESIS'};const hash=await digest(canonical(body));if(epoch!==generation)return false;events.push({...body,hash});return true;}finally{if(epoch===generation){reserved--;emit();}}});
      queue=task.catch(e=>{if(epoch===generation){error=e.message;recording=false;emit();}});emit();return task;
    }
    return {
      snapshot,isRecording:()=>recording,status:()=>({recording,pending:reserved,error}),
      start(consent){if(!consent)throw Error('请先明确同意记录提示词、参数及素材摘要');if(recording)return false;if(events.length+reserved>=maxEvents-2)throw Error('已达记录上限，请等待写入、导出并清空');if(!global.crypto?.subtle)throw Error('当前环境不支持 SHA-256');session=global.crypto.randomUUID();recording=true;return enqueue('session_start',{noticeVersion:2},null,true);},
      stop(){if(!recording)return queue;const p=enqueue('session_end',{},null,true);recording=false;emit();return p;},
      record:(t,p)=>enqueue(t,p),
      recordMaterials(t,materials,p={}){const refs=materials.slice(0,12).map(m=>({name:String(m.name||'asset'),source:m.source}));return enqueue(t,p,async()=>({materials:await Promise.all(refs.map(async m=>({name:m.name,...await fingerprint(m.source)})))}));},
      clear(){generation++;events=[];reserved=0;recording=false;queue=Promise.resolve();error='';emit();},
      async restore(b){if(recording||reserved)throw Error('录制中不能恢复');const r=await verify(b);if(!r.valid)throw Error(r.reason);events=copy(b.events);emit();},
      async flush(){await queue;return snapshot();},verify
    };
  }
  const api={canonical,digest,fingerprint,verify,create};global.ZYCreationLedgerCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
