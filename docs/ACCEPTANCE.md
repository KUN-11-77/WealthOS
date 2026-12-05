# 工程验收记录

验收时间：2026-12-05 12:10–12:16（Asia/Shanghai）
环境：macOS 26.6 (arm64) · Node v24.11.0（项目内置 runtime）· SQLite 3.54.1（node:sqlite）
运行入口：<http://127.0.0.1:8765/> · `com.wealthos.terminal` · `~/Applications/WealthOS.app`

**结论：`scripts/verify.sh` 18/18 通过；单元测试 10/10 通过；崩溃恢复、重启、备份、AI 降级、笔记 CRUD、链接核验均已实测。**

## A. 工程与工作空间

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 独立工作空间 | 通过 | `~/Documents/deepseek-harness/default-workspace/wealthos` |
| 目录分层 | 通过 | `src/{lib,collectors,research}` + `web/{css,js,vendor}` + `content` + `docs` + `scripts` + `tests` |
| 无运行时依赖 | 通过 | `package.json` 无 dependencies；Node 内置 `node:sqlite`、`fetch` |
| 版本控制 | 通过 | `git log` 初始提交，`.secret.json` / `data/` / `runtime/` 已忽略 |
| 旧系统隔离 | 通过 | 旧 `com.personal.investmentlab` 已卸载，旧目录 `~/Library/Application Support/PersonalInvestmentLab` 未改动 |

## B. 运行与自启

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| launchd 常驻 | 通过 | `state = running`，`RunAtLoad` + `KeepAlive` |
| 崩溃自动恢复 | 通过 | `kill -9` 后 6 秒内重新监听 8765 |
| 手动重启 | 通过 | `kickstart -k` 后数据与设置保留 |
| 只监听回环 | 通过 | `lsof` 显示 `127.0.0.1:8765` |
| 双击入口 | 通过 | `~/Applications/WealthOS.app`（AppleScript 包装，未签名） |

## C. 数据管线

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| RSS 采集 | 通过 | 10 个启用来源，116 条事件入库 |
| 去重与过滤 | 通过 | 同 URL 唯一；标题归一化去重；促销/导购/体育娱乐过滤；演讲标题降权 |
| Nasdaq 报价 | 通过 | 9 个标的（6 公司 + 3 ETF），带来源交易时间与 `delayed/realtime` |
| FRED 宏观 | 通过 | 7,617 条观测，11 条序列（含 10Y、联邦基金、CPI、失业率、GDP） |
| SEC 申报 | 通过 | AAPL/NVDA 各 24 条，共 48 条，链接指向 EDGAR |
| SEC 财务 | 通过 | 两家公司各 4 个财年（收入、经营利润、净利、经营现金流、资本开支、资产、负债、现金） |
| Obsidian 写入 | 通过 | `~/Documents/WealthOS/01 Daily/2026-12-05 每日研究简报 · 2026-12-05.md` |
| 数据库体积 | 通过 | 1.77 MB（1,851,392 bytes） |

## D. AI 与降级

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| Key 配置 | 通过 | `aiConfigured=true`，Key 仅存 `.secret.json`（600），接口不返回明文 |
| 连通性 | 通过 | `/api/ai/test` → `deepseek-chat`，约 293 ms |
| 真实简报 | 通过 | 报告 #1/#2，`ai_status=ok`，模型 `deepseek-chat`，14 条候选事件 |
| 事实约束 | 通过 | 输出区分“已核实事实/来源陈述/模型推断/待核查”，逐条附 Nasdaq、FRED 原始链接 |
| 失败降级 | 通过 | endpoint 指向不可达地址 → `ai_status=fallback`，`reason=请求失败：fetch failed`，页面照常可用 |
| 用量记录 | 通过 | `usage` 表按天/模型聚合，设置页显示调用数与估算成本 |

## E. 安全

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| CSP | 通过 | `default-src 'self'; frame-ancestors 'none'` |
| Host 白名单 | 通过 | 伪造 `Host: evil.example` → 403 |
| 同源写操作 | 通过 | `Origin: https://evil.example` 的 POST → 403 |
| 点击劫持 | 通过 | `X-Frame-Options: DENY` |
| XSS | 通过 | 报告经 marked + DOMPurify；其余文本一律转义 |

