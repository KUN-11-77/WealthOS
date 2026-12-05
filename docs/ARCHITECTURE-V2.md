# WealthOS 产品与技术架构 v2（研究机构模型）

> 定位：**Personal Financial Intelligence & Research Platform**。不是资讯阅读器，不是另一个 TradingView，也不是另一个 TradingAgents。
> 核心命题：把分散的金融信息转化为**可验证的认知**——发生了什么、市场如何反应、为什么可能如此、证据是否支持、下一步看什么。

## 1. 工作闭环（唯一主线）

```
Information ──▶ Market Intelligence ──▶ Research & Reasoning ──▶ Knowledge & Thesis
  新闻/申报/宏观        指数/个股/行业/事件窗口        关联、假设、验证、反证        报告/证据库/观点演变
        ▲                                                                  │
        └──────────────────── 新信息触发复核（Thesis Review） ◀─────────────┘
```

五条产品原则：

1. **输入可溯源**：每条信息保留来源、时间、许可与原始链接。
2. **数字可复算**：财报、估值、收益、事件窗口全部来自确定性计算，附口径与期间。
3. **结论有证据**：研究结论必须挂证据（支持/反证/背景），并能显示缺口。
4. **相关性不冒充因果**：系统区分“事实 / 观察 / 假设 / 推断”，并强制显示替代解释。
5. **知识可迁移**：研究报告、观点版本、证据库可导出，长期可追踪。

## 2. 分层架构

```
┌──────────────────────────────────────────────────────────────┐
│  Experience: Today · News · Markets · Research · Knowledge   │
├──────────────────────────────────────────────────────────────┤
│  Research Layer (自研核心)                                    │
│  Research Case · Hypothesis · Evidence Matrix · Thesis版本    │
│  Event Study · Peer/Industry Context · Red Team · Review触发   │
├──────────────────────────────────────────────────────────────┤
│  Intelligence (自研约束层)                                    │
│  检索 → 证据包 → 模型（可选）→ 引用逐字校验 → 拒答/成本记账     │
├──────────────────────────────────────────────────────────────┤
│  Data Platform (自研 + 可选 sidecar)                          │
│  Provider Registry · 同步作业 · 健康度 · 缓存/过期 · 许可登记   │
├──────────────────────────────────────────────────────────────┤
│  Storage: SQLite（事务/检索） + 可选分析引擎（DuckDB）          │
└──────────────────────────────────────────────────────────────┘
```

### 2.1 数据平台

- **Provider Registry**：每个来源有 tier、许可、刷新间隔、最近状态、失败原因；新增来源必须登记（ADR-003）。
- **Pipeline Monitor**：每次抓取记录 `started/finished/items/errors/fallback`；界面显示“上次成功/本次新增/失败源”。
- **刷新语义**：手动刷新 = 触发真实同步任务（可指定 provider），而不是仅重渲染；定时任务独立于页面存在（OS Worker）。
- **健康与降级**：主源失败自动 fallback，并在 UI 标注实际来源；不允许把兜底数据标成主源。
- **可选 sidecar**：OpenBB（Apache-2.0）通过 REST 接入；不内置 Python 运行时。

### 2.2 研究层（差异化的核心）

新增对象（在现有 schema 上扩展）：

| 对象 | 作用 |
| --- | --- |
| `research_cases` | 研究问题、范围（公司/行业/主题）、状态、负责人 |
| `hypotheses` | 可证伪假设、传导机制、失效条件、置信度 |
| `evidence_items` | 证据：文章/申报/事实/行情/同业；含立场（支持/反证/背景）与位置 |
| `market_observations` | 事件窗口收益、相对行业/指数、成交量异常、波动 |
| `thesis_versions` | 观点版本、变更原因、被哪条证据触发 |
| `reviews` | 定期/事件触发的复核记录（结论：维持/修改/推翻） |

研究流程（可审计）：

1. 由新闻/事件/价格异动**提出问题**（不是从公司名单开始）。
2. 拉取**关联证据**：公司、同业、产业链、财报、宏观、事件窗口。
3. 形成**假设与传导机制**，并写出失效条件。
4. **验证市场反应**：事件窗口收益 vs 行业/指数；成交量与波动；相关性。
5. **验证基本面**：收入/利润率/现金流/资本开支与假设是否一致。
6. **反证与替代解释**：红队清单、竞争性解释、数据缺口。
7. **形成结论**：证据矩阵、置信度、观察指标、下次复核触发条件。
8. 存入 Knowledge：报告 + 证据 + 观点版本，后续自动/手动复核。

