import {all, run, get, setSetting, log} from '../lib/db.mjs';
import {chat, aiConfigured, AIError} from './deepseek.mjs';
import {latestQuotes} from '../collectors/quotes.mjs';
import {macroSummary} from '../collectors/macro.mjs';
import {localDate} from '../lib/text.mjs';
import {publishReport} from '../knowledge.mjs';

const SYSTEM = `你是 WealthOS 的研究编辑。你的读者是个人投资者，需要事实、来源与推理边界，而不是投资建议。
硬性规则：
1. 只使用用户提供的数据；不得引入未提供的数字、日期、引述或公司事件。
2. 每条事实后附 Markdown 链接，链接只能来自提供的原文 URL；链接文字用来源名（Nasdaq、FRED、SEC、The Verge 等），不要写“链接”两个字；同一段内同一来源只保留第一个链接。
3. 区分：已核实事实 / 来源陈述 / 模型推断 / 待核查。无法确认就写“未证实”。
4. 不给出买卖指令、目标价或收益承诺。
5. 中文写作，简洁，避免形容词堆叠，不使用“赋能”“抓手”一类词。
6. 使用二级标题组织：市场与宏观、公司与产业、政策与监管、反方视角、待核查清单。`;

function eventLine(event) {
  return `- [${event.title}](${event.url}) ｜ ${event.source} ｜ ${event.published || '时间未提供'} ｜ ${event.summary?.slice(0, 180) || ''}`;
}

export function selectEvents(days = 2, limit = 14) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  return all(`SELECT id,title,url,source,category,published,summary,score FROM events
    WHERE (published IS NULL OR published>=?) ORDER BY score DESC, published DESC LIMIT ?`, since, limit);
}

export function buildContext(events) {
  const quotes = latestQuotes().filter(q => q.price !== null);
  const macro = macroSummary().filter(m => m.value !== null);
  const lines = [];
  lines.push(`## 时间\n${new Date().toISOString()}（Asia/Shanghai ${localDate()}）`);
  lines.push('## 行情（Nasdaq 报价，带来源交易时间）');
  for (const q of quotes) lines.push(`- ${q.symbol} ${q.name}: ${q.price}，${q.change_pct ?? '—'}%，状态 ${q.market_status}，来源交易时间 ${q.trade_at}，https://www.nasdaq.com/market-activity/stocks/${q.symbol.toLowerCase()}`);
  lines.push('## 宏观（FRED 最新观测）');
  for (const m of macro) lines.push(`- ${m.name}（${m.id}）：${m.value} ${m.unit === 'percent' ? '%' : ''}，观测日 ${m.observation_date}，https://fred.stlouisfed.org/series/${m.id}`);
  lines.push('## 候选新闻（标题、来源、时间、原文链接）');
  for (const e of events) lines.push(eventLine(e));
  return lines.join('\n');
}

export function fallbackBriefing(events, reason) {
  const quotes = latestQuotes().filter(q => q.price !== null);
  const macro = macroSummary().filter(m => m.value !== null);
  const lines = [`# 每日研究简报 · ${localDate()}`, '', `> 本简报由规则模板生成（AI 未参与：${reason}）。只汇总已采集数据，不做推断。`, ''];
  lines.push('## 行情', '');
  if (quotes.length) {
    lines.push('| 标的 | 价格 | 涨跌 | 来源时间 | 状态 |', '| --- | --- | --- | --- | --- |');
    for (const q of quotes) lines.push(`| ${q.symbol} | ${q.price} | ${q.change ?? '—'}% | ${q.tradeAt} | ${q.status} |`);
  } else lines.push('行情数据尚未采集。');
  lines.push('', '## 宏观', '');
  if (macro.length) {
    lines.push('| 指标 | 最新值 | 观测日 | 上游 |', '| --- | --- | --- | --- |');
    for (const m of macro) lines.push(`| ${m.name} | ${m.value} | ${m.observation_date} | ${m.upstream} |`);
  } else lines.push('宏观数据尚未采集。');
  lines.push('', '## 今日来源', '');
  for (const e of events.slice(0, 12)) lines.push(`- [${e.title}](${e.url}) — ${e.source}，${e.published || '时间未提供'}`);
  lines.push('', '## 边界', '', '- 行情为 Nasdaq 公开接口，可能延迟；不是交易所直连。', '- 标题是来源陈述，未逐条独立核实。', '- 本文件不构成投资建议。');
  return lines.join('\n');
}

