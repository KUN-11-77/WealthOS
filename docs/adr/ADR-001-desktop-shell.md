# ADR-001 — 桌面壳与运行时基线

- 状态：Accepted（临时决策，含复查条件）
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
5. **桌面壳**：Phase 1 以“本地服务 + 浏览器窗口”交付；`apps/desktop` 暂不落地。

## 后果

- 正向：零原生扩展、零编译步骤，任何装有 Node ≥22.6 的机器可运行；命令层可整体迁往 Rust；测试无需网络与浏览器。
- 负向：没有独立窗口、系统托盘、自动更新、代码签名；`127.0.0.1` 服务对同机其他进程可见（用 Host 校验 + 仅本机监听缓解）。
- 迁移成本：`core/src/commands/` 是唯一入口，service/domain 不依赖 HTTP，可直接被 Tauri command 调用。

## 复查条件（任一触发即重评）

- 目标机器具备 Rust 工具链且允许签名构建；
- 需要系统级能力（全局快捷键、菜单栏、后台任务、自动更新）；
- 需要跨设备同步或团队空间（此时同步服务的数据模型也需 ADR）。
