import { expect, test } from 'vitest';
import { browseSkills, folderName, headings, newSource, nextId, overlapsSkillFolder, profile, skillNameError } from '@renderer/views/skill-library';
import { SkillDrafts } from '@renderer/views/skill-drafts';
import { flushSession } from '@renderer/save-session';
import type { SkillSummary } from '@shared/types';

const sample=(name:string, values:Partial<SkillSummary>={}): SkillSummary=>({
  name,title:name,source:'user',description:'',category:'custom',enabled:true,boundStages:['story'],fileCount:1,
  updatedAt:'2026-01-01T00:00:00.000Z',...values,
});

function memory(){
  const data=new Map<string,string>();
  const storage={
    getItem:(key:string)=>data.get(key)??null,
    removeItem:(key:string)=>{data.delete(key)},
    setItem:(key:string,value:string)=>{data.set(key,value)},
  };
  return {data,storage,bank:new SkillDrafts(()=>storage)};
}

test('skill filters combine user origin, title, task, pins, source identifier and status',()=>{
  const director=sample('short-drama-director',{source:'builtin',category:'director_suite',boundStages:['story','video']});
  const mine=sample('sd-my-film',{title:'对白精修',category:'director_suite',boundStages:['story','storyboard'],enabled:false});
  const source=[director,mine,sample('music',{boundStages:['sound']})];
  const pinned=new Set([mine.name]),drafted=new Set([director.name]);
  const all=browseSkills(source,'','all','all',pinned,drafted);
  expect(all.rows[0]).toBe(mine);
  expect(all.counts.get('story')).toBe(2);
  expect(all.counts.get('sound')).toBe(1);
  expect(browseSkills(source,'精修 SD-','user','storyboard',pinned,drafted).rows).toEqual([mine]);
  expect(browseSkills(source,'导演 视频','drafts','video',pinned,drafted).rows).toEqual([director]);
  expect(browseSkills(source,'','disabled','all',pinned,drafted).rows).toEqual([mine]);
  expect(source[0]).toBe(director);
  expect(profile({...director,source:'user',title:'我的自定义导演'}).title).toBe('我的自定义导演');
});

test('new skill IDs avoid case collisions, unsafe names and reserved Windows device identifiers',()=>{
  const items=[sample('MY-SKILL-01'),sample('my-skill-03')];
  expect(nextId(items)).toBe('my-skill-02');
  for(const key of ['my-skill-01','AUX','COM1','../draft','__proto__','x','name!'])expect(skillNameError(key,items)).not.toBe('');
  expect(skillNameError('film_rules-24',items)).toBe('');
  const draft=newSource('film_rules-24','台词校对','保留“方言”，标出 "引号"。\n逐句改写。',['story']);
  expect(draft).toContain('\nname: film_rules-24\n');
  expect(draft).toContain('\n# 台词校对\n');
  expect(draft).toContain('保留“方言”，标出 "引号"。\n逐句改写。');
  expect(draft.split('\n')[2]).toMatch(/^description: "[^"]+"$/);
});

test('skill import checks direct targets and overlapping folders with mixed separators',()=>{
  const root='mock/library';
  expect(folderName('mock\\library\\writing\\')).toBe('writing');
  expect(overlapsSkillFolder('MOCK\\library\\writing\\',root)).toBe(true);
  expect(overlapsSkillFolder('mock/library/writing/sub/writing',root)).toBe(true);
  expect(overlapsSkillFolder('mock',root)).toBe(true);
  expect(overlapsSkillFolder('mock/library-other/writing',root)).toBe(false);
  expect(overlapsSkillFolder('incoming/writing',root)).toBe(false);
});

test('section positions match character offsets and skip fenced Markdown examples',()=>{
  const src='# 文档\n\n## 灯光\n~~~markdown\n## 错误标题\n~~~\n说明\n## 构图\n';
  const indexes=headings(src);
  expect(indexes.map(x=>x.label)).toEqual(['灯光','构图']);
  expect(indexes.map(x=>x.line)).toEqual([3,8]);
  expect(src.slice(indexes[1].offset)).toBe('## 构图\n');
});

test('multiple drafts survive an app flush without replacing active rules',async()=>{
  const {data,storage,bank}=memory();
  bank.edit('first','old','change A');
  bank.edit('second','old','change B');
  expect(await flushSession('drafts')).toBe(true);
  const reopened=new SkillDrafts(()=>storage);
  expect(reopened.get('first')).toEqual({base:'old',content:'change A'});
  expect(reopened.get('second')?.content).toBe('change B');
  reopened.drop('first');
  expect(data.size).toBe(1);
});

test('saving one version preserves edits made after the request, including undo to old text',async()=>{
  const {bank}=memory();
  bank.edit('a','first','second');
  bank.edit('a','first','third',true);
  bank.acknowledge('a','second','second');
  expect(bank.get('a')).toEqual({base:'second',content:'third'});
  bank.edit('a','second','second',true);
  bank.acknowledge('a','third','third');
  expect(bank.get('a')).toEqual({base:'third',content:'second'});
  bank.acknowledge('a','second','second');
  expect(bank.get('a')).toBeNull();
  expect(await flushSession()).toBe(true);
});

test('an outstanding save prevents overlapping writes and exit waits until completion',async()=>{
  const {bank}=memory();
  let finish!:()=>void;
  const blocked=new Promise<void>(resolve=>{finish=resolve});
  let operations=0,exited=false;
  const saving=bank.run('save:a',async()=>{operations++;await blocked});
  await bank.run('save:b',async()=>{operations++});
  const exiting=flushSession().then(ok=>{exited=ok});
  await Promise.resolve();
  expect(operations).toBe(1);expect(exited).toBe(false);
  finish();await Promise.all([saving,exiting]);
  expect(exited).toBe(true);expect(bank.busy).toBe('');
});

test('a storage failure keeps drafts in memory, blocks a misleading success and can be retried',async()=>{
  const {storage}=memory();
  let denied=true;
  const bank=new SkillDrafts(()=>{if(denied)throw new Error('暂存不可用');return storage});
  bank.edit('a','base','pending');
  expect(await flushSession()).toBe(false);
  expect(bank.get('a')?.content).toBe('pending');
  denied=false;
  expect(await flushSession()).toBe(true);
  expect(bank.error).toBe(false);
  expect(new SkillDrafts(()=>storage).get('a')?.content).toBe('pending');
});