export async function generateBriefing({kind = 'daily', force = false} = {}) {
  const events = selectEvents(kind === 'weekly' ? 7 : 2, kind === 'weekly' ? 30 : 14);
  const title = `${kind === 'weekly' ? '每周研究' : '每日研究'}简报 · ${localDate()}`;
  const sources = events.map(e => e.url);
  let body;
  let aiStatus = 'fallback';
  let model = null;
  let reason = events.length ? '未配置 API Key' : '今日没有可用新闻';

  if (aiConfigured() && events.length) {
    try {
      const result = await chat([
        {role: 'system', content: SYSTEM},
        {role: 'user', content: `${buildContext(events)}\n\n请生成${kind === 'weekly' ? '本周' : '今日'}研究简报。开头一句话给出今天最值得注意的变化；随后按规则分节；最后列出“反方视角”和“待核查清单”。全文 900–1400 字。`},
      ], {kind, maxTokens: 4096});
      const clean = String(result.text).replace(/^#\s+[^\n]+\n+/, '');
      body = `# ${title}\n\n${clean}\n\n---\n\n生成模型：${result.model}；生成时间：${new Date().toISOString()}。行情与新闻为采集时点快照。`;
      aiStatus = 'ok';
      model = result.model;
    } catch (err) {
      reason = err instanceof AIError ? err.message : err.message;
      log('briefing ai failed', reason);
    }
  }
  if (!body) body = fallbackBriefing(events, reason);
  const info = run('INSERT INTO reports(created_at,kind,title,body,sources,ai_status,model) VALUES(?,?,?,?,?,?,?)',
    new Date().toISOString(), kind, title, body, JSON.stringify(sources.slice(0, 40)), aiStatus, model);
  const report = get('SELECT * FROM reports WHERE id=?', info.lastInsertRowid);
  if (kind === 'daily') setSetting('last_briefing_date', localDate());
  try { publishReport(report); } catch (err) { log('knowledge publish failed', err.message); }
  return {id: Number(info.lastInsertRowid), title, ai_status: aiStatus, reason: aiStatus === 'ok' ? null : reason, events: events.length};
}

export async function researchEvent(eventId) {
  const event = get('SELECT * FROM events WHERE id=?', eventId);
  if (!event) throw new Error('事件不存在');
  if (!aiConfigured()) throw new AIError('未配置 DeepSeek API Key', 0);
  const related = all('SELECT title,url,source,published FROM events WHERE id<>? AND (source=? OR title LIKE ?) ORDER BY published DESC LIMIT 5',
    event.id, event.source, `%${event.title.split(' ').slice(0, 3).join(' ')}%`);
  const context = [
    `## 目标事件\n标题：${event.title}\n来源：${event.source}\n时间：${event.published || '未提供'}\n链接：${event.url}\n摘要：${event.summary || '无'}`,
    related.length ? `## 同源或近义报道\n${related.map(r => `- [${r.title}](${r.url}) — ${r.source}`).join('\n')}` : '',
    '## 任务\n分析这条事件：发生了什么；对哪些公司/行业有直接影响；间接影响与传导路径；反方解释；还需要核实什么。不要给交易建议。',
  ].join('\n\n');
  const result = await chat([{role: 'system', content: SYSTEM}, {role: 'user', content: context}], {kind: 'event', maxTokens: 2000});
  const info = run('INSERT INTO reports(created_at,kind,title,body,sources,ai_status,model) VALUES(?,?,?,?,?,?,?)',
    new Date().toISOString(), 'event', `事件研究 · ${event.title.slice(0, 60)}`, `# 事件研究\n\n${result.text}`, JSON.stringify([event.url, ...related.map(r => r.url)]), 'ok', result.model);
  run('UPDATE event_details SET ai_summary=?, ai_status=?, updated_at=? WHERE id=?', result.text, 'ok', new Date().toISOString(), event.id);
  const report = get('SELECT * FROM reports WHERE id=?', info.lastInsertRowid);
  try { publishReport(report); } catch {}
  return {reportId: Number(info.lastInsertRowid), text: result.text};
}
