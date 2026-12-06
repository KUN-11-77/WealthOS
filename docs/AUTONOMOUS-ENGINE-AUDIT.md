# Autonomous Editorial Engine：工程审计与阶段计划

> 2026-12-06 · 只读审计 · 未修改生产代码或数据库。
> 版本 4.9.1 · 69 测试 / 8 验收 · 已发布 Signal 0

## 1. 当前真实架构

```
macOS LaunchAgent (com.wealthos.terminal)
  └─ 单 Node 进程
       ├─ HTTP server (127.0.0.1:8765)
       ├─ in-process scheduler (setInterval 60s)
       ├─ in-process job worker (setInterval 5s, 单并发)
       ├─ analysis cadence (15min)
       ├─ edition cadence (10min)
       └─ lesson cadence (15min)

SQLite (WAL)
  articles / events / sources / sync_jobs
  research_packets / briefings / claims
  jobs / pipeline_runs / editions / lessons
```

关键事实：

- 只有一个进程，没有独立 worker。
- 所有定时任务靠 `setInterval`，进程退出即停止。
- `jobs` 没有重试、租约、心跳、幂等键、死信队列。
- `markStaleJobs(5)` 只在启动时执行一次，运行中不会清理。
- 编辑审核失败与系统错误都写进 `jobs.status='error'`，无法区分“内容没过”与“系统坏了”。

## 2. 已经具备的能力

| 能力 | 状态 | 证据 |
| --- | --- | --- |
| 本地服务 + macOS App | 可用 | 4.9.1，LaunchAgent |
| 28 个启用来源 | 可用 | RSS 25、SEC 1、宏观 1、行情 1 |
| 抓取调度 | 部分 | 按 `refresh_secs` 到期触发 |
| 新闻去重 / 事件聚类 | 部分 | 34 events，2 个多来源事件 |
| ResearchPacket / 写作 / 审核 | 部分 | 研究门、G1/G2/G3/G4、文风与可读性 |
| 内容分级 | 已实现 | News Brief / Explainer / Deep Dive / Market Pulse / Hold |
| 失败隔离 | **没有** | 卡死任务不会自动清理 |
| 断点续跑 | **没有** | 任务无 checkpoint |
| 运行监控台 | **没有** | 只有 DB/日志，无页面 |
| 版本化 Prompt / 回测 | 部分 | prompt_id/version 字段，无回测与回滚 |
| 7 天连续运行验证 | **没有** | 未做过 |

## 3. 尚未实现的能力

1. 持久化任务状态机（queued/running/retry/succeeded/failed/dead）。
2. 自动重试、指数退避、租约、心跳、超时回收。
3. 幂等与断点续跑。
4. Dead-letter queue 与隔离区。
5. Breaking / Daily / Developing 三种节奏。
6. 事件到推送的延迟测量。
7. Editorial Control Center。
8. 质量指标与每周报告。
9. Prompt/模型版本回测与灰度。
10. 独立第二模型审核。
11. 7 天无人干预运行测试。

## 4. 当前最严重的五个瓶颈

### 瓶颈 1：没有真正的任务运行时

- jobs：26 ok / **55 error** / **1 running 超过 1 小时**。
- sync_jobs：209 ok / **105 error** / **2 running 卡住**。
- 没有心跳，没有周期清理，没有重试。
- “error”混入编辑 hold，运营指标失真。

结论：**当前是脚本集合，不是自主运行引擎。**

### 瓶颈 2：信息并不实时

- 25 个 RSS 来源，刷新 10–120 分钟。
- 200 条最近文章：发布→抓取中位延迟 **651 分钟（10.8 小时）**，p90 **31 小时**。
- 34 个事件，仅 2 个多来源事件。
- 没有 Breaking 推送，没有事件后续更新。

结论：**“实时”目前只是定时轮询，不能声称实时新闻系统。**

### 瓶颈 3：内容生产稳定性不足

- 已发布 Signal **0**；黄金样本 **0**。
- 审核 hold 与系统错误混在一起。
- 审核失败没有“最多两次”上限，任务反复提交。
- 没有发布版本、审核记录、回滚。

### 瓶颈 4：没有运营控制台与告警

- 没有队列深度、worker 心跳、来源健康、发布延迟的可视化。
- macOS 通知不是监控；用户不应靠弹窗发现故障。
- 没有每日/每周运行报告。

### 瓶颈 5：知识质量仍未闭环

- 18 个概念零来源；47/92 低于 B。
- ROIC 仍为 D；商品库存/便利收益无来源。
- Dossier 已显示 A/B/C/D 与缺口，但没有进入发布门禁。

## 5. 建议的新架构

