/** WealthOS brand mark: gold "W" with a rising arrow on a deep-navy tile. */
export function BrandMark({ size = 26, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="wos-gold" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#B8862F" />
          <stop offset="55%" stopColor="#F2C879" />
          <stop offset="100%" stopColor="#F8DFA6" />
        </linearGradient>
      </defs>
      {tile ? <rect width="32" height="32" rx="8" fill="#0B0C0F" /> : null}
      <path
        d="M5.6 22.2 9.9 12.4 14.9 18.6 19.6 12.4 22.2 17.4"
        fill="none"
        stroke="url(#wos-gold)"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M19.6 12.4 24.6 6.6" fill="none" stroke="url(#wos-gold)" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M20.4 6.3h4.6v4.6" fill="none" stroke="url(#wos-gold)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
