# WealthOS Prompt Registry

五层结构：**Global → Domain → Task → Context → Output Schema**。

- 所有任务 Prompt 必须继承 `global` 的事实纪律。
- 输出必须是 JSON 或严格 Markdown schema；未通过校验的输出不得进入发布流程。
- 版本目录：`v1/`；每次修改新增版本并跑黄金测试集，禁止原地覆盖已发布版本。
- `registry.json` 是唯一索引；代码通过 ID 引用 Prompt，不直接内嵌文本。

| ID | 角色 | 输出 |
| --- | --- | --- |
| `global.research@1` | 全局研究准则 | 约束文本 |
| `news.research@1` | 新闻事件研究 | `ResearchPacket.news` |
| `market.analysis@1` | 市场/K 线分析 | `MarketObservation` |
| `equity.fundamental@1` | 财报与公司研究 | `FundamentalReview` |
| `knowledge.tutor@1` | 商业知识教学 | `Lesson` |
| `editorial.managing@1` | 财经编辑 | `EditorialArticle` |
| `review.redteam@1` | 反方与发布审查 | `ReviewVerdict` |
