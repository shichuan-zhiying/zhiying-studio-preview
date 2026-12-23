import { expect, test } from 'vitest';
import { selectableModels } from '@main/services/writing-accounts';
// @ts-expect-error Embedded workbench is standalone ESM.
import { DEFAULT_TEAM, AGY_MODELS, formatAgyModelLabel } from '../resources/drama-workbench-engine/lib/providers.mjs';
// @ts-expect-error Embedded workbench is standalone ESM.
import { pickStudioRole } from '../resources/drama-workbench-engine/lib/project.mjs';

test('账号模型枚举同时支持 Gemini、Helium、Orchestrator 与 Claude 5.5 并过滤无关行', () => {
  const raw = [
    'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
    'gemini-helium-xhigh\tGemini Helium (XHigh)',
    'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
    'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
    'claude-sonnet-5-5-medium\tClaude Sonnet 5.5 (Medium)',
    'other-invalid-row',
    'gemini-4-neon-xhigh',
  ].join('\n');
  expect(selectableModels(raw)).toEqual([
    'gemini-4-neon-xhigh',
    'gemini-helium-xhigh',
    'gemini-pro-orchestrator-neon',
    'claude-opus-5-5-high',
    'claude-sonnet-5-5-medium',
  ]);
  expect(AGY_MODELS.some((m: { id: string }) => m.id === 'studio-auto')).toBe(true);
  expect(AGY_MODELS.some((m: { id: string }) => m.id === 'gemini-pro-orchestrator-neon')).toBe(true);
  expect(AGY_MODELS.some((m: { id: string }) => m.id === 'gemini-helium-xhigh')).toBe(true);
  expect(formatAgyModelLabel('studio-auto')).toBe('智能分工');
  expect(formatAgyModelLabel('gemini-pro-orchestrator-neon')).toBe('Orchestrator (Neon)');
  expect(formatAgyModelLabel('gemini-helium-xhigh')).toBe('Gemini Helium · 极高');
  expect(formatAgyModelLabel('claude-opus-5-5-high')).toBe('Claude Opus 5.5 · 高');
});

test('智能分工默认品质优先、不烧 Claude 池，并按创作阶段正确路由', () => {
  expect(DEFAULT_TEAM).toEqual({
    director: 'gemini-4-neon-xhigh',
    executor: 'gemini-helium-xhigh',
    decomposer: 'gemini-helium-xhigh',
    inspector: 'gemini-4-neon-xhigh',
    chore: 'gemini-helium-medium',
    choreFast: true,
  });

  expect(pickStudioRole('帮我新写第一集剧本大纲', {}, '', DEFAULT_TEAM)).toMatchObject({
    role: 'director',
    model: 'gemini-4-neon-xhigh',
  });
  expect(pickStudioRole('整体重写第3场分镜与站位', {}, '', DEFAULT_TEAM)).toMatchObject({
    role: 'director',
    model: 'gemini-4-neon-xhigh',
  });
  expect(pickStudioRole('拆解这个视频', { viral: true }, '', DEFAULT_TEAM)).toMatchObject({
    role: 'decomposer',
    model: 'gemini-helium-xhigh',
  });
  expect(pickStudioRole('按验收意见返工第2组', { acceptRework: true }, '', DEFAULT_TEAM)).toMatchObject({
    role: 'executor',
    model: 'gemini-helium-xhigh',
  });
  expect(pickStudioRole('【修改意见】\n选中的原文：「站位」\n修改意见：把画面人物视线和站位逻辑改顺', { annotate: true }, '', DEFAULT_TEAM)).toMatchObject({
    role: 'director',
    model: 'gemini-4-neon-xhigh',
  });
  expect(pickStudioRole('【修改意见】\n选中的原文：「他走了」\n修改意见：改顺口一点', { annotate: true }, '', DEFAULT_TEAM)).toMatchObject({
    role: 'executor',
    model: 'gemini-helium-xhigh',
  });
  expect(pickStudioRole('把文档里的错别字和标点统一改一下', {}, '', DEFAULT_TEAM)).toMatchObject({
    role: 'chore',
    model: 'gemini-helium-medium',
  });
  expect(pickStudioRole('把文档里的错别字和标点统一改一下', {}, '', { ...DEFAULT_TEAM, choreFast: false })).toMatchObject({
    role: 'executor',
    model: 'gemini-helium-xhigh',
  });
  expect(pickStudioRole('继续', {}, 'director', DEFAULT_TEAM)).toMatchObject({
    role: 'director',
    model: 'gemini-4-neon-xhigh',
  });
});
