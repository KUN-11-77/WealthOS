import {api} from './api.js';
import {esc, icon, openSheet, closeSheet, bindSheetClose, toast, markdown, shortTime, debounce, domain, longDate} from './dom.js';

const VIEWS = {
  today: () => import('./views/today.js'),
  explore: () => import('./views/explore.js'),
  markets: () => import('./views/markets.js'),
  companies: () => import('./views/companies.js'),
  library: () => import('./views/library.js'),
  apps: () => import('./views/apps.js'),
  settings: () => import('./views/settings.js'),
};

const LABELS = {today: '今日', explore: '探索', markets: '市场', companies: '公司', library: '文库', apps: '应用', settings: '设置'};

const state = {
  view: 'today', quoteLang: 'zh', symbol: 'AAPL', libraryTab: 'reports', theme: 'system',
  explore: {q: '', topic: '', days: 7}, matrix: {group: 'books'},
};

let paletteData = null;
let paletteIndex = 0;
let paletteItems = [];
let rendered = 0;

const ctx = {
  state,
  navigate(path) {
    const next = `#/${path}`;
    if (location.hash === next) renderRoute();
    else location.hash = next;
  },
  setTheme(mode) {
    state.theme = mode;
    localStorage.setItem('wealthos.theme', mode);
    applyTheme(mode);
  },
  invalidate() {},
  openEvent: id => openEvent(id),
  openReport: id => openReport(id),
  openNote: id => openNote(id),
  composeNote: options => composeNote(options),
};

/* ------------------------------------------------------------------ theme */

const media = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(mode) {
  const resolved = mode === 'system' ? (media.matches ? 'dark' : 'light') : mode;
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]').setAttribute('content', resolved === 'dark' ? '#151517' : '#f5f5f7');
}
media.addEventListener('change', () => { if (state.theme === 'system') applyTheme('system'); });

/* ------------------------------------------------------------------ router */

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [view, ...rest] = raw.split('/');
  return {view: VIEWS[view] ? view : 'today', parts: rest.filter(Boolean)};
}

async function renderRoute() {
  const route = parseRoute();
  state.view = route.view;
  document.querySelectorAll('#nav button').forEach(btn => btn.classList.toggle('active', btn.dataset.view === route.view));
  document.getElementById('crumb').textContent = LABELS[route.view];
  document.title = `${LABELS[route.view]} · WealthOS`;
  const root = document.getElementById('view');
  root.innerHTML = `<div class="empty">载入中…</div>`;
  window.scrollTo({top: 0});
  const token = ++rendered;
  try {
    const module = await VIEWS[route.view]();
    if (token !== rendered) return;
    const routeArg = route.view === 'companies' ? {symbol: route.parts[0]} : route.view === 'library' ? {tab: route.parts[0]} : {};
    await module.render(root, ctx, routeArg);
  } catch (err) {
    if (token !== rendered) return;
    root.innerHTML = `<div class="page-head"><div><div class="eyebrow">Error</div><h1>无法载入</h1><p class="sub">${esc(err.message)}</p></div></div>
      <div class="empty"><strong>服务可能尚未完成首次采集</strong>${esc(err.message)}<div style="margin-top:12px"><button class="btn" onclick="location.reload()">重新载入</button></div></div>`;
  }
}

window.addEventListener('hashchange', renderRoute);

/* ----------------------------------------------------------------- palette */

