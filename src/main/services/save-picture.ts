import {randomUUID} from 'node:crypto';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {withFileLock} from '../storage/atomic';

export async function savePicture(file:string,bytes:Uint8Array) {
 if(!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.png')throw Error('请选择 .png 图片作为保存目标。');
 if(!(bytes instanceof Uint8Array)||bytes.length<32||bytes.length>104857600)throw Error('图片未能正确编码，请更换导出范围。');
 const check=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(!check.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||check.toString('ascii',12,16)!=='IHDR')throw Error('图片格式不是有效 PNG。');
 const width=check.readUInt32BE(16),height=check.readUInt32BE(20);
 if(!width||!height||width>8192||height>8192||width*height>23000000)throw Error('图片尺寸超出导出范围。');
 await withFileLock(file,async()=>{
  const tmp=path.join(path.dirname(file),'.studio-'+randomUUID()+'.tmp');
  try{
   await fs.writeFile(tmp,bytes,{flag:'wx'});
   await fs.rename(tmp,file);
  }finally{await fs.unlink(tmp).catch(()=>{})}
 });
 return true;
}
