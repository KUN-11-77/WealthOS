import { useEffect, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { timeAgo } from '../../shared/format.ts';

type NoteRow = { noteId: string; projectId: string | null; projectTitle: string | null; title: string; updatedAt: string; tags: string[] };
type Note = {
  noteId: string; projectId: string | null; title: string; bodyMd: string; updatedAt: string;
  tags: string[]; links: Array<{ noteId: string; title: string }>; backlinks: Array<{ noteId: string; title: string }>;
};

export function KnowledgePage({ initialNote }: { initialNote?: string }) {
  const [selected, setSelected] = useState<string | null>(initialNote ?? null);
  const [creating, setCreating] = useState(false);
  const [exportInfo, setExportInfo] = useState<string | null>(null);
  const { data, error, loading, reload } = useCommand<{ items: NoteRow[] }>('knowledge.notes');
  const tags = useCommand<{ items: Array<{ tag: string; n: number }> }>('knowledge.tags');
  const [tagFilter, setTagFilter] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!selected && data?.items.length) setSelected(data.items[0].noteId);
  }, [data, selected]);

  const visibleNotes = (data?.items ?? []).filter((n) => !tagFilter || n.tags.includes(tagFilter));

  const exportVault = async () => {
    try {
      const result = await cmd<{ ok: boolean; dir?: string; files?: number; error?: string }>('knowledge.export', {});
      setExportInfo(result.ok ? `已导出 ${result.files} 个文件到 ${result.dir}` : result.error ?? '导出失败');
    } catch (e) {
      setExportInfo((e as Error).message);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">Knowledge</div>
          <h1 className="page-title">知识</h1>
          <p className="page-sub">笔记与研究备忘录是本地资产。导出为 Markdown 时写入新的时间戳目录，绝不覆盖已有 Vault。</p>
        </div>
        <div className="row">
          <button className="btn" onClick={exportVault}>导出 Vault</button>
          <button className="btn primary" onClick={() => { setCreating(true); setSelected(null); }}>新建笔记</button>
        </div>
      </div>

      {exportInfo ? <p className="small" style={{ color: 'var(--positive)' }}>{exportInfo}</p> : null}
      {error ? <ErrorNote message={error.message} /> : null}

      <div className="grid two">
        <Card>
          <CardHead title="笔记" meta={data ? `${data.items.length} 条` : undefined} />
          <div className="card-pad" style={{ paddingTop: 4 }}>
            {loading && !data ? <Loading lines={5} /> : null}
            {!loading && !data?.items.length && !creating ? <Empty title="还没有笔记" hint="从一次研究项目或一条报道开始记录。" /> : null}
            {tags.data?.items.length ? (
              <div className="pill-row" style={{ marginBottom: 8 }}>
                {tags.data.items.map((t) => (
                  <button key={t.tag} className="btn sm" aria-pressed={tagFilter === t.tag} onClick={() => setTagFilter(tagFilter === t.tag ? undefined : t.tag)}>
                    #{t.tag} · {t.n}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="story-list">
              {visibleNotes.map((n) => (
                <button
                  key={n.noteId}
                  className="story"
                  onClick={() => { setSelected(n.noteId); setCreating(false); }}
                  style={{ background: selected === n.noteId ? 'var(--surface-2)' : undefined, borderRadius: 6, paddingLeft: 8, paddingRight: 8 }}
                >
                  <div className="story-title" style={{ fontSize: 15 }}>{n.title}</div>
                  <div className="story-meta">
                    <span>{timeAgo(n.updatedAt)}</span>
                    {n.tags.map((t) => <span key={t} className="tiny" style={{ color: 'var(--accent)' }}>#{t}</span>)}
                    {n.projectTitle ? <><span>·</span><span>{n.projectTitle}</span></> : null}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </Card>

        <Card>
          <CardHead title={creating ? '新建笔记' : '编辑器'} meta="Markdown" />
          {creating ? (
            <NoteEditor note={null} onSaved={(id) => { setCreating(false); setSelected(id); reload(); }} />
          ) : selected ? (
            <NoteLoader noteId={selected} onSaved={reload} />
          ) : (
            <Empty title="选择或新建一条笔记" />
          )}
        </Card>
      </div>
    </div>
  );
}

function NoteLoader({ noteId, onSaved }: { noteId: string; onSaved: () => void }) {
  const { data, error, loading } = useCommand<Note>('knowledge.note', { noteId }, [noteId]);
  if (error) return <div className="card-pad"><ErrorNote message={error.message} /></div>;
  if (loading && !data) return <div className="card-pad"><Loading lines={6} /></div>;
  if (!data) return null;
  return <NoteEditor note={data} key={data.noteId} onSaved={onSaved} />;
}

function NoteEditor({ note, onSaved }: { note: Note | null; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.bodyMd ?? '');
  const [tagsText, setTagsText] = useState((note?.tags ?? []).join(', '));
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      const tags = tagsText.split(/[,，\s]+/).map((t) => t.replace(/^#/, '').trim()).filter(Boolean);
      const result = await cmd<{ noteId: string }>('knowledge.saveNote', { noteId: note?.noteId, title, bodyMd: body, tags });
      setStatus(`已保存 · ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`);
      onSaved(result.noteId);
    } catch (e) {
      setStatus((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card-pad stack" style={{ gap: 10 }}>
      <input className="input" placeholder="笔记标题" value={title} onChange={(e) => setTitle(e.target.value)} />
      <input className="input" placeholder="标签，用逗号分隔（例如：AAPL, 服务毛利）" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
      <textarea className="input" rows={14} placeholder="用 Markdown 记录观察、证据与问题；[[另一条笔记标题]] 会建立反向链接。" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="row">
        <button className="btn primary" onClick={save} disabled={saving || !title.trim()}>{saving ? '保存中…' : '保存'}</button>
        {status ? <span className="tiny muted">{status}</span> : null}
        <span className="spacer" />
        {note ? <Badge>更新于 {timeAgo(note.updatedAt)}</Badge> : <Badge tone="accent">草稿</Badge>}
      </div>

      {note && (note.links.length || note.backlinks.length) ? (
        <div className="tiny muted" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          {note.links.length ? <div>链接到：{note.links.map((l) => l.title).join('、')}</div> : null}
          {note.backlinks.length ? <div>被引用：{note.backlinks.map((l) => l.title).join('、')}</div> : null}
        </div>
      ) : null}
    </div>
  );
}
