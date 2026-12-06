export function contentLevelLabel(level?: string | null): string {
  switch (level) {
    case 'deep_dive': return 'DEEP DIVE';
    case 'business_explainer': return 'EXPLAINER';
    case 'news_brief': return 'NEWS BRIEF';
    case 'market_pulse': return 'MARKET PULSE';
    case 'hold': return 'HOLD';
    default: return '';
  }
}
