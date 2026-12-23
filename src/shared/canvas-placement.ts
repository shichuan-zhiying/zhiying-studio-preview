import {estimateNodeBoxSize} from './canvas-dag';
import type {CanvasFlowNode} from './canvas-types';
type Point={x:number;y:number};
type Size={width:number;height:number};
type LayoutNode=Pick<CanvasFlowNode,'data'|'position'>&{id:string;measured?:Partial<Size>};
function box(node:LayoutNode){
 let {width,height}=estimateNodeBoxSize(node);
 const d=node.data;
 if (d.kind==='media'||(d.kind!=='video_gen'&&(d.previewImageUrl||d.refImages?.length))){
  const ratio=d.mediaWidth&&d.mediaHeight?d.mediaWidth/d.mediaHeight:0;
  width=Math.max(width,ratio>340/120?420:ratio>=1.15?340:ratio>0?248:344);
  height=Math.max(height,ratio&&ratio<160/360?448:ratio<.85?392:ratio<1.15?322:264);
 }
 return {...node.position,width:Math.max(node.measured?.width||0,width),height:Math.max(node.measured?.height||0,height)};
}
// Consider slots along the occupied edges before starting a new column.
// A deterministic position lets a burst of imports use the pending nodes too.
export function placeOnBoard(nodes:LayoutNode[],incoming:LayoutNode,center:Point,anchor?:string,point?:Point){
 const marginX=60,marginY=68;
 const size=box(incoming),rects=nodes.map(box);
 const selected=anchor?rects[nodes.findIndex(n=>n.id===anchor)]:undefined;
 const aim=point?point:selected?{x:selected.x+selected.width+marginX,y:selected.y}:
 {x:center.x-size.width/2,y:center.y-size.height/2};
 const start={x:Math.round(aim.x),y:Math.round(aim.y)};
 const free=({x,y}:Point)=>!rects.some(r=>x<r.x+r.width+marginX&&x+size.width+marginX>r.x&&
  y<r.y+r.height+marginY&&y+size.height+marginY>r.y);
 if(free(start)||!rects.length)return start;
 const fallback={x:Math.ceil(Math.max(...rects.map(r=>r.x+r.width))+marginX),y:start.y};
 let best=fallback;
 const cost=({x,y}:Point)=>Math.hypot(x-aim.x,(y-aim.y)*1.2)+(x<aim.x?70:0)+(y<aim.y?20:0);
 let score=cost(fallback);
 function test(x:number,y:number){
   const p={x:Math.round(x),y:Math.round(y)},d=cost(p);
   if(d<score&&free(p)){best=p;score=d}
 }
 for(const r of rects){
  const right=Math.ceil(r.x+r.width+marginX),left=Math.floor(r.x-size.width-marginX);
  const above=Math.floor(r.y-size.height-marginY),below=Math.ceil(r.y+r.height+marginY);
  test(right,r.y);test(right,start.y);test(r.x,below);test(start.x,below);
  test(left,r.y);test(left,start.y);test(r.x,above);test(start.x,above);
 }
 return best;
}
