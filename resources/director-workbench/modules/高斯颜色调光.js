/* Original, non-physical Gaussian color grading. Existing baked illumination is not removed. */
(function(g){
 'use strict';const C=.28209479177387814,clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
 function grade(rows,{exposure=0,direction=45,strength=0}={}){
  const ev=2**clamp(+exposure||0,-2,2),a=clamp(+direction||0,-180,180)*Math.PI/180,power=clamp(+strength||0,0,1),light=[Math.sin(a)*.8,.4,Math.cos(a)*.8],length=Math.hypot(...light);for(let k=0;k<3;k++)light[k]/=length;
  return rows.map(source=>{const r=source.slice(),[w,x,y,z]=r.slice(10,14),n=[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)],dot=Math.abs(n.reduce((s,v,k)=>s+v*light[k],0)),gain=ev*((1-power)+power*(.35+.9*dot));for(let k=3;k<6;k++){const s=clamp(r[k]*C+.5,0,1),linear=s<=.04045?s/12.92:((s+.055)/1.055)**2.4,v=clamp(linear*gain,0,1),color=v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;r[k]=(color-.5)/C;}return r;});
 }
 g.ZYGaussianGrade={grade};if(typeof module!=='undefined')module.exports={grade};
})(typeof window!=='undefined'?window:globalThis);
