#!/usr/bin/env python3
"""OCR scanned finance PDFs (Fama chapters, Damodaran packets) into kb_pages."""
import glob, os, re, sqlite3, subprocess, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OCR = os.path.join(ROOT, 'scripts', 'ocr-pdf')
DB = os.path.expanduser('~/Library/Application Support/WealthOS/data/wealthos.sqlite')

BOOKS = {
    'fama-ch1': ('Foundations of Finance · Ch.1', '作者授权'),
    'fama-ch2': ('Foundations of Finance · Ch.2', '作者授权'),
    'fama-ch3': ('Foundations of Finance · Ch.3', '作者授权'),
    'fama-ch4': ('Foundations of Finance · Ch.4', '作者授权'),
    'fama-ch5': ('Foundations of Finance · Ch.5', '作者授权'),
    'fama-ch6': ('Foundations of Finance · Ch.6', '作者授权'),
    'fama-ch7': ('Foundations of Finance · Ch.7', '作者授权'),
    'fama-ch8': ('Foundations of Finance · Ch.8', '作者授权'),
    'damodaran1': ('Damodaran Valuation Notes I', '作者公开课程'),
    'damodaran2': ('Damodaran Valuation Notes II', '作者公开课程'),
}
FILES = {}
for p in glob.glob(os.path.expanduser('~/Downloads/Chapter-*.pdf')):
    m = re.match(r'Chapter-(\d+)', os.path.basename(p))
    if m: FILES[f'fama-ch{m.group(1)}'] = p
for p in glob.glob(os.path.expanduser('~/Downloads/books/Damodaran-*.pdf')):
    n = 'damodaran1' if 'Packet-1' in p else 'damodaran2'
    FILES[n] = p

con = sqlite3.connect(DB, timeout=60)
con.execute('PRAGMA busy_timeout=60000')
con.execute('PRAGMA journal_mode=WAL')

for key, path in sorted(FILES.items()):
    if key not in BOOKS: continue
    title, lic = BOOKS[key]
    book_id = 'pdf-' + key
    already = con.execute('SELECT COUNT(*) FROM kb_pages WHERE book_id=?', (book_id,)).fetchone()[0]
    if already > 3:
        print(f'skip {title} ({already} pages)', flush=True); continue
    print(f'== OCR {title} :: {os.path.basename(path)}', flush=True)
    tmp = tempfile.mktemp(suffix='.txt')
    r = subprocess.run([OCR, path, tmp], capture_output=True, text=True)
    if r.returncode != 0:
        print('  OCR failed', r.stderr[-300:], flush=True); continue
    raw = open(tmp, encoding='utf-8', errors='ignore').read()
    parts = re.split(r'---PAGE (\d+)---', raw)
    pages = []
    for i in range(1, len(parts), 2):
        pages.append((int(parts[i]), parts[i+1].strip()))
    con.execute('INSERT OR REPLACE INTO kb_books (book_id,title,slug,license,source_url,fetched_at) VALUES (?,?,?,?,?,?)',
                (book_id, title, key, lic, 'local:' + os.path.basename(path), time.strftime('%Y-%m-%dT%H:%M:%SZ')))
    saved = 0
    for no, text in pages:
        if len(text) < 100: continue
        con.execute('INSERT OR REPLACE INTO kb_pages (book_id,page_no,text) VALUES (?,?,?)', (book_id, no, text))
        con.execute('DELETE FROM kb_pages_fts WHERE book_id=? AND page_no=?', (book_id, no))
        con.execute('INSERT INTO kb_pages_fts (book_id,page_no,text) VALUES (?,?,?)', (book_id, no, text))
        saved += 1
    con.commit()
    print(f'  {saved}/{len(pages)} pages', flush=True)
print('done', flush=True)
