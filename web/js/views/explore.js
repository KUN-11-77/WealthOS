import {esc, icon, shortTime, relative, domain, openSheet, toast, markdown} from '../dom.js';
import {api} from '../api.js';

export const title = '探索';

const TOPICS = ['', '商业金融', '科技产业', '宏观政策', '社会政策'];

export async function render(root, ctx) {
  const state = ctx.state.explore ||= {q: '', topic: '', days: 7};
  root.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Intelligence</div><h1>探索</h1><p class="sub">本地全库检索；结果只来自已采集来源</p></div></div>
    <div class="toolbar-filters">
      <label class="search-field">${icon('search')}<input id="q" type="search" placeholder="标题、摘要、正文关键词…" value="${esc(state.q)}" autocomplete="off"></label>
      <select class="select" id="topic">${TOPICS.map(t => `<option value="${t}" ${state.topic === t ? 'selected' : ''}>${t || '全部主题'}</option>`).join('')}</select>
      <select class="select" id="days">${[1, 3, 7, 30, 90].map(d => `<option value="${d}" ${state.days === d ? 'selected' : ''}>近 ${d} 天</option>`).join('')}</select>
      <span class="muted" id="count" style="font-size:11.5px"></span>
    </div>
    <section class="card"><div id="results">${'<div class="empty">输入关键词开始检索</div>'}</div></section>
  `;
  const results = root.querySelector('#results');
  const count = root.querySelector('#count');

  const run = async () => {
    results.innerHTML = `<div class="empty">检索中…</div>`;
    const params = new URLSearchParams({limit: 80, days: String(state.days)});
    if (state.q) params.set('q', state.q);
    if (state.topic) params.set('topic', state.topic);
    const data = await api.get(`/api/events?${params}`);
    count.textContent = `${data.items.length} 条结果`;
    if (!data.items.length) {
      results.innerHTML = `<div class="empty"><strong>没有匹配项</strong>换一个关键词，或先回到今日同步数据</div>`;
      return;
    }
    results.innerHTML = data.items.map(item => `
      <button class="result" data-event="${item.id}">
        <span>
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.summary || '（该来源未提供摘要）')}</p>
          <span class="meta"><span>${esc(item.source)}</span><span>·</span><span>${esc(item.category || '')}</span><span>·</span><span>${esc(relative(item.published))}</span>${item.ai_status ? '<span class="badge accent">已有研究</span>' : ''}</span>
        </span>
        <span class="side">${esc(domain(item.url))}<br>${esc(shortTime(item.published))}</span>
      </button>`).join('');
    results.querySelectorAll('[data-event]').forEach(node => node.addEventListener('click', () => ctx.openEvent(Number(node.dataset.event))));
  };

  const debounced = (() => {
    let timer;
    return () => { clearTimeout(timer); timer = setTimeout(run, 240); };
  })();

  root.querySelector('#q').addEventListener('input', e => { state.q = e.target.value; debounced(); });
  root.querySelector('#topic').addEventListener('change', e => { state.topic = e.target.value; run(); });
  root.querySelector('#days').addEventListener('change', e => { state.days = Number(e.target.value); run(); });
  await run();
}

export async function openEvent(eventId, ctx) {
  const event = await api.get(`/api/events/${eventId}`);
  const detail = event.ai_summary ? `<div class="section-head" style="margin-top:26px"><h2>AI 事件研究</h2></div><div class="prose">${markdown(event.ai_summary)}</div>` : '';
  const node = openSheet({
    kicker: `${event.source} · ${event.topic || event.category || ''}`,
    title: event.title,
    meta: `<span>${esc(shortTime(event.published))}</span><span>·</span><a href="${esc(event.url)}" target="_blank" rel="noopener noreferrer">${esc(domain(event.url))} ↗</a>${event.entities ? `<span>·</span><span>${esc(event.entities.split(',').join(' / '))}</span>` : ''}`,
    html: `
      <div class="prose"><p>${esc(event.summary || '该来源未提供摘要，请阅读原文。')}</p></div>
      ${detail}
      ${event.related?.length ? `<div class="section-head"><h2>相关报道</h2><span class="meta">同主题或同来源，不视为独立验证</span></div><div class="card">${event.related.map(r => `<a class="filing" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><span class="type">LINK</span><span class="what"><b>${esc(r.title)}</b><small>${esc(r.source)}</small></span><span class="when">${esc(shortTime(r.published))}</span></a>`).join('')}</div>` : ''}
      <div class="note-box">
        <textarea id="noteText" placeholder="写下判断、疑问或待核实项…"></textarea>
        <div class="row"><small class="faint">笔记保存在本机 SQLite，可导出到 Obsidian</small><button class="btn small primary" id="saveNote">保存笔记</button></div>
      </div>
    `,
    actions: [
      {label: `${icon('external')} 阅读原文`, onClick: () => window.open(event.url, '_blank', 'noopener')},
      {label: `${icon('spark')} 让 AI 研究这条`, primary: true, onClick: async (sheet) => {
        const btn = sheet.querySelector('[data-action="1"]');
        btn.disabled = true;
        btn.innerHTML = `${icon('spark')} 研究中…`;
        try {
          await api.post(`/api/events/${event.id}/research`);
          toast('研究已写入档案');
          ctx.invalidate('library');
          openEvent(event.id, ctx);
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
          btn.innerHTML = `${icon('spark')} 让 AI 研究这条`;
        }
      }},
    ],
  });
  node.querySelector('#saveNote').addEventListener('click', async () => {
    const body = node.querySelector('#noteText').value.trim();
    if (!body) return toast('先写点什么', 'error');
    await api.post('/api/notes', {body, title: `事件笔记 · ${event.title.slice(0, 40)}`, kind: 'note', event_id: event.id, context: event.url});
    node.querySelector('#noteText').value = '';
    toast('笔记已保存');
  });
}
