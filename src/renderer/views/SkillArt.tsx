import React, { useId } from 'react';
import {
  AudioLines,
  BadgeCheck,
  Clapperboard,
  Columns3,
  Image,
  PenLine,
  ScanSearch,
  Sparkles,
  Video,
} from 'lucide-react';
import type { Art } from './skill-library';

const marks = {
  director: Clapperboard,
  story: PenLine,
  storyboard: Columns3,
  image: Image,
  video: Video,
  sound: AudioLines,
  accept: BadgeCheck,
  viral: ScanSearch,
  custom: Sparkles,
};
export function SkillGlyph({ kind, size = 17 }: { kind: Art; size?: number }) {
  const Icon = marks[kind];
  return <Icon size={size} strokeWidth={1.8} aria-hidden />;
}

const paint: Record<Art, string[]> = {
  director: ['#fff0bd', '#ffae76', '#ff6239', '#a93325', '#462434'],
  story: ['#ffefff', '#dbb7ff', '#a979ed', '#6942b3', '#38236a'],
  storyboard: ['#cfffee', '#71e5ce', '#23bca7', '#057c82', '#16485a'],
  image: ['#fff9b2', '#ffbc7e', '#f77438', '#c14434', '#652635'],
  video: ['#d8faff', '#8ed8ff', '#548bff', '#4044b0', '#2b2f63'],
  sound: ['#ffe6ee', '#ffa7cd', '#eb658e', '#9e3a7a', '#592453'],
  accept: ['#efffc6', '#98ecb3', '#31c69a', '#0a876e', '#134e59'],
  viral: ['#fff2a8', '#ffcd71', '#ff814e', '#c24e3c', '#622b3c'],
  custom: ['#ecf8ff', '#b1c5ff', '#887af9', '#554abb', '#372869'],
};

