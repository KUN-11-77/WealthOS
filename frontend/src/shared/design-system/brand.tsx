import logoMark from '../../assets/logo-mark.png';

/** The brand mark is the user-supplied gold W-arrow icon; never redraw it. */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <img
      src={logoMark}
      width={size}
      height={size}
      alt="WealthOS"
      className="brand-mark-img"
      style={{ borderRadius: Math.round(size * 0.22) }}
    />
  );
}
