import React, { useRef, useState } from 'react';
import {
  Image as ImageIcon,
  Play,
  RotateCcw,
  Clapperboard,
  ChevronDown,
  ChevronUp,
  X,
  Plus,
  AtSign,
  ArrowUp,
  SlidersHorizontal,
  Trash2,
  Loader2,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData } from '@shared/canvas-types';
import {
  ASPECT_RATIO_OPTIONS,
  COLOR_PRESET_CARDS,
  COMFY_SAMPLERS,
  COMFY_SCHEDULERS,
  MOKE_CATEGORIES,
  MOVE_PRESET_CARDS,
  STYLE_PRESET_CARDS,
  VIDEO_DURATION_OPTIONS,
  type VisualCardOption,
} from '@shared/zhiying-canvas-utils';

interface ZhiyingComposerDockProps {
  /** 画布上全部可作为草稿切换的生图/视频节点 */
  draftNodes: CanvasFlowNode[];
  /** 当前正在编辑的生图/视频节点（为 null 时显示 LibTV 极简底部快速创建指令条） */
  activeNode: CanvasFlowNode | null;
  /** 画布上所有节点（用于 @ 引用上游节点） */
  allNodes: CanvasFlowNode[];
  /** 连线自动传入的上游缩略图 */
  upstreamImages: Array<{ nodeId: string; title: string; url: string }>;
  expanded: boolean;
  onExpandedChange: (open: boolean) => void;
  onSelectDraft: (nodeId: string) => void;
  onQuickCreate: (kind: 'image_gen' | 'video_gen', prompt: string, aspectRatio: string) => void;
  onUpdate: (nodeId: string, patch: Partial<CanvasNodeData>) => void;
  onDeleteDraft: (nodeId: string) => void;
  onGenerate: (nodeId: string) => void;
  onOpenDirector: (nodeId: string | null) => void;
  onNotify: (type: 'info' | 'success' | 'error', text: string) => void;
}

type PickerType = 'none' | 'color' | 'style' | 'move';

/**
 * LibTV 底部居中浮空创作台 × 智影画布全参数生成面板：
 * - 无选中生成卡 / 收起态：清爽单行浮空指令条（不挡画布，输入一句即新建生图/视频节点）
 * - 展开态：完整智影可视化参数面板（草稿切换、Moke 分类、0/5 参考图、配色/风格/运镜渐变卡片、模型 ID、8 档比例、时长、@引用、导演台、ComfyUI 高级参数）
 */
