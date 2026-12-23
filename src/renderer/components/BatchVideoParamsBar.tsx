import { videoLength } from '@shared/video-length';
import React, { useMemo, useState } from 'react';
import {
  Video,
  ChevronDown,
  Check,
  Volume2,
  VolumeX,
  Zap,
  Sparkles,
  Clock,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData } from '@shared/canvas-types';
import { MediaModelMenu } from './MediaModelMenu';

interface BatchVideoParamsBarProps {
  videoNodes: CanvasFlowNode[];
  totalSelectedCount: number;
  onBatchPatch: (patch: Partial<CanvasNodeData>, summaryLabel: string) => void;
  onBatchRun: (videoNodeIds: string[]) => void;
  onClose: () => void;
}

const BATCH_RATIOS = ['16:9', '9:16', '4:3', '1:1', '3:4', '21:9'] as const;
const BATCH_CLARITIES = ['480P', '720P', '1080P'] as const;
const BATCH_COUNTS = [1, 2, 3, 4] as const;
const BATCH_DURATIONS = [4, 5, 8, 10, 12, 15, 16, 20, 30] as const;

function resolveUniform<T>(values: T[]): { uniform: boolean; value?: T; distinctCount: number } {
  const uniq = Array.from(new Set(values));
  if (uniq.length === 1) return { uniform: true, value: uniq[0], distinctCount: 1 };
  return { uniform: false, value: undefined, distinctCount: uniq.length };
}

/**
 * 独家高级能力：批量框选多个视频节点后，一键统一修改生成模型、画幅比例、清晰度、生成数量（及顺手改时长/声音）
 * - 自动识别「一致态 / 混合态」
 * - 修改画幅比例时，画布上全部选中视频卡片同步丝滑变形
 * - 每次批量修改均写入撤销栈，支持 Ctrl+Z 一键回退
 */
