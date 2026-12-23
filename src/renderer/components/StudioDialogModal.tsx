import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Clapperboard, Info, PencilLine } from 'lucide-react';
import { Sheet } from './StudioLaunch';
import { GenerationDetails, type GenerationReview } from './GenerationDetails';
import './studio-dialog.css';

type Answer = boolean | string | null;

export interface StudioDialogRequest {
  kind: 'confirm' | 'prompt';
  title: string;
  message?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  review?: GenerationReview;
  resolve: (value: Answer) => void;
}

type Listener = (req: StudioDialogRequest) => void;
const hosts = new Set<Listener>();

function request(options: Omit<StudioDialogRequest, 'resolve'>): Promise<Answer> {
  return new Promise((resolve) => {
    // Only one host may own a request, even during an app remount.
    const target = [...hosts].at(-1);
    if (target) target({ ...options, resolve });
    else resolve(null);
  });
}

export async function studioConfirm(
  opts: Omit<StudioDialogRequest, 'kind' | 'resolve' | 'placeholder' | 'defaultValue'>
): Promise<boolean> {
  return (await request({ ...opts, kind: 'confirm' })) === true;
}

export async function studioPrompt(
  opts: Omit<StudioDialogRequest, 'kind' | 'resolve' | 'danger' | 'review'>
): Promise<string | null> {
  const value = await request({ ...opts, kind: 'prompt' });
  return typeof value === 'string' ? value : null;
}

interface Entry {
  id: number;
  dialog: StudioDialogRequest;
}

export function StudioDialogHost() {
  const sequence = useRef(0);
  const queue = useRef<Entry[]>([]);
  const [current, show] = useState<Entry | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    // React may detach the dialog before native close() can restore focus.
    if (current) {
      if (!opener.current && document.activeElement instanceof HTMLElement)
        opener.current = document.activeElement;
      return;
    }
    const previous = opener.current;
    opener.current = null;
    if (previous?.isConnected && document.activeElement === document.body)
      previous.focus({ preventScroll: true });
  }, [current]);

  useLayoutEffect(() => {
    const pending = queue.current;
    const enqueue: Listener = (dialog) => {
      const entry = { id: ++sequence.current, dialog };
      if (pending.push(entry) === 1) show(entry);
    };
    hosts.add(enqueue);
    return () => {
      hosts.delete(enqueue);
      for (const entry of pending.splice(0)) entry.dialog.resolve(null);
    };
  }, []);

  if (!current) return null;
  const finish = (value: Answer) => {
    // A late native close or a repeated event must never advance the next entry.
    if (queue.current[0] !== current) return;
    queue.current.shift();
    show(queue.current[0] ?? null);
    current.dialog.resolve(value);
  };
  return <StudioDialog key={current.id} dialog={current.dialog} finish={finish} />;
}

function StudioDialog({ dialog, finish }: { dialog: StudioDialogRequest; finish: (value: Answer) => void }) {
  const { title, message, confirmText, cancelText, danger, review } = dialog;
  const prompt = dialog.kind === 'prompt';
  const [input, change] = useState(dialog.defaultValue ?? '');
  const description = useId();
  const Icon = danger ? AlertTriangle : prompt ? PencilLine : review ? Clapperboard : Info;
  const Notice = review?.offline ? Info : AlertTriangle;
  const cancel = () => finish(null);
  const accept = () => {
    if (prompt && !input.trim()) return;
    finish(prompt ? input.trim() : true);
  };

  return (
    <Sheet
      title={title}
      close={cancel}
      style={`sd-dialog${review ? ' sd-production' : ''}${danger ? ' sd-danger' : ''}`}
    >
      <header className="sd-heading">
        <span>
          <Icon size={18} aria-hidden />
        </span>
        <h2>{title}</h2>
      </header>
      <div className="sd-content">
        {review ? (
          <GenerationDetails review={review} />
        ) : (
          message && (
            <p className="sd-message" id={description}>
              {message}
            </p>
          )
        )}
        {prompt && (
          <input
            type="text"
            className="sd-prompt"
            data-initial
            autoComplete="off"
            value={input}
            placeholder={dialog.placeholder || '请输入内容…'}
            aria-label={title}
            aria-describedby={message ? description : undefined}
            onChange={(e) => change(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              e.stopPropagation();
              if (!e.repeat) accept();
            }}
          />
        )}
      </div>
      <footer className="sd-footer">
        {review && message && (
          <p id={description} className={'sd-notice' + (review.offline ? ' sd-offline' : '')}>
            <Notice size={15} aria-hidden />
            {message}
          </p>
        )}
        <div className="sd-actions">
          <button
            type="button"
            className="zs-neutral"
            onClick={cancel}
            data-initial={prompt ? undefined : true}
          >
            {cancelText || '取消'}
          </button>
          <button
            type="button"
            className={danger ? 'zs-primary zs-recycle' : review && !review.offline ? 'zs-primary' : 'zs-ink'}
            disabled={prompt && !input.trim()}
            aria-describedby={message ? description : undefined}
            onKeyDown={(e) => {
              // No implicit submission. Explicit Space on a focused button still works with a keyboard.
              if (e.key === 'Enter' && (danger || review || e.repeat)) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            onClick={(e) => {
              if (e.detail <= 1) accept();
            }}
          >
            {confirmText || (prompt ? '确定' : '确认')}
          </button>
        </div>
      </footer>
    </Sheet>
  );
}
