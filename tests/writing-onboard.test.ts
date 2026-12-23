import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import {
  WriterCard,
  accountState,
  updateAccounts,
  writerModelChoice,
  writerStatus,
} from '@renderer/components/WritingAccounts';
import type { WriterInfo, WriterKind } from '@shared/types';

const models = ['gemini-fixture-low', 'gemini-fixture-medium', 'gemini-fixture-high'];
function profile(kind: WriterKind, extra: Partial<WriterInfo> = {}): WriterInfo {
  return {
    kind,
    installed: true,
    signedIn: true,
    models: kind === 'agy' ? models : [],
    active: false,
    model: '',
    apiKeyMode: false,
    ...extra,
  };
}
function cards() {
  return { agy: { choice: models[1], info: profile('agy') }, codex: { choice: '', info: profile('codex') } };
}
function render(
  kind: WriterKind,
  account: React.ComponentProps<typeof WriterCard>['account'],
  locked = false,
) {
  return renderToStaticMarkup(
    React.createElement(WriterCard, {
      account,
      kind,
      locked,
      panel: null,
      main: () => {},
      test: () => {},
      choose: () => {},
      retry: () => {},
    }),
  );
}

test('优先保留新选模型，再使用已保存模型、默认档位或首个有效模型', () => {
  const signed = profile('agy', { active: true, model: models[2] });
  expect(writerModelChoice(signed, models[0])).toBe(models[0]);
  expect(writerModelChoice(signed, 'gemini-expired')).toBe(models[2]);
  expect(writerModelChoice(profile('agy'))).toBe(models[1]);
  expect(writerModelChoice(profile('agy', { models: [models[2]] }))).toBe(models[2]);
  expect(writerModelChoice(profile('agy', { signedIn: false }))).toBe('');
  expect(writerModelChoice(profile('codex', { models, model: models[1] }), models[1])).toBe('');
});

test('引擎默认账号尚未在桌面确认时不显示为已选中', () => {
  const server = profile('agy', { active: true, model: models[1] });
  const desktop = { activeBrainMode: 'user_account' as const, activeWritingProviderId: 'user-account-agy' };
  expect(writerStatus(server, desktop).active).toBe(false);
  expect(writerStatus(server, { ...desktop, writerChoice: 'codex' }).active).toBe(false);
  expect(writerStatus(server, { ...desktop, writerChoice: 'agy' }).active).toBe(true);
  expect(
    writerStatus(server, { ...desktop, writerChoice: 'agy', activeBrainMode: 'custom_api' }).active,
  ).toBe(false);
  expect(
    writerStatus(server, { ...desktop, writerChoice: 'agy', activeWritingProviderId: 'other' }).active,
  ).toBe(false);
  expect(server.active).toBe(true);
});

test('切换账号成功后，另一端较晚返回的状态不会覆盖选择或导致两个当前账号', () => {
  const start = cards();
  start.agy.info.active = true;
  const picked = updateAccounts(
    start,
    { kind: 'codex', action: 'select' },
    profile('codex', { active: true }),
    'codex',
  );
  expect(picked.codex.info?.active).toBe(true);
  expect(picked.agy.info?.active).toBe(false);
  const late = updateAccounts(
    picked,
    { kind: 'agy', action: 'status' },
    profile('agy', { active: true, model: models[0] }),
    'codex',
  );
  expect(late.codex.info?.active).toBe(true);
  expect(late.agy.info?.active).toBe(false);
  expect(start.agy.info.active).toBe(true);
});

test('选择未完成时保留另一端状态，修改模型后先提示待应用', () => {
  const start = cards();
  start.agy.info.active = true;
  start.agy.info.model = models[0];
  const failed = updateAccounts(
    start,
    { kind: 'codex', action: 'select' },
    profile('codex', { signedIn: false }),
    null,
  );
  expect(failed.codex.error).toContain('尚未切换');
  expect(accountState('agy', failed.agy)).toMatchObject({
    active: false,
    status: '待应用',
    label: '用于写作',
  });
  expect(failed.agy.info?.active).toBe(true);
});

test('缺少模型、未安装和检测失败分别给出可行的下一步，不展示试写或密码输入', () => {
  const empty = updateAccounts(
    cards(),
    { kind: 'agy', action: 'status' },
    profile('agy', { models: [] }),
    null,
  );
  const markup = render('agy', empty.agy);
  expect(markup).toContain('重新检测');
  expect(markup).toContain('role="alert"');
  expect(markup).not.toMatch(/data-test-writer|<select/);
  const missing = render('codex', {
    choice: '',
    info: profile('codex', { installed: false, signedIn: false }),
  });
  expect(missing).toContain('安装向导');
  expect(missing).not.toMatch(/<input|测试写作|用于写作/);
  const failed = render('agy', { choice: '', error: '暂时无法检测' });
  expect(failed).toContain('检测失败');
  expect(failed).toContain('重新检测');
});

test('测试结果只属于当前模型，切换模型和重新检测都不能沿用已通过的标记', () => {
  const ok = updateAccounts(
    cards(),
    { kind: 'agy', action: 'test' },
    profile('agy', { verified: true }),
    null,
  );
  expect(ok.agy.tested).toBe(true);
  expect(ok.agy.info?.active).toBe(false);
  const changed = updateAccounts(
    ok,
    { kind: 'agy', action: 'select' },
    profile('agy', { active: true, model: models[0] }),
    'agy',
  );
  expect(changed.agy.tested).toBe(false);
  expect(changed.agy.choice).toBe(models[0]);
  const fresh = updateAccounts(ok, { kind: 'agy', action: 'status' }, profile('agy'), null);
  expect(fresh.agy.tested).toBe(false);
  const noReply = updateAccounts(ok, { kind: 'agy', action: 'test' }, profile('agy'), null);
  expect(noReply.agy.tested).toBe(false);
  expect(noReply.agy.error).toContain('测试回复');
});

test('账单提醒、模型标注和登录取消在操作时保持可见', () => {
  const api = render('codex', { choice: '', info: profile('codex', { apiKeyMode: true }) });
  expect(api).toContain('单独计费');
  expect(api).not.toContain('<select');
  const rendered = render('agy', cards().agy);
  expect(rendered).toContain('aria-label="Gemini 模型"');
  expect(rendered).toContain('Gemini Fixture · 中');
  expect(rendered).toContain('value="gemini-fixture-medium"');
  const waiting = render(
    'codex',
    { choice: '', info: profile('codex', { signedIn: false }), pending: 'login' },
    true,
  );
  expect(waiting).toContain('取消登录');
  expect(waiting).not.toContain('disabled=""');
  const other = render('agy', cards().agy, true);
  expect(other.match(/disabled=""/g)).toHaveLength(3);
});
