import { CastingRack, VisualSample } from './VisualSample';
import React, { useMemo, useState } from 'react';
import {
  Search,
  X,
  Plus,
  FileText,
  Image as ImageIcon,
  Video,
  Clapperboard,
  Film,
  AudioLines,
  Upload,
  FolderSync,
  BookOpen,
  Play,
  BookmarkPlus,
  CheckCircle2,
  ChevronRight,
  Trash2,
} from 'lucide-react';
import type { CanvasFlowNode, CanvasNodeKind, CanvasTemplate } from '@shared/canvas-types';
import { NODE_KIND_META } from '@renderer/components/StudioCanvasNode';
import {
  COLOR_PRESET_CARDS,
  COMPOSITION_PRESET_CARDS,
  LIBTV_ALL_FUNCTIONS,
  RHYTHM_PRESET_CARDS,
  STYLE_PRESET_CARDS,
  type PresetTutorial,
} from '@shared/zhiying-canvas-utils';

export type LeftRailTab = 'none' | 'nodes' | 'plaza' | 'assets' | 'add' | 'functions';

interface LibtvLeftDrawersProps {
  activeTab: LeftRailTab;
  plazaInitialTab: 'character' | 'style' | 'color' | 'composition' | 'rhythm';
  nodes: CanvasFlowNode[];
  selectedNodeId: string | null;
  templates: CanvasTemplate[];
  tutorials: PresetTutorial[];
  onClose: () => void;
  onFocusNode: (nodeId: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onAddNode: (kind: CanvasNodeKind, extra?: Record<string, unknown>) => void;
  onOpenDirector: () => void;
  onUploadMedia: () => void;
  onSyncProjectDocs: () => void;
  onApplyStyleParam: (
    field: 'stylePreset' | 'colorPreset' | 'compositionPreset' | 'rhythmPreset',
    val: string
  ) => void;
  onStartTutorial: (tut: PresetTutorial) => void;
  onLoadExample: () => void;
  onApplyTemplate: (tpl: CanvasTemplate) => void;
  onSaveTemplate: () => void;
  onTriggerFunction: (action: string, label: string) => void;
}

/**
 * 画布左侧功能抽屉
 */
export const LibtvLeftDrawers: React.FC<LibtvLeftDrawersProps> = ({
  activeTab,
  plazaInitialTab,
  nodes,
  selectedNodeId,
  templates,
  tutorials,
  onClose,
  onFocusNode,
  onDeleteNode,
  onAddNode,
  onOpenDirector,
  onUploadMedia,
  onSyncProjectDocs,
  onApplyStyleParam,
  onStartTutorial,
  onLoadExample,
  onApplyTemplate,
  onSaveTemplate,
  onTriggerFunction,
}) => {
  const [search, setSearch] = useState('');
  const [plazaTab, setPlazaTab] = useState<typeof plazaInitialTab>(plazaInitialTab);
  const [assetTab, setAssetTab] = useState<'history' | 'saved' | 'uploaded'>('history');
  const [hoveredAssetId, setHoveredAssetId] = useState<string | null>(null);

  React.useEffect(() => {
    setPlazaTab(plazaInitialTab);
  }, [plazaInitialTab]);

  // 切换抽屉页签时清空旧搜索词，避免节点列表与全部功能串词
  React.useEffect(() => {
    setSearch('');
  }, [activeTab]);

  const [resultIndex, setResultIndex] = useState(0);
  React.useEffect(() => {
    setResultIndex(0);
  }, [search, activeTab]);
  const filteredNodes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter(
      (n) => (n.data.title || '').toLowerCase().includes(q) || (n.data.prompt || '').toLowerCase().includes(q)
    );
  }, [nodes, search]);

  const currentResult = Math.max(0, Math.min(filteredNodes.length - 1, resultIndex));
  function navigateResults(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
    const n = filteredNodes.length;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (!n) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onFocusNode(filteredNodes[currentResult].id);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    const to = (currentResult + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    setResultIndex(to);
    document.getElementById('zs-result-' + to)?.scrollIntoView({ block: 'nearest' });
  }

  const mediaAssets = useMemo(
    () =>
      nodes
        .filter((n) => {
          const isMedia = Boolean(
            n.data.previewImageUrl ||
            n.data.previewVideoUrl ||
            n.data.kind === 'audio_voice' ||
            n.data.kind === 'video_gen'
          );
          if (!isMedia) return false;
          if (assetTab === 'uploaded') {
            return Boolean(n.data.isImportedMedia || n.data.kind === 'media');
          }
          if (assetTab === 'saved') {
            return Boolean(n.data.kind === 'asset' || n.data.threeViewLock || n.data.status === 'done');
          }
          return true;
        })
        .map((n) => ({
          id: n.id,
          kind: n.data.kind,
          title: n.data.title,
          url: n.data.previewImageUrl || n.data.refImages?.[0],
          durationSec: n.data.durationSec,
          duration: n.data.durationSec
            ? Number(n.data.durationSec).toLocaleString('en-US', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 3,
                useGrouping: false,
              }) + 's'
            : n.data.audioDuration,
          date: n.data.lastRunAt?.slice(0, 10) || '',
        })),
    [assetTab, nodes]
  );

  const filteredFunctions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return LIBTV_ALL_FUNCTIONS;
    return LIBTV_ALL_FUNCTIONS.filter(
      (f) => f.label.toLowerCase().includes(q) || f.desc.toLowerCase().includes(q)
    );
  }, [search]);

  if (activeTab === 'none') return null;
  const target = nodes.find(
    (n) =>
      n.id === selectedNodeId &&
      !n.data.isImportedMedia &&
      ['image_gen', 'asset', 'video_gen'].includes(n.data.kind)
  );
  const applying = plazaTab === 'rhythm' && target?.data.kind !== 'video_gen' ? undefined : target;
  const applyField =
    plazaTab === 'style'
      ? 'stylePreset'
      : plazaTab === 'color'
        ? 'colorPreset'
        : plazaTab === 'composition'
          ? 'compositionPreset'
          : 'rhythmPreset';

  return (
    <div
      data-drawer={activeTab}
      className="zc-drawer absolute bottom-4 left-[76px] top-3 z-30 flex w-[304px] flex-col overflow-hidden rounded-2xl border border-[#e2e6ee] bg-white/96 shadow-[0_1px_2px_rgba(15,23,42,0.05),0_16px_40px_-6px_rgba(15,23,42,0.12)] backdrop-blur-md"
    >
      {/* 1. 节点列表 */}
      {activeTab === 'nodes' && (
        <>
          <div className="flex items-center justify-between border-b border-[#eef2f6] px-4 py-3">
            <span className="text-[13px] font-semibold tracking-tight text-[#0f172a]">
              节点列表{' '}
              <span aria-live="polite" className="font-mono text-xs font-normal text-[#94a3b8]">
                {search.trim() ? filteredNodes.length + ' / ' + nodes.length : nodes.length}
              </span>
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="border-b border-[#eef2f6] px-3 py-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1.5 transition focus-within:border-[#2563eb] focus-within:bg-white">
              <Search className="h-3.5 w-3.5 text-[#94a3b8]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                autoFocus
                data-node-filter
                aria-label="按标题或提示词搜索"
                aria-controls="zs-results"
                role="combobox"
                aria-expanded="true"
                autoComplete="off"
                onKeyDown={navigateResults}
                aria-activedescendant={filteredNodes.length ? 'zs-result-' + currentResult : undefined}
                placeholder="搜索标题或提示词"
                className="w-full bg-transparent text-xs text-[#0f172a] placeholder-[#94a3b8] outline-none"
              />
            </div>
          </div>
          <div
            id="zs-results"
            role="listbox"
            aria-label="画布节点"
            className="flex-1 space-y-1 overflow-y-auto p-2"
          >
            {filteredNodes.length === 0 ? (
              <p className="py-12 text-center text-xs text-[#94a3b8]">
                {search.trim() ? '没有匹配的节点' : '画布暂无节点'}
              </p>
            ) : (
              filteredNodes.map((n, i) => {
                const m = NODE_KIND_META[n.data.kind] ?? NODE_KIND_META.image_gen;
                const Icon = m.icon;
                const thumb = n.data.previewImageUrl || n.data.refImages?.[0];
                const active = selectedNodeId === n.id;
                return (
                  <div
                    key={n.id}
                    id={'zs-result-' + i}
                    role="option"
                    aria-selected={i === currentResult}
                    data-cursor={i === currentResult}
                    title={n.data.title || m.label}
                    onClick={() => onFocusNode(n.id)}
                    className={`group flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                      active
                        ? 'bg-blue-50/85 text-[#1d4ed8] ring-1 ring-blue-200/70'
                        : 'text-[#334155] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                    }`}
                  >
                    {thumb ? (
                      <img
                        src={thumb}
                        alt=""
                        className="h-7 w-7 shrink-0 rounded-lg border border-[#e2e6ee] object-cover"
                      />
                    ) : (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#e2e6ee] bg-[#f8fafc] text-[#64748b]">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">
                      {n.data.title || m.label}
                    </span>
                    {n.data.status === 'done' && (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500 group-hover:hidden" />
                    )}
                    <button
                      type="button"
                      title="删除节点"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNode(n.id);
                      }}
                      className="hidden shrink-0 rounded-lg p-1 text-[#94a3b8] transition hover:bg-rose-50 hover:text-rose-600 group-hover:block"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
          {!!nodes.length && (
            <div className="zs-result-foot">
              <span>
                <kbd>↑</kbd>
                <kbd>↓</kbd>选择
              </span>
              <span>
                <kbd>Enter</kbd>定位
              </span>
              <span>
                <kbd>Esc</kbd>关闭
              </span>
            </div>
          )}
        </>
      )}

      {/* 2. 素材广场 */}
      {activeTab === 'plaza' && (
        <>
          <div className="flex items-center justify-between border-b border-[#eef2f6] px-4 py-3">
            <span className="text-[13px] font-semibold tracking-tight text-[#0f172a]">素材广场</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="zv-tabs flex items-center gap-1 border-b border-[#eef2f6] px-3 py-2 text-xs">
            {(
              [
                ['character', '角色'],
                ['style', '风格'],
                ['color', '配色'],
                ['composition', '构图'],
                ['rhythm', '节奏'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={plazaTab === k}
                onClick={() => setPlazaTab(k)}
                className={`rounded-lg px-2 py-1 font-medium transition ${
                  plazaTab === k
                    ? 'bg-[#111827] text-white shadow-xs'
                    : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {plazaTab === 'character' && <CastingRack add={onAddNode} />}
            {plazaTab !== 'character' && (
              <div className="zv-options grid grid-cols-2 gap-2.5">
                <p className="zv-instruction">
                  {applying
                    ? '应用到「' + applying.data.title + '」'
                    : '选择后新建' + (plazaTab === 'rhythm' ? '视频' : '图片') + '节点'}
                </p>
                {(plazaTab === 'style'
                  ? STYLE_PRESET_CARDS
                  : plazaTab === 'color'
                    ? COLOR_PRESET_CARDS
                    : plazaTab === 'composition'
                      ? COMPOSITION_PRESET_CARDS
                      : RHYTHM_PRESET_CARDS
                ).map((item) => (
                  <button
                    key={item.value}
                    aria-pressed={!!applying && (applying.data[applyField] || '不限') === item.value}
                    title={item.desc}
                    type="button"
                    onClick={() =>
                      onApplyStyleParam(
                        plazaTab === 'style'
                          ? 'stylePreset'
                          : plazaTab === 'color'
                            ? 'colorPreset'
                            : plazaTab === 'composition'
                              ? 'compositionPreset'
                              : 'rhythmPreset',
                        item.value
                      )
                    }
                    className="overflow-hidden rounded-2xl border border-[#e2e6ee] bg-white text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-[#2563eb] hover:shadow-md"
                  >
                    <VisualSample kind={plazaTab} value={item.value} />
                    <div className="p-2.5">
                      <div className="text-xs font-semibold text-[#0f172a]">{item.label}</div>
                      <div className="truncate text-[10px] text-[#94a3b8]">{item.desc}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* 3. 资产库 */}
      {activeTab === 'assets' && (
        <>
          <div className="flex items-center justify-between border-b border-[#eef2f6] px-4 py-3">
            <span className="text-[13px] font-semibold tracking-tight text-[#0f172a]">资产库</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center justify-between border-b border-[#eef2f6] px-3 py-2 text-xs">
            <div className="flex gap-1">
              {(
                [
                  ['history', '生成历史'],
                  ['saved', '我保存的'],
                  ['uploaded', '我上传的'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAssetTab(k)}
                  className={`rounded-lg px-2 py-1 font-medium transition ${
                    assetTab === k
                      ? 'bg-[#111827] text-white shadow-xs'
                      : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 border-b border-[#eef2f6] bg-[#f8fafc] px-3 py-2">
            <button
              type="button"
              onClick={onUploadMedia}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-[#e2e6ee] bg-white py-1.5 text-[11px] font-medium text-[#0f172a] shadow-2xs transition hover:bg-[#f1f5f9]"
            >
              <Upload className="h-3.5 w-3.5" />
              上传素材
            </button>
            <button
              type="button"
              onClick={onSyncProjectDocs}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-blue-200 bg-blue-50/70 py-1.5 text-[11px] font-medium text-[#2563eb] transition hover:bg-blue-100/80"
            >
              <FolderSync className="h-3.5 w-3.5" />
              同步项目图
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {mediaAssets.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#94a3b8]">
                暂无资产，点上方「上传素材」或「同步项目图」加载
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {mediaAssets.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    draggable
                    onDragStart={(ev) => {
                      ev.dataTransfer.setData(
                        'application/x-zy-asset',
                        JSON.stringify({
                          kind: a.kind,
                          title: a.title,
                          url: a.url,
                          durationSec: a.durationSec,
                        })
                      );
                      ev.dataTransfer.effectAllowed = 'copy';
                    }}
                    title="点击聚焦节点 · 按住可拖入画布创建独立副本"
                    onMouseEnter={() => setHoveredAssetId(a.id)}
                    onMouseLeave={() => setHoveredAssetId(null)}
                    onClick={() => onFocusNode(a.id)}
                    className="group relative aspect-square overflow-hidden rounded-xl border border-[#e2e6ee] bg-[#f8fafc] text-left transition hover:border-[#2563eb]"
                  >
                    {a.url ? (
                      <img
                        src={a.url}
                        alt={a.title}
                        className={`h-full w-full object-cover transition duration-500 ${
                          hoveredAssetId === a.id ? 'scale-105' : ''
                        }`}
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#94a3b8]">
                        {a.kind === 'video_gen' ? (
                          <Film className="h-7 w-7" />
                        ) : (
                          <AudioLines className="h-7 w-7" />
                        )}
                      </div>
                    )}
                    {a.duration && (
                      <span className="absolute bottom-1.5 left-1.5 rounded-md bg-slate-950/65 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-white backdrop-blur-xs">
                        {a.duration}
                      </span>
                    )}
                    {hoveredAssetId === a.id && (
                      <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-slate-950/65 px-1.5 py-0.5 text-[9px] text-white backdrop-blur-xs">
                        拖入画布
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* 4. 添加节点 */}
      {activeTab === 'add' && (
        <>
          <div className="flex items-center justify-between border-b border-[#eef2f6] px-4 py-3">
            <span className="text-[13px] font-semibold tracking-tight text-[#0f172a]">添加节点</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-3">
            {(
              [
                { kind: 'text' as const, label: '文本', icon: FileText },
                { kind: 'script' as const, label: '脚本', icon: BookOpen },
                { kind: 'image_gen' as const, label: '图片', icon: ImageIcon },
                { kind: 'video_gen' as const, label: '视频', icon: Video },
                { kind: 'director_3d' as const, label: '导演台', badge: 'NEW', icon: Clapperboard },
                { kind: 'editor' as const, label: '剪辑器', icon: Film },
                { kind: 'audio_voice' as const, label: '音频', icon: AudioLines },
              ] as Array<{
                kind: CanvasNodeKind;
                label: string;
                badge?: string;
                icon: React.FC<{ className?: string }>;
              }>
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => {
                    if (item.kind === 'director_3d') {
                      onAddNode('director_3d');
                      onOpenDirector();
                    } else {
                      onAddNode(item.kind);
                    }
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[#f1f5f9]"
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#e2e6ee] bg-[#f8fafc] text-[#334155]">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-[13px] font-medium text-[#0f172a]">{item.label}</span>
                    {item.badge && (
                      <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-[#2563eb] ring-1 ring-blue-200/70">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <ChevronRight className="h-4 w-4 text-[#cbd5e1]" />
                </button>
              );
            })}

            <div className="mt-3 border-t border-[#eef2f6] pt-3">
              <div className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#94a3b8]">
                扩展 AI 节点
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onAddNode('llm')}
                  className="rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:border-[#2563eb] hover:bg-white hover:text-[#2563eb]"
                >
                  ✦ LLM 扩写
                </button>
                <button
                  type="button"
                  onClick={() => onAddNode('grid_deduce', { gridMode: '2x2' })}
                  className="rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-2 text-xs font-medium text-[#334155] transition hover:border-[#2563eb] hover:bg-white hover:text-[#2563eb]"
                >
                  ⊞ 四/九宫格
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* 5. 全部功能 */}
      {activeTab === 'functions' && (
        <>
          <div className="flex items-center justify-between border-b border-[#eef2f6] px-4 py-3">
            <span className="text-[13px] font-semibold tracking-tight text-[#0f172a]">全部功能</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#94a3b8] transition hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="border-b border-[#eef2f6] px-3 py-2.5">
            <div className="flex items-center gap-2 rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-2.5 py-1.5 transition focus-within:border-[#2563eb] focus-within:bg-white">
              <Search className="h-3.5 w-3.5 text-[#94a3b8]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索高清、去字幕、教程、模板..."
                className="w-full bg-transparent text-xs text-[#0f172a] placeholder-[#94a3b8] outline-none"
              />
            </div>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-3">
            {!search.trim() && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#64748b]">
                  <span>互动预设教程与示例</span>
                  <button type="button" onClick={onLoadExample} className="text-[#2563eb] hover:underline">
                    载入熊猫示例
                  </button>
                </div>
                <div className="space-y-1.5">
                  {tutorials.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onStartTutorial(t)}
                      className="w-full rounded-xl border border-blue-200/70 bg-blue-50/45 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50"
                    >
                      <div className="text-xs font-semibold text-[#0f172a]">{t.name}</div>
                      <div className="mt-0.5 text-[10px] text-[#64748b]">{t.subtitle}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-[#64748b]">视频与画面编辑</div>
              <div className="space-y-1">
                {filteredFunctions.map((fn) => (
                  <button
                    key={fn.id}
                    type="button"
                    onClick={() => onTriggerFunction(fn.action, fn.label)}
                    className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left transition hover:bg-[#f1f5f9]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#0f172a]">{fn.label}</div>
                      <div className="truncate text-[10px] text-[#94a3b8]">{fn.desc}</div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#cbd5e1]" />
                  </button>
                ))}
              </div>
            </div>

            {!search.trim() && (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#64748b]">
                  <span>工作流模板库</span>
                  <button
                    type="button"
                    onClick={onSaveTemplate}
                    className="inline-flex items-center gap-0.5 text-[#0f172a] hover:text-[#2563eb]"
                  >
                    <BookmarkPlus className="h-3 w-3" />
                    存当前画布
                  </button>
                </div>
                <div className="space-y-1.5">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onApplyTemplate(tpl)}
                      className="w-full rounded-xl border border-[#e2e6ee] bg-[#f8fafc] px-3 py-2 text-left transition hover:border-[#2563eb] hover:bg-white"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#0f172a]">{tpl.name}</span>
                        <span className="font-mono text-[10px] tabular-nums text-[#94a3b8]">
                          {tpl.nodes.length} 节点
                        </span>
                      </div>
                      <div className="mt-0.5 line-clamp-1 text-[10px] text-[#64748b]">{tpl.description}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
