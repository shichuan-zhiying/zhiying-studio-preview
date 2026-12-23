import React, { useEffect, useState } from 'react';

type EditableEl = HTMLInputElement | HTMLTextAreaElement;

interface MenuState {
  x: number;
  y: number;
  el: EditableEl;
  hasSelection: boolean;
  hasValue: boolean;
  readOnly: boolean;
}

const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'url', 'tel', 'email', 'password', 'number']);

function isEditableInput(node: EventTarget | null): node is EditableEl {
  if (!(node instanceof HTMLElement)) return false;
  if (node instanceof HTMLTextAreaElement) return !node.disabled;
  if (node instanceof HTMLInputElement) {
    return !node.disabled && TEXT_INPUT_TYPES.has((node.type || '').toLowerCase());
  }
  return false;
}

function setNativeValueAndCursor(el: EditableEl, nextValue: string, nextCursor: number): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  requestAnimationFrame(() => {
    el.focus();
    try {
      el.setSelectionRange(nextCursor, nextCursor);
    } catch {
      // number 等类型不支持 setSelectionRange，忽略即可
    }
  });
}

/**
 * 1:1 仿照 LibTV 的输入框右键菜单（冷调珍珠白高级风）：
 * 复制 Ctrl+C / 剪切 Ctrl+X / 粘贴 Ctrl+V / 全选 Ctrl+A
 */
export const InputContextMenu: React.FC = () => {
  const [menu, setMenu] = useState<MenuState | null>(null);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (!isEditableInput(e.target)) {
        setMenu(null);
        return;
      }

      e.preventDefault();
      e.stopPropagation();

      const el = e.target;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const hasSelection = end > start;

      const menuW = 192;
      const menuH = 166;
      const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
      const y = Math.min(e.clientY, window.innerHeight - menuH - 8);

      setMenu({
        x: Math.max(8, x),
        y: Math.max(8, y),
        el,
        hasSelection,
        hasValue: el.value.length > 0,
        readOnly: el.readOnly,
      });
    };

    const close = () => setMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };

    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!menu) return null;

  const handleCopy = async () => {
    const { el } = menu;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = el.value.slice(start, end);
    setMenu(null);
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected);
    } catch {
      el.focus();
      document.execCommand('copy');
    }
  };

  const handleCut = async () => {
    const { el, readOnly } = menu;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const selected = el.value.slice(start, end);
    setMenu(null);
    if (!selected || readOnly) return;
    try {
      await navigator.clipboard.writeText(selected);
    } catch {
      // ignore fallback
    }
    const nextVal = el.value.slice(0, start) + el.value.slice(end);
    setNativeValueAndCursor(el, nextVal, start);
  };

  const handlePaste = async () => {
    const { el, readOnly } = menu;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    setMenu(null);
    if (readOnly) return;
    try {
      const clipText = await navigator.clipboard.readText();
      if (typeof clipText === 'string') {
        const nextVal = el.value.slice(0, start) + clipText + el.value.slice(end);
        setNativeValueAndCursor(el, nextVal, start + clipText.length);
      }
    } catch {
      el.focus();
      document.execCommand('paste');
    }
  };

  const handleSelectAll = () => {
    const { el } = menu;
    setMenu(null);
    el.focus();
    el.select();
  };

  const itemCls = (enabled: boolean) =>
    `flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
      enabled
        ? 'text-[#0f172a] hover:bg-[#f1f5f9]'
        : 'cursor-default text-[#cbd5e1]'
    }`;

  return (
    <div
      style={{ left: menu.x, top: menu.y }}
      onMouseDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[100] w-[192px] select-none rounded-2xl border border-[#e2e6ee] bg-white/96 p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_14px_36px_-4px_rgba(15,23,42,0.14)] backdrop-blur-md"
    >
      <button
        type="button"
        disabled={!menu.hasSelection}
        onClick={() => void handleCopy()}
        className={itemCls(menu.hasSelection)}
      >
        <span className="font-medium">复制</span>
        <span className="font-mono text-[11px] tabular-nums text-[#94a3b8]">Ctrl+C</span>
      </button>

      <button
        type="button"
        disabled={!menu.hasSelection || menu.readOnly}
        onClick={() => void handleCut()}
        className={itemCls(menu.hasSelection && !menu.readOnly)}
      >
        <span className="font-medium">剪切</span>
        <span className="font-mono text-[11px] tabular-nums text-[#94a3b8]">Ctrl+X</span>
      </button>

      <button
        type="button"
        disabled={menu.readOnly}
        onClick={() => void handlePaste()}
        className={itemCls(!menu.readOnly)}
      >
        <span className="font-medium">粘贴</span>
        <span className="font-mono text-[11px] tabular-nums text-[#94a3b8]">Ctrl+V</span>
      </button>

      <div className="my-1 h-px bg-[#eef2f6]" />

      <button
        type="button"
        disabled={!menu.hasValue}
        onClick={handleSelectAll}
        className={itemCls(menu.hasValue)}
      >
        <span className="font-medium">全选</span>
        <span className="font-mono text-[11px] tabular-nums text-[#94a3b8]">Ctrl+A</span>
      </button>
    </div>
  );
};
