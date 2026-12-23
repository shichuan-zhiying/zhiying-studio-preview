(function(g){
 'use strict';
 g.ZYRoutePanel={mount({host,current,apply,undo,redo,status}){
  const panel=document.createElement('section');panel.className='ds-route-panel';
  panel.innerHTML='<h4>便捷走位</h4><p>选人物 → 添加目的地 → 生成并预演。多个目的地会依次转向、走到、停稳。</p><div class="ds-row"><label>行动<select data-route="mode"><option value="walk">行走</option><option value="run">跑步</option></select></label><label>最高速度 m/s<input data-route="speed" type="number" value="1.1" min=".2" max="5" step=".1"></label></div><div class="ds-row"><label>目的地 X<input data-route="x" type="number" step=".1" value="0"></label><label>目的地 Z<input data-route="z" type="number" step=".1" value="3"></label></div><div class="ds-row"><button data-route="pick">在地面选点</button><button data-route="add">添加目的地</button></div><ol data-route="list"></ol><div class="ds-row"><button data-route="clear">清空目的地</button><button data-route="go" class="primary">生成并预演</button></div><div class="ds-row"><button data-route="undo">撤销走位</button><button data-route="redo">重做走位</button></div><output data-route="status" role="status">尚未设置目的地</output>';
  host.prepend(panel);const $=k=>panel.querySelector('[data-route="'+k+'"]');let points=[],picking=false;
  const note=s=>{$('status').textContent=s;status?.(s);};
  function refresh(){const list=$('list');list.replaceChildren();points.forEach((p,i)=>{const li=document.createElement('li');li.textContent=(i+1)+'. X '+p.x.toFixed(2)+' / Z '+p.z.toFixed(2);const b=document.createElement('button');b.textContent='移除';b.onclick=()=>{points.splice(i,1);refresh();};li.append(b);list.append(li);});$('pick').textContent=picking?'取消地面选点':'在地面选点';}
  function add(p){if(!current())return note('请先选择人物');if(points.length>=12)return note('每段最多 12 个目的地');if(![p.x,p.z].every(Number.isFinite))return note('请输入有效坐标');points.push(p);picking=false;$('x').value=p.x.toFixed(2);$('z').value=p.z.toFixed(2);refresh();note('已添加 '+points.length+' 个目的地');}
  $('pick').onclick=()=>{picking=!picking;refresh();note(picking?'点击片场地面，选择目的地':'已取消选点');};
  $('add').onclick=()=>add({x:Number($('x').value),z:Number($('z').value)});
  $('clear').onclick=()=>{points=[];picking=false;refresh();note('已清空目的地，现有动作保留');};
  $('mode').onchange=()=>{$('speed').value=$('mode').value==='run'?'2.6':'1.1';};
  $('go').onclick=()=>{try{const route=points.length?points:[{x:Number($('x').value),z:Number($('z').value)}];const result=apply(route,{mode:$('mode').value,speed:Number($('speed').value)});note('正在预演 '+result.duration.toFixed(1)+' 秒走位；可暂停或拖动时间轴');}catch(e){note(e.message);}};
  for(const [k,fn]of [['undo',undo],['redo',redo]])$(k).onclick=()=>{try{note(fn()?'已'+(k==='undo'?'撤销':'重做')+'走位':'没有可恢复的走位');}catch(e){note(e.message);}};
  return {get picking(){return picking;},addPoint:add,cancel(){picking=false;refresh();},element:panel};
 }};
})(typeof window!=='undefined'?window:globalThis);