## F. 界面与交互

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 7 个页面 | 通过 | 今日 / 探索 / 市场 / 公司 / 文库 / 应用 / 设置 |
| 每日引言 | 通过 | 1200 条 / 77 位作者（842 名言 + 358 著作节选）；中英切换、前后翻页、随机、计数、出处核验标记；文库可按类型与主题筛选 |
| 命令面板 | 通过 | `⌘K`；页面、公司、工具、阅读、文章（服务端检索）、指令；↑↓/↵/Esc |
| 深色模式 | 通过 | 暖黑主题，跟随系统/浅色/深色 |
| 笔记 CRUD | 通过 | 创建 → 更新 → 删除；`notes` 表与文库页同步 |
| 链接核验 | 通过 | 6 条实测：2 可达、1 受限（SEC 403）、3 无法连接（出版社阻止 curl）；状态如实标注 |
| 阅读矩阵 | 通过 | 67 条（书 12 / 一手材料 20 / 案例 10 / 课程 5 / 大师 10 / 信息源 10） |
| 应用注册表 | 通过 | 12 个入口，L1–L4 层级、URI scheme、自定义入口 |
| 响应式 | 通过 | 1440 / 1220 / 860 三档；侧栏自动折叠 |

截图：`assets/screens/prod-{today-final,palette-final,report-final,dark-final,markets,companies,matrix,apps,settings}.png`

## G. 测试

```text
node --test tests/text.test.mjs tests/news.test.mjs
ℹ tests 10   ℹ pass 10   ℹ fail 0
```

覆盖：HTML 清洗与实体解码、URL 归一化（去 utm / 双斜杠）、截断、日期解析、促销过滤、离题过滤、实体识别、主题分类、硬新闻优先于演讲、全量重打分。

## H. 打包与备份

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 备份 | 通过 | `data/backups/wealthos-20261205-121020.sqlite`（1.9 MB），保留最近 20 份 |
| 双击应用 | 通过 | `~/Applications/WealthOS.app`，冷启动会先探测服务再打开 |
| 数据导出 | 通过 | `/api/export` 导出报告、笔记、非敏感设置，不含 Key |

## I. 对 Codex 版未完成项的处置

| 原问题 | 本版状态 |
| --- | --- |
| UI 会漏消费类促销内容 | 已修：促销/导购正则 + 离题过滤 + 10 条单测 |
| 命令面板未做桌面 E2E | 已实现并实测：⌘K、分组、键盘导航、服务端文章检索 |
| 资源链接未巡检 | 已实现按组核验，区分可达/受限/无法连接/失效 |
| 无 Entity Engine | 部分：ticker + 标题规则 + `entities` 字段；仍非完整实体图谱 |
| 无 Workspace 保存 | 未做（不在本版范围） |
| 无 Zotero 级 PDF | 未做 |
| 无财报三表/估值 | 部分：XBRL 关键科目 4 年，无完整三表与 DCF |
| 无签名安装包/自动更新 | 部分：`.app` + launchd，未签名、未公证、无自动更新 |
| 仅 Windows | 已改为 macOS 原生（Node + launchd + WKWebView/浏览器） |
| 无账号/云同步 | 按设计不做，本地优先 |
| 数据授权边界 | 已在 README / 本文件写明 |

## J. 已知边界

1. 报价来自 Nasdaq 公开接口，可能延迟、限流；不是交易所授权实时源。
2. 新闻只保存标题、摘要与链接，不转载付费媒体全文。
3. 事件关联是标题规则，不是知识图谱；公司匹配未做别名消歧。
4. 未实现 PDF 阅读、跨应用会话、移动端推送。
5. `.app` 未签名/未公证，首次打开需在系统设置放行。
6. FRED 为最新修订值，不适合时点回测；ALFRED 实时版本未接入。

## 复现

```sh
cd ~/Documents/deepseek-harness/default-workspace/wealthos
./scripts/verify.sh
./runtime/node/bin/node --test tests/text.test.mjs tests/news.test.mjs
curl -s http://127.0.0.1:8765/api/status | python3 -m json.tool
```
