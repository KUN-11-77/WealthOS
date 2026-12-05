/** Extract a publisher-declared preview image (og:image / twitter:image) from a page. */
import { fetchText } from '../http.ts';

const MAX_BYTES = 400_000;

export function extractOgImage(html: string, baseUrl: string): string | null {
  const head = html.slice(0, MAX_BYTES);
  const patterns = [
    /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
  ];
  for (const pattern of patterns) {
    const match = head.match(pattern);
    if (!match) continue;
    const raw = match[1].replace(/&amp;/g, '&').trim();
    try {
      const url = new URL(raw, baseUrl);
      if (url.protocol !== 'https:') return null;
      return url.toString();
    } catch {
      return null;
    }
  }
  return null;
}

export async function fetchPreviewImage(url: string): Promise<string | null> {
  try {
    const html = await fetchText(url, { timeoutMs: 8_000, headers: { accept: 'text/html' } });
    return extractOgImage(html, url);
  } catch {
    return null;
  }
}
