# WealthOS

个人商业与投资情报工作系统。Local-first：一个本地进程、一个 SQLite 文件、一个静态前端；只监听 `127.0.0.1`，不连接券商，不执行交易，不伪造数据。

本仓库依据《WealthOS 产品战略、产品设计与工程实施总体说明书》v1.0（2026-12-05，128 页）从零重建；旧版本（v0.2.0）保留在 git 标签 `wealthos-v0.2.0-legacy` 与分支 `legacy/v0.2.0`。

![今日](docs/screens/today.jpg)

## 现在能做什么

| 模块 | 能力 | 数据来源 |
| --- | --- | --- |
| 今日 | 每日引言（中英双语、可换一条/随机、标注已核/待核）、事件排序后的编辑精选、关注列表快照、数据状态说明 | 本地引言库 + News / Markets |
| 资讯 | 新闻式布局：左侧订阅源/主题、按日分组卡片、无限滚动、打开即已读、阅读视图（大图/摘要/高亮/笔记）、事件对照、文库；“同步并刷新”会真正拉取新内容 | 28 个来源（23 个新闻 feed）；423 篇文章；50 条报价、10,920 根日线 |
| 市场 | TradingView Lightweight Charts 工作台、42 个标的（含 11 个行业 ETF）、行业轮动、行业热力图、筛选器、价格提醒、数据管道状态与真实同步刷新 | Nasdaq（延迟）、FRED |
| 学习 | 图表课（真实 K 线 + 数据标注）与案例课，MBA 式课程库（6 模块/13 概念/11 历史案例）、每 3 小时一节案例课（概念→案例→机制→反方→验证问题）、macOS 通知 | 本地 + DeepSeek |
| 研究 | 研究案例工作台（问题→假设→证据矩阵→结论版本→复核，含自动证据建议与事件触发复核）、从新闻一键建研究、可解释简报（相对强弱/消息-价格一致性/财报反应/估值对比/基本面趋势，每条带证据与局限）、22 家公司档案、五期三表与比率、同业倍数、DCF（可复算 + 敏感性）、Thesis / 证据 / Red Team / Memo | SEC EDGAR |
| 知识 | 观点追踪（案例结论/版本/复核/待复核原因）、案例报告导出与关联笔记、Markdown 笔记、标签、`[[wiki]]` 反向链接、带 frontmatter 的 Vault 单向导出 | 本地 |
| 设置 | 每个来源的许可、最近抓取、错误、同步日志 | 本地 registry |

全局 `⌘K` / `Ctrl+K` 命令面板：页面跳转、公司、文章、笔记检索。浅色 / 深色主题分别设计。

## 快速开始

需要 Node.js ≥ 22.6（使用内置 `node:sqlite` 与 TypeScript 类型擦除，无需编译步骤）。

```bash
pnpm install                 # 安装前端依赖（react / esbuild / typescript）
pnpm --prefix frontend build # 或 node scripts/build-frontend.mjs
node core/src/main.ts        # http://127.0.0.1:8787（本机已安装的服务运行在 8765）
```

首次启动若数据库为空，会在后台执行一次真实同步（新闻、行情、宏观、SEC 申报与财务事实）。也可手动：

```bash
node core/src/cli/sync.ts              # 全部
node core/src/cli/sync.ts news quotes  # 指定种类
```

桌面壳（可选，需要 Rust 工具链与 Xcode CLT）：

```bash
scripts/bundle-macos.sh                 # 产出 dist/WealthOS.app（ad-hoc 签名）
open dist/WealthOS.app
```

当前发布物是自包含 `.app`/`.dmg`：启动脚本拉起内置 Node 服务并打开浏览器（不是原生 Tauri 窗口）；Windows 包未提供。

其他命令：

```bash
node --test core/tests/*.test.ts   # 59 项测试 + 7 项简报黄金集，不需要网络
node core/src/cli/migrate.ts       # 仅应用迁移
node scripts/soak.mjs 60           # 60s 稳定性冒烟（离线、临时库）
WEALTHOS_PORT=8790 WEALTHOS_DATA_DIR=/tmp/wos node core/src/main.ts
```

## 工程结构

```
core/src/
  commands/      命令处理器（相当于 Tauri command 层，可整体迁往 Rust）
  contracts/     与前端共享的类型契约与错误码
  domain/        实体匹配、事件聚类、URL 规范化（纯函数，可测）
  infrastructure/ db（迁移）、http、日志脱敏、Provider adapters、sync
  services/      today / news / market / research / knowledge 查询与命令
  http/          本地 HTTP 服务（/api/cmd、静态资源、Host 校验）
frontend/src/
  app/           路由与外壳（含错误边界）
  modules/       today / news / markets / research / knowledge / settings
  shared/        design-system、api client、navigation、format
migrations/      001_init.sql → 追加式迁移
docs/            ADR、验收记录、蓝图追溯
core/tests/      纯本地测试（临时 SQLite，不访问网络）
```

