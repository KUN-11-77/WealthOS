import {esc, icon, shortTime, openSheet, toast, markdown, domain, sourceLine, sourceDetail} from '../dom.js';
import {api} from '../api.js';

export const title = '文库';

const TABS = [
  {key: 'reports', label: '研究档案'},
  {key: 'notes', label: '笔记与划线'},
  {key: 'matrix', label: '阅读矩阵'},
  {key: 'quotes', label: '引言库'},
];

const TAG_LABELS = {
  'capital-allocation': '资本配置', risk: '风险', psychology: '心理', 'circles-of-competence': '能力圈',
  'long-term': '长期', incentives: '激励', 'margin-of-safety': '安全边际', competition: '竞争',
  innovation: '创新', management: '管理', uncertainty: '不确定', reading: '阅读',
};
const tagLabel = tag => TAG_LABELS[tag] || tag;

const GROUPS = [
  {key: 'books', label: '书籍', hint: '12 本核心著作'},
  {key: 'letters', label: '一手材料', hint: '股东信、备忘录、演讲'},
  {key: 'cases', label: '企业案例', hint: '10 个公司'},
  {key: 'courses', label: '公开课', hint: '5 门课程'},
  {key: 'masters', label: '大师', hint: '10 位实践者'},
  {key: 'sources', label: '信息源', hint: '10 个原始入口'},
];

