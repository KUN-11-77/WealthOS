import type { CSSProperties } from 'react';

export type IconName =
  | 'today'
  | 'news'
  | 'markets'
  | 'research'
  | 'knowledge'
  | 'settings'
  | 'search'
  | 'moon'
  | 'sun'
  | 'external'
  | 'star'
  | 'bookmark'
  | 'check'
  | 'alert'
  | 'refresh'
  | 'chevron';

const PATHS: Record<IconName, string> = {
  today: 'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Zm0-5v2m0 15v2M4.2 4.2l1.4 1.4m12.8 12.8 1.4 1.4M2 12h2m16 0h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
  news: 'M4 5h12v14H5a1 1 0 0 1-1-1V5Zm12 4h4v9a1 1 0 0 1-1 1h-3M7 8h6M7 11h6M7 14h4',
  markets: 'M3 17l5-6 4 3 6-7M3 20h18',
  research: 'M5 4h9l4 4v12H5V4Zm8 0v5h5M8 13h6M8 16h4',
  knowledge: 'M4 6c3-1 5-1 8 1 3-2 5-2 8-1v12c-3-1-5-1-8 1-3-2-5-2-8-1V6Z',
  settings: 'M5 7h9M5 12h14M5 17h6M17 5v4M14 10v4M13 15v4',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm5 11 4.5 4.5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M3 12h2m14 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  external: 'M9 5h10v10M19 5l-8 8M14 5H5v14h14v-5',
  star: 'M12 4l2.5 5 5.5.8-4 3.9 1 5.5-5-2.6-5 2.6 1-5.5-4-3.9L9.5 9 12 4Z',
  bookmark: 'M6 4h12v16l-6-4-6 4V4Z',
  check: 'M5 12.5 9.5 17 19 7',
  alert: 'M12 4l8 15H4l8-15Zm0 5v5m0 3v.5',
  refresh: 'M4 11a8 8 0 0 1 13.7-5.7L20 7M20 4v3h-3M20 13a8 8 0 0 1-13.7 5.7L4 17m0 3v-3h3',
  chevron: 'M9 6l6 6-6 6',
};

export function Icon({
  name,
  size = 16,
  strokeWidth = 1.4,
  style,
  className,
}: {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  style?: CSSProperties;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      style={style}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
