/** FRED macro series via public CSV export. */
import { fetchText } from '../http.ts';

export type MacroPoint = { date: string; value: number | null };

export async function fetchFredSeries(seriesId: string): Promise<MacroPoint[]> {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`;
  const csv = await fetchText(url, { timeoutMs: 20_000 });
  const lines = csv.trim().split('\n');
  if (lines.length < 2) return [];
  const points: MacroPoint[] = [];
  for (const line of lines.slice(1)) {
    const [date, raw] = line.split(',');
    if (!date) continue;
    const value = raw && raw !== '.' ? Number(raw) : null;
    points.push({ date, value: Number.isFinite(value as number) ? (value as number) : null });
  }
  return points;
}
