# ADR-002 — SQLite 单一事务库的职责边界

- 状态：Accepted
- 日期：2026-12-05
- 相关蓝图章节：§15.2 数据库分层、§14.3 技术选型

## 决策

- **SQLite（WAL、foreign_keys=ON）是唯一写入型数据库**，承担身份索引、内容、行情快照、研究数据、运行与审计。
- 数据按蓝图分五层命名：`companies/instruments/sources/providers`（Reference）、`articles/events/filings`（Content）、`quotes/bars/macro_*`（Market）、`projects/theses/evidence/notes`（Research）、`sync_jobs/audit_events/settings`（Operations）。
- 大规模历史行情与批量分析（DuckDB 场景）**暂不引入**。当前 8 个标的 × 260 日线约 2000 行，SQLite 足够；引入前提是出现真实的多标的、多年、分钟级需求。
- 迁移为追加式：`migrations/00N_*.sql`，由 `db.ts` 在事务中按序号应用，并写入 `schema_migrations`。禁止修改已应用的文件。

## 理由

两个引擎同时写同一份业务数据会带来一致性问题；分析型引擎应只读派生数据。Phase 1 没有该需求，因此保持单一写入者。

## 后果

- 冷启动快、备份简单（复制一个文件）。
- 需要为未来 DuckDB 的 ETL 预留边界：分析产物必须是可重建的派生层，不能反向写回 SQLite 业务表。
