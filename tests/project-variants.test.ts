import {describe,it,expect} from 'vitest';
import {suggestVariantName} from '../src/shared/project-variants';
describe('project versions',()=>{
  it('suggests predictable and unique names',()=>{
    expect(suggestVariantName('雨巷',['夕阳'])).toBe('雨巷 · 副本');
    expect(suggestVariantName('雨巷 · 副本',['雨巷','雨巷 · 副本 2'])).toBe('雨巷 · 副本 3');
    expect(suggestVariantName('R3',['r3 · 副本'])).toBe('R3 · 副本 2');
  });
  it('keeps a complete Unicode character at the Windows filename limit',()=>{
    const prefix='叶'.repeat(74);
    const name=suggestVariantName(prefix+'🌴园林摄影',[]);
    expect(name).toBe(prefix+' · 副本');
    expect(name.length).toBeLessThanOrEqual(80);
  });
})
