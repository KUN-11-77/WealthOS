import { useEffect, useMemo, useRef, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';

type SearchResult = {
  articles: Array<{ id: string; title: string; source: string; publishedAt: string | null; url: string }>;
  companies: Array<{ id: string; name: string; ticker: string | null }>;
  notes: Array<{ id: string; title: string }>;
};

type Item = { id: string; label: string; sub?: string; group: string; to: string };

const NAV: Item[] = [
  { id: 'nav-today', label: '今日 Today', group: '前往', to: '#/today' },
  { id: 'nav-news', label: '资讯 News', group: '前往', to: '#/news' },
  { id: 'nav-markets', label: '市场 Markets', group: '前往', to: '#/markets' },
  { id: 'nav-research', label: '研究 Research', group: '前往', to: '#/research' },
  { id: 'nav-knowledge', label: '知识 Knowledge', group: '前往', to: '#/knowledge' },
  { id: 'nav-settings', label: '设置与数据源', group: '前往', to: '#/settings' },
];

export function CommandPalette({ open, onClose, navigate }: { open: boolean; onClose: () => void; navigate: (to: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      restoreRef.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setResults(null);
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      restoreRef.current?.focus?.();
    }
  }, [open]);

  useEffect(() => {
    if (!query.trim()) {
      setResults(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      cmd<SearchResult>('search.query', { q: query.trim() })
        .then((r) => alive && setResults(r))
        .catch(() => alive && setResults(null));
    }, 140);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  const items = useMemo<Item[]>(() => {
    const navMatches = NAV.filter((n) => !query.trim() || n.label.toLowerCase().includes(query.trim().toLowerCase()));
    const out: Item[] = [...navMatches];
    if (results) {
      for (const c of results.companies.slice(0, 5)) {
        out.push({
          id: `co-${c.id}`,
          label: c.name,
          sub: c.ticker ?? undefined,
          group: '公司',
          to: `#/research/${c.ticker ?? c.id}`,
        });
      }
      for (const a of results.articles.slice(0, 6)) {
        out.push({ id: `ar-${a.id}`, label: a.title, sub: a.source, group: '文章', to: `#/news?article=${a.id}` });
      }
      for (const n of results.notes.slice(0, 4)) {
        out.push({ id: `nt-${n.id}`, label: n.title, group: '笔记', to: `#/knowledge?note=${n.id}` });
      }
    }
    return out;
  }, [query, results]);

  useEffect(() => setActive(0), [items.length]);

  if (!open) return null;

  const grouped = items.reduce<Record<string, Item[]>>((acc, item) => {
    (acc[item.group] ??= []).push(item);
    return acc;
  }, {});

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
    if (event.key === 'Tab') {
      // Keep keyboard focus inside the dialog (no aria-modal without a focus trap).
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('input, button, [tabindex]:not([tabindex="-1"])');
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((a) => Math.min(a + 1, items.length - 1));
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    }
    if (event.key === 'Enter' && items[active]) {
      navigate(items[active].to);
      onClose();
    }
  };

  let index = -1;
  return (
    <div className="overlay" onMouseDown={onClose} role="presentation">
      <div className="palette" ref={dialogRef} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="命令面板">
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="搜索公司、文章、笔记，或跳转页面…"
          aria-label="搜索"
        />
        <div className="palette-results">
          {Object.entries(grouped).map(([group, groupItems]) => (
            <div key={group}>
              <div className="palette-group">{group}</div>
              {groupItems.map((item) => {
                index += 1;
                const isActive = index === active;
                return (
                  <button
                    key={item.id}
                    className="palette-item"
                    data-active={isActive}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => {
                      navigate(item.to);
                      onClose();
                    }}
                  >
                    <span className="clamp-2">{item.label}</span>
                    {item.sub ? <span className="sub">{item.sub}</span> : null}
                  </button>
                );
              })}
            </div>
          ))}
          {!items.length ? (
            <div className="palette-group" style={{ padding: '18px 12px' }}>
              没有匹配结果。换一个关键词，或先运行数据同步。
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
