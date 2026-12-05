import { useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { SystemStatus } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { timeAgo } from '../../shared/format.ts';

const SYNC_KINDS: Array<{ kind: string; label: string; hint: string }> = [
  { kind: 'news', label: '新闻', hint: 'RSS 来源，只存标题/摘要/链接' },
  { kind: 'quotes', label: '行情', hint: 'Nasdaq 报价 + 历史日线' },
  { kind: 'filings', label: 'SEC 申报', hint: '各公司最近 20 条申报' },
  { kind: 'facts', label: '财务事实', hint: 'XBRL 年度/季度核心指标' },
  { kind: 'macro', label: '宏观序列', hint: 'FRED 7 条序列' },
];

export function SettingsPage() {
  const { data, error, loading, reload } = useCommand<SystemStatus>('system.status');
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);

  const runSync = async (kinds: string[]) => {
    setBusy(kinds.join(','));
    setLog((l) => [`开始同步：${kinds.join(', ')}`, ...l]);
    try {
      const result = await cmd<{ results: Array<{ kind: string; ok: boolean; items: number; error?: string }> }>('system.sync', { kinds });
      for (const r of result.results) {
        setLog((l) => [`${r.ok ? '✓' : '✗'} ${r.kind} · ${r.items} 项${r.error ? ` · ${r.error}` : ''}`, ...l]);
      }
      reload();
    } catch (e) {
      setLog((l) => [`✗ 同步失败：${(e as Error).message}`, ...l]);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">Settings</div>
          <h1 className="page-title">设置与数据源</h1>
          <p className="page-sub">每个来源的许可、刷新状态与最近错误都可见；没有授权的内容不会被假装成自有数据。</p>
        </div>
        <div className="row">
          <button className="btn primary" onClick={() => runSync(SYNC_KINDS.map((s) => s.kind))} disabled={busy !== null}>
            {busy ? '同步中…' : '全部同步'}
          </button>
        </div>
      </div>

      {error ? <ErrorNote message={error.message} /> : null}
      {loading && !data ? <Card className="card-pad"><Loading lines={6} /></Card> : null}

      {data ? (
        <>
          <div className="tiles" style={{ marginBottom: 16 }}>
            {Object.entries(data.counts).map(([key, value]) => (
              <div className="tile" key={key}>
                <div className="kicker">{key}</div>
                <div className="v num">{value.toLocaleString('en-US')}</div>
              </div>
            ))}
          </div>

          <div className="grid two">
            <Card>
              <CardHead title="数据来源" meta={`${data.sources.length} 个`} />
              <div style={{ overflowX: 'auto' }}>
                <table className="data">
                  <thead>
                    <tr><th>来源</th><th>类型</th><th>许可</th><th>最近抓取</th><th>状态</th></tr>
                  </thead>
                  <tbody>
                    {data.sources.map((s) => (
                      <tr key={s.sourceId}>
                        <td>
                          <div style={{ fontWeight: 550 }}>{s.name}</div>
                          <div className="tiny faint">{s.provider}</div>
                        </td>
                        <td className="small muted">{s.kind}</td>
                        <td className="tiny muted" style={{ maxWidth: 200 }}>{s.licenseNote ?? '—'}</td>
                        <td className="num small">{s.lastFetchAt ? timeAgo(s.lastFetchAt) : '从未'}</td>
                        <td>
                          {s.lastStatus === 'ok' ? <Badge tone="ok">正常</Badge> : s.lastStatus === 'error' ? <Badge tone="bad">失败</Badge> : <Badge>未运行</Badge>}
                          {s.lastError ? <div className="tiny" style={{ color: 'var(--negative)', maxWidth: 220 }}>{s.lastError}</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <div className="stack" style={{ gap: 16 }}>
              <Card>
                <CardHead title="同步" meta={data.lastSync ? `最近：${data.lastSync.kind} · ${timeAgo(data.lastSync.startedAt)}` : '尚未运行'} />
                <div className="card-pad stack" style={{ gap: 8 }}>
                  {SYNC_KINDS.map((s) => (
                    <div key={s.kind} className="row" style={{ gap: 10 }}>
                      <button className="btn sm" onClick={() => runSync([s.kind])} disabled={busy !== null}>
                        {busy === s.kind ? '运行中…' : s.label}
                      </button>
                      <span className="tiny muted">{s.hint}</span>
                    </div>
                  ))}
                </div>
              </Card>

              <Card>
                <CardHead title="运行信息" />
                <div className="card-pad tiny muted stack" style={{ gap: 5 }}>
                  <span>版本 {data.version} · 本地单机（Local-first）</span>
                  <span>数据库：{data.dbPath}</span>
                  <span>服务只监听 127.0.0.1；端口由 WEALTHOS_PORT 控制。</span>
                  <span>凭据不写入数据库；AI Key 通过环境变量或系统钥匙串提供。</span>
                </div>
              </Card>

              <Card>
                <CardHead title="同步日志" />
                <div className="card-pad mono" style={{ maxHeight: 200, overflow: 'auto', fontSize: 11.5 }}>
                  {log.length ? log.map((line, i) => <div key={i} className="tiny" style={{ color: line.startsWith('✓') ? 'var(--positive)' : line.startsWith('✗') ? 'var(--negative)' : 'var(--muted)' }}>{line}</div>) : <span className="tiny faint">运行一次同步查看结果。</span>}
                </div>
              </Card>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
