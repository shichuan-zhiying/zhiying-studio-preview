import React, { useId } from 'react';

export const brandMark = new URL('../assets/monogram.svg', import.meta.url).href;
export type ShapeName =
  | 'home'
  | 'projects'
  | 'workflow'
  | 'canvas'
  | 'skills'
  | 'script'
  | 'assets'
  | 'shots'
  | 'writer'
  | 'settings'
  | 'new'
  | 'drawer'
  | 'star'
  | 'library'
  | 'import'
  | 'solid'
  | 'folder'
  | 'search'
  | 'moon'
  | 'sun'
  | 'crop'
  | 'play'
  | 'keyboard'
  | 'view';
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <img
      alt=""
      draggable={false}
      className="zs-mark"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      src={brandMark}
    />
  );
}
/** A 24-unit grid, 1.7 pt stroke, optically matched corner radii. */
export function Glyph({
  name,
  size = 20,
  lit = false,
  className,
}: {
  name: ShapeName;
  size?: number;
  lit?: boolean;
  className?: string;
}) {
  const wash = { fill: 'currentColor', fillOpacity: lit ? 0.24 : 0.056 };
  const icons: Record<ShapeName, React.ReactNode> = {
    home: (
      <>
        <path
          {...wash}
          d="M3 10c0-1 .38-1.64 1.22-2.28L10.1 3.2c1.15-.91 2.65-.91 3.8 0l5.88 4.52C20.62 8.36 21 9 21 10v7.45A3.55 3.55 0 0 1 17.45 21H6.55A3.55 3.55 0 0 1 3 17.45Z"
        />
        <path d="M9 16.9q3 1.5 6 0" />
      </>
    ),
    projects: (
      <>
        <path d="M3.1 10V6.4A2.4 2.4 0 0 1 5.5 4h3.84L12 6.55h6.57a2.37 2.37 0 0 1 2.37 2.37v2" />
        <path
          {...wash}
          d="M2.3 12.22C2.18 10.7 3.2 9.5 4.8 9.5h14.4c1.6 0 2.67 1.2 2.5 2.72l-.66 5.52c-.17 1.51-1.4 2.56-2.86 2.56H5.8c-1.53 0-2.75-1.12-2.9-2.6Z"
        />
        <path d="M10 13.4h4" />
      </>
    ),
    workflow: (
      <>
        <rect {...wash} x="3" y="9.1" width="18" height="11.8" rx="2.65" />
        <g transform="rotate(-12 2.5 9)">
          <rect x="2.6" y="5" width="17.6" height="4.1" rx="1.35" />
          <path d="m7.4 5 2.3 4m3.5-4 2.4 4" />
        </g>
        <path d="M10.55 13v4l3.7-2z" strokeWidth="1.3" fill="currentColor" />
      </>
    ),
    canvas: (
      <>
        <path d="M16.8 6.2c-9.1 0-.67 11.5-9.54 11.5M8.2 6.2h.7m6.25 11.5h.65" />
        <rect x="2.55" y="3.6" width="6.65" height="5.2" rx="1.55" {...wash} />
        <rect x="15.65" y="15.15" width="5.85" height="5" rx="1.4" {...wash} />
        <circle cx="18.66" cy="6.2" r="2.56" {...wash} />
        <circle cx="5.25" cy="17.7" r="2.6" {...wash} />
      </>
    ),
    skills: (
      <>
        <path
          d="m10.4 3.9.94 2.9a5.2 5.2 0 0 0 3.36 3.35l2.86.94q1.44.48 0 1l-2.86.96a5.16 5.16 0 0 0-3.36 3.35l-.94 2.9q-.46 1.41-.99 0l-.96-2.9a5.2 5.2 0 0 0-3.35-3.35l-2.88-.96q-1.42-.5 0-1l2.88-.94A5.2 5.2 0 0 0 8.45 6.8l.96-2.9q.52-1.42.99 0Z"
          {...wash}
        />
        <path d="M18.7 2.1v4.4m-2.2-2.2h4.4M19.75 16.7V21m-2.16-2.14h4.32" />
      </>
    ),
    script: (
      <>
        <path d="M18.5 14v3.5q0 3-3 3h-9q-3 0-3-3v-11q0-3 3-3h7" {...wash} />
        <path d="m10 11.2 7.6-7.6c2.25-2.24 5.14.66 2.9 2.9l-7.6 7.6-4 .95zM7.4 17.3h7.3" />
      </>
    ),
    assets: (
      <>
        <rect x="2.6" y="3.9" width="18.8" height="16.3" rx="3.4" {...wash} />
        <circle cx="8" cy="9" r="1.75" />
        <path d="m4.5 18.7 4.83-4.75 1.65 1.67 5.75-5.54 4.55 4.63" />
      </>
    ),
    shots: (
      <>
        <rect x="2.7" y="4.22" width="18.6" height="15.56" rx="2.83" {...wash} />
        <path d="M3 7.8h18M3 16.22h18M8 4.3v3.5m8-3.5v3.5M8 16.4v3.22m8-3.22v3.22" />
        <path d="m10.84 10.25 3.1 1.75-3.1 1.75Z" fill="currentColor" strokeWidth="1.05" />
      </>
    ),
    writer: (
      <>
        <path d="M7.3 20.9Q2 18.36 2 12.72c0-4.69 3.49-8.1 8.1-8.1M21.6 12a8.6 8.6 0 0 1-8.63 8.66c-1 0-1.82-.13-2.57-.35" />
        <path d="M6.5 12h.05M10 9.4v5.2m3.35-3.9v2.6" strokeWidth="2" />
        <path
          d="M17.5 1.5q.68 3.98 4.48 4.42-3.8.55-4.48 4.52-.51-3.97-4.47-4.52Q16.99 5.5 17.5 1.5Z"
          {...wash}
        />
      </>
    ),
    settings: (
      <>
        <path
          {...wash}
          d="m9.2 3 .25-.5A1.3 1.3 0 0 1 10.6 2h2.8c.54 0 .94.15 1.13.53l.65 1.52 1.83 1 1.65-.1c.44-.03.88.13 1.14.54l1.42 2.45q.42.73-.02 1.37l-.89 1.36v2.37l.86 1.4c.26.36.29.83.06 1.25l-1.53 2.74a1.26 1.26 0 0 1-1.23.62l-1.51-.15-1.9 1.12-.53 1.15c-.24.5-.7.78-1.28.78h-2.7c-.6 0-1.04-.25-1.29-.8l-.58-1.17-1.8-1.07-1.56.12c-.5.05-.9-.16-1.2-.66l-1.45-2.54q-.39-.74.02-1.36l.9-1.52v-2.29L2.8 9.34a1.32 1.32 0 0 1-.05-1.39l1.42-2.48a1.23 1.23 0 0 1 1.2-.57l1.59.11 1.91-1.08Z"
        />
        <circle cx="12" cy="12" r="3.57" />
      </>
    ),
    new: <path d="M4 12h16M12 4v16" strokeWidth="2" />,
    drawer: (
      <>
        <rect {...wash} x="2.6" y="4.1" width="18.8" height="15.8" rx="3" />
        <path d="M8.9 4.25v15.3M5.5 8h.5m-.5 3.2H6" />
      </>
    ),
    star: (
      <path
        fill={lit ? 'currentColor' : 'none'}
        d="M11 3.4q1-1.9 2 0l2.36 4.89 5.1.75q2 .29.5 1.77l-3.78 3.61.94 5.29q.26 1.65-1.25.94L12 18.04l-4.88 2.61q-1.51.78-1.25-.94l.93-5.29-3.78-3.61q-1.51-1.5.51-1.77l5.1-.75Z"
      />
    ),
    library: (
      <>
        <rect x="2.8" y="3.4" width="5" height="17.2" rx="1.5" {...wash} />
        <path d="M11.56 4.35v15.3M14.85 5.37l3.88-1.06 3.42 14.84-3.92 1.09z" />
      </>
    ),
    import: (
      <>
        <path d="M3.1 15v1.7q0 3.5 3.5 3.5h10.8q3.5 0 3.5-3.5V15M12 3.6v11.7M7.55 10.95 12 15.4l4.55-4.45" />
      </>
    ),
    solid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1.6" {...wash} />
        <rect x="14" y="3" width="7" height="7" rx="1.6" {...wash} />
        <rect x="3" y="14" width="7" height="7" rx="1.6" {...wash} />
        <rect x="14" y="14" width="7" height="7" rx="1.6" {...wash} />
      </>
    ),
    folder: (
      <path
        d="M2.5 6.7c0-1.4 1.05-2.7 2.6-2.7h4.22l2.48 2.55H19c1.6 0 2.5 1.1 2.5 2.6v8.12c0 1.68-1.04 2.73-2.8 2.73H5.3a2.8 2.8 0 0 1-2.8-2.73Z"
        {...wash}
      />
    ),
    search: (
      <>
        <circle cx="10.3" cy="10.4" r="7.1" />
        <path d="m15.7 15.7 5.2 5.2" />
      </>
    ),
    moon: <path d="M21 13.42A9.1 9.1 0 1 1 10.76 3a7.75 7.75 0 0 0 10.24 10.42Z" {...wash} />,
    sun: (
      <>
        <circle cx="12" cy="12" r="4.42" {...wash} />
        <path d="M12 1.5v2.15m0 16.7v2.17M1.5 12h2.15m16.7 0h2.18M4.5 4.5l1.7 1.7m11.6 11.6 1.7 1.7M4.5 19.5l1.7-1.7M17.8 6.2l1.7-1.7" />
      </>
    ),
    crop: (
      <path d="M3 9V5a2 2 0 0 1 2-2h4m6 0h4a2 2 0 0 1 2 2v4m0 6v4a2 2 0 0 1-2 2h-4m-6 0H5a2 2 0 0 1-2-2v-4" />
    ),
    play: (
      <path
        d="M6.5 4.5c0-1 1.1-1.63 2.12-1L20 10.85q1.7 1.15 0 2.3L8.62 20.5c-1.02.63-2.12 0-2.12-1Z"
        fill="currentColor"
        strokeWidth=".8"
      />
    ),
    keyboard: (
      <>
        <rect x="2" y="5.2" width="20" height="13.6" rx="3" />
        <path d="M5.7 9h.1m3 0h.1m3 0h.1m3 0h.1m3 0h.1M5.7 12h.1m3 0h.1m3 0h.1m3 0h.1m3 0h.1M8.8 15.3h6.4" />
      </>
    ),
    view: (
      <>
        <path d="M1.7 12S5.48 4.91 12 4.91 22.3 12 22.3 12 18.52 19.1 12 19.1 1.7 12 1.7 12Z" />
        <circle cx="12" cy="12" r="3.28" {...wash} />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      width={size}
      height={size}
      className={className}
    >
      {icons[name]}
    </svg>
  );
}