```
Launcher / LaunchAgent
  ├─ API server (thin)
  ├─ Scheduler (durable, DB-backed)
  ├─ Worker pool (1–2 workers)
  │    ├─ research jobs
  │    ├─ writing jobs
  │    ├─ review jobs
  │    └─ publish jobs
  ├─ Event monitor (breaking)
  └─ Reporting job (daily/weekly)

SQLite
  job_queue (state, attempts, next_run_at, lease_until, heartbeat_at,
             idempotency_key, checkpoint_json, dead_letter_reason)
  source_health (last_attempt, last_success, lag_seconds, error_streak)
  editorial_runs (stage, attempts, hold_reason, version)
  metrics_daily (latency, pass_rate, error_rate, cost)
  prompt_versions (id, hash, active, backtest_score)
```

原则：

- **单进程内也可以有 durable queue**，但任务状态必须落库，进程重启可续跑。
- 编辑失败与系统失败分开：`held` 不是 `error`。
- 每篇文章最多两次定向修改；第三次进入隔离区。
- 所有对外“实时”标签必须由 `lag_seconds` 支撑。

## 6. 分阶段实施计划

### P0 · 运行时与可观测性（先做）

范围：

- 新 `job_queue`，状态机与心跳；
- 重试/退避/超时回收/死信；
- 编辑 hold 与系统 error 分离；
- 只读 Control Center：队列、来源、管线、质量、成本；
- 每日运行报告。

验收：

- 人为 kill worker 后，任务在 2 分钟内被重新领取；
- 卡死任务 10 分钟内进入 dead-letter，不阻塞队列；
- 7 天内无人工干预，任务成功率 ≥95%；
- 任意失败可在控制台看到原因与重试次数。

### P1 · 真实时信息层

范围：

- Source Registry 增加 last_attempt/last_success/lag/error_streak；
- 事件检测与重要性评分；
- Breaking / Daily / Developing 分流；
- 事件时间戳四件套：发生、来源发布、系统获取、内容发布；
- 延迟指标。

验收：

- 重大事件从来源发布到系统可见的 p50 ≤15 分钟（RSS 源按其实际能力标注）；
- Breaking 只在满足来源与事实门槛时触发；
- 同一事件不重复成稿。

### P2 · 自主审核与发布

范围：

- Claim-level verification；
- Source/Fact/Reasoning/Editorial/Publication 五层；
- 两次修改上限与隔离区；
- 发布版本与回滚；
- 独立第二模型（可选 provider）。

验收：

- 重大事实错误 0 发布；
- 每篇发布文章可追溯 Claim → Source；
- 审核循环次数有上限，超限不阻塞队列。

### P3 · 评估与自我迭代

范围：

- 错误分类与每周 Editorial Performance Report；
- 固定回测集（历史文章 + 30–50 条新闻理论标注）；
- Prompt/模型版本化、回测、灰度、回滚；
- 质量指标：事实错误率、证据完整度、重复率、可读性、人工干预率。

验收：

- 规则变更必须先跑回测；
- 回测退化则自动阻止上线；
- 每周报告可比较两个版本。

### P4 · The Primer 与知识闭环

范围：

- 15–20 个核心 Dossier；
- 知识 A/B/C/D 进入门禁；
- 案例理论地图与个人笔记连接；
- 新闻驱动知识选题。

验收：

- 核心概念无 D 级发布；
- 每个案例理论问题有教材页码或明确缺口；
- 个人笔记能在相关新闻中出现。

## 7. 7 天自主运行测试（P0/P1 后执行）

准备：

- Mac 不休眠，LaunchAgent 常驻；
- 固定来源与刷新频率；
- 关闭人工干预；
- 每日 09:00 生成运行报告。

每天记录：

| 指标 | 定义 |
| --- | --- |
| 任务成功率 | succeeded / (succeeded+failed+dead) |
| 队列延迟 | 入队到开始执行 |
| 事件发现延迟 | 来源发布到系统可见 |
| 审核通过率 | published / submitted |
| 人工干预次数 | 必须为 0 |
| API 成本 | 当日 USD |
| 卡死任务 | running >10min |
| 内容产出 | Signal 篇数、Primer 更新数 |

通过标准（建议）：

- 7 天无人工干预；
- 任务成功率 ≥95%；
- 无 running >10min 未回收；
- 重大事实错误 0；
- 每日至少 1 篇通过审核的 Signal，或明确记录“今日无合格内容”；
- 报告自动生成，不需用户整理。

## 8. 下一步最小任务（待确认）

只做 P0 的第一块，不改内容管线：

1. 新建 `job_queue` 表与状态机；
2. 编辑 hold 与系统 error 分离；
3. 超时回收 + 一次重试 + dead-letter；
4. 只读 Control Center 的队列/来源/管线三块；
5. 每日运行报告。

验收：kill worker 可恢复、卡死任务可回收、hold 不再算 error、控制台可见。

**本轮只审计，不启动重构。等待确认。**
