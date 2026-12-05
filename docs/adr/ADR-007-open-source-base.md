# ADR-007 — 以“编排层自研、能力层复用”作为开源基线

- 状态：Accepted
- 日期：2026-12-05
- 依据：`docs/OSS-EVALUATION.md`、用户产品定位调整（研究机构模型）

## 决策

1. **WealthOS 只自研“连接与推理”**：信息关联、研究流程、证据审计、观点/知识生命周期。
2. **行情图表直接使用 Lightweight Charts**（已落地，ADR-005）。
3. **数据层**保留自研 Node Provider（SEC/FRED/Nasdaq/RSS），OpenBB 作为**可选 sidecar**（Apache-2.0，REST）；不把 Python 运行时打进桌面壳。
4. **市场工作台的工程模式**参考 OpenTerminal（MIT）：Provider Registry、fallback、健康度、缓存、treemap；**不照搬其非官方数据接口**。
5. **研究编排**参考 TradingAgents（Apache-2.0）：技能/角色/引用结构；集成形态为外部进程 + 结构化结果，且必须经过本项目的引用与数字审计；默认不启用。
6. **Fincept Terminal 仅作为独立应用使用**，不链接、不嵌入（AGPL-3.0 + Qt 架构）。

## 理由

- 用户价值不在“再做一个行情终端”，而在把新闻、行情、财报、宏观组织成可验证的研究。
- 直接嵌入 Fincept 会带来 AGPL 传染与 Qt 技术栈冲突；嵌入 OpenBB 会让桌面分发背上 Python 运行时与 Provider Key 管理。
- OpenTerminal 的接口是非官方/逆向使用，适合学习工程，不适合作为可交付的数据基础。
- TradingAgents 的数据工具依赖 Tauric API，且多 Agent 生成需要证据审计，不能直接进入结论。

## 后果

- 正向：技术栈保持 Node/SQLite/Tauri；每个外部能力都有清晰边界与回退；研究结论可审计。
- 负向：全市场数据覆盖不会立刻获得；需要 sidecar 与数据合同才能达到机构级覆盖。
- 复查条件：需要全市场筛选/全球资产，或自维护 Provider 成本高于 sidecar 时，启动 OpenBB 接入。
