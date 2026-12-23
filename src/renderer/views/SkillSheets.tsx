import React, { useRef, useState } from 'react';
import { Check, CircleAlert, LoaderCircle, Plus } from 'lucide-react';
import { Sheet } from '@renderer/components/StudioLaunch';
import type { SkillDetail, SkillSummary } from '@shared/types';
import { nextId, profile, skillNameError, stages, type Lane } from './skill-library';
import { composeKey, skillDrafts } from './skill-drafts';
import { SkillGlyph } from './SkillArt';

export interface NewSkill {
  title: string;
  id: string;
  goal: string;
  tasks: string[];
}
export type DialogState =
  | { type: 'create' }
  | { type: 'stages'; detail: SkillDetail }
  | { type: 'copy'; title: string; text: string }
  | { type: 'confirm'; title: string; message: string; submit: string; danger?: boolean; action: () => void };

function fresh(lane: Lane): NewSkill {
  return { title: '', id: '', goal: '', tasks: lane === 'all' ? [] : [lane] };
}
function initial(lane: Lane): NewSkill {
  try {
    const saved = JSON.parse(skillDrafts.get(composeKey)?.content || 'null');
    if (
      saved &&
      typeof saved.title === 'string' &&
      typeof saved.goal === 'string' &&
      typeof saved.id === 'string' &&
      Array.isArray(saved.tasks) &&
      saved.tasks.every((v: unknown) => stages.some(([key]) => key === v))
    )
      return saved;
  } catch {
    /* A malformed old draft should never block a new skill. */
  }
  return fresh(lane);
}

function StagePicker({
  tasks,
  update,
  disabled,
}: {
  tasks: string[];
  update: (items: string[]) => void;
  disabled: boolean;
}) {
  return (
    <div className="zs-sk-stagegrid" role="group" aria-label="关联创作任务">
      {stages.map(([key, label]) => {
        const checked = tasks.includes(key);
        return (
          <button
            key={key}
            className="zs-sk-tone"
            data-art={key}
            type="button"
            aria-pressed={checked}
            disabled={disabled}
            onClick={() => update(checked ? tasks.filter((item) => item !== key) : [...tasks, key])}
          >
            <SkillGlyph kind={key} size={16} />
            {label}
            {checked && <Check size={13} />}
          </button>
        );
      })}
    </div>
  );
}
interface SheetProps {
  state: DialogState;
  lane: Lane;
  items: SkillSummary[];
  busy: boolean;
  error: string;
  close: () => void;
  create: (form: NewSkill) => void;
  assign: (detail: SkillDetail, stages: string[]) => void;
}
export function SkillSheets({ state, lane, items, busy, error, close, create, assign }: SheetProps) {
  const [created, setCreated] = useState(() => initial(lane));
  const [tasks, setTasks] = useState(() => (state.type === 'stages' ? state.detail.boundStages : []));
  const [copied, setCopied] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = created.id.trim() || nextId(items);
  const badName = skillNameError(id, items);
  const title = state.type === 'stages' ? '关联任务' : state.type === 'create' ? '新建技能' : state.title;
  const localDraft = skillDrafts.get(composeKey);
  function update(next: Partial<NewSkill>) {
    const value = { ...created, ...next };
    setCreated(value);
    if (value.title || value.id || value.goal) skillDrafts.edit(composeKey, '', JSON.stringify(value));
    else skillDrafts.drop(composeKey);
  }
  const warning = state.type === 'create' ? badName || error : error;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (state.type === 'create' && !badName && created.title.trim())
      create({ ...created, id, title: created.title.trim() });
    if (state.type === 'stages') assign(state.detail, tasks);
    if (state.type === 'confirm') state.action();
    if (state.type === 'copy') {
      area.current?.focus();
      area.current?.select();
      try {
        if (document.execCommand('copy')) setCopied(true);
      } catch {
        /* text is selected for manual copy */
      }
    }
  };
  return (
    <Sheet style="zs-sk-sheet" title={title} close={close} busy={busy}>
      <form className="zs-sheet-pad zs-sk-form" onSubmit={submit}>
        <h2>{title}</h2>
        {state.type === 'create' && (
          <>
            <p className="zs-subtext">写下希望助手遵循的规则，创建后可继续编辑原文。</p>
            <label>
              技能名称
              <input
                data-initial
                disabled={busy}
                placeholder="例如，对话节奏校对"
                maxLength={90}
                value={created.title}
                onChange={(e) => update({ title: e.target.value })}
              />
            </label>
            <label>
              创作要求 <small>选填</small>
              <textarea
                disabled={busy}
                placeholder="检查重复解释，把长段独白拆成动作与简短对白，并给出改写前后对照。"
                rows={3}
                maxLength={4000}
                value={created.goal}
                onChange={(e) => update({ goal: e.target.value })}
              />
            </label>
            <h3>
              关联任务 <small>可多选</small>
            </h3>
            <StagePicker tasks={created.tasks} update={(v) => update({ tasks: v })} disabled={busy} />
            <label>
              文件夹标识 <small>留空自动命名</small>
              <input
                value={created.id}
                disabled={busy}
                maxLength={64}
                placeholder={nextId(items)}
                autoCapitalize="off"
                spellCheck={false}
                onChange={(e) => update({ id: e.target.value })}
              />
            </label>
          </>
        )}
        {state.type === 'stages' && (
          <>
            <p className="zs-subtext">
              选择「{profile(state.detail).title}」适用的创作任务。取消全部关联后，仍可在全部技能中找到它。
            </p>
            <StagePicker tasks={tasks} update={setTasks} disabled={busy} />
            {!state.detail.enabled && (
              <p className="zs-sk-hint">当前技能已停用。调整任务不会改变启用状态。</p>
            )}
          </>
        )}
        {state.type === 'copy' && (
          <>
            <p className="zs-subtext">剪贴板暂时不可用。已选中文本，可以按 Ctrl + C 手动复制。</p>
            <textarea
              className="zs-sk-copybox"
              data-initial
              readOnly
              ref={area}
              value={state.text}
              rows={6}
              onFocus={(e) => e.target.select()}
            />
          </>
        )}
        {state.type === 'confirm' && <p className="zs-sk-question">{state.message}</p>}
        {warning && (
          <div role="alert" className="zs-sk-warn">
            <CircleAlert size={15} />
            {warning}
          </div>
        )}
        <footer>
          {state.type === 'create' && localDraft && (
            <small>{skillDrafts.error ? '暂存失败，请保留本窗口' : '关闭后保留草稿'}</small>
          )}
          <span className="zs-sk-space" />
          <button
            type="button"
            disabled={busy}
            className="zs-neutral"
            onClick={close}
            data-initial={state.type === 'confirm' && state.danger ? true : undefined}
          >
            {state.type === 'copy' ? '关闭' : '取消'}
          </button>
          <button
            type="submit"
            className={state.type === 'confirm' && state.danger ? 'zs-neutral zs-sk-danger' : 'zs-ink'}
            disabled={busy || (state.type === 'create' && (!created.title.trim() || !!badName))}
          >
            {busy ? (
              <LoaderCircle className="zs-sk-spinner" size={15} />
            ) : state.type === 'create' ? (
              <Plus size={15} />
            ) : null}
            {state.type === 'create'
              ? '创建技能'
              : state.type === 'stages'
                ? '保存关联'
                : state.type === 'confirm'
                  ? state.submit
                  : copied
                    ? '已复制'
                    : '复制'}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
