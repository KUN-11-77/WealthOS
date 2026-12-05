# 验收记录 — 蓝图 v1.0 / Phase 1 纵向切片

- 版本：1.0.0 · 2026-12-05 · macOS 26.6 (arm64)
- 证据类型：自动化测试、命令输出、截图（`docs/screens/`）、代码路径
- 状态定义：**已实现**（有证据）/ **部分**（有可用实现但不满足全部验收条件）/ **未实现**（明确记录，不冒充完成）

## 1. 平台骨架（Phase 1）

| 蓝图要求 | 状态 | 证据 / 说明 |
| --- | --- | --- |
| 可安装桌面壳（mac/Win 构建可启动） | 部分 | macOS：自包含 `dist/WealthOS-1.15.0.dmg`（43MB，内置 Node/core/前端，已从 DMG 安装实测，hdiutil VALID，ad-hoc 签名）；浏览器启动器而非原生窗口；未公证、无自动更新；Windows 未验证（ADR-001） |
| SQLite Schema、迁移、日志、凭据存储 | 已实现 | `migrations/001..003`，`migrate()` 幂等测试；日志正则脱敏 `infrastructure/log.ts`；凭据不入库（ADR-003） |
| Provider Registry 与统一数据合同 | 已实现 | `providers/sources` 表 + `seedReferenceData`；`contracts/types.ts` 前后端共用 |
| Entity Engine：Company / Instrument 身份映射 | 已实现 | `domain/entity.ts`，内部 ID + CIK/ticker 映射；测试 `entity: company tokens…` |
| 一家公司纵向切片：披露 → 新闻 → 行情 → 研究 → 笔记 | 已实现 | AAPL：120 条申报、15,324 条财务事实（22 家公司）、日线、项目 `pr-aapl`、Memo 导出；相关报道仅在标题/摘要提到公司时关联（AAPL 近期无提及，界面显示 0 并说明） |
| 统一实体服务：同一公司跨模块一致 | 已实现 | 所有模块按 `company_id` / `symbol` 解析，`research.dossier` 与 `markets` 共用 `getCompanyBySymbol` |
| SEC 数据接入：原始披露可定位 | 已实现 | `filings.url` 直连 `sec.gov/Archives/...`；`financial_facts.accession` 可追溯 |
| 行情接入：真实/延迟状态明确、无模拟数据 | 已实现 | 42 个标的、50 条报价与 10,920 根日线；`freshness=delayed`、`delay_minutes=15`、`marketStatus=closed`；无数据时显示“无报价” |
| 研究与导出：保存项目、证据并导出 Markdown | 已实现 | `research.saveThesis`（版本化）、`research.memo`、`knowledge.export`（新目录，不覆盖） |

## 2. News / Today（Phase 2 核心）

| 要求 | 状态 | 证据 |
| --- | --- | --- |
| RSS 接入、来源可登记 | 已实现 | Fed、CNBC 两个 feed，50 条真实条目；registry 含许可与刷新间隔 |
| 规范化 URL、去重、哈希 | 已实现 | `canonicalizeUrl` / `contentHash` + 唯一索引；测试 `articles: dedupe…` |
| 事件聚类，合并报道但保留各篇 | 已实现（规则式） | `clusterArticles` + `rebuildEvents`；测试 `cluster: near-duplicate…` |
| Reader：阅读、收藏、原文跳转 | 已实现 | `news.get` / `news.setState`；界面“打开原文 ↗” |
| Today 精选有来源、有理由、无模拟内容 | 已实现 | 来源 + `reason`（n 篇报道 · 重要性 · 类型）+ 空状态文案 |
| Explore：来源/主题发现与订阅 | 已实现 | `news.explore` / `news.setSource`；28 个来源（23 个 news feed）带 Tier、许可、抓取状态；主题按规则归类 |
| Event View：多来源对照与独立性 | 已实现 | `news.event` 返回 `sourceCount` 与 `independentReports`（标题相似度识别转载） |
| Library：稍后读 / 历史 / 高亮 | 已实现 | `news.save` / `news.library` / `news.addHighlight`；测试 `library: saved, read history…` |
| Reader：许可、作者、阅读时长、高亮、笔记 | 已实现 | 阅读面板显示许可与摘要；选中文本高亮；「记笔记」写入 note 并回链原文 |
| 来源数量 20+ | 已实现 | 28 个来源、23 个新闻 feed（含同机构主题 feed）；新增需登记许可（ADR-003） |
| 断网恢复 / 连续运行 | 部分 | 单源失败不影响其他源；`scripts/soak.mjs` 45s/177 次请求 0 失败、p95 4.3ms；尚无 24h 守护测试 |

## 3. Markets（Phase 3 核心）

| 要求 | 状态 | 证据 |
| --- | --- | --- |
| 报价、历史日线、状态标签 | 已实现 | Nasdaq info + historical；`bars` 260 日 × 8 标的 |
| 图表周期、十字光标、缩放 | 已实现 | Lightweight Charts：日/周/月、1M–1Y、十字光标读数、滚轮缩放、拖动平移、MA、成交量、水平线、全屏 |
| Watchlist 分组、持久化 | 部分 | 单一 watchlist，可增删并持久化顺序；分组与列配置未实现 |
| Screener | 已实现（基础） | 1 周/1 月/3 月/年初至今收益，点击表头排序（`getScreener`） |
| 行业热力图 | 已实现 | 按行业分组、方块宽度按市值加权、当日/1 周/1 月切换、组均值、颜色+箭头+数值、点击进入 K 线 |
| 行业轮动 | 已实现 | 11 个 SPDR 行业 ETF 相对 SPY 的同周期收益排序（`markets.rotation`） |
| 数据管道状态 | 已实现 | `system.pipeline`：每来源最近抓取/逾期/失败原因 + 最近任务；「同步并刷新」触发真实同步并显示新增条数 |
| Heatmap | 已实现 | 方向色条 + 箭头 + 数值三重编码（颜色非唯一标识） |
| Alerts | 已实现（本地） | 阈值规则、边沿触发、状态与检查时间落库；不发送外部通知 |
| Market Overview | 已实现 | 指数、广度、10Y/2Y/30Y、VIX、美元指数、WTI |
| 行情质量监控 | 部分 | freshness/marketStatus 落库；无自动异常检测 |

