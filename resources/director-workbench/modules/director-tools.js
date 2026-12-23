/* 自行定义的几何、姿势与全景预设；不含第三方人物或图片。 */
(function(){
  const props={方块:[.6,.6,.6],长方块:[1.8,.6,.7],墙体:[3,2.6,.16],地台:[3,.2,2],门框:[1.1,2.2,.16],窗框:[1.4,1.2,.15],桌子:[1.4,.8,.8],椅子:[.5,.9,.5],沙发:[1.8,.85,.8],圆柱:[.5,1.2,.5],球体:[.65,.65,.65]};
  Object.assign(props,window.ZYDirectorModels.catalog);
  const joints={root:'骨盆',spine:'躯干',neck:'颈部',head:'头部',shoulderL:'左肩 / 大臂',shoulderR:'右肩 / 大臂',elbowL:'左肘 / 小臂',elbowR:'右肘 / 小臂',wristL:'左腕',wristR:'右腕',handL:'左手',handR:'右手',hipL:'左髋 / 大腿',hipR:'右髋 / 大腿',kneeL:'左膝 / 小腿',kneeR:'右膝 / 小腿',ankleL:'左踝',ankleR:'右踝',footL:'左脚',footR:'右脚'};
  const poses={T姿势:{armL:-Math.PI/2,armR:Math.PI/2},A姿势:{armL:-.45,armR:.45},跑步:{hipL:-.8,hipR:.5,kneeL:1.1,kneeR:.3,shoulderL:.6,shoulderR:-.7,elbowL:-1,elbowR:-1,spine:.18},踢腿:{hipR:-1.2,kneeR:.1,armL:-.45,armR:.45},伸展:{armL:-2.7,armR:2.7,spine:-.12},舞蹈:{armL:-2.5,armR:.8,hipR:.4,kneeR:.6,'spine:z':.15},单膝跪地:{hipL:-1.4,kneeL:1.5,hipR:.1,kneeR:1.8},看手机:{shoulderL:-.5,elbowL:-1.3,head:.3},双手前伸:{shoulderL:-1.5,shoulderR:-1.5},侧身回望:{'spine:y':.5,'head:y':.7},叉腰:{armL:-.5,armR:.5,elbowL:-1.8,elbowR:-1.8},低头:{head:.5},抬头:{head:-.5}};
  const ratios=['16:9','9:16','3:4','4:3','1:1','2:3','3:2','21:9'];
  function ratio(s){const [w,h]=(ratios.includes(s)?s:'16:9').split(':').map(Number);return w/h;}
  function panorama(kind){
    const c=document.createElement('canvas');c.width=2048;c.height=1024;const x=c.getContext('2d');
    const sky=x.createLinearGradient(0,0,0,1024);const colors=kind==='sunset'?['#26365b','#efa87c','#382c39']:kind==='forest'?['#638e93','#b2c9bc','#1c3430']:['#1a344a','#7899ad','#131d2b'];
    sky.addColorStop(0,colors[0]);sky.addColorStop(.5,colors[1]);sky.addColorStop(1,colors[2]);x.fillStyle=sky;x.fillRect(0,0,2048,1024);
    if(kind==='sunset'){x.fillStyle='#ffe8b7';x.beginPath();x.arc(1100,420,60,0,Math.PI*2);x.fill();}
    for(let i=0;i<36;i++){const pos=i*2048/36;if(kind==='forest'){x.fillStyle=i%2?'#234b43':'#2d6150';x.beginPath();x.moveTo(pos-50,700);x.lineTo(pos+20,340+(i%4)*32);x.lineTo(pos+85,700);x.fill();}else if(kind==='city'){const h=50+((i*73)%200);x.fillStyle=i%2?'#24384b':'#314959';x.fillRect(pos,570-h,48,h+100);x.fillStyle='#edc888';for(let y=585-h;y<570;y+=18)x.fillRect(pos+8,y,7,5);}}
    x.fillStyle=colors[2];x.fillRect(0,690,2048,334);return new Promise(r=>c.toBlob(r,'image/png'));
  }
  function legacyPose(p){const out={};const map={spine:'spine',neck:'neck',head:'head',armL:'shoulderL',armR:'shoulderR',foreL:'elbowL',foreR:'elbowR',thighL:'hipL',thighR:'hipR',shinL:'kneeL',shinR:'kneeR'};for(const [old,k]of Object.entries(map)){const a=p?.[old];if(Array.isArray(a)){out[k]=Math.max(-2.8,Math.min(2.8,(Number(a[1])||0)*Math.PI/180));out[k+':y']=Math.max(-2.8,Math.min(2.8,(Number(a[0])||0)*Math.PI/180));}}return out;}
  window.ZYDirectorTools={props,joints,poses,ratios,ratio,panorama,legacyPose};
})();