### 2.3 智能层

- 任务型而非“多 Agent 聊天”：检索、证据包、单任务输出、引用校验、拒答、成本。
- 可选接入 TradingAgents（sidecar）做多角色辩论，但其输出必须经过本项目的证据审计与引用校验后才进入研究报告。
- Prompt 与模型版本化；评测集覆盖引用、数字、拒答与幻觉。

### 2.4 体验层

- **Today**：引言（已完成）+ 今日变化 + 值得研究的问题（从事件与异动生成）。
- **News**：源/主题侧栏、按日流、阅读视图、事件组、从新闻一键创建研究（已完成基础，待接研究）。
- **Markets**：Lightweight Charts（已完成）+ 行业轮动/热力图 + 数据管道状态 + 点击联动研究。
- **Research**：研究案例工作台（问题→假设→证据→结论→复核），而不是财报展示页。
- **Knowledge**：报告、观点版本、证据库、导出与追踪。

## 3. 开源复用矩阵

| 层 | 采用 | 方式 |
| --- | --- | --- |
| 图表 | Lightweight Charts | 直接依赖（已完成） |
| 数据 | OpenBB | 可选 sidecar（REST），不内置运行时 |
| 数据工程模式 | OpenTerminal | 复用 Registry/fallback/健康度/缓存的**设计**，不照搬非官方接口 |
| 研究编排 | TradingAgents | 可选 sidecar；输出进入本项目的证据审计 |
| 专业终端 | Fincept | 独立应用使用，不嵌入（AGPL/Qt） |
| 桌面壳 | Tauri | 已采用 |

## 4. 重构阶段与验收标准

### P0 评估与冻结（当前）
- 产出 `docs/OSS-EVALUATION.md`、本文件、ADR-007。
- 完成 OpenBB/TradingAgents/Fincept 的本机可行性验证（待真实 Key）。
- 验收：每个项目有“采用/集成/参考/不用”的结论与证据。

### P1 Market 重构
- 指数行情、行业热力图（市值权重）、个股 K 线+成交量、行业轮动、数据管道状态。
- 点击行业/个股联动 K 线、新闻、研究。
- 验收：无静态样例行情；来源/更新时间/延迟状态清晰；刷新产生真实同步记录。

### P2 News 重构
- 专业阅读器（已完成基础）、事件组、去重、来源独立性、从新闻创建研究。
- 验收：完整阅读体验；刷新拉取新数据；可从新闻进入相关公司与研究。

### P3 Research 重构
- 研究案例、假设、证据矩阵、事件窗口、同业对比、红队、报告模板。
- 验收：每份研究有问题、新闻/市场/基本面三类证据、反证与来源；结论有置信度与观察指标。

### P4 研究引擎（可选）
- TradingAgents/自研多角色编排接入，带引用审计与成本上限。
- 验收：黄金评测集通过；无引用结论为 0；拒答行为可复现。

### P5 Knowledge
- 观点版本、复核触发、导出、跨研究关联。
- 验收：能看到过去判断被哪些新证据支持/推翻。

## 5. 数据模型增量（迁移计划）

```sql
research_cases(case_id, question, scope_type, scope_id, status, created_at)
hypotheses(hypothesis_id, case_id, statement, mechanism, invalidation, confidence, version)
evidence_items(evidence_id, case_id, hypothesis_id, kind, ref_id, url, stance, excerpt, added_at)
market_observations(observation_id, case_id, symbol, window, return_pct, benchmark_return_pct, rel_pct, volume_z, volatility)
thesis_versions(thesis_id, case_id, version, statement, changed_by_evidence, created_at)
reviews(review_id, case_id, trigger, conclusion, notes, created_at)
pipeline_runs(run_id, provider_id, started_at, finished_at, items, errors, fallback_used)
```

## 6. 风险

| 风险 | 应对 |
| --- | --- |
| 数据授权 | 只使用登记过许可的来源；sidecar 数据同样登记 |
| 多 Agent 成本/幻觉 | 单任务优先；引用校验；成本上限；评测门禁 |
| 范围膨胀 | 以 P1–P3 验收为准，未过门槛不进入下一阶段 |
| 开源集成复杂度 | 进程隔离（sidecar）、清晰契约、可回退 |
| AGPL 传染 | Fincept 仅独立使用，不链接、不分发其代码 |
