#!/usr/bin/env python3
"""Build passages + concept links + coverage from indexed pages. Idempotent."""
import hashlib, json, os, re, sqlite3, time
from datetime import datetime, timezone

DB = os.path.expanduser('~/Library/Application Support/WealthOS/data/wealthos.sqlite')
con = sqlite3.connect(DB, timeout=60)
con.execute('PRAGMA busy_timeout=60000')
con.execute('PRAGMA journal_mode=WAL')

BOOK_MODULES = {
    'pdf-principles-financial-accounting': 'm-accounting',
    'pdf-principles-managerial-accounting': 'm-accounting',
    'pdf-principles-finance': 'm-finance',
    'pdf-principles-economics-3e': 'm-macro',
    'pdf-introductiontobusiness': 'm-strategy',
    'pdf-principles-management': 'm-strategy',
    'pdf-business-ethics': 'm-strategy',
    'pdf-entrepreneurship': 'm-strategy',
    'pdf-principles-marketing': 'm-marketing',
    'pdf-damodaranvaluationpacket1': 'm-finance',
    'pdf-damodaranvaluationpacket2': 'm-finance',
    'pdf-moneyandbanking': 'm-macro',
    'pdf-strategicmanagement2e': 'm-strategy',
    'pdf-introductiontofinancialanalysis': 'm-accounting',
    'pdf-lorigfinancialderivatives': 'm-markets',
    'pdf-kaplanintroeconometrics': 'm-ops',
    'pdf-usingpythonforeconometrics': 'm-ops',
    'pdf-fama-ch1': 'm-finance', 'pdf-fama-ch2': 'm-finance', 'pdf-fama-ch3': 'm-finance',
    'pdf-fama-ch4': 'm-finance', 'pdf-fama-ch5': 'm-finance', 'pdf-fama-ch6': 'm-finance',
    'pdf-fama-ch7': 'm-finance', 'pdf-fama-ch8': 'm-finance',
    'pdf-introductory-statistics-2e': 'm-ops',
}
for book, module in BOOK_MODULES.items():
    con.execute('UPDATE kb_books SET module_id=? WHERE book_id=?', (module, book))
con.commit()

def chunks(text, size=480):
    paras = [p.strip() for p in re.split(r'\n+', text) if p.strip()]
    out, buf = [], ''
    for p in paras:
        if len(buf) + len(p) + 1 <= size:
            buf = (buf + ' ' + p).strip()
        else:
            if buf: out.append(buf)
            if len(p) > size:
                for i in range(0, len(p), size): out.append(p[i:i+size])
                buf = ''
            else:
                buf = p
    if buf: out.append(buf)
    return out

pages = con.execute('SELECT book_id,page_no,text FROM kb_pages ORDER BY book_id,page_no').fetchall()
print('pages', len(pages), flush=True)
made = 0
for book_id, page_no, text in pages:
    for i, ch in enumerate(chunks(text)):
        pid = f'{book_id}:{page_no}:{i}'
        h = hashlib.sha1(ch.encode('utf-8')).hexdigest()[:16]
        con.execute('INSERT OR REPLACE INTO kb_passages (passage_id,book_id,page_no,seq,heading,text,char_len,hash) VALUES (?,?,?,?,?,?,?,?)',
                    (pid, book_id, page_no, i, None, ch, len(ch), h))
        made += 1
    if made % 2000 < 4:
        con.commit(); print('passages', made, flush=True)
con.commit()
print('passages total', made, flush=True)

# Concept -> passages via alias FTS, module-filtered to the concept's module first.
con.execute('DELETE FROM kb_concept_sources')
concepts = con.execute('SELECT concept_id,module_id,alias,title FROM curriculum_concepts').fetchall()
linked = 0
for cid, module, alias, title in concepts:
    q = alias or title
    try:
        rows = con.execute('''SELECT f.book_id,f.page_no,f.text,b.module_id FROM kb_pages_fts f
                              JOIN kb_books b ON b.book_id=f.book_id
                              WHERE kb_pages_fts MATCH ? LIMIT 400''', (q,)).fetchall()
    except Exception:
        rows = []
    # prefer same module, then others; cap 3 per book, 12 per concept
    same = [r for r in rows if r[3] == module]
    other = [r for r in rows if r[3] != module]
    picked, per_book = [], {}
    def take(seq, cap=3, max_total=12):
        for book, page, text, _ in seq:
            if len(picked) >= max_total: return
            if per_book.get(book, 0) >= cap: continue
            per_book[book] = per_book.get(book, 0) + 1
            picked.append((book, page, text))
    take(same, cap=2, max_total=6)
    take(other, cap=2, max_total=12)
    take(same, cap=3, max_total=12)
    domain = re.compile(r'contract|price|hedge|risk|market|cost|yield|stock|inventory|bond|derivative|commodity|bank|loan|funding|government|securities|borrow|投资|期货|价格|成本|库存|收益|债券|银行|融资', re.I)
    for book, page, text in picked:
        tl = text.lower(); term = q.lower()
        count = tl.count(term)
        first = tl.find(term)
        # Reject front matter/acknowledgements and passing mentions that are not
        # about the concept itself.
        if re.search(r'Stand Together|Charitable Foundation', text) and count < 3:
            continue
        if count < 1:
            continue
        if count < 2 and not (0 <= first < 1200 and domain.search(text)):
            continue
        # find a passage on that page containing the term
        row = con.execute('SELECT passage_id,text FROM kb_passages WHERE book_id=? AND page_no=? ORDER BY seq LIMIT 20', (book, page)).fetchall()
        target = next((r for r in row if q.lower() in r[1].lower()), None)
        # Do not attach an arbitrary passage when the term is absent: that is how
        # "term structure" ended up linked to a sustainability page.
        if not target: continue
        con.execute('INSERT OR REPLACE INTO kb_concept_sources (concept_id,passage_id,book_id,page_no,score) VALUES (?,?,?,?,?)',
                    (cid, target[0], book, page, 1.0))
        linked += 1
con.commit()
print('concept sources', linked, flush=True)
print('done', flush=True)
