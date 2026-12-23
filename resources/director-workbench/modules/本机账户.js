(function(){
 'use strict';const $=id=>document.getElementById(id);let mode='login',busy=false;
 const status=t=>$('accountStatus').textContent=t;
 async function request(action,body){const r=await fetch('/api/account/v1/'+action,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),v=await r.json();if(!r.ok)throw Error(v.error||'账号请求失败');return v;}
 function switchMode(v){mode=v;$('registration').hidden=mode!=='register';$('displayName').required=$('noticeAccepted').required=mode==='register';$('accountTitle').textContent=mode==='register'?'创建本机账号':'登录本机账号';$('submit').textContent=mode==='register'?'注册并进入':'登录';$('password').autocomplete=mode==='register'?'new-password':'current-password';status('');}
 document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>switchMode(b.dataset.mode));
 const guard=fn=>async e=>{e?.preventDefault();if(busy)return;busy=true;$('submit').disabled=true;try{await fn();}catch(e){status(e.message);}finally{busy=false;$('submit').disabled=false;}};
 $('accountForm').onsubmit=guard(async()=>{status('正在验证…');await request(mode,{username:$('username').value,password:$('password').value,displayName:$('displayName').value,rightsName:$('rightsName').value,entity:$('entity').value,prefill:$('prefill').checked,noticeAccepted:$('noticeAccepted').checked});location.replace('./');});
 $('logout').onclick=guard(async()=>{await request('logout',{});location.replace('./');});
 $('profileForm').onsubmit=guard(async()=>{await request('profile',{displayName:$('profileDisplay').value,rightsName:$('profileRights').value,entity:$('profileEntity').value,prefill:$('profilePrefill').checked});status('资料已保存；新镜头使用新申报名称，历史镜头保持原记录。');});
 request('me').then(v=>{status('');if(!v.user){$('accountForm').hidden=false;return;}$('accountForm').hidden=true;$('logged').hidden=false;$('currentUser').textContent=v.user.username;const p=v.user.profile;$('profileDisplay').value=p.displayName;$('profileRights').value=p.rightsName;$('profileEntity').value=p.entity;$('profilePrefill').checked=!!p.prefill;}).catch(e=>status('本机服务未连接：'+e.message));
})();
