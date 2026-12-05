# WealthOS

本机优先的个人商业与投资研究终端。一个 Node 进程、一个 SQLite 文件、一个静态前端；只监听 `127.0.0.1`，不连接券商、不执行交易。

当前版本 **0.2.0** · 运行于 <http://127.0.0.1:8765/> · macOS 26.6 (arm64)

![今日](assets/screens/prod-today-final.png)

## 现在能做什么

| 页面 | 能力 |
| --- | --- |
| 今日 | 每日引言（从 98 条已核条目中轮换，中英切换、前后翻页、随机、出处标注；文库共 1200 条）、市场温度、去重后的编辑头条、分主题资讯、AI 研究简报、每日书单 |
| 探索 | 本地全库检索（FTS5），按主题 / 时间筛选；事件详情、相关报道、手写笔记、一键 AI 事件研究 |
| 市场 | SPY/QQQ/DIA 报价、FRED 11 条宏观序列、标普 500 与利率/CPI 图表、完整宏观面板 |
| 公司 | 6 家公司；Nasdaq 报价、SEC 申报、SEC XBRL 四个财年财务、相关新闻、公司研究记录 |
| 文库 | 研究档案（日报 / 事件研究 / 手写研究）、笔记、67 条阅读矩阵与链接核验、1200 条引言库（357 条著作节选，按类型与主题筛选） |
| 应用 | 12 个工具入口，标注 L1–L4 集成层级；支持自定义入口 |
| 设置 | DeepSeek 连通性与用量、14 个来源的逐项诊断与启停、刷新间隔、主题、备份与导出 |
| 全局 | `⌘K` 命令面板：页面、公司、工具、阅读资源、本地文章、指令（生成简报、同步数据） |

## 数据从哪里来

| 来源 | 内容 | 刷新 | 说明 |
| --- | --- | --- | --- |
| RSS（10 个启用） | Fed、ECB、SEC、BIS、CNBC、NPR、MIT TR、Ars Technica、WIRED、The Verge | 10 分钟 | 只保存标题、摘要与原文链接；不做全文转载 |
| Nasdaq 公开接口 | 6 家公司 + 3 只 ETF 的最新报价 | 10 分钟 | 标注来源交易时间与 `delayed/realtime`，不插值 |
| FRED CSV | 11 条序列（指数、利率、通胀、就业、GDP） | 每日 | 最新修订值，适合观察水平，不适合时点回测 |
| SEC EDGAR | 申报列表 + XBRL companyfacts 财务 | 按需 | 需要合规 User-Agent；已拉取 AAPL/NVDA 各 24 条申报、各 4 个财年 |

采集结果进入 SQLite；重复 URL 不会重复入库，展示层再按标题归一化去重。促销、消费电子导购、体育/娱乐、以及“某某：……”式的演讲/访谈标题会被降权或过滤，硬新闻（处罚、诉讼、并购、关税等）加权。

## AI 如何参与

- 模型：DeepSeek `deepseek-chat`，OpenAI 兼容接口，超时 90s、输出上限 4096 tokens。
- 任务：每日/每周研究简报、单条事件研究。输入只包含已采集的标题、摘要、报价与宏观数值。
- 约束：提示词要求逐条附原始链接、区分“已核实事实 / 来源陈述 / 模型推断 / 待核查”、不输出交易指令。
- 降级：Key 缺失、超时、401/402/429 或网络失败时，自动落回规则模板并在报告与界面标注原因；不会伪造 AI 结果。
- 成本：本地按 token 估算，设置页可见；Key 只存放在 `~/.secret.json`（权限 600），不进 Git、不出现在导出与报告中。

## 安全边界

- HTTP 服务只绑定 `127.0.0.1`；`Host` 非本机直接 403。
- 所有响应带 CSP、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`。
- 写操作校验 `Origin`，跨站 POST 直接 403。
- 网页层没有 shell、文件系统或任意路径能力；外链只在新标签打开。
- 不修改系统代理、不关闭 TLS、不使用公共转发。

## 快速开始

```sh
# 开发（项目内 data/，端口 8808）
./scripts/fetch-runtime.sh
WEALTHOS_DEV=1 PORT=8808 ./runtime/node/bin/node src/server.mjs

