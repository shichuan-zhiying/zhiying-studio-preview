import {describe,it,expect} from 'vitest';
import {measureCards,routeWire} from '../src/shared/wire-path';
const n=(id:string,x:number,y:number,w=120,h=80)=>({id,position:{x,y},measured:{width:w,height:h}});
describe('wire visibility',()=>{
 it('is measured in the flow frame and ignores cards before layout',()=>{
   expect(measureCards([n('3',0,15),{id:'4',position:{x:1,y:2}}])).toEqual([{id:'3',left:-9,right:129,top:-18,bottom:106}]);
 });
 it('keeps unobstructed wires cubic and leaves their midpoints unchanged',()=>{
  const boxes=measureCards([n('source',0,0),n('target',400,110),n('other',220,280)]);
  const wire=routeWire(120,40,400,150,boxes,'source','target');
  expect(wire.detour).toBe(false);
  expect(wire.d).toContain(' C');
  expect([wire.labelX,wire.labelY]).toEqual([260,95]);
 });
 it('detours around a third card while keeping the same endpoints',()=>{
  const boxes=measureCards([n('a',0,0),n('b',190,0),n('c',410,0)]);
  const line=routeWire(120,40,410,40,boxes,'a','c',0);
  expect(line.detour).toBe(true);
  expect(line.d).toMatch(/^M120 40.*Q.*410 40$/);
  expect(line.labelY).toBeGreaterThan(90);
  expect(routeWire(120,40,410,40,boxes,'a','c',1).d).not.toBe(line.d);
 });
 it('routes back to the left without running through the endpoint boxes',()=>{
  const boxes=measureCards([n('a',480,0),n('b',190,0)]);
  const line=routeWire(600,40,190,40,boxes,'a','b');
  expect(line.detour).toBe(true);
  expect(line.d).not.toMatch(/NaN|Infinity/);
  expect(line.labelY).toBeGreaterThan(80);
 });
 it('leaves overlapping or narrow ports connected',()=>{
  const boxes=measureCards([n('a',0,0),n('b',129,0)]);
  expect(routeWire(120,40,129,40,boxes,'a','b').d).toContain('129 40');
 });
})

