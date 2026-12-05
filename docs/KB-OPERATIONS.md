# 知识库运维：如何加一本书

> 目标：任何新书都能在 10 分钟内变成“可检索、可引用、可覆盖统计”的知识源，且不破坏已有数据。

## 0. 目录约定

- PDF 放进 `~/Downloads/books/`（或任意目录，告诉我就行）
- 文件名尽量包含书名，如 `Damodaran-Investment-Valuation.pdf`
- 商业版权书只做本地索引，不对外分发原文；正文引用不超过两句

## 1. 入库（四步）

```
1) 识别：书名/版次/许可/模块  → 写入 kb_books
2) 抽页：PDF → kb_pages（按页）
3) 切段：页 → kb_passages（250–500 字，保留页码）
4) 建链：概念 ↔ passage（kb_concept_sources）
```

对应脚本：

```bash
# 2) 页级索引（幂等，已索引的书自动跳过）
python3 scripts/ingest-pdfs.py

# 3) 段落 + 4) 概念链接 + 覆盖率
python3 scripts/kb-build.py
```

## 2. 新书需要补的两处配置

**a. 模块映射**：`scripts/kb-build.py` 顶部的 `BOOK_MODULES`
- 会计 → `m-accounting`
- 公司金融/估值 → `m-finance`
- 宏观/经济 → `m-macro`
- 战略/管理/商业模式 → `m-strategy`
- 营销/定价 → `m-marketing`
- 运营/统计 → `m-ops`

**b. 文件名识别**：`scripts/ingest-pdfs.py` 的 `BOOKS` 字典
- key 用文件名里能稳定出现的英文片段（不要带空格）
- value：中文书名、许可

> 加书时如果文件名识别不到，脚本会跳过；日志里会显示未识别的文件。

## 3. 质量检查（每次加书后跑）

```bash
# 覆盖率：每个概念有几本书、几段原文
kb.coverage

# 抽查：某概念命中的原文页
kb.retrieve {conceptId: "c-revenue"}

# 生成一节课，检查来源是否标注“《书》第 N 页”
lesson.generate {conceptId: "c-revenue"}
```

验收标准：
- 每个概念 ≥2 本书、≥3 段原文（否则标 `thin`，不进日报主线）
- 会计概念命中会计书，金融概念命中金融书（模块过滤）
- 生成内容引用的页码能在 PDF 里对上

## 4. 去重与版本

- 同一本书网页版 + PDF 版：保留 PDF，网页版标 `status=superseded`（待做）
- 同书名不同版次：并存，`edition` 区分；检索默认只查 `active`
- 文件哈希变化：视为新版，重新入库，不覆盖旧版

## 5. 当前状态（2026-12-06）

- 10 本 PDF、7,009 页、46,574 个 passage
- 13 个概念全部 ≥2 本书、≥3 段原文（无 thin）
- 检索：模块加权 + 页码 + passage hash
- 课程生成：自动引用“《书》第 N 页”
