import type { AiResult } from './types.ts';
import { Badge } from '../design-system/ui.tsx';

/** Renders a model answer with its verified citations; never hides the "需核验" status. */
export function AiPanel({ result, onClose }: { result: AiResult; onClose: () => void }) {
  const tone = result.status === 'ok' ? 'accent' : 'warn';
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface-2)', padding: 12, marginTop: 12 }}>
      <div className="row" style={{ gap: 6 }}>
        <Badge tone={tone}>AI · {result.prompt.id} v{result.prompt.version}</Badge>
        <span className="tiny faint">模型输出，需核验</span>
        <span className="spacer" />
        <button className="btn ghost sm" onClick={onClose}>收起</button>
      </div>

      {result.status === 'ok' ? (
        <>
          <p className="reading" style={{ fontSize: 13.5, margin: '8px 0' }}>{result.answer}</p>
          <div className="kicker" style={{ marginBottom: 4 }}>引用（原文校验通过）</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 16 }}>
            {result.citations.map((c) => (
              <li key={`${c.sourceId}-${c.quote.slice(0, 12)}`} style={{ marginBottom: 4 }}>
                「{c.quote}」 — <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a>
              </li>
            ))}
          </ul>
          {result.unknowns.length ? (
            <div className="tiny faint" style={{ marginTop: 8 }}>未知项：{result.unknowns.join('；')}</div>
          ) : null}
          {result.usage ? (
            <div className="tiny faint" style={{ marginTop: 6 }}>
              tokens {result.usage.promptTokens}/{result.usage.completionTokens} · 估算费用 ${result.usage.costUsd}
            </div>
          ) : null}
        </>
      ) : (
        <p className="small" style={{ margin: '8px 0 0' }}>
          {result.message ?? '未生成内容。'}
          {result.warnings.length ? <span className="tiny faint">（{result.warnings.join('；')}）</span> : null}
        </p>
      )}
    </div>
  );
}
