import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronRight,
  Clapperboard,
  Clipboard,
  FileText,
  Layers3,
  LoaderCircle,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { CanvasAgentGraphResult, CanvasFlowNode } from '@shared/canvas-types';
import { contextForPlan, type CanvasPlanRequest } from '@shared/canvas-plan';
import { studioConfirm } from './StudioDialogModal';
import { useStudioStore } from '@renderer/store/useStudioStore';
import './board-assistant.css';

type Scope = 'all' | 'selection' | 'none';
type Seed = { text: string; ids: string[] };
type Props = {
  project: string;
  board: string;
  width: number;
  nodes: CanvasFlowNode[];
  selected: string[];
  seed: Seed | null;
  onConsume: () => void;
  onClose: () => void;
  onApply: (value: CanvasAgentGraphResult) => void;
  onLocate: (id: string) => void;
  before: () => Promise<boolean | void>;
};
const requests = new Map<string, CanvasPlanRequest>(),
  drafts = new Map<string, string>(),
  errors = new Map<string, string>();
const templates = [
  ['创作分镜', '把以下故事拆成首帧、景别和镜头动作，给每个镜头标好秒数。故事是'],
  ['剧本开发', '把一个点子展开成一场带冲突的戏，列出角色和拍摄要点。我的点子是'],
  ['镜头衔接', '参考选中的镜头，设计一个让前后动作自然衔接的过渡。'],
  ['角色设定', '为角色设计外观、服装道具和多角度参考，不要改变这些特征。角色是'],
  ['短片策划', '为这段素材设计一支 15 秒短片，开场有动作，结尾有反转。内容是'],
];
const signal = () => window.dispatchEvent(new Event('zy:board-plans-updated'));
export function BoardAssistant({
  project,
  board,
  width,
  nodes,
  selected,
  seed,
  onConsume,
  onClose,
  onApply,
  onLocate,
  before,
}: Props) {
  const scope = JSON.stringify([project, board]);
  const [text, set] = useState(drafts.get(scope) || '');
  const [plans, list] = useState<CanvasAgentGraphResult[]>([]);
  const [mode, choose] = useState<Scope>(selected.length ? 'selection' : 'none');
  const [picked, pick] = useState<string[]>([]);
  const [rev, refresh] = useState(0),
    [copied, mark] = useState('');
  const [opening, prepare] = useState(false);
  const scroller = useRef<HTMLDivElement>(null),
    editor = useRef<HTMLTextAreaElement>(null);
  const live = useRef(true);
  const composing = useRef(false);
  const pending = requests.get(scope),
    warning = errors.get(scope);
  const ids = new Set(nodes.map((n) => n.id));
  const target = selected.length ? selected : picked.filter((id) => ids.has(id));
  const source = useMemo(
    () => contextForPlan(nodes, new Set(target), mode),
    [nodes, mode, target.join('\0')]
  );
  function update(s: string) {
    set(s);
    if (s) drafts.set(scope, s);
    else drafts.delete(scope);
  }
  function alert(msg: string) {
    if (msg) errors.set(scope, msg);
    else errors.delete(scope);
    refresh((v) => v + 1);
  }
  useEffect(() => {
    if (!seed) return;
    update(seed.text);
    pick(seed.ids);
    choose('selection');
    onConsume();
    editor.current?.focus();
  }, [seed]);
  useEffect(() => {
    live.current = true;
    const reload = () => {
      refresh((v) => v + 1);
      void window.studio.canvas
        .listPlans(project, board)
        .then((r) => {
          if (!live.current) return;
          if (r.ok && r.data) list(r.data);
          else alert(r.error || '没能读取方案。');
        })
        .catch(() => {
          if (live.current) alert('无法读取本机历史。');
        });
    };
    reload();
    window.addEventListener('zy:board-plans-updated', reload);
    return () => {
      live.current = false;
      window.removeEventListener('zy:board-plans-updated', reload);
    };
  }, [scope]);
  useEffect(() => {
    const view = scroller.current;
    if (view) view.scrollTop = view.scrollHeight;
  }, [plans.at(-1)?.id, rev, pending?.id]);
  const send = async () => {
    if (composing.current || !text.trim() || opening || requests.has(scope)) return;
    if (mode === 'selection' && !source.used) {
      alert('请先选择要参考的节点，或切换为不引用。');
      return;
    }
    const q: CanvasPlanRequest = {
      id: crypto.randomUUID().replace(/-/g, ''),
      instruction: text.trim(),
      board,
      reference: source.reference,
    };
    prepare(true);
    alert('');
    try {
      const { data: prefs } = await window.studio.settings.get();
      if (!live.current || project !== useStudioStore.getState().activeProjectName) return;
      if (!prefs || (prefs.activeBrainMode === 'user_account' && !prefs.writerChoice)) {
        window.dispatchEvent(new Event('zy:connect-writer'));
        return;
      }
      if ((await before()) === false) throw Error('请先保存当前画布。');
      if (!live.current || project !== useStudioStore.getState().activeProjectName || requests.has(scope))
        return;
      requests.set(scope, q);
      update('');
      prepare(false);
      signal();
      const reply = await window.studio.canvas.generateGraph(project, q);
      if (!reply.ok || !reply.data) throw Error(reply.error || '没能收到方案，请重试。');
    } catch (e) {
      errors.set(scope, e instanceof Error ? e.message : '请求中断，未改动画布。');
      if (!drafts.has(scope)) {
        drafts.set(scope, q.instruction);
        if (live.current) set(q.instruction);
      }
    } finally {
      if (live.current) prepare(false);
      if (requests.get(scope)?.id === q.id) requests.delete(scope);
      signal();
    }
  };
  const remove = async (id: string) => {
    if (
      !(await studioConfirm({
        title: '移除这一条方案？',
        message: '已添加到画布上的节点会保留。',
        confirmText: '移除方案',
        cancelText: '取消',
      }))
    )
      return;
    if (!live.current) return;
    const result = await window.studio.canvas.removePlan(project, board, id);
    if (result.ok && result.data) list(result.data);
    else alert(result.error || '移除失败。');
  };
  const copy = async (plan: CanvasAgentGraphResult) => {
    try {
      await navigator.clipboard.writeText(
        [plan.reply, ...plan.nodes.map((n) => n.data.title + '\n' + n.data.prompt)].join('\n\n')
      );
      mark(plan.id);
      setTimeout(() => {
        if (live.current) mark('');
      }, 1600);
    } catch {
      alert('复制未完成，请手动选择文字。');
    }
  };
  const author = mode === 'none' ? '不引用' : mode === 'selection' ? '选中节点' : '整张画布';
  return (
    <aside style={{ width }} className="plan-shelf">
      <header>
        <Clapperboard size={17} />
        <b>画布助手</b>
        <button title="收起画布助手" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div ref={scroller} className="plan-history">
        {!plans.length && !pending && (
          <div className="plan-welcome">
            <div>
              <Layers3 size={23} />
            </div>
            <h3>想从哪一步开始？</h3>
            <p>先看节点和连线方案，满意后再加到画布。添加方案不会生成图片或视频。</p>
            {templates.map(([name, label]) => (
              <button
                key={name}
                onClick={() => {
                  update(label);
                  editor.current?.focus();
                }}
              >
                {name}
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
        )}
        {plans.length > 0 && <p className="plan-limit">在本机保留这张画布最近 24 条方案</p>}
        {plans.map((plan) => {
          const existing = plan.nodes.find((n) => ids.has(n.id));
          return (
            <article key={plan.id}>
              <p className="plan-question">{plan.instruction}</p>
              <p className="plan-answer">{plan.reply}</p>
              {!!plan.nodes.length && (
                <div className="plan-steps">
                  <b>
                    <Layers3 size={14} />
                    {plan.nodes.length} 个节点 · {plan.edges.length} 条连线
                  </b>
                  {plan.nodes.map((n, i) => (
                    <details key={n.id}>
                      <summary>
                        <small>{i + 1}</small>
                        {n.data.title}
                      </summary>
                      <p>{n.data.prompt}</p>
                      {n.data.durationSec && (
                        <small>
                          {n.data.durationSec} 秒 · {n.data.aspectRatio}
                        </small>
                      )}
                      {plan.edges
                        .filter((e) => e.target === n.id)
                        .map((e) => (
                          <small key={e.id}>
                            引用　{plan.nodes.find((s) => s.id === e.source)?.data.title}
                          </small>
                        ))}
                    </details>
                  ))}
                  {existing ? (
                    <button className="plan-locate" onClick={() => onLocate(existing.id)}>
                      <Check size={14} />
                      已添加，定位节点
                    </button>
                  ) : (
                    <button className="plan-apply" onClick={() => onApply(plan)}>
                      <Plus size={14} />
                      添加到画布
                    </button>
                  )}
                </div>
              )}
              <div className="plan-actions">
                <button
                  title="重新编辑要求"
                  onClick={() => {
                    update(plan.instruction);
                    editor.current?.focus();
                  }}
                >
                  <RotateCcw size={13} />
                  再改一版
                </button>
                <button title="复制回复和提示词" onClick={() => void copy(plan)}>
                  {copied === plan.id ? <Check size={14} /> : <Clipboard size={14} />}
                </button>
                <button title="移除这条方案" onClick={() => void remove(plan.id)}>
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          );
        })}
        {pending && (
          <>
            <p className="plan-question">{pending.instruction}</p>
            <div className="plan-running">
              <LoaderCircle size={15} className="animate-spin" />
              正在编排镜头，可继续编辑画布
            </div>
          </>
        )}
      </div>
      {warning && (
        <div role="alert" className="plan-error">
          <span>{warning}</span>
          <button onClick={() => alert('')} title="关闭提示">
            <X size={14} />
          </button>
        </div>
      )}
      <div className="plan-input">
        <div className="plan-refs">
          <select
            value={mode}
            onChange={(e) => {
              choose(e.target.value as Scope);
              if (selected.length) pick(selected);
            }}
            aria-label="引用范围"
          >
            <option value="none">不引用</option>
            <option value="selection" disabled={!target.length}>
              选中节点 {target.length || ''}
            </option>
            <option value="all">画布文字</option>
          </select>
          {source.used > 0 && (
            <details>
              <summary>
                <FileText size={13} />
                {source.used}/{source.available} 节点{source.trimmed ? ' · 摘要' : ''}
              </summary>
              <pre>{source.reference}</pre>
            </details>
          )}
        </div>
        <textarea
          ref={editor}
          value={text}
          rows={3}
          maxLength={8000}
          placeholder="说说你想拍什么…"
          onChange={(e) => update(e.target.value)}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !composing.current) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="plan-footer">
          <span>{author === '不引用' ? 'Enter 发送 · Shift + Enter 换行' : '仅附文字摘要 · 点开可检查'}</span>
          {pending ? (
            <button title="停止本次生成" onClick={() => void window.studio.canvas.stopPlan(pending.id)}>
              <Square size={12} fill="currentColor" />
            </button>
          ) : (
            <button title="发送要求" disabled={opening || !text.trim()} onClick={() => void send()}>
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
