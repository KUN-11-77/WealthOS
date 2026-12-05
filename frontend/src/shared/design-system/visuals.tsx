import { useState, type CSSProperties } from 'react';

/**
 * Story visuals. When a feed supplies a preview image we show the publisher's image as a
 * hotlink (never copied into our database) with a source note. Otherwise we render a
 * deterministic editorial mark for the topic — designed, not a fabricated photograph.
 */

const TOPIC_TONE: Record<string, { ink: string; paper: string; label: string }> = {
  'ai-chips': { ink: '#2f5d62', paper: '#e6edec', label: 'AI / 芯片' },
  rates: { ink: '#33586b', paper: '#e5eaee', label: '利率' },
  earnings: { ink: '#8a5a2b', paper: '#f2e9dd', label: '财报' },
  mna: { ink: '#7a3e52', paper: '#f1e4e8', label: '并购' },
  energy: { ink: '#5b6b33', paper: '#eaeedd', label: '能源' },
  'policy-legal': { ink: '#5a4b7a', paper: '#e9e6f0', label: '监管' },
  fx: { ink: '#6b5a2f', paper: '#efeade', label: '汇率' },
  markets: { ink: '#3e5a46', paper: '#e6ecE6', label: '市场' },
  general: { ink: '#6f6759', paper: '#eeeae2', label: '综合' },
};

function tone(topic?: string | null) {
  return TOPIC_TONE[topic ?? 'general'] ?? TOPIC_TONE.general;
}

/** Deterministic pattern seed from a string, so the same story always looks the same. */
function seedOf(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return h;
}

export function StoryVisual({
  imageUrl,
  topic,
  source,
  title,
  height = 64,
  width,
  radius = 6,
  showLabel = false,
}: {
  imageUrl?: string | null;
  topic?: string | null;
  source: string;
  title: string;
  height?: number;
  width?: number | string;
  radius?: number;
  showLabel?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  const style: CSSProperties = {
    width: width ?? height * 1.5,
    height,
    borderRadius: radius,
    overflow: 'hidden',
    flex: 'none',
    position: 'relative',
    border: '1px solid var(--line)',
  };

  if (imageUrl && !broken) {
    return (
      <div style={style} title={`图片来自 ${source}`}>
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      </div>
    );
  }

  const t = tone(topic);
  const seed = seedOf(title);
  const angle = 20 + (seed % 50);
  const monogram = source.replace(/[^A-Za-z\u4e00-\u9fa5]/g, '').slice(0, 2).toUpperCase() || 'W';

  return (
    <div style={{ ...style, background: t.paper }} aria-hidden="true">
      <svg width="100%" height="100%" viewBox="0 0 96 64" preserveAspectRatio="none">
        <defs>
          <pattern id={`p-${seed}`} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform={`rotate(${angle})`}>
            <line x1="0" y1="0" x2="0" y2="10" stroke={t.ink} strokeOpacity="0.16" strokeWidth="1.2" />
          </pattern>
        </defs>
        <rect width="96" height="64" fill={t.paper} />
        <rect width="96" height="64" fill={`url(#p-${seed})`} />
        <circle cx={72} cy={16} r="26" fill={t.ink} fillOpacity="0.08" />
        <text x="9" y="41" fontFamily="'New York', Georgia, serif" fontSize="22" fill={t.ink} fillOpacity="0.85">
          {monogram}
        </text>
        {showLabel ? (
          <text x="9" y="56" fontFamily="-apple-system, sans-serif" fontSize="7" letterSpacing="0.8" fill={t.ink} fillOpacity="0.7">
            {t.label}
          </text>
        ) : null}
      </svg>
    </div>
  );
}

/** Wide editorial band for a lead story. */
export function LeadVisual({ imageUrl, topic, source, title }: { imageUrl?: string | null; topic?: string | null; source: string; title: string }) {
  const t = tone(topic);
  const [broken, setBroken] = useState(false);
  if (imageUrl && !broken) {
    return (
      <div style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', border: '1px solid var(--line)', marginBottom: 16 }}>
        <img
          src={imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          style={{ width: '100%', height: 220, objectFit: 'cover', display: 'block' }}
        />
        <span className="tiny" style={{ position: 'absolute', right: 8, bottom: 6, background: 'rgba(0,0,0,0.55)', color: '#fff', padding: '1px 6px', borderRadius: 4 }}>
          图片 · {source}
        </span>
      </div>
    );
  }
  const seed = seedOf(title);
  return (
    <div style={{ borderRadius: 8, overflow: 'hidden', border: '1px solid var(--line)', marginBottom: 16, background: t.paper }} aria-hidden="true">
      <svg viewBox="0 0 640 150" width="100%" style={{ display: 'block' }} preserveAspectRatio="none">
        <defs>
          <pattern id={`lead-${seed}`} width="16" height="16" patternUnits="userSpaceOnUse" patternTransform={`rotate(${18 + (seed % 40)})`}>
            <line x1="0" y1="0" x2="0" y2="16" stroke={t.ink} strokeOpacity="0.12" strokeWidth="1.4" />
          </pattern>
        </defs>
        <rect width="640" height="150" fill={t.paper} />
        <rect width="640" height="150" fill={`url(#lead-${seed})`} />
        <circle cx="540" cy="40" r="80" fill={t.ink} fillOpacity="0.07" />
        <text x="24" y="86" fontFamily="'New York', Georgia, serif" fontSize="40" fill={t.ink} fillOpacity="0.8" letterSpacing="-0.5">
          {t.label}
        </text>
        <text x="24" y="112" fontFamily="-apple-system, sans-serif" fontSize="11" letterSpacing="1.6" fill={t.ink} fillOpacity="0.6">
          {source.toUpperCase()}
        </text>
      </svg>
    </div>
  );
}
