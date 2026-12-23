/* Original geometric shot planner. Reference links are research, not bundled third-party prompts. */
(function(g){
 'use strict';
 const clone=x=>JSON.parse(JSON.stringify(x)),rad=x=>x*Math.PI/180,deg=x=>x*180/Math.PI;
 const presets=[
  {id:'dialogue',name:'双人对话 · 建立与正反打',description:'双人关系镜头、越肩看 A、越肩看 B，保持同一侧轴线。'},
  {id:'emotion',name:'情绪揭示 · 缓推与反应',description:'空间关系 → 缓慢靠近 → 留出反应，减少无目的环绕。'},
  {id:'reveal',name:'空间揭示 · 拉开与俯瞰',description:'先给局部，再交代人物和环境尺度，最后落到空间关系。'},
  {id:'chase',name:'跑步追逐 · 路线与步态',description:'曲线跑动、交替步态与制动；默认20秒，可自定义并持续预演，保留旧关键帧。'},
  {id:'fight',name:'双人攻防 · 起势与回应',description:'交替进攻、防守回应与重心变化；默认20秒，支持12–30秒与自定义时长。'},
  {id:'action',name:'动作调度 · 全景与侧跟',description:'先看清行动方向，再侧向跟随，最后保留动作结果。'},
  {id:'product',name:'产品展示 · 全貌与材质',description:'全貌、受控小角度环绕、细节；围绕已有道具建镜头。'},
  {id:'explore',name:'同场景九种构图',description:'围绕同一主体比较景别、镜头高度、前景与负空间。'}
 ];
 const looks={natural:{name:'自然写实',light:'窗侧大面积柔光作为主光，暗侧保留层次，背景实用光与主体分离，高光不过曝',color:'低饱和中性色，肤色保持自然，少量暖色实用光作为视觉锚点'},noir:{name:'悬疑低调',light:'侧后方窄束主光勾勒轮廓，暗侧保留少量环境反射，光源方向在所有镜头保持一致',color:'克制的冷灰环境与少量暖光对比，暗部保留可辨识细节'},soft:{name:'柔和情绪',light:'柔和侧逆光，低反差环境补光，眼神光细小且稳定，背景亮度低于人物',color:'柔和暖灰与轻微冷色阴影，高光渐进过渡，不以泛黄代替情绪'}};
 const finite=(n,a,b)=>typeof n==='number'&&Number.isFinite(n)&&n>=a&&n<=b;
 function camera(v){if(!v||!['yaw','pitch','distance','focal'].every(k=>finite(v[k],k==='distance'?.1:k==='focal'?18:-20,k==='distance'?9999:k==='focal'?120:20))||!Array.isArray(v.target)||v.target.length!==3||!v.target.every(n=>finite(n,-9999,9999)))throw Error('电影机位数据无效');return clone(v);}
 function validate(v){
  if(!v||v.schema!=='zy-film-plan/1'||!presets.some(p=>p.id===v.type)||!looks[v.look]||typeof v.title!=='string'||v.title.length>100||typeof v.brief!=='string'||v.brief.length>2000||!['16:9','9:16','4:3','3:4','1:1','2:3','3:2','21:9'].includes(v.ratio)||!Array.isArray(v.shots)||v.shots.length<1||v.shots.length>9)throw Error('电影分镜格式无效');
  const keys=new Set();let duration=0;
  for(const s of v.shots){if(!s||typeof s.id!=='string'||!/^[\w-]{1,60}$/.test(s.id)||keys.has(s.id)||!finite(s.seconds,.1,Number.MAX_SAFE_INTEGER/1000)||!Array.isArray(s.subjectIds)||s.subjectIds.length>12||s.subjectIds.some(x=>typeof x!=='string'||x.length>100))throw Error('电影分镜条目无效');keys.add(s.id);camera(s.camera);camera(s.endCamera);for(const k of ['name','movement','story','composition','lighting','performance','prompt'])if(typeof s[k]!=='string'||!s[k].trim()||s[k].length>(k==='prompt'?6000:1000))throw Error('电影分镜字段缺失：'+k);duration+=s.seconds;}
  if(!finite(v.duration,.1,Number.MAX_SAFE_INTEGER/1000)||Math.abs(duration-v.duration)>.01)throw Error('分镜总时长不一致');
  if(JSON.stringify(v).length>100000)throw Error('电影分镜数据过大');return clone(v);
 }
 function position(c){const a=Math.cos(c.pitch)*c.distance;return[c.target[0]+Math.sin(c.yaw)*a,c.target[1]+Math.sin(c.pitch)*c.distance,c.target[2]+Math.cos(c.yaw)*a];}
 function aim(pos,target,focal){const x=pos[0]-target[0],y=pos[1]-target[1],z=pos[2]-target[2];return{yaw:Math.atan2(x,z),pitch:Math.atan2(y,Math.hypot(x,z)),distance:Math.max(.1,Math.hypot(x,y,z)),focal,target:target.map(n=>Math.max(-9999,Math.min(9999,n)))};}
 function sensor(ratio){const [w,h]=ratio.split(':').map(Number),a=w/h;return{w:35*Math.min(a,1),h:35/Math.max(a,1)};}
 function distanceFor(height,focal,ratio,fill=.75){return Math.max(.6,height*focal/(sensor(ratio).h*fill));}
 function eye(a){return[a.x,(a.lift||0)+(a.elevation||0)+1.58*(a.height||1),a.z];}
 function make(scene,{type='dialogue',brief='',look='natural',ratio=scene.ratio||'16:9',duration=20,tempo=1.15}={}){
  if(!presets.some(p=>p.id===type)||!looks[look])throw Error('请选择有效镜头方案');
  const actors=scene.actors||[],props=scene.props||[],a=actors[0],b=actors[1];
  if(['dialogue','fight'].includes(type)&&actors.length<2)throw Error('双人正反打需要两个角色，请先添加人物');
  if(!a&&!props.length)throw Error('请先添加人物或道具，镜头需要明确主体');
  if(type==='product'&&!props.length)throw Error('产品镜头需要先添加一个道具');
  const primary=type==='product'?props[0]:(a||props[0]),isActor=actors.includes(primary),height=isActor?1.75*(primary.height||1):Math.max(.6,(primary.scale||1)*(primary.sy||1)*1.2),base=isActor?eye(primary):[primary.x,(primary.y||0)+height*.5,primary.z],focus=[base[0],base[1]-.3*height,base[2]],shots=[];
  function add(name,pos,target,focal,seconds,story,composition,movement,endPos,performance){const c=aim(pos,target,focal),end=aim(endPos||pos,target,focal);shots.push({id:'film-'+type+'-'+(shots.length+1),name,seconds,camera:c,endCamera:end,subjectIds:isActor?[primary.id]:[],movement,story,composition,lighting:looks[look].light,performance:performance||'保持既定人物身份、道具和事件；让目光与动作有明确对象',prompt:''});}
  const p=(x,y,z)=>[focus[0]+x,focus[1]+y,focus[2]+z];
  if(type==='chase'){
   const forward=[Math.sin(a.yaw||0),Math.cos(a.yaw||0)],side=[forward[1],-forward[0]],lead=b?((b.x-a.x)*forward[0]+(b.z-a.z)*forward[1])*.5:0,v=(along,height,off,advance=0)=>[a.x+forward[0]*(along+advance)+side[0]*off,height,a.z+forward[1]*(along+advance)+side[1]*off];
   add('01 路线与起跑',v(-2,1.5,6),focus,35,1.5,'先交代前进方向和可用路线','全身与脚底可见，行动方向留白','固定观察，身体先完成起跑');
   add('02 侧跟 · 交替腾空',v(0,1.15,6.5,1),[a.x+forward[0]*(2+lead),1,a.z+forward[1]*(2+lead)],40,3,'让观众看清脚步支撑、摆腿与手臂反向摆动','侧向中全景保留身体完整轮廓','相机沿同一前进方向侧跟，人物继续行动',v(0,1.15,6.5,4));shots.at(-1).endCamera=aim(v(0,1.15,6.5,4),[a.x+forward[0]*(5+lead),1,a.z+forward[1]*(5+lead)],40);
   add('03 制动与结果',v(1,1.4,6.5,5),[a.x+forward[0]*(6+lead),1,a.z+forward[1]*(6+lead)],40,1.5,'让减速和最终位置成为下一镜头依据','保留落脚点与终点地标','固定，留出收势');
  }else if(type==='fight'){
   const dx=b.x-a.x,dz=b.z-a.z,len=Math.hypot(dx,dz)||1,u=[dx/len,dz/len],n=[-u[1],u[0]],center=[a.x+u[0]*.5,1,a.z+u[1]*.5];
   add('01 攻防关系 · 起势',[center[0]+n[0]*5,1.5,center[2]+n[1]*5],center,35,1.25,'先读清两人站位、防线和入距','双人全身，脚底和双方手臂可见','固定，进攻方入距与防守方准备同时成立',null,'一人试探前伸，另一人守住手部防线；不凭空换位');
   add('02 交锋 · 斜侧观察',[a.x-u[0]*2+n[0]*3,1.25,a.z-u[1]*2+n[1]*3],center,50,1,'观察手臂接近防线与接收方回应','斜侧中景，进攻手臂与防守躯干保持分离','小幅侧移，不用晃动掩盖动作',null,'进攻到达有效范围后，防守方偏转、转体并后撤');
   add('03 回应与距离变化',[center[0]+u[0]*2+n[0]*4,1.65,center[2]+u[1]*2+n[1]*4],center,50,1.5,'确认防守回应造成的距离变化','保留双方躯干与脚步，接同一次交锋','同侧换位观察，不重播起手');
   add('04 收势与新状态',[center[0]+n[0]*5,1.3,center[2]+n[1]*5],center,40,2.25,'交锋结束后看到制动与恢复','双人中全景，关系仍可辨认','固定，保留结果而非英雄持姿');
  }else if(type==='dialogue'){
   const ae=eye(a),be=eye(b),dx=b.x-a.x,dz=b.z-a.z,span=Math.hypot(dx,dz);if(span<.45)throw Error('两个人物距离过近，先拉开至少 0.45 米再设计正反打');
   const u=[dx/span,dz/span],n=[-u[1],u[0]],mid=[(ae[0]+be[0])/2,(ae[1]+be[1])/2-.35,(ae[2]+be[2])/2],wide=Math.max(distanceFor(Math.max(1.9,span*.65),35,ratio,.65),(span+1.3)*35/(sensor(ratio).w*.8));
   add('01 建立关系 · 双人中全景',[mid[0]+n[0]*wide,mid[1]+.15,mid[2]+n[1]*wide],mid,35,3,'交代两人的距离、站位与对话轴线','两人分居画面两侧，头顶留白克制，保留中间的对话空间','固定机位，先让观众理解空间',null,'一人说话，另一人先听；避免两人同时反复挥手');
   function reverse(subject,other,label){const se=eye(subject),oe=eye(other),vx=other.x-subject.x,vz=other.z-subject.z,d=Math.hypot(vx,vz),unit=[vx/d,vz/d],focal=65,behind=Math.max(.8,distanceFor(.95,focal,ratio,.75)-d),pos=[other.x+unit[0]*behind+n[0]*1.20,oe[1]-.05,other.z+unit[1]*behind+n[1]*1.20],target=[se[0],se[1]-.12,se[2]],end=pos.map((v,i)=>v+(target[i]-v)*.06);
    add(label,pos,target,focal,3,'把注意力转向'+subject.name+'的发言或反应','对方肩背形成前景，主体眼线位于上三分区，保留朝向对手的视线空间','过肩镜头，后半段克制推进 6%，不越过对话轴线',end,subject.name+'朝向'+other.name+'；说话与倾听交替，结束后保留短暂反应');shots.at(-1).subjectIds=[subject.id];
   }shots[0].subjectIds=[a.id,b.id];reverse(a,b,'02 越肩看 '+a.name);reverse(b,a,'03 越肩看 '+b.name);
  }else if(type==='explore'){
   const d=distanceFor(height,35,ratio,.65),views=[['环境与主体',24,0,.1,d*1.35,'让空间先于人物被感知'],['三分中景',50,.3,0,d*.95,'主体偏置，给行动方向留空间'],['低机位力量',28,.2,-.7,d*.7,'前景尺度与上方空间形成压力'],['高角度孤立',40,.2,1.6,d*.8,'人物与地面关系传达孤立'],['紧凑反应',85,.35,.2,d*.7,'让细微反应成为信息中心'],['侧面观察',65,1.35,.1,d,'侧面轮廓与视线指向画外'],['环境留白',35,-.5,.2,d*1.7,'主体占比较小，让空间承担叙事'],['前景与纵深',40,-.65,.05,d,'利用场景已有前景制造层次，不凭空添加道具'],['俯瞰关系',28,.2,2,d*.65,'从高处阅读行动路线与空间关系']];
   for(const[name,f,y,pitch,r,story]of views){const pos=p(Math.sin(y)*r,pitch,Math.cos(y)*r);add(String(shots.length+1).padStart(2,'0')+' '+name,pos,focus,f,2,story,'保持同一场景、主体和事件；用景别与高度制造差异','固定机位；该组用于构图比较');}
  }else{
   const d=distanceFor(height,40,ratio,.75),close=distanceFor(height*.55,65,ratio,.75),z=Math.max(.8,d);
   if(type==='emotion'){
    add('01 关系与距离',p(-.5,.15,z*1.3),focus,40,3,'先交代人物所处的关系和处境','保留环境线索，不急于贴脸','固定观察');
    add('02 缓推 · 情绪靠近',p(.3,.18,z),[base[0],base[1]-.14,base[2]],65,4,'只在情绪转折时靠近人物','眼线靠近上三分区，保留视线方向空间','匀缓推近，起止各留缓冲',p(.24,.16,z*.78),'目光先停顿，再转向既定对象；不要无缘由抬手');
    add('03 反应与停留',p(.45,.2,close),[base[0],base[1]-.12,base[2]],85,3,'结束动作后让反应被看见','靠近人物但不切掉重要表情','固定，尾部留出反应时间');
   }else if(type==='reveal'){
    add('01 局部线索',p(.2,.05,close),focus,65,3,'先给局部，不提前泄露完整空间','近景保留可辨认的材料和空间线索','固定');
    add('02 拉开揭示',p(0,.2,z),focus,35,4,'拉开后揭示主体与环境的关系','主体与背景同时具有可读性','平稳拉远并略抬高',p(0,.8,z*1.7));
    add('03 高位空间关系',p(z*.5,z*.9,z*1.3),focus,28,3,'让观众理解行动路线与空间尺度','避免无意义超远景，主体仍可辨认','固定俯看');
   }else if(type==='action'){
    add('01 行动方向',p(-z*.35,.15,z*1.25),focus,35,3,'先建立人物与目标的位置关系','保留即将进入的行动空间','固定，动作从清晰姿势开始');
    add('02 侧向跟拍',p(-z*.45,.15,z),focus,40,4,'摄影机陪伴动作而非抢夺注意力','主体保持可读，背景产生横向视差','侧移，保持目标与高度连续',p(z*.45,.15,z));
    add('03 动作结果',p(.4,.2,close),focus,65,3,'确认动作造成的结果与反应','沿用前镜头的运动方向与场景事实','减速后停住');
   }else{
    add('01 产品全貌',p(-z*.2,.3,z*1.2),focus,50,3,'建立物体轮廓与用途','完整展示关键轮廓，不裁掉核心结构','固定');
    add('02 小角度环绕',p(-z*.4,.25,z),focus,65,4,'用可控视差解释体积与材质','主体大小稳定，背景简洁','环绕小角度，避免无目的整圈旋转',p(z*.4,.25,z));
    add('03 材质细节',p(.25,.15,close),focus,85,3,'结束在最有识别力的细节','细节与前镜头同一物体、同一材质','固定，尾部留白便于剪辑');
   }
  }
  if(['chase','fight'].includes(type)){
   if(!Number.isFinite(duration)||duration<1||duration>Number.MAX_SAFE_INTEGER/1000)throw Error('预演时长无效');
   if(duration>=12){const base=shots.map(clone),order=type==='fight'?[0,1,2,1,2,3]:[0,1,1,2,2],names=type==='fight'?['关系与入距','低位观察进攻','防守回应','换位与防线','连续交锋','结果与制动']:['路线与起跑','侧向跟随','斜前方速度关系','高位观察路线','减速与落点'];shots.length=0;for(let i=0;i<order.length;i++){const shot=clone(base[order[i]]);shot.id='film-'+type+'-'+(i+1);shot.name=String(i+1).padStart(2,'0')+' '+names[i];shot.seconds=1;shots.push(shot);}}
   const weights=type==='fight'&&shots.length===6?[.10,.15,.15,.20,.25,.15]:shots.length===5?[.12,.22,.24,.24,.18]:shots.map(s=>s.seconds/shots.reduce((n,s)=>n+s.seconds,0));let start=0,sum=0;
   for(let i=0;i<shots.length;i++){sum+=weights[i];let end=i===shots.length-1?duration:duration*sum;if(type==='fight'&&shots.length===6&&i<shots.length-1){const beat=1.35/tempo;end=.7+Math.round((end-.7)/beat)*beat+beat*.34;end=Math.max(start+.5,Math.min(duration-(shots.length-i-1)*.5,end));}shots[i].seconds=end-start;start=end;}
  }
  if(['chase','fight'].includes(type)){
   const A=g.ZYActionClips||(typeof require==='function'?require('./行动片段引擎.js'):null);if(!A)throw Error('持续行动模块未加载');
   const clip=A.normalize({type:'procedural',schema:'zy-action-clip/1',id:'film-geometry',kind:type,duration,tempo,source:{actors:scene.actors,props:scene.props||[],camera:scene.camera,crowd:scene.crowd||{enabled:false}}});let start=0;
   shots.forEach((shot,i)=>{shot.camera=A.cameraAt(clip,start,i,ratio);shot.endCamera=A.cameraAt(clip,start+shot.seconds,i,ratio);shot.subjectIds=actors.slice(0,2).map(a=>a.id);shot.movement=type==='chase'?'摄影机稳定跟随人物路线，以人物中心与行动朝向计算机位；切点硬切，镜内不随机晃动':'摄影机保持攻防轴线同侧，以人物中心稳定观察；在交锋与回应间切换景别';shot.performance=type==='chase'?'起跑逐渐加速，左右脚交替支撑与腾空，摆臂与前伸腿反向；转弯保持编队间距，有限片段末尾减速':'交替进攻与回应；起手后接防守、回收与重心转移，双脚维持地面关系；有限片段末尾收势';start+=shot.seconds;});
  }
  const film={schema:'zy-film-plan/1',type,title:presets.find(p=>p.id===type).name,brief:String(brief||'沿用当前镜头的场景与事件').slice(0,2000),look,ratio,duration:shots.reduce((n,s)=>n+s.seconds,0),shots};
  for(const shot of shots){const pos=position(shot.camera),end=position(shot.endCamera);shot.prompt=`创作事实：${film.brief}。镜头 ${shot.name}，持续 ${Number(shot.seconds.toFixed(3))} 秒，画幅 ${ratio}。叙事目的：${shot.story}。摄影：全画幅等效 ${shot.camera.focal}mm；机位高度 ${pos[1].toFixed(2)} 米，距观察目标 ${shot.camera.distance.toFixed(2)} 米；${shot.composition}。运镜：${shot.movement}；起点 [${pos.map(n=>n.toFixed(2)).join(', ')}]，终点 [${end.map(n=>n.toFixed(2)).join(', ')}] 米。表演：${shot.performance}。光线：${shot.lighting}。色彩：${looks[look].color}。连续性：保持已给人物身份、道具、空间位置、光源方向和视线关系，镜头切换不能凭空增减物体。质感：自然材料细节与柔和高光过渡，运动具有惯性；不添加海报文字，不用随机晃动或无理由变焦。白模预演仅校验调度与构图，灯光、材质、景深要求用于后续制作。`;}
  return validate(film);
 }
 function toPlan(scene,options={}){
  const virtual=clone(scene),add=[];if(['dialogue','fight'].includes(options.type||'dialogue')&&virtual.actors.length<2){for(let i=virtual.actors.length;i<2;i++){const a={id:'planned-actor-'+i,name:'角色 '+String.fromCharCode(65+i),x:i?1:-1,z:0,height:1,lift:0,yaw:0,pose:'对话'};virtual.actors.push(a);add.push({type:'actor.add',args:{name:a.name,x:a.x,z:a.z,pose:'对话'}});}}
  const cinema=make(virtual,options),ops=[...add];
  if(cinema.type==='dialogue'){const[a,b]=virtual.actors;for(const[item,other]of [[a,b],[b,a]]){ops.push({type:'actor.move',args:{target:item.name,yaw:deg(Math.atan2(other.x-item.x,other.z-item.z))}});ops.push({type:'actor.pose',args:{target:item.name,pose:'对话'}});}}
  for(const shot of cinema.shots){const c=shot.camera;ops.push({type:'camera.set',args:{...c,yaw:deg(c.yaw),pitch:deg(c.pitch)}});ops.push({type:'camera.save',args:{name:shot.name.slice(0,30)}});}
  const c=cinema.shots[0].camera;ops.push({type:'camera.set',args:{...c,yaw:deg(c.yaw),pitch:deg(c.pitch)}});
  return{schema:'zy-creator-plan/1',title:cinema.title,note:'原创本机镜头设计；保留原有动作关键帧。执行后显示机位卡片，可点击切换、播放分镜和导出预演视频。电影质感仍需素材、表演、光照与后续生成共同完成。',ops,cinema,...(['chase','fight'].includes(cinema.type)?{blocking:cinema.type,actionDuration:cinema.duration,actionTempo:options.tempo??1.15}:{})};
 }
 function sample(film,time){const v=validate(film);if(!Number.isFinite(time))throw Error('分镜时间必须是有限数值');time=Math.max(0,Math.min(v.duration,time));let start=0,index=v.shots.length-1;for(let i=0;i<v.shots.length;i++){if(time<start+v.shots[i].seconds||i===v.shots.length-1){index=i;break;}start+=v.shots[i].seconds;}const shot=v.shots[index],f=Math.max(0,Math.min(1,(time-start)/shot.seconds)),u=shot.movement.includes('后半段')?Math.max(0,(f-.5)*2):f,t=u*u*(3-2*u),a=position(shot.camera),b=position(shot.endCamera),target=shot.camera.target.map((x,i)=>x+(shot.endCamera.target[i]-x)*t),cam=aim(a.map((x,i)=>x+(b[i]-x)*t),target,shot.camera.focal+(shot.endCamera.focal-shot.camera.focal)*t);return{index,shot,camera:cam,localTime:Math.max(0,time-start)};}
 function audit(film){const v=validate(film);return v.shots.map(s=>({id:s.id,name:s.name,checks:[{name:'明确叙事目的',ok:s.story.length>3},{name:'具体焦距',ok:finite(s.camera.focal,18,120)},{name:'机位与落幅',ok:position(s.camera).every(Number.isFinite)},{name:'动作与反应',ok:s.performance.length>5},{name:'光线方向',ok:s.lighting.length>5},{name:'完整提示词',ok:s.prompt.includes(s.camera.focal+'mm')&&s.prompt.includes('连续性')},{name:'时长与节奏',ok:finite(s.seconds,.1,Number.MAX_SAFE_INTEGER/1000)}]}));}
 const api={presets,looks,validate,make,toPlan,sample,audit,position,aim,distanceFor};g.ZYFilmCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
