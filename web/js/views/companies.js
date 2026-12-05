import {esc, icon, price, pct, deltaClass, shortTime, money, openSheet, markdown, toast, domain} from '../dom.js';
import {api} from '../api.js';

export const title = '公司';

export async function render(root, ctx, route) {
  const list = await api.get('/api/companies');
  const symbol = route?.symbol || ctx.state.symbol || 'AAPL';
  ctx.state.symbol = symbol;
  const data = await api.get(`/api/companies/${symbol}`);

  root.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Companies</div><h1>公司</h1><p class="sub">行情、披露、财务与本站研究，围绕一个 ticker 对齐</p></div></div>
    <div class="company-nav">
      ${list.map(c => `<button data-symbol="${esc(c.symbol)}" class="${c.symbol === symbol ? 'active' : ''}">${esc(c.symbol)}</button>`).join('')}
    </div>

    <section class="card company-hero">
      <div>
        <div class="name">${esc(data.name)} <span class="sym">${esc(data.symbol)} · ${esc(data.sector || '')}</span></div>
        <div class="price num">${price(data.quote?.price)}</div>
        <div class="status">${data.quote ? `${esc(data.quote.market_status || '')} · 来源时间 ${esc(data.quote.trade_at)} · 采集 ${esc(shortTime(data.quote.captured_at))}` : '暂无报价，点击右侧刷新'}</div>
      </div>
      <div class="hero-right">
        <span class="delta num ${deltaClass(data.quote?.change_pct)}" style="font-size:15px">${pct(data.quote?.change_pct)}</span>
        <div style="display:flex;gap:6px">
          <button class="btn small" id="refreshFilings">${icon('refresh')} 更新披露</button>
          <button class="btn small" id="refreshFinancials">${icon('refresh')} 更新财务</button>
          <button class="btn small" id="newResearch">${icon('note')} 新建研究</button>
        </div>
      </div>
    </section>

    <div class="company-grid">
      <div style="display:grid;gap:16px">
        <section class="card">
          <div class="card-head"><h3>SEC 财务（10-K，按财年）</h3><span class="meta">${data.financials.length ? `最近 ${data.financials.length} 个财年` : '尚未拉取'}</span></div>
          ${data.financials.length ? `<div class="table-wrap"><table class="data">
            <thead><tr><th>项目（USD）</th>${data.financials.map(f => `<th class="r">${esc(f.period_ending)}</th>`).join('')}</tr></thead>
            <tbody>
              ${[['revenue', '收入'], ['operating_income', '经营利润'], ['net_income', '净利润'], ['operating_cash', '经营现金流'], ['capex', '资本开支'], ['assets', '总资产'], ['liabilities', '总负债'], ['cash', '现金及等价物']].map(([key, label]) => `
                <tr><td>${label}</td>${data.financials.map(f => `<td class="r">${money(f[key])}</td>`).join('')}</tr>`).join('')}
            </tbody>
          </table></div>` : `<div class="empty" style="border:0"><strong>没有财务数据</strong>点击“更新财务”从 SEC XBRL companyfacts 拉取</div>`}
        </section>

        <section class="card">
          <div class="card-head"><h3>相关新闻</h3><span class="meta">按公司名匹配，未做实体消歧</span></div>
          ${data.events.length ? data.events.map(e => `
            <button class="headline" data-event="${e.id}" style="grid-template-columns:minmax(0,1fr) auto">
              <span><span class="title">${esc(e.title)}</span><span class="meta"><span class="source">${esc(e.source)}</span></span></span>
              <span class="time">${esc(shortTime(e.published))}</span>
            </button>`).join('') : '<div class="empty" style="border:0">暂无匹配新闻</div>'}
        </section>
      </div>

      <div style="display:grid;gap:16px">
        <section class="card">
          <div class="card-head"><h3>原始披露</h3><span class="meta">SEC EDGAR</span></div>
          ${data.filings.length ? data.filings.map(f => `
            <a class="filing" href="${esc(f.report_url)}" target="_blank" rel="noopener noreferrer">
              <span class="type">${esc(f.report_type)}</span>
              <span class="what"><b>${esc(f.description || f.report_type)}</b><small>申报 ${esc(f.filing_date)} · 报告期 ${esc(f.report_date || '—')}</small></span>
              <span class="when">${icon('external')}</span>
            </a>`).join('') : `<div class="empty" style="border:0">尚未拉取申报</div>`}
        </section>

        <section class="card">
          <div class="card-head"><h3>研究记录</h3><span class="meta">${data.notes.length} 条</span></div>
          ${data.notes.length ? data.notes.map(n => `
            <button class="topic-item" data-note="${n.id}">
              <div class="t">${esc(n.title)}</div>
              <div class="m">${esc(shortTime(n.updated_at))}</div>
            </button>`).join('') : '<div class="empty" style="border:0">还没有针对该公司的手写研究</div>'}
        </section>
      </div>
    </div>
  `;

  root.querySelectorAll('[data-symbol]').forEach(btn => btn.addEventListener('click', () => ctx.navigate(`companies/${btn.dataset.symbol}`)));
  root.querySelectorAll('[data-event]').forEach(btn => btn.addEventListener('click', () => ctx.openEvent(Number(btn.dataset.event))));
  root.querySelectorAll('[data-note]').forEach(btn => btn.addEventListener('click', () => ctx.openNote(Number(btn.dataset.note))));

  const refresh = async (scope, button) => {
    button.disabled = true;
    const original = button.innerHTML;
    button.innerHTML = `${icon('refresh')} 拉取中…`;
    try {
      const result = await api.post(`/api/companies/${symbol}/refresh`, {scope});
      const count = result[scope]?.inserted ?? result.filings?.inserted ?? result.financials?.inserted ?? 0;
      toast(`已更新 ${count} 条`);
      await render(root, ctx, {symbol});
    } catch (err) {
      toast(err.message, 'error');
      button.disabled = false;
      button.innerHTML = original;
    }
  };
  root.querySelector('#refreshFilings').addEventListener('click', e => refresh('filings', e.currentTarget));
  root.querySelector('#refreshFinancials').addEventListener('click', e => refresh('financials', e.currentTarget));
  root.querySelector('#newResearch').addEventListener('click', () => ctx.composeNote({symbol, kind: 'research', title: `${symbol} 研究 · ${new Date().toISOString().slice(0, 10)}`}));
}