export const BatchVideoParamsBar: React.FC<BatchVideoParamsBarProps> = ({
  videoNodes,
  totalSelectedCount,
  onBatchPatch,
  onBatchRun,
  onClose,
}) => {
  const [openPop, setOpenPop] = useState<'none' | 'model'>('none');

  const count = videoNodes.length;
  const skippedOthers = Math.max(0, totalSelectedCount - count);

  const summary = useMemo(() => {
    const models = videoNodes.map((n) => n.data.modelId || '跟随视频设置');
    const ratios = videoNodes.map((n) => n.data.aspectRatio || '16:9');
    const clarities = videoNodes.map((n) => n.data.clarity || '720P');
    const counts = videoNodes.map((n) => n.data.generateCount || 1);
    const durations = videoNodes.map((n) => videoLength(n.data).rendered);
    const audios = videoNodes.map((n) => n.data.generateAudio ?? true);

    return {
      model: resolveUniform(models),
      ratio: resolveUniform(ratios),
      clarity: resolveUniform(clarities),
      genCount: resolveUniform(counts),
      duration: resolveUniform(durations),
      audio: resolveUniform(audios),
    };
  }, [videoNodes]);

  const anyRunning = videoNodes.some((n) => n.data.status === 'running');

  return (
    <div
      data-no-pane-menu
      className="pointer-events-auto relative w-[780px] max-w-[calc(100vw-130px)] rounded-2xl border border-[#dbe4f3] bg-white/98 p-3.5 shadow-[0_2px_6px_rgba(15,23,42,0.06),0_22px_56px_-10px_rgba(37,99,235,0.18)] backdrop-blur-md"
    >
      {/* 顶栏：批量身份徽标 + 混合状态提示 + 快捷批量生成 & 关闭 */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#2563eb] px-2.5 py-1 text-[11px] font-semibold text-white shadow-[0_2px_8px_rgba(37,99,235,0.3)]">
            <SlidersHorizontal className="h-3 w-3" />
            批量视频参数
          </span>
          <span className="truncate text-xs font-semibold text-[#0f172a]">
            已选 <span className="font-mono text-[#2563eb]">{count}</span> 个视频节点
          </span>
          {skippedOthers > 0 && (
            <span className="hidden shrink-0 rounded-full border border-[#e2e6ee] bg-[#f8fafc] px-2 py-0.5 text-[10px] text-[#64748b] sm:inline">
              仅作用于视频节点（已跳过 {skippedOthers} 个其他节点）
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={anyRunning}
            onClick={() => onBatchRun(videoNodes.map((n) => n.id))}
            className="inline-flex items-center gap-1 rounded-full bg-[#111827] px-3.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-[#2563eb] disabled:opacity-45"
          >
            <Zap className="h-3 w-3 fill-current" />
            批量生成 ({count})
          </button>
          <button
            type="button"
            onClick={onClose}
            title="收起批量视频参数条"
            className="rounded-full p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 主体：四核心参数行（模型 | 画幅比例 | 清晰度 | 生成数量） + 辅助时长/带声 */}
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
        {/* 1. 生成模型（占 4 列） */}
        <div className="relative md:col-span-4">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-[#64748b]">
            <span>生成模型</span>
            {!summary.model.uniform && (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">
                混合 ({summary.model.distinctCount}种)
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setOpenPop((v) => (v === 'model' ? 'none' : 'model'))}
            className={`flex h-9 w-full items-center justify-between gap-2 rounded-xl border px-3 text-left text-xs font-semibold transition ${
              openPop === 'model'
                ? 'border-[#2563eb] bg-blue-50/40 text-[#1d4ed8]'
                : 'border-[#e2e6ee] bg-[#f8fafc] text-[#0f172a] hover:border-[#cbd5e1] hover:bg-white'
            }`}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Video className="h-3.5 w-3.5 shrink-0 text-[#2563eb]" />
              <span className="truncate">
                {summary.model.uniform ? summary.model.value : '混合模型 · 点击统一'}
              </span>
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-[#94a3b8] transition ${
                openPop === 'model' ? 'rotate-180' : ''
              }`}
            />
          </button>

          {openPop === 'model' && (
            <MediaModelMenu
              video
              selected={summary.model.uniform ? summary.model.value : undefined}
              close={() => setOpenPop('none')}
              choose={(modelId) => {
                onBatchPatch({ modelId }, '模型 · ' + (modelId || '跟随视频设置'));
                setOpenPop('none');
              }}
            />
          )}
        </div>

        {/* 2. 画幅比例（占 4 列） */}
        <div className="md:col-span-4">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-[#64748b]">
            <span>画幅比例</span>
            {!summary.ratio.uniform && (
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">
                混合
              </span>
            )}
          </div>
          <div className="grid h-9 grid-cols-6 gap-1 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] p-1">
            {BATCH_RATIOS.map((r) => {
              const active = summary.ratio.uniform && summary.ratio.value === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => onBatchPatch({ aspectRatio: r }, `画幅比例 → ${r}`)}
                  className={`flex items-center justify-center rounded-lg font-mono text-[10px] font-semibold transition ${
                    active
                      ? 'bg-[#111827] text-white shadow-2xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0f172a]'
                  }`}
                >
                  {r}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. 清晰度（占 2 列） */}
        <div className="md:col-span-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-[#64748b]">
            <span>清晰度</span>
            {!summary.clarity.uniform && (
              <span className="rounded bg-amber-50 px-1 py-0.5 text-[9px] font-semibold text-amber-700">
                混合
              </span>
            )}
          </div>
          <div className="grid h-9 grid-cols-3 gap-1 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] p-1">
            {BATCH_CLARITIES.map((c) => {
              const active = summary.clarity.uniform && summary.clarity.value === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => onBatchPatch({ clarity: c }, `清晰度 → ${c}`)}
                  className={`flex items-center justify-center rounded-lg font-mono text-[10px] font-semibold transition ${
                    active
                      ? 'bg-[#111827] text-white shadow-2xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0f172a]'
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. 生成数量（占 2 列） */}
        <div className="md:col-span-2">
          <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-[#64748b]">
            <span>生成数量</span>
            {!summary.genCount.uniform && (
              <span className="rounded bg-amber-50 px-1 py-0.5 text-[9px] font-semibold text-amber-700">
                混合
              </span>
            )}
          </div>
          <div className="grid h-9 grid-cols-4 gap-1 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] p-1">
            {BATCH_COUNTS.map((cnt) => {
              const active = summary.genCount.uniform && summary.genCount.value === cnt;
              return (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => onBatchPatch({ generateCount: cnt }, `生成数量 → ${cnt} 个`)}
                  className={`flex items-center justify-center rounded-lg font-mono text-[10px] font-semibold transition ${
                    active
                      ? 'bg-[#111827] text-white shadow-2xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0f172a]'
                  }`}
                >
                  {cnt}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 底部轻附赠行：统一时长 + 统一带声开关 + Ctrl+Z 撤销提示 */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#eef2f6] pt-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {/* 统一时长 */}
          <div className="relative flex items-center gap-1">
            <span className="inline-flex items-center gap-1 text-[10px] text-[#64748b]">
              <Clock className="h-3 w-3" />
              生成时长
            </span>
            <div className="flex items-center gap-0.5 rounded-lg border border-[#e2e6ee] bg-[#f8fafc] p-0.5">
              {BATCH_DURATIONS.map((sec) => {
                const active = summary.duration.uniform && summary.duration.value === sec;
                return (
                  <button
                    key={sec}
                    disabled={videoNodes.some((n) => videoLength(n.data).minimum > sec)}
                    title={
                      videoNodes.some((n) => videoLength(n.data).minimum > sec)
                        ? '不能短于分镜计划。请在时间线调整片段。'
                        : '只改生成时长，时间线保持不变'
                    }
                    type="button"
                    onClick={() =>
                      onBatchPatch({ generationSec: sec }, '生成每段 ' + sec + ' 秒 · 保留剪辑长度')
                    }
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium transition ${
                      active
                        ? 'bg-[#2563eb] text-white'
                        : 'text-[#475569] hover:bg-white hover:text-[#0f172a]'
                    }`}
                  >
                    {sec}s
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-3.5 w-px bg-[#e2e8f0]" />

          {/* 统一声音开关 */}
          <button
            type="button"
            onClick={() => {
              const nextAudio = summary.audio.uniform ? !summary.audio.value : true;
              onBatchPatch(
                { generateAudio: nextAudio },
                `声音生成 → ${nextAudio ? '统一开启带声' : '统一关闭静音'}`
              );
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-medium transition ${
              summary.audio.uniform && summary.audio.value
                ? 'border-blue-200 bg-blue-50 text-[#1d4ed8]'
                : summary.audio.uniform && !summary.audio.value
                  ? 'border-[#e2e6ee] bg-[#f8fafc] text-[#64748b]'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
            }`}
          >
            {summary.audio.uniform && !summary.audio.value ? (
              <VolumeX className="h-3 w-3" />
            ) : (
              <Volume2 className="h-3 w-3" />
            )}
            <span>
              {summary.audio.uniform
                ? summary.audio.value
                  ? '统一带声'
                  : '统一静音'
                : '声音混合 · 点此统一'}
            </span>
          </button>
        </div>

        <span className="inline-flex items-center gap-1 text-[10px] text-[#94a3b8]">
          <Sparkles className="h-3 w-3 text-[#2563eb]" />
          实时生效 · 支持 Ctrl+Z 一键撤销
        </span>
      </div>
    </div>
  );
};
