import { test, expect } from 'vitest';
import { exampleDocs } from '@main/services/example-project';
// @ts-expect-error JS engine is bundled at runtime.
import { autocheck, parseImageEntries } from '../resources/drama-workbench-engine/lib/autocheck.mjs';
// @ts-expect-error JS engine is bundled at runtime.
import { parseDoc } from '../resources/drama-workbench-engine/lib/video.mjs';
test('本地体验示例通过制作引擎核对并包含 4 个镜头和 3 条生图任务', () => {
  const files = {
    assets: exampleDocs['提示词/图片提示词.md'],
    blocking: exampleDocs['提示词/分镜.md'],
    storyboard: exampleDocs['提示词/视频提示词.md'],
    sound: exampleDocs['提示词/配音音乐提示词.md'],
  };
  expect(autocheck(files).issues).toEqual([]);
  const images = parseImageEntries(files.assets, 'image');
  expect(images).toHaveLength(3);
  expect(images.every((i: { prompt: string }) => !!i.prompt)).toBe(true);
  const video = parseDoc(files.storyboard);
  expect(video.shots).toHaveLength(4);
});


test('Windows 文件换行、BOM 和围栏尾空格不丢提示词', () => {
  const tick = '\x60\x60\x60';
  const doc = '\uFEFF### @图片1 · 示意图\r\n尺寸：横版\r\n' + tick + 'text   \r\n左侧一盏灯。\r\n右侧空座。\r\n'+tick;
  const parsed = parseImageEntries(doc, 'image');
  expect(parsed).toHaveLength(1);
  expect(parsed[0].prompt).toBe('左侧一盏灯。\n右侧空座。');
});
test('图片识别参考图别名并忽略正文里模拟的素材说明', () => {
  const tick = '\x60\x60\x60';
  for (const line of ['参考图','参考图片','引用','参考']) {
    const md = '### @图片2 · 场景\n'+line+'：@图片1、素材/旧灯.png\n'+tick+'text\n参考：@图片8 只是标牌。\n'+tick;
    const [entry] = parseImageEntries(md,'image');
    expect(entry.refs).toEqual([1]);
    expect(entry.assetRefs).toEqual(['素材/旧灯.png']);
  }
});
test('Windows 导出后重新载入的全套样例与原稿使用相同的图片任务', () => {
  const assets = exampleDocs['提示词/图片提示词.md'];
  expect(parseImageEntries(assets.replaceAll('\n','\r\n'),'file')).toEqual(parseImageEntries(assets,'file'));
});
