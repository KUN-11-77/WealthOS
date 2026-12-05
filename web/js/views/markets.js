import {esc, icon, price, pct, deltaClass, shortTime, money, toast} from '../dom.js';
import {api} from '../api.js';

export const title = '市场';

let chart = null;

function ensureEcharts(timeout = 4000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = () => {
      if (window.echarts) return resolve(window.echarts);
      if (Date.now() - started > timeout) return reject(new Error('图表库未加载'));
      setTimeout(poll, 60);
    };
    poll();
  });
}

export async function render(root, ctx) {
  const data = await api.get('/api/market');
  const indices = data.quotes.filter(q => ['SPY', 'QQQ', 'DIA'].includes(q.symbol));
  const companies = data.quotes.filter(q => q.kind === 'company');
  const macro = data.macro;
  const sp500 = macro.find(m => m.id === 'SP500');

  root.innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">Markets</div><h1>市场</h1><p class="sub">日频宏观 + 最新报价 · 每个数字标注来源与观测时间</p></div>
      <div class="actions"><button class="btn" id="refreshMarket">${icon('refresh')} 刷新行情</button></div>
    </div>

    <div class="market-strip">
      ${indices.map(item => `
        <div class="card metric">
          <div class="label"><span>${esc(item.symbol)}</span><span>${esc(item.status || '')}</span></div>
          <div class="value num">${price(item.price)}</div>
          <div class="delta num ${deltaClass(item.change_pct)}">${pct(item.change_pct)}</div>
          <div class="faint" style="font-size:10px;margin-top:4px">${esc(item.trade_at || '')}</div>
        </div>`).join('')}
      ${sp500 ? `
        <div class="card metric">
          <div class="label"><span>SP500</span><span>FRED 日频</span></div>
          <div class="value num">${price(sp500.value)}</div>
          <div class="delta num ${deltaClass(sp500.change)}">${sp500.change > 0 ? '+' : ''}${sp500.change ?? '—'}</div>
          <div class="faint" style="font-size:10px;margin-top:4px">观测日 ${esc(sp500.observation_date || '')}</div>
        </div>` : ''}
    </div>

    <section class="card chart-card">
      <div class="card-head">
        <h3>标普 500 · 近一年</h3>
        <div class="chart-tabs">
          <button class="chip active" data-series="SP500">S&P 500</button>
          <button class="chip" data-series="DGS10">10Y 收益率</button>
          <button class="chip" data-series="CPIAUCSL">CPI</button>
        </div>
      </div>
      <div class="chart-body" id="chart"></div>
    </section>

    <div class="grid-2" style="margin-top:16px">
      <section class="card">
        <div class="card-head"><h3>宏观面板</h3><span class="meta">FRED 最新修订值，适合观察水平，不适合时点回测</span></div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>指标</th><th class="r">最新值</th><th class="r">较上期</th><th>观测日</th><th>上游</th></tr></thead>
          <tbody>${macro.map(m => `
            <tr>
              <td>${esc(m.name)}<span class="sub">${esc(m.id)}</span></td>
              <td class="r">${m.value === null ? '—' : Number(m.value).toLocaleString('en-US', {maximumFractionDigits: 2})}</td>
              <td class="r ${deltaClass(m.change)}">${m.change === null ? '—' : `${m.change > 0 ? '+' : ''}${m.change}`}</td>
              <td class="faint">${esc(m.observation_date || '—')}</td>
              <td class="faint">${esc(m.upstream)}</td>
            </tr>`).join('')}</tbody>
        </table></div>
      </section>

      <section class="card">
        <div class="card-head"><h3>公司与 ETF 报价</h3><span class="meta">Nasdaq 公开接口</span></div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>标的</th><th class="r">价格</th><th class="r">涨跌</th><th>来源时间</th></tr></thead>
          <tbody>${[...companies, ...indices].map(q => `
            <tr>
              <td><b>${esc(q.symbol)}</b><span class="sub">${esc(q.name)}</span></td>
              <td class="r">${price(q.price)}</td>
              <td class="r ${deltaClass(q.change_pct)}">${pct(q.change_pct)}</td>
              <td class="faint" style="font-size:10.5px">${esc(q.trade_at || '—')}</td>
            </tr>`).join('')}</tbody>
        </table></div>
      </section>
    </div>

    <p class="faint" style="font-size:11px;margin-top:16px;line-height:1.7">
      边界：Nasdaq 报价可能延迟或限流；FRED CSV 为最新修订值；SPY/QQQ/DIA 是 ETF 代理，不是指数本身。页面不填充模拟行情。
    </p>
  `;

  root.querySelector('#refreshMarket').addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.innerHTML = `${icon('refresh')} 刷新中…`;
    try {
      await api.post('/api/market/refresh', {scope: 'quotes'});
      toast('报价已刷新');
      await render(root, ctx);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });

  try {
    const echarts = await ensureEcharts();
    const el = root.querySelector('#chart');
    chart?.dispose();
    chart = echarts.init(el, null, {renderer: 'canvas'});
    const paint = (key, label, unit = '') => {
      const points = data.charts[key] || [];
      chart.setOption({
        grid: {left: 54, right: 22, top: 24, bottom: 28},
        tooltip: {trigger: 'axis', valueFormatter: v => `${Number(v).toLocaleString('en-US', {maximumFractionDigits: 2})}${unit}`},
        xAxis: {type: 'category', data: points.map(p => p.date), axisLine: {lineStyle: {color: '#d9d9de'}}, axisLabel: {color: '#8a8a92', fontSize: 10}, axisTick: {show: false}},
        yAxis: {type: 'value', scale: true, splitLine: {lineStyle: {color: 'rgba(128,128,138,.14)'}}, axisLabel: {color: '#8a8a92', fontSize: 10}},
        series: [{
          name: label, type: 'line', data: points.map(p => p.value), showSymbol: false,
          lineStyle: {width: 1.4, color: document.documentElement.dataset.theme === 'dark' ? '#dd8a63' : '#b4552f'}, areaStyle: {color: document.documentElement.dataset.theme === 'dark' ? 'rgba(221,138,99,.08)' : 'rgba(180,85,47,.05)'},
        }],
        animationDuration: 240,
      }, true);
    };
    paint('SP500', 'S&P 500');
    root.querySelectorAll('[data-series]').forEach(btn => btn.addEventListener('click', () => {
      root.querySelectorAll('[data-series]').forEach(b => b.classList.toggle('active', b === btn));
      const key = btn.dataset.series;
      paint(key, key === 'DGS10' ? '10Y 收益率' : key === 'CPIAUCSL' ? 'CPI' : 'S&P 500', key === 'DGS10' ? '%' : '');
    }));
    window.addEventListener('resize', () => chart?.resize(), {passive: true});
  } catch (err) {
    root.querySelector('#chart').innerHTML = `<div class="empty">${esc(err.message)}</div>`;
  }
}
