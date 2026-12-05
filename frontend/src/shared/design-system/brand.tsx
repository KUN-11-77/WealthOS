/** WealthOS brand mark: gold "W" with a rising arrow on a deep-navy tile. */
export function BrandMark({ size = 26, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="wos-gold" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#C98B2E" />
          <stop offset="55%" stopColor="#EFC163" />
          <stop offset="100%" stopColor="#F7D68C" />
        </linearGradient>
      </defs>
      {tile ? <rect width="32" height="32" rx="8" fill="#151C28" /> : null}
      <path
        d="M6.5 21.4 10.6 12.2 15.4 18.4 20.2 12.2 23.2 18.2"
        fill="none"
        stroke="url(#wos-gold)"
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M23.2 18.2 26.2 10.6" fill="none" stroke="url(#wos-gold)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M23.1 10.4h3.6v3.6" fill="none" stroke="url(#wos-gold)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
