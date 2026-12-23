import React from 'react';

interface ResizeDividerProps {
  /** 拖拽方向：'left' 表示面板在分割线左侧（向右拉变宽），'right' 表示面板在分割线右侧（向左拉变宽） */
  side: 'left' | 'right';
  currentWidth: number;
  minWidth: number;
  maxWidth: number;
  defaultWidth: number;
  onResize: (nextWidth: number) => void;
}

/**
 * 商业级平滑拖拽分割线（悬停高亮，双击恢复默认宽度）
 */
export const ResizeDivider: React.FC<ResizeDividerProps> = ({
  side,
  currentWidth,
  minWidth,
  maxWidth,
  defaultWidth,
  onResize,
}) => {
  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = currentWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const raw = side === 'left' ? startW + dx : startW - dx;
      const clamped = Math.max(minWidth, Math.min(maxWidth, Math.round(raw)));
      onResize(clamped);
    };

    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="调整侧栏宽度"
      aria-valuenow={currentWidth}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const n = (e.key === 'ArrowRight' ? 1 : -1) * (side === 'left' ? 1 : -1) * 8;
          onResize(Math.max(minWidth, Math.min(maxWidth, currentWidth + n)));
        } else if (e.key === 'Enter') {
          e.preventDefault();
          onResize(defaultWidth);
        }
      }}
      aria-orientation="vertical"
      title="按住左右拖动调整宽度（双击恢复默认）"
      onMouseDown={handleMouseDown}
      onDoubleClick={() => onResize(defaultWidth)}
      className="zs-split group relative z-10 w-1.5 shrink-0 cursor-col-resize bg-transparent transition hover:bg-indigo-500/20"
    >
      <div className="mx-auto h-full w-px bg-[#e8e5dd] transition group-hover:w-[2px] group-hover:bg-indigo-500" />
    </div>
  );
};

export function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  } catch {
    return fallback;
  }
}

export function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === '1';
  } catch {
    return fallback;
  }
}