const COMMANDS = [
  {id: 'go-today', label: '前往 今日', hint: '页面', icon: '⌂', run: () => ctx.navigate('today')},
  {id: 'go-explore', label: '前往 探索', hint: '页面', icon: '⌕', run: () => ctx.navigate('explore')},
  {id: 'go-markets', label: '前往 市场', hint: '页面', icon: '▥', run: () => ctx.navigate('markets')},
  {id: 'go-library', label: '前往 文库', hint: '页面', icon: '▤', run: () => ctx.navigate('library/reports')},
  {id: 'go-apps', label: '前往 应用', hint: '页面', icon: '▦', run: () => ctx.navigate('apps')},
  {id: 'quote-library', label: '浏览引言库', hint: '阅读', icon: '❝', run: () => ctx.navigate('library/quotes')},
  {id: 'quote-random', label: '随机一条引言', hint: '指令', icon: '❝', run: async () => { const quotes = await api.get('/api/curated/quotes'); state.quoteIndex = Math.floor(Math.random() * quotes.length); state.quoteLang = 'zh'; ctx.navigate('today'); }},
  {id: 'gen-briefing', label: '生成今日研究简报', hint: '指令', icon: '✦', run: async () => { toast('正在生成简报…'); const r = await api.post('/api/reports/generate', {kind: 'daily'}); toast(r.ai_status === 'ok' ? '简报已生成' : `规则简报：${r.reason}`); openReport(r.id); }},
  {id: 'sync-all', label: '同步新闻、行情与宏观', hint: '指令', icon: '↻', run: async () => { toast('同步中…'); const r = await api.post('/api/collect', {scope: 'all'}); toast(`新闻 ${r.news?.inserted ?? 0} 条 · 报价 ${r.quotes?.items?.length ?? 0} 个`); renderRoute(); }},
  {id: 'sec', label: '打开 SEC EDGAR', hint: '工具', icon: 'SEC', run: () => window.open('https://www.sec.gov/edgar/search/', '_blank', 'noopener')},
  {id: 'fred', label: '打开 FRED', hint: '工具', icon: 'FRED', run: () => window.open('https://fred.stlouisfed.org/', '_blank', 'noopener')},
  {id: 'tv', label: '打开 TradingView', hint: '工具', icon: 'TV', run: () => window.open('https://www.tradingview.com/', '_blank', 'noopener')},
];

function paletteGroups(query) {
  const q = query.trim().toLowerCase();
  const groups = [];
  if (!q) {
    groups.push({label: '页面', items: Object.entries(LABELS).filter(([k]) => k !== 'settings').map(([key, label]) => ({icon: '·', label: `前往 ${label}`, hint: '页面', run: () => ctx.navigate(key)}))});
    groups.push({label: '指令', items: COMMANDS.filter(c => c.id.includes('gen') || c.id.includes('sync')).map(toPalette)});
    groups.push({label: '工具', items: COMMANDS.filter(c => ['sec', 'fred', 'tv'].includes(c.id)).map(toPalette)});
    if (paletteData?.apps) groups.push({label: '应用', items: paletteData.apps.slice(0, 8).map(app => ({icon: app.name.slice(0, 2), label: app.name, hint: app.tier, run: () => window.open(app.scheme || app.url, '_blank', 'noopener')}))});
    if (paletteData?.companies) groups.push({label: '公司', items: paletteData.companies.map(c => ({icon: c.symbol.slice(0, 2), label: `${c.symbol} · ${c.name}`, hint: '公司', run: () => ctx.navigate(`companies/${c.symbol}`)}))});
    return groups.filter(g => g.items.length);
  }
  const match = (text) => text.toLowerCase().includes(q);
  groups.push({label: '指令', items: COMMANDS.filter(c => match(c.label)).map(toPalette)});
  if (paletteData?.apps) groups.push({label: '应用', items: paletteData.apps.filter(a => match(a.name) || match(a.category)).slice(0, 6).map(app => ({icon: app.name.slice(0, 2), label: app.name, hint: app.tier, run: () => window.open(app.scheme || app.url, '_blank', 'noopener')}))});
  if (paletteData?.companies) groups.push({label: '公司', items: paletteData.companies.filter(c => match(c.symbol) || match(c.name)).map(c => ({icon: c.symbol.slice(0, 2), label: `${c.symbol} · ${c.name}`, hint: '公司', run: () => ctx.navigate(`companies/${c.symbol}`)}))});
  if (paletteData?.reading) groups.push({label: '阅读', items: paletteData.reading.filter(r => match(r.title) || match(r.author || '')).slice(0, 6).map(r => ({icon: '书', label: r.title, hint: r.author || '', run: () => window.open(r.url, '_blank', 'noopener')}))});
  if (paletteData?.articles) groups.push({label: '文章', items: paletteData.articles.slice(0, 6).map(a => ({icon: '文', label: a.title, hint: a.source, run: () => openEvent(a.id)}))});
  return groups.filter(g => g.items.length);
}

const toPalette = command => ({icon: command.icon, label: command.label, hint: command.hint, run: command.run});

