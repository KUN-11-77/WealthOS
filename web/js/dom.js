export const esc = (value = '') => String(value).replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));

const ICONS = {
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M20 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
  spark: '<path d="m12 3 1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/>',
  note: '<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/><path d="M8 13h8M8 17h5"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 13 4 4L19 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 21h16"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  building: '<path d="M4 21V7l8-4 8 4v14"/><path d="M4 21h16"/><path d="M9 21v-5h6v5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2.7 6.8-6.8 2.7 2.7-6.8z"/>',
  shuffle: '<path d="M4 7h3l10 10h3"/><path d="M17 7h3v3"/><path d="M4 17h3L17 7h3"/>',
  quote: '<path d="M9 7H5v6h4v4H5"/><path d="M19 7h-4v6h4v4h-4"/>',
};

export function icon(name, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.chevron}</svg>`;
}

export const price = value => value === null || value === undefined ? '—' : Number(value).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});

export const pct = value => value === null || value === undefined ? '—' : `${value > 0 ? '+' : ''}${Number(value).toFixed(2)}%`;

export const deltaClass = value => value === null || value === undefined ? 'muted' : value > 0 ? 'positive' : value < 0 ? 'negative' : 'muted';

export function money(value) {
  if (value === null || value === undefined) return '—';
  const n = Number(value);
  const abs = Math.abs(n);
  if (abs >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  return n.toLocaleString('en-US');
}

export function shortTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('zh-CN', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai'}).format(date);
}

export function clockTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('zh-CN', {hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai'}).format(date);
}

export function relative(iso) {
  if (!iso) return '';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  if (ms < 0) return '刚刚';
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} 天前`;
  return shortTime(iso).split(' ')[0];
}

export function longDate(date = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', {year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'Asia/Shanghai'}).format(date);
}

export function sourceLine(item) {
  let source = item.source || '';
  const year = item.year ? String(item.year) : '';
  if (year && !source.includes(year)) source = `${source}, ${year}`;
  return source.length > 120 ? `${source.slice(0, 118).trim()}…` : source;
}

export function sourceDetail(item) {
  const full = sourceLine(item);
  const work = item.work || '';
  if (work && full.toLowerCase().startsWith(work.toLowerCase())) {
    return full.slice(work.length).replace(/^[\s,，·:：\-–—]+/, '');
  }
  return full;
}

export function domain(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

export function markdown(text = '') {
  if (!window.marked) return `<p>${esc(text)}</p>`;
  const raw = marked.parse(text, {gfm: true, breaks: false});
  if (window.DOMPurify) {
    return DOMPurify.sanitize(raw, {ADD_ATTR: ['target', 'rel']}).replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
  }
  return raw;
}

let toastTimer = null;
export function toast(message, type = '') {
  const node = document.getElementById('toast');
  node.textContent = message;
  node.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.className = 'toast'; }, 3200);
}

export function debounce(fn, delay = 220) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

export function skeleton(lines = 4) {
  return `<div class="card card-pad">${Array.from({length: lines}, (_, i) => `<div class="skeleton" style="height:14px;width:${90 - i * 9}%;margin:${i ? '10px' : '0'} 0"></div>`).join('')}</div>`;
}

/* ---------------------------------------------------------------- sheet */

const sheet = () => document.getElementById('sheet');
const backdrop = () => document.getElementById('sheetBackdrop');

export function openSheet({kicker = '', title = '', meta = '', html = '', actions = []} = {}) {
  const node = sheet();
  node.innerHTML = `
    <div class="sheet-head">
      <div class="grow"><div class="t">${esc(title)}</div></div>
      <button class="icon-btn" data-sheet-close aria-label="关闭">${icon('close')}</button>
    </div>
    <div class="sheet-body">
      ${kicker ? `<div class="sheet-kicker">${esc(kicker)}</div>` : ''}
      ${title ? `<h2 class="sheet-title">${esc(title)}</h2>` : ''}
      ${meta ? `<div class="sheet-meta">${meta}</div>` : ''}
      ${html}
    </div>
    ${actions.length ? `<div class="sheet-actions">${actions.map((a, i) => `<button class="btn ${a.primary ? 'primary' : ''}" data-action="${i}">${a.label}</button>`).join('')}</div>` : ''}
  `;
  node.hidden = false;
  backdrop().hidden = false;
  node.querySelectorAll('[data-sheet-close]').forEach(b => b.addEventListener('click', closeSheet));
  actions.forEach((action, i) => {
    node.querySelector(`[data-action="${i}"]`)?.addEventListener('click', () => action.onClick?.(node));
  });
  return node;
}

export function closeSheet() {
  sheet().hidden = true;
  sheet().innerHTML = '';
  backdrop().hidden = true;
}

export function bindSheetClose() {
  backdrop().addEventListener('click', closeSheet);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !sheet().hidden) closeSheet();
  });
}
