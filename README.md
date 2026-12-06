# WealthOS

本地优先的商业研究与学习系统：一个 macOS App、一个 SQLite 文件、一个只监听 `127.0.0.1` 的进程。不连接券商、不执行交易、不伪造数据。

当前版本 **3.38.0** · 平台仅 macOS。

## 两份刊物

| 刊物 | 定位 | 内容 |
| --- | --- | --- |
| **The Signal** · 信号日报 | 理解当下 | 商业新闻、事件分析、市场数据、概念链接 |
| **The Primer** · 知识评论 | 建立认知 | 系统知识（80 概念）、案例研究（11 个）、教材阅读（25 本） |

The Primer 与 The Signal 共享概念、企业、教材索引，但内容生产和组织独立：日报不依赖当天的生成课程，知识学院也不靠新闻更新。

## 当前状态

| 项 | 数值 |
| --- | ---: |
| 已发布分析 | 10（平均文风 94） |
| 概念 | 80（L1–L5，53 个有 ≥3 段教材原文） |
| 案例 | 11，全部有来源（10 个一手/权威，1 个公司自述） |
| 教材 | 25 本、8,383 页、53,246 段 |
| 自动化验收 | 8/8（`docs/ACCEPTANCE.md`） |
| 测试 | 65/65 |

## 内容生产

```
选题 → ResearchPacket（新闻/公告/财务事实/市场/概念）
→ 写作（数字白名单、区间收益必须带日期、禁止无来源细节）
→ 一审（红队）→ 只删不改修复 → 二审（独立上下文）
→ 文风 ≥80 → 发布
```

- 任何 high 严重度问题都不发布；没有降级“凑数”路径
- 引用逐字校验、SEC 申报白名单、标题短语不得当引语
- 平均文风 94，当前 10 篇全部 PASS

详见 [编辑宪法](docs/EDITORIAL-CONSTITUTION.md) 与 [编辑审计](docs/EDITORIAL-AUDIT.md)。

## 知识学院

- 知识：按 L1–L5 与学科组织，概念页含教材原文（书名 + 页码）
- 案例：背景 / 过程 / 已核实事实 / 机制 / 不同解释 / 影响 / 来源
- 阅读：25 本开放教材，按学科分组，附官方链接

## 快速开始

需要 Node.js ≥ 22.6（内置 `node:sqlite`，无需编译核心）。

```bash
pnpm install
node scripts/build-frontend.mjs
node core/src/main.ts          # http://127.0.0.1:8765
```

创建 macOS App 与 DMG：

```bash
VERSION=3.38.0 bash scripts/bundle-macos.sh
```

## 验证

```bash
node --test core/tests/*.test.ts    # 65 项
node scripts/acceptance-check.ts    # 8 项产品验收
node scripts/quality-report.ts      # 已发布文章的文风分
```

## 已知限制

- 事实核查仍与写作共用 DeepSeek 路由，二审只是独立上下文
- 模型仍会补未采集的申报/引语，闸门只能拦截，不能自动改对
- 黄金样本 1/20，人工校准不足
- 25 个概念教材原文不足；库存/期限结构等案例缺对应理论
- 未公证、无自动更新

## 文档

- [产品与实现状态](docs/V2-STATUS.md)
- [系统能力审计](docs/SYSTEM-AUDIT.md)
- [编辑宪法](docs/EDITORIAL-CONSTITUTION.md)
- [验收检查](docs/ACCEPTANCE.md)
