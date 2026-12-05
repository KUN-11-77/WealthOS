# ADR-005 — 图表使用 TradingView Lightweight Charts

- 状态：Accepted
- 日期：2026-12-05
- 相关蓝图章节：§8.3 图表工作台、§14.3 技术选型（图表：Lightweight Charts + ECharts）

## 背景

初版市场图表为自绘 SVG，只满足“能看趋势”，缺少专业图表应有的价格轴、时间轴、十字光标读数、缩放平移、成交量叠加与均线系统。蓝图本身指定 Lightweight Charts 作为图表层，没有理由自建。

## 决策

1. 使用 **TradingView Lightweight Charts 5.x**（Apache-2.0，约 45 KB gzip）作为唯一图表引擎。
2. 我们只提供数据与配置：
   - 数据来自本地 `bars` 表（日线，未复权），周/月由客户端聚合；
   - 叠加 MA20/50/200（仅当窗口足够，不补前导值）；
   - 成交量使用独立 price scale（底部 18%）；
   - 十字光标读数（O/H/L/C/Vol）由 `subscribeCrosshairMove` 提供。
3. 水平线用库自带 `createPriceLine`，按标的存在 `localStorage`，不引入绘图插件。
4. 不引入逐笔、指标脚本、复权或分钟线——这些需要相应数据授权，当前没有。
5. 深色/浅色主题各自提供完整色板；图表可独立于应用主题切换，并支持全屏。

## 后果

- 正向：专业交互（缩放、平移、十字光标、轴标签）由成熟库提供；代码量显著下降；视觉与 TradingView 一致。
- 负向：包体增加约 45 KB gzip；该库不提供绘图工具与指标脚本，若未来需要需额外插件或自研。
- 合规：图表库为 Apache-2.0；行情数据仍受 Provider 条款约束，界面继续标注延迟与未复权。
