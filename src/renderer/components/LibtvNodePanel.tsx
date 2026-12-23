import { videoLength } from '@shared/video-length';
import { MediaTakes } from './MediaTakes';
import { MediaModelMenu } from './MediaModelMenu';
import { isModelId } from '@shared/production';
import { importFile } from '../views/import-media';
import { studioConfirm } from './StudioDialogModal';
import { useStudioStore } from '@renderer/store/useStudioStore';
import { VisualSample } from './VisualSample';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Image as ImageIcon,
  Video as VideoIcon,
  MapPin,
  FileText,
  Clapperboard,
  Maximize2,
  Minimize2,
  ChevronDown,
  Volume2,
  VolumeX,
  Sparkles,
  Languages,
  SlidersHorizontal,
  Zap,
  X,
  CheckCircle2,
  Loader2,
  AudioLines,
  UserCircle2,
  RotateCcw,
  ShieldCheck,
  Play,
  AtSign,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeData, VideoGenMode } from '@shared/canvas-types';
import {
  COLOR_PRESET_CARDS,
  COMFY_SAMPLERS,
  COMFY_SCHEDULERS,
  COMPOSITION_PRESET_CARDS,
  LIBTV_VIDEO_MODES,
  MOKE_CATEGORIES,
  MOVE_PRESET_CARDS,
  RHYTHM_PRESET_CARDS,
  STYLE_PRESET_CARDS,
  type VisualCardOption,
} from '@shared/zhiying-canvas-utils';
import { LibtvAudioPanel } from '@renderer/components/LibtvAudioPanel';

export type UpstreamAssetMediaType = 'image' | 'video' | 'audio' | 'text';

export interface UpstreamAssetRef {
  id: string;
  nodeId?: string;
  mediaType: UpstreamAssetMediaType;
  /** 展示名：图片 1 / 视频 1 / 音频 1 / 文本 1 */
  tagLabel: string;
  /** 写入提示词的 @ 标记：@图片1 / @视频1 / @音频1 / @文本1 */
  mentionToken: string;
  title: string;
  url?: string;
  duration?: string;
  manualIdx?: number;
}

interface LibtvNodePanelProps {
  node: CanvasFlowNode;
  allNodes: CanvasFlowNode[];
  upstreamAssets: UpstreamAssetRef[];
  onUpdate: (nodeId: string, patch: Partial<CanvasNodeData>) => void;
  onGenerate: (nodeId: string) => void;
  onOpenDirector: (nodeId: string) => void;
  onOpenPlazaTab: (tab: 'character' | 'style' | 'color' | 'composition' | 'rhythm') => void;
  onPreviewAsset: (asset: UpstreamAssetRef) => void;
  onFocusNode: (nodeId: string) => void;
  onDisconnectSource: (sourceNodeId: string, targetNodeId: string) => void;
  onNotify: (type: 'info' | 'success' | 'error', text: string) => void;
}

type VisualPickerKind = 'none' | 'style' | 'color' | 'composition' | 'rhythm' | 'camera';

const PRESET_PROMPTS = [
  {
    label: '高燃打斗运镜',
    text: '0-2秒人物特写眼神凌厉，镜头急速后拉；2-5秒环绕运镜展现全身拔剑瞬间，火星与雨丝慢动作飞溅。',
  },
  {
    label: '电影感首帧构图',
    text: '35mm 浅景深电影构图，前景框架遮挡制造纵深感，冷暖双色轮廓光勾勒人物发丝与服饰材质细节。',
  },
  {
    label: '人物情绪微表情',
    text: '中近景缓慢推进，人物微微侧头回眸，眼眶微红含泪，背景烛光摇曳虚化，胶片颗粒质感。',
  },
  { label: '商业产品大片', text: '极简棚拍质感，柔和侧逆主光突出金属拉丝与玻璃折射，镜头平稳滑轨推进。' },
];

const RATIO_GRID = ['16:9', '9:16', '4:3', '1:1', '3:4', '21:9'] as const;

const MENTION_REGEX = /(@(?:图片|视频|音频|文本)\d+)/g;

/** 编辑镜头参数、引用、生成结果及版本。 */

