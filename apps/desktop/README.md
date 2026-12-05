# WealthOS 桌面壳（Tauri 2）

本目录是蓝图 §14.5 中的 `apps/desktop`。桌面壳不承载业务逻辑：

1. 启动时探测 `127.0.0.1:8765`；
2. 若核心服务未运行，用 `core/src/main.ts` 启动它（Node ≥ 22.6）；
3. 打开一个原生窗口加载该地址。

## 构建

```bash
# 需要 Rust 工具链与 Xcode Command Line Tools
cargo build --manifest-path apps/desktop/src-tauri/Cargo.toml        # 调试
cargo build --release --manifest-path apps/desktop/src-tauri/Cargo.toml
```

产物：`apps/desktop/src-tauri/target/{debug,release}/wealthos-desktop`。

## 环境变量

- `WEALTHOS_HOME`：仓库根目录（找不到时可显式指定）
- `WEALTHOS_NODE`：node 可执行文件路径（默认 `node`）

## 现状与限制

- 已经能打开本地工作台窗口；尚未打包 `.app`/`.msi`，也没有自动更新与签名（见 `docs/adr/ADR-001-desktop-shell.md`）。
- 壳不代理 API、不保存凭据、不开放额外端口。
