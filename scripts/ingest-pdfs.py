#!/usr/bin/env python3
"""Index downloaded OpenStax PDFs page by page (text only, local, no redistribution)."""
import glob, os, re, sqlite3, sys, time
from pypdf import PdfReader

DB = os.path.expanduser('~/Library/Application Support/WealthOS/data/wealthos.sqlite')
BOOKS = {
    'fama-ch1': ('金融 · Foundations of Finance（Fama）第 1 章', '作者授权'),
    'fama-ch2': ('金融 · Foundations of Finance（Fama）第 2 章', '作者授权'),
    'fama-ch3': ('金融 · Foundations of Finance（Fama）第 3 章', '作者授权'),
    'fama-ch4': ('金融 · Foundations of Finance（Fama）第 4 章', '作者授权'),
    'fama-ch5': ('金融 · Foundations of Finance（Fama）第 5 章', '作者授权'),
    'fama-ch6': ('金融 · Foundations of Finance（Fama）第 6 章', '作者授权'),
    'fama-ch7': ('金融 · Foundations of Finance（Fama）第 7 章', '作者授权'),
    'fama-ch8': ('金融 · Foundations of Finance（Fama）第 8 章', '作者授权'),
    'damodaranvaluationpacket1': ('估值 · Damodaran 估值讲义 I', '作者公开课程'),
    'damodaranvaluationpacket2': ('估值 · Damodaran 估值讲义 II', '作者公开课程'),
    'moneyandbanking': ('宏观 · Money and Banking', 'CC BY'),
    'kaplanintroeconometrics': ('计量 · Introductory Econometrics', '作者公开'),
    'usingpythonforeconometrics': ('计量 · Using Python for Econometrics', '作者公开'),
    'strategicmanagement2e': ('战略 · Strategic Management 2e', 'CC BY'),
    'introductiontofinancialanalysis': ('财报 · Introduction to Financial Analysis', 'CC BY'),
    'lorigfinancialderivatives': ('衍生品 · An Introduction to Financial Derivatives', 'CC BY-SA 4.0'),
    'principles-financial-accounting': ('会计 · 财务会计（第 1 卷）', 'CC BY 4.0'),
    'principles-managerial-accounting': ('会计 · 管理会计（第 2 卷）', 'CC BY 4.0'),
    'principles-finance': ('金融 · 公司理财', 'CC BY 4.0'),
    'principles-economics-3e': ('经济 · 宏观经济学', 'CC BY 4.0'),
    'introductiontobusiness': ('商业 · 商业概论', 'CC BY 4.0'),
    'principles-management': ('管理 · 管理学', 'CC BY 4.0'),
    'introductory-statistics-2e': ('统计 · 统计学', 'CC BY 4.0'),
    'principles-marketing': ('营销 · 市场营销', 'CC BY 4.0'),
    'business-ethics': ('商业 · 商业伦理', 'CC BY 4.0'),
    'entrepreneurship': ('创业 · 创业学', 'CC BY 4.0'),
}

def key(path):
    name = os.path.basename(path).lower()
    b = re.sub(r'[^a-z0-9]+', '', name)
    m = re.match(r'chapter-(\d+)', name)
    if m and 'fama' not in name:
        k = f'fama-ch{m.group(1)}'
        return k if k in BOOKS else None
    for k in BOOKS:
        if re.sub(r'[^a-z0-9]+', '', k) in b:
            return k
    return None

def norm(t):
    t = t.replace('\u00ad', '')
    t = re.sub(r'[ \t]+', ' ', t)
    t = re.sub(r'\n{2,}', '\n', t)
    return t.strip()

con = sqlite3.connect(DB, timeout=60)
con.execute('PRAGMA journal_mode=WAL')
con.execute('PRAGMA busy_timeout=60000')
files = sorted(glob.glob(os.path.expanduser('~/Downloads/*.pdf'))) + sorted(glob.glob(os.path.expanduser('~/Downloads/books/*.pdf')))
for path in files:
    k = key(path)
    if not k:
        continue
    title, lic = BOOKS[k]
    book_id = 'pdf-' + k
    already = con.execute('SELECT COUNT(*) FROM kb_pages WHERE book_id=?', (book_id,)).fetchone()[0]
    if already > 100 and not os.environ.get('FORCE'):
        print(f'== skip {title} ({already} pages already indexed)', flush=True); continue
    print(f'== {title} :: {os.path.basename(path)}', flush=True)
    try:
        reader = PdfReader(path)
    except Exception as e:
        print('  ERR', e, flush=True); continue
    con.execute('INSERT OR REPLACE INTO kb_books (book_id,title,slug,license,source_url,fetched_at) VALUES (?,?,?,?,?,?)',
                (book_id, title, k, lic, 'local:' + os.path.basename(path), time.strftime('%Y-%m-%dT%H:%M:%SZ')))
    saved = 0
    for i, page in enumerate(reader.pages, start=1):
        try:
            text = norm(page.extract_text() or '')
        except Exception:
            continue
        if len(text) < 120:
            continue
        con.execute('INSERT OR REPLACE INTO kb_pages (book_id,page_no,text) VALUES (?,?,?)', (book_id, i, text))
        con.execute('DELETE FROM kb_pages_fts WHERE book_id=? AND page_no=?', (book_id, i))
        con.execute('INSERT INTO kb_pages_fts (book_id,page_no,text) VALUES (?,?,?)', (book_id, i, text))
        saved += 1
        if saved % 20 == 0:
            con.commit(); print(f'  {saved} pages', flush=True)
    con.commit()
    print(f'  done: {saved}/{len(reader.pages)} pages', flush=True)
print('all done', flush=True)
