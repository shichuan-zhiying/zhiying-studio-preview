import { test, expect, vi, afterEach } from 'vitest';
import { videoLength, validateVideo, renderPlan } from '@shared/video-length';
import { toClip } from '@shared/delivery';
import type { CanvasFlowNode } from '@shared/canvas-types';
// @ts-expect-error The embedded engine is plain JavaScript
import { createTask } from '../resources/drama-workbench-engine/lib/seedance.mjs';
const mk = (durationSec: number, generateCount = 1): CanvasFlowNode => ({
  id: 'sync_vid_1',
  type: 'studioNode',
  position: { x: 0, y: 0 },
  data: { kind: 'video_gen', title: '试片', prompt: '横拍', status: 'idle', durationSec, generateCount },
});
test('短特写按服务下限生成，不放大时间线', () => {
  const n = mk(1.36, 3);
  expect(videoLength(n.data)).toMatchObject({ rendered: 4, planned: 1.36 });
  expect(toClip(n).durationSec).toBe(1.36);
  expect(renderPlan([n, mk(4.01)])).toEqual({ planned: 5.37, requested: 17, variants: 4 });
  n.data.generationSec = 6;
  expect(renderPlan([n]).requested).toBe(18);
  expect(toClip(n).durationSec).toBe(1.36);
});
test('浮点尾差不多收一秒，镜头不能被批量参数意外截短', () => {
  expect(videoLength(mk(4.00000001).data).rendered).toBe(4);
  const d = mk(5.03).data;
  d.generationSec = 4;
  expect(validateVideo(d, 'doubao-seedance-2-5-260628')).toBe(6);
  expect(() => validateVideo(mk(30.12).data, 'doubao-seedance-2-5-260628')).toThrow(/30/);
});
test('快速版不提交超出服务限制的任务', () => {
  const flash = 'doubao-seedance-2-5-flash-261115';
  expect(() => validateVideo(mk(16).data, flash)).toThrow(/15/);
  expect(() => validateVideo({ ...mk(5).data, clarity: '1080P' }, flash)).toThrow(/720/);
  expect(validateVideo({ ...mk(24).data, clarity: '1080P' }, 'doubao-seedance-2-5-260628')).toBe(24);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function mockGateway(problem = false) {
  vi.stubEnv('ARK_API_KEY', 'unit-test-fake');
  vi.stubEnv('ARK_BASE_URL', 'https://fixture.invalid/api/v3');
  const requests: any[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (new URL(url).hostname !== 'fixture.invalid') throw Error('仅允许模拟服务');
      requests.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(
        JSON.stringify(problem ? { message: 'references require public HTTP(S) URLs' } : { id: 'task_test' }),
        { status: problem ? 400 : 200 }
      );
    })
  );
  return requests;
}
test('首尾帧提交按首图自适应，角色顺序不变', async () => {
  const calls = mockGateway(),
    file = 'resources/assets/icon_256.png';
  for (const mode of ['first', 'firstlast', 'omni']) {
    const req = {
      prompt: '生成画面',
      mode,
      ratio: '16:9',
      images: mode === 'firstlast' ? [file, file] : [file],
      duration: 4,
      resolution: '720p',
    };
    expect(await createTask({}, req)).toBe('task_test');
  }
  expect(calls.map((x) => x.body.ratio)).toEqual(['adaptive', 'adaptive', '16:9']);
  expect(calls[1].body.content.slice(1).map((i: any) => i.role)).toEqual(['first_frame', 'last_frame']);
  expect(calls[2].body.content[1].role).toBe('reference_image');
});
test('参考图格式被拒绝时仅提交一次，保留排查信息', async () => {
  const calls = mockGateway(true);
  await expect(
    createTask(
      {},
      {
        model: 'doubao-seedance-2.5-wy',
        mode: 'first',
        images: ['resources/assets/icon_256.png'],
        ratio: '16:9',
        duration: 4,
        prompt: '侧面推进',
      }
    )
  ).rejects.toThrow(/核对服务商/);
  expect(calls).toHaveLength(1);
  expect(calls[0].body.metadata.ratio).toBe('adaptive');
});


import { localShotPrompt } from '@shared/video-length';
// @ts-expect-error Runtime engine JavaScript
import { clipPlan, shotBody } from '../resources/drama-workbench-engine/lib/video.mjs';
const range = (a:number,b:number) => ({time:{start:a,end:b}});
const standard = { min:4, max:30, name:'Seedance' };
test('提示词分组也保留亚秒剪辑长度并说明实际申请用量', () => {
  const shot=clipPlan([range(28.72,29.96)],standard);
  expect(shot).toMatchObject({generationSec:4,dur:1.24,warn:''});
  expect(shot.lengthNote).toContain('剪辑时取 1.24 秒');
  expect(clipPlan([range(4,8.00000001)],standard)).toMatchObject({generationSec:4,dur:4,lengthNote:''});
  expect(clipPlan([range(2,6.04)],standard)).toMatchObject({generationSec:5,dur:4.04});
});
test('时间线错误继续提示，不能自动改成正常短镜头',()=>{
 expect(clipPlan([range(4,3)],standard).warn).toContain('结束时间');
 expect(clipPlan([range(0,2),range(3,5)],standard).warn).toContain('不连续');
 expect(clipPlan([range(0,30.04)],standard).warn).toContain('上限');
 expect(clipPlan([{}],standard).warn).toContain('没写时间');
 expect(clipPlan([],standard).warn).toContain('没有分镜');
});
test('单镜头发送时移除全片时间码，不改手写调度和素材编号',()=>{
 const text='参考图：@图片6\n\n### 分镜6（22.32秒到25.48秒）\n\n1.2 秒时眨眼。';
 expect(localShotPrompt(text)).toBe('参考图：@图片6\n\n1.2 秒时眨眼。');
 expect(localShotPrompt('小镇时钟指向 23:59，停五秒。')).toBe('小镇时钟指向 23:59，停五秒。');
 expect(shotBody('\x60\x60\x60text\r\n小路。\r\n\x60\x60\x60')).toBe('小路。');
});
test('多镜头保留相对时间码',()=>{
 const text='### 分镜10（20秒到21.36秒）\n走近。\n### 分镜11（21.36秒到24秒）\n停下。';
 expect(localShotPrompt(text)).toBe('分镜10（0秒到1.36秒）\n走近。\n分镜11（1.36秒到4秒）\n停下。');
});


import { parseShotRatio } from '@main/services/canvas-service';
test('形容道具的方形、竖屏手机和时钟都不会覆盖项目画幅',()=>{
  for(const value of ['城门边有方形钟楼','方形玻璃窗','竖屏手机亮起。','手表显示 21:19:16','有人在用横屏电脑']){
   expect(parseShotRatio(value,'横屏 16:9','9:16')).toBe('16:9');
  }
  expect(parseShotRatio('一座方形钟楼','竖屏','16:9')).toBe('9:16');
  expect(parseShotRatio('画幅：方形，雪地。','16:9','9:16')).toBe('1:1');
  expect(parseShotRatio('竖屏构图，厂房。','16:9','1:1')).toBe('9:16');
  expect(parseShotRatio('画面尺寸 3 ： 4，手套。','9:16','16:9')).toBe('3:4');
});
