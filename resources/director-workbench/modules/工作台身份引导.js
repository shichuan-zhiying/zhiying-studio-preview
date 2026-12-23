/* Set a browser workspace before any project store opens. Guest data retains its original keys. */
(function(){
 'use strict';const identity=window.ZYIdentity;
 if(identity?.id&&/^[a-f0-9-]{36}$/.test(identity.id)){
  const prefix='studio-user-'+identity.id+':',proto=Storage.prototype,old={get:proto.getItem,set:proto.setItem,remove:proto.removeItem,key:proto.key,length:Object.getOwnPropertyDescriptor(proto,'length').get};
  const keys=store=>{const all=[];for(let i=0,n=old.length.call(store);i<n;i++){const k=old.key.call(store,i);if(k?.startsWith(prefix))all.push(k);}return all;};
  proto.getItem=function(k){return old.get.call(this,prefix+String(k));};proto.setItem=function(k,v){return old.set.call(this,prefix+String(k),v);};proto.removeItem=function(k){return old.remove.call(this,prefix+String(k));};proto.clear=function(){for(const k of keys(this))old.remove.call(this,k);};proto.key=function(i){return keys(this)[Number(i)]?.slice(prefix.length)||null;};Object.defineProperty(proto,'length',{get(){return keys(this).length;},configurable:true});
  const open=indexedDB.open.bind(indexedDB),remove=indexedDB.deleteDatabase.bind(indexedDB);indexedDB.open=(name,...args)=>open(prefix+name,...args);indexedDB.deleteDatabase=name=>remove(prefix+name);
 }
 window.ZYAccountProfile={get:()=>identity?.profile?{...identity.profile,userId:identity.id}:null,defaultRights(){const p=identity?.profile;return p?.prefill&&p.rightsName?{author:p.rightsName,source:'',license:'',scope:'',review:'pending',prefill:{userId:identity.id,at:Date.now(),noticeVersion:p.noticeVersion}}:{author:'',source:'',license:'',scope:'',review:'pending'};},open:()=>location.href='./账户.html'};
})();
