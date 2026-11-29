import React from 'react';

/*
 * SIS logo: the "Pathway S". Navy for the school, teal for the student's journey,
 * and a dot for the alert parents get.
 * tone "color": for light backgrounds. tone "light": for navy/dark backgrounds.
 */
export function SisMark({ size = 32, tone = 'color', title, className = '', style }) {
  const top = tone === 'light' ? '#FFFFFF' : '#0B2545';
  const dot = tone === 'light' ? '#5FD3DB' : '#2D9CDB';
  return (
    <svg
      viewBox="16 11 98 98"
      width={size}
      height={size}
      className={`block flex-none ${className}`}
      style={style}
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
    >
      <path d="M78.3 31.9 A20 20 0 1 0 60 60" fill="none" stroke={top} strokeWidth="15" strokeLinecap="round" />
      <path d="M60 60 A20 20 0 1 1 41.7 88.1" fill="none" stroke="#0F9DA8" strokeWidth="15" strokeLinecap="round" />
      <circle cx="90" cy="22" r="8" fill={dot} />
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
      <SisMark size={Math.round(size * 0.72)} tone={navy ? 'light' : 'color'} />
    </span>
  );
}
