/* Original bounded ZIP store writer; avoids uploading scan photos or loading a remote archiver. */
(function(g){
 'use strict';const encoder=new TextEncoder(),table=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=n&1?(n>>>1)^0xedb88320:n>>>1;return n>>>0;});
 function crc(bytes){let c=0xffffffff;for(const b of bytes)c=(c>>>8)^table[(c^b)&255];return(c^0xffffffff)>>>0;}
 async function zip(entries){if(!Array.isArray(entries)||entries.length>200||entries.reduce((n,e)=>n+(e.blob?.size||0),0)>220*1024*1024)throw Error('打包数量或体积超限');const local=[],central=[];let offset=0,size=0;
  for(const entry of entries){if(!(entry.blob instanceof Blob)||!/^([\w-]+\/)*[\w.-]+$/.test(entry.name)||entry.name.includes('..'))throw Error('打包路径无效');const name=encoder.encode(entry.name),bytes=new Uint8Array(await entry.blob.arrayBuffer()),checksum=crc(bytes),h=new Uint8Array(30),v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,checksum,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,name.length,true);local.push(h,name,bytes);
   const ch=new Uint8Array(46),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,33,true);cv.setUint32(16,checksum,true);cv.setUint32(20,bytes.length,true);cv.setUint32(24,bytes.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);central.push(ch,name);offset+=30+name.length+bytes.length;size+=46+name.length;
  }const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:'application/zip'});
 }
 g.ZYLocalZip={zip};if(typeof module!=='undefined')module.exports={zip};
})(typeof window!=='undefined'?window:globalThis);
