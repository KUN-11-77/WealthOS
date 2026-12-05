# Windows 构建（未验证）

> 本机是 macOS，Windows 包无法在此验证。以下脚本是真实可执行的打包逻辑，需在 Windows 上跑通后才能在验收里声称“Windows 可用”。

## 构建

```powershell
$env:NODE_EXE = "C:\Program Files\nodejs\node.exe"   # Node >= 22
.\scripts\bundle-windows.ps1 -Version 2.30.0
```

产出 `dist\windows\WealthOS\` 与 `dist\windows\WealthOS-2.30.0-win.zip`。

## 结构

```
WealthOS\
  node.exe
  WealthOS.bat
  app\
    core\src\        Node 核心
    frontend\dist\   前端静态资源
    migrations\      SQLite 迁移
    seeds\           概念/教材种子
```

## 启动行为

`WealthOS.bat` 设置 `WEALTHOS_DATA_DIR=%LOCALAPPDATA%\WealthOS\data`，在后台启动内置 Node 服务，然后打开 `http://127.0.0.1:8765/`。

## 验收前必须补

1. 在真实 Windows 10/11 上构建并启动，确认端口、数据目录、中文显示
2. 检查 Windows Defender/SmartScreen 行为
3. 如需原生窗口，改用 Tauri 的 Windows target 重打包（当前为浏览器启动器）
4. 补 CI（GitHub Actions windows-latest）跑 `node --test`
