# ADR-006 — 开源项目复用评估（OpenBB / TradingAgents / Lightweight Charts）

- 状态：Accepted（部分已落地）
- 日期：2026-12-05
- 相关蓝图章节：§8 图表、§11 智能层、§14 技术选型

## 背景

“不重复造轮子”是明确要求：行情面板、图表、研究分析与智能体编排都已有成熟开源项目。问题不是要不要用，而是**哪一层可以替换、哪一层必须自己保证可解释性**。

## 评估

| 项目 | 能力 | 许可 | 与本项目的关系 |
| --- | --- | --- | --- |
| [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) | 专业 K 线、轴、十字光标、缩放 | Apache-2.0 | **已采用**（ADR-005），替换自绘 SVG |
| [OpenBB Platform / ODP](https://github.com/OpenBB-finance/OpenBB) | 多 Provider 行情/基本面聚合、REST API、Python SDK | Apache-2.0（V5 起，见[许可说明](https://docs.openbb.co/odp/python/faqs/license)） | 作为**可选数据侧车**评估；当前不内置 |
| [TradingAgents](https://github.com/TauricResearch/TradingAgents) | 多智能体（基本面/新闻/情绪/技术）研究编排 | Apache-2.0 | 作为**研究编排参考**；不直接引入决策链 |

## 决策

1. **图表层**：直接使用 Lightweight Charts，不再自绘。已完成。
2. **数据层**：保留现有 Node Provider（SEC/FRED/Nasdaq/RSS），因为它已经满足“来源可溯源、许可可登记”。OpenBB 作为**可选 sidecar**：
   - 若用户提供 Python 环境与 Provider Key，可用 `openbb-platform-api` 暴露 REST，本项目的 Provider Adapter 可切换过去；
   - 不把 Python 运行时打进桌面壳，避免安装体积与许可/密钥复杂度；
   - 接入条件写入 ADR，未接入前不宣称“已集成 OpenBB”。
3. **智能层**：TradingAgents 的“多空辩论”模式值得借鉴，但它以交易决策为目标、成本高且难逐条核验。当前保留**单任务 + 引用强校验 + 拒答**（ADR-004）；只有当黄金评测集证明多角色带来可测收益时，才引入辩论式编排。
4. **热力图/筛选器**：没有找到同时满足“本地优先 + 许可清晰 + 可直接嵌入”的现成面板，因此按 Lightweight Charts 的数据约定自建轻量视图；不复制商业终端的视觉资产。

## 后果

- 正向：图表已经是成熟库；数据与智能层保持可解释、可替换；避免把 Python 运行时和商业数据条款悄悄带进产品。
- 负向：OpenBB 的全量数据覆盖没有直接获得；若要做“机构级”覆盖，需要单独的数据合同与 sidecar 部署。
- 复查条件：需要跨资产/全球市场覆盖、或 Provider 数量超过自维护成本时，启动 OpenBB sidecar 接入。
