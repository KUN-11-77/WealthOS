# 配置与运维

## 路径

| 用途 | 路径 |
| --- | --- |
| 源码 / 开发 | `~/Documents/deepseek-harness/default-workspace/wealthos` |
| 运行目录 | `~/Library/Application Support/WealthOS` |
| 数据库 | `<运行目录>/data/wealthos.sqlite` |
| 备份 | `<运行目录>/data/backups/` |
| 日志 | `<运行目录>/logs/service.log`、`launchd.out.log`、`launchd.err.log` |
| 密钥 | `<运行目录>/.secret.json`（600） |
| Obsidian Vault | `~/Documents/WealthOS`（`00 Inbox` / `01 Daily` / `02 Companies` / `03 Research` / `04 Sources`） |
| launchd | `~/Library/LaunchAgents/com.wealthos.terminal.plist` |
| 双击应用 | `~/Applications/WealthOS.app` |

开发模式（`WEALTHOS_DEV=1`）使用项目内 `data/`、`logs/`、`reports/` 与项目根 `.secret.json`，不污染运行目录。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8765` | 监听端口（仅 127.0.0.1） |
| `WEALTHOS_HOME` | `~/Library/Application Support/WealthOS` | 运行目录 |
| `WEALTHOS_VAULT` | `~/Documents/WealthOS` | Obsidian 输出目录 |
| `WEALTHOS_DEV` | 未设置 | `1` 时使用项目内数据目录 |
| `WEALTHOS_NO_VAULT` | 未设置 | `1` 时不写 Obsidian |
| `DEEPSEEK_API_KEY` | — | 优先读 `.secret.json`，其次读该变量 |

## 设置项（`settings` 表 / 设置页）

| Key | 默认 | 说明 |
| --- | --- | --- |
| `theme` | `system` | `system` / `light` / `dark` |
| `news_interval_min` | `10` | 10–1440 |
| `quote_interval_min` | `10` | 10–1440 |
| `auto_briefing` | `1` | 07:30 后自动生成日报 |
| `ai_base` | `https://api.deepseek.com` | OpenAI 兼容 endpoint |
| `ai_model` | `deepseek-chat` | `deepseek-chat` / `deepseek-reasoner` |
| `ai_timeout_s` | `90` | 10–300 |
| `ai_max_tokens` | `4096` | 256–16000 |

## 来源

启用（10）：Federal Reserve、European Central Bank、SEC Press Releases、BIS、CNBC Top News、NPR News、MIT Technology Review、Ars Technica、WIRED、The Verge。

暂停（4，带原因）：Financial Times（直连超时）、BBC Business（TCP 超时）、The Guardian Business（直连超时）、WSJ Markets（RSS 主要条目停留在 2025-01-27）。

在“设置 → 来源诊断”里可以逐项测试、启停；失败原因、最近成功时间、延迟会写回 `source_health` 与 `sources`。

## 常用命令

```sh
# 状态
launchctl print gui/$(id -u)/com.wealthos.terminal | head -20
curl -s http://127.0.0.1:8765/api/status

# 重启 / 停止 / 启动
launchctl kickstart -k gui/$(id -u)/com.wealthos.terminal
launchctl bootout gui/$(id -u) ~/Library/LaunchAgents/com.wealthos.terminal.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.wealthos.terminal.plist

# 备份与恢复
./scripts/backup.sh
sqlite3 data/wealthos.sqlite ".restore 'data/backups/wealthos-YYYYMMDD-HHMMSS.sqlite'"

# 验收
./scripts/verify.sh
```

## 故障排查

**FRED 超时 / HTTP2 INTERNAL_ERROR。** FRED 对非 curl UA 会重置连接。宏观采集显式使用 curl 默认 UA 并强制 HTTP/1.1；如果仍失败，先在终端跑 `curl -s https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10 | head` 判断网络。

**Nasdaq 部分标的为空。** 公开接口会限流；采集器逐标的间隔 250ms，失败只影响该标的。等下一轮或点“刷新行情”。ETF 使用 `assetclass=etf`。

**SEC 403 / 结构变化。** SEC 要求带联系方式的 User-Agent（`config.mjs#SEC_UA`）。companyfacts 体积大（数 MB），超时设 90s；解析只取 `10-K` + `FY` 且期间约一年的记录。

**端口被占用。** 旧版 `com.personal.investmentlab` 会占用 8765：

```sh
launchctl bootout gui/$(id -u)/com.personal.investmentlab 2>/dev/null
lsof -nP -iTCP:8765 -sTCP:LISTEN
```

**服务启动即退出。** 看 `<运行目录>/logs/launchd.err.log`；常见原因是 Node 路径或数据库目录权限。`scripts/deploy.sh` 会重建 plist 并校验。

**AI 401 / 402 / 429。** 设置页“测试 DeepSeek”会返回具体原因；Key 只写在运行目录 `.secret.json`，部署时从项目根复制。

**首次打开 `.app` 被拦截。** 未签名应用需在“系统设置 → 隐私与安全性”允许；或直接访问 <http://127.0.0.1:8765/>。
