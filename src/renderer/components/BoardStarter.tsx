import React from 'react';
import {
  ArrowRight,
  AudioLines,
  Image as Picture,
  FilePlus2,
  FolderOpen,
  GitFork,
  Layers3,
  PencilLine,
  Type,
  Video,
} from 'lucide-react';
import { illustrations } from './StudioLaunch';
import { launchStudio } from './StudioRail';
import type { CanvasNodeKind } from '@shared/canvas-types';
type Props = {
  auto: boolean;
  hasProject: boolean;
  docs: number;
  sync: () => void;
  write: () => void;
  manual: () => void;
  load: () => void;
  add: (kind: CanvasNodeKind) => void;
  pick: () => void;
};
const starts = [
  ['text', '文字', Type],
  ['image_gen', '图片', Picture],
  ['video_gen', '视频', Video],
  ['audio_voice', '声音', AudioLines],
] as const;
export function BoardStarter({ auto, hasProject, docs, write, sync, manual, add, pick, load }: Props) {
  return (
    <div className="zc-empty" data-no-pane-menu>
      <div className="zc-first">
        <div className="zc-cards" aria-hidden>
          {[illustrations.crane, illustrations.bird, illustrations.lantern].map((art, i) => (
            <div key={art}>
              <img src={art} alt="" />
              <i />
              <i />
            </div>
          ))}
        </div>
        <h2>
          {!hasProject
            ? '开始一张新画布'
            : auto
              ? docs
                ? '把剧本带到画布上'
                : '从故事开始'
              : '第一步，放点素材进来'}
        </h2>
        <p>
          {!hasProject
            ? '把灵感、画面与声音放在一起，也可以直接打开已有项目。'
            : auto
              ? docs
                ? '从现有文档里提取剧本、图片和镜头，按顺序排好。'
                : '在工作台写下故事，再把分镜同步到这里。'
              : '拖入图片、视频或音频，也可以双击空白处添加节点。'}
        </p>
        <div className="zc-starts">
          {!hasProject ? (
            <>
              <button className="zs-ink" onClick={() => launchStudio('canvas')}>
                <FilePlus2 size={16} />
                新建画布项目
              </button>
              <button className="zs-neutral" onClick={() => launchStudio('import')}>
                <FolderOpen size={16} />
                导入项目
              </button>
            </>
          ) : auto ? (
            <>
              <button className="zs-ink" onClick={docs ? sync : write}>
                {docs ? <Layers3 size={16} /> : <PencilLine size={16} />}
                {docs ? '同步本集文档' : '去写剧本'}
              </button>
              <button className="zs-neutral" onClick={manual}>
                打开自由画布
                <ArrowRight size={14} />
              </button>
            </>
          ) : (
            <>
              <button className="zs-ink zc-add-local" onClick={pick}>
                <FolderOpen size={16} />
                导入素材
              </button>
              {starts.map(([kind, label, Icon]) => (
                <button
                  key={kind}
                  className="zc-single"
                  onClick={() => add(kind)}
                  title={'添加' + label + '节点'}
                >
                  <Icon size={16} />
                  {label}
                </button>
              ))}
            </>
          )}
        </div>
        {hasProject && !auto && (
          <button className="zc-learn" onClick={load}>
            <GitFork size={14} />
            试一试示例工作流
            <ArrowRight size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
