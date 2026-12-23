import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import {
  LIBTV_PLAZA_CHARACTERS,
  STYLE_PRESET_CARDS,
  COMPOSITION_PRESET_CARDS,
  MOVE_PRESET_CARDS,
  RHYTHM_PRESET_CARDS,
  COLOR_PRESET_CARDS,
} from '@shared/zhiying-canvas-utils';
import { useStudioStore } from '@renderer/store/useStudioStore';
import './visual-sample.css';

const cast = new URL('../assets/cast.png', import.meta.url).href;
const styles = new URL('../assets/looks.png', import.meta.url).href;
const framing = new URL('../assets/framing.png', import.meta.url).href;

function position(k: number, src: string): React.CSSProperties {
  return {
    backgroundImage: 'url("' + src + '")',
    backgroundPosition: (k % 3) * 50 + '% ' + Math.floor(k / 3) * 100 + '%',
  };
}
const tones = [
  'none',
  'sepia(.38) saturate(1.38) hue-rotate(-16deg) brightness(1.21)',
  'hue-rotate(193deg) saturate(.8)',
  'saturate(2.12) contrast(1.2)',
  'saturate(.3) contrast(.86)',
  'grayscale(1) contrast(1.3)',
];
const colors = [
  ['#152f52', '#346d8b', '#e73f31', '#f9b94e', '#ffe9ad'],
  ['#5e2013', '#bb4624', '#f58e49', '#ffc464', '#fff4b9'],
  ['#062444', '#07559a', '#009cbb', '#60dbe1', '#b5e6ec'],
  ['#100553', '#0034bf', '#26e8f1', '#f52468', '#fdda3f'],
  ['#3d434a', '#5c7377', '#989996', '#b0a197', '#d1cec4'],
  ['#101114', '#34373b', '#68696c', '#b9babc', '#eeeeee'],
];
const motion = [
  'M25 41H115 M80 14V68',
  'M35 41H66L56 31 M66 41L56 51 M125 41H94L104 31 M94 41L104 51',
  'M66 41H35L45 31 M35 41L45 51 M94 41H125L115 31 M125 41L115 51',
  'M29 42Q80 14 131 42L116 46 M131 42L121 29',
  'M26 46Q54 40 70 27T131 32L117 38 M131 32L124 18',
  'M46 53C14 46 29 22 80 22S146 46 110 53Q95 58 78 58L87 52 M78 58L89 64',
  'M52 24H39V37 M108 24H121V37 M52 58H39V45 M108 58H121V45 M71 41H89 M80 32V50',
];
const beats = [
  [20, 27, 28, 22, 18],
  [54, 33, 28],
  [39, 29, 19, 13, 8, 7],
  [9, 11, 6, 13, 6, 9, 26, 6, 19, 10],
  [13, 16, 25, 36, 25],
  [115],
];
const sets = {
  style: STYLE_PRESET_CARDS,
  color: COLOR_PRESET_CARDS,
  composition: COMPOSITION_PRESET_CARDS,
  rhythm: RHYTHM_PRESET_CARDS,
  camera: MOVE_PRESET_CARDS,
};
export function VisualSample({ kind, value }: { kind: keyof typeof sets; value: string }) {
  const idx = Math.max(
    0,
    sets[kind].findIndex((v) => v.value === value)
  );
  if (kind === 'camera' || kind === 'rhythm') {
    let x = 15;
    return (
      <div className="zv-tile zv-diagram" aria-hidden>
        <svg viewBox="0 0 160 82">
          <rect x="12" y="10" width="136" height="62" rx="7" fill="#ffffff04" stroke="#e4eef330" />
          {kind === 'camera' ? (
            <>
              <g stroke="#c1ddf47a" fill="none" strokeWidth="1.3">
                <rect x="46" y="20" width="68" height="42" rx="4" strokeDasharray="3 4" />
                <circle cx="80" cy="41" r="13" />
              </g>
              <path
                stroke="#ffbc92"
                strokeWidth="2.3"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                d={motion[idx]}
              />
            </>
          ) : (
            <>
              <path d="M18 58H142" stroke="#c2d6ff50" strokeWidth="1.3" />
              {beats[idx].map((num, i) => {
                const start = x + 6;
                x += num;
                return (
                  <rect
                    key={i}
                    x={start}
                    y="27"
                    width={num - 2}
                    height="24"
                    rx="2"
                    fill={['#ffa27c', '#e0d3ff', '#91cdd2'][i % 3]}
                    opacity={0.92}
                  />
                );
              })}
            </>
          )}
        </svg>
      </div>
    );
  }
  return (
    <div className="zv-tile" aria-hidden>
      <div
        style={{
          ...position(kind === 'color' ? 0 : idx, kind === 'composition' ? framing : styles),
          filter: kind === 'color' ? tones[idx] : undefined,
        }}
      />
      {kind === 'color' && (
        <div className="zv-palette">
          {colors[idx].map((t) => (
            <i key={t} style={{ backgroundColor: t }} />
          ))}
        </div>
      )}
    </div>
  );
}

