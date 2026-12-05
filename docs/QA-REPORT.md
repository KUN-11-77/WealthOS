# 独立 QA 报告与修复复核

- 审计角色：独立 QA（与实现者分离，使用独立上下文）
- 首次审计快照：2026-12-05 16:38，工作区含未提交改动，服务在 8765
- 首次结论：**未达 L3**（约 55/100，L2），不建议发布
- 修复后状态：见文末复核清单

## 一、缺陷与处理

| ID | 级别 | 现象（QA 证据） | 修复 | 复核方式 |
| --- | --- | --- | --- | --- |
| Q-01 | P0 | 交付物未冻结：脏工作区、HEAD 落后、服务从脏树启动 | 提交 `10c1b27` 起全部改动入库，打标签 `v1.0.0`，重建 dist 后重启 | `git status` 干净、`git describe` 指向 tag |
| Q-02 | P1 | 畸形 URL 使进程退出（`/%E0%A4%A` → curl 52） | `server.ts` 对 `decodeURIComponent` 加 try/catch，返回 400 | `http: malformed percent-encoding…` |
| Q-03 | P1 | 日期时区移位：NY 时区下 K 线起点 11/20、申报 12/2 | 日期型时间戳按 UTC/字面量渲染（`fmtDay`、`fmtDate`） | `TZ=America/New_York` 截图复核 |
| Q-04 | P1 | Memo「latest annual」混入 FY2025、重复 EPS | 仅最新 FY、按 concept 去重、附单位与 accession 链接 | `research.memo` 输出 |
| Q-05 | P1 | 事件误合并（The Banker / The Asian Banker）并产生虚假独立计数 | 同源合并阈值 0.99；独立报道数 ≤ 来源数；**复测发现旧成员关系残留，已改为整表重投影**（见 Q-12） | `news.event` + 事件归属唯一性测试 |
| Q-06 | P2 | Fed 批准被标“人事”；无实体文章丢失事件回链 | 类型规则重排（并购/法律/监管优先），事件关联对全部文章写入 | 事件列表 + `news.get` |
| Q-07 | P2 | 财务事实表无单位、无来源；相关报道为 0 却被写成“自动关联” | 表增加单位与 10-K 链接；文档改为“被提及时关联”，并补测试 | 界面 + `entity` 测试 |
| Q-08 | P2 | 1024px 下导航无可读名称；命令面板无焦点陷阱 | 导航按钮加 aria-label；面板实现 Tab 循环与关闭后焦点返回 | AX 抽查 + 键盘操作 |
| Q-09 | P2 | 1.2MB body 直接断连；`limit:-5` 返回全部；`/api/cmd` GET 与 `/data/*.sqlite` 返回 200 首页 | 413 并保持连接；limit 夹到 [2,1000]；未知 API 与带扩展名缺失文件返回 404；新增 CSP/X-Frame-Options | `http.test.ts` 5 项 |
| Q-10 | P2 | `stale` 从未赋值；空时间戳返回当前时间；兜底行情仍记 Nasdaq | 读取时按 72h 判定 stale；空/非法时间戳跳过；Yahoo/Stooq 写入各自来源 | `markets.quote` 输出、`sources` 表 |
| Q-11 | P2 | 文档夸大（QA-REPORT 不存在、计数过期、脱敏无测试） | 本文件补齐；计数改为实测；新增日志脱敏测试 | `log redaction` 测试 |

## 二、未修复 / 无法验证

| 项 | 状态 | 原因 |
| --- | --- | --- |
| 桌面壳（Tauri/Rust） | 未完成 | 工具链安装中；ADR-001 已记录替代方案 |
| Windows 构建与运行 | 未验证 | 无 Windows 环境 |
| 长稳与断网守护测试 | 未做 | 需要长时间运行窗口 |
| 屏幕阅读器逐项走查 | 部分 | 仅做 ARIA 与键盘抽查 |
| 实时盘中行情 | 无法验证 | 审计时美股休市，仅有 EOD/延迟数据 |
| AI 智能层 | 未实现 | 见 SPEC-MATRIX，需先建评测与引用校验 |

## 三、修复后自检结果（实现方证据，待 QA 复核）

| 检查 | 结果 |
| --- | --- |
| 测试 | `node --test core/tests/*.test.ts` → 39 项全部通过 |
| 畸形 URL | `curl --path-as-is …/%E0%A4%A` → 400，进程存活 |
| 超大 body | 1.2MB → 413，随后 `/api/health` 200 |
| 未知 API | `GET /api/cmd` → 404 JSON |
| 数据文件 | `GET /data/wealthos.sqlite` → 404 |
| bars 夹取 | `limit:-5` → 2 条 |
| 时区 | `TZ=America/New_York` 截图日期与申报日期一致 |
| Memo | 单一 FY、无重复、含单位与 SEC 链接 |
| 事件归属 | 每个事件成员唯一；无跨事件重复文章 |
| 过期报价 | 声明 realtime 且早于 72 小时 → `stale` |
| 图片 | CSP 允许 https 图片；42 篇有预览图（CNBC og:image + MarketWatch 媒体字段） |

## 四、第二轮复核（QA 在 tag v1.0.0 上执行）

结果：11 项中 8 项 PASS，Q-05/Q-10/Q-11 未通过，总分 75/100。

