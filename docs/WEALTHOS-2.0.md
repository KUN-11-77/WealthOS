# WealthOS 2.0 产品决策（冻结稿）

> 状态：**方向冻结，待 Phase 0 审计后进入设计实施**
> 日期：2026-12-06
> 本文件是 2.0 的唯一基准。与旧蓝图/旧页面冲突时，以本文件为准；开发不得自行发挥方向。

## 0. 一句话定位

**WealthOS = 智能商业日报（Intelligent Business Daily）+ 个人商业知识学院（Business Knowledge Academy）。**

> *Understand the world. Build your edge.*
> BUSINESS · ECONOMICS · FINANCE · TECHNOLOGY · INVESTMENT

不是看盘软件，不是新闻聚合器，不是套 AI 外壳的金融 Dashboard。

**产品原则：新闻是入口，知识是核心，理解是最终交付。**

## 1. 价值三层

| 层 | 交付 | 用户获得 |
| --- | --- | --- |
| Information | 全球商业新闻、公司动态、经济事件 | 知道发生了什么 |
| Intelligence | 事件关联、机制分析、财报解读、市场逻辑 | 理解为什么发生 |
| Education | 教材、知识体系、案例课程、历史对照 | 学会独立分析 |

## 2. 学习闭环与分工

```
发现 → 理解 → 分析 → 学习 → 沉淀
```

| 产品 | 负责 | WealthOS 的配合 |
| --- | --- | --- |
| TradingView | 专业行情、K 线、技术指标 | 引用、深链、上下文分析，不重复建设 |
| Apple News / 新闻软件 | 新闻发现与原文阅读 | 整合、分析、知识关联 |
| Bloomberg | 专业金融资讯与工作流 | 借鉴编辑体系，不照搬终端 |
| Obsidian | 长期个人知识管理 | 双向关联、Markdown 导出 |
| **WealthOS** | **综合理解、教学、分析、沉淀** | 核心产品 |

## 3. 信息架构（五个一级入口）

1. **今日 Today**：每日第一屏，今日刊物、重要事件、精选分析、学习进度。
2. **商业日报 Daily**：完整新闻、专题、公司分析、市场观察，像一份持续更新的财经杂志。
3. **知识学院 Academy**：知识数据库与系统教学中心，不是 AI 问答页。
4. **研究档案 Research**：公司档案、财报、产业链、研究判断与证据。
5. **我的图书馆 Library**：教材、书籍、收藏、笔记、概念卡、个人知识资产。
6. 设置（系统项，不占内容入口）。

**Markets 不再是一级大型看盘入口**，行情作为日报/文章/课程/研究中的嵌入式能力；外部可随时打开 TradingView。

## 4. 视觉方向：Editorial Design，不是 SaaS Dashboard

### 4.1 硬性约束（禁止项）

- 大面积圆角矩形卡片、卡片阴影、渐变、玻璃拟态
- 每个新闻一个独立白色容器、满屏 Badge/Tag/Pill
- 一排排"图标 + 标题 + 说明"的 Dashboard 模块
- 把一篇文章拆成十几个信息框
- 正文圆角、卡片式图表
- 依赖 macOS SF / Windows Segoe UI 作为默认字体

### 4.2 采用的设计语言

**Editorial Grid + Typographic Hierarchy + Hairline Dividers。**

| SaaS 习惯 | WealthOS |
| --- | --- |
| 卡片容器 | 报刊分栏 |
| 圆角边框 | 细线分隔 |
| 图标标题 | 字体层级 |
| 信息模块 | 编辑版面 |
| 彩色 Badge | 小型栏目标签 |
| Dashboard | 报纸头版 |
| 滚动卡片列表 | 连续文章与专题 |
| 数据卡片 | 表格与数据新闻 |

不同页面不同版面：Today 是头版；Daily 是杂志阅读器；Academy 是教材；Research 是研究报告；Library 是私人档案室。共享字体/色彩/网格，但不共用同一模板。

### 4.3 字体系统（必须应用内嵌入）

