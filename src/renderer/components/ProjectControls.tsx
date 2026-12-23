import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, FolderOpen, Trash2 } from 'lucide-react';
import type { ProjectSummary as P, ProjectReel as R } from '@shared/types';
import { flushSession } from '@renderer/save-session';
import { suggestVariantName } from '@shared/project-variants';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { Sheet } from './StudioLaunch';
import { Frame, isCanvas, screenStats } from './ProjectViewer';
import { useViewPref } from './StudioRail';
import { ObjectIcon } from './Glyphs';
type Action = 'rename' | 'trash' | 'duplicate' | 'handoff';
type Change = { name: string; action: Action };
export function changeProject(name: string, action: Action) {
  window.dispatchEvent(new CustomEvent<Change>('zs:manage-project', { detail: { name, action } }));
}
function retire(from: string, to?: string) {
  window.dispatchEvent(new CustomEvent('zs:retire-project', { detail: { from, to } }));
}
function OpenProject({ p, close }: { p: P; close: () => void }) {
  const [details, set] = useState<R | undefined>(),
    [error, fail] = useState(''),
    [busy, work] = useState(false);
  const { enterProjectMode } = useStudioStore();
  const { ratio, count, duration } = screenStats(p, details);
  useEffect(() => {
    let alive = true;
    void window.studio.projects
      .reels([p.name])
      .then((r) => {
        if (alive && r.data?.length) set(r.data[0]);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [p.name]);
  const choose = async (mode: 'workflow' | 'canvas') => {
    if (busy) return;
    work(true);
    try {
      if (!(await flushSession())) {
        fail('当前修改暂未保存，请先检查文档与画布。');
        return;
      }
      enterProjectMode(p.name, mode);
    } finally {
      work(false);
    }
  };
  return (
    <Sheet title="选择打开方式" close={close} busy={busy} style="zs-entry">
      <div className="zs-sheet-pad">
        <div className="zs-entry-project">
          <div>
            <Frame p={p} url={details?.frames[0]} />
          </div>
          <div>
            <h2>{p.name}</h2>
            <span>
              {[ratio, count, duration, p.stats.docsCount + ' 份文档'].filter(Boolean).join('　·　')}
            </span>
          </div>
        </div>
        <div className="zs-entry-actions">
          {(['workflow', 'canvas'] as const).map((k) => (
            <button
              type="button"
              key={k}
              disabled={busy}
              data-initial={isCanvas(p) === (k === 'canvas') || undefined}
              onClick={() => void choose(k)}
            >
              <ObjectIcon kind={k === 'canvas' ? 'canvas' : 'script'} />
              <span>
                <strong>{k === 'canvas' ? '无限画布' : '创作者工作台'}</strong>
                <small>
                  {k === 'canvas' ? '编排素材、对比镜头和剪辑成片' : '创作剧本、拆解分镜和整理提示词'}
                </small>
              </span>
              <ArrowRight size={16} />
            </button>
          ))}
        </div>
        {error && (
          <p className="zs-error" role="alert">
            {error}
          </p>
        )}
        <footer className="zs-foot">
          <small>两种方式共用同一个项目，随时可以切换。</small>
          <button
            className="zs-quiet"
            disabled={busy}
            onClick={() =>
              void window.studio.system.openFolder(p.dirPath).then((r) => {
                if (!r.ok) fail(r.error || '无法打开文件夹。');
              })
            }
          >
            <FolderOpen size={14} />
            打开文件夹
          </button>
        </footer>
      </div>
    </Sheet>
  );
}

function Handoff({ p, close }: { p: P; close: () => void }) {
  const [busy, working] = useState(false),
    [error, fail] = useState('');
  const [ready, set] = useState<{ name: string; dirPath: string; copiedFiles: number }>();
  const copy = async () => {
    if (busy) return;
    working(true);
    fail('');
    try {
      if (!(await flushSession())) {
        fail('当前修改还未保存，请先检查文档和画布。');
        return;
      }
      const result = await window.studio.projects.handoff(p.name);
      if (!result.ok) {
        fail(result.error || '复制失败，请检查目标位置与剩余空间。');
        return;
      }
      if (result.data) set(result.data);
    } catch {
      fail('无法创建迁移副本，请更换位置后重试。');
    } finally {
      working(false);
    }
  };
  return (
    <Sheet title="导出迁移副本" busy={busy} close={close} style="zs-transfer">
      <div className="zs-sheet-pad">
        <header>
          <ObjectIcon kind="import" />
          <div>
            <h2>{ready ? '迁移副本已就绪' : '导出迁移副本'}</h2>
            <span>{ready ? ready.name : p.name}</span>
          </div>
        </header>
        {ready ? (
          <>
            <div className="zs-transfer-path">
              <b>已复制 {ready.copiedFiles} 个文件</b>
              <span>{ready.dirPath}</span>
            </div>
            <p className="zs-subtext">
              把整个文件夹拷到另一台电脑，拖进智影首页即可导入。外部参考目录需要重新关联。
            </p>
          </>
        ) : (
          <>
            <p className="zs-subtext">
              选择项目库以外的位置，生成一份可重新导入的项目文件夹。原项目保持不变。
            </p>
            <dl>
              <div>
                <dt>一起带走</dt>
                <dd>文档、对话和草稿，项目内的素材、画布和剪辑轨。</dd>
              </div>
              <div>
                <dt>需要重连</dt>
                <dd>外部参考目录和账号。进行中的生成任务不会转移。</dd>
              </div>
            </dl>
            <p className="zs-subtext">副本保留文件原文与对话，交给其他人之前请检查隐私内容。</p>
          </>
        )}
        {error && (
          <p className="zs-error" role="alert">
            {error}
          </p>
        )}
        <footer className="zs-foot">
          {ready ? (
            <>
              <button
                className="zs-quiet"
                onClick={() =>
                  void window.studio.system.openFolder(ready.dirPath).then((r) => {
                    if (!r.ok) fail(r.error || '无法打开文件夹。');
                  })
                }
              >
                <FolderOpen size={15} />
                打开文件夹
              </button>
              <button className="zs-primary" data-initial onClick={close}>
                完成
              </button>
            </>
          ) : (
            <>
              <button className="zs-quiet" disabled={busy} onClick={close}>
                取消
              </button>
              <button className="zs-primary" disabled={busy} data-initial onClick={() => void copy()}>
                {busy ? '正在准备副本…' : '选择保存位置'}
                <ArrowRight size={15} />
              </button>
            </>
          )}
        </footer>
      </div>
    </Sheet>
  );
}
function RecycleProject({ p, close }: { p: P; close: () => void }) {
  const { pushToast, refreshProjects } = useStudioStore();
  const [stars, saveStars] = useViewPref<string[]>('stars', []);
  const [pin, savePin] = useViewPref<{ id: string; frame: number } | null>('pin', null);
  const [order, changeOrder] = useViewPref<string[]>('last-opened', []);
  const [busy, start] = useState(false),
    [error, fail] = useState('');
  const remove = async () => {
    if (busy) return;
    start(true);
    try {
      if (!(await flushSession())) {
        fail('有修改还未保存，请先保存文档与画布。');
        return;
      }
      const r = await window.studio.projects.trash(p.name);
      if (!r.ok) {
        fail(r.error || '无法移入系统回收站。');
        return;
      }
      retire(p.name);
      await refreshProjects();
      if (p.meta.id === pin?.id) savePin(null);
      saveStars(stars.filter((id) => id !== p.meta.id));
      changeOrder(order.filter((id) => id !== p.meta.id));
      close();
      pushToast('info', '已将「' + p.name + '」移入回收站。');
    } catch {
      fail('未能完成移入回收站操作，请检查项目目录。');
    } finally {
      start(false);
    }
  };
  return (
    <Sheet title="移入回收站" close={close} busy={busy}>
      <div className="zs-sheet-pad">
        <h2>将「{p.name}」移入回收站？</h2>
        <p className="zs-subtext">
          该项目的文档和素材将一并移入系统回收站。需要恢复时，在回收站中还原项目文件夹即可。
        </p>
        {error && (
          <p className="zs-error" role="alert">
            {error}
          </p>
        )}
        <footer className="zs-foot">
          <button data-initial className="zs-quiet" disabled={busy} onClick={close}>
            取消
          </button>
          <button className="zs-primary zs-recycle" disabled={busy} onClick={() => void remove()}>
            <Trash2 size={15} />
            {busy ? '正在移动…' : '移入回收站'}
          </button>
        </footer>
      </div>
    </Sheet>
  );
}
export function ProjectControls() {
  const { projects, entryPickerProject, openProjectEntryPicker, refreshProjects, pushToast } =
    useStudioStore();
  const [pending, manage] = useState<{ p: P; action: Action } | null>(null);
  useEffect(() => {
    const handle = async (e: Event) => {
      const { name, action } = (e as CustomEvent<Change>).detail;
      if (!name || !['rename', 'trash', 'duplicate', 'handoff'].includes(action)) return;
      let item = projects.find((q) => q.name === name);
      if (!item) {
        await refreshProjects();
        item = useStudioStore.getState().projects.find((q) => q.name === name);
      }
      if (!item) {
        pushToast('error', '找不到该项目，请刷新项目库。');
        return;
      }
      manage({ p: item, action });
    };
    window.addEventListener('zs:manage-project', handle);
    return () => window.removeEventListener('zs:manage-project', handle);
  }, [projects, refreshProjects, pushToast]);
  const close = () => manage(null);
  if (pending?.action === 'handoff') return <Handoff p={pending.p} close={close} />;
  if (pending)
    return pending.action === 'trash' ? (
      <RecycleProject p={pending.p} close={close} />
    ) : (
      <ProjectName p={pending.p} duplicate={pending.action === 'duplicate'} close={close} />
    );
  if (entryPickerProject)
    return <OpenProject p={entryPickerProject} close={() => openProjectEntryPicker(null)} />;
  return null;
}
function ProjectName({ p, duplicate, close }: { p: P; duplicate: boolean; close: () => void }) {
  const { projects, refreshProjects, setActiveProjectName, activeProjectName, pushToast, enterProjectMode } =
    useStudioStore();
  const [name, set] = useState(() =>
      duplicate
        ? suggestVariantName(
            p.name,
            projects.map((item) => item.name)
          )
        : p.name
    ),
    [busy, start] = useState(false),
    [error, fail] = useState('');
  const title = duplicate ? '复制项目' : '重命名项目';
  const next = name.trim();
  const collision =
    !!next && next !== p.name && projects.some((q) => q.name.toLowerCase() === next.toLowerCase());
  const valid = !!next && next !== p.name && !collision && !busy;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    start(true);
    fail('');
    try {
      if (!(await flushSession())) {
        fail('有修改还未保存，请先保存文档与画布。');
        return;
      }
      if (duplicate) {
        const r = await window.studio.projects.importLegacy(p.dirPath, next);
        if (!r.ok || !r.data) {
          fail(r.error || '未能创建副本，请检查可用空间和项目目录。');
          return;
        }
        const created = r.data.project;
        await refreshProjects();
        close();
        enterProjectMode(
          created.name,
          useStudioStore.getState().activeTab === 'workflow'
            ? 'workflow'
            : isCanvas(created)
              ? 'canvas'
              : 'workflow'
        );
        pushToast('success', '已创建「' + created.name + '」，原项目保留。');
      } else {
        const r = await window.studio.projects.rename(p.name, next);
        if (!r.ok || !r.data) {
          fail(r.error || '无法重命名，请关闭正在使用项目文件的应用。');
          return;
        }
        retire(p.name, r.data.name);
        if (activeProjectName === p.name) setActiveProjectName(r.data.name);
        await refreshProjects();
        close();
        pushToast('success', '已重命名为「' + r.data.name + '」');
      }
    } catch {
      fail(title + '未完成，请检查项目目录。');
    } finally {
      start(false);
    }
  }
  return (
    <Sheet title={title} close={close} busy={busy}>
      <form className="zs-sheet-pad" onSubmit={(e) => void submit(e)}>
        <h2>{title}</h2>
        {duplicate && (
          <p className="zs-subtext">
            保留原项目，复制已保存的文档、素材和画布。外部参考文件夹仍指向原位置，生成任务不会重复执行。
          </p>
        )}
        {!duplicate && (
          <p className="zs-subtext">聊天记录和文件会一起保留。下次写作时，模型会从新的项目目录开始会话。</p>
        )}
        <label className="zs-field">
          <span>{duplicate ? '副本名称' : '项目名称'}</span>
          <input
            data-initial
            value={name}
            maxLength={80}
            disabled={busy}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              set(e.target.value);
              fail('');
            }}
          />
        </label>
        {(error || collision || (duplicate && next === p.name)) && (
          <p className="zs-error" role="alert">
            {error || '已有同名项目，请换个名字。'}
          </p>
        )}
        <footer className="zs-foot">
          <button className="zs-quiet" disabled={busy} type="button" onClick={close}>
            取消
          </button>
          <button type="submit" className="zs-primary" disabled={!valid}>
            {duplicate ? (busy ? '正在复制…' : '复制并打开') : busy ? '正在保存…' : '保存'}
          </button>
        </footer>
      </form>
    </Sheet>
  );
}