export const ZhiyingComposerDock: React.FC<ZhiyingComposerDockProps> = ({
  draftNodes,
  activeNode,
  allNodes,
  upstreamImages,
  expanded,
  onExpandedChange,
  onSelectDraft,
  onQuickCreate,
  onUpdate,
  onDeleteDraft,
  onGenerate,
  onOpenDirector,
  onNotify,
}) => {
  const [quickKind, setQuickKind] = useState<'image_gen' | 'video_gen'>('image_gen');
  const [quickPrompt, setQuickPrompt] = useState('');
  const [quickRatio, setQuickRatio] = useState('16:9');

  const [picker, setPicker] = useState<PickerType>('none');
  const [showRefMenu, setShowRefMenu] = useState(false);
  const [showComfyAdv, setShowComfyAdv] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 模式 A：没有选中生图/视频节点时的 LibTV 极简底部浮空快速创作条
  if (!activeNode) {
    return (
      <div className="pointer-events-auto flex w-[680px] max-w-[calc(100vw-160px)] items-center gap-2 rounded-2xl border border-[#dfdcd3] bg-white/96 px-3 py-2 shadow-[0_14px_38px_rgba(28,27,24,0.12)] backdrop-blur">
        <div className="flex shrink-0 rounded-xl bg-[#f3f1eb] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setQuickKind('image_gen')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              quickKind === 'image_gen'
                ? 'bg-white text-[#1c1b18] shadow-sm'
                : 'text-[#6b6860] hover:text-[#1c1b18]'
            }`}
          >
            <ImageIcon className="h-3.5 w-3.5 text-indigo-600" />
            生图
          </button>
          <button
            type="button"
            onClick={() => setQuickKind('video_gen')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
              quickKind === 'video_gen'
                ? 'bg-white text-[#1c1b18] shadow-sm'
                : 'text-[#6b6860] hover:text-[#1c1b18]'
            }`}
          >
            <Play className="h-3 w-3 fill-current text-[#2563eb]" />
            生视频
          </button>
        </div>

        <input
          value={quickPrompt}
          onChange={(e) => setQuickPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onQuickCreate(quickKind, quickPrompt.trim(), quickRatio);
              setQuickPrompt('');
            }
          }}
          placeholder={
            quickKind === 'image_gen'
              ? '输入一句画面创意，回车立即在画布新建「图像生成」卡并展开全参数面板…'
              : '输入动作与镜头描述，回车立即在画布新建「视频生成」卡并展开全参数面板…'
          }
          className="min-w-0 flex-1 bg-transparent px-1 text-xs text-[#1c1b18] placeholder-[#9b978d] outline-none"
        />

        <select
          value={quickRatio}
          onChange={(e) => setQuickRatio(e.target.value)}
          className="rounded-lg border border-[#e4e1d9] bg-[#faf9f6] px-2 py-1 text-[11px] text-[#3b3934] outline-none"
        >
          {ASPECT_RATIO_OPTIONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        {draftNodes.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onSelectDraft(draftNodes[0].id);
              onExpandedChange(true);
            }}
            className="shrink-0 rounded-xl border border-[#e2dfd7] bg-[#faf9f6] px-2.5 py-1.5 text-[11px] text-[#4c4a43] hover:bg-[#efede7]"
          >
            草稿 ({draftNodes.length})
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            onQuickCreate(quickKind, quickPrompt.trim(), quickRatio);
            setQuickPrompt('');
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          新建生成
        </button>
      </div>
    );
  }

  const d = activeNode.data;
  const isVideo = d.kind === 'video_gen';
  const isRunning = d.status === 'running';
  const refImages = d.refImages ?? [];
  const refNodeIds = d.refNodeIds ?? [];
  const colorVal = d.colorPreset || '不限';
  const styleVal = d.stylePreset || '不限';
  const moveVal = d.movePreset || '不限';
  const mokeVal = d.mokeCat || '不限';
  const ratioVal = d.aspectRatio || '16:9';
  const durationVal = d.durationSec || 5;

  const statusLabel =
    d.status === 'running'
      ? '正在生成推演中…'
      : d.status === 'done'
        ? '已完成生成'
        : d.status === 'error'
          ? '上次生成出错'
          : '准备就绪';

  const handleReset = () => {
    onUpdate(activeNode.id, {
      prompt: '',
      colorPreset: '不限',
      stylePreset: '不限',
      movePreset: '不限',
      mokeCat: '不限',
      aspectRatio: '16:9',
      durationSec: isVideo ? 5 : undefined,
      modelId: '',
      refImages: [],
      refNodeIds: [],
      negativePrompt: '',
      comfySteps: 25,
      comfyCfg: 7,
      comfySampler: 'dpmpp_2m',
      comfyScheduler: 'karras',
      comfyDenoise: 1,
      comfySeed: -1,
    });
    onNotify('info', '已复位当前生成草稿参数');
  };

  const handlePickMoke = (cat: string) => {
    const cleaned = (d.prompt || '').replace(/^【[^】]+】\s*/, '');
    const nextPrompt = cat === '不限' ? cleaned : `【${cat}】${cleaned}`;
    onUpdate(activeNode.id, { mokeCat: cat, prompt: nextPrompt });
  };

  const handleUploadRefFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remain = 5 - refImages.length;
    if (remain <= 0) {
      onNotify('error', '参考素材最多上传 5 张，请先移除不需要的图片');
      return;
    }

    const accepted = files.slice(0, remain);
    for (const file of accepted) {
      if (file.size > 8 * 1024 * 1024) {
        onNotify('error', `「${file.name}」超过 8MB 限制，已跳过`);
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          const latest = [...(activeNode.data.refImages ?? []), reader.result].slice(0, 5);
          onUpdate(activeNode.id, { refImages: latest });
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveRefImage = (idx: number) => {
    onUpdate(activeNode.id, { refImages: refImages.filter((_, i) => i !== idx) });
  };

  const handleToggleRefNode = (refId: string) => {
    const exists = refNodeIds.includes(refId);
    const next = exists ? refNodeIds.filter((x) => x !== refId) : [...refNodeIds, refId];
    onUpdate(activeNode.id, { refNodeIds: next });
  };

  const renderPickerModal = (
    title: string,
    options: VisualCardOption[],
    current: string,
    onPick: (val: string) => void
  ) => (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-4 backdrop-blur-[1px]"
      onClick={() => setPicker('none')}
    >
      <div
        className="w-full max-w-[520px] rounded-2xl border border-[#e4e1d9] bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h4 className="text-sm font-semibold text-[#1c1b18]">{title}</h4>
            <p className="text-[11px] text-[#7a776e]">点击下方卡片直观切换视觉控制参数</p>
          </div>
          <button
            type="button"
            onClick={() => setPicker('none')}
            className="rounded-lg p-1 text-[#7a776e] hover:bg-[#f2f0ea]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          {options.map((opt) => {
            const active = current === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onPick(opt.value);
                  setPicker('none');
                }}
                className={`overflow-hidden rounded-xl border text-left transition ${
                  active
                    ? 'border-[#2563eb] ring-2 ring-[#2563eb]/20'
                    : 'border-[#e4e1d9] hover:border-[#b9b4a8]'
                }`}
              >
                <div className="h-14 w-full" style={{ background: opt.gradient }} />
                <div className="bg-white p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1c1b18]">{opt.label}</span>
                    {active && <CheckCircle2 className="h-3.5 w-3.5 text-[#2563eb]" />}
                  </div>
                  <p className="mt-0.5 text-[10px] text-[#7a776e]">{opt.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );

  const otherNodes = allNodes.filter((n) => n.id !== activeNode.id);

  // 模式 B：已选节点但用户点击了「折叠」——变成干净的 LibTV 底部单行条，不遮挡画布
  if (!expanded) {
    return (
      <div className="pointer-events-auto flex w-[680px] max-w-[calc(100vw-160px)] items-center gap-2 rounded-2xl border border-[#dfdcd3] bg-white/96 px-3 py-2 shadow-[0_14px_38px_rgba(28,27,24,0.12)] backdrop-blur">
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
            isVideo ? 'bg-blue-50 text-[#2563eb]' : 'bg-indigo-50 text-indigo-700'
          }`}
        >
          {isVideo ? <Play className="h-3 w-3 fill-current" /> : <ImageIcon className="h-3 w-3" />}
          {d.title || (isVideo ? '视频生成' : '图像生成')}
        </span>

        <input
          value={d.prompt}
          onChange={(e) => onUpdate(activeNode.id, { prompt: e.target.value })}
          placeholder="快速编辑创作描述，或点击右侧展开全参数面板…"
          className="min-w-0 flex-1 bg-transparent px-1 text-xs text-[#1c1b18] placeholder-[#9b978d] outline-none"
        />

        <span className="hidden shrink-0 text-[11px] text-[#8a867c] md:inline">
          {ratioVal} · {colorVal} · {styleVal}
        </span>

        <button
          type="button"
          onClick={() => onExpandedChange(true)}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#e2dfd7] bg-[#faf9f6] px-2.5 py-1.5 text-[11px] font-medium text-[#3b3934] hover:bg-[#efede7]"
        >
          <ChevronUp className="h-3.5 w-3.5" />
          展开参数
        </button>

        <button
          type="button"
          disabled={isRunning}
          onClick={() => onGenerate(activeNode.id)}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#2563eb] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-45"
        >
          {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <>生成 <ArrowUp className="h-3.5 w-3.5" /></>}
        </button>
      </div>
    );
  }

  // 模式 C：展开的完整 LibTV × 智影一体化底部居中生成台
  return (
    <>
      <div className="pointer-events-auto flex w-[720px] max-w-[calc(100vw-140px)] flex-col overflow-hidden rounded-2xl border border-[#dcd9d0] bg-white/98 shadow-[0_20px_54px_rgba(28,27,24,0.16)] backdrop-blur">
        {/* 1. 顶部草稿栏 */}
        <div className="flex items-center justify-between gap-2 border-b border-[#efede7] bg-[#faf9f6] px-4 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-[11px] font-medium text-[#7a776e]">当前草稿</span>
            <select
              value={activeNode.id}
              onChange={(e) => onSelectDraft(e.target.value)}
              className="max-w-[230px] truncate rounded-lg border border-[#e2dfd7] bg-white px-2 py-1 text-xs font-medium text-[#1c1b18] outline-none"
            >
              {draftNodes.map((n, idx) => (
                <option key={n.id} value={n.id}>
                  {n.data.kind === 'video_gen' ? '视频' : '图像'} #{idx + 1} · {n.data.title || '未命名草稿'}
                </option>
              ))}
            </select>
            <span className={isRunning ? 'font-medium text-[#2563eb]' : 'text-[11px] text-[#8a867c]'}>
              {statusLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-lg border border-[#e2dfd7] bg-white px-2 py-1 text-[11px] text-[#4c4a43] hover:bg-[#f4f2ec]"
            >
              <RotateCcw className="h-3 w-3" />
              复位
            </button>
            <button
              type="button"
              onClick={() => onOpenDirector(activeNode.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-medium text-[#1d4ed8] hover:bg-blue-100"
            >
              <Clapperboard className="h-3.5 w-3.5" />
              导演台
            </button>
            <button
              type="button"
              onClick={() => onDeleteDraft(activeNode.id)}
              title="删除此草稿节点"
              className="rounded-lg border border-[#e2dfd7] bg-white p-1 text-[#7a776e] hover:bg-rose-50 hover:text-rose-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onExpandedChange(false)}
              title="折叠为底部精简指令条"
              className="inline-flex items-center gap-0.5 rounded-lg border border-[#e2dfd7] bg-white px-2 py-1 text-[11px] text-[#4c4a43] hover:bg-[#f4f2ec]"
            >
              <ChevronDown className="h-3.5 w-3.5" />
              收起
            </button>
          </div>
        </div>

        {/* 2. 主体编辑区 */}
        <div className="max-h-[46vh] space-y-2.5 overflow-y-auto px-4 py-3">
          {/* 图像专属 Moke 电影化分类 */}
          {!isVideo && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#8a867c]">电影化分类：</span>
              {MOKE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handlePickMoke(cat)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                    mokeVal === cat
                      ? 'border-[#1c1b18] bg-[#1c1b18] font-medium text-white'
                      : 'border-[#e4e1d9] bg-[#faf9f6] text-[#55524a] hover:bg-[#efede7]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* 创作描述 + 参考素材 并排高效布局 */}
          <div className="grid grid-cols-12 gap-3">
            <div className="col-span-8 rounded-xl border border-[#e4e1d9] bg-[#faf9f6] p-2.5">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#2c2a26]">创作描述</span>
                <span className="text-[#8a867c]">{(d.prompt || '').length} / 2000</span>
              </div>
              <textarea
                rows={3}
                maxLength={2000}
                value={d.prompt}
                onChange={(e) => onUpdate(activeNode.id, { prompt: e.target.value })}
                placeholder={
                  isVideo
                    ? '描述谁在什么场景里做什么动作，再补充镜头如何运动、光线和节奏...'
                    : '描述画面主体、人物服装神态、景别、光影与材质...'
                }
                className="w-full resize-none bg-transparent text-xs leading-5 text-[#1c1b18] placeholder-[#a39f95] outline-none"
              />
            </div>

            <div className="col-span-4 rounded-xl border border-[#e4e1d9] bg-[#faf9f6] p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#2c2a26]">参考素材</span>
                <span className="text-[#8a867c]">{refImages.length} / 5</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleUploadRefFiles}
                />
                {refImages.length < 5 && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="上传本地参考图（单张 ≤8MB）"
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-dashed border-[#cfcac0] bg-white text-[#6b6860] hover:border-[#2563eb] hover:text-[#2563eb]"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                )}
                {refImages.map((src, idx) => (
                  <div
                    key={`${idx}_${src.slice(0, 20)}`}
                    className="group relative h-11 w-11 overflow-hidden rounded-xl border border-[#dfdcd3] bg-white"
                  >
                    <img src={src} alt={`参考${idx + 1}`} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleRemoveRefImage(idx)}
                      className="absolute inset-0 flex items-center justify-center bg-black/50 text-white opacity-0 transition group-hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {upstreamImages.map((u) => (
                  <div
                    key={u.nodeId}
                    title={`上游连线图：${u.title}`}
                    className="relative h-11 w-11 overflow-hidden rounded-xl border-2 border-indigo-300 bg-white"
                  >
                    <img src={u.url} alt={u.title} className="h-full w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 bg-indigo-600/85 text-center text-[8px] text-white">
                      连线
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 视觉参数胶囊 + 生成按钮行 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPicker('color')}
                className="inline-flex items-center gap-1 rounded-full border border-[#e0ddd5] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-[#2c2a26] hover:border-[#2563eb] hover:bg-white"
              >
                <span className="text-[#8a867c]">配色</span>
                <span className="font-medium">{colorVal}</span>
                <ChevronDown className="h-3 w-3 text-[#8a867c]" />
              </button>

              <button
                type="button"
                onClick={() => setPicker('style')}
                className="inline-flex items-center gap-1 rounded-full border border-[#e0ddd5] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-[#2c2a26] hover:border-[#2563eb] hover:bg-white"
              >
                <span className="text-[#8a867c]">风格</span>
                <span className="font-medium">{styleVal}</span>
                <ChevronDown className="h-3 w-3 text-[#8a867c]" />
              </button>

              {isVideo && (
                <button
                  type="button"
                  onClick={() => setPicker('move')}
                  className="inline-flex items-center gap-1 rounded-full border border-[#e0ddd5] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-[#2c2a26] hover:border-[#2563eb] hover:bg-white"
                >
                  <span className="text-[#8a867c]">运镜</span>
                  <span className="font-medium">{moveVal}</span>
                  <ChevronDown className="h-3 w-3 text-[#8a867c]" />
                </button>
              )}

              <select
                value={ratioVal}
                onChange={(e) => onUpdate(activeNode.id, { aspectRatio: e.target.value })}
                className="rounded-full border border-[#e0ddd5] bg-[#faf9f6] px-2.5 py-1 text-[11px] font-medium text-[#2c2a26] outline-none"
              >
                {ASPECT_RATIO_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    比例 {r}
                  </option>
                ))}
              </select>

              {isVideo && (
                <select
                  value={durationVal}
                  onChange={(e) => onUpdate(activeNode.id, { durationSec: Number(e.target.value) })}
                  className="rounded-full border border-[#e0ddd5] bg-[#faf9f6] px-2.5 py-1 text-[11px] font-medium text-[#2c2a26] outline-none"
                >
                  {VIDEO_DURATION_OPTIONS.map((sec) => (
                    <option key={sec} value={sec}>
                      {sec} 秒
                    </option>
                  ))}
                </select>
              )}

              <input
                value={d.modelId || ''}
                onChange={(e) => onUpdate(activeNode.id, { modelId: e.target.value })}
                placeholder={isVideo ? '模型 ID（如 seedance-2.5）' : '模型 ID（如 gpt-image-2）'}
                className="w-[155px] rounded-full border border-[#e0ddd5] bg-[#faf9f6] px-2.5 py-1 text-[11px] text-[#1c1b18] outline-none focus:border-[#2563eb] focus:bg-white"
              />
            </div>

            <div className="relative flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowRefMenu((v) => !v)}
                title="@ 引用其他画布节点"
                className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2 text-[11px] ${
                  refNodeIds.length > 0
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-[#dfdcd3] bg-[#faf9f6] text-[#55524a] hover:bg-white'
                }`}
              >
                <AtSign className="h-3.5 w-3.5" />
                {refNodeIds.length > 0 && <span>{refNodeIds.length}</span>}
              </button>

              <button
                type="button"
                onClick={() => setShowComfyAdv((v) => !v)}
                title="展开/收起 ComfyUI 高级参数"
                className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2 text-[11px] ${
                  showComfyAdv
                    ? 'border-[#1c1b18] bg-[#1c1b18] text-white'
                    : 'border-[#dfdcd3] bg-[#faf9f6] text-[#55524a] hover:bg-white'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                disabled={isRunning}
                onClick={() => onGenerate(activeNode.id)}
                className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#2563eb] px-4 text-xs font-semibold text-white shadow-sm hover:bg-[#1d4ed8] disabled:opacity-45"
              >
                {isRunning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <>
                    <span>生成</span>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </>
                )}
              </button>

              {showRefMenu && (
                <div className="absolute bottom-10 right-0 z-30 w-56 rounded-xl border border-[#e0ddd5] bg-white p-2 shadow-xl">
                  <div className="mb-1 flex items-center justify-between px-1 text-[11px] font-semibold text-[#1c1b18]">
                    <span>@ 引用上游节点</span>
                    <button type="button" onClick={() => setShowRefMenu(false)}>
                      <X className="h-3 w-3 text-[#8a867c]" />
                    </button>
                  </div>
                  {otherNodes.length === 0 ? (
                    <p className="px-1 py-2 text-[11px] text-[#8a867c]">画布暂无其他可引用节点</p>
                  ) : (
                    <div className="max-h-40 space-y-1 overflow-y-auto">
                      {otherNodes.map((n) => {
                        const checked = refNodeIds.includes(n.id);
                        return (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleToggleRefNode(n.id)}
                            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] ${
                              checked ? 'bg-indigo-50 text-indigo-700' : 'text-[#3b3934] hover:bg-[#f4f2ec]'
                            }`}
                          >
                            <span className="truncate">{n.data.title}</span>
                            {checked && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* 折叠区：ComfyUI 高级参数 */}
          {showComfyAdv && (
            <div className="space-y-2 rounded-xl border border-[#e4e1d9] bg-[#faf9f6] p-3">
              <div className="text-[11px] font-semibold text-[#1c1b18]">
                ComfyUI 高级参数（本地引擎生效）
              </div>
              <input
                value={d.negativePrompt || ''}
                onChange={(e) => onUpdate(activeNode.id, { negativePrompt: e.target.value })}
                placeholder="负向提示词 (Negative Prompt)：lowres, blurry, bad anatomy..."
                className="w-full rounded-lg border border-[#dfdcd3] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#2563eb]"
              />
              <div className="grid grid-cols-6 gap-2">
                <div>
                  <label className="mb-0.5 block text-[10px] text-[#7a776e]">步数</label>
                  <input
                    type="number"
                    min={1}
                    max={150}
                    value={d.comfySteps ?? 25}
                    onChange={(e) => onUpdate(activeNode.id, { comfySteps: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#dfdcd3] bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] text-[#7a776e]">CFG</label>
                  <input
                    type="number"
                    step={0.5}
                    value={d.comfyCfg ?? 7}
                    onChange={(e) => onUpdate(activeNode.id, { comfyCfg: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#dfdcd3] bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] text-[#7a776e]">采样器</label>
                  <select
                    value={d.comfySampler || 'dpmpp_2m'}
                    onChange={(e) => onUpdate(activeNode.id, { comfySampler: e.target.value })}
                    className="w-full rounded-lg border border-[#dfdcd3] bg-white px-1.5 py-1 text-[11px]"
                  >
                    {COMFY_SAMPLERS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] text-[#7a776e]">调度器</label>
                  <select
                    value={d.comfyScheduler || 'karras'}
                    onChange={(e) => onUpdate(activeNode.id, { comfyScheduler: e.target.value })}
                    className="w-full rounded-lg border border-[#dfdcd3] bg-white px-1.5 py-1 text-[11px]"
                  >
                    {COMFY_SCHEDULERS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] text-[#7a776e]">去噪</label>
                  <input
                    type="number"
                    step={0.05}
                    min={0}
                    max={1}
                    value={d.comfyDenoise ?? 1}
                    onChange={(e) => onUpdate(activeNode.id, { comfyDenoise: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#dfdcd3] bg-white px-2 py-1 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-0.5 block text-[10px] text-[#7a776e]">Seed</label>
                  <input
                    type="number"
                    value={d.comfySeed ?? -1}
                    onChange={(e) => onUpdate(activeNode.id, { comfySeed: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#dfdcd3] bg-white px-2 py-1 text-xs"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 三联可视化卡片选择器弹窗 */}
      {picker === 'color' &&
        renderPickerModal('选择画面配色基调', COLOR_PRESET_CARDS, colorVal, (v) =>
          onUpdate(activeNode.id, { colorPreset: v })
        )}
      {picker === 'style' &&
        renderPickerModal('选择视觉画风', STYLE_PRESET_CARDS, styleVal, (v) =>
          onUpdate(activeNode.id, { stylePreset: v })
        )}
      {picker === 'move' &&
        renderPickerModal('选择视频运镜方式', MOVE_PRESET_CARDS, moveVal, (v) =>
          onUpdate(activeNode.id, { movePreset: v })
        )}
    </>
  );
};
