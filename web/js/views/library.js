import {esc, icon, shortTime, openSheet, toast, markdown, domain} from '../dom.js';
import {api} from '../api.js';

export const title = '文库';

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
    <div class="page-head"><div><div class="eyebrow">Library</div><h1>文库</h1><p class="sub">研究档案、笔记与阅读矩阵；链接核验状态单独标注</p></div></div>
    <div class="tabs">
      <button data-tab="reports" class="${tab === 'reports' ? 'active' : ''}">研究档案</button>
      <button data-tab="notes" class="${tab === 'notes' ? 'active' : ''}">笔记与划线</button>
      <button data-tab="matrix" class="${tab === 'matrix' ? 'active' : ''}">阅读矩阵</button>
    </div>
    <div id="libBody"></div>
  `;
  root.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => ctx.navigate(`library/${btn.dataset.tab}`)));
  const body = root.querySelector('#libBody');
  if (tab === 'reports') await renderReports(body, ctx);
  else if (tab === 'notes') await renderNotes(body, ctx);
  else await renderMatrix(body, ctx);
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