// A user can attach one panel from the built-in sprite sheet as a local reference.
// No provider is contacted when a cast card is selected.
async function castReference(index: number) {
  const img = new Image();
  img.src = cast;
  await img.decode();
  const w = Math.floor(img.naturalWidth / 3),
    h = Math.floor(img.naturalHeight / 2);
  const c = document.createElement('canvas');
  c.width = w - 4;
  c.height = h - 4;
  const ctx = c.getContext('2d');
  if (!ctx) throw Error('请重试或关闭「带参考图」。');
  ctx.drawImage(
    img,
    w * (index % 3) + 2,
    h * Math.floor(index / 3) + 2,
    c.width,
    c.height,
    0,
    0,
    c.width,
    c.height
  );
  return c.toDataURL('image/png');
}
export function CastingRack({ add }: { add: (kind: 'asset', extra: Record<string, unknown>) => void }) {
  const [reference, attach] = useState(true);
  const [busy, pending] = useState<number>();
  const [error, show] = useState('');
  const mounted = useRef(false);
  const locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function choose(index: number) {
    if (locked.current) return;
    locked.current = true;
    pending(index);
    show('');
    const project = useStudioStore.getState().activeProjectName;
    try {
      const role = LIBTV_PLAZA_CHARACTERS[index];
      const refs = reference ? [await castReference(index)] : undefined;
      if (!mounted.current || project !== useStudioStore.getState().activeProjectName) return;
      add('asset', {
        title: role.name,
        prompt:
          role.name +
          '，' +
          role.desc +
          '。' +
          (reference ? '沿用定妆参考的脸型、发色与衣着。' : '') +
          '保持正面、侧面和背面的角色设定一致。',
        threeViewLock: true,
        aspectRatio: '3:4',
        refImages: refs,
      });
    } catch {
      show('无法读取定妆参考，可关闭「带参考图」后再试。');
    } finally {
      locked.current = false;
      if (mounted.current) pending(undefined);
    }
  }
  return (
    <div className="zv-roles">
      <div className="zv-toolbar">
        <button
          disabled={busy !== undefined}
          onClick={() =>
            add('asset', {
              title: '自定义角色三视图',
              prompt: '角色设定三视图（正面、侧面、背面），保持服装和五官一致。',
              threeViewLock: true,
              aspectRatio: '3:4',
            })
          }
        >
          <Plus size={14} />
          自建角色
        </button>
        <label>
          <input type="checkbox" checked={reference} onChange={(e) => attach(e.target.checked)} />
          <span>
            <Check size={12} />
          </span>
          带参考图
        </label>
      </div>
      <p>点击添加角色节点{reference ? '，并将下图用作定妆参考。' : '，只使用文字设定。'}</p>
      {error && <p role="alert">{error}</p>}
      <div className="zv-cast">
        {LIBTV_PLAZA_CHARACTERS.map((role, i) => (
          <button
            key={role.id}
            type="button"
            disabled={busy !== undefined}
            title={role.desc}
            onClick={() => void choose(i)}
          >
            <span className="zv-inset">
              <span className="zv-face" style={position(i, cast)} />
              <span className="zv-add">
                {busy === i ? <Loader2 className="animate-spin" size={15} /> : <Plus size={15} />}
              </span>
            </span>
            <strong>{role.name}</strong>
            <small>{role.desc.split(' · ')[0]}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
