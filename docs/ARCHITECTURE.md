# 架构

## 运行形态

一个常驻的 Node 进程 + 一个 SQLite 文件 + 一组静态前端模块。没有构建步骤、没有前端框架、没有外部 CDN。

```text
launchd (com.wealthos.terminal)
   └── node src/server.mjs  ── 127.0.0.1:8765
         ├── /api/*        JSON 路由（同步查询 + 后台采集任务）
         ├── /             web/index.html（ES modules）
         ├── scheduler     60s tick：新闻/行情/宏观/自动简报
         └── SQLite        data/wealthos.sqlite（WAL）

外部：
  RSS ×10        → 事件
  Nasdaq API     → 报价
  FRED CSV       → 宏观观测
  SEC EDGAR      → 申报 + XBRL 财务
  DeepSeek API   → 简报 / 事件研究
  Obsidian Vault → Markdown 报告
```

## 模块职责

| 模块 | 职责 | 失败时的行为 |
| --- | --- | --- |
| `src/server.mjs` | 路由、静态资源、调度、设置读写 | 路由异常返回 JSON 错误，不崩溃 |
| `src/lib/db.mjs` | schema、迁移、设置、备份、来源健康 | 迁移失败直接退出（避免半写） |
| `src/lib/net.mjs` | `curl` 封装：超时、重试、UA、代理继承 | 抛出带 stderr 摘要的错误 |
| `src/lib/text.mjs` | 去标签、实体解码、日期、URL 归一化 | 纯函数 |
| `collectors/news.mjs` | RSS 解析、相关性/促销过滤、主题与实体、打分 | 单源失败只记录健康，不影响其他源 |
| `collectors/macro.mjs` | FRED CSV → 观测表 | 单序列失败记录错误，其他继续 |
| `collectors/quotes.mjs` | Nasdaq 报价 → 报价表 | 单标的失败计数，返回部分成功 |
| `collectors/sec.mjs` | submissions / companyfacts | 超时或结构变化时返回错误，不写脏数据 |
| `research/deepseek.mjs` | chat/completions、用量、错误分类 | 401/402/429 映射为可读中文 |
| `research/briefing.mjs` | 选事件、拼上下文、提示词、规则降级 | AI 失败自动模板化并标注原因 |
| `knowledge.mjs` | 写入 Obsidian Vault（frontmatter + 来源索引） | 写入失败只记日志 |

## 数据模型（SQLite）

| 表 | 主键 | 说明 |
| --- | --- | --- |
| `events` | id（url 唯一） | 标题、链接、来源、发布时间、摘要、主题、评分 |
| `event_details` | id | 实体标签、正文状态、AI 摘要状态 |
| `events_fts` | rowid | FTS5 外部内容表，触发器同步 |
| `reports` | id | 日报/周报/事件研究/公司研究正文与来源 |
| `notes` | id | 手写笔记、研究记录、划线（kind 区分） |
| `quotes` | (symbol, trade_at) | 带来源交易时间的报价快照 |
| `macro_observations` | (series, date) | FRED 观测值 |
| `filings` | accession | SEC 申报 |
| `financials` | (symbol, period_ending) | XBRL 关键科目，按财年 |
| `link_checks` | url | 阅读矩阵链接的最近一次可达性检查 |
| `source_health` / `sources` | name | 来源健康与启停 |
| `settings` | key | 非敏感配置 |
| `usage` | id | AI token 与成本估算 |
| `jobs` | id | 每次采集/生成任务的运行记录 |

迁移采用 `CREATE TABLE IF NOT EXISTS` + `PRAGMA user_version` 约定；升级前用 `VACUUM INTO` 备份（`lib/db.mjs#backup`）。

## 调度

`tick()` 每 60 秒执行一次，读 `settings` 中的上次时间戳：

- 新闻：`news_interval_min`（默认 10，可调 10–1440）
- 行情：`quote_interval_min`（默认 10）
- 宏观：固定 24 小时
- 自动简报：本地时间 07:30 之后、当天未生成、且存在事件时触发

`busy` 标志防止同一类任务重入；每类任务都写 `jobs` 表，页面“设置 → 来源诊断”与 `/api/status` 可查。

## AI 管线

```text
selectEvents(days, limit)
  → buildContext(行情 + 宏观 + 候选新闻，全部带 URL)
  → system prompt（只允许提供的数据；区分事实/陈述/推断/待核查；禁交易建议）
  → chat(deepseek-chat, 4096 tokens, 90s)
  → 成功：Markdown 报告 + 用量入库 + Obsidian 发布
  → 失败：fallbackBriefing(数据快照, 原因) + ai_status=fallback
```

事件研究复用同一 system prompt，输入为目标事件 + 同源/近义报道，输出写入 `reports(kind=event)` 并回填 `event_details.ai_summary`。

## 安全模型

- 绑定 `127.0.0.1`；Host 白名单；CSP `default-src 'self'`；`X-Frame-Options: DENY`。
- 写接口校验 `Origin`；请求体上限 200 KB。
- 密钥只从 `.secret.json` 或 `DEEPSEEK_API_KEY` 读取；API 永不返回密钥，只返回是否配置。
- 前端不使用 `innerHTML` 渲染未净化内容：报告走 marked + DOMPurify，事件/标题一律 `esc()`。
- 应用层不提供 shell 执行、文件浏览或任意 URL 代理。

## 扩展点

- 新来源：在 `src/config.mjs#SOURCES` 增加一条，`sources` 表自动播种，重启生效。
- 新宏观序列：`MACRO_SERIES` 增加 id/名称/单位，图表在 `web/js/views/markets.js` 注册即可。
- 新公司：`COMPANIES` 增加 symbol/CIK，SEC 与报价自动覆盖。
- 新视图：`web/js/views/<name>.js` 导出 `title` 与 `render(root, ctx)`，在 `web/js/app.js` 的 `VIEWS` 注册。
