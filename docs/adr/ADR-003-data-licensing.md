# ADR-003 — 数据授权、内容边界与“不造假”原则

- 状态：Accepted
- 日期：2026-12-05
- 相关蓝图章节：§7.4 内容版权、§12 Data Platform、§17 安全与合规、§24.3 风险

## 决策

1. **内容只保存检索所需的最小集**：标题、摘要、来源、发布时间、规范 URL、内容哈希。正文不抓取、不缓存、不展示，`license_status = 'link-only'`、`body_status = 'pointer'` 强制写入数据库。
2. **行情分级标注**：每条报价写入 `freshness`（realtime/delayed/eod/stale）与 `market_status`（pre/open/post/closed/unknown）。Nasdaq 公开接口返回 `isRealTime=false` 时写 `delayed` 且 `delay_minutes=15`；时间戳只有日期时只存 `YYYY-MM-DD`，不编造时钟时间。
3. **不做模拟数据**：空状态、同步失败、授权过期都显示真实原因，不以占位内容填充。AI 未接入前，界面不出现“AI 分析”按钮。
4. **Provider 注册表先行**：新增来源必须登记 `license_note`、刷新间隔与最近状态，测试与界面都能读到；未登记来源不进入同步循环。
5. **预览图只取声明字段**：仅对显式开启 `preview_fetch` 的媒体源（CNBC、MarketWatch）读取文章页的 `og:image` 元数据，保存 URL 而不复制图片；官方文件源（SEC/Fed/ECB/BIS）不抓取页面。页面请求失败或图片被防盗链时，界面回退到按主题生成的图形标记，不伪造新闻照片。
6. **凭据不落库**：AI Key / Provider Key 通过环境变量或系统钥匙串提供，日志经过正则脱敏（`sk-*`、`Bearer *`、`api_key=*`）。

## 理由

产品差异是“可核验的研究上下文”，不是内容转售。任何一次正文转载或伪造行情都会破坏信任，且带来法律风险。

## 后果

- 阅读体验依赖跳转原文，摘要可能在来源侧被截断。
- 事件聚类仅基于标题 token，可能漏掉语义相近但用词不同的报道；宁可漏，不可错并到同一事件。
- 需要为每个 Provider 维护许可矩阵；新增来源是显式的产品决策，而不是配置项。