export const LibtvNodePanel: React.FC<LibtvNodePanelProps> = ({
  node,
  allNodes,
  upstreamAssets,
  onUpdate,
  onGenerate,
  onOpenDirector,
  onOpenPlazaTab,
  onPreviewAsset,
  onFocusNode,
  onDisconnectSource,
  onNotify,
}) => {
  const d = node.data;
  const isVideo = d.kind === 'video_gen';
  const isAudio = d.kind === 'audio_voice';
  const isRunning = d.status === 'running';

  const [expandedBox, setExpandedBox] = useState(false);
  const [expandedSize, setExpandedSize] = useState<{ width: number; height: number }>(() => {
    const defW = typeof window !== 'undefined' ? Math.min(1120, Math.round(window.innerWidth * 0.86)) : 1040;
    const defH = typeof window !== 'undefined' ? Math.min(720, Math.round(window.innerHeight * 0.78)) : 620;
    try {
      const raw = window.localStorage.getItem('zy_composer_expanded_size');
      if (raw) {
        const parsed = JSON.parse(raw) as { width?: number; height?: number };
        if (parsed.width && parsed.height) {
          return {
            width: Math.max(640, Math.min(window.innerWidth - 36, parsed.width)),
            height: Math.max(340, Math.min(window.innerHeight - 36, parsed.height)),
          };
        }
      }
    } catch {
      // ignore
    }
    return { width: defW, height: defH };
  });
  const [resizingEdge, setResizingEdge] = useState(false);
  const [hoveredAssetId, setHoveredAssetId] = useState<string | null>(null);

  const [visualPicker, setVisualPicker] = useState<VisualPickerKind>('none');
  const [openPopover, setOpenPopover] = useState<
    'none' | 'model' | 'mode' | 'params' | 'ref_nodes' | 'preset_prompts' | 'negative'
  >('none');

  // 敲击 `@` 键弹出的资产提及菜单状态
  const [mentionMenuOpen, setMentionMenuOpen] = useState(false);
  const [mentionHighlightIdx, setMentionHighlightIdx] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioUploadInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // 展开大编辑器模式下按 Esc 快速收起（不与子弹窗冲突）
  useEffect(() => {
    if (!expandedBox && visualPicker === 'none') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape' && visualPicker !== 'none') {
        e.preventDefault();
        e.stopPropagation();
        setVisualPicker('none');
        return;
      }
      if (e.key === 'Escape' && visualPicker === 'none' && !mentionMenuOpen) {
        e.preventDefault();
        e.stopPropagation();
        setExpandedBox(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [expandedBox, visualPicker, mentionMenuOpen]);

  // 展开大编辑器支持四条边 + 四个角自由拖拽自定义宽高并持久化记忆
  const startExpandedResize = (
    dir: 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw',
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = expandedSize.width;
    const startH = expandedSize.height;
    setResizingEdge(true);

    let latestW = startW;
    let latestH = startH;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const maxW = Math.max(660, window.innerWidth - 36);
      const maxH = Math.max(360, window.innerHeight - 36);

      let nextW = startW;
      let nextH = startH;
      if (dir.includes('e')) nextW = startW + dx * 2;
      if (dir.includes('w')) nextW = startW - dx * 2;
      if (dir.includes('s')) nextH = startH + dy * 2;
      if (dir.includes('n')) nextH = startH - dy * 2;

      latestW = Math.round(Math.max(640, Math.min(maxW, nextW)));
      latestH = Math.round(Math.max(340, Math.min(maxH, nextH)));
      setExpandedSize({ width: latestW, height: latestH });
    };

    const onUp = () => {
      setResizingEdge(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      try {
        window.localStorage.setItem(
          'zy_composer_expanded_size',
          JSON.stringify({ width: latestW, height: latestH })
        );
      } catch {
        // ignore
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const resetExpandedSize = () => {
    const defW = Math.min(1120, Math.round(window.innerWidth * 0.86));
    const defH = Math.min(720, Math.round(window.innerHeight * 0.78));
    setExpandedSize({ width: defW, height: defH });
    try {
      window.localStorage.setItem('zy_composer_expanded_size', JSON.stringify({ width: defW, height: defH }));
    } catch {
      // ignore
    }
  };

  const manualRefs = d.refImages ?? [];

  // 合并：上游连线节点资产（必现，不要求有图）+ 当前节点手动上传的本地参考图（去重且续编）
  const allAssets = useMemo<UpstreamAssetRef[]>(() => {
    const existingUrls = new Set(upstreamAssets.map((a) => a.url).filter(Boolean));
    let imageCounter = upstreamAssets.filter((a) => a.mediaType === 'image').length;

    const extras: UpstreamAssetRef[] = [];
    manualRefs.forEach((url, idx) => {
      if (existingUrls.has(url)) return;
      imageCounter += 1;
      extras.push({
        id: `man_${idx}`,
        mediaType: 'image',
        tagLabel: `图片 ${imageCounter}`,
        mentionToken: `@图片${imageCounter}`,
        title: `上传图片 ${idx + 1}`,
        url,
        manualIdx: idx,
      });
    });

    return [...upstreamAssets, ...extras].slice(0, 12);
  }, [upstreamAssets, manualRefs]);

  const assetByToken = useMemo(() => {
    const map = new Map<string, UpstreamAssetRef>();
    for (const a of allAssets) {
      map.set(a.mentionToken, a);
    }
    return map;
  }, [allAssets]);

  // 解析提示词中已经引用的 @图片N / @视频N / @音频N 段落，用于实时富胶囊展示
  const promptTokens = useMemo(() => {
    const text = d.prompt || '';
    if (!text || !MENTION_REGEX.test(text)) return null;
    MENTION_REGEX.lastIndex = 0;
    const parts = text.split(MENTION_REGEX).filter((s) => s.length > 0);
    return parts;
  }, [d.prompt]);

  const styleVal = d.stylePreset || '风格';
  const colorVal = d.colorPreset || '配色';
  const compVal = d.compositionPreset || '构图';
  const rhythmVal = d.rhythmPreset || '节奏';
  const cameraVal = d.movePreset || '相机';
  const ratioVal = d.aspectRatio || '16:9';
  const clarityVal = d.clarity || (isVideo ? '720P' : '2K');
  const { rendered: durationVal, minimum: durationMin, planned: inCut } = videoLength(d);
  const plannedShot =
    node.id.startsWith('sync_vid_') || d.zone === 'auto_workflow' || d.generationSec != null;
  const countVal = d.generateCount || 1;
  const genAudioVal = d.generateAudio ?? true;

  const videoModeVal: VideoGenMode = d.videoMode || 'omni_ref';
  const modelVal = d.modelId && isModelId(d.modelId) ? d.modelId : isVideo ? '跟随视频设置' : '跟随生图设置';

  const videoModeLabel = LIBTV_VIDEO_MODES.find((m) => m.value === videoModeVal)?.label || '全能参考';

  useEffect(() => {
    if (openPopover === 'none' && !mentionMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpenPopover('none');
        setMentionMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPopover, mentionMenuOpen]);

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    const remain = 6 - manualRefs.length;
    if (remain <= 0) {
      onNotify('error', '本地上传参考图最多 6 张');
      return;
    }
    const validFiles = files.slice(0, remain).filter((file) => {
      if (file.size > 10 * 1024 * 1024) {
        onNotify('error', `「${file.name}」超过 10MB，已跳过`);
        return false;
      }
      return true;
    });
    if (validFiles.length === 0) return;
    // 并发读完全部选中图片后一次性合并写入，彻底解决闭包覆盖只剩最后 1 张的问题
    const dataUrls = await Promise.all(
      validFiles.map(
        (file) =>
          new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          })
      )
    );
    const added = dataUrls.filter((u): u is string => Boolean(u));
    if (added.length > 0) {
      onUpdate(node.id, { refImages: [...(node.data.refImages ?? []), ...added].slice(0, 6) });
    }
  };

  /** 在光标处插入 @图片N / @视频N / @音频N，如果前面刚敲了 `@` 则自动替换 */
  const insertMentionToken = (asset: UpstreamAssetRef, replaceTrailingAt = false) => {
    const cur = d.prompt || '';
    const el = textareaRef.current;
    const tokenWithSpace = `${asset.mentionToken} `;

    if (el && typeof el.selectionStart === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const beforeStart = replaceTrailingAt && start > 0 && cur[start - 1] === '@' ? start - 1 : start;
      const before = cur.slice(0, beforeStart);
      const after = cur.slice(end);
      const needLeadSpace = before.length > 0 && !/\s$/.test(before) && !replaceTrailingAt;
      const inserted = `${needLeadSpace ? ' ' : ''}${tokenWithSpace}`;
      const next = `${before}${inserted}${after}`;
      const nextPos = before.length + inserted.length;
      onUpdate(node.id, { prompt: next });
      setMentionMenuOpen(false);
      requestAnimationFrame(() => {
        el.focus();
        try {
          el.setSelectionRange(nextPos, nextPos);
        } catch {
          // ignore
        }
      });
      return;
    }

    const base = replaceTrailingAt && cur.endsWith('@') ? cur.slice(0, -1) : cur;
    onUpdate(node.id, { prompt: base ? `${base.trimEnd()} ${tokenWithSpace}` : tokenWithSpace });
    setMentionMenuOpen(false);
  };

  const handlePromptChange = (nextVal: string, cursorPos: number | null) => {
    onUpdate(node.id, { prompt: nextVal });
    if (allAssets.length > 0 && cursorPos !== null && cursorPos > 0) {
      const justTyped = nextVal[cursorPos - 1];
      if (justTyped === '@') {
        setMentionHighlightIdx(0);
        setMentionMenuOpen(true);
        return;
      }
    }
    if (mentionMenuOpen) {
      setMentionMenuOpen(false);
    }
  };

  const handlePromptKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!mentionMenuOpen || allAssets.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setMentionHighlightIdx((i) => (i + 1) % allAssets.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setMentionHighlightIdx((i) => (i - 1 + allAssets.length) % allAssets.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const target = allAssets[mentionHighlightIdx] ?? allAssets[0];
      if (target) insertMentionToken(target, true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setMentionMenuOpen(false);
    }
  };

  const removeMentionOccurrence = (token: string) => {
    const cur = d.prompt || '';
    const idx = cur.indexOf(token);
    if (idx === -1) return;
    const next = (cur.slice(0, idx) + cur.slice(idx + token.length)).replace(/\s{2,}/g, ' ').trim();
    onUpdate(node.id, { prompt: next });
  };

  const handleResetParams = () => {
    onUpdate(node.id, {
      stylePreset: '不限',
      colorPreset: '不限',
      compositionPreset: '不限',
      rhythmPreset: '不限',
      movePreset: '不限',
      mokeCat: '不限',
      aspectRatio: '16:9',
      clarity: isVideo ? '720P' : '2K',
      durationSec: isVideo ? 5 : undefined,
      videoMode: isVideo ? 'omni_ref' : undefined,
      generateAudio: isVideo ? true : undefined,
      generateCount: 1,
      modelId: undefined,
      refImages: [],
      refNodeIds: [],
      negativePrompt: '',
    });
    onNotify('info', '已复位当前节点全部生成参数');
  };

  const [editingPrompt, setEditingPrompt] = useState(false);
  const revise = async (action: 'translate' | 'polish') => {
    if (editingPrompt) return;
    const original = d.prompt.trim();
    if (!original) return onNotify('info', '请先填写提示词。');
    const state = useStudioStore.getState();
    const project = state.activeProjectName;
    if (!project) return;
    const settings = await window.studio.settings.get();
    if (settings.data?.activeBrainMode === 'user_account' && !settings.data.writerChoice) {
      window.dispatchEvent(new Event('zy:connect-writer'));
      return;
    }
    const title = action === 'translate' ? '翻译提示词' : '优化提示词';
    const features = [
      d.stylePreset,
      d.colorPreset,
      d.compositionPreset,
      d.movePreset,
      d.lightingPreset,
      d.aspectRatio,
    ]
      .filter((x) => x && x !== '不限')
      .join('，');
    setEditingPrompt(true);
    try {
      const res = await window.studio.canvas.editPrompt(project, action, original, features);
      if (!res.ok || !res.data) return onNotify('error', res.error || '写作模型未返回内容');
      if (useStudioStore.getState().activeProjectName !== project) return;
      const ok = await studioConfirm({ title, message: res.data, confirmText: '采用新版本' });
      if (ok && useStudioStore.getState().activeProjectName === project) {
        onUpdate(node.id, { prompt: res.data });
        onNotify('success', '提示词已更新，可通过撤销恢复。');
      }
    } finally {
      setEditingPrompt(false);
    }
  };
  const handleOptimizePrompt = () => void revise('polish');
  const handleTranslateToggle = () => void revise('translate');

  /** 渲染单个编号上游资产缩略卡（悬停出大图预览、点击放大、双击聚焦节点、点右下角 @ 才自动引用） */
  const renderAssetStrip = () => {
    if (allAssets.length === 0) return null;
    return (
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        {allAssets.map((item, idx) => {
          const isHovered = hoveredAssetId === item.id;
          return (
            <div
              key={item.id}
              onMouseEnter={() => setHoveredAssetId(item.id)}
              onMouseLeave={() => setHoveredAssetId(null)}
              className="group relative h-[54px] w-[54px] shrink-0"
            >
              {/* 悬停在缩略图上时，正上方立刻浮出高清大图预览浮窗（完全按原图比例展示，绝不裁切） */}
              {isHovered && (
                <div className="pointer-events-none absolute bottom-[calc(100%+10px)] left-1/2 z-50 -translate-x-1/2 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_2px_6px_rgba(15,23,42,0.08),0_20px_48px_-8px_rgba(15,23,42,0.28)]">
                  {item.url ? (
                    <div className="relative overflow-hidden rounded-xl bg-[#f1f5f9]">
                      <img
                        src={item.url}
                        alt={item.title}
                        className="block max-h-[220px] max-w-[200px] min-h-[96px] min-w-[96px] object-contain"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/35 to-transparent px-2 pb-1.5 pt-4 text-[10px] font-medium text-white">
                        <div className="truncate">{item.title}</div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex w-44 flex-col items-center justify-center rounded-xl bg-[#f8fafc] px-3 py-4 text-center">
                      {item.mediaType === 'audio' ? (
                        <AudioLines className="mb-1.5 h-7 w-7 text-rose-500" />
                      ) : item.mediaType === 'video' ? (
                        <VideoIcon className="mb-1.5 h-7 w-7 text-[#2563eb]" />
                      ) : item.mediaType === 'text' ? (
                        <FileText className="mb-1.5 h-7 w-7 text-[#475569]" />
                      ) : (
                        <ImageIcon className="mb-1.5 h-7 w-7 text-indigo-500" />
                      )}
                      <div className="max-w-full truncate text-xs font-semibold text-[#0f172a]">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#64748b]">
                        {item.mediaType === 'audio'
                          ? `音频素材 · ${item.duration || '0:12'}`
                          : '暂未生成画面 · 已建立上游连线'}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 缩略图主体：单击放大看大图，双击聚焦至该画布节点 */}
              <div
                onClick={() => onPreviewAsset(item)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  if (item.nodeId) onFocusNode(item.nodeId);
                }}
                title="点击查看大图 · 双击聚焦至节点"
                className={`relative h-full w-full cursor-zoom-in overflow-hidden rounded-xl border bg-gradient-to-b from-[#fafbfd] to-[#eff3f8] transition-all duration-150 ${
                  isHovered
                    ? 'border-[#2563eb] shadow-[0_6px_16px_-4px_rgba(37,99,235,0.26)] ring-2 ring-[#2563eb]/20'
                    : 'border-[#e2e6ee] shadow-[0_1px_2px_rgba(15,23,42,0.05)] hover:border-[#3b82f6]'
                }`}
              >
                {item.url ? (
                  <>
                    <img src={item.url} alt={item.title} className="h-full w-full object-cover" />
                    {item.mediaType === 'video' && (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-950/20">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-950/65 text-white backdrop-blur-xs">
                          <Play className="ml-0.5 h-2.5 w-2.5 fill-current" />
                        </span>
                      </span>
                    )}
                  </>
                ) : item.mediaType === 'audio' ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-rose-50 via-white to-sky-50 px-1 text-[#2563eb]">
                    <AudioLines className="h-4 w-4 text-rose-500" />
                    <span className="font-mono text-[8px] font-semibold tabular-nums text-[#475569]">
                      {item.duration || '0:12'}
                    </span>
                  </div>
                ) : item.mediaType === 'video' ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-blue-50 via-white to-indigo-50 px-1">
                    <VideoIcon className="h-4 w-4 text-[#2563eb]" />
                    <span className="max-w-full truncate text-[8px] font-medium text-[#475569]">
                      {item.tagLabel}
                    </span>
                  </div>
                ) : item.mediaType === 'text' ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-slate-50 via-white to-slate-100 px-1">
                    <FileText className="h-4 w-4 text-[#475569]" />
                    <span className="max-w-full truncate text-[8px] font-medium text-[#475569]">
                      {item.tagLabel}
                    </span>
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-0.5 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 px-1">
                    <ImageIcon className="h-4 w-4 text-indigo-500" />
                    <span className="max-w-full truncate text-[8px] font-medium text-[#475569]">
                      {item.tagLabel}
                    </span>
                  </div>
                )}

                {/* 左上角序号黑胶囊 ①②③ */}
                <span className="pointer-events-none absolute left-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-slate-950/75 px-1 font-mono text-[9px] font-bold tabular-nums text-white backdrop-blur-xs">
                  {idx + 1}
                </span>

                {/* 右上角 × 断开/移除按钮：上游连线节点点击直接断开该连线，手动上传图点击移除 */}
                {(item.nodeId || item.manualIdx !== undefined) && (
                  <button
                    type="button"
                    title={item.nodeId ? `断开与「${item.title}」的连线` : '移除该参考图'}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (item.nodeId) {
                        onDisconnectSource(item.nodeId, node.id);
                      } else if (item.manualIdx !== undefined) {
                        onUpdate(node.id, {
                          refImages: manualRefs.filter((_, i) => i !== item.manualIdx),
                        });
                      }
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="absolute right-0.5 top-0.5 z-10 flex h-4 w-4 items-center justify-center rounded-full border border-white/80 bg-slate-900/75 text-white opacity-0 shadow-xs backdrop-blur-xs transition group-hover:opacity-100 hover:scale-110 hover:bg-rose-500"
                  >
                    <X className="h-2.5 w-2.5 stroke-[2.6]" />
                  </button>
                )}

                {/* 右下角专属 `@` 触发按钮：点击此处才自动插入 @图片N / @视频N / @音频N */}
                <button
                  type="button"
                  title={`点击自动引用 ${item.mentionToken}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    insertMentionToken(item);
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="absolute bottom-0.5 right-0.5 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-white/90 bg-white/95 text-[#2563eb] shadow-[0_2px_6px_rgba(15,23,42,0.22)] transition hover:scale-110 hover:border-[#2563eb] hover:bg-[#2563eb] hover:text-white"
                >
                  <AtSign className="h-3 w-3 stroke-[2.6]" />
                </button>
              </div>

              {/* 悬停下方轻量提示气泡 */}
              {isHovered && item.nodeId && (
                <div className="pointer-events-none absolute left-1/2 top-[calc(100%+6px)] z-50 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900/90 px-2 py-1 text-[10px] font-medium text-white shadow-lg">
                  点击放大 · 双击聚焦 · 点 @ 引用
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  /** 渲染迷你资产图标/缩略图（用于 `@图片1` 富胶囊 & `@` 弹出菜单） */
  const renderMiniThumb = (asset?: UpstreamAssetRef) => {
    if (!asset) {
      return <AtSign className="h-3 w-3 shrink-0 text-[#2563eb]" />;
    }
    if (asset.url) {
      return (
        <img
          src={asset.url}
          alt={asset.tagLabel}
          className="h-3.5 w-3.5 shrink-0 rounded-[4px] object-cover ring-1 ring-black/10"
        />
      );
    }
    if (asset.mediaType === 'video') {
      return (
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] bg-blue-100 text-[#2563eb]">
          <VideoIcon className="h-2.5 w-2.5" />
        </span>
      );
    }
    if (asset.mediaType === 'audio') {
      return (
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] bg-rose-100 text-rose-600">
          <AudioLines className="h-2.5 w-2.5" />
        </span>
      );
    }
    if (asset.mediaType === 'text') {
      return (
        <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] bg-slate-200 text-slate-700">
          <FileText className="h-2.5 w-2.5" />
        </span>
      );
    }
    return (
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] bg-indigo-100 text-indigo-600">
        <ImageIcon className="h-2.5 w-2.5" />
      </span>
    );
  };

  /** 渲染提示词输入框 + 敲 `@` 弹出资产选择器 + 富胶囊引用预览 + 快捷插入行（视频/图片/音频通用，展开时全高度自适应！） */
  const renderPromptComposer = (placeholder: string) => (
    <div
      className={`relative rounded-xl border border-[#e2e6ee] bg-[#f8fafc] p-3 transition focus-within:border-[#2563eb]/60 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2563eb]/10 ${
        expandedBox ? 'flex min-h-0 flex-1 flex-col' : ''
      }`}
    >
      {/* 敲击 `@` 自动弹出的资产引用选择菜单 */}
      {mentionMenuOpen && allAssets.length > 0 && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute bottom-full left-2 z-50 mb-2 w-64 rounded-2xl border border-[#e2e6ee] bg-white/98 p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.06),0_14px_34px_-4px_rgba(15,23,42,0.16)] backdrop-blur-md"
        >
          <div className="mb-1 flex items-center justify-between px-2 py-1 text-[10px] font-semibold text-[#64748b]">
            <span>引用已连线素材（回车选中）</span>
            <button
              type="button"
              onClick={() => setMentionMenuOpen(false)}
              className="rounded p-0.5 text-[#94a3b8] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
          <div className="max-h-48 space-y-0.5 overflow-y-auto">
            {allAssets.map((a, idx) => (
              <button
                key={a.id}
                type="button"
                onMouseEnter={() => {
                  setMentionHighlightIdx(idx);
                  setHoveredAssetId(a.id);
                }}
                onMouseLeave={() => setHoveredAssetId(null)}
                onClick={() => insertMentionToken(a, true)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition ${
                  idx === mentionHighlightIdx
                    ? 'bg-blue-50 text-[#1d4ed8]'
                    : 'text-[#0f172a] hover:bg-[#f1f5f9]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {renderMiniThumb(a)}
                  <span className="shrink-0 font-semibold">{a.mentionToken}</span>
                  <span className="truncate text-[11px] text-[#64748b]">{a.title}</span>
                </div>
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0ea5e9]" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 实时富文本 `@图片1` / `@视频1` / `@音频1` 胶囊预览条（限高可滚动，绝不挤占长文编辑区） */}
      {promptTokens && (
        <div className="mb-2 max-h-28 shrink-0 overflow-y-auto rounded-lg border border-[#e2e6ee]/80 bg-white px-2.5 py-1.5 text-[11px] leading-5 text-[#334155]">
          <div className="flex flex-wrap items-center gap-1">
            {promptTokens.map((part, i) => {
              const matched = assetByToken.get(part);
              const isMentionSyntax = /^@(?:图片|视频|音频|文本)\d+$/.test(part);
              if (!isMentionSyntax) {
                return (
                  <span key={i} className="whitespace-pre-wrap break-all text-[#334155]">
                    {part}
                  </span>
                );
              }
              return (
                <span
                  key={i}
                  onMouseEnter={() => matched && setHoveredAssetId(matched.id)}
                  onMouseLeave={() => setHoveredAssetId(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200/90 bg-sky-50/80 px-1.5 py-0.5 text-[11px] font-medium text-[#0f172a] shadow-2xs transition hover:border-[#2563eb]"
                >
                  {renderMiniThumb(matched)}
                  <span>{matched ? matched.tagLabel : part.slice(1)}</span>
                  <ShieldCheck className="h-3 w-3 text-[#0ea5e9]" />
                  <button
                    type="button"
                    title={`移除 ${part}`}
                    onClick={() => removeMentionOccurrence(part)}
                    className="ml-0.5 rounded-full p-0.5 text-[#94a3b8] hover:bg-white hover:text-rose-500"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <textarea
        ref={textareaRef}
        rows={expandedBox ? undefined : 3}
        value={d.prompt}
        onChange={(e) => handlePromptChange(e.target.value, e.target.selectionStart)}
        onKeyDown={handlePromptKeyDown}
        placeholder={placeholder}
        className={`w-full resize-none bg-transparent text-[#0f172a] placeholder-[#94a3b8] outline-none ${
          expandedBox ? 'min-h-0 flex-1 text-[13px] leading-6' : 'text-xs leading-5'
        }`}
      />

      {/* 底部快捷 `@图片1 / @视频1 / @音频1` 胶囊点击插入行 + 清空 + 总字数 */}
      <div className="mt-2 flex shrink-0 items-center justify-between gap-2 text-[10px] text-[#94a3b8]">
        <div className="flex flex-wrap items-center gap-1">
          {allAssets.slice(0, 8).map((item) => (
            <button
              key={item.id}
              type="button"
              onMouseEnter={() => setHoveredAssetId(item.id)}
              onMouseLeave={() => setHoveredAssetId(null)}
              onClick={() => insertMentionToken(item)}
              className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-medium transition ${
                hoveredAssetId === item.id
                  ? 'border-[#2563eb] bg-blue-50 text-[#1d4ed8]'
                  : 'border-[#e2e6ee] bg-white text-[#334155] hover:border-[#3b82f6] hover:text-[#2563eb]'
              }`}
            >
              {renderMiniThumb(item)}
              <span>{item.mentionToken}</span>
              <ShieldCheck className="h-2.5 w-2.5 text-[#0ea5e9]" />
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2 font-mono tabular-nums">
          {expandedBox && (
            <span className="hidden font-sans text-[10px] text-[#94a3b8] sm:inline">
              拖拽边缘/四角可自由调尺寸
            </span>
          )}
          {d.prompt && (
            <button
              type="button"
              onClick={() => onUpdate(node.id, { prompt: '' })}
              className="rounded px-1.5 py-0.5 font-sans text-[#64748b] transition hover:bg-[#eef2f6] hover:text-[#0f172a]"
            >
              清空
            </button>
          )}
          <span>总字数 {(d.prompt || '').length}</span>
        </div>
      </div>
    </div>
  );

  /** 展开大编辑态包装器：Portal 挂载至 body 居中大视野 + 四边四角自由拖拽调尺寸 */
  const renderResizableExpandedModal = (content: React.ReactNode) => {
    if (typeof document === 'undefined') return content;
    return createPortal(
      <div
        onMouseDown={() => setExpandedBox(false)}
        className={`zi-advanced-modal fixed inset-0 z-50 flex items-center justify-center bg-slate-950/22 p-4 backdrop-blur-[2px] ${
          resizingEdge ? 'select-none' : ''
        }`}
      >
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            width: expandedSize.width,
            height: expandedSize.height,
            maxWidth: 'calc(100vw - 32px)',
            maxHeight: 'calc(100vh - 32px)',
          }}
          className="relative flex flex-col"
        >
          {/* 四条边拖拽调尺寸热区 */}
          <div
            onMouseDown={(e) => startExpandedResize('n', e)}
            title="拖拽上边缘调节高度"
            className="absolute -top-1.5 inset-x-4 z-30 h-3 cursor-ns-resize"
          />
          <div
            onMouseDown={(e) => startExpandedResize('s', e)}
            title="拖拽下边缘调节高度"
            className="absolute -bottom-1.5 inset-x-4 z-30 h-3 cursor-ns-resize"
          />
          <div
            onMouseDown={(e) => startExpandedResize('w', e)}
            title="拖拽左边缘调节宽度"
            className="absolute -left-1.5 inset-y-4 z-30 w-3 cursor-ew-resize"
          />
          <div
            onMouseDown={(e) => startExpandedResize('e', e)}
            title="拖拽右边缘调节宽度"
            className="absolute -right-1.5 inset-y-4 z-30 w-3 cursor-ew-resize"
          />

          {/* 四个角拖拽调尺寸热区 */}
          <div
            onMouseDown={(e) => startExpandedResize('nw', e)}
            title="拖拽左上角同时调节宽高"
            className="absolute -left-1.5 -top-1.5 z-30 h-4 w-4 cursor-nwse-resize"
          />
          <div
            onMouseDown={(e) => startExpandedResize('ne', e)}
            title="拖拽右上角同时调节宽高"
            className="absolute -right-1.5 -top-1.5 z-30 h-4 w-4 cursor-nesw-resize"
          />
          <div
            onMouseDown={(e) => startExpandedResize('sw', e)}
            title="拖拽左下角同时调节宽高"
            className="absolute -left-1.5 -bottom-1.5 z-30 h-4 w-4 cursor-nesw-resize"
          />
          <div
            onMouseDown={(e) => startExpandedResize('se', e)}
            onDoubleClick={resetExpandedSize}
            title="拖拽右下角调节大小（双击恢复默认尺寸）"
            className="group/grip absolute -bottom-1 -right-1 z-30 flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1"
          >
            <svg
              viewBox="0 0 12 12"
              className="h-3 w-3 text-[#94a3b8] transition group-hover/grip:text-[#2563eb]"
            >
              <path d="M11 3L3 11M11 7L7 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </div>

          {content}
        </div>
      </div>,
      document.body
    );
  };

  const renderVisualPickerModal = (
    title: string,
    options: VisualCardOption[],
    current: string | undefined,
    onPick: (val: string) => void
  ) => {
    const modal = (
      <div
        className="zi-advanced-modal fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[2px]"
        onClick={() => setVisualPicker('none')}
      >
        <div
          className="zv-picker w-full max-w-[520px] rounded-2xl border border-[#e2e6ee] bg-white p-5 shadow-[0_20px_50px_-10px_rgba(15,23,42,0.22)]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="mb-3.5 flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold text-[#0f172a]">{title}</h4>
              <p className="text-[11px] text-[#64748b]">示意图仅供对照，所选描述会加入提示词。</p>
            </div>
            <button
              type="button"
              onClick={() => setVisualPicker('none')}
              className="rounded-lg p-1 text-[#94a3b8] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            {options.map((opt) => {
              const active = (current || '不限') === opt.value;
              return (
                <button
                  key={opt.value}
                  aria-pressed={active}
                  type="button"
                  onClick={() => {
                    onPick(opt.value);
                    setVisualPicker('none');
                  }}
                  className={`overflow-hidden rounded-xl border text-left transition ${
                    active
                      ? 'border-[#2563eb] ring-2 ring-[#2563eb]/20'
                      : 'border-[#e2e6ee] hover:border-[#cbd5e1] hover:shadow-sm'
                  }`}
                >
                  <VisualSample kind={visualPicker === 'none' ? 'style' : visualPicker} value={opt.value} />
                  <div className="bg-white p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#0f172a]">{opt.label}</span>
                      {active && <CheckCircle2 className="h-3.5 w-3.5 text-[#2563eb]" />}
                    </div>
                    <p className="mt-0.5 text-[10px] text-[#64748b]">{opt.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
    return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
  };

  /* ==================== 形态 1：音频节点下方附着生成面板（四大模式 + 全套交互弹窗） ==================== */
  if (isAudio) {
    const handleUploadAudioRef = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      const project = useStudioStore.getState().activeProjectName;
      if (!file || !project) return;
      if (!/\.(wav|mp3|aac|m4a|ogg|flac|opus)$/i.test(file.name)) {
        onNotify('error', '请选择支持的音频格式。');
        return;
      }
      try {
        const saved = await importFile(project, file);
        if (useStudioStore.getState().activeProjectName !== project || !audioUploadInputRef.current) return;
        const audio = document.createElement('audio');
        audio.preload = 'metadata';
        audio.onloadedmetadata = () => {
          if (useStudioStore.getState().activeProjectName !== project || !audioUploadInputRef.current) return;
          const durationSec = Number.isFinite(audio.duration) ? audio.duration : undefined;
          onUpdate(node.id, {
            previewAudioUrl: saved.url,
            mediaRel: saved.rel,
            durationSec,
            status: 'done',
            audioDuration: undefined,
            localSpeech: false,
          });
          onNotify('success', '已将录音导入当前项目。');
        };
        audio.onerror = () => onNotify('error', '无法播放这段录音，请使用 WAV 或 MP3。');
        audio.src = saved.url;
      } catch (error) {
        onNotify('error', error instanceof Error ? error.message : '导入录音失败。');
      }
    };
    const audioPanelBody = (
      <LibtvAudioPanel
        node={node}
        expandedBox={expandedBox}
        onToggleExpand={() => setExpandedBox((v) => !v)}
        onUpdate={onUpdate}
        onGenerate={onGenerate}
        onUploadClick={() => audioUploadInputRef.current?.click()}
        onTranslateToggle={handleTranslateToggle}
        onNotify={onNotify}
      />
    );

    return (
      <>
        <input
          ref={audioUploadInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac"
          className="hidden"
          onChange={handleUploadAudioRef}
        />
        {expandedBox ? renderResizableExpandedModal(audioPanelBody) : audioPanelBody}
      </>
    );
  }

  /* ==================== 形态 2 & 3：视频 / 图片节点附着生成面板 ==================== */
  const pillControls = isVideo
    ? [
        {
          key: 'style' as const,
          label: styleVal === '不限' ? '风格' : styleVal,
          grad: 'linear-gradient(135deg,#94a3b8,#334155)',
        },
        {
          key: 'color' as const,
          label: colorVal === '不限' ? '配色' : colorVal,
          grad: 'linear-gradient(135deg,#38bdf8,#6366f1,#f43f5e)',
        },
        {
          key: 'composition' as const,
          label: compVal === '不限' ? '构图' : compVal,
          grad: 'linear-gradient(135deg,#4f46e5,#818cf8)',
        },
        {
          key: 'rhythm' as const,
          label: rhythmVal === '不限' ? '节奏' : rhythmVal,
          grad: 'linear-gradient(135deg,#f59e0b,#fde047)',
        },
        {
          key: 'camera' as const,
          label: cameraVal === '不限' ? '相机' : cameraVal,
          grad: 'linear-gradient(135deg,#1e293b,#0f172a)',
        },
      ]
    : [
        {
          key: 'style' as const,
          label: styleVal === '不限' ? '风格' : styleVal,
          grad: 'linear-gradient(135deg,#94a3b8,#334155)',
        },
        {
          key: 'color' as const,
          label: colorVal === '不限' ? '配色' : colorVal,
          grad: 'linear-gradient(135deg,#38bdf8,#6366f1,#f43f5e)',
        },
        {
          key: 'composition' as const,
          label: compVal === '不限' ? '构图' : compVal,
          grad: 'linear-gradient(135deg,#4f46e5,#818cf8)',
        },
      ];

  const otherNodes = allNodes.filter((n) => n.id !== node.id);
  const refNodeIds = d.refNodeIds ?? [];

  const chipBtnCls =
    'inline-flex items-center gap-1 rounded-lg border border-[#e2e6ee] bg-[#f8fafc] px-2 py-1 text-[11px] font-medium text-[#334155] transition hover:border-[#cbd5e1] hover:bg-white hover:text-[#0f172a]';

  const mediaPanelCard = (
    <div
      data-popover={openPopover !== 'none' || mentionMenuOpen ? 'open' : 'closed'}
      className={`pointer-events-auto relative flex flex-col rounded-2xl border border-[#e2e6ee] bg-white/98 p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_20px_54px_-8px_rgba(15,23,42,0.18)] backdrop-blur-md ${
        expandedBox ? 'h-full w-full' : 'w-[720px] max-w-[calc(100vw-150px)]'
      }`}
    >
      <MediaTakes key={node.id} node={node} onUpdate={onUpdate} onNotify={onNotify} />
      <div className={`mb-2.5 grid shrink-0 gap-2 ${isVideo ? 'grid-cols-5' : 'grid-cols-3'}`}>
        {pillControls.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => setVisualPicker(c.key)}
            className="flex items-center gap-2 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1.5 text-left transition hover:border-[#2563eb]/60 hover:bg-white hover:shadow-2xs"
          >
            <span
              className="h-5 w-5 shrink-0 rounded-md border border-black/10 shadow-inner"
              style={{ background: c.grad }}
            />
            <span className="truncate text-xs font-medium text-[#1e293b]">{c.label}</span>
          </button>
        ))}
      </div>

      {/* 第 2 排：+ 上传 | 画布参考 | 标记 | 角色库 | 预设提示词 | 复位 | 导演台 | 展开 */}
      <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={() => fileInputRef.current?.click()} className={chipBtnCls}>
            <Plus className="h-3 w-3" />
            上传
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((v) => (v === 'ref_nodes' ? 'none' : 'ref_nodes'))}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                refNodeIds.length > 0
                  ? 'border-blue-200 bg-blue-50 text-[#2563eb]'
                  : 'border-[#e2e6ee] bg-[#f8fafc] text-[#334155] hover:border-[#cbd5e1] hover:bg-white'
              }`}
            >
              <ImageIcon className="h-3 w-3" />
              画布参考{refNodeIds.length > 0 ? ` (${refNodeIds.length})` : ''}
            </button>

            {openPopover === 'ref_nodes' && (
              <div className="absolute bottom-8 left-0 z-40 w-56 rounded-2xl border border-[#e2e6ee] bg-white p-2 shadow-[0_14px_36px_-4px_rgba(15,23,42,0.16)]">
                <div className="mb-1 flex items-center justify-between px-1.5 text-[11px] font-semibold text-[#0f172a]">
                  <span>选择画布节点作为参考</span>
                  <button type="button" onClick={() => setOpenPopover('none')}>
                    <X className="h-3 w-3 text-[#94a3b8]" />
                  </button>
                </div>
                {otherNodes.length === 0 ? (
                  <p className="px-1.5 py-2 text-[11px] text-[#94a3b8]">画布暂无其他节点</p>
                ) : (
                  <div className="max-h-40 space-y-0.5 overflow-y-auto">
                    {otherNodes.map((n) => {
                      const checked = refNodeIds.includes(n.id);
                      return (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            const next = checked
                              ? refNodeIds.filter((x) => x !== n.id)
                              : [...refNodeIds, n.id];
                            onUpdate(node.id, { refNodeIds: next });
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-[11px] transition ${
                            checked ? 'bg-blue-50 text-[#1d4ed8]' : 'text-[#334155] hover:bg-[#f1f5f9]'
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

          {isVideo && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (allAssets.length > 0) {
                    setMentionHighlightIdx(0);
                    setMentionMenuOpen((v) => !v);
                  } else {
                    onNotify('info', '把上游图片/视频/音频节点连线进来后，即可点击缩略卡或输入 @ 引用');
                  }
                }}
                className={chipBtnCls}
              >
                <MapPin className="h-3 w-3" />
                标记
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpandedBox(false);
                  onOpenPlazaTab('character');
                }}
                className={chipBtnCls}
              >
                <UserCircle2 className="h-3 w-3" />
                角色库
              </button>
            </>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((v) => (v === 'preset_prompts' ? 'none' : 'preset_prompts'))}
              className={chipBtnCls}
            >
              <FileText className="h-3 w-3" />
              预设提示词
            </button>
            {openPopover === 'preset_prompts' && (
              <div className="absolute bottom-8 left-0 z-40 w-64 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_14px_36px_-4px_rgba(15,23,42,0.16)]">
                {PRESET_PROMPTS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      onUpdate(node.id, {
                        prompt: d.prompt ? `${d.prompt}\n${p.text}` : p.text,
                      });
                      setOpenPopover('none');
                    }}
                    className="block w-full rounded-xl px-2.5 py-2 text-left transition hover:bg-[#f1f5f9]"
                  >
                    <div className="text-[11px] font-semibold text-[#0f172a]">{p.label}</div>
                    <div className="mt-0.5 line-clamp-1 text-[10px] text-[#64748b]">{p.text}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isVideo && (
            <select
              value={d.mokeCat || '不限'}
              onChange={(e) => {
                const cat = e.target.value;
                const cleaned = (d.prompt || '').replace(/^【[^】]+】\s*/, '');
                onUpdate(node.id, {
                  mokeCat: cat,
                  prompt: cat === '不限' ? cleaned : `【${cat}】${cleaned}`,
                });
              }}
              className="rounded-lg border border-[#e2e6ee] bg-[#f8fafc] px-2 py-1 text-[11px] font-medium text-[#334155] outline-none hover:border-[#cbd5e1] hover:bg-white"
            >
              {MOKE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  技法：{c}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleResetParams}
            title="一键复位当前节点生成参数"
            className={chipBtnCls}
          >
            <RotateCcw className="h-3 w-3" />
            复位
          </button>
          <button
            type="button"
            onClick={() => {
              setExpandedBox(false);
              onOpenDirector(node.id);
            }}
            title="进入 3D 导演台摆机位并回传参考图"
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50/75 px-2 py-1 text-[11px] font-medium text-[#2563eb] transition hover:bg-blue-100"
          >
            <Clapperboard className="h-3.5 w-3.5" />
            导演台
          </button>
          <button
            type="button"
            onClick={() => setExpandedBox((v) => !v)}
            title={expandedBox ? '收起大编辑框 (Esc)' : '展开大编辑框（可自由拖拽调节大小）'}
            className={`rounded-lg p-1.5 transition ${
              expandedBox
                ? 'bg-blue-50 text-[#2563eb] ring-1 ring-blue-200/80'
                : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
            }`}
          >
            {expandedBox ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* 第 3 排：全上游连线编号预览缩略卡 ①②③④…（有连线必现，带类型标识与蓝盾标） */}
      <div className="shrink-0">{renderAssetStrip()}</div>

      {/* 第 4 排：提示词输入区 + `@` 弹出选择菜单 + 富胶囊引用展示 */}
      {renderPromptComposer(
        allAssets.length > 0
          ? '描述想要生成的画面，输入 @ 或点击上方编号缩略卡插入 @图片1 / @视频1 / @音频1…'
          : '描述你想要生成的画面，将上游图片/视频/音频节点连线至此即可用 @ 引用素材…'
      )}

      {openPopover === 'negative' && (
        <div className="mt-2.5 shrink-0 space-y-2 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#0f172a]">生成时要避免的内容</span>
            <button
              type="button"
              onClick={() => setOpenPopover('none')}
              className="text-[#94a3b8] hover:text-[#0f172a]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            value={d.negativePrompt || ''}
            onChange={(e) => onUpdate(node.id, { negativePrompt: e.target.value })}
            placeholder="例如　多余的人物、画面中的文字"
            className="w-full rounded-lg border border-[#e2e6ee] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#2563eb]"
          />
          {d.sharedPrompt && (
            <details>
              <summary className="text-xs cursor-pointer">查看一并发送的公共提示词</summary>
              <div className="max-h-32 overflow-auto whitespace-pre-wrap text-xs p-2">{d.sharedPrompt}</div>
            </details>
          )}
        </div>
      )}

      {/* 第 5 排底栏 */}
      <div className="mt-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="relative flex flex-wrap items-center gap-1.5">
          {/* 模型选择下拉 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((v) => (v === 'model' ? 'none' : 'model'))}
              className="inline-flex items-center gap-1 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1.5 text-[11px] font-semibold text-[#0f172a] transition hover:border-[#cbd5e1] hover:bg-white"
            >
              <span className="max-w-[126px] truncate">{modelVal}</span>
              <ChevronDown className="h-3 w-3 text-[#94a3b8]" />
            </button>

            {openPopover === 'model' && (
              <MediaModelMenu
                selected={d.modelId}
                video={isVideo}
                choose={(modelId) => {
                  onUpdate(node.id, { modelId });
                  setOpenPopover('none');
                }}
                close={() => setOpenPopover('none')}
              />
            )}
          </div>

          {/* 视频模式选择下拉 */}
          {isVideo && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenPopover((v) => (v === 'mode' ? 'none' : 'mode'))}
                className="inline-flex items-center gap-1 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1.5 text-[11px] font-medium text-[#1e293b] transition hover:border-[#cbd5e1] hover:bg-white"
              >
                <span>{videoModeLabel}</span>
                <ChevronDown className="h-3 w-3 text-[#94a3b8]" />
              </button>

              {openPopover === 'mode' && (
                <div className="absolute bottom-10 left-0 z-40 w-52 rounded-2xl border border-[#e2e6ee] bg-white p-1.5 shadow-[0_18px_46px_-6px_rgba(15,23,42,0.18)]">
                  <div className="px-2 py-1 text-[10px] font-semibold text-[#94a3b8]">视频生成模式</div>
                  {LIBTV_VIDEO_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => {
                        onUpdate(node.id, { videoMode: m.value });
                        setOpenPopover('none');
                      }}
                      className={`block w-full rounded-xl px-2.5 py-2 text-left text-xs transition ${
                        videoModeVal === m.value
                          ? 'bg-[#111827] font-medium text-white'
                          : 'text-[#1e293b] hover:bg-[#f1f5f9]'
                      }`}
                    >
                      <div>{m.label}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 参数整合胶囊 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenPopover((v) => (v === 'params' ? 'none' : 'params'))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1.5 text-[11px] tabular-nums text-[#1e293b] transition hover:border-[#cbd5e1] hover:bg-white"
            >
              <span className="font-semibold">{ratioVal}</span>
              <span className="text-[#cbd5e1]">|</span>
              <span>
                {isVideo
                  ? clarityVal
                  : clarityVal === '4K'
                    ? '高质量'
                    : clarityVal === '2K'
                      ? '中质量'
                      : '低质量'}
              </span>
              {isVideo && (
                <>
                  <span className="text-[#cbd5e1]">|</span>
                  <span title={'分镜计划 ' + inCut + ' 秒，生成 ' + durationVal + ' 秒'}>
                    {durationVal === inCut
                      ? durationVal + 's'
                      : '生成 ' + durationVal + 's / 剪 ' + inCut + 's'}
                  </span>
                </>
              )}
              <span className="text-[#cbd5e1]">|</span>
              <span>
                {countVal}
                {isVideo ? '个' : '张'}
              </span>
              {isVideo && (
                <>
                  <span className="text-[#cbd5e1]">|</span>
                  {genAudioVal ? (
                    <Volume2 className="h-3 w-3 text-[#2563eb]" />
                  ) : (
                    <VolumeX className="h-3 w-3 text-[#94a3b8]" />
                  )}
                </>
              )}
              <ChevronDown className="h-3 w-3 text-[#94a3b8]" />
            </button>

            {openPopover === 'params' && (
              <div className="absolute bottom-10 left-0 z-40 w-[332px] space-y-3 rounded-2xl border border-[#e2e6ee] bg-white p-4 shadow-[0_18px_46px_-6px_rgba(15,23,42,0.18)]">
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[#0f172a]">比例</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {(isVideo ? RATIO_GRID : ['16:9', '9:16', '1:1']).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() =>
                          onUpdate(node.id, {
                            aspectRatio: r,
                            ...(isVideo ? { resolutionLabel: undefined } : {}),
                          })
                        }
                        className={`rounded-xl border py-2 text-[11px] font-medium transition ${
                          ratioVal === r
                            ? 'border-[#111827] bg-[#111827] text-white'
                            : 'border-[#e2e6ee] bg-[#f8fafc] text-[#334155] hover:bg-white'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[#0f172a]">
                    {isVideo ? '清晰度' : '图像质量'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(isVideo ? (['480P', '720P', '1080P'] as const) : (['1080P', '2K', '4K'] as const)).map(
                      (c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => onUpdate(node.id, { clarity: c })}
                          className={`rounded-xl border py-1.5 text-xs font-medium transition ${
                            clarityVal === c
                              ? 'border-[#111827] bg-[#111827] text-white'
                              : 'border-[#e2e6ee] bg-[#f8fafc] text-[#334155] hover:bg-white'
                          }`}
                        >
                          {isVideo ? c : c === '4K' ? '高' : c === '2K' ? '中' : '低'}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {isVideo && (
                  <>
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#0f172a]">生成时长</span>
                        <span className="font-mono font-semibold tabular-nums text-[#2563eb]">
                          {durationVal}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={plannedShot ? Math.min(30, durationMin) : 4}
                        max={30}
                        step={1}
                        value={durationVal}
                        onChange={(e) =>
                          onUpdate(
                            node.id,
                            plannedShot
                              ? { generationSec: Number(e.target.value) }
                              : { durationSec: Number(e.target.value) }
                          )
                        }
                        className="w-full cursor-pointer accent-[#2563eb]"
                      />
                      {plannedShot && (
                        <div className="mt-1 text-[11px] leading-4 text-slate-500">
                          分镜 {inCut} 秒 ·{' '}
                          {durationMin > 30
                            ? '请先拆成短镜头'
                            : '最少生成 ' + durationMin + ' 秒，时间线保留原长'}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="mb-1.5 text-xs font-semibold text-[#0f172a]">生成音频</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => onUpdate(node.id, { generateAudio: true })}
                          className={`rounded-xl border py-1.5 text-xs font-medium transition ${
                            genAudioVal
                              ? 'border-[#111827] bg-[#111827] text-white'
                              : 'border-[#e2e6ee] bg-[#f8fafc] text-[#334155]'
                          }`}
                        >
                          开启
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdate(node.id, { generateAudio: false })}
                          className={`rounded-xl border py-1.5 text-xs font-medium transition ${
                            !genAudioVal
                              ? 'border-[#111827] bg-[#111827] text-white'
                              : 'border-[#e2e6ee] bg-[#f8fafc] text-[#334155]'
                          }`}
                        >
                          关闭
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-[#0f172a]">生成数量</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[1, 2, 4].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => onUpdate(node.id, { generateCount: num })}
                        className={`rounded-xl border py-1.5 text-xs font-medium tabular-nums transition ${
                          countVal === num
                            ? 'border-[#111827] bg-[#111827] text-white'
                            : 'border-[#e2e6ee] bg-[#f8fafc] text-[#334155]'
                        }`}
                      >
                        {num} {isVideo ? '个' : '张'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleOptimizePrompt}
            disabled={editingPrompt}
            title="用写作模型优化提示词，采用前可预览"
            className="rounded-xl p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleTranslateToggle}
            disabled={editingPrompt}
            title="用写作模型翻译成英文，采用前可预览"
            className="rounded-xl p-1.5 text-[#64748b] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <Languages className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setOpenPopover((v) => (v === 'negative' ? 'none' : 'negative'))}
            title="调整负向提示词，查看公共提示词"
            className={`rounded-xl p-1.5 transition ${
              openPopover === 'negative'
                ? 'bg-[#111827] text-white'
                : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={isRunning || editingPrompt}
            onClick={() => onGenerate(node.id)}
            className="ml-1 inline-flex h-8 items-center gap-1.5 rounded-full bg-[#111827] px-4 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(15,23,42,0.18)] transition hover:bg-[#1e293b] disabled:opacity-45"
          >
            {isRunning || editingPrompt ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <>
                <Zap className="h-3.5 w-3.5 fill-current" />
                <span>
                  {isVideo
                    ? '生成视频'
                    : d.kind === 'image_gen' || d.kind === 'asset'
                      ? '生成图片'
                      : '生成文案'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleUploadFiles}
      />

      {expandedBox ? renderResizableExpandedModal(mediaPanelCard) : mediaPanelCard}

      {/* 五大视觉渐变卡片选择弹窗 */}
      {visualPicker === 'style' &&
        renderVisualPickerModal('选择画面风格', STYLE_PRESET_CARDS, d.stylePreset, (v) =>
          onUpdate(node.id, { stylePreset: v })
        )}
      {visualPicker === 'color' &&
        renderVisualPickerModal('选择画面配色', COLOR_PRESET_CARDS, d.colorPreset, (v) =>
          onUpdate(node.id, { colorPreset: v })
        )}
      {visualPicker === 'composition' &&
        renderVisualPickerModal('选择画面构图', COMPOSITION_PRESET_CARDS, d.compositionPreset, (v) =>
          onUpdate(node.id, { compositionPreset: v })
        )}
      {visualPicker === 'rhythm' &&
        renderVisualPickerModal('选择镜头节奏', RHYTHM_PRESET_CARDS, d.rhythmPreset, (v) =>
          onUpdate(node.id, { rhythmPreset: v })
        )}
      {visualPicker === 'camera' &&
        renderVisualPickerModal('选择相机运镜', MOVE_PRESET_CARDS, d.movePreset, (v) =>
          onUpdate(node.id, { movePreset: v })
        )}
    </>
  );
};
