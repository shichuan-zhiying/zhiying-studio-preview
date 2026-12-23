import {it,expect} from 'vitest';
import type {CanvasBoardTab} from '@shared/canvas-types';
import {readReelPlan} from '@main/services/reel-plan';
const tab=(...ids:number[])=>[{nodes:ids.map(i=>({id:'sync_vid_'+i,data:{kind:'video_gen'}}))}] as CanvasBoardTab[];
const frames='| 分镜 | 时间 | 镜头 |\r\n|---|---|---|\r\n| 1 | 0—3.5 | 远景 |\r\n| 2 | 3.5—7.25 | 景别 |\r\n| 3 | 7.25—9 | 结束 |\r\n';
const video='# 视频提示词\r\n横屏 16:9\r\n## 第1组（0秒到7.25秒）\r\n### 分镜1\r\n## 第2组（7.25秒到9秒）';
it('separates a newer document plan from the actual canvas timings',()=>{
 const r=readReelPlan('前言\n| 锁 ID | 内容 |\n| 5 | 3—6 |\n'+frames,video,tab(1));
 expect(r.plan).toEqual({shots:3,groups:2,durationSec:9,aspectRatio:'16:9',needsSync:true,canvasGroups:1});
 expect([...r.lookup.entries()]).toEqual([[1,'sync_vid_1'],[2,'sync_vid_1']]);
});
it('resolves only shot intervals fully inside an existing group',()=>{
 const r=readReelPlan(frames.replace('3.5—7.25','3.5—8'),video,tab(1,2));
 expect(r.plan?.needsSync).toBe(false);
 expect(r.lookup.has(2)).toBe(false);
 expect(r.lookup.get(3)).toBe('sync_vid_2');
});
it('will not invent links or durations if ranges have gaps or groups conflict',()=>{
 for(const v of [video.replace('7.25秒到9','8秒到9'),video.replace('第2组','第1组'),video.replace('7.25秒到9秒','无时间')]){
 const p=readReelPlan('',v,tab(1,2));expect(p.lookup.size).toBe(0);expect(p.plan?.durationSec).toBeUndefined();
 }
});
it('leaves non-workflow boards and unrelated numeric tables alone',()=>{
 expect(readReelPlan('| 年份 | 有效期 |\n| 2030 | 0—3 |','',tab(1)).plan).toBeUndefined();
 expect(readReelPlan(frames,video,tab()).plan?.needsSync).toBe(false);
 expect(readReelPlan(frames,'9:16 / 16:9\n'+video,tab()).plan?.aspectRatio).toBeUndefined()
});
it('supports en-dash and fractional seconds without rounding frame boundaries',()=>{
 const r=readReelPlan('| 镜号 | 时间 | 动作 |\n| 01 | 00.00–01.16 秒 | 光 |','## 第 1 组（0 秒至 1.16 秒）',tab(1));
 expect(r.plan?.durationSec).toBe(1.16);
 expect(r.lookup.get(1)).toBe('sync_vid_1')
});