/** Small editorial stills for the individual crafts. SVG keeps them crisp at desktop zoom. */
export const SkillArt = React.memo(function SkillArt({ kind }: { kind: Art }) {
  const prefix = 'zsart' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const url = (k: string) => 'url(#' + prefix + k + ')';
  const [light, soft, color, shade, depth] = paint[kind];
  const gradient = (key: string, colors: string[], x = 1, y = 1) => (
    <linearGradient id={prefix + key} x1="0" x2={x} y1="0" y2={y}>
      {colors.map((c, i) => (
        <stop key={i} offset={i / (colors.length - 1)} stopColor={c} />
      ))}
    </linearGradient>
  );
  const face = url('face'),
    rim = url('rim'),
    side = url('side'),
    glass = url('glass'),
    ink = url('ink');
  const play = (
    <path d="M-9-13q0-4 4-2l22 13q3 2 0 4L-5 15q-4 2-4-2Z" fill={glass} stroke="white" strokeOpacity=".78" />
  );
  const shine = (x: number, y: number, r: number) => (
    <path
      transform={'translate(' + x + ' ' + y + ') scale(' + r + ')'}
      d="M0-1Q.07-.08 1 0Q.07.1 0 1Q-.07.08-1 0Q-.1-.07 0-1"
      fill={light}
    />
  );
  return (
    <svg
      viewBox="0 0 264 172"
      className="zs-sk-object"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <defs>
        {gradient('face', [soft, color, shade], 0.42, 1)}
        {gradient('rim', [light, '#fff', soft, color], 0.86, 0.45)}
        {gradient('side', [color, shade, depth, shade], 0.2, 1)}
        {gradient('glass', ['white', 'white', light, soft], 1, 0.98)}
        {gradient('ink', ['#48485b', '#232436', '#131320'], 0.6, 1)}
        <radialGradient id={prefix + 'aura'} r=".5">
          <stop stopColor={color} stopOpacity=".32" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
        <filter id={prefix + 'blur'} x="-50%" y="-200%" width="200%" height="500%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <ellipse cx="137" cy="92" rx="126" ry="91" fill={url('aura')} />
      <g stroke={soft} strokeOpacity=".24" strokeWidth=".75">
        <path d="M33 39h206M11 130h233M68 12v150M206 17v141" strokeDasharray="2 5" />
        <circle cx="137" cy="87" r="73" />
        <circle cx="137" cy="87" r="86" strokeDasharray="1 7" strokeWidth="2" />
        <path d="M44 52V39h12m169 78v13h-12M61 130h14m-7-7v14M199 39h14m-7-7v14" strokeWidth="1.3" />
      </g>
      <ellipse cx="141" cy="146" rx="62" ry="6" fill={depth} opacity=".35" filter={url('blur')} />
      <g className="zs-sk-float">
        {kind === 'director' && (
          <g transform="rotate(-8 137 89)">
            <path d="m80 74 11-4h109v51q0 11-13 13l-96 3-11-5Z" fill={side} stroke={color} strokeWidth=".6" />
            <rect x="73" y="73" width="118" height="63" rx="9" fill={face} stroke={soft} strokeWidth="1.1" />
            <path d="M75 85h114v6C116 90 90 116 75 129Z" fill="white" opacity=".11" />
            <path d="M79 87h110v4l-110 4Z" fill={depth} opacity=".32" />
            <rect x="73" y="68" width="119" height="18" rx="3" fill={ink} stroke={soft} />
            {[89, 116, 143, 170].map((x) => (
              <path key={x} d={'M' + x + ' 69h12l-11 16H' + (x - 11) + 'Z'} fill={glass} />
            ))}
            <g className="zs-sk-clap" transform="rotate(-14 79 70)">
              <path d="M77 52h120l7 4v13H83Z" fill={side} />
              <rect x="71" y="49" width="125" height="18" rx="4" fill={ink} stroke={rim} strokeWidth="1.35" />
              {[83, 110, 137, 164].map((x) => (
                <path key={x} d={'M' + x + ' 50h12l11 16H' + (x + 11) + 'Z'} fill={glass} />
              ))}
              <path d="M77 51h112" stroke="white" strokeOpacity=".4" />
            </g>
            <path d="M72 80V57a5 5 0 0 1 9-3l17 25q3 5-3 5H76Z" fill={side} stroke={soft} strokeWidth="1.2" />
            <circle cx="79" cy="61" r="2.7" fill={glass} />
            <circle cx="79" cy="78" r="2" fill={light} />
            <path d="M88 100h18m-18 8h12m53 11h22m-14-7h14" stroke={light} strokeWidth="2" opacity=".68" />
            <g transform="translate(130 110) scale(.8)">{play}</g>
          </g>
        )}
        {kind === 'story' && (
          <g transform="rotate(-10 140 92)">
            <rect
              x="97"
              y="34"
              width="85"
              height="102"
              rx="11"
              fill={side}
              stroke={color}
              transform="rotate(14 139 90)"
            />
            <rect x="85" y="29" width="82" height="107" rx="9" fill={face} stroke={soft} />
            <path d="M99 30h58q9 0 9 9v87q0 8-9 8H99Z" fill={glass} />
            <path
              d="M109 48h34m-34 13h44m-44 9h39m-39 9h44m-44 9h22m-22 22h11"
              stroke={shade}
              opacity=".66"
              strokeWidth="3"
            />
            <g transform="rotate(49 162 89)">
              <path d="M154 48h15v67l-7.5 17-7.5-17Z" fill={face} stroke={soft} />
              <path d="M155 113h13l-6.5 17Z" fill={light} />
              <path d="m159 125 2.5 7 2.5-7" fill={depth} />
              <rect x="153" y="41" width="17" height="18" rx="5" fill={ink} />
              <path d="M154 56h15" stroke={light} strokeWidth="3" />
              <path d="M157 65v41" stroke="white" opacity=".68" strokeWidth="2" />
            </g>
          </g>
        )}
        {(kind === 'image' || kind === 'storyboard' || kind === 'viral') && (
          <g transform="rotate(-8 136 88)">
            <rect
              x="93"
              y="38"
              width="110"
              height="75"
              rx="8"
              transform="rotate(17 139 82)"
              fill={side}
              stroke={soft}
            />
            <rect x="70" y="52" width="126" height="84" rx="9" fill={face} stroke={light} />
            <rect x="78" y="62" width="110" height="63" rx="4" fill={glass} />
            <circle cx="154" cy="79" r="9" fill={color} />
            <path d="m78 109 24-19 10 6 16-20 27 30 12-11 21 16v12H78Z" fill={soft} />
            <path d="m78 119 24-23 22 16 15-12 10 6 10-9 29 22v5H78Z" fill={shade} />
            {kind === 'storyboard' && (
              <>
                {[68, 128].map((y) =>
                  Array.from({ length: 12 }, (_, i) => (
                    <rect
                      key={y + '-' + i}
                      x={79 + i * 9.4}
                      y={y === 68 ? 55 : y}
                      width="6"
                      height="4"
                      rx="1"
                      fill={depth}
                      opacity=".75"
                    />
                  ))
                )}
                <path d="M115 62v63m35-63v63" stroke={color} strokeWidth="4" />
              </>
            )}
            {kind === 'viral' && (
              <g transform="rotate(-16 174 105)">
                <circle cx="161" cy="91" r="24" fill={color} fillOpacity=".23" stroke={ink} strokeWidth="7" />
                <path d="m179 109 20 21" stroke={ink} strokeWidth="12" />
                <path d="m181 111 15 16" stroke={soft} strokeWidth="4" />
              </g>
            )}
          </g>
        )}
        {kind === 'video' && (
          <g transform="rotate(-8 137 90)">
            {[105, 153].map((x) => (
              <g key={x}>
                <circle cx={x + 4} cy="53" r="24" fill={side} />
                <circle cx={x} cy="51" r="23" fill={face} stroke={light} />
                {[0, 1, 2, 3, 4].map((i) => (
                  <circle
                    key={i}
                    cx={x + 13 * Math.sin(i * 1.257)}
                    cy={51 - 13 * Math.cos(i * 1.257)}
                    r="5.2"
                    fill={ink}
                  />
                ))}
              </g>
            ))}
            <path d="M169 90l38-17v56l-38-17Z" fill={side} stroke={soft} />
            <path d="M204 76v48" stroke={rim} strokeWidth="6" />
            <rect x="79" y="74" width="100" height="62" rx="11" fill={side} />
            <rect x="74" y="69" width="98" height="62" rx="11" fill={face} stroke={light} />
            <g transform="translate(121 100)">{play}</g>
            <circle cx="86" cy="81" r="3" fill={light} />
          </g>
        )}
        {kind === 'sound' && (
          <g transform="rotate(-9 136 86)">
            <path d="M83 107V84a52 52 0 1 1 104 0v23" stroke={side} strokeWidth="17" />
            <path d="M81 102V82a52 52 0 1 1 104 0v20" stroke={face} strokeWidth="12" />
            <path d="M78 87V79a54 54 0 0 1 105-15" stroke={light} strokeWidth="2.2" />
            {[69, 171].map((x) => (
              <g key={x}>
                <rect x={x + 4} y="78" width="28" height="54" rx="13" fill={side} />
                <rect x={x} y="74" width="27" height="54" rx="12" fill={face} stroke={soft} />
              </g>
            ))}
            {[15, 24, 41, 60, 30, 44, 20, 13].map((h, i) => (
              <path
                key={i}
                d={'M' + (107 + i * 7.7) + ' ' + (95 - h / 2) + 'v' + h}
                stroke={i % 3 === 0 ? soft : color}
                strokeWidth="4.4"
              />
            ))}
          </g>
        )}
        {(kind === 'accept' || kind === 'custom') && (
          <g transform="rotate(-9 138 89)">
            <path d="M92 54l45-22 52 19v39q-3 32-49 55-50-20-48-58Z" fill={side} stroke={color} />
            <path
              d="M84 50l49-22 50 21v35q-1 33-50 56-49-20-49-56Z"
              fill={face}
              stroke={light}
              strokeWidth="1.5"
            />
            <path d="M94 56l39-17 39 16v28q0 28-39 46-39-16-39-46Z" stroke={light} strokeOpacity=".56" />
            {kind === 'accept' ? (
              <path d="m112 82 14 15 31-33" stroke={glass} strokeWidth="10" />
            ) : (
              shine(133, 83, 31)
            )}
          </g>
        )}
      </g>
      {shine(214, 54, 9)}
      {shine(55, 114, 6)}
      {shine(192, 21, 4)}
    </svg>
  );
});
