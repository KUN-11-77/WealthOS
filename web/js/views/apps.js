import {esc, icon, openSheet, toast} from '../dom.js';
import {api} from '../api.js';

export const title = '应用';

const TIERS = {
  L1: {label: 'L1 一键跳转', detail: '打开官网或首页，不携带上下文'},
  L2: {label: 'L2 参数深链', detail: 'URL 可带 ticker/关键词，登录后生效'},
  L3: {label: 'L3 Widget / API', detail: '官方接口或嵌入组件，受密钥与条款约束'},
  L4: {label: 'L4 本地应用', detail: '通过 URI scheme 唤起本机软件'},
};

const CUSTOM_KEY = 'wealthos.customApps';

function customApps() {
  try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); } catch { return []; }
}

function openTarget(app) {
  const target = app.scheme || app.url;
  if (!target) return toast('没有配置入口', 'error');
  if (app.scheme) {
    window.location.href = target;
    return;
  }
  window.open(target, '_blank', 'noopener');
}

export async function render(root, ctx) {
  const apps = [...await api.get('/api/applications'), ...customApps()];
  const categories = [...new Set(apps.map(a => a.category))];
  root.innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">Applications</div><h1>应用</h1><p class="sub">专业工具与原始资料入口；集成层级如实标注</p></div>
      <div class="actions"><button class="btn" id="addApp">${icon('plus')} 添加自定义入口</button></div>
    </div>
    ${categories.map(category => `
      <div class="section-head"><h2>${esc(category)}</h2><span class="meta">${apps.filter(a => a.category === category).length} 个入口</span></div>
      <div class="app-grid">
        ${apps.filter(a => a.category === category).map((app, index) => `
          <button class="card app-card" data-app="${esc(app.id)}">
            <span class="top"><span class="glyph">${esc(app.name.slice(0, 1))}</span><span><span class="nm">${esc(app.name)}</span><span class="cat">${esc(app.category)}</span></span></span>
            <span class="desc">${esc(app.description || '')}</span>
            <span class="foot"><span class="badge accent">${esc(app.tier)}</span><span class="faint" style="font-size:10.5px">${app.scheme ? '本机应用' : '网页'} ${icon('external')}</span></span>
          </button>`).join('')}
      </div>
    `).join('')}

    <div class="section-head"><h2>集成层级</h2><span class="meta">价格与订阅状态不写入程序，以官网为准</span></div>
    <div class="tier-legend">
      ${Object.entries(TIERS).map(([key, tier]) => `<div class="tl"><b>${esc(tier.label)}</b>${esc(tier.detail)}</div>`).join('')}
    </div>
  `;

  root.querySelectorAll('[data-app]').forEach(btn => btn.addEventListener('click', () => {
    const app = apps.find(a => a.id === btn.dataset.app);
    if (app) openTarget(app);
  }));

  root.querySelector('#addApp').addEventListener('click', () => {
    const node = openSheet({
      kicker: '自定义入口',
      title: '添加一个工具',
      html: `
        <div style="display:grid;gap:10px;max-width:460px">
          <label class="faint" style="font-size:11px">名称<input id="appName" style="display:block;width:100%;margin-top:4px;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:var(--surface)" placeholder="例如 Koyfin"></label>
          <label class="faint" style="font-size:11px">网址<input id="appUrl" style="display:block;width:100%;margin-top:4px;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:var(--surface)" placeholder="https://…"></label>
          <label class="faint" style="font-size:11px">分类<select id="appCat" style="display:block;width:100%;margin-top:4px;padding:7px 9px;border:1px solid var(--border);border-radius:6px;background:var(--surface)">
            <option>市场与数据</option><option>资讯与阅读</option><option>研究与笔记</option><option>建模与智能</option></select></label>
        </div>`,
      actions: [{label: '保存', primary: true, onClick: () => {
        const name = node.querySelector('#appName').value.trim();
        const url = node.querySelector('#appUrl').value.trim();
        if (!name || !/^https?:\/\//.test(url)) return toast('需要名称与合法网址', 'error');
        const next = [...customApps(), {id: `custom-${Date.now()}`, name, url, category: node.querySelector('#appCat').value, tier: 'L1', description: '自定义入口', scheme: '', custom: true}];
        localStorage.setItem(CUSTOM_KEY, JSON.stringify(next));
        render(root, ctx);
        toast('已添加');
      }}],
    });
    node.querySelector('#appName').focus();
  });
}
