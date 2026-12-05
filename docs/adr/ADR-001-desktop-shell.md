# ADR-001 — 桌面壳与运行时基线

- 状态：Accepted（已落地 Tauri 2 壳；打包与签名仍待完成）
- 日期：2026-12-05
- 相关蓝图章节：§14.3 技术选型、§14.5 工程目录、§20.2 Phase 1

## 背景

蓝图默认技术方向为 Tauri 2 + React + TypeScript + Rust + SQLite，同时注明“若既有 Electron 实现稳定，迁移必须经过 ADR 评估，不为追新技术而重写”。

本次重建的目标环境：macOS 26.6（arm64），Node 24.21（DSH 运行时内置），**没有 Rust/Cargo 工具链**；且运行时启用 hardened runtime + library validation，凡是从 npm 安装的未签名原生扩展（Rollup darwin-arm64）在 `dlopen` 阶段会被拒绝：

```
code signature ... not valid for use in process:
mapping process and mapped file (non-platform) have different Team IDs
```

因此 Tauri/Rust 与 Vite/Rollup 两条路径在 Phase 1 都不可行。

## 决策

1. **核心进程**：Node 24 + 内置 `node:sqlite`（含 FTS5），TS 直接运行（类型擦除，无构建）。
2. **命令层**：`POST /api/cmd { name, payload }`，错误模型固定为 `{ code, message, details }`，命令集合与 Tauri command 一一对应。
3. **前端**：React 19，esbuild 打包（不引入 Rollup），静态产物由核心进程托管。
4. **图表**：自绘 SVG 折线/面积图与迷你图，避免引入需要原生构建或供应商锁定的图表库。
5. **桌面壳**：`apps/desktop/src-tauri` 已落地 Tauri 2 壳：启动时探测 `127.0.0.1:8765`，未运行则以 `core/src/main.ts` 拉起核心服务，然后在原生窗口加载该地址。壳不代理 API、不保存凭据、不额外开端口。

## 当前实现

| 项 | 状态 |
| --- | --- |
| Rust 1.100.1 + Tauri 2.13 构建 | 通过（`cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml`） |
| 原生窗口加载本地工作台 | 通过（进程稳定运行，无错误输出） |
| 核心服务自动拉起 | 实现（`WEALTHOS_HOME` / `WEALTHOS_NODE` 可覆盖） |
| `.app` 打包 | 完成（`scripts/bundle-macos.sh`，ad-hoc 签名，约 4.2 MB） |
| `.dmg` / `.msi` 打包 | 未完成 |
| 公证（notarization）与自动更新 | 未完成（当前为 ad-hoc 签名，仅本机可运行） |
| Windows 构建 | 未验证 |

## 后果

- 正向：除浏览器外也可用原生窗口；核心逻辑仍是 Node/SQLite，命令层可整体迁往 Rust；测试无需网络与浏览器。
- 负向：安装包、签名与更新机制缺失；`127.0.0.1` 服务对同机其他进程可见（用 Host 校验 + 仅本机监听缓解）。
- 迁移成本：`core/src/commands/` 是唯一入口，service/domain 不依赖 HTTP，可直接被 Tauri command 调用。

## 复查条件（任一触发即重评）

- 目标机器具备 Rust 工具链且允许签名构建；
- 需要系统级能力（全局快捷键、菜单栏、后台任务、自动更新）；
- 需要跨设备同步或团队空间（此时同步服务的数据模型也需 ADR）。
