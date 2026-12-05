/** WealthOS brand mark: bold gold serif W with a rising arrow, on a deep navy tile. */
export function BrandMark({ size = 28, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="wos-gold" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#B8862F" />
          <stop offset="50%" stopColor="#E7BE6A" />
          <stop offset="100%" stopColor="#F8DFA6" />
        </linearGradient>
      </defs>
      {tile ? <rect width="32" height="32" rx="8" fill="#0B1220" /> : null}
      <text
        x="15.4"
        y="23.4"
        textAnchor="middle"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontWeight="700"
        fontSize="20.5"
        letterSpacing="-0.5"
        fill="url(#wos-gold)"
      >
        W
      </text>
      <path d="M21.8 9.2 26.8 4.6" fill="none" stroke="url(#wos-gold)" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M26.8 4.6v3.6M26.8 4.6h-3.6" fill="none" stroke="url(#wos-gold)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