| 角色 | 字体 | 许可 |
| --- | --- | --- |
| 英文标题 | **Financier Display** | 商业字体，需购买 App Embedding License |
| 英文长文 | **Financier Text** | 商业字体，同上 |
| 中文标题/正文 | **Source Han Serif SC**（思源宋体） | SIL OFL，可嵌入 |
| 界面/导航/按钮 | **IBM Plex Sans / IBM Plex Sans SC** | SIL OFL |
| 金融数据/表格 | **IBM Plex Mono** | SIL OFL |

规则：
- 字体文件随安装包分发，前端显式指定字体文件；
- 不允许回退到系统默认字体；
- 排版必须实机试排中英混排、数字、斜体、长标题、小字号；
- 购买 Financier 前，先用 Source Han Serif + IBM Plex 做可运行样张，不能阻塞设计。

### 4.4 Design Tokens（工程规范）

| Token | 值 |
| --- | --- |
| 主背景 | `#F6F3EC` |
| 正文背景 | `#FBF9F4` |
| 主文字 | `#252722` |
| 次级文字 | `#77766F` |
| 分隔线 | `#D8D3C8` |
| 品牌强调 | 原有 WealthOS 金色（来自用户 Logo） |
| 新闻强调 | 深酒红 |
| 正文圆角 | `0` |
| 卡片阴影 | 禁止 |
| 渐变 | 禁止 |
| 布局 | 12 栏编辑网格 |
| 正文行宽 | 680–760px |
| 正文行高 | 1.7–1.85 |
| 动效 | 克制、快速、无弹跳 |

深色模式独立设计，不做简单反色；涨跌色只用于图表与行情，并提供非颜色编码。

### 4.5 排版规格

| 元素 | 规格 |
| --- | --- |
| 首页主标题 | 38–48px |
| 专题文章标题 | 34–42px |
| 章节标题 | 25–30px |
| 正文 | 17–19px |
| 注释/来源 | 12–13px |
| 长文阅读宽度 | 680–760px |

## 5. 核心页面

### 5.1 Today（报纸头版）

结构：报头（Logo/日期/刊号/翻页时钟/编辑导语/阅读时间）→ 头条（标题/图片/导语/摘要）→ The Daily Brief（3–5 条重要事件，含"发生了什么/为什么关注/影响谁"）→ Market Pulse（指数、利率、美元、原油、黄金，标来源与延迟状态）→ Learn from the News（新闻对应的知识问题）→ Continue Reading（阅读与课程进度）。

### 5.2 Daily（文章阅读页）

三栏：左侧目录/进度（约 180px）、中央正文（约 720px）、右侧注释/来源/相关概念（约 240px）。

文章按类型分级：News Brief 2–3 分钟；News Analysis 6–10 分钟；Explainer 8–15 分钟；Company Deep Dive 12–20 分钟；Weekend Long Read 20–30 分钟。

写作结构（按内容选择，不机械套模板）：Lead（具体事实）→ Context → Mechanism → Transmission → Counterargument → Implications → What to Watch → Further Reading（教材章节）。

### 5.3 Academy（教材式知识学院）

八大学科：Economics、Accounting、Corporate Finance、Investment & Valuation、Business Strategy、Capital Markets、Industry & Technology、Business History。

**读者约束（浙大信电背景）**：以商业认知与投资判断为目标，不做精细化商科；课程权重、概念地图、必读/跳过章节见 [AUDIENCE-CURRICULUM.md](AUDIENCE-CURRICULUM.md)。

每节课结构：Learning Objectives、Prerequisites、Core Theory、Key Formulas、Visual Explanation、Worked Example、Real-world Case、Common Mistakes、Practice、Further Reading。

示例课程：*Understanding Financial Statements*（8 章，从三表到真实财报案例）。

知识图谱：真实事件 → 概念（CapEx/FCF/Depreciation/ROIC）→ 教材章节 → 公司/指标 → 个人笔记。

### 5.4 Chart Lab（K 线变教材）

