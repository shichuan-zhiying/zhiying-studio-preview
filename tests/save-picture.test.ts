import {it,expect} from 'vitest';
import {savePicture} from '../src/main/services/save-picture';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
const sample=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');
it('saves a PNG selected by the OS and rejects corrupted or unsupported inputs without overwriting',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'studio-save-'));
 const file=path.join(dir,'镜头 01.png');
 try{
  await savePicture(file,sample);
  await expect(savePicture(file,Buffer.alloc(600))).rejects.toThrow();
  const oversized=Buffer.from(sample);oversized.writeUInt32BE(9000,16);
  await expect(savePicture(file,oversized)).rejects.toThrow();
  await expect(savePicture(path.join(dir,'镜头 01.txt'),sample)).rejects.toThrow();
  expect(await readFile(file)).toEqual(sample);
  expect(await readdir(dir)).toEqual(['镜头 01.png']);
 }finally{await rm(dir,{recursive:true,force:true})}
})

