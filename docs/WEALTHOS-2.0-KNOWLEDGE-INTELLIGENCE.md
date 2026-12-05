# WealthOS 2.0 — Knowledge & Intelligence Architecture

> 状态：**架构规范（冻结候选 v1）**
> 日期：2026-12-06
> 关系：`WEALTHOS-2.0.md` 定义产品与视觉；本文件定义支撑它的知识、推理、教学、编辑与评测系统。
> 原则：**先有可维护的知识与证据，再有日报；模型可替换，知识与评测资产不可丢。**

## 0. 这份规范要解决什么

把“每天发生的事”转化为“可验证的分析 + 可积累的知识”，并保证：

1. 每条事实有来源，每个数字可复算，每个推断标注为推断。
2. 理论（教材）与现实（新闻/财报/行情）分开存储、显式关联。
3. 课程有前置关系，日报有编辑选择，发布有质量门槛。
4. 模型、Prompt、知识、评测全部版本化，换模型不重建系统。

## 1. 不可妥协的约束

| # | 约束 | 工程含义 |
| --- | --- | --- |
| 1 | 事实、计算、管理层陈述、第三方观点、推断、预测六类必须分开 | 分析对象带 `claimType`；正文渲染与校验按类型处理 |
| 2 | 无出处不正文 | 每个 claim 关联 evidence_id；发布前校验 |
| 3 | 数字由计算引擎产出 | 模型不得心算；公式、输入、期间、单位、口径落库 |
| 4 | 相关性不等于因果 | 必须给出替代解释；因果措辞需证据等级支持 |
| 5 | 双时间戳 | `observed_at`（数据对应时间）与 `published_at`（可获得时间）必须都存 |
| 6 | 理论稳定、事实易变 | 教材知识带版次/页码；事实带 as-of；不混在同一无时间索引 |
| 7 | 课程有前置 | 未解锁概念不进入日报主线 |
| 8 | 质量不达标不发布 | 五道门禁；硬否决项不得被总分抵消 |

## 2. 知识体系（Knowledge Foundation）

### 2.1 双分类：理论 × 现实

```
理论（学科）           现实（领域）
Economics              Technology
Accounting             Energy
Corporate Finance      Banking
Investments            Healthcare
Valuation              Manufacturing
Strategy               Consumer
Industrial Organization
Capital Markets
International Economics
Business History
```

两者通过 **机制层（Mechanism）** 连接：资本配置、供需、定价权、竞争优势、货币传导、风险定价。
再往下是 **证据层（Evidence）**：新闻、财报、行情、宏观、政策、历史案例。

示例链路：半导体资本开支 → 折旧 → 自由现金流 → 估值 → 利率/折现率 → 产业供需 → 利润率。

### 2.2 十大学科模块

| 模块 | 核心内容 | 现实问题 |
| --- | --- | --- |
| 经济学 | 微观、宏观、货币、财政、贸易 | 为何增长或衰退 |
| 会计学 | 三表、准则、收入与现金流质量 | 到底赚了多少钱 |
| 公司金融 | WACC、ROIC、资本结构、资本配置 | 资本如何使用 |
| 投资学 | 风险、收益、组合、资产定价 | 资产价格为何变化 |
| 估值学 | DCF、倍数、隐含预期 | 价格隐含了什么 |
| 产业经济学 | 供需、市场结构、竞争 | 利润率为何有高有低 |
| 商业战略 | 护城河、定价权、网络效应 | 优势如何建立与丧失 |
| 金融市场 | 流动性、微观结构、衍生品 | 价格如何形成 |
| 国际经济与地缘 | 汇率、贸易、制裁、资本流动 | 国际事件如何传导 |
| 商业史 | 危机、周期、企业兴衰 | 今天是否有历史参照 |

每个概念必须包含：定义、直觉、经济机制、会计处理（如适用）、公式、假设、边界、案例、前置、相关、教材出处、现实关联、教学目标、练习题、掌握状态、版本。

### 2.3 Concept Schema