- K 线基础：OHLC、阴阳线、影线、成交量、周期、缺口
- 市场行为：均线、量价、波动率、支撑阻力、财报前后反应
- 历史案例：标注财报日/产业事件/事件窗口价格与成交量
- 互动：用户先判断"为什么这一天异动"，再展示当时新闻/财报/环境与可能解释
- 明确区分"描述图形"与"预测价格"，不发交易信号

### 5.5 Research（研究报告）

Company Intelligence 十项档案（简介/收入/竞争/优势/财务/资本开支/战略/估值/新闻/历史判断）；Financial Analysis 三表与比率、同行业比较；Earnings Analysis 实际 vs 预期、增长来源、指引、市场反应、长期逻辑、证据缺口；Research Thesis 支持/反对证据 + 新财报触发复核。

数据优先 SEC EDGAR / XBRL、公司 IR；每个数字带来源、期间、币种、单位、口径。

### 5.6 Library

教材/文章/报告/高亮/笔记/概念卡/个人研究/历史日报；全部可检索、关联、导出；Obsidian 保留 Markdown 所有权，WealthOS 负责组织。

## 6. 内容生产系统（编辑部模型）

```
Source Collection → Verification & Normalization → Event Intelligence
→ Research & Analysis → Editorial Review → WealthOS Daily
```

后台角色（用户不可见）：Editorial Director、News Analyst、Macro Analyst、Equity Analyst、Industry Analyst、Skeptical Reviewer、Managing Editor。最终只发布一篇统一编辑的文章。

禁止表达："AI 认为""作为一个 AI""首先我们需要了解""值得注意的是""总而言之"。
同时不得把 AI 辅助分析伪装成真实记者采访；文章需标注来源、署名与内容性质。

### 6.1 质量门槛（不达标不推送）

Accuracy、Source Quality、Independence、Causality、Counterargument、Financial Logic、Writing、Educational Value。

**宁可今天只有三篇值得读的文章，也不要为填满页面制造十篇。**

### 6.2 出版节奏（编辑式，不是高频机械推送）

- **Morning Edition**：每日早间，5–7 条重点 + 1 篇核心分析 + 1 个知识专题
- **Market Closing Review**：美股收盘后（可选），市场变化 + 财报 + 事件关联
- **Weekly Review**：本周趋势、观点变化、知识复习、下周关注
- **Special Alert**：重大财报、央行决策、监管事件
- 推送时间、关注领域、阅读时长、免打扰可配置；收盘提醒按交易日/夏令时/时区计算

## 7. AI 的使用边界

不设显眼 AI Chat 页面；AI 以上下文方式出现：选中"资本开支"→ 解释/看教材/看公司案例/看现金流影响/存入知识库。

职责分离：数据服务提供事实；确定性计算引擎算指标与估值；AI 只做解释、比较、推理、假设。财报数字不得由模型心算或编造；每个结论可追溯、每个计算可复核、保留反证与未知项。

## 8. 工程架构

保留现有桌面工程（Local-first、模块化单体），先审计再演进：

```
Today / Daily / Academy / Research / Library
Shared Intelligence Platform (Entity · Event · Search · Workflow · Notification)
Content Engine (Ingestion · Editorial)
AI Engine (Analysis · Validation)
Financial Engine (Statements · Valuation)
Learning Engine (Curriculum · Knowledge)
Data Infrastructure (Providers · Normalization · SQLite · Search · Cache)
```

技术：Tauri 2、React + TypeScript、Rust、SQLite、FTS5、TradingView 集成 + 自有教学图表、DeepSeek + 可替换模型适配层、原生调度与通知、Markdown + Obsidian、系统安全凭据。

核心对象：Article、Event、Source、Company、Security、MarketObservation、FinancialFact、Concept、Book、Lesson、CaseStudy、ResearchProject、Thesis、Evidence、Note。

桌面要求：原生窗口与身份、Dock/菜单栏、登录启动、后台任务、原生通知、自动更新、离线阅读、快捷键与全局搜索、Keychain；macOS/Windows 真实构建、签名、测试。**后台推送必须由真实后台调度完成，不能因窗口关闭就宣称可靠。**

## 9. 路线图