function paintPalette(query = '') {
  const groups = paletteGroups(query);
  paletteItems = groups.flatMap(g => g.items);
  paletteIndex = Math.min(paletteIndex, Math.max(0, paletteItems.length - 1));
  const container = document.getElementById('paletteResults');
  let cursor = 0;
  container.innerHTML = groups.map(group => `
    <div class="group">${esc(group.label)}</div>
    ${group.items.map(item => {
      const idx = cursor++;
      return `<button class="item" data-idx="${idx}"><span class="ic">${esc(item.icon || '·')}</span><span class="lbl">${esc(item.label)}</span><span class="hint">${esc(item.hint || '')}</span></button>`;
    }).join('')}`).join('') || `<div class="empty" style="border:0">没有匹配项</div>`;
  document.getElementById('paletteCount').textContent = `${paletteItems.length} 项`;
  container.querySelectorAll('[data-idx]').forEach(node => {
    node.addEventListener('click', () => runPalette(Number(node.dataset.idx)));
    node.addEventListener('mousemove', () => { paletteIndex = Number(node.dataset.idx); highlight(); });
  });
  highlight();
}

function highlight() {
  document.querySelectorAll('#paletteResults .item').forEach((node, i) => node.classList.toggle('selected', i === paletteIndex));
  document.querySelector('#paletteResults .item.selected')?.scrollIntoView({block: 'nearest'});
}

function runPalette(index) {
  const item = paletteItems[index];
  if (!item) return;
  closePalette();
  Promise.resolve(item.run()).catch(err => toast(err.message, 'error'));
}

async function openPalette() {
  document.getElementById('paletteOverlay').hidden = false;
  const input = document.getElementById('paletteInput');
  input.value = '';
  paletteIndex = 0;
  paintPalette('');
  input.focus();
  if (!paletteData) {
    paletteData = {};
    api.get('/api/applications').then(apps => { paletteData.apps = apps; if (!document.getElementById('paletteOverlay').hidden) paintPalette(input.value); }).catch(() => {});
    api.get('/api/companies').then(list => { paletteData.companies = list; }).catch(() => {});
    const matrix = await api.get('/api/reading-matrix').catch(() => ({}));
    paletteData.reading = Object.values(matrix).flat().slice(0, 60);
  }
}

function closePalette() {
  document.getElementById('paletteOverlay').hidden = true;
}

/* -------------------------------------------------------------------- sheet */