```json
{
  "concept_id": "CF-001",
  "name": "Capital Expenditure",
  "name_zh": "资本开支",
  "domain": "corporate-finance",
  "definition": "",
  "intuition": "",
  "economic_mechanism": "",
  "accounting_treatment": "",
  "formulas": [{ "name": "Free Cash Flow", "expression": "OCF - CapEx", "variables": {} }],
  "assumptions": [],
  "limitations": [],
  "prerequisites": ["CF-000", "AC-003"],
  "related_concepts": ["ROIC", "Depreciation", "WACC"],
  "real_world_cases": ["CASE-NVDA-AI-CAPEX"],
  "textbook_references": [{ "book_id": "", "chapter": 0, "page": 0, "quote": "" }],
  "news_references": [],
  "learning_objectives": [],
  "assessment_questions": [],
  "mastery_status": "not_started",
  "version": 1
}
```

> 当前实现：`curriculum_concepts` 已有中英文名、模块、前置、术语、误区、公式、别名；缺少 `theory/formula` 独立对象、`news_references`、`mastery` 四态。迁移见 §10。

### 2.4 教材处理流水线（禁止“整本 PDF 丢进向量库”）

| 阶段 | 产出 | 质检 |
| --- | --- | --- |
| 1 Document Registry | 书名、作者、版次、学科、许可、出版时间、文件哈希 | 版次/重复检测 |
| 2 Structural Parsing | 目录树、章节、页码、段落、公式、表格、图注、脚注 | 抽 20 页核对 |
| 3 Knowledge Extraction | 概念、定义、理论、公式、假设、案例、前置 | 概念覆盖率 |
| 4 Normalization | 术语统一、跨书对照、关系建立 | 同义词/重复合并 |
| 5 Curriculum Construction | 依赖顺序、教学目标、练习 | 前置无环、可解锁 |
| 6 Human Review | 页码核对、推导检查、入库 | 抽样 10 条页码准确 |

保存要求：原文（本地/合法链接）、章节树、页码/段落锚点、公式（LaTeX + 页码）、表格（结构化 + 原页）、图（原图 + 图注）、概念/理论对象、关联、教学材料。

**稳定的理论**（教材）与**易变的事实**（公司数据/价格）必须分表、分索引、分时间语义。

### 2.5 知识依赖图

现实问题 → 机制 → 理论 → 模型 → 应用。

示例：*美联储降息为何影响科技股*
`货币政策 → 无风险利率 → 折现率 → 风险溢价 → DCF → 成长股估值`，并注明“还需盈利预期、风险偏好、流动性”。

系统应能据此自动生成学习路径，而不是每次临时编解释。

## 3. 现实信息与商业推理（Reasoning Engine）

### 3.1 统一数据层

| 类别 | 对象 | 必存属性 |
| --- | --- | --- |
| 新闻 | Article / Event | 来源、发布/抓取时间、事实、报道关系 |
| 股票 | Instrument / OHLCV | 价格、成交量、复权、时区 |
| 财报 | Filing / FinancialFact | 财年季度、币种、单位、会计口径、accession |
| 宏观 | MacroSeries | 指标、频率、发布日期、修订版本 |
| 企业 | Company | 分部、客户、供应链、竞争者 |
| 教材 | Book / Chapter / Passage | 版次、页码、段落 |
| 研究 | Thesis / Evidence | 判断、支持/反证、更新时间 |

**双时间戳**：`observed_at` 与 `published_at`。任何历史分析只能使用当时已发布的数据，防止前视偏差。

### 3.2 八步事件分析

```
1 Fact → 2 Context → 3 Entity → 4 Market → 5 Mechanism
→ 6 Theory → 7 Counterview → 8 Education
```

每步必须产出可检查字段：事实列表、时间线、实体关系、市场观察、机制链、理论映射、反方解释、教学目标。

### 3.3 传导模型

以 AI 基础设施为例：

```
AI 需求 → 云厂商 CapEx → GPU/HBM/电力/数据中心需求
→ 供应商收入/成本/产能/利润率 → 资本回报/FCF/竞争格局
→ 市场重估未来现金流与估值
```

每一步都要有证据；不能从“CapEx 增加”直接跳到“供应商利润增长”。

### 3.4 市场语境（Market Context Engine）

- 事件前市场已预期什么？
- 事件后价格、成交量、波动率如何？
- 相对行业/市场基准的超额收益：`R_abnormal = R_stock − R_benchmark`
- 同业是否同步？利率、美元、VIX 是否变化？是否有同期其他事件？

结论只能是研究线索；若无证据，禁止写成因果。

## 4. 教学系统（Curriculum）

