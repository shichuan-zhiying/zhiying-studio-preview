import { expect, test } from 'vitest';
// @ts-expect-error The bundled workbench exposes its own Word writer.
import { mdToDocx } from '../resources/drama-workbench-engine/lib/docx.mjs';
import '../resources/drama-workbench-engine/public/direct-import.js';

type LocalImporter = {
  readFile: (
    file: File,
    signal?: AbortSignal,
  ) => Promise<{ text: string; encoding: string; type: string; links?: boolean }>;
  prepareEdit: (
    source: string,
    body: string,
    mode?: 'append' | 'insert',
    caret?: number,
  ) => { at: number; insert: string; value: string };
  wordParts: (bytes: Uint8Array) => Promise<{ document: string; styles: string }>;
};
const { readFile, prepareEdit, wordParts } = (globalThis as unknown as { directImport: LocalImporter })
  .directImport;
const textFile = (bytes: number[], name = '剧本.txt') => new File([new Uint8Array(bytes)], name);

test('中文文本支持 UTF-8、带 BOM 的 UTF-16 和 Windows 中文编码，保留分段', async () => {
  const value = '第一幕\n\n车站。';
  const utf = await readFile(new File(['\uFEFF第一幕\r\n\r\n车站。'], '故事.MD'));
  expect(utf).toMatchObject({ text: value, type: 'Markdown', encoding: 'UTF-8' });
  const be = Buffer.from('\uFEFF' + value, 'utf16le').swap16();
  expect((await readFile(textFile([...be]))).text).toBe(value);
  expect((await readFile(textFile([...Buffer.from('\uFEFF' + value, 'utf16le')]))).text).toBe(value);
  expect(
    await readFile(textFile([0xd6, 0xd0, 0xce, 0xc4, 0x0d, 0x0a, 0xbe, 0xe7, 0xb1, 0xbe])),
  ).toMatchObject({ text: '中文\n剧本', encoding: 'GB18030 / GBK' });
});

test('二进制、旧格式、不可见内容和超大文档均在写入前被拒绝', async () => {
  await expect(readFile(textFile([0x50, 0x4b, 3, 4, 5]))).rejects.toThrow('纯文本');
  await expect(readFile(textFile([65, 0, 66, 0]))).rejects.toThrow('纯文本');
  await expect(readFile(new File(['内容'], '旧剧本.doc'))).rejects.toThrow('另存为');
  await expect(readFile(new File(['内容'], '图片.jpg'))).rejects.toThrow('请选择');
  await expect(readFile(new File([' \t\r\n'], '无内容.txt'))).rejects.toThrow('文字');
  await expect(readFile(new File(['x'.repeat(2_000_001)], '长文.txt'))).rejects.toThrow('200 万');
  const oversized = {
    name: '片场.docx',
    size: 32 * 1024 * 1024 + 1,
    arrayBuffer: () => {
      throw Error('不应加载过大的文件');
    },
  } as unknown as File;
  await expect(readFile(oversized)).rejects.toThrow('32 MB');
});

test('接受工作台生成的 Word，提取正文和样式，并核对压缩内容长度', async () => {
  const source = '# 路灯\n\n## 开场\n\n黄昏 & 风。\n\n| 镜头 | 动作 |\n|---|---|\n| 01 | 下车 |';
  const zipped = await mdToDocx(source, '.');
  const parts = await wordParts(zipped);
  expect(parts.document).toContain('<w:tbl>');
  expect(parts.document).toContain('黄昏 &amp; 风。');
  expect(parts.styles).toContain('Heading2');
  await expect(wordParts(zipped.slice(0, -20))).rejects.toThrow('Word');
  const changed = Buffer.from(zipped);
  const directory = changed.readUInt32LE(changed.length - 6);
  const entry = changed.indexOf('word/document.xml', directory) - 46;
  expect(changed.readUInt32LE(entry)).toBe(0x02014b50);
  changed.writeUInt32LE(15 * 1024 * 1024, entry + 24);
  await expect(wordParts(changed)).rejects.toThrow('样式过大');
  await expect(readFile(textFile([0xd0, 0xcf, 0x11, 0xe0], '文档.docx'))).rejects.toThrow('密码');
});

test('图片链接保留为文字，未请求图片，正文内的标点与表格保留', async () => {
  const data = '## 第一集\n\n![远景](images/远景.png)\n\n| 时间 | 内容 |\n|---|---|\n|00|风起|';
  const file = await readFile(new File([data], '第一集.markdown'));
  expect(file.links).toBe(true);
  expect(file.text).toBe(data.replace('![', '\\!['));
});

test('默认另起一段追加，插入不替换光标附近的原稿或拆分表情', () => {
  expect(prepareEdit('甲', '乙').value).toBe('甲\n\n乙');
  expect(prepareEdit('甲\n', '乙').value).toBe('甲\n\n乙');
  expect(prepareEdit('甲\n\n', '乙').value).toBe('甲\n\n乙');
  expect(prepareEdit('', '乙').value).toBe('乙');
  expect(prepareEdit('甲乙', '丙', 'insert', 1).value).toBe('甲丙乙');
  expect(prepareEdit('甲🌊乙', '丙', 'insert', 2).value).toBe('甲🌊丙乙');
  expect(() => prepareEdit('甲'.repeat(1_999_999), '乙')).toThrow('200 万');
});

test('取消与文件读取错误均给出明确结果，不会返回半份文档', async () => {
  const stopped = new AbortController();
  stopped.abort();
  await expect(readFile(new File(['正文'], '剧本.md'), stopped.signal)).rejects.toMatchObject({
    name: 'AbortError',
  });
  const changed = {
    name: '文本文档.txt',
    size: 9,
    arrayBuffer: async () => new ArrayBuffer(3),
  } as unknown as File;
  await expect(readFile(changed)).rejects.toThrow('变化');
  const unreadable = {
    name: '文本文档.txt',
    size: 7,
    arrayBuffer: async () => {
      throw Error('I/O');
    },
  } as unknown as File;
  await expect(readFile(unreadable)).rejects.toThrow('无法读取文件');
});
