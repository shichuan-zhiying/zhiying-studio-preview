/* Original explicit floor-plan schema. Coordinates in the reference image are normalized. */
(function(g){
 'use strict';
 const finite=(v,a,b)=>{v=Number(v);if(!Number.isFinite(v)||v<a||v>b)throw Error('平面图参数超出范围');return v;};
 function normalize(v){if(!v||!Array.isArray(v.walls)||v.walls.length>256)throw Error('最多支持 256 段墙体');const point=p=>{if(!Array.isArray(p)||p.length!==2)throw Error('墙体端点无效');return p.map(n=>finite(n,0,1));};return{schema:'zy-floorplan/1',width:finite(v.width??10,.5,200),depth:finite(v.depth??8,.5,200),height:finite(v.height??2.8,.2,20),thickness:finite(v.thickness??.18,.03,2),walls:v.walls.map(w=>{const a=point(w.a),b=point(w.b);if(Math.hypot(a[0]-b[0],a[1]-b[1])<.002)throw Error('墙体过短');return{a,b};})};}
 function boxes(value){const p=normalize(value);return p.walls.map(w=>{const ax=(w.a[0]-.5)*p.width,az=(w.a[1]-.5)*p.depth,bx=(w.b[0]-.5)*p.width,bz=(w.b[1]-.5)*p.depth;return{x:(ax+bx)/2,y:p.height/2,z:(az+bz)/2,length:Math.hypot(bx-ax,bz-az),height:p.height,thickness:p.thickness,yaw:-Math.atan2(bz-az,bx-ax)};});}
 const api={normalize,boxes};g.ZYFloorPlanCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
