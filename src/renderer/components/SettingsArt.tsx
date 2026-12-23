import React, { useId } from 'react';
import type { ThemePresetMeta } from '@shared/theme';

// Three original, layered marks for the three independent model connections.
export function ModelArt({ kind }: { kind: 'writer' | 'image' | 'video' }) {
  const id = 'set' + useId().replace(/[^a-z0-9]/gi, '');
  const paint = (part: string) => 'url(#' + id + part + ')';
  const [bright, mid, dark, light] = {
    writer: ['#abbcff', '#7081ff', '#4431ba', '#c9e4ff'],
    image: ['#a9ffe0', '#32cba9', '#096c79', '#dcffee'],
    video: ['#ffcca0', '#ff7d49', '#ae3236', '#ffe4c4'],
  }[kind];
  return (
    <svg
      className={'ss-art ss-art-' + kind}
      width="55"
      height="50"
      viewBox="0 0 66 60"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id + 'a'} x1="0%" y1="0%" x2="85%" y2="100%">
          <stop stopColor={bright} />
          <stop offset=".46" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={id + 'b'} x1="18%" y1="0%" x2="80%" y2="100%">
          <stop stopColor="white" stopOpacity=".93" />
          <stop offset=".35" stopColor={light} stopOpacity=".65" />
          <stop offset="1" stopColor={mid} stopOpacity="0" />
        </linearGradient>
        <linearGradient id={id + 'c'} x1="15%" y1="0%" x2="84%" y2="100%">
          <stop stopColor="white" />
          <stop offset=".65" stopColor={light} />
          <stop offset="1" stopColor={bright} />
        </linearGradient>
      </defs>
      {kind === 'writer' && (
        <g transform="rotate(-10 31 30)">
          <rect
            x="14"
            y="6"
            width="35"
            height="43"
            rx="7"
            fill={paint('a')}
            stroke={paint('b')}
            strokeWidth="1.3"
            transform="rotate(20 32 28)"
          />
          <rect
            x="8"
            y="9"
            width="36"
            height="43"
            rx="7"
            fill={paint('a')}
            stroke={paint('b')}
            strokeWidth="1.4"
          />
          <path d="M16 20h20M16 27h14M16 34h8" stroke={paint('c')} strokeWidth="3" strokeLinecap="round" />
          <path
            d="M28.8 47.7l3-10L52 17.3a3.9 3.9 0 015.6 0l2 2a3.9 3.9 0 010 5.5L39 45.4z"
            fill={dark}
            opacity=".36"
            transform="translate(-2,2)"
          />
          <path
            d="M28.8 47.7l3-10L52 17.3a3.9 3.9 0 015.6 0l2 2a3.9 3.9 0 010 5.5L39 45.4z"
            fill={paint('c')}
            stroke={paint('b')}
          />
          <path d="M32 38l6 6m11-23 7 7" stroke={mid} strokeWidth="1.8" />
        </g>
      )}
      {kind === 'image' && (
        <g transform="rotate(-9 33 30)">
          <rect
            x="13.5"
            y="6.5"
            width="43"
            height="36"
            rx="7"
            fill={paint('a')}
            stroke={paint('b')}
            strokeWidth="1.5"
            transform="rotate(19 34 24)"
          />
          <rect
            x="7.5"
            y="14.5"
            width="46"
            height="37"
            rx="7"
            fill={paint('a')}
            stroke={paint('b')}
            strokeWidth="1.5"
          />
          <circle cx="20" cy="26" r="4.3" fill={paint('c')} />
          <path
            d="M12 44l10-10a3.5 3.5 0 015 0l4 4 9-10a3.5 3.5 0 015 .2L49 33v10a4 4 0 01-4 4H16c-2 0-4-1-4-3z"
            fill={paint('c')}
          />
          <path d="M13 44l10-10a3 3 0 014 0l12 13H16c-1.8 0-3-1-3-3z" fill={paint('b')} />
          <path d="M56 7q1.3 7.5 8 8-7 1-8 8-1-7-8-8 7-1 8-8z" fill={paint('c')} />
        </g>
      )}
      {kind === 'video' && (
        <g transform="rotate(-10 32 30)">
          <rect
            x="12"
            y="11"
            width="47"
            height="37"
            rx="8"
            fill={paint('a')}
            stroke={paint('b')}
            strokeWidth="1.4"
            transform="rotate(17 35 26)"
          />
          <rect
            x="6"
            y="12"
            width="47"
            height="38"
            rx="7"
            fill={paint('a')}
            stroke={paint('b')}
            strokeWidth="1.5"
          />
          <path
            d="M11 18h37M11 44h37"
            stroke={light}
            strokeWidth="3"
            strokeDasharray="4.7 3.4"
            opacity=".68"
          />
          <path
            d="M25 24a1.8 1.8 0 012.6-1.6l12 7a1.8 1.8 0 010 3.2l-12 7A1.8 1.8 0 0125 38z"
            fill={dark}
            opacity=".55"
            transform="translate(-1,2)"
          />
          <path
            d="M25 24a1.8 1.8 0 012.6-1.6l12 7a1.8 1.8 0 010 3.2l-12 7A1.8 1.8 0 0125 38z"
            fill={paint('c')}
          />
        </g>
      )}
    </svg>
  );
}

export function ThemeArt({ preset }: { preset: ThemePresetMeta }) {
  const c = preset.preview;
  return (
    <svg viewBox="0 0 152 76" className="ss-theme-art" aria-hidden="true">
      <rect width="152" height="76" fill={c.appBg} />
      <path d="M0 0h152v11H35v65H0Z" fill={c.sidebarBg} />
      <path d="M0 11h152M35 11v65" stroke={c.border} />
      <g fill={c.accent}>
        <rect x="5" y="3" width="5" height="5" rx="1.4" />
        <rect x="5" y="17" width="25" height="8" rx="2" />
      </g>
      <path d="M14 5.5h11M44 20h29" stroke={c.text} strokeWidth="2.5" strokeLinecap="round" />
      <path
        d="M7 33h17M7 40h19M7 47h11"
        stroke={c.muted}
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity=".7"
      />
      <rect x="43" y="26" width="101" height="28" rx="4" fill={c.cardBg} stroke={c.border} />
      <path d="M84 53l21-15 8 4 12-9 18 11v6l-3 3Z" fill={c.accent} opacity=".38" />
      <path d="M102 53l22-9 5 2 14-6v10l-3 3Z" fill={c.accent} opacity=".73" />
      <circle cx="113" cy="34" r="3.5" fill={c.accent} />
      <path d="M50 35h20" stroke={c.text} strokeWidth="3.5" strokeLinecap="round" />
      <rect x="48" y="42" width="14" height="6" rx="1.7" fill={c.primaryBtn} />
      {[43, 78, 113].map((x) => (
        <g key={x}>
          <rect x={x} y="59" width="31" height="11" rx="2" fill={c.cardBg} stroke={c.border} />
          <rect x={x + 3} y="62" width="5" height="5" rx="1.4" fill={c.accent} />
          <path d={'M' + (x + 11) + ' 64.5h14'} stroke={c.text} strokeWidth="1.7" opacity=".58" />
        </g>
      ))}
    </svg>
  );
}