type ModelArt = 'script' | 'canvas' | 'import' | 'writer';
export function ObjectIcon({ kind }: { kind: ModelArt }) {
  const prefix = 'u' + useId().replace(/:/g, '');
  const stops = {
    script: ['#fff0c5', '#ffa66d', '#f55c30', '#942131'],
    canvas: ['#f1eaff', '#bca0ff', '#8159fa', '#402987'],
    import: ['#dbffe9', '#66dfc1', '#11ac9f', '#166573'],
    writer: ['#def3ff', '#82c1ff', '#3a78ef', '#263fba'],
  }[kind];
  const G = (key: string) => 'url(#' + prefix + key + ')';
  const grad = (key: string, colors: string[], x = 1, y = 1) => (
    <linearGradient id={prefix + key} x1={0} y1={0} x2={x} y2={y}>
      {colors.map((s, i) => (
        <stop key={i} offset={i / (colors.length - 1)} stopColor={s} />
      ))}
    </linearGradient>
  );
  return (
    <svg className="zs-object" viewBox="0 0 74 74" aria-hidden="true">
      <defs>
        {grad('s', stops, 0.82, 1)}
        {grad('base', stops.slice(1), 0.15, 1)}
        {grad('top', [stops[0], '#fff', stops[1]], 1, 0.26)}
        {grad('white', ['#fff', '#fff', stops[0], stops[1]], 1, 1)}
        {grad('side', [stops[1], stops[2], stops[3]], 0.95, 0.32)}
        <filter id={prefix + 'shadow'} x="-60%" y="-60%" height="220%" width="220%">
          <feGaussianBlur stdDeviation="3.1" />
        </filter>
      </defs>
      <ellipse cx="38" cy="60" rx="23" ry="4" opacity=".36" fill={stops[3]} filter={G('shadow')} />
      {kind === 'script' && (
        <g transform="rotate(-8 37 39)">
          <path d="m14 30 5-4h46v26q0 5-6 6l-40 3-5-4Z" fill={G('side')} />
          <rect
            x="11"
            y="28"
            width="49"
            height="32"
            rx="7"
            fill={G('s')}
            stroke={stops[2]}
            strokeWidth=".8"
          />
          <path d="M12 34q3-6 7-6h35q5 0 6 8v8c-13-5-22-2-32 4l-16 9Z" fill="white" opacity=".16" />
          <path d="M11 38h49l-1-8H12Z" fill={stops[3]} opacity=".34" />
          <rect x="11" y="25.7" width="49" height="10.4" rx="2.8" fill={G('base')} stroke={stops[1]} />
          {[15, 29, 43].map((x) => (
            <path key={x} d={'M' + x + ' 26h7l5 10h-7Z'} fill={G('white')} />
          ))}
          <g className="zs-clap" style={{ transformOrigin: '12px 24px' }}>
            <g transform="rotate(-13 11 23)">
              <path d="M12 14l5-2h43q3 0 3 4v6l-4 3H12Z" fill={stops[3]} />
              <rect
                x="10"
                y="13"
                width="50"
                height="11.6"
                rx="2.8"
                fill={G('s')}
                stroke={stops[0]}
                strokeWidth=".62"
              />
              {[21, 35, 49].map((x) => (
                <path key={x} d={'M' + x + ' 13.5h7l-5.1 10.4h-7Z'} fill={G('white')} />
              ))}
            </g>
          </g>
          <circle cx="15.7" cy="27.3" r="3.85" fill={stops[2]} />
          <circle cx="15.7" cy="27.3" r="2.28" fill={G('white')} />
          <path
            d="M30 42q0-2 2-1l10 5.4q2.1 1.08 0 2.3l-10 5.6q-2 1.2-2-1Z"
            fill={stops[3]}
            opacity=".4"
            transform="translate(1 1.4)"
          />
          <path d="M30 42q0-2 2-1l10 5.4q2.1 1.08 0 2.3l-10 5.6q-2 1.2-2-1Z" fill={G('white')} />
        </g>
      )}
      {kind === 'canvas' && (
        <g transform="translate(2 -1)">
          {[26, 14, 2].map((v, i) => (
            <g key={v} className={'zs-layer layer-' + i} style={{ transformOrigin: '35px 41px' }}>
              <g transform={'translate(0 ' + v + ')'}>
                <path
                  d="m6.5 21.7 7-2.1 19-8.8c2.3-1.1 4.7-1.1 7.1 0L64 22v4.6c0 2-1.22 2.73-3.2 3.82L39 41Q36 42.7 32 41L9.7 30C7.69 29 6.5 28 6.5 26Z"
                  fill={G('side')}
                  stroke={stops[1]}
                  strokeOpacity=".5"
                />
                <path
                  d="M9 18.9 32 7.6c2.4-1.05 5.1-1.06 7.55.04L61.4 18.9Q67 22 61.8 25L39.2 36Q35.4 37.94 32 36L9 25Q3.65 22 9 18.9"
                  fill={G('s')}
                  stroke={G('top')}
                  strokeWidth=".95"
                />
                {i === 2 ? (
                  <>
                    <path d="m21 22 14-7.5 15 7.3-15 7.5Z" fill={stops[3]} opacity=".46" />
                    <path d="m22 21 13-6.4 14 6.6-14 6.4Z" stroke="#fff" strokeWidth="1.5" fill="none" />
                    {[
                      [22, 21],
                      [35, 14.5],
                      [49, 21],
                      [35, 27.6],
                    ].map(([x, y]) => (
                      <circle key={x + y} cx={x} cy={y} r={2.65} fill="#fff" />
                    ))}
                  </>
                ) : null}
              </g>
            </g>
          ))}
        </g>
      )}
      {kind === 'import' && (
        <g transform="translate(-1) rotate(-8 36 42)">
          <path
            d="M9 22Q9 16 15 16H28L34 22H58Q64 22 64 28V53Q64 59 56 59H17Q9 59 9 50Z"
            fill={G('side')}
            stroke={stops[1]}
          />
          <g className="zs-papers">
            <rect
              x="20"
              y="14"
              width="36"
              height="37"
              rx="3.3"
              transform="rotate(13 50 39)"
              fill={G('white')}
            />
            <rect
              x="16"
              y="20"
              width="42"
              height="33"
              rx="3.4"
              transform="rotate(3 30 45)"
              fill={G('white')}
              stroke={stops[1]}
            />
            <path
              d="M21 25h28M21 29h21"
              stroke={stops[2]}
              strokeOpacity=".52"
              strokeWidth="1.63"
              strokeLinecap="round"
            />
          </g>
          <path
            d="M11 35q0-4 5.6-4H62q4 0 3.2 5.2l-1.4 18Q63 60 57 60H18q-5 0-5.5-5.7Z"
            fill={G('s')}
            stroke={stops[0]}
            strokeWidth=".82"
          />
          <path d="M11 35C12 28 40 35 65 32C64 42 36 32 12 54Z" fill="white" fillOpacity=".17" />
          <path
            d="M38 37v15l-7-6m7 6 7-6"
            stroke="white"
            strokeWidth="3.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </g>
      )}
      {kind === 'writer' && (
        <g transform="rotate(8 37 38)">
          <path
            d="M55 48c12-15 1-36-18-36C20 12 7 23 7 39c0 14 12 22 26 22l14 3-2.3-6Z"
            fill={G('base')}
            stroke={stops[1]}
            strokeWidth=".74"
          />
          <path
            d="M39 54Q34 59 20 60L22 53C2 40 16 10 37 10C70 8 74 52 39 54Z"
            fill={G('s')}
            stroke={stops[0]}
          />
          <path
            className="zs-twinkle"
            d="M37 17Q39 31 53 33Q39 35 37 49Q35 35 21 33Q35 31 37 17Z"
            fill="white"
          />
          <path d="M56 7Q58 15 66 17Q58 19 56 27Q54 19 46 17Q54 15 56 7Z" fill={G('white')} />
        </g>
      )}
    </svg>
  );
}