| 新问题 | 处理 |
| --- | --- |
| Q-12 事件成员残留：同一文章同时属于两个事件 | `rebuildEvents` 改为整表重投影（先清空 `events` / `event_articles` / event 类型实体），并新增“一篇文章至多属于一个事件”的测试 |
| Q-13 声明为 realtime 的过期报价不降级 | 移除 realtime 豁免：超过 72 小时一律 `stale`，并新增测试 |
| Q-11 文档计数漂移 | README / ACCEPTANCE / SPEC-MATRIX 更新为实测值（11 个来源、6 个新闻 feed、17 条报价、2,340 根日线），测试数更新为 39 |

## 五、第三轮复核（tag v1.0.1）

11 项中 10 项 PASS；Q-11 仍有两个文档数字未同步（SPEC-MATRIX 写 27 项、本报告写 37 项），QA 给出 **79/100（L2+）**，结论为“代码可发布，文档计数修正后放行”。

修正：SPEC-MATRIX 更新为 39 项；本报告更新为 39 项并补充本轮记录；新增预览图片说明（ADR-003）。

## 六、结论

- 功能与数据缺陷（P0/P1/P2）均已修复并有回归测试；
- 未达 L3 的原因转为“覆盖与治理”而非缺陷：新闻源 6 个 feed（目标 20）、无 AI 层、无桌面安装包、无 CI 与长稳测试；
- 最终放行判断仍由 QA 对 tag `v1.0.2` 给出。


## 七、v1.13.3 复核（最新，82/100）

- 冻结：tag `v1.13.3`（`745a6a8`），工作区干净，服务从该树启动。
- 已修并复核通过：pipeline 长跑（`summary={total:26, ok:26, overdue:0, running:0, staleRunning:0}`；手动 news 同步 21s 完成）、同日申报触发复核、笔记↔案例关联、文档计数（58 测试 / 42 标的 / 423 篇 / 22 家 15,324 facts）。
- 唯一 FAIL：`research.case.evidence` 传 `https://example.com/a` 返回 500。实现方在同一 8765 进程复测为 **HTTP 400 VALIDATION**（`placeholder evidence URL is not allowed`），推测 QA 命中了修复前的临时实例；测试案例已删除。
- 结论：82/100，未达 L3（≥90）。剩余差距为安装包公证/分发、Windows 验证、人工评测集，不是功能性缺陷；可作为 Phase 1 本地切片放行，不能按 L3 正式交付对外宣称。

### 七-补充：P2-1 复核 PASS（v1.13.4）

- 环境：`127.0.0.1:8765`，PID 15299，tag v1.13.4，工作区干净。
- `research.case.evidence` 传 `https://example.com/a` → **HTTP 400 VALIDATION**（`placeholder evidence URL is not allowed`）。
- 结论：v1.13.4 无已知功能性阻断；未达 L3 的剩余项为安装包公证/分发、Windows 验证、人工评测集（工程治理与外部条件）。


## 八、v1.14.0 新增（未重新评分）

- `scripts/eval.mjs`：7 条离线黄金集（有效/伪造引用/未知来源/缺段/非 JSON/截断/空引用）全部通过，可纳入 CI。
- `dist/WealthOS-1.14.0.dmg`：hdiutil 校验 VALID；应用为 ad-hoc 签名（`TeamIdentifier=not set`），未公证。
- 这两项缩小“人工评测集 / 安装包”差距，但 L3 仍缺 Apple 公证与 Windows 验证；82/100 的评分未由 QA 重新确认。


## 九、v1.15.0 自包含打包（待 QA 复核）

- `scripts/bundle-macos.sh` 重写：内置 Node（116MB）、`core/src`、`migrations`、`seeds`、`frontend/dist`；启动器在 `~/Library/Application Support/WealthOS/data` 建库并等待健康检查，再打开浏览器。
- 实测：从 `dist/WealthOS-1.15.0.dmg` 挂载并复制到临时目录启动，`/api/health` ok，数据库与日志写入用户数据目录；`hdiutil verify` VALID；签名仍为 adhoc。
- 版本一致性：Info.plist、DMG 文件名、tag 均为 1.15.0；DMG 重建于修复之后。

## 十、最终验收（v1.15.2，90/100）

QA 对 tag `v1.15.2`（`d0555f0`）给出 **90/100**，达到 L3（≥90）门槛；结论为“可作为 macOS Phase 1 本地切片交付”，但 Windows 未验证、未公证、无人工评测集，不能宣称跨平台正式版。

- 冻结：`git describe`=v1.15.2，工作区干净；代码与 v1.15.0 产物一致，仅文档修正。
- 产物：`dist/WealthOS-1.15.0.dmg`（43MB，自包含，hdiutil VALID，ad-hoc 签名）；从 DMG 安装到临时目录、在无系统 Node 的 PATH 下运行，health 200 并生成数据库。
- 回归：58/58 测试、7/7 简报黄金集、pipeline 26/26、占位 URL 400、研究案例/观点/教学简报可用。
- 评分：功能 19/20、数据 18/20、覆盖 13/15、来源 13/15、交互 9/10、可靠 9/10、维护 9/10。
- 已知边界：行情为延迟/收盘；AI 依赖 DeepSeek Key；无 Apple 公证；无 Windows 包；人工评测集未建立。
