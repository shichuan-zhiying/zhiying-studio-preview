/* Original minimal WebM Info/Duration writer for browser MediaRecorder files.
 * Only rewrites streaming segments without SeekHead/Cues (no absolute offsets to invalidate).
 */
(function(global){
 'use strict';
 function element(bytes,at,end){if(at>=end)throw Error('WebM 元素越界');let idWidth=1;while(idWidth<5&&!(bytes[at]&(1<<(8-idWidth))))idWidth++;if(idWidth>4)throw Error('WebM 标识无效');let id=0;for(let i=0;i<idWidth;i++)id=id*256+bytes[at+i];const sizeAt=at+idWidth;let width=1;while(width<=8&&!(bytes[sizeAt]&(1<<(8-width))))width++;if(width>8||sizeAt+width>end)throw Error('WebM 长度无效');let size=bytes[sizeAt]&((1<<(8-width))-1),unknown=size===((1<<(8-width))-1);for(let i=1;i<width;i++){size=size*256+bytes[sizeAt+i];unknown=unknown&&bytes[sizeAt+i]===255;}const dataAt=sizeAt+width,finish=unknown?end:dataAt+size;if(!Number.isSafeInteger(finish)||finish>end)throw Error('WebM 数据截断');return {at,id,idWidth,sizeAt,width,dataAt,end:finish,unknown};}
 function sizeBytes(size,width){if(size>=2**(7*width)-1)throw Error('WebM 长度超限');const bytes=new Uint8Array(width);for(let i=width-1;i>=0;i--){bytes[i]=size%256;size=Math.floor(size/256);}bytes[0]|=1<<(8-width);return bytes;}
 async function fix(blob,duration){
   if(!blob.type.includes('webm'))return blob;const bytes=new Uint8Array(await blob.arrayBuffer());
   let pos=0,segment;while(pos<bytes.length){const e=element(bytes,pos,bytes.length);if(e.id===0x18538067){segment=e;break;}pos=e.end;}
   if(!segment)throw Error('视频缺少 WebM Segment');let info,hasOffsets=false;pos=segment.dataAt;
   while(pos<segment.end){const e=element(bytes,pos,segment.end);if(e.id===0x1549a966)info=e;if(e.id===0x114d9b74||e.id===0x1c53bb6b)hasOffsets=true;if(e.unknown)break;pos=e.end;}
   if(!info)throw Error('视频缺少 WebM Info');let scale=1000000,durationElement;pos=info.dataAt;
   while(pos<info.end){const e=element(bytes,pos,info.end);if(e.id===0x2ad7b1){scale=0;for(let i=e.dataAt;i<e.end;i++)scale=scale*256+bytes[i];}if(e.id===0x4489)durationElement=e;pos=e.end;}
   if(!Number.isFinite(scale)||scale<=0)throw Error('WebM 时间单位无效');
   if(durationElement&&durationElement.end-durationElement.dataAt===8){new DataView(bytes.buffer).setFloat64(durationElement.dataAt,duration*1000000000/scale,false);return new Blob([bytes],{type:blob.type});}
   if(durationElement||hasOffsets)throw Error('此 WebM 容器布局暂不支持时长补全');
   const tag=new Uint8Array(11);tag.set([0x44,0x89,0x88]);new DataView(tag.buffer).setFloat64(3,duration*1000000000/scale,false);
   const infoHeader=new Uint8Array(info.idWidth+8);infoHeader.set(bytes.slice(info.at,info.sizeAt));infoHeader.set(sizeBytes(info.end-info.dataAt+11,8),info.idWidth);
   const delta=11+8-info.width;
   if(!segment.unknown)bytes.set(sizeBytes(segment.end-segment.dataAt+delta,segment.width),segment.sizeAt);
   return new Blob([bytes.slice(0,info.at),infoHeader,bytes.slice(info.dataAt,info.end),tag,bytes.slice(info.end)],{type:blob.type});
 }
 global.ZYWebMDuration={fix};if(typeof module!=='undefined')module.exports={fix};
})(typeof window!=='undefined'?window:globalThis);
