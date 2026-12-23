import { describe, expect, it } from 'vitest';
import {
  groupCommands, moveSelection, rankCommands, rememberCommand, type CommandDescriptor,
} from '../src/renderer/components/commandSearch';

function command(id: string, scope: CommandDescriptor['scope'], title: string, aliases = '', detail = '', keys?: string) {
  return { id, scope, title, aliases, detail, keys, group: scope === 'projects' ? '项目' : '操作' };
}
const commands = [
  command('a', 'projects', '潮汐 · 第 03 集', '星标 奇幻系列 第3集', '奇幻系列'),
  command('b', 'projects', '夏日-回信', '画布'),
  command('c', 'projects', '后院的灯'),
  command('d', 'projects', 'Tide 04'),
  command('new', 'create', '新建项目', '新建剧本 创建', '选择画幅', 'Ctrl N'),
  command('canvas', 'create', '无限画布', '画布 节点'),
  command('docs', 'create', '创作文档', '审阅 剧本 文字分镜', '修改图片提示词和视频提示词'),
  command('shots', 'create', '视频分镜', '视频提示词 分镜 运镜'),
  command('settings', 'system', '写作账号', 'Gemini GPT 切换'),
  command('plus', 'system', '放大界面', '缩放', '', 'Ctrl +'),
  command('minus', 'system', '缩小界面', '缩放', '', 'Ctrl −'),
];

describe('command search', () => {
  it('normalizes full-width letters, numbers, separators and case', () => {
    expect(rankCommands(commands, 'ｔＩＤＥ－０４', 'all')[0].item.id).toBe('d');
    expect(rankCommands(commands, '夏日回信', 'projects')[0].item.id).toBe('b');
  });
  it('accepts short pinyin hints while prioritizing literal titles', () => {
    const direct = command('literal', 'projects', 'XJXM');
    expect(rankCommands([...commands, direct], 'xjxm', 'all').map(r => r.item.id)).toEqual(['literal', 'new']);
    expect(rankCommands(commands, 'cx', 'projects')[0].item.id).toBe('a');
    expect(rankCommands(commands, 'QHXL', 'projects')[0].item.id).toBe('a');
  });
  it('requires all tokens and supports cross-field search', () => {
    expect(rankCommands(commands, '潮汐 奇幻 ０３', 'all').map(r => r.item.id)).toEqual(['a']);
    expect(rankCommands(commands, '潮汐 04', 'all')).toEqual([]);
    expect(rankCommands(commands, 'gpt 切换', 'create')).toEqual([]);
    expect(rankCommands(commands, 'gPt 切换', 'system')[0].item.id).toBe('settings');
  });
  it('routes only an explicit project suffix and preserves exact titles', () => {
    const route = rankCommands(commands, '潮汐 画布', 'all');
    expect(route.map(r => [r.item.id, r.target])).toEqual([['a', 'canvas']]);
    expect(rankCommands(commands, '夏日 workflow', 'all')[0].target).toBe('workflow');
    const exact = command('named', 'projects', '潮汐 画布');
    const results = rankCommands([...commands, exact], '潮汐 画布', 'all');
    expect(results[0].item.id).toBe('named');
    expect(results[0].target).toBeUndefined();
  });
  it('prefers the named action over incidental text and a project type', () => {
    expect(rankCommands(commands, '视频提示词', 'all')[0].item.id).toBe('shots');
    expect(rankCommands(commands, '画布', 'all')[0].item.id).toBe('canvas');
    expect(rankCommands(commands, '画布', 'projects')[0].item.id).toBe('b');
  });
  it('matches keyboard shortcuts and keeps plus and minus distinct', () => {
    for (const k of ['Ctrl N', 'ctrl+n', 'CTRL ＋ Ｎ']) expect(rankCommands(commands, k, 'all')[0].item.id).toBe('new');
    expect(rankCommands(commands, 'Ctrl++', 'all')[0].item.id).toBe('plus');
    expect(rankCommands(commands, 'Ctrl+-', 'all')[0].item.id).toBe('minus');
  });
  it('handles empty, unmatched and scoped input', () => {
    expect(rankCommands(commands, '  ', 'all')).toHaveLength(commands.length);
    expect(rankCommands(commands, '未知功能', 'all')).toEqual([]);
    expect(rankCommands([], 'xx', 'all')).toEqual([]);
    expect(rankCommands(commands, '', 'projects')).toHaveLength(4);
  });
});

describe('quick switch navigation', () => {
  it('shows every command once even when history contains duplicates or obsolete entries', () => {
    const visible = groupCommands(commands, '', 'all', ['new', 'settings', 'new', 'gone', 'a']);
    expect(visible.map(r => r.item.id).slice(0, 5)).toEqual(['a', 'b', 'c', 'new', 'settings']);
    expect(visible.map(r => r.item.id).sort()).toEqual(commands.map(c => c.id).sort());
    expect(visible.at(-1)?.item.id).toBe('d');
    expect(visible.filter(r => r.header).map(r => r.header)).toEqual(['项目', '最近使用', '操作', '更多项目']);
  });
  it('does not let history or project grouping change a search order or a scoped list', () => {
    expect(groupCommands(commands, '画布', 'all', ['new'])[0].item.id).toBe('canvas');
    expect(groupCommands(commands, '', 'projects', ['d']).map(r => r.item.id)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('moves a reused action to the top and bounds history', () => {
    expect(rememberCommand(['a', 'b', 'c', 'd', 'e', 'f'], 'c')).toEqual(['c', 'a', 'b', 'd', 'e']);
  });
  it('wraps arrow keys, clamps page jumps, and tolerates empty results', () => {
    expect(moveSelection(0, 5, 'ArrowUp', 9)).toBe(4);
    expect(moveSelection(4, 5, 'ArrowDown', 9)).toBe(0);
    expect(moveSelection(3, 5, 'PageDown', 9)).toBe(4);
    expect(moveSelection(1, 5, 'PageUp', 9)).toBe(0);
    expect(moveSelection(1, 5, 'End', 9)).toBe(4);
    expect(moveSelection(2, 5, 'Home', 9)).toBe(0);
    expect(moveSelection(0, 0, 'ArrowDown', 9)).toBe(0);
  });
});
