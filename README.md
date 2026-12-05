# WealthOS

个人商业与投资情报工作系统。Local-first：一个本地进程、一个 SQLite 文件、一个静态前端；只监听 `127.0.0.1`，不连接券商，不执行交易，不伪造数据。

本仓库依据《WealthOS 产品战略、产品设计与工程实施总体说明书》v1.0（2026-12-05，128 页）从零重建；旧版本（v0.2.0）保留在 git 标签 `wealthos-v0.2.0-legacy` 与分支 `legacy/v0.2.0`。

![今日](docs/screens/today.jpg)

## 现在能做什么

| 模块 | 能力 | 数据来源 |
| --- | --- | --- |
| 今日 | 事件排序后的编辑精选、关注列表快照、数据状态说明 | 由 News / Markets 派生 |
| 资讯 | 信息流（缩略图/搜索/时间窗/未读/稍后读/主题）、发现（来源 Tier 与订阅）、事件对照（独立报道计数）、文库（稍后读/历史/高亮）、Reader（高亮与笔记） | 18 个来源（13 个新闻 feed：SEC/Fed/ECB/BIS/CNBC/MarketWatch/WSJ/EIA/EU Commission 等）；211 篇文章；报价 17 条、日线 2,340 根 |
| 市场 | 总览（指数/广度/利率/VIX/美元/原油）、关注列表、蜡烛/折线+成交量、筛选器、热力图、价格提醒、11 条宏观序列 | Nasdaq（延迟）、FRED |
| 研究 | 公司档案、五期三表与比率、DCF 估值（可复算 + 敏感性）、SEC 申报、Thesis / 证据 / Red Team / Memo | SEC EDGAR |
| 知识 | Markdown 笔记、标签、`[[wiki]]` 反向链接、研究备忘录、带 frontmatter 的 Vault 单向导出（新目录，不覆盖） | 本地 |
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
cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml
WEALTHOS_HOME="$PWD" apps/desktop/src-tauri/target/debug/wealthos-desktop
```

壳只负责拉起核心服务并打开原生窗口；尚未打包 `.app`/`.msi`（见 ADR-001）。

其他命令：

```bash
node --test core/tests/*.test.ts   # 46 项测试，不需要网络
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

- **桌面壳**：已落地 Tauri 2 壳（`apps/desktop/src-tauri`），启动时拉起本地核心并打开原生窗口；尚未打包 `.app`/`.dmg`、未签名、未做 Windows 构建。见 `docs/adr/ADR-001-desktop-shell.md`。
- **图表**：使用自绘 SVG 折线/蜡烛/面积图，而非 Lightweight Charts；理由与替换路径见 ADR-001。
- **AI**：已接入任务型智能层（单篇摘要、多来源对比），但必须通过逐字引用校验，证据不足即拒答；不提供“无引用的生成”。见 `docs/adr/ADR-004-intelligence-engine.md`。
- **Windows**：仅在 macOS 验证；CI 有 macOS `cargo check`，但没有 Windows 运行测试。

## 验收记录

- `docs/SPEC-MATRIX.md` — 逐章对照 128 页蓝图，标注已实现 / 部分 / 未实现。
- `docs/ACCEPTANCE.md` — 按 §24.1 发布验收总表逐项附证据（测试名、截图、命令）。
- `docs/QA-REPORT.md` — 独立 QA 的缺陷与复核记录。

未实现项不会被写成已完成；界面上也不提供半成品入口。

## 版本

1.0.0 — 依据蓝图 v1.0 的首个可运行纵向切片：AAPL 打通 披露 → 新闻 → 行情 → 研究 → 笔记 → Markdown 导出。
