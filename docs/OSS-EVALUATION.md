# 开源项目实地评估（2026-12-05，macOS 26.6 arm64）

评估目的：决定 WealthOS 的 Market / 数据层 / 研究引擎应**直接使用、作为服务集成、抽取组件，还是只借鉴设计**。

## 评估方法

1. 通过 GitHub API 读取仓库元数据（星数、语言、许可证、体积）。
2. 浅克隆可获取的仓库（GitHub HTTPS 在本网络被阻断，改用 SSH；超大仓库部分克隆）。
3. 在本机尝试构建/运行（Node 24、Python 3.12、无 Qt、无 CMake、无 Homebrew）。
4. 记录真实的阻塞点，而不是只看 README。

## 结果总览

| 项目 | 星数 | 语言 | 许可 | 本机可构建 | 结论 |
| --- | ---: | --- | --- | --- | --- |
| Fincept Terminal | 34.5k | C++20 / Qt6 / Python 3.11+ | AGPL-3.0 | **否**（缺 Qt 6.8.3、CMake、Homebrew；仓库 833 MB） | 作为独立专业终端参考；不嵌入 |
| OpenTerminal | 2.5k | TypeScript / Next.js / Express | MIT | **是**（服务端已构建并运行） | 抽取 Provider Registry / 健康度 / 缓存模式；数据源不整体照搬 |
| OpenBB Platform | 76k | Python ≥3.10 | Apache-2.0 | **未构建**（依赖体积大，且需要 Provider Key） | 作为可选数据 sidecar；不把 Python 运行时打进桌面壳 |
| TradingAgents | 125k | TypeScript / Node ≥22 | Apache-2.0 | **未构建**（数据工具依赖 Tauric API Key） | 借鉴研究编排；作为可选研究引擎，需评测门禁 |
| Lightweight Charts | — | TypeScript | Apache-2.0 | **已采用** | 图表层 |

## 逐项证据

### Fincept Terminal

- 仓库元数据：`Fincept-Corporation/FinceptTerminal`，C++，AGPL-3.0，34,527 stars，仓库体积 833,449 KB。
- README：C++20 + Qt6 + Python 3.11+；开源版 AGPL-3.0，企业版为付费闭源（$15–45/用户/月）。
- `setup.sh` 固定要求：Qt 6.8.3、CMake ≥3.27、GCC ≥12.3 / Clang ≥15.0、Python ≥3.11。
- 本机检查：`cmake`、`qmake`、`brew` 均不存在；仓库克隆在 833 MB 下超时。
- 结论：**不嵌入**。AGPL 会对分发方式产生传染性约束，Qt 原生 UI 也无法复用；如果用户需要，作为独立应用安装使用，WealthOS 通过链接而非代码耦合。

### OpenTerminal

- 元数据：`ErTasselli/OpenTerminal`，TypeScript，MIT，2,524 stars，3.5 MB。
- 技术栈：Next.js + Express + TypeScript + SQLite（better-sqlite3）+ Lightweight Charts + D3 + react-grid-layout。
- 数据源：Yahoo、Stooq、Nasdaq、TradingView（非官方接口）、Binance、CoinGecko、FINRA、FRED、ECB、SEC EDGAR、Yahoo RSS；带 Provider Registry、fallback、缓存、限流与健康统计，并有单元测试。
- 本机实测：
  - `pnpm install` 成功；`tsc` 构建服务端成功。
  - 直接 `node dist/index.js` 因 better-sqlite3 原生模块签名被沙箱拒绝（`different Team IDs`），对 `.node` 做 ad-hoc 重签后可运行——这本身是桌面分发的注意点。
  - `GET /api/quotes?symbols=AAPL` → 200，返回 345.69/-0.33%，与 Nasdaq 一致；`/api/history/AAPL?range=1M` → 200。
  - `GET /api/heatmap` → **502**（所有 Provider 暂时不可用）；`/api/sectors` → `[]`。
- 结论：**组件与工程模式可复用**（Provider Registry、fallback、健康度、缓存、图表封装、treemap 思路）；**数据层不整体照搬**（非官方接口、条款风险、在本网络下热力图不可用）。

### OpenBB Platform

- 元数据：仓库已迁移到 `openbq-org/OpenBB`，Python，76,069 stars；LICENSE 明确为 Apache-2.0（全文核对）。
- `openbb_platform/pyproject.toml`：`openbb` 5.0.0，requires-python ≥3.10,<4；依赖含 openbb-core、sec、fred、nasdaq、bls、cboe、cftc、ecb、eia、imf、oecd、federal-reserve、finra、government-us 等；另有 platform-api 与 mcp-server。
- 本机：Python 3.12 可用，但安装整套依赖体积大；公共 Provider（SEC/FRED/Nasdaq 等）多数无需 Key，商业 Provider 需要各自 Key。
- 结论：**作为可选 sidecar**（`openbb-platform-api` REST）接入最合理；不把 Python 运行时打进桌面壳。接入前需验证其对 SEC/FRED 的字段与本项目模型的一致性。

### TradingAgents

- 元数据：`TauricResearch/TradingAgents`，TypeScript/Node ≥22，Apache-2.0，125,374 stars，11.6 MB。
- 结构：`src/agents`、`src/tools`（news / filings / statements / macro / correlation / risk / evidence）、`src/engine`、`src/headless/run.ts`、`src/skills` 规格；支持 DeepSeek 等模型（`@ai-sdk/deepseek`）。
- 关键限制：filings / statements / news 等数据工具依赖 **Tauric API Key**（`TAURIC_API_KEY`）；没有该 Key 时只能用自己的模型，但数据层不可用。它是交互式 CLI（TUI）为主，带 headless 入口。
- 结论：**研究编排参考 + 可选外部研究引擎**。若要集成，形态是“外部进程 + 结构化结果 + 我们自己的证据审计”，而不是把它的结论直接展示。其“技能 + 分工 + 引用”的设计与本项目“可解释研究”方向一致。

## 组合建议

```
Fincept        独立专业终端（可选安装，不耦合）
OpenTerminal   工程模式与组件参考（MIT）
OpenBB         可选数据 sidecar（Apache-2.0）
TradingAgents  可选研究引擎 sidecar（Apache-2.0，Tauric Key）
Lightweight Charts  图表层（已采用，Apache-2.0）
        │
        ▼
WealthOS = 信息关联 + 研究流程 + 证据审计 + 知识/观点生命周期
```

## 不能直接照搬的原因（按风险排序）

1. **数据授权**：OpenTerminal 明确提示其部分接口为非官方/逆向使用；这不能作为可交付的数据基础。
2. **许可证传染**：Fincept 的 AGPL 与闭源分发不兼容；只可独立进程/独立应用使用。
3. **运行时膨胀**：OpenBB 是 Python 生态；桌面壳内置会让安装包与密钥管理复杂化。
4. **商业依赖**：TradingAgents 的数据能力绑定 Tauric API；不是完全自托管。
5. **可解释性**：多 Agent 生成的内容仍需引用校验与证据审计，不能直接当研究结论。

## 下一步（P0 验收）

- [ ] 用用户真实 Key 跑通 OpenBB sidecar 的 SEC/FRED/行情三个端点，记录延迟与字段。
- [ ] 用 Tauric 试用 Key 跑通 TradingAgents headless 一个问题，保存原始输出与引用，评估可审计性。
- [ ] 在 macOS 上安装 Fincept 发行版（非源码构建），记录其可用数据与限制。
- [ ] 决定 Market 页面是“自建 + Lightweight Charts”还是“OpenTerminal 组件级复用”，以本机可运行性与条款为准。