### 4.1 五级

L1 Foundation（读懂新闻与数字）→ L2 Analytical Literacy（看懂经营与财报）→ L3 Financial Intelligence（估值/风险/传导）→ L4 Business Strategy（壁垒/周期）→ L5 Independent Research（假设/证据/反方）。

### 4.2 每节课十段

问题导入 → 直觉 → 理论 → 图表 → 公式计算 → 真实案例 → **反例与边界** → 理解检查 → 知识关联 → 现实应用。

### 4.3 新闻与教材双向触发

新闻 → 识别行业/概念 → 教材章节 → 历史对比 → 案例课；
学习概念 → 找到近期新闻/财报 → 应用练习。

### 4.4 学习状态

`已接触 / 已理解 / 已应用 / 已掌握`，配套：前置完成、练习结果、应用案例、复习时间。

每周复盘回答：哪些概念反复出现但未掌握？哪些学过未应用？哪些判断缺理论支撑？哪些概念间缺连接？

## 5. 内容生产（Editorial Intelligence）

### 5.1 六阶段

```
Collection → Research Dossier → Knowledge Retrieval
→ Business Reasoning → Editorial & Education → Quality Gate & Publication
```

### 5.2 角色（先做成独立任务，不急于多 Agent）

News Researcher、Macro Analyst、Equity Analyst、Financial Analyst、Industry Analyst、Knowledge Tutor、Skeptical Reviewer、Managing Editor。

### 5.3 日报结构（不强行填满）

01 The Lead（8–15 分钟）· 02 The World in Focus（3–5 条）· 03 Market Context · 04 Company & Capital · 05 The Economic Idea · 06 History Repeats? · 07 What to Watch · 08 Further Reading。

### 5.4 五道质量门

| 门 | 检查 | 失败处理 |
| --- | --- | --- |
| Evidence | 事实、来源、引用 | 阻止发布 |
| Calculation | 公式、数字、单位、期间 | 重算 |
| Reasoning | 因果、逻辑、反方 | 退回分析 |
| Editorial | 结构、语言、阅读体验 | 重编辑 |
| Education | 是否真正传递知识 | 补解释或放弃 |

**AI 自评高分不等同于质量。**

### 5.5 黄金测试集与评分

固定真实事件：加息/降息、互联网泡沫、2008、Nvidia 财报与 CapEx、银行净息差、油价冲击、并购、贸易政策、库存周期、AI 投资。

评分权重：事实与来源 25%、商业机制 20%、逻辑因果 20%、专业知识 15%、写作 10%、教育价值 10%。
硬否决：虚假引用、关键数字错误、严重因果误判——不得用总分抵消。

**先做出 20 篇人工认可的优秀文章，再谈每天自动生产。**

## 6. Prompt Registry

五层：Global → Domain → Task → Context → Output Schema。

| ID | 角色 | 文件 |
| --- | --- | --- |
| `global.research@1` | 全局研究准则 | prompts/v1/global.md |
| `news.research@1` | 新闻事件研究 | prompts/v1/news-research.md |
| `market.analysis@1` | 市场/K 线分析 | prompts/v1/market-analysis.md |
| `equity.fundamental@1` | 财报与公司研究 | prompts/v1/fundamental-analysis.md |
| `knowledge.tutor@1` | 商业知识教学 | prompts/v1/knowledge-tutor.md |
| `editorial.managing@1` | 财经编辑 | prompts/v1/managing-editor.md |
| `review.redteam@1` | 反方与质量审查 | prompts/v1/red-team.md |

规则：Prompt 版本化；输出必须符合 schema；不允许任务 Prompt 绕过 Global 约束；变更 Prompt 必须跑黄金集。

## 7. 架构与数据对象

```
UX: Today · Daily · Academy · Research · Library
Editorial & Learning Engine
Business Reasoning Engine
Knowledge Retrieval (Concept/Theory/Case)
Market Analysis (Price/Event/Context)
Financial Engine (Statements/Valuation)
Unified Knowledge & Evidence Graph
Data & Document Platform
```

新增对象：Book、Chapter、Concept、Theory、Formula、Prerequisite、KnowledgeRelation、Lesson、LearningRecord、CaseStudy、EventConceptLink、ResearchPacket、Evidence、Analysis、EditorialArticle、PromptVersion、EvaluationResult。

