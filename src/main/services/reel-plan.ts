import type { ProjectReel } from '@shared/types';
import type { CanvasBoardTab } from '@shared/canvas-types';
type Plan=NonNullable<ProjectReel['plan']>;
type Cue={start:number;end:number;group:number};
const seconds=/(\d+(?:[.]\d+)?)\s*(?:秒|s)?\s*(?:到|至|~|～|—|-|–)\s*(\d+(?:[.]\d+)?)\s*(?:秒|s)?/i;
function span(text:string){const m=seconds.exec(text);if(!m)return;const a=Number(m[1]),b=Number(m[2]);if(b>a&&Number.isFinite(b)&&b<86400)return {start:a,end:b}}
function continuous(rows:Cue[]){
 if(!rows.length||rows[0].start!==0)return;
 return rows.every(({start},i)=>!i||Math.abs(start-rows[i-1].end)<.001)?rows[rows.length-1].end:undefined
}
/** The writer's shooting plan can be ahead of the saved canvas or span several shots in one clip.
 * Keep the document figures separate from the actual edit. Never guess links from array indices. */
export function readReelPlan(boardText:string,videoText:string,boards:CanvasBoardTab[]){
 const lookup=new Map<number,string>();
 const shotRows=new Map<number,Cue>(),groups=new Map<number,Cue>();
 const synced=new Set<string>();
 for(const board of boards)for(const node of board.nodes)if(node?.data?.kind==='video_gen'&&!node.data.detached&&/^sync_vid_\d+$/.test(node.id))synced.add(node.id);
 const declared=Array.from(videoText.matchAll(/^##[ \t]*第[ \t]*(\d+)[ \t]*组([^\r\n]{0,260})/gm));
 const groupIds=new Set<number>();
 for(const m of declared){
 const n=Number(m[1]),bounds=span(m[2]);
 if(n>0)groupIds.add(n);
 if(bounds)groups.set(n,{group:n,...bounds})
 }
 let inTable=false;
 for(const row of boardText.split(/\r?\n/)){
 const line=row.trim();
 if(!line.startsWith('|')){inTable=false;continue}
 const cells=line.slice(1).split('|',4).map(s=>s.trim());
 if(/^(?:镜号|镜头(?:编号|号)?|分镜(?:号)?|编号|序号)$/i.test(cells[0])&&/(时间|时段|起止)/.test(cells[1]||'')){inTable=true;continue}
 if(!inTable||!/^\d{1,5}$/.test(cells[0]))continue;
 const n=Number(cells[0]),bounds=span(cells[1]||'');if(n&&bounds)shotRows.set(n,{...bounds,group:0})
 }
 const ranges=[...groups.values()].sort((a,b)=>a.start-b.start);
 const shotCues=[...shotRows.values()];
 const groupEnd=groupIds.size===declared.length&&ranges.length===declared.length?continuous(ranges):undefined;
 if(groupEnd) {
 let g=0;
 for(const [n,shot] of [...shotRows.entries()].sort((a,b)=>a[1].start-b[1].start)){
 while(ranges[g]&&shot.start>=ranges[g].end-.0001)g++;
 const range=ranges[g];if(!range||shot.start<range.start-.0001||shot.end>range.end+.0001)continue;
 const id='sync_vid_'+range.group;
 if(synced.has(id))lookup.set(n,id);
 }
 }
 const shotEnd=continuous(shotCues);
 let plan:Plan|undefined;
 if(groupIds.size||shotRows.size){
 const common=videoText.slice(0,declared[0]?.index||Math.min(videoText.length,1500));
 const ratios=[...new Set(Array.from(common.matchAll(/(?:^|[^\d:：])((?:16[:：]9|9[:：]16|1[:：]1|3[:：]4|4[:：]3|21[:：]9))(?![\d:：])/g),m=>m[1].replace('：',':')))];
 const hasGroups=groupIds.size>0;
 const unsynced=!!(hasGroups&&synced.size&&(groupIds.size!==synced.size||[...groupIds].some(i=>!synced.has('sync_vid_'+i))));
 plan={shots:shotRows.size,groups:groupIds.size,canvasGroups:synced.size,needsSync:unsynced,durationSec:groupEnd??shotEnd,aspectRatio:ratios.length===1?ratios[0]:undefined};
 }
 return {plan,lookup};
}

