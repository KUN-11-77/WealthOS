import {esc, icon, price, pct, deltaClass, shortTime, relative, longDate, openSheet, markdown, toast, sourceLine, sourceDetail} from '../dom.js';
import {api} from '../api.js';

export const title = '今日';

let quotesCache = null;

export async function render(root, ctx) {
  root.innerHTML = `<div class="page-head"><div><div class="eyebrow">Today</div><h1>今日</h1><p class="sub">${esc(longDate())} · 先看事实，再看观点</p></div><div class="actions"><button class="btn" id="syncAll">${icon('refresh')} 同步数据</button><button class="btn primary" id="genBriefing">${icon('spark')} 生成简报</button></div></div><div id="todayBody"></div>`;
  const body = root.querySelector('#todayBody');
  const data = await api.get('/api/today');
  ctx.state.today = data;
  quotesCache = await api.get('/api/curated/quotes').catch(() => []);
  renderBody(body, data, ctx);

  root.querySelector('#syncAll').addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh')} 同步中…`;
    try {
      await api.post('/api/collect', {scope: 'all'});
      toast('新闻、行情与宏观已更新');
      await render(root, ctx);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });

  root.querySelector('#genBriefing').addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `${icon('spark')} 生成中…`;
    try {
      const result = await api.post('/api/reports/generate', {kind: 'daily'});
      toast(result.ai_status === 'ok' ? '简报已生成' : `已生成规则简报（${result.reason || 'AI 不可用'}）`);
      await render(root, ctx);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

function tapeItems(data) {
  const items = [...(data.indices || [])];
  if (items.length < 4) {
    const sp = (data.macro || []).find(m => m.id === 'SP500');
    if (sp && sp.value !== null) items.push({symbol: 'S&P 500', price: sp.value, change_pct: sp.change, trade_at: `FRED 观测 ${sp.observation_date}`});
  }
  return items.slice(0, 4);
}

function renderBody(body, data, ctx) {
  const quote = data.quote;
  const lang = ctx.state.quoteLang || 'zh';
  const idx = ctx.state.quoteIndex ?? (quote ? quotesCache.findIndex(q => q.id === quote.id) : 0);
  const curatedIndexes = quotesCache.map((item, i) => item.provenance === 'wikiquote' ? -1 : i).filter(i => i >= 0);
  const position = curatedIndexes.indexOf(Math.max(0, idx));
  const current = quotesCache.length ? quotesCache[Math.max(0, idx) % quotesCache.length] : quote;
  const tape = tapeItems(data);
  const briefing = data.briefing;

  body.innerHTML = `
    <div class="today-top">
      <section class="quote-card" aria-label="每日引言">
        <div class="quote-label">${current?.type === 'excerpt' ? '著作节选' : '每日引言'}</div>
        ${current ? `
          <blockquote class="${lang === 'zh' ? 'zh' : ''}">${esc(lang === 'zh' ? current.text_zh : current.text_en)}</blockquote>
          <div class="attrib"><b>${esc(current.author)}</b><span class="sep">/</span><span>${current.work ? `《${esc(current.work)}》· ` : ''}${esc(sourceDetail(current))}</span>${current.provenance === 'wikiquote' ? '<span class="badge">Wikiquote</span>' : current.verified === false ? '<span class="badge">出处待核</span>' : ''}</div>
          <div class="quote-foot">
            <div class="quote-note">${esc(current.note || '')}</div>
            <div class="quote-nav">
              ${current.text_en ? `<button class="btn small" id="quoteLang">${lang === 'zh' ? 'EN' : '中文'}</button>` : ''}
              <button id="quotePrev" aria-label="上一则">${icon('arrowLeft')}</button>
              <span class="quote-count num">${position >= 0 ? `${position + 1} / ${curatedIndexes.length}` : '外部语料'}</span>
              <button id="quoteNext" aria-label="下一则">${icon('arrowRight')}</button>
              <button id="quoteRandom" aria-label="随机一条" title="随机一条">${icon('shuffle')}</button>
            </div>
          </div>
        ` : `<div class="empty"><strong>暂无引言</strong>content/quotes.json 尚未就绪</div>`}
      </section>

      <section class="tape" aria-label="市场温度">
        ${tape.map(item => `
          <div class="tape-cell">
            <div class="sym"><span>${esc(item.symbol)}</span>${item.quote_kind === 'realtime' ? '<span class="badge ok">实时</span>' : ''}</div>
            <div class="px num">${price(item.price)}</div>
            <div class="chg num ${deltaClass(item.change_pct ?? item.change)}">${pct(item.change_pct ?? item.change)}</div>
            <div class="ts">${esc(item.trade_at || item.status || '')}</div>
          </div>`).join('') || '<div class="empty" style="grid-column:1/-1">行情尚未采集</div>'}
      </section>
    </div>

    <div class="grid-2" style="margin-top:34px">
      <section>
        <div class="section-head" style="margin-top:0"><h2>编辑头条</h2><span class="meta">${data.counts.today} 条今日新增 · 去重后按来源级别与相关性排序</span></div>
        <div class="headline-list">
          ${(data.top || []).map((item, i) => `
            <button class="headline" data-event="${item.id}">
              <span class="idx">${String(i + 1).padStart(2, '0')}</span>
              <span>
                <span class="title">${esc(item.title)}</span>
                <span class="meta"><span class="source">${esc(item.source)}</span>${item.category ? `<span>· ${esc(item.category)}</span>` : ''}${item.entities ? `<span>· ${esc(item.entities.split(',').slice(0, 3).join(' / '))}</span>` : ''}</span>
              </span>
              <span class="time">${esc(relative(item.published))}</span>
            </button>`).join('') || '<div class="empty"><strong>还没有新闻</strong>点击“同步数据”拉取 RSS 来源</div>'}
        </div>
      </section>

      <aside class="briefing-card">
        <div class="card-head"><h3>研究简报</h3><span class="meta">${briefing ? `${esc(shortTime(briefing.created_at))} · ${briefing.ai_status === 'ok' ? 'DeepSeek' : '规则模板'}` : '尚未生成'}</span></div>
        ${briefing ? `
          <div class="excerpt">${esc(briefing.excerpt)}</div>
          <div class="foot"><span>${briefing.ai_status === 'ok' ? 'AI 参与摘要，事实以来源为准' : '规则模板，仅汇总数据'}</span><button class="btn ghost small" data-report="${briefing.id}">阅读全文 ${icon('arrowRight')}</button></div>
        ` : `<div class="empty" style="padding:8px 20px 20px"><strong>今天还没有简报</strong>点击右上角“生成简报”，或在设置中配置 DeepSeek Key</div>`}
      </aside>
    </div>

    <div class="section-head"><h2>分主题</h2><span class="meta">同一事件不重复计数，相似报道保留关联</span></div>
    <div class="grid-2" style="gap:40px 56px">
      ${(data.sections || []).map(section => `
        <section class="topic-card">
          <div class="card-head"><h3>${esc(section.topic)} <span class="count">${section.items.length}</span></h3></div>
          ${section.items.map(item => `
            <button class="topic-item" data-event="${item.id}">
              <div class="t">${esc(item.title)}</div>
              <div class="m">${esc(item.source)} · ${esc(relative(item.published))}</div>
            </button>`).join('') || '<div class="empty">该主题今日暂无内容</div>'}
        </section>`).join('')}
    </div>

    <div class="section-head"><h2>今日书单</h2><span class="meta">阅读矩阵中的三本，按日期轮换</span></div>
    <div class="reading-row">
      ${(data.reading || []).map(item => `
        <a class="reading-card" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
          <span class="kind">${esc(item.kind || 'book')}</span>
          <span class="t">${esc(item.title)}</span>
          <span class="a">${esc(item.author || '')}${item.year ? ` · ${item.year}` : ''}</span>
          <span class="note">${esc(item.note || '')}</span>
        </a>`).join('') || '<div class="empty">阅读矩阵尚未加载</div>'}
    </div>
  `;

  body.querySelectorAll('[data-event]').forEach(node => node.addEventListener('click', () => ctx.openEvent(Number(node.dataset.event))));
  body.querySelectorAll('[data-report]').forEach(node => node.addEventListener('click', () => ctx.openReport(Number(node.dataset.report))));

  body.querySelector('#quoteLang')?.addEventListener('click', () => { ctx.state.quoteLang = lang === 'zh' ? 'en' : 'zh'; renderBody(body, data, ctx); });
  const step = delta => {
    const base = position >= 0 ? position : 0;
    const next = (base + delta + curatedIndexes.length) % curatedIndexes.length;
    ctx.state.quoteIndex = curatedIndexes[next];
    renderBody(body, data, ctx);
  };
  body.querySelector('#quotePrev')?.addEventListener('click', () => step(-1));
  body.querySelector('#quoteNext')?.addEventListener('click', () => step(1));
  body.querySelector('#quoteRandom')?.addEventListener('click', () => { ctx.state.quoteIndex = curatedIndexes[Math.floor(Math.random() * curatedIndexes.length)]; renderBody(body, data, ctx); });
}
