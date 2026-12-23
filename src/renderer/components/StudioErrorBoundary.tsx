import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  scopeLabel?: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * 商业级错误边界：任何视图或损坏数据异常时绝不整窗白屏，给出清晰的恢复与重载操作
 */
export class StudioErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '界面渲染遇到未预期异常',
    };
  }

  componentDidCatch(error: Error): void {
    // 保持静默降级，不中断主窗口交互
    console.error('[StudioErrorBoundary]', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex h-full w-full items-center justify-center bg-[#f8fafc] p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#dce3ee] bg-white p-6 text-center shadow-[0_14px_36px_-10px_rgba(15,23,42,0.12)]">
          <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-200/80">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h3 className="mt-3.5 text-[15px] font-bold text-[#0f172a]">
            {this.props.scopeLabel || '当前视图'}遇到了异常
          </h3>
          <p className="mt-1.5 break-words text-xs leading-5 text-[#64748b]">
            {this.state.message}
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="rounded-xl border border-[#dce3ee] bg-white px-4 py-2 text-xs font-medium text-[#334155] transition hover:bg-[#f8fafc]"
            >
              尝试恢复视图
            </button>
            <button
              type="button"
              onClick={() => void window.studio.window.reload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0f172a] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2563eb]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新加载工作台
            </button>
          </div>
        </div>
      </div>
    );
  }
}
