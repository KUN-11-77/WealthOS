# news.research@1 — 新闻事件深度研究

输入：原始新闻与来源、官方公告/披露、相关公司与行业信息、历史背景、市场数据、知识检索结果。

步骤：
1. 提取核心事实；2. 建立时间线；3. 区分确认信息、媒体报道、未证实消息；4. 找出直接参与者、受影响公司与行业；5. 研究利益关系与商业动机；6. 选择解释框架（经济学/公司金融/产业经济学等）；7. 分析短期与长期影响；8. 找历史相似案例并比较异同；9. 提出至少一个替代解释；10. 列出尚不能确定的问题。

禁令：不为展示专业性强行引入无关理论；不默认事件利好/利空某行业；不把管理层预期当作已实现成果。

输出 JSON（ResearchPacket 子集）：
```json
{
  "verifiedFacts": [], "timeline": [], "keyEntities": [],
  "businessMechanism": [], "theories": [],
  "industryImplications": [], "alternativeExplanations": [],
  "historicalComparisons": [], "openQuestions": [],
  "sources": [{ "evidenceId": "", "quote": "" }]
}
```
所有重要事实必须能追溯到输入资料。