**ResearchPacket 是发布前唯一允许的数据源**：

```json
{
  "event_id": "",
  "entities": [],
  "facts": [],
  "market_observations": [],
  "financial_calculations": [],
  "mechanisms": [],
  "concept_links": [],
  "supporting_evidence": [],
  "contradicting_evidence": [],
  "alternative_hypotheses": [],
  "unknowns": [],
  "sources": []
}
```

文章只能使用通过校验的 ResearchPacket；更换模型不影响知识资产。

## 8. Domain Packs

```
knowledge/{ontology,concepts,theories,formulas,textbooks,curricula,cases}
domain-packs/{macroeconomics,equity-markets,banking,technology,semiconductors,energy,healthcare,consumer,geopolitics}
intelligence/{reasoning,market-analysis,financial-analysis,editorial,learning}
prompts/{global,domains,tasks,schemas}
evaluations/{factuality,financial,reasoning,writing,education}
```

每个 Pack：权威来源、术语、实体、核心指标、模型、领域 Prompt、评测样本、更新周期（如银行净息差、半导体产能/良率/库存）。

## 9. 路线图

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| 1 知识底座 | 十学科目录、Concept Schema、图谱、首批教材、PDF 流水线、Prompt Registry、学习记录 | 100–150 个审核概念；页码可核 |
| 2 现实关联 | 新闻/公司/行业识别、事件聚类、历史财报行情、事件时间线、Market Context | 同一事件多源可追溯 |
| 3 商业分析 | ResearchPacket、宏观/公司/财务/市场分析、反方、证据验证 | 数字可复算、反方可查 |
| 4 智能日报 | 编辑精选、专题、深度文章、质量检查、定时推送、日/周刊 | 20 篇人工认可样稿 |
| 5 系统教学 | 课程、教材章节、新闻案例、K 线、财报、苏格拉底问答、掌握度 | 用户可独立分析新案例 |

**第一条纵向切片**：Nvidia AI 基础设施（CapEx/折旧/FCF/ROIC/估值/产业链），再用 JPMorgan 银行净息差验证，防止只懂半导体。

## 10. 当前实现与目标差距（诚实版）

| 能力 | 现状 | 差距 |
| --- | --- | --- |
| 教材 | 25 本、8,383 页、53,246 段、页码索引 | 缺公式/表格结构化、概念抽取仍靠别名检索 |
| 概念 | 77 个、前置 54 条、英文别名、覆盖矩阵 | 缺 Theory/Formula 独立对象、四态掌握、新闻关联 |
| 推理 | 新闻分析 + 证据校验 + 质量评分 | 缺 ResearchPacket、双时间戳、事件八步结构化输出 |
| 课程 | syllabus、3/7/30 复习、已学/掌握 | 缺 L1–L5 课程包、练习题与判分 |
| 日报 | 早报/收盘/周报、版式、内嵌图 | 缺 20 篇黄金样稿与人工评审 |
| Prompt | 内嵌在代码中 | 未落成 registry 文件与版本表 |
| 评测 | 60 项测试 + 7 条简报黄金集 | 缺真实事件黄金集与硬否决评测 |

## 11. 规范文件套件（后续拆分）

1. Product Strategy & Experience — `WEALTHOS-2.0.md`
2. Knowledge Architecture — 本文件 §2
3. Curriculum & Learning — 本文件 §4 + `AUDIENCE-CURRICULUM.md`
4. Data & Evidence — 本文件 §3.1
5. Business Reasoning — 本文件 §3
6. Editorial Intelligence — 本文件 §5
7. Prompt & Agent Registry — 本文件 §6 + `prompts/`
8. Evaluation & QA — 本文件 §5.5
9. Personal Knowledge — 本文件 §4.4
10. Engineering & Deployment — `ARCHITECTURE-V2.md`

## 12. 本规范的验收

- [ ] 任一概念能给出：定义/机制/公式/假设/边界/教材页/案例/前置/练习。
- [ ] 任一分析能给出：事实/计算/推断/预测分类，来源与替代解释。
- [ ] 任一数字能复算：公式、输入、期间、单位、来源。
- [ ] 任一课程有前置、目标、案例、反例、练习。
- [ ] 任一 Prompt 有版本、schema、黄金集结果。
- [ ] 发布门禁可解释：为什么发、为什么拒。
