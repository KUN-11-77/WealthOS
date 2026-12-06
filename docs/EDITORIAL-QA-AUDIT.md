# The Signal 编辑质量体系：架构审计与改造计划

> 时间：2026-12-06 · 代码 `4.0.1` · App `4.0.0` ·
> 本文只做审计与计划，不改写生产代码。NVIDIA V2 作为后续端到端测试夹具，不再继续人工打磨。

## 0. 结论

当前系统已经具备“证据包、引用校验、数字白名单、红队、二审、文风门槛”，但它仍然是一个**先生成、再拦截**的流水线：

- 选题后才建 packet，研究深度由写作需要倒逼；
- Claim Ledger 在发布后生成，不参与写作与发布决策；
- 没有内容级别（Feature / Brief / Market Pulse / Hold）；
- 没有 G5 价值闸门，也没有自动降级；
- 审核失败只能修当前文章，缺少“一次修复、永久改进”的回归机制；
- 第二审与第一审共用 DeepSeek 路由。

结果是：**质量靠人反复审，而不是靠流水线保证。**

## 1. 当前实现地图

| 层 | 现有代码 | 实际行为 |
| --- | --- | --- |
| 选题 | `briefing.selectTopics`、`today.digest` | movers/events 排序；mover 无新闻时已改为 `held` |
| 研究 | `packet.buildPacket`、`evidenceForTopic` | 文章/行情/财务事实/SEC 申报；申报正文按需抓取 |
| 事实 | `validateCitations`、`normalizePercents`、申报白名单、引语守卫 | 确定性拦截，写作后执行 |
| 写作 | `generateAnalysis` + prompts | 一次生成，失败后删除式修复 |
| 审核 | 一审 `reviewAndRevise`、二审 `secondAudit` | 同模型、独立上下文 |
| 编辑 | `copyedit.scoreProse` | 80 分门槛，规则分 |
| 发布 | `briefings.status='ok'` | 只有“发布/隐藏”，没有级别 |
| Claim | `claims.build`、`claims.coverage` | 发布后手动生成，未进入闸门 |
| 版本 | package `4.0.1` / App `4.0.0` | 当前不同步 |

数据表：`articles`、`events`、`event_articles`、`filings`、`filing_texts`、`financial_facts`、`research_packets`、`briefings`、`claims`、`editions`。

## 2. 六层架构对照

| 目标层 | 现状 | 差距 |
| --- | --- | --- |
| 1 Editorial Selection | 有事件排序与 mover 资格拦截 | 没有“重要性/独特性/商业价值”评分；没有候选取舍记录 |
| 2 Research Desk | 有 packet，但先选题后研究 | 研究没有独立完成标准；证据不足仍进入写作的情况靠事后 held |
| 3 Analysis Desk | 靠模型在正文中完成 | 没有独立的机制/利益相关方/反方备忘录 |
| 4 Writing Desk | 单一长文结构 | 没有按事件类型选择结构，也没有 Brief/Market Pulse 模板 |
| 5 Quality Control | G1/G2/G3/G4 部分存在，G5 缺失 | 判断性检查仍由同一模型；无自动降级 |
| 6 Publishing Desk | 只有发布/隐藏 | 没有 Feature/Brief/Market Pulse/Hold 四级决策 |

## 3. 三级发布机制缺口

`briefings` 没有 `content_level` 字段，`status` 只有 ok/hidden。当前所有发布都是同一种“文章”。

需要新增：

- `content_level`: `feature | brief | market_pulse | hold`
- `level_reason`: 为什么是这个级别
- `gate_results`: G1–G5 结果
- `downgrade_from` / `downgrade_reason`

规则：

| 情况 | 级别 |
| --- | --- |
| 事实、机制、反方、编辑均过，且有新增认知 | Feature |
| 事实可靠，但机制/证据不足以支撑长文 | Brief |
| 只有行情/数据事实 | Market Pulse |
| 重大事实疑问、来源不足、归因不可靠 | Hold |

## 4. G1–G5 现状