## 4. Research / Knowledge（Phase 4–5 核心）

| 要求 | 状态 | 证据 |
| --- | --- | --- |
| 观点追踪 | 已实现 | `knowledge.viewpoints`：每个案例的最新结论、版本/信心、最近复核、待复核原因；知识页可直接跳回案例 |
| 研究报告导出 | 已实现 | `research.case.export`：问题/观察/假设/证据矩阵/结论版本/复核/局限，可存为关联笔记 |
| 案例复核触发 | 已实现 | `research.case.triage`：结论后有新申报/新报道/新财报或价格变动 ≥5% 的案件进入待复核，复核后自动清除 |
| 研究案例工作台 | 已实现 | `research.cases`：问题→假设（含失效条件）→证据矩阵（支持/反证/背景）→结论版本→复核记录；完整度检查、市场观察、自动证据建议（文章/申报/行情，手动选择立场） |
| 可解释研究简报 | 已实现 | `research.brief`：收益、相对强弱、消息-价格一致性、财报反应、估值对比、基本面趋势；每条含证据与局限 |
| Company Dossier、财务事实与口径 | 已实现 | 22 家公司、15,324 条 XBRL 事实、33 个概念；过期口径剔除；五期报表锚定资产负债/净利润期间（测试 `statements: periods anchor…`） |
| 财务报表与比率 | 已实现 | 利润表/资产负债表/现金流 + 毛利率/营业利润率/净利率/ROE/负债权益/FCF，年度与季度切换 |
| 研究项目、证据、Thesis、Memo | 已实现 | 版本化 Thesis、证据分 support/counter/context、Markdown Memo |
| 可比公司倍数 | 已实现 | 同业优先、样本不足时补充大盘可比并标注；P/E、P/S、ROE 仅在有输入时计算 |
| 估值模型（DCF/Comps/Scenario） | 部分 | DCF 已实现：输入来自最新年报，确定性计算 + 3×3 敏感性（测试 `dcf: deterministic…`）；Comps/Scenario 未实现 |
| Red Team | 部分 | 确定性覆盖率清单（6 项）与待补项；不是模型生成的风险列表 |
| Obsidian 单向导出、冲突保护 | 已实现（基础） | 时间戳目录、绝不覆盖；URI 跳转与增量同步未实现 |
| Knowledge 检索 | 已实现 | 命令面板 `search.query` 走 FTS5（文章 + 笔记触发器同步），短词回退 LIKE |

## 5. AI（Phase 5）

| 要求 | 状态 | 证据 |
| --- | --- | --- |
| Intelligence Gateway / Prompt Registry / 成本监控 | 已实现 | `intelligence.*`；提示词 `article.summary@1`、`event.compare@1`；token 计费写入 `settings.ai.spend_usd` |
| 引用校验、拒答行为 | 已实现 | 引用逐字匹配来源标题/摘要，不匹配即丢弃；无有效引用→`insufficient`；证据不足在调用前拒答；测试 7 项 |
| 黄金测试集 / 人工校准 | 部分 | 单元级黄金样本（伪造引用、非法 JSON、证据不足）；无人工评分集 |

## 6. 安全与质量

| 要求 | 状态 | 证据 |
| --- | --- | --- |
| 仅本机监听 + Host 校验 | 已实现 | `server.ts`（127.0.0.1 + Host 白名单） |
| 日志脱敏 | 已实现 | `redact()`，测试 `log redaction: tokens never reach the log line` |
| 自动化测试 | 已实现 | 59 项 + 7 项简报黄金集（`pnpm eval`）（含 HTTP 硬化、日志脱敏、AI 引用校验），`node --test core/tests/*.test.ts` 全通过；GitHub Actions 两个 job 均 success |
| 操作审计 | 已实现 | `audit_events` + `system.audit`；笔记、提醒、订阅、高亮、导出均记录 |
| 定时刷新（OS Worker 语义） | 已实现 | `scheduler.ts` 按来源 `refresh_secs` 到期运行，设置页可见下次到期时间 |
| 全文检索 | 已实现 | FTS5（文章 + 笔记，触发器同步），命令面板返回片段 |
| 请求边界 | 已实现 | 畸形 URL 400、超大 body 413、未知 API 404、路径穿越 400、CSP/X-Frame-Options |
| 打包与签名、更新机制 | 未实现 | 见 ADR-001 |
| Windows 构建与运行 | 未实现 | 仅在 macOS 验证 |
| 无障碍（键盘、对比度） | 部分 | 键盘可达、焦点样式、状态以文字表达；未做屏幕阅读器与对比度实测 |

## 7. 已知风险与下一步

1. 新闻源已达 20 个 feed（含同机构主题 feed），但独立机构约 12 家；继续扩展前必须完成许可登记，并注意同源主题 feed 会带来重复。
2. 事件聚类为词面规则，跨语言/改写会漏；需要评测集后再考虑模型辅助。
3. Nasdaq 公开接口无 SLA，可能限流或改结构；适配器已做多级兜底（Yahoo/Stooq）。
4. 无桌面壳与更新机制，不适合直接分发给非技术用户。
5. AI 能力缺席是刻意的：先建立引用与评测基础设施。
