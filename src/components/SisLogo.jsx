import React from 'react';

/*
 * SIS logo: the "Pathway S". Navy for the school, teal for the student's journey,
 * and a dot for the alert parents get.
 * tone "color": for light backgrounds. tone "light": for navy/dark backgrounds.
 * From 1 December to 6 January it wears a Santa cap (festive={false} turns that off for one place).
 */
// Christmas season: 1 December to 6 January, the logo wears a Santa cap (switches on and off by itself)
export const isChristmasSeason = (d = new Date()) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);

// The Santa cap sits on top of the S; its white pom-pom takes the place of the dot
function SantaCap({ light }) {
  const edge = light ? '#D7E3EF' : '#C9D3DE'; // thin outline so the white fur shows on white pages too
  return (
    <g transform="rotate(-10 60 10)">
      <path d="M44 11 Q47 -12 66 -14 Q82 -15 88 0 Q80 -6 72 -4 Q76 3 77 11 Z" fill="#D62839" />
      <rect x="40" y="6" width="41" height="10" rx="5" fill="#FFFFFF" stroke={edge} strokeWidth="1.5" />
      <circle cx="88" cy="1" r="6.5" fill="#FFFFFF" stroke={edge} strokeWidth="1.5" />
    </g>
  );
}

export function SisMark({ size = 32, tone = 'color', title, className = '', style, festive }) {
  const top = tone === 'light' ? '#FFFFFF' : '#0B2545';
  const dot = tone === 'light' ? '#5FD3DB' : '#2D9CDB';
  const xmas = festive ?? isChristmasSeason();
  return (
    <svg
      viewBox={xmas ? '1 -18 126 126' : '16 11 98 98'}
      width={size}
      height={size}
      className={`block flex-none ${className}`}
      style={style}
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
    >
      <path d="M78.3 31.9 A20 20 0 1 0 60 60" fill="none" stroke={top} strokeWidth="15" strokeLinecap="round" />
      <path d="M60 60 A20 20 0 1 1 41.7 88.1" fill="none" stroke="#0F9DA8" strokeWidth="15" strokeLinecap="round" />
      {xmas ? <SantaCap light={tone === 'light'} /> : <circle cx="90" cy="22" r="8" fill={dot} />}
    </svg>
  );
}

// The mark on a rounded tile, like an app icon. "navy" tile for light pages, "white" tile for navy panels.
export function SisTile({ size = 40, tile = 'navy', radius, title = 'SIS', className = '', style }) {
  const navy = tile === 'navy';
  return (
    <span
      className={`inline-flex items-center justify-center flex-none ${navy ? 'bg-sis-navy' : 'bg-white'} ${className}`}
      style={{ width: size, height: size, borderRadius: radius ?? Math.round(size * 0.28), ...style }}
      role="img"
      aria-label={title}
    >
      {/* with the Christmas cap the mark is taller, so it fills more of the tile to keep the S the same size */}
      <SisMark size={Math.round(size * (isChristmasSeason() ? 0.9 : 0.72))} tone={navy ? 'light' : 'color'} />
    </span>
  );
}