| 闸门 | 当前实现 | 缺口 |
| --- | --- | --- |
| G1 事实/数字 | 引用逐字、百分比白名单、申报白名单、单位规则 | 日期/期间校验、财报字段校验、重复发布检测未系统化 |
| G2 归属 | 标题引语守卫、二审 | 逐句 source 对齐仍靠模型；无 Claim ID 级校验 |
| G3 逻辑/机制 | 一审/二审提示词 | 无结构化的“机制链”与“反方证据”检查；同模型 |
| G4 编辑 | copyedit 80 + 断句规则 | 规则分不能替代语法/结构判断；断句仍会产生“据 XBRL。基本…” |
| G5 价值 | **没有** | 没有“是否值得读/是否新增认知”的独立判断 |

## 5. 返工根因

1. **研究晚于写作**：packet 为写作服务，而不是写作的前置门槛。
2. **Claim Ledger 太晚**：发布后才生成，无法阻止无来源句进入正文。
3. **没有分级**：所有选题都被迫写成 Feature，导致行情稿反复卡在深度审核。
4. **没有价值闸门**：文风 94 分可以掩盖“没有分析”。
5. **修复是文章级，不是系统级**：同类错误（单位、引语、申报、时间线）每次重新出现。
6. **第二审不独立**：同模型路由，降低发现系统性偏差的概率。

## 6. 最小改造方案（不重写）

### P0 — 数据模型与流水线（1–2 个迭代）

1. `briefings` 增加 `content_level`、`level_reason`、`gate_results`、`downgrade_from`。
2. 新增 `pipeline_runs` 表：选题 → 研究 → 写作 → G1–G5 → 分级，记录每阶段状态、耗时、失败原因。
3. **研究完成门槛**：packet 必须包含：
   - ≥1 条原始材料（SEC/公司/官方数据），或 ≥2 条独立媒体；
   - 每条关键事实有 source + location；
   - 明确 `unknowns` 与 `counter`。
   不满足则直接 `Hold`，不进入写作。
4. **Claim Ledger 前置**：写作前从 packet 生成 claim 候选；写作后逐句映射；未映射句不得进入 Feature。
5. **自动降级**：G1/G2 失败 → Hold；G3 失败或分析深度不足 → Brief；只有行情 → Market Pulse；G5 不过 → Brief。

### P1 — 确定性与回归（2–3 个迭代）

1. 单位/日期/期间/申报编号/重复发布检测器，全部有测试。
2. 时间线校验：正文出现“随后/之后不久/同日”时，必须有 evidence 支持。
3. 术语校验：ICFR、披露控制、关联方等概念不得混用（NVIDIA V2 暴露的问题）。
4. 历史回归集：10 篇被退回文章 + NVIDIA V2，固定期望结果（Hold/Brief/Feature），每次改动跑一遍。
5. 第二模型 provider 接口：配置化 `SECOND_AUDIT_PROVIDER`，默认无则明确标记“未独立审核”。

### P2 — 价值判断与运营（后续）

1. G5 评分：新增认知、机制深度、反方质量、教学价值；由独立模型 + 抽样人工校准。
2. 指标看板：Unsupported Claim Rate、Factual/Attribution/Numerical Error Rate、Source Traceability、Downgrade Rate、Human Correction Rate。
3. 每周抽样审计；错误只修规则与测试，不逐篇返工。

## 7. 验收标准

- 普通行情不再生成 Feature；无新闻的 mover 自动 Market Pulse。
- 重要文章在写作前已有 packet 与 claim 候选。
- 重大事实错误、无来源引语、虚构申报 100% 被 G1/G2 拦截（回归集）。
- 低质量文章自动降级，不进入 Feature。
- 同类错误有测试用例，第二次出现即失败。
- 已发布 Feature 的每条重要事实可追溯到来源。
- 人工干预只发生在黄金样本、抽样审计与高风险事件。

## 8. 不做什么

- 不为了通过审核让模型反复改写整篇。
- 不用降低红队标准提高发布率。
- 不把“文风分”当研究质量。
- 不在本阶段大规模重写现有模块。
- 不把 NVIDIA V2 直接发布；它只作为回归夹具。

## 9. 建议执行顺序

1. 先落 P0 数据模型与流水线状态（不改 UI）。
2. 用 NVIDIA V2 跑一次完整流水线，检查能否自动判为 Feature/Brief/Hold。
3. 把 10 篇旧稿作为回归集，验证降级与拦截。
4. P1 确定性校验与第二模型接口。
5. 指标稳定后，再讨论恢复每日发布。