| 阶段 | 内容 | 交付 |
| --- | --- | --- |
| Phase 0 | 产品与代码审计 | 可复用资产清单、重复页面/静态样例清理、需求与设计冻结 |
| Phase 1 | Editorial Design System | 原 Logo 精确复用、字体嵌入、翻页时钟、导航与首页、文章阅读器、图表/表格/注释规范 |
| Phase 2 | Intelligent Daily | 新闻源与质量审查、事件聚类、独立性、每日精选、深度分析、引用追踪、定时日报与通知 |
| Phase 3 | Business Academy | 八大学科、教材库、系统课程、概念图谱、新闻关联课程、K 线互动教学 |
| Phase 4 | Research Intelligence | 公司档案、财报更新与分析、行业/产业链、估值模型、Thesis Tracker、证据与反证 |
| Phase 5 | Personal Knowledge System | Obsidian 集成、知识关联、历史归档、学习记录、每周复习 |

**下一轮不先加 Agent 或行情功能。先做视觉系统、日报首页、文章阅读器、知识学院四个核心部分。**

## 10. 验收标准

| 维度 | 标准 |
| --- | --- |
| 视觉 | 字体真正嵌入、Logo 原设计、实机排版测试 |
| 首页 | 完整每日刊物体验，不是卡片 Dashboard |
| 阅读 | 正文/图片/图表/引用/注释形成完整阅读体验 |
| 新闻 | 重要事实可追溯、事件去重正确 |
| 分析 | 能解释机制、市场反应与反方观点 |
| 教育 | 教材/课程/概念/案例可关联 |
| 财报 | 真实数据、统一口径、计算可复核 |
| 推送 | 定时准确、内容去重、质量不达标不推送 |
| 知识库 | 可长期保存、搜索、导出 |
| 桌面端 | macOS 与 Windows 可安装运行 |

附加指标（最重要）：**读者读完一篇文章后，是否真正学会了一个未来可复用的知识。**

审美验收：隐藏浏览器/系统 UI 后像独立财经出版物；无数据时仅凭字体/网格/图片仍有质感；任意文章愿意连续阅读 15 分钟；首页不像 Admin Panel/Notion/AI 工作台；macOS 与 Windows 字体一致。

## 11. 冻结决策表

| 决策项 | 方向 |
| --- | --- |
| 定位 | 智能商业日报 + 知识学院 |
| 核心价值 | 新闻 → 理解 → 学习 → 研究 |
| 主导航 | 今日、商业日报、知识学院、研究档案、图书馆 |
| 视觉 | Premium Editorial，禁卡片化 |
| 字体 | Financier（购买）+ 思源宋体 + IBM Plex（开源） |
| 品牌 | 原金色 W Logo，不重设计 |
| 首页 | 翻页时钟 + 每日刊物 |
| 新闻 | 精选、深度分析、专题 |
| 教学 | 教材库 + 系统课程 + 案例 |
| 图表 | 教学型 K 线 + TradingView 集成 |
| 研究 | 公司、财报、产业、估值、Thesis |
| 推送 | 早间日报、收盘回顾、重要事件 |
| 知识 | 本地优先 + Obsidian |
| 桌面 | macOS 优先，Windows 跨平台 |

## 12. 三条不可违背的原则

1. 不做功能堆砌：每个功能必须服务阅读、理解、学习或研究。
2. 不做低质量 AI 内容工厂：数量服从质量，必须有来源、逻辑、反证。
3. 不做低配专业软件：TradingView/新闻客户端已解决的，不重复建设。

## 13. 与当前实现的关系

当前代码（v1.24.0）已有：SQLite + FTS5、新闻/行情/财报/FRED 数据、教材页级索引、日报版式雏形、DeepSeek 校验层、Tauri 桌面壳。

2.0 需要重做：信息架构与导航、视觉系统（字体/网格/版面）、文章阅读器、知识学院教材页、编辑流水线与质量门槛、后台出版节奏。

**Phase 0 第一件事：按本文件审计现有资产，产出"保留/改造/删除"清单，再动 UI。**
