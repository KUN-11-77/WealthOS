/** WealthOS brand mark: a single gold rising "W" with an arrowhead, on a black tile. */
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
        d="M5.6 22.8 10.9 11.2 16.2 17.6 21.2 9.8 26.4 5.2"
        fill="none"
        stroke="url(#wos-gold)"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M26.4 5.2v4.4M26.4 5.2H22" fill="none" stroke="url(#wos-gold)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
