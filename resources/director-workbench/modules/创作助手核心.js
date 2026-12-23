/* Original bounded scene-command planner. No generated code, filesystem paths or shell operations. */
(function(g){
 'use strict';
 const copy=x=>JSON.parse(JSON.stringify(x));
 const poses=['站立','对话','指向','挥手','抱臂','行走','坐姿','下蹲','双手举起','鞠躬','T姿势','A姿势','跑步','踢腿','伸展','舞蹈','单膝跪地','看手机','双手前伸','侧身回望','叉腰','低头','抬头'];
 const props=['方块','长方块','墙体','地台','门框','窗框','桌子','椅子','沙发','圆柱','球体','小汽车','大巴车','房屋','大楼','大厦','屋内平面图','树木','山体','湖泊','草地','太阳','月亮','马棚'];
 const ratios=['16:9','9:16','4:3','3:4','1:1','2:3','3:2','21:9'];
 const types=['actor.add','actor.move','actor.pose','prop.add','prop.move','camera.set','camera.save','timeline.duration','timeline.keyframe','scene.set'];
 function number(v,min,max){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('参数必须是 '+min+' 至 '+max+' 的有限数值');return v;}
 function text(v,max=80){if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f]/.test(v))throw Error('名称或目标无效');return v.trim();}
 function only(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('命令包含不支持的字段');}
 function normalize(value){
  only(value,['schema','title','note','ops','cinema','blocking','actionDuration','actionTempo']);if(value.schema!=='zy-creator-plan/1'||!Array.isArray(value.ops)||!value.ops.length||value.ops.length>24)throw Error('计划需包含 1–24 项受限操作');
  const plan={schema:value.schema,title:text(value.title,100),note:String(value.note||'').slice(0,800),ops:[]};
  if(value.actionDuration!==undefined)plan.actionDuration=number(value.actionDuration,.1,Number.MAX_SAFE_INTEGER/1000);if(value.actionTempo!==undefined)plan.actionTempo=number(value.actionTempo,.5,2);
  if(value.blocking!==undefined){if(!['chase','fight'].includes(value.blocking))throw Error('未知动作编排');plan.blocking=value.blocking;}
  if(value.cinema){const F=g.ZYFilmCore||(typeof require==='function'?require('./电影镜头设计.js'):null);if(!F)throw Error('电影镜头模块未加载');plan.cinema=F.validate(value.cinema);}
  for(const op of value.ops){only(op,['type','args']);if(!types.includes(op.type))throw Error('不允许的操作：'+String(op.type));const a=op.args;let out={};
   const fields={ 'actor.add':['name','x','z','height','yaw','pose'], 'actor.move':['target','x','z','lift','yaw','height'], 'actor.pose':['target','pose'], 'prop.add':['name','type','x','y','z','yaw','scale','sx','sy','sz'], 'prop.move':['target','x','y','z','yaw','scale','sx','sy','sz'], 'camera.set':['focal','distance','yaw','pitch','target'], 'camera.save':['name'], 'timeline.duration':['seconds'], 'timeline.keyframe':['time'], 'scene.set':['ratio','environment'] }[op.type];only(a,fields);
   for(const [k,v] of Object.entries(a)){
    if(['name','target'].includes(k)&&!(op.type==='camera.set'&&k==='target'))out[k]=text(v,k==='name'?30:100);
    else if(k==='pose'){if(!poses.includes(v))throw Error('未知姿势');out[k]=v;}
    else if(k==='type'){if(!props.includes(v))throw Error('未知道具');out[k]=v;}
    else if(k==='ratio'){if(!ratios.includes(v))throw Error('未知比例');out[k]=v;}
    else if(k==='environment'){if(!['studio','day','clean'].includes(v))throw Error('未知环境');out[k]=v;}
    else if(k==='target'){if(!Array.isArray(v)||v.length!==3)throw Error('相机目标需三个坐标');out[k]=v.map(n=>number(n,-9999,9999));}
    else {const range=k==='focal'?[18,120]:k==='distance'?[.1,9999]:k==='height'?[.5,1.5]:k==='lift'?[0,9999]:['scale','sx','sy','sz'].includes(k)?[.01,1000]:k==='yaw'?[-360,360]:k==='pitch'?[-85,85]:['time','seconds'].includes(k)?[0,Number.MAX_SAFE_INTEGER/1000]:[-9999,9999];out[k]=number(v,...range);}
   }
   for(const required of op.type==='actor.add'?['name']:op.type==='prop.add'?['type']:op.type==='actor.pose'?['target','pose']:['actor.move','prop.move'].includes(op.type)?['target']:op.type==='camera.save'?['name']:op.type==='timeline.duration'?['seconds']:op.type==='timeline.keyframe'?['time']:[])if(!Object.hasOwn(out,required))throw Error('缺少参数：'+required);
   if(!Object.keys(out).length)throw Error('命令参数不能为空');plan.ops.push({type:op.type,args:out});
  }return plan;
 }
 function capture(s,t){return{...copy(s.camera),t,actors:copy(s.actors),props:copy(s.props),crowd:copy(s.crowd||{enabled:false})};}
 function fingerprint(s){const v=copy(s);delete v.referenceAssetId;delete v.backgroundAssetId;for(const a of v.actors||[])delete a.elevation;for(const p of v.props||[])delete p.supportY;const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;return JSON.stringify(canonical(v));}
 function apply(scene,value,idFactory=()=>g.crypto.randomUUID()){
  if(scene?.version!==3||!Array.isArray(scene.actors)||!Array.isArray(scene.props)||!scene.camera)throw Error('请先打开有效导演台场景');const s=copy(scene),plan=normalize(value),labels=[];if(s.activeTake&&plan.ops.some(o=>['actor.move','actor.pose','prop.move','camera.set','timeline.duration','timeline.keyframe'].includes(o.type)))throw Error('当前使用录制片段，请先在导演台切换到关键帧模式；未改写原始录制');
  const find=(kind,target)=>{const compact=t=>String(t).replace(/\s+/g,'').toLowerCase();const list=s[kind].filter(v=>v.id===target||compact(v.name||v.type)===compact(target));if(list.length!==1)throw Error('目标不存在或重名：'+target);return list[0];};
  for(const {type,args:a} of plan.ops){
   if(type==='actor.add'){if(s.actors.length>=12)throw Error('人物上限为 12');if(s.actors.some(v=>v.name===a.name))throw Error('人物名称重复，请换名');s.actors.push({id:idFactory(),name:a.name,x:a.x??0,z:a.z??0,lift:0,yaw:(a.yaw||0)*Math.PI/180,height:a.height||1,pose:a.pose||'站立',joints:{},color:['#34c8e8','#a38aff','#f5ba64','#71dba8'][s.actors.length%4]});}
   else if(type==='actor.move'||type==='prop.move'){const item=find(type.startsWith('actor')?'actors':'props',a.target);for(const[k,v]of Object.entries(a))if(k!=='target')item[k]=k==='yaw'?v*Math.PI/180:v;}
   else if(type==='actor.pose'){const item=find('actors',a.target);item.pose=a.pose;item.joints={};delete item.rootY;}
   else if(type==='prop.add'){if(s.props.length>=24)throw Error('道具上限为 24');s.props.push({id:idFactory(),name:a.name||a.type,type:a.type,x:a.x??0,y:a.y??0,z:a.z??0,yaw:(a.yaw||0)*Math.PI/180,scale:a.scale||1,sx:a.sx||1,sy:a.sy||1,sz:a.sz||1});}
   else if(type==='camera.set'){for(const[k,v]of Object.entries(a))s.camera[k]=['yaw','pitch'].includes(k)?v*Math.PI/180:copy(v);s.activeCameraId=null;}
   else if(type==='camera.save'){s.cameras=s.cameras||[];const item=s.cameras.find(v=>v.name===a.name);if(item)item.camera=copy(s.camera);else{if(s.cameras.length>=12)throw Error('命名机位上限为 12');s.cameras.push({id:idFactory(),name:a.name,camera:copy(s.camera)});}}
   else if(type==='timeline.duration'){if(a.seconds<.1)throw Error('时长至少 0.1 秒');if((s.frames||[]).some(f=>f.t>a.seconds))throw Error('已有关键帧超出此时长，请先在时间线调整');s.duration=a.seconds;}
   else if(type==='timeline.keyframe'){if(a.time>(s.duration||6))throw Error('关键帧超出时长');if(s.activeTake)throw Error('正在使用录制片段，请先切换为关键帧时间线');s.frames=s.frames||[];const i=s.frames.findIndex(f=>Math.abs(f.t-a.time)<.001);if(i>=0)s.frames[i]=capture(s,a.time);else{if(s.frames.length>=30)throw Error('关键帧上限为 30');s.frames.push(capture(s,a.time));}s.frames.sort((a,b)=>a.t-b.t);}
   else if(type==='scene.set')Object.assign(s,a);
   labels.push(describe({type,args:a}));
  }if(plan.blocking){const B=g.ZYActionBlocking||(typeof require==='function'?require('./动作分镜编排.js'):null);if(!B)throw Error('动作模块未加载');const A=g.ZYActionClips||(typeof require==='function'?require('./行动片段引擎.js'):null);const take=A.create(s,plan.blocking,idFactory(),plan.actionDuration??20,plan.actionTempo??1.15);s.takes=[...(s.takes||[]),take];s.activeTake=take.id;s.keyDuration=s.duration;s.duration=take.duration;}if(plan.cinema){s.cinema=copy(plan.cinema);for(const shot of s.cinema.shots)shot.subjectIds=shot.subjectIds.map(id=>id.startsWith('planned-actor-')?s.actors[Number(id.slice(14))]?.id||id:id);}return{scene:s,plan,labels};
 }
 function describe({type,args:a}){const n={'actor.add':'添加人物','actor.move':'调整人物','actor.pose':'设置姿势','prop.add':'添加道具','prop.move':'调整道具','camera.set':'调整镜头','camera.save':'保存机位','timeline.duration':'设置时长','timeline.keyframe':'记录关键帧','scene.set':'调整场景'};return n[type]+'：'+Object.entries(a).map(([k,v])=>k+'='+JSON.stringify(v)).join('，');}
 function local(prompt,scene){
  prompt=text(prompt,2000);const ops=[],add=(type,args)=>ops.push({type,args}),trim=s=>s.replace(/\s+/g,''),actors=scene.actors||[];
  if(/跑步追逐|跑步预演|奔跑分镜|打斗分镜|双人攻防|格挡分镜/.test(prompt)){const F=g.ZYFilmCore||(typeof require==='function'?require('./电影镜头设计.js'):null);return normalize(F.toPlan(scene,{type:/跑步|奔跑/.test(prompt)?'chase':'fight',brief:prompt,duration:+(prompt.match(/(\d+(?:\.\d+)?)\s*秒/)?.[1]||20)}));
  }else if(/双人对话.*三机位|三机位.*双人对话/.test(prompt)){
   const F=g.ZYFilmCore||(typeof require==='function'?require('./电影镜头设计.js'):null);if(!F)throw Error('电影镜头模块未加载');return normalize(F.toPlan(scene,{type:'dialogue',brief:prompt}));
  }else if(/九种构图|9种构图|九构图|九宫格分镜|情绪分镜|情绪缓推|空间揭示|产品分镜|产品展示镜头|动作分镜|侧向跟拍/.test(prompt)){
   const type=/九种构图|9种构图|九构图|九宫格/.test(prompt)?'explore':/情绪/.test(prompt)?'emotion':/产品/.test(prompt)?'product':/动作|跟拍/.test(prompt)?'action':'reveal';const F=g.ZYFilmCore||(typeof require==='function'?require('./电影镜头设计.js'):null);return normalize(F.toPlan(scene,{type,brief:prompt}));
  }else{
   const focal=/(?:焦距\s*|)(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i.exec(prompt),distance=/(?:镜头距离|距离)\s*(\d+(?:\.\d+)?)\s*米/.exec(prompt),duration=/(?:时长|持续)\s*(\d+(?:\.\d+)?)\s*秒/.exec(prompt),ratio=ratios.find(r=>prompt.includes(r));
   if(duration)add('timeline.duration',{seconds:+duration[1]});if(ratio)add('scene.set',{ratio});if(focal||distance)add('camera.set',{...(focal?{focal:+focal[1]}:{}),...(distance?{distance:+distance[1]}:{})});
   const list=[...actors].sort((a,b)=>b.name.length-a.name.length);for(const actor of list){const index=trim(prompt).indexOf(trim(actor.name));if(index<0)continue;const part=trim(prompt).slice(index+trim(actor.name).length).split(/[，,；;。]/)[0],pose=poses.slice().sort((a,b)=>b.length-a.length).find(p=>part.includes(p));if(pose)add('actor.pose',{target:actor.id,pose});const move=/向(左|右|前|后)(?:移动)?(\d+(?:\.\d+)?)米/.exec(part);if(move){const d=+move[2],dir=move[1];add('actor.move',{target:actor.id,...(['左','右'].includes(dir)?{x:actor.x+(dir==='左'?-d:d)}:{z:actor.z+(dir==='前'?-d:d)})});}const yaw=/(?:朝向|转向)(-?\d+(?:\.\d+)?)度/.exec(part);if(yaw)add('actor.move',{target:actor.id,yaw:+yaw[1]});}
   for(const type of props.slice().sort((a,b)=>b.length-a.length))if(new RegExp('(?:添加|加入|放置)(?:一个|一辆|一棵|一张|一把|一座)?'+type).test(prompt))add('prop.add',{type,x:0,y:0,z:-2});
   const person=/(?:添加|加入)(\d+|一|两|二)?(?:个)?(?:人物|角色)/.exec(prompt);if(person){const n=person[1]?({一:1,两:2,二:2}[person[1]]||Number(person[1])):1;if(n>12)throw Error('人物上限为 12');for(let i=0;i<n;i++)add('actor.add',{name:'人物 '+(actors.length+i+1),x:actors.length+i,z:0});}
   if(/推近预演|推镜预演/.test(prompt)){const end=+(prompt.match(/推近到\s*(\d+(?:\.\d+)?)/)?.[1]||Math.max(1,scene.camera.distance*.65)),seconds=duration?+duration[1]:Math.max(6,scene.duration||6);if(!duration)add('timeline.duration',{seconds});add('timeline.keyframe',{time:0});add('camera.set',{distance:end});add('timeline.keyframe',{time:seconds});}
   const name=/(?:保存机位|保存镜头)[：:\s]*(.{1,30})$/.exec(prompt);if(name)add('camera.save',{name:name[1]});
  }
  if(!ops.length)throw Error('本机模式尚不理解这句话。可用“双人对话三机位”“角色 A 挥手，焦距50mm”“添加椅子”“推近预演，时长6秒”，或连接模型生成计划。');
  return normalize({schema:'zy-creator-plan/1',title:prompt.slice(0,60),note:'由本机受限规则解析；不是大模型推理。计划不会删除已有对象。',ops});
 }
 const api={normalize,apply,local,fingerprint,describe,poses,props,ratios,types};g.ZYCreatorCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
