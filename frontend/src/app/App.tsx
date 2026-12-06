import { Component, useEffect, useState, type ReactNode } from 'react';
import { useRoute } from './router.ts';
import { CommandPalette } from '../shared/navigation/CommandPalette.tsx';
import { TodayPage } from '../modules/today/TodayPage.tsx';
import { NewsPage } from '../modules/news/NewsPage.tsx';
import { MarketsPage } from '../modules/markets/MarketsPage.tsx';
import { DossierPage } from '../modules/research/DossierPage.tsx';
import { LibraryPage } from '../modules/library/LibraryPage.tsx';
import { LearnPage } from '../modules/learn/LearnPage.tsx';
import { AcademyPage } from '../modules/academy/AcademyPage.tsx';
import { DailyPage } from '../modules/daily/DailyPage.tsx';
import { SettingsPage } from '../modules/settings/SettingsPage.tsx';
import { OpsPage } from '../modules/settings/OpsPage.tsx';
import { PreviewPage } from '../modules/daily/PreviewPage.tsx';
import { useCommand } from '../shared/api/useCommand.ts';
import { Icon, type IconName } from '../shared/design-system/icons.tsx';
import { BrandMark } from '../shared/design-system/brand.tsx';
import type { SystemStatus } from '../shared/api/types.ts';

const NAV: Array<{ key: string; label: string; icon: IconName }> = [
  { key: 'today', label: '今日', icon: 'today' },
  { key: 'paper', label: '商业日报', icon: 'news' },
  
  { key: 'academy', label: '知识学院', icon: 'bookmark' },
  { key: 'research', label: '研究档案', icon: 'research' },
  { key: 'knowledge', label: '图书馆', icon: 'knowledge' },
  { key: 'ops', label: '运营', icon: 'settings' },
];

const TITLES: Record<string, string> = {
  today: '今日', paper: '商业日报', news: '资讯', learn: '学习', academy: '知识学院', markets: '市场', research: '研究档案', knowledge: '图书馆', ops: '运营', settings: '设置与数据源', preview: '审稿样稿',
};

export class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="page">
          <div className="err" role="alert">
            <strong>界面渲染失败</strong>
            <div className="small" style={{ marginTop: 6 }}>{this.state.error.message}</div>
            <button className="btn sm" style={{ marginTop: 10 }} onClick={() => window.location.reload()}>重新加载</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const { segments, query, navigate } = useRoute();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [theme, setTheme] = useState<string>(() => {
    const fromUrl = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('theme');
    if (fromUrl === 'dark' || fromUrl === 'light') return fromUrl;
    const saved = localStorage.getItem('wealthos.theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  const known = ['today', 'paper', 'news', 'learn', 'academy', 'markets', 'research', 'knowledge', 'ops', 'settings', 'preview'];
  const section = known.includes(segments[0] ?? '') ? segments[0] : 'today';
  const param = segments[1];
  const status = useCommand<SystemStatus>('system.status');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('wealthos.theme', theme);
  }, [theme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      }
      if (e.key === 'Escape') setPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sourcesOk = status.data ? status.data.sources.filter((s) => s.lastStatus === 'ok').length : 0;
  const sourcesTotal = status.data?.sources.length ?? 0;

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <div className="brand-logo"><BrandMark size={28} /></div>
          <div className="brand-text">
            <div className="brand-name">WealthOS</div>
            <div className="brand-sub">An Intelligent Business & Knowledge Platform</div>
          </div>
        </div>

        <nav className="nav" aria-label="主导航">
          <div className="nav-label">工作区</div>
          {NAV.slice(0, 5).map((item) => (
            <button
              key={item.key}
              className="nav-item"
              aria-current={section === item.key ? 'page' : undefined}
              aria-label={item.label}
              onClick={() => navigate(`#/${item.key}`)}
            >
              <Icon name={item.icon} size={15} className="glyph" />
              <span className="lbl">{item.label}</span>
            </button>
          ))}
          <div className="nav-label">系统</div>
          <button className="nav-item" aria-current={section === 'settings' ? 'page' : undefined} aria-label="设置" onClick={() => navigate('#/settings')}>
            <Icon name="settings" size={15} className="glyph" />
            <span className="lbl">设置</span>
          </button>
        </nav>

        <div className="rail-foot">
          <button
            className="nav-item"
            aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
          >
            <Icon name={theme === 'light' ? 'moon' : 'sun'} size={15} className="glyph" />
            <span className="lbl">{theme === 'light' ? '深色模式' : '浅色模式'}</span>
          </button>
          <div className="hint tiny faint row" style={{ gap: 6, padding: '0 10px' }}>
            <span className={`status-dot ${sourcesOk === sourcesTotal && sourcesTotal > 0 ? '' : sourcesTotal === 0 ? 'warn' : 'warn'}`} />
            <span>{sourcesTotal ? `来源 ${sourcesOk}/${sourcesTotal} 已连接` : '来源未初始化'}</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumbs">
            <span>WealthOS</span>
            <span>/</span>
            <b>{TITLES[section] ?? '今日'}</b>
            {section === 'research' && param ? <><span>/</span><span>{param}</span></> : null}
          </div>
          <div className="topbar-actions">
            <button className="btn ghost sm" onClick={() => setPaletteOpen(true)} aria-label="打开命令面板">
              <Icon name="search" size={13} />
              <span className="kbd">⌘K</span>
            </button>
            <button className="btn sm" onClick={() => status.reload()}>状态</button>
          </div>
        </header>

        {section === 'today' ? <TodayPage /> : null}
        {section === 'news' ? (
          <NewsPage
            initialArticle={query.get('article') ?? undefined}
            initialTab={query.get('tab') ?? undefined}
            initialEvent={query.get('event') ?? undefined}
          />
        ) : null}
        {section === 'markets' ? (
          <MarketsPage navigate={navigate} initialSymbol={param} initialTab={query.get('tab') ?? undefined} />
        ) : null}
        {section === 'research' ? (
          <DossierPage symbol={param ?? 'NVDA'} />
        ) : null}
        {section === 'paper' ? <DailyPage /> : null}
        {section === 'academy' ? <AcademyPage initialConcept={query.get('concept') ?? undefined} /> : null}
        {section === 'learn' ? <LearnPage initialId={param} initialMode={query.get('mode') ?? undefined} initialConcept={query.get('concept') ?? undefined} /> : null}
        {section === 'knowledge' ? <LibraryPage /> : null}
        {section === 'ops' ? <OpsPage /> : null}
        {section === 'preview' ? <PreviewPage /> : null}
        {section === 'settings' ? <SettingsPage /> : null}
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} navigate={navigate} />
    </div>
  );
}
