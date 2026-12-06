/** Heuristic readability screen for Chinese business prose. Not a substitute for an editor. */
const BOILER = ['无法判断原因', '价格变化不构成因果', '值得关注的指标包括', '现有证据', '这可能不是唯一解释', '换句话说', '值得注意的是'];
const JARGON = ['ICFR', 'WACC', 'DCF', 'EBITDA', 'ROIC', 'Duration', 'Operating Leverage', 'Contango', 'Backwardation'];

export function scoreReadability(payload: { title: string; dek: string; body: string[]; counterpoint: string }): { score: number; dimensions: Record<string, number>; issues: string[] } {
  const body = payload.body.filter(Boolean);
  const paragraphs = body.length;
  const text = [payload.title, payload.dek, ...body, payload.counterpoint].join('\n');
  const sentences = text.split(/[。！？!?]/).map((s) => s.trim()).filter(Boolean);
  const lens = sentences.map((s) => s.length);
  const avg = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const max = lens.length ? Math.max(...lens) : 0;
  const longRatio = lens.length ? lens.filter((n) => n > 45).length / lens.length : 0;
  const variance = lens.length > 1 ? Math.sqrt(lens.reduce((a, b) => a + (b - avg) ** 2, 0) / lens.length) : 0;

  const issues: string[] = [];
  const first = body[0] ?? '';
  const firstNumbers = (first.match(/\d+(?:\.\d+)?/g) ?? []).length;
  let narrative = 20;
  if (payload.title.length < 8 || payload.title.length > 46) { narrative -= 5; issues.push('标题过长或过短'); }
  if (!payload.dek.trim()) { narrative -= 4; issues.push('缺少导语'); }
  if (first.length > 130 || firstNumbers > 3) { narrative -= 8; issues.push('开头堆数字或过长'); }

  let clarity = 20;
  if (avg > 42) { clarity -= 8; issues.push('平均句长偏长'); }
  if (longRatio > 0.3) { clarity -= 6; issues.push('长句比例偏高'); }
  if (max > 70) { clarity -= 4; issues.push('存在超长句'); }

  let accessibility = 20;
  for (const term of JARGON) {
    const at = text.indexOf(term);
    if (at < 0) continue;
    const around = text.slice(at, at + term.length + 24);
    if (!/[（(]|即|指的是|是指/.test(around)) { accessibility -= 5; issues.push(`术语未解释：${term}`); }
  }
  const acronyms = [...new Set((text.match(/\b[A-Z]{3,6}\b/g) ?? []))].filter((a) => !['SEC', 'CEO', 'CFO', 'GPU', 'AI', 'IPO', 'ETF', 'USA', 'FCF', 'EPS'].includes(a));
  if (acronyms.length > 2) { accessibility -= 5; issues.push('未解释缩写过多'); }

  let rhythm = 15;
  if (variance < 6) { rhythm -= 5; issues.push('句子节奏过于均匀'); }
  if (paragraphs < 3) { rhythm -= 4; issues.push('段落过少'); }
  if (body.some((p) => p.length > 320)) { rhythm -= 4; issues.push('存在超长段落'); }

  let flow = 15;
  if (paragraphs > 16) { flow -= 5; issues.push('段落过多'); }
  const firsts = body.map((p) => p.slice(0, 6));
  if (firsts.length !== new Set(firsts).size) { flow -= 4; issues.push('段落开头重复'); }

  let density = 10;
  for (const b of BOILER) if (text.includes(b)) { density -= 2; issues.push(`模板句：${b}`); }
  const dup = sentences.length ? 1 - new Set(sentences).size / sentences.length : 0;
  if (dup > 0.12) { density -= 4; issues.push('重复句比例偏高'); }

  const dimensions = { narrative: Math.max(0, narrative), clarity: Math.max(0, clarity), accessibility: Math.max(0, accessibility), rhythm: Math.max(0, rhythm), flow: Math.max(0, flow), density: Math.max(0, density) };
  const score = Math.round(dimensions.narrative + dimensions.clarity + dimensions.accessibility + dimensions.rhythm + dimensions.flow + dimensions.density);
  return { score, dimensions, issues };
}