export async function render(root, ctx, route) {
  const tab = route?.tab || ctx.state.libraryTab || 'reports';
  ctx.state.libraryTab = tab;
  root.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Library</div><h1>文库</h1><p class="sub">研究档案、笔记、阅读矩阵与引言库；出处与核验状态如实标注</p></div></div>
    <div class="tabs">
      ${TABS.map(t => `<button data-tab="${t.key}" class="${tab === t.key ? 'active' : ''}">${t.label}</button>`).join('')}
    </div>
    <div id="libBody"></div>
  `;
  root.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => ctx.navigate(`library/${btn.dataset.tab}`)));
  const body = root.querySelector('#libBody');
  if (tab === 'reports') await renderReports(body, ctx);
  else if (tab === 'notes') await renderNotes(body, ctx);
  else if (tab === 'quotes') await renderQuotes(body, ctx);
  else await renderMatrix(body, ctx);
}

async function renderQuotes(body, ctx) {
  const quotes = await api.get('/api/curated/quotes');
  const state = ctx.state.quoteLib ||= {q: '', tag: 'all', type: 'all'};
  const curatedCount = quotes.filter(q => q.provenance !== 'wikiquote').length;
  const tags = [...new Set(quotes.flatMap(q => q.tags || []))].sort();
  body.innerHTML = `
    <div class="quote-filters">
      <label class="search-field">${icon('search')}<input id="quoteQ" type="search" placeholder="搜索原文、译文、作者或出处…" value="${esc(state.q)}" autocomplete="off"></label>
      <button class="chip ${state.tag === 'all' ? 'active' : ''}" data-qtag="all">全部 ${quotes.length}（${curatedCount} 已核）</button>
      <button class="chip ${state.type === 'all' ? 'active' : ''}" data-qtype="all">全部类型</button>
      <button class="chip ${state.type === 'quote' ? 'active' : ''}" data-qtype="quote">名言</button>
      <button class="chip ${state.type === 'excerpt' ? 'active' : ''}" data-qtype="excerpt">著作节选</button>
      ${tags.map(tag => `<button class="chip ${state.tag === tag ? 'active' : ''}" data-qtag="${esc(tag)}">${esc(tagLabel(tag))}</button>`).join('')}
    </div>
    <div id="quoteList"></div>
    <p class="faint" style="font-size:10.5px;margin-top:14px;line-height:1.6">已核条目来自公开信件、书与演讲；标为 Wikiquote 的条目来自 Wikiquote（CC BY-SA）自动导入，未逐字核对原始出处，仅作研究索引。</p>
  `;
  const list = body.querySelector('#quoteList');
  const paint = () => {
    const q = state.q.trim().toLowerCase();
    const rows = quotes
      .map((item, index) => ({item, index}))
      .filter(({item}) => state.tag === 'all' || (item.tags || []).includes(state.tag))
      .filter(({item}) => state.type === 'all' || (item.type || 'quote') === state.type)
      .filter(({item}) => !q || `${item.text_zh} ${item.text_en} ${item.author} ${item.source}`.toLowerCase().includes(q));
    const shown = rows.slice(0, 300);
    list.innerHTML = rows.length ? shown.map(({item, index}) => `
      <button class="quote-item" data-quote="${index}">
        <span class="qt">${esc(item.text_zh.length > 240 ? `${item.text_zh.slice(0, 238)}…` : item.text_zh)}</span>
        <span class="side">${item.provenance === 'wikiquote' ? 'Wikiquote' : item.verified === false ? '出处待核' : '已核'}</span>
        <span class="qm"><b>${esc(item.author)}</b>${item.work ? `<span>《${esc(item.work)}》</span>` : ''}<span>${esc(sourceDetail(item))}</span><span class="tagline">${item.type === 'excerpt' ? '<span class="badge accent">节选</span>' : ''}${(item.tags || []).map(t => `<span class="badge">${esc(tagLabel(t))}</span>`).join('')}</span></span>
      </button>`).join('') + (rows.length > 300 ? `<div class="empty">显示前 300 / ${rows.length} 条，用搜索或标签进一步缩小范围</div>` : '') : '<div class="empty">没有匹配的引言</div>';
    list.querySelectorAll('[data-quote]').forEach(node => node.addEventListener('click', () => openQuote(quotes, Number(node.dataset.quote), ctx)));
  };
  paint();
  body.querySelector('#quoteQ').addEventListener('input', e => { state.q = e.target.value; paint(); });
  body.querySelectorAll('[data-qtag]').forEach(btn => btn.addEventListener('click', () => {
    state.tag = btn.dataset.qtag;
    body.querySelectorAll('[data-qtag]').forEach(b => b.classList.toggle('active', b === btn));
    paint();
  }));
  body.querySelectorAll('[data-qtype]').forEach(btn => btn.addEventListener('click', () => {
    state.type = btn.dataset.qtype;
    body.querySelectorAll('[data-qtype]').forEach(b => b.classList.toggle('active', b === btn));
    paint();
  }));
}

function openQuote(quotes, index, ctx) {
  const item = quotes[index];
  const node = openSheet({
    kicker: '引言库',
    title: item.author,
    meta: `<span>${esc(sourceDetail(item))}</span><span>·</span><span>${item.verified === false ? '出处待核（广为引用，未逐字核对原件）' : '出处可核'}</span>`,
    html: `
      <div class="prose"><blockquote>${esc(item.text_zh)}</blockquote>${item.text_en ? `<p class="faint" style="font-family:var(--font-ui);font-size:12px">${esc(item.text_en)}</p>` : ''}</div>
      <p style="font-size:12px;color:var(--text-secondary);line-height:1.7;margin-top:18px">${esc(item.note || '')}</p>
      <div style="display:flex;gap:6px;margin-top:12px">${(item.tags || []).map(t => `<span class="badge">${esc(tagLabel(t))}</span>`).join('')}</div>`,
    actions: [
      {label: '在今日展示', primary: true, onClick: () => { ctx.state.quoteIndex = index; ctx.state.quoteLang = 'zh'; ctx.navigate('today'); }},
      {label: '复制原文与译文', onClick: async () => { await navigator.clipboard.writeText(`${item.text_en ? `${item.text_en}\n\n` : ''}${item.text_zh}\n— ${item.author}, ${item.source}`); toast('已复制'); }},
    ],
  });
  node.querySelector('[data-action="0"]').addEventListener('click', () => node.querySelector('[data-sheet-close]')?.click());
}

async function renderReports(body, ctx) {
  const reports = await api.get('/api/reports');
  body.innerHTML = `<section class="card">
    ${reports.length ? reports.map(r => `
      <button class="report-row" data-report="${r.id}">
        <span class="ico">${icon(r.kind === 'event' ? 'search' : 'doc')}</span>
        <span><b>${esc(r.title)}</b><small>${esc(shortTime(r.created_at))} · ${r.kind === 'daily' ? '每日简报' : r.kind === 'weekly' ? '每周研究' : r.kind === 'event' ? '事件研究' : '研究记录'}${r.ai_status === 'ok' ? ' · DeepSeek' : r.ai_status === 'fallback' ? ' · 规则模板' : ''}</small></span>
        <span class="badge ${r.ai_status === 'ok' ? 'accent' : ''}">${esc(r.model || r.ai_status || '')}</span>
      </button>`).join('') : '<div class="empty"><strong>还没有研究档案</strong>在今日生成简报，或对一条事件发起 AI 研究</div>'}
  </section>`;
  body.querySelectorAll('[data-report]').forEach(btn => btn.addEventListener('click', () => ctx.openReport(Number(btn.dataset.report))));
}

async function renderNotes(body, ctx) {
  const notes = await api.get('/api/notes');
  body.innerHTML = `
    <div class="toolbar-filters"><button class="btn primary" id="newNote">${icon('plus')} 新建笔记</button><span class="muted" style="font-size:11.5px">${notes.length} 条 · 本地 SQLite</span></div>
    <section class="card">
      ${notes.length ? notes.map(n => `
        <button class="report-row" data-note="${n.id}">
          <span class="ico">${icon('note')}</span>
          <span><b>${esc(n.title)}</b><small>${esc(shortTime(n.updated_at))} · ${esc(n.kind)}${n.symbol ? ` · ${esc(n.symbol)}` : ''}</small></span>
          <span class="badge">${esc((n.body || '').slice(0, 26))}…</span>
        </button>`).join('') : '<div class="empty"><strong>还没有笔记</strong>在事件详情、报告阅读器或公司页保存第一条</div>'}
    </section>
  `;
  body.querySelector('#newNote').addEventListener('click', () => ctx.composeNote({kind: 'note'}));
  body.querySelectorAll('[data-note]').forEach(btn => btn.addEventListener('click', () => ctx.openNote(Number(btn.dataset.note))));
}

async function renderMatrix(body, ctx) {
  const matrix = await api.get('/api/reading-matrix');
  const state = ctx.state.matrix ||= {group: 'books'};
  const group = GROUPS.find(g => g.key === state.group) || GROUPS[0];
  const items = matrix[group.key] || [];
  body.innerHTML = `
    <div class="toolbar-filters">
      ${GROUPS.map(g => `<button class="chip ${g.key === group.key ? 'active' : ''}" data-group="${g.key}">${g.label} <span class="faint">${(matrix[g.key] || []).length}</span></button>`).join('')}
      <span style="flex:1"></span>
      <button class="btn small" id="checkLinks">${icon('link')} 核验本组链接</button>
    </div>
    <div class="matrix-grid">
      ${items.map(item => {
        const status = item.check?.status;
        return `<div class="card matrix-item">
          <div><div class="t">${esc(item.title)}</div><div class="a">${esc(item.author || '')}${item.year ? ` · ${item.year}` : ''}</div></div>
          <div class="check ${status === 'ok' ? 'ok' : status === 'broken' ? 'bad' : ''}"><i></i>${status === 'ok' ? '可达' : status === 'blocked' ? '访问受限' : status === 'unreachable' ? '无法连接' : status === 'broken' ? '链接失效' : '未核验'}</div>
          <div class="n">${esc(item.note || '')}</div>
          <div style="grid-column:1/-1;display:flex;justify-content:flex-end"><a class="btn small ghost" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(domain(item.url))} ${icon('external')}</a></div>
        </div>`;
      }).join('')}
    </div>
    <p class="faint" style="font-size:11px;margin-top:12px">链接只做可达性检查（HTTP 状态）。访问受限/无法连接通常意味着站点阻止自动请求，不代表链接失效；未核验 ≠ 无效。</p>
  `;
  body.querySelectorAll('[data-group]').forEach(btn => btn.addEventListener('click', () => { state.group = btn.dataset.group; renderMatrix(body, ctx); }));
  body.querySelector('#checkLinks').addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `${icon('link')} 检查中…`;
    try {
      const result = await api.post('/api/links/check', {urls: items.map(i => i.url).slice(0, 12)});
      toast(`已检查 ${result.checked} 个链接`);
      await renderMatrix(body, ctx);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}