# 部署到 ~/Library/Application Support/WealthOS，安装 launchd 并启动（端口 8765）
./scripts/deploy.sh

# 验收
./scripts/verify.sh

# 备份 / 双击应用
./scripts/backup.sh
./scripts/build-app.sh "$HOME/Applications/WealthOS.app"
```

首次启动会自动采集新闻、行情与宏观；`⌘K → 生成今日研究简报` 产出第一份 AI 简报。

## 目录

```text
src/
  server.mjs            HTTP 路由、静态资源、调度器
  config.mjs            路径、来源、宏观序列、公司、主题规则
  lib/{db,net,text}.mjs SQLite schema/迁移、curl 封装、文本与 URL 归一化
  collectors/           news / macro / quotes / sec
  research/             deepseek 客户端、简报与事件研究
  knowledge.mjs         Obsidian 研究库写入
web/                    index.html + css/tokens.css + css/app.css + js/（7 个视图模块）
content/                quotes.json / applications.json / reading-matrix.json
scripts/                fetch-runtime / deploy / verify / backup / build-app
tests/                  node:test 单元测试
docs/                   ARCHITECTURE / DESIGN / CONFIGURATION / ACCEPTANCE
```

运行目录 `~/Library/Application Support/WealthOS/` 保存 `data/wealthos.sqlite`、`logs/`、`reports/`、`runtime/node` 与 `.secret.json`。研究库写入 `~/Documents/WealthOS/`，可直接作为 Obsidian Vault 打开。

## 验收状态

- `scripts/verify.sh`：**18/18 通过**（健康、状态、安全头、Host/Origin 防护、数据计数、检索、策展内容）。
- 单元测试：**10/10 通过**（文本清洗、URL 归一化、促销过滤、主题分类、硬新闻优先于演讲、重打分）。
- 崩溃恢复：`kill -9` 后 launchd 在 6 秒内拉起；`launchctl kickstart -k` 重启后数据与配置保留。
- AI 降级：把 endpoint 指向不可达地址，简报落回规则模板并返回 `ai_status=fallback` 与原因。

## 引言与节选来源

- 核心 98 条为人工选编，来自公开股东信、备忘录、书籍与演讲，逐条标注出处与年份；其中 12 条属“广为引用但未逐字核对原件”，界面标为“出处待核”。
- 94 条中文经典节选：`道德經`（81 章，王弼本原文）与`孫子兵法`（13 篇，原文 + Giles 英译），来自 Wikisource 公版文本，按章标注。
- 165 条公版书节选：`The Wealth of Nations`（Book/Chapter）、`Meditations`（Book）、`The Prince`（Chapter），来自 Project Gutenberg，逐段按章节定位，中文为 DeepSeek 机器翻译。
- 843 条从 [Wikiquote](https://en.wikiquote.org/)（CC BY-SA）导入并机器翻译，保留英文原文、出处与作者，界面标为“Wikiquote / 外部语料”，未逐字核对原始出版物。
- “著作节选”只收能定位到书名/篇章的条目；期刊访谈、演讲和转引不计入节选。

## 已知边界

1. 不是交易所直连或授权实时源；报价可能延迟、限流或格式变化。
2. 没有完整实体知识图谱：公司关联仍以 ticker + 标题规则为主。
3. 没有财报三表全量与估值模型；当前是 XBRL 关键科目 + 四个财年。
4. 没有 PDF 阅读器、多应用会话、账号体系、云同步；这些不在本版本范围。
5. `.app` 是 AppleScript 包装（未签名、未公证），首次打开可能需要在系统设置中允许。
6. 新闻只保存标题和摘要；付费媒体需要登录后自行阅读原文。

详细设计见 [docs/DESIGN.md](docs/DESIGN.md)，架构见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，运维见 [docs/CONFIGURATION.md](docs/CONFIGURATION.md)，逐项验收见 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)。