async function openReport(id) {
  const report = await api.get(`/api/reports/${id}`);
  const body = String(report.body || '').replace(/^#\s+[^\n]*\n+/, '');
  openSheet({
    kicker: report.kind === 'daily' ? '每日研究简报' : report.kind === 'weekly' ? '每周研究' : report.kind === 'event' ? '事件研究' : '研究记录',
    title: report.title,
    meta: `<span>${esc(shortTime(report.created_at))}</span><span>·</span><span>${esc(report.ai_status === 'ok' ? `DeepSeek / ${report.model || ''}` : '规则模板')}</span>`,
    html: `<div class="prose">${markdown(body)}</div>`,
    actions: [
      {label: `${icon('note')} 复制为 Markdown`, onClick: async () => { await navigator.clipboard.writeText(body); toast('已复制'); }},
      {label: `${icon('trash')} 删除`, onClick: async () => { if (!confirm('删除这份报告？此操作不可撤销。')) return; await api.del(`/api/reports/${id}`); closeSheet(); toast('已删除'); renderRoute(); }},
    ],
  });
}

async function openNote(id) {
  const notes = await api.get('/api/notes');
  const note = notes.find(n => n.id === id);
  if (!note) return toast('笔记不存在', 'error');
  const node = openSheet({
    kicker: '笔记',
    title: note.title,
    meta: `<span>${esc(shortTime(note.updated_at))}</span>${note.symbol ? `<span>·</span><span>${esc(note.symbol)}</span>` : ''}${note.context ? `<span>·</span><a href="${esc(note.context)}" target="_blank" rel="noopener">来源</a>` : ''}`,
    html: `<textarea id="noteBody" style="width:100%;min-height:320px;border:1px solid var(--border);border-radius:8px;padding:12px;background:var(--surface);line-height:1.7">${esc(note.body)}</textarea>`,
    actions: [
      {label: '保存', primary: true, onClick: async () => { await api.put(`/api/notes/${id}`, {body: node.querySelector('#noteBody').value}); toast('已保存'); }},
      {label: '删除', onClick: async () => { if (!confirm('删除这条笔记？')) return; await api.del(`/api/notes/${id}`); closeSheet(); toast('已删除'); renderRoute(); }},
    ],
  });
}

function composeNote({symbol = null, kind = 'note', title = ''} = {}) {
  const node = openSheet({
    kicker: kind === 'research' ? '研究记录' : '新建笔记',
    title: kind === 'research' ? `${symbol || ''} 研究记录` : '新建笔记',
    html: `
      <input id="noteTitle" value="${esc(title)}" placeholder="标题" style="width:100%;border:1px solid var(--border);border-radius:7px;padding:9px 11px;background:var(--surface);font-size:14px;margin-bottom:10px">
      <textarea id="noteBody" placeholder="正文。支持 Markdown；保存后可在文库与 Obsidian 中查看。" style="width:100%;min-height:300px;border:1px solid var(--border);border-radius:8px;padding:12px;background:var(--surface);line-height:1.7"></textarea>`,
    actions: [{label: '保存', primary: true, onClick: async () => {
      const body = node.querySelector('#noteBody').value.trim();
      if (!body) return toast('内容不能为空', 'error');
      await api.post('/api/notes', {title: node.querySelector('#noteTitle').value.trim() || undefined, body, kind, symbol});
      closeSheet(); toast('已保存'); renderRoute();
    }}],
  });
  node.querySelector('#noteBody').focus();
}

async function openEvent(id) {
  const {openEvent: open} = await import('./views/explore.js');
  await open(id, ctx);
}

/* --------------------------------------------------------------------- init */

function bindChrome() {
  document.getElementById('openPalette').addEventListener('click', openPalette);
  document.getElementById('themeToggle').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    ctx.setTheme(next);
    api.post('/api/settings', {theme: next}).catch(() => {});
  });
  document.getElementById('refreshView').addEventListener('click', renderRoute);

  const overlay = document.getElementById('paletteOverlay');
  const input = document.getElementById('paletteInput');
  input.addEventListener('input', debounce(async () => {
    const q = input.value.trim();
    if (q.length >= 2) {
      try {
        const result = await api.get(`/api/search?q=${encodeURIComponent(q)}`);
        paletteData = {...paletteData, ...result, reading: result.reading.length ? result.reading : paletteData?.reading, articles: result.events};
      } catch {}
    }
    paletteIndex = 0;
    paintPalette(input.value);
  }, 200));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteIndex = Math.min(paletteItems.length - 1, paletteIndex + 1); highlight(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIndex = Math.max(0, paletteIndex - 1); highlight(); }
    else if (e.key === 'Enter') { e.preventDefault(); runPalette(paletteIndex); }
    else if (e.key === 'Escape') { closePalette(); }
  });
  overlay.addEventListener('click', e => { if (e.target === overlay) closePalette(); });
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('paletteOverlay').hidden ? openPalette() : closePalette(); }
  });
  bindSheetClose();
}

async function pollHealth() {
  try {
    await api.get('/api/health');
    document.getElementById('conn').classList.remove('offline');
    document.querySelector('#conn span').textContent = '本机服务运行中';
  } catch {
    document.getElementById('conn').classList.add('offline');
    document.querySelector('#conn span').textContent = '服务已断开';
  }
  try {
    const status = await api.get('/api/status');
    document.getElementById('sideMeta').innerHTML = `${status.counts.events} 条事件 · ${status.counts.reports} 份报告<br>${status.sources.enabled} 个来源启用 · v${esc(status.version)}`;
  } catch {}
}

async function init() {
  const saved = localStorage.getItem('wealthos.theme');
  state.theme = saved || 'system';
  applyTheme(state.theme);
  bindChrome();
  try {
    if (!saved) {
      const settings = await api.get('/api/settings');
      state.theme = settings.theme || 'system';
      applyTheme(state.theme);
    }
  } catch {}
  await renderRoute();
  pollHealth();
  setInterval(pollHealth, 30000);
}

init();
