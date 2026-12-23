import {it,expect,describe} from 'vitest';
import {printCaption,mapSize,contactSize,frameRatio,sheetSize} from '../src/shared/print-layout';
describe('print layout',()=>{
 it('only removes redundant numbering or time ranges',()=>{expect(printCaption('第1组（0秒到5秒） · 熄灯',0)).toBe('熄灯');expect(printCaption('04 · 红雨伞',3)).toBe('红雨伞');expect(printCaption('04 · 红雨伞',6)).toBe('04 · 红雨伞');expect(printCaption('19号窗（内景）',1)).toBe('19号窗（内景）')})
 it('preserves vertical and wide frame shapes',()=>{
  expect(frameRatio('9:16')).toBe(.5625);expect(frameRatio('3：4')).toBe(.75);
  expect(frameRatio('0:0')).toBeUndefined();
  const a=contactSize(4,.5625,true);
  expect(a.cols).toBe(4);expect(a.imageHeight).toBeGreaterThan(a.imageWidth);
  const b=contactSize(14,16/9,false);
  expect(b.rows).toBe(4);expect(b.cols).toBe(4);
  expect(b.imageHeight).toBeLessThan(b.imageWidth);
 });
 it('does not allocate oversized canvases on very large projects',()=>{
  for(const size of [sheetSize(15000,8400),sheetSize(2400,120000),contactSize(105,1,true)]){
    expect(size.pixelsW*size.pixelsH).toBeLessThanOrEqual(23000000);
    expect(Math.max(size.pixelsW,size.pixelsH)).toBeLessThanOrEqual(8192);
  }
 });
 it('captures negative coordinates and actual card bounds',()=>{
  const plan=mapSize([{id:'a',position:{x:-1200,y:-900},measured:{width:400,height:600}},{id:'b',position:{x:920,y:230},measured:{width:350,height:400}}]);
  expect(plan.w).toBe(2626);expect(plan.x-1200).toBeGreaterThan(0);
  expect(plan.y+230+400).toBeLessThan(plan.h);
 });
 it('rejects a missing board or an invalid location',()=>{
  expect(()=>mapSize([])).toThrow();expect(()=>mapSize([{id:'x',position:{x:NaN,y:0}}])).toThrow();
 });
})

