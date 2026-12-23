import {expect,it} from 'vitest';
import {placeOnBoard} from '@shared/canvas-placement';
import type {CanvasFlowNode} from '@shared/canvas-types';
const node=(id:string,x=0,y=0):CanvasFlowNode=>({id,position:{x,y},type:'studioNode',data:{kind:'video_gen',prompt:'',title:id,status:'idle',aspectRatio:'16:9'}});
it('centers the first node in the active viewport and respects a free drop target',()=>{
 expect(placeOnBoard([],node('first'),{x:-45,y:90})).toEqual({x:-205,y:-14});
 expect(placeOnBoard([node('existing')],node('new'),{x:12,y:11},undefined,{x:970,y:57})).toEqual({x:970,y:57});
});
it('accounts for measured widths, pending imports and a selected source',()=>{
 const old={...node('base'),measured:{width:416,height:350}};
 const n=placeOnBoard([old],node('2'),{x:0,y:0},'base');
 expect(n).toEqual({x:476,y:0});
 const one=node('3');
 expect(placeOnBoard([old,node('2',n.x,n.y)],one,{x:0,y:0},'base')).not.toEqual(n);
});
it('does not stack media on top of one another in a burst',()=>{
 const cells:CanvasFlowNode[]=[];
 for(let n=0;n<32;n++){
   const next=node(String(n));next.position=placeOnBoard(cells,next,{x:0,y:0},undefined,{x:-150,y:123});
   expect(cells.every(c=>Math.abs(c.position.x-next.position.x)>=380||Math.abs(c.position.y-next.position.y)>=276)).toBe(true);
   cells.push(next);
 }
});
