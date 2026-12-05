# 架构说明

```
┌─────────────── 浏览器窗口 ───────────────┐
│ React 模块（today/news/markets/research/ │
│ knowledge/settings）+ Design System       │
└───────────────┬──────────────────────────┘
                │ POST /api/cmd { name, payload }
┌───────────────▼──────────────────────────┐
│ core/http/server.ts  (127.0.0.1, Host 校验)│
│ core/commands/handlers.ts  命令注册表      │
│ core/services/*            查询与领域编排  │
│ core/domain/*              纯函数（可测）  │
│ core/infrastructure/*      DB / HTTP /     │
│                            Provider / Sync │
└───────────────┬──────────────────────────┘
                │ node:sqlite (WAL)
         data/wealthos.sqlite
```

## 依赖方向

`UI → commands → services → domain → infrastructure adapter`。domain 不 import services；services 不 import http；adapters 不 import services。迁移到 Tauri 时只需替换 `http/server.ts` 为 command bridge。

## 命令契约

请求：`{ "name": "research.dossier", "payload": { "symbol": "AAPL" } }`

成功：`{ "ok": true, "data": … }`

失败：HTTP 400/404 + `{ "ok": false, "error": { "code": "VALIDATION|NOT_FOUND|CONFLICT|UNAVAILABLE|PROVIDER_ERROR|INTERNAL", "message": "…", "details": {} } }`

命令清单见 `core/src/commands/handlers.ts`；共享类型见 `core/src/contracts/types.ts`（前端通过 `frontend/src/shared/api/types.ts` 直接引用同一份文件，避免契约漂移）。

## 同步管线

| 管线 | 适配器 | 落库 | 幂等键 |
| --- | --- | --- | --- |
| 新闻 | RSS/Atom（自写解析器） | `articles` + FTS + 实体关联 | `canonical_url`、`content_hash` |
| 事件 | 确定性聚类（token Jaccard + 48h 窗口） | `events` + `event_articles` | `event_id = ev-<hash(seed title, time)>` |
| 申报 | SEC submissions JSON | `filings` | `accession` |
| 财务 | SEC companyfacts JSON | `financial_facts` | `(company, concept, period_end, type, accession)` |
| 行情 | Nasdaq info/historical，Yahoo/Stooq 兜底 | `quotes`、`bars` | `(instrument, ts)` |
| 宏观 | FRED CSV | `macro_observations` | `(series, date)` |

每次运行写入 `sync_jobs`；每个来源更新 `sources.last_fetch_at / last_status / last_error`。失败不抛出到 UI 顶层，而是作为可读状态返回。

## 研究闭环

`research.dossier` 汇总公司身份 + 行情 + 财务事实 + 申报 + 报道 + 项目。财务事实按概念取最新年度值，并**丢弃最新期间前 400 天以外的概念**（例如被 `RevenueFromContractWithCustomer*` 取代的旧 `Revenues` 标签），避免把历史口径当作当前口径展示。

Thesis 采用版本化追加（每次保存 `version+1`），`research.memo` 生成 Markdown：结论、支撑证据、反证、财务表、申报链接、数据缺口。`knowledge.export` 写入新的 `Export <timestamp>` 目录，从不覆盖已有 Vault。

## 设计系统

Warm Paper / Ink / 单一 Accent（赤陶）；UI 用系统无衬线，标题与长文用衬线；数字 tabular-nums；4/8/12/16/24/32 间距；正文阅读宽度 ≤ 74ch；浅色与深色分别定义（非简单反转）。所有行情状态同时用文字与颜色表达。
