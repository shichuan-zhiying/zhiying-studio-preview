import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

// Document keys and file names come exclusively from the five built-in definitions.
const revision = text => createHash('sha256').update(text).digest('hex');
const currentFile = (dir,doc) => path.join(dir,doc.file);
const notesFile = (dir,doc) => path.join(dir,'.workbench','编辑草稿',path.basename(doc.file)+'.json');
const versionsDir = dir => path.join(dir,'.workbench','版本');
const versionPattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/;
const emptyOnMissing = err => { if(err.code!=='ENOENT') throw err; return ''; };

export async function atomicDocument(file,text) {
  await fs.mkdir(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try {
    await fs.writeFile(tmp,text,'utf8');
    await fs.rename(tmp,file);
  } finally {
    await fs.unlink(tmp).catch(()=>{});
  }
}
function cleanPacket(input) {
  const text=typeof input?.text==='string'?input.text:null;
  const base=typeof input?.base==='string'&&/^[0-9a-f]{64}$/.test(input.base)?input.base:'';
  const notes=Array.isArray(input?.notes)?input.notes.filter(n=>n&&typeof n.quote==='string'&&typeof n.note==='string')
    .map(n=>({quote:n.quote,note:n.note})):[];
  const overall=typeof input?.overall==='string'?input.overall:'';
  if((text?.length||0)>2000000||overall.length>100000||notes.length>500||JSON.stringify(notes).length>1000000)
    throw new Error('文档太长，草稿暂未保存。请分段保存正文或减少批注。');
  return {text,base,notes,overall};
}
const pending=new Map();
function serialize(key,operation) {
  const before=pending.get(key)||Promise.resolve();
  const work=before.catch(()=>{}).then(operation);
  pending.set(key,work);
  const release=()=>{if(pending.get(key)===work)pending.delete(key)};
  work.then(release,release);
  return work;
}
export async function storeDesk(dir,doc,input) {
  const file=notesFile(dir,doc);
  return serialize(file,async()=>{
    const packet=cleanPacket(input);
    const updated=Date.now();
    if(packet.text===null&&!packet.notes.length&&!packet.overall)await fs.unlink(file).catch(emptyOnMissing);
    else await atomicDocument(file,JSON.stringify({...packet,updated}));
    return {updated};
  });
}
export async function readSnapshot(dir,doc,id) {
  if(!versionPattern.test(id)) throw new Error('请选择有效的历史版本');
  return fs.readFile(path.join(versionsDir(dir),id,doc.file),'utf8');
}
export async function openDesk(dir,doc) {
  await pending.get(notesFile(dir,doc))?.catch(()=>{});
  const [text,stored,folders]=await Promise.all([
    fs.readFile(currentFile(dir,doc),'utf8').catch(emptyOnMissing),
    fs.readFile(notesFile(dir,doc),'utf8').catch(emptyOnMissing),
    fs.readdir(versionsDir(dir)).catch(e=>{emptyOnMissing(e);return []}),
  ]);
  const base=revision(text);
  let draft=null,draftError=false;
  if(stored)try{
    const data=JSON.parse(stored);
    draft={...cleanPacket(data),updated:Number(data.updated)||0};
    if(draft.text===text)draft.text=null;
  }catch{ draftError=true; }
  // Each generation snapshots all five files. Hide unchanged copies.
  const known=new Set([base]),history=[];
  for(const id of folders.filter(f=>versionPattern.test(f)).sort().reverse().slice(0,120)){
    let prior;
    try{prior=await readSnapshot(dir,doc,id)}catch{continue}
    const rev=revision(prior);
    if(known.has(rev))continue;
    history.push({id,length:prior.length});
    known.add(rev);
    if(history.length>=30)break;
  }
  return {text,base,draft,history,draftError};
}
export async function saveEditedDocument(dir,doc,body,save) {
  if(typeof body.text!=='string'||body.text.length>2000000)throw new Error('请将正文分成较短的段落再保存。');
  return serialize(currentFile(dir,doc),async()=>{
    const current=await fs.readFile(currentFile(dir,doc),'utf8').catch(emptyOnMissing);
    if(body.base!==undefined&&revision(current)!==body.base&&current!==body.text)
      return {conflict:true};
    if(current!==body.text)await save(body.text);
    return {ok:true,base:revision(body.text)};
  });
}

