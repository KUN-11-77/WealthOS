import {esc, icon, shortTime, toast} from '../dom.js';
import {api} from '../api.js';

export const title = '设置';

export async function render(root, ctx) {
  const [settings, sources, status, usage] = await Promise.all([
    api.get('/api/settings'), api.get('/api/sources'), api.get('/api/status'), api.get('/api/usage'),
  ]);
  const totalUsd = usage.reduce((sum, row) => sum + (row.usd || 0), 0);
  const totalCalls = usage.reduce((sum, row) => sum + (row.calls || 0), 0);

  root.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">Settings</div><h1>设置</h1><p class="sub">来源、AI、外观与本机数据；所有修改即时生效</p></div></div>
    <div class="settings">

      <section class="card">
        <div class="card-head"><h3>AI 研究</h3><span class="meta">${settings.aiConfigured ? `<span class="badge ok">Key 已配置</span>` : '<span class="badge warn">未配置 Key</span>'}</span></div>
        <div class="setting-row"><div class="k">API Endpoint<small>兼容 OpenAI 的 chat/completions</small></div><div class="v"><input type="text" id="aiBase" value="${esc(settings.ai_base)}" style="min-width:280px"><button class="btn small" id="saveAiBase">保存</button></div></div>
        <div class="setting-row"><div class="k">模型<small>deepseek-chat 稳定；reasoner 更慢更贵</small></div><div class="v">
          <select id="aiModel">${['deepseek-chat', 'deepseek-reasoner'].map(m => `<option ${settings.ai_model === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
          <button class="btn small" id="saveModel">保存</button>
        </div></div>
        <div class="setting-row"><div class="k">连通性测试<small>只发送一句“OK”，消耗极少 token</small></div><div class="v"><button class="btn small" id="testAi">${icon('spark')} 测试 DeepSeek</button><span id="aiResult" class="faint"></span></div></div>
        <div class="setting-row"><div class="k">超时 / 输出上限<small>秒 / tokens</small></div><div class="v">
          <input type="number" id="aiTimeout" value="${esc(settings.ai_timeout_s)}" min="10" max="300" style="min-width:80px;width:80px">
          <input type="number" id="aiTokens" value="${esc(settings.ai_max_tokens)}" min="256" max="16000" style="min-width:90px;width:90px">
          <button class="btn small" id="saveAiLimits">保存</button>
        </div></div>
        <div class="setting-row"><div class="k">Key 存放<small>文件权限 600，不进 Git、不出现在导出</small></div><div class="v mono" style="font-size:11px">${esc(settings.secretPath)}</div></div>
        <div class="setting-row"><div class="k">用量<small>${totalCalls} 次调用 · 估算 $${totalUsd.toFixed(4)}</small></div><div class="v">
          ${usage.length ? `<div class="table-wrap" style="width:100%"><table class="data usage-table"><thead><tr><th>日期</th><th>模型</th><th class="r">输入</th><th class="r">输出</th><th class="r">调用</th></tr></thead><tbody>
            ${usage.slice(0, 8).map(row => `<tr><td>${esc(row.day)}</td><td class="faint">${esc(row.model)}</td><td class="r">${row.prompt ?? 0}</td><td class="r">${row.completion ?? 0}</td><td class="r">${row.calls}</td></tr>`).join('')}
          </tbody></table></div>` : '<span class="faint">还没有调用记录</span>'}
        </div></div>
      </section>

      <section class="card">
        <div class="card-head"><h3>来源诊断</h3><span class="meta">${sources.filter(s => s.enabled).length} 个启用 / 共 ${sources.length} 个</span></div>
        <div class="source-row faint" style="font-size:10.5px;text-transform:uppercase;letter-spacing:.04em">
          <span>来源</span><span>状态</span><span>最近检查</span><span>错误</span><span></span>
        </div>
        ${sources.map(source => `
          <div class="source-row">
            <div class="nm">${esc(source.name)}<small>${esc(source.category)} · ${esc(source.grade)}</small></div>
            <div>${source.enabled ? '<span class="badge ok">启用</span>' : '<span class="badge">暂停</span>'}${source.parked ? `<div class="faint" style="font-size:9.5px;margin-top:2px">${esc(source.parked)}</div>` : ''}</div>
            <div class="checked faint" style="font-size:10.5px">${esc(source.last_checked ? shortTime(source.last_checked) : '—')}</div>
            <div class="err">${esc(source.last_error || '')}</div>
            <div style="display:flex;gap:4px;justify-content:flex-end">
              <button class="btn small ghost" data-test="${esc(source.name)}" title="测试">${icon('refresh')}</button>
              <button class="switch" role="switch" aria-checked="${source.enabled ? 'true' : 'false'}" data-toggle="${esc(source.name)}" aria-label="切换 ${esc(source.name)}"></button>
            </div>
          </div>`).join('')}
      </section>

      <section class="card">
        <div class="card-head"><h3>刷新与后台</h3><span class="meta">服务常驻，间隔内不会重复抓取</span></div>
        <div class="setting-row"><div class="k">新闻间隔<small>10–1440 分钟</small></div><div class="v"><input type="number" id="newsInterval" value="${esc(settings.news_interval_min)}" min="10" max="1440" style="width:90px"><span class="faint">分钟</span><button class="btn small" id="saveInterval">保存</button></div></div>
        <div class="setting-row"><div class="k">行情间隔<small>Nasdaq 公开接口，过密会被限流</small></div><div class="v"><input type="number" id="quoteInterval" value="${esc(settings.quote_interval_min)}" min="10" max="1440" style="width:90px"><span class="faint">分钟</span></div></div>
        <div class="setting-row"><div class="k">自动简报<small>每天 07:30 后生成一份日报</small></div><div class="v"><button class="switch" role="switch" aria-checked="${settings.auto_briefing === '1'}" data-setting-toggle="auto_briefing"></button></div></div>
        <div class="setting-row"><div class="k">系统通知<small>当前版本未接入通知中心</small></div><div class="v"><span class="badge">未启用</span></div></div>
      </section>

      <section class="card">
        <div class="card-head"><h3>外观</h3></div>
        <div class="setting-row"><div class="k">主题<small>跟随系统或固定浅色/深色</small></div><div class="v">
          <select id="theme">${[['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']].map(([v, label]) => `<option value="${v}" ${settings.theme === v ? 'selected' : ''}>${label}</option>`).join('')}</select>
        </div></div>
        <div class="setting-row"><div class="k">排版<small>UI 用 San Francisco / 中文阅读用宋体</small></div><div class="v faint">系统字体栈，无在线字体 CDN</div></div>
      </section>

      <section class="card">
        <div class="card-head"><h3>本机数据</h3><span class="meta">只在本机，不上传</span></div>
        <div class="setting-row"><div class="k">数据库<small>${(status.dbBytes / 1024 / 1024).toFixed(1)} MB · ${status.counts.events} 条事件 / ${status.counts.reports} 份报告</small></div><div class="v"><button class="btn small" id="backup">${icon('download')} 备份</button><button class="btn small" id="export">导出 JSON</button></div></div>
        <div class="setting-row"><div class="k">Obsidian 研究库<small>${esc(status.vault.path)}</small></div><div class="v"><span class="badge ${status.vault.available ? 'ok' : ''}">${status.vault.available ? `${status.vault.files} 个文件` : '未创建'}</span><a class="btn small" href="obsidian://open?path=${encodeURIComponent(status.vault.path)}">在 Obsidian 打开</a></div></div>
        <div class="setting-row"><div class="k">数据边界<small>行情与新闻均为公开接口快照</small></div><div class="v faint" style="font-size:11px">不连接券商、不执行交易、不保存付费媒体全文</div></div>
      </section>

      <section class="card">
        <div class="card-head"><h3>关于</h3></div>
        <div class="setting-row"><div class="k">版本</div><div class="v mono">WealthOS ${esc(status.version)} · ${esc(status.now.slice(0, 10))}</div></div>
        <div class="setting-row"><div class="k">服务</div><div class="v mono">127.0.0.1:${status.port} · 仅回环</div></div>
        <div class="setting-row"><div class="k">安全</div><div class="v faint" style="font-size:11px">Host 校验、CSP、同源 POST；无 shell / 文件系统权限暴露给网页</div></div>
      </section>
    </div>
  `;

  const save = async (payload, message = '已保存') => {
    await api.post('/api/settings', payload);
    toast(message);
  };

  root.querySelector('#saveAiBase').addEventListener('click', () => save({ai_base: root.querySelector('#aiBase').value.trim()}));
  root.querySelector('#saveModel').addEventListener('click', () => save({ai_model: root.querySelector('#aiModel').value}));
  root.querySelector('#saveAiLimits').addEventListener('click', () => save({ai_timeout_s: root.querySelector('#aiTimeout').value, ai_max_tokens: root.querySelector('#aiTokens').value}));
  root.querySelector('#saveInterval').addEventListener('click', async () => {
    await save({news_interval_min: root.querySelector('#newsInterval').value, quote_interval_min: root.querySelector('#quoteInterval').value});
  });
  root.querySelector('#theme').addEventListener('change', e => {
    const value = e.target.value;
    ctx.setTheme(value);
    save({theme: value}, '主题已切换');
  });

  root.querySelector('#testAi').addEventListener('click', async e => {
    const btn = e.currentTarget;
    const out = root.querySelector('#aiResult');
    btn.disabled = true;
    out.textContent = '测试中…';
    try {
      const result = await api.post('/api/ai/test');
      out.className = 'positive';
      out.textContent = `${result.model} · ${result.latency}ms`;
    } catch (err) {
      out.className = 'negative';
      out.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });

  root.querySelectorAll('[data-toggle]').forEach(btn => btn.addEventListener('click', async () => {
    const name = btn.dataset.toggle;
    btn.disabled = true;
    try {
      const result = await api.post(`/api/sources/${encodeURIComponent(name)}/toggle`);
      toast(`${name} 已${result.enabled ? '启用' : '暂停'}`);
      await render(root, ctx);
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  }));

  root.querySelectorAll('[data-test]').forEach(btn => btn.addEventListener('click', async () => {
    const name = btn.dataset.test;
    btn.disabled = true;
    toast(`正在测试 ${name}…`);
    try {
      const result = await api.post(`/api/sources/${encodeURIComponent(name)}/test`);
      toast(result.ok ? `${name}：${result.items} 条，${result.latency}ms` : `${name} 失败：${result.error}`, result.ok ? '' : 'error');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }));

  root.querySelectorAll('[data-setting-toggle]').forEach(btn => btn.addEventListener('click', async () => {
    const key = btn.dataset.settingToggle;
    const next = btn.getAttribute('aria-checked') === 'true' ? '0' : '1';
    await save({[key]: next});
    btn.setAttribute('aria-checked', next === '1' ? 'true' : 'false');
  }));

  root.querySelector('#backup').addEventListener('click', async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const result = await api.post('/api/backup');
      toast(`已备份到 ${result.path.split('/').slice(-1)[0]}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
  root.querySelector('#export').addEventListener('click', () => window.open('/api/export', '_blank'));
}