依赖方向：UI → command handler → service → domain → infrastructure adapter，不允许反向引用。

## 数据与许可

| 来源 | 内容 | 许可 / 状态 |
| --- | --- | --- |
| SEC EDGAR | 申报列表、XBRL 财务事实 | 公共领域；遵守 User-Agent 要求 |
| FRED | 宏观序列 | 公共领域 |
| Nasdaq 公开接口 | 报价与历史日线 | 延迟；页面明确标注 `delayed` 与交易状态 |
| 发布者 RSS | 标题、摘要、链接 | 仅标题/摘要/链接，不转载正文 |

所有行情都带 `freshness`（realtime / delayed / eod / stale）与 `marketStatus`；缺失时显示“无报价”，不做插值，不用模拟数据填充。事件由确定性聚类产生（标题 token 相似度 + 时间窗 + 重要性规则），可在测试中复核。

## 与蓝图的取舍（ADR）

- **桌面壳**：Tauri 2 壳保留在 `apps/desktop` 作为实验；当前发布物是自包含 `.app`/`.dmg`（内置 Node + core + 前端，Bash 启动器打开浏览器），ad-hoc 签名、未公证、无 Windows 包。
- **图表**：使用 TradingView Lightweight Charts（Apache-2.0），不再自绘 SVG；见 ADR-005。
- **AI**：已接入任务型智能层（单篇摘要、多来源对比），但必须通过逐字引用校验，证据不足即拒答；不提供“无引用的生成”。见 `docs/adr/ADR-004-intelligence-engine.md`。
- **Windows**：仅在 macOS 验证；CI 有 macOS `cargo check`，但没有 Windows 运行测试。

## 安装（macOS，ad-hoc 签名）

- `dist/WealthOS-2.26.0.dmg`：**自包含**安装镜像（43MB，内置 Node + core + 前端 + 迁移/种子），拖入 Applications 即可运行，无需仓库或系统 Node
- `dist/WealthOS.app`：同一自包含包（2.26.0），可直接运行；启动内部服务于 `127.0.0.1:8765` 并打开浏览器
- 已从 DMG 安装到临时目录实测：health ok、数据库写入 `~/Library/Application Support/WealthOS/data`
- 未做 Apple 公证：首次打开需右键 → 打开，或在“系统设置 → 隐私与安全性”中允许；对外分发需开发者账号完成 notarization

## WealthOS 2.0（方向冻结）

日报刊名：**The Ledger · 账本日报**（产品仍称 WealthOS）。

产品升级为 **智能商业日报 + 个人商业知识学院**：新闻是入口，知识是核心，理解是最终交付。导航收敛为「今日 / 商业日报 / 知识学院 / 研究档案 / 我的图书馆」，视觉改为 Editorial Design（禁用卡片式 Dashboard），字体应用内嵌入（Financier + 思源宋体 + IBM Plex）。

完整决策、视觉规范、内容生产机制、工程架构、路线图与验收标准见 [docs/WEALTHOS-2.0.md](docs/WEALTHOS-2.0.md)。

## 2.0 实施状态

逐项核对见 [docs/V2-STATUS.md](docs/V2-STATUS.md)。

## 开源基线与架构

- `docs/OSS-EVALUATION.md` — Fincept / OpenTerminal / OpenBB / TradingAgents / Lightweight Charts 的本机实地评估（构建、许可、数据依赖、可复用范围）。
- `docs/ARCHITECTURE-V2.md` — 研究机构模型的目标架构、研究闭环、数据模型增量与 P0–P5 验收标准。
- `docs/adr/ADR-007-open-source-base.md` — “编排层自研、能力层复用”的决策记录。

## 验收记录

- `docs/SPEC-MATRIX.md` — 逐章对照 128 页蓝图，标注已实现 / 部分 / 未实现。
- `docs/ACCEPTANCE.md` — 按 §24.1 发布验收总表逐项附证据（测试名、截图、命令）。
- `docs/QA-REPORT.md` — 独立 QA 的缺陷与复核记录。

未实现项不会被写成已完成；界面上也不提供半成品入口。

## 版本

1.0.0 — 依据蓝图 v1.0 的首个可运行纵向切片：AAPL 打通 披露 → 新闻 → 行情 → 研究 → 笔记 → Markdown 导出。
