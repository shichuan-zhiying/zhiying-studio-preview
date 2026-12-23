export type MapCard={id:string;position:{x:number;y:number};measured?:{width?:number;height?:number}};
export type BoardPrintMode='board'|'frames'|'assets';
export function sheetSize(w:number,h:number,limit=2){
 const scale=Math.min(limit,8192/Math.max(w,h),Math.sqrt(23000000/(w*h)));
 return {scale,pixelsW:Math.max(1,Math.floor(w*scale)),pixelsH:Math.max(1,Math.floor(h*scale))};
}
export function mapSize(cards:MapCard[]){
 let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
 for(const card of cards){
   if(!Number.isFinite(card.position.x+card.position.y))throw Error('有节点位置异常。请整理画布后再导出。');
   x=Math.min(x,card.position.x);
   y=Math.min(y,card.position.y);
   r=Math.max(r,card.position.x+(card.measured?.width||260));
   b=Math.max(b,card.position.y+(card.measured?.height||180));
 }
 if(!cards.length)throw Error('当前画布还没有内容。');
 const w=Math.max(920,Math.ceil(r-x)+156),h=Math.max(580,Math.ceil(b-y)+276);
 return {x:(w-(r-x))/2-x,y:(h-(b-y))/2-y+54,w,h,...sheetSize(w,h)};
}
export function contactSize(count:number,ratio:number,words:boolean){
 if(!count)throw Error('此画布没有可用的素材。');
 ratio=Math.min(2.4,Math.max(.5,Number.isFinite(ratio)?ratio:16/9));
 const portrait=ratio<1;
 const cols=Math.min(count,portrait?(count>8?6:4):count>9?4:3);
 const imageWidth=portrait?314:486;
 const imageHeight=Math.round(imageWidth/ratio);
 const cellHeight=imageHeight+72+(words?64:0);
 const rows=Math.ceil(count/cols);
 const w=Math.max(760,cols*(imageWidth+24)-24+112),h=164+cellHeight*rows+52;
 const origin=(w-(imageWidth+24)*cols+24)/2;
 return {cols,imageWidth,imageHeight,cellHeight,rows,origin,w,h,...sheetSize(w,h,cols<3?3:2)};
}
export function frameRatio(s?:string){
 const [x,y]=String(s||'').split(/[:：/]/).map(Number);
 return x>0&&y>0&&Number.isFinite(x+y)?x/y:undefined
}



/** The contact sheet already shows a separate ordinal and timecode. Preserve intentional custom names. */
export function printCaption(title:string,index:number,ordinal=true){
 const base=title.replace(/[（(]\s*\d+(?:\.\d+)?\s*(?:s|秒)?\s*(?:到|至|[-—–~])\s*\d+(?:\.\d+)?\s*(?:s|秒)\s*[)）]/gi,'').trim();
 if(!ordinal)return base||title;
 const label=base.replace(/^(?:第\s*)?(\d+)\s*(?:组|镜)?\s*[·•｜|]\s*(?=\S)/, (all,n)=>Number(n)===index+1?'':all);
 return label||base||title;
}