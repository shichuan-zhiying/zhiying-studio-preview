import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SkillService } from '@main/services/skill-service';
import { resolveAppPaths } from '@main/storage/paths';
const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const root of roots.splice(0))
    if (path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('zs-skill-'))
      await fs.rm(root, { recursive: true, force: true });
});
async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'zs-skill-'));
  roots.push(root);
  const paths = resolveAppPaths({
    installResourcesDir: root,
    userDataDir: path.join(root, 'data'),
    documentsDir: root,
  });
  const service = new SkillService(paths);
  const src = path.join(root, 'pick', 'scene'),
    live = path.join(paths.userSkillsDir, 'scene');
  await fs.mkdir(path.join(src, 'reference'), { recursive: true });
  await fs.writeFile(path.join(src, 'SKILL.md'), '新的版本');
  await fs.writeFile(path.join(src, 'reference', 'notes.md'), '备注');
  await service.saveSkill({ name: 'scene', content: '原始规则', isNew: true });
  return { service, src, live, paths, root };
}
it('leaves the original folder untouched for self-import or an ancestor', async () => {
  const { service, live, paths, root } = await fixture();
  await expect(service.importSkillFolder(live)).rejects.toThrow(/以外/);
  await fs.writeFile(path.join(root, 'SKILL.md'), '包含库');
  await expect(service.importSkillFolder(root)).rejects.toThrow(/包含/);
  await expect(service.importSkillFolder(paths.userSkillsDir)).rejects.toThrow();
  expect((await service.getSkill('scene')).content).toBe('原始规则');
  expect(await service.listHistory('scene')).toEqual([]);
});
it('keeps a reversible snapshot including reference files before a replacement and a restore', async () => {
  const { service, src, live } = await fixture();
  const detail = await service.importSkillFolder(src);
  expect(detail.content).toBe('新的版本');
  expect(detail.referenceFiles).toContain('reference/notes.md');
  const prior = await service.listHistory('scene');
  const undo = await service.restoreHistory('scene', prior[0].id);
  expect(undo.content).toBe('原始规则');
  const backup = (await service.listHistory('scene')).find((v) => v.id !== prior[0].id)!;
  await service.restoreHistory('scene', backup.id);
  expect(await fs.readFile(path.join(live, 'reference', 'notes.md'), 'utf8')).toBe('备注');
  expect(await fs.readFile(path.join(src, 'SKILL.md'), 'utf8')).toBe('新的版本');
});
it('rolls back on a failure after the new folder is installed', async () => {
  const { service, src, paths } = await fixture();
  vi.spyOn(service, 'getSkill').mockRejectedValueOnce(new Error('读回失败'));
  await expect(service.importSkillFolder(src)).rejects.toThrow('读回失败');
  expect((await service.getSkill('scene')).content).toBe('原始规则');
  expect((await fs.readdir(paths.userSkillsDir)).filter((n) => n.startsWith('.replace-'))).toEqual([]);
});
it('does not replace an unrelated directory or use a reserved hidden name', async () => {
  const { service, src, paths } = await fixture();
  const other = path.join(paths.userSkillsDir, 'notes');
  await fs.mkdir(other);
  await fs.writeFile(path.join(other, 'text.txt'), 'keep');
  const renamed = path.resolve(src, '../notes');
  await fs.rename(src, renamed);
  await expect(service.importSkillFolder(renamed)).rejects.toThrow(/已有其他/);
  expect(await fs.readFile(path.join(other, 'text.txt'), 'utf8')).toBe('keep');
  await expect(service.saveSkill({ name: '.history', content: '修改' })).rejects.toThrow();
});
it('serializes simultaneous imports and keeps both backups', async () => {
  const { service, src } = await fixture();
  const other = path.resolve(src, '../../other/scene');
  await fs.mkdir(other, { recursive: true });
  await fs.writeFile(path.join(other, 'SKILL.md'), '第三版');
  await Promise.all([service.importSkillFolder(src), service.importSkillFolder(other)]);
  expect((await service.getSkill('scene')).content).toBe('第三版');
  expect((await service.listHistory('scene')).length).toBe(2);
});
