# 设计

## 方向

**Claude 的纸感与文学性 + Apple 的排版秩序。** 具体落到三条：

1. **纸，而不是玻璃。** 底色是暖纸 `#F7F5EF`，面板 `#FFFEFB`，没有大面积渐变、毛玻璃或发光阴影。唯一的模糊只出现在 macOS 风格的工具栏。
2. **衬线负责叙事，无衬线负责操作。** 页面标题、每日引言、报告正文、书单标题用 New York / 宋体；导航、表格、按钮、元信息用 San Francisco / 苹方。
3. **分隔线承担结构，卡片退后。** 今日页没有“卡片网格”：引言、行情、头条、简报、书单都由 1px 暖灰分隔线和留白组织。卡片只在需要独立边界的地方出现（公司页、设置、报告抽屉）。

终端的密度来自字号层级（9.5 / 10.5 / 11.5 / 13.5 / 21 / 32）和 tabular-nums，而不是塞满边框。

## Tokens

| Token | 浅色 | 深色 |
| --- | --- | --- |
| canvas | `#F7F5EF` | `#191816` |
| surface | `#FFFEFB` | `#211F1C` |
| surface-subtle | `#FAF8F2` | `#262420` |
| sidebar | `#F2EFE7` | `#1D1B18` |
| text-primary | `#1F1E1B` | `#ECE8DE` |
| text-secondary | `#5F5C54` | `#B6B0A3` |
| text-tertiary | `#8B867A` | `#8D877A` |
| border | `#E6E1D5` | `#35322C` |
| border-strong | `#D5CEBD` | `#47433A` |
| accent | `#B4552F`（陶土） | `#DD8A63` |
| positive | `#4A6B52` | `#8FB89A` |
| negative | `#A44B3C` | `#D98D80` |
| selection | `#EFE3D5` | `#3A2F26` |

陶土色只用于强调：当前导航的图标、链接悬停、切换后的图表线。主按钮是墨色（`#1F1E1B` 底 + 纸色文字），不用大块彩色 CTA。

## 字体

| 角色 | 字体栈 |
| --- | --- |
| UI | `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC"` |
| 标题 / 引言 / 正文 | `"New York", "Iowan Old Style", Georgia, "Songti SC"` |
| 代码 / 编号 | `ui-monospace, "SF Mono", Menlo` |

全部系统字体，无在线 CDN；中文正文使用宋体，数字统一 `tabular-nums lining-nums`。

## 布局

| 区域 | 规格 |
| --- | --- |
| 侧栏 | 232px，折叠 68px；`工作台` + 设置 + 本机状态 |
| 工具栏 | 54px，`color-mix` 半透明 + 12px 模糊，1px 下边线 |
| 内容区 | 最大 1200px，上 38px / 左右 44px / 下 96px |
| 今日首屏 | 引言 1.5fr + 行情 1fr，列间距 56px |
| 分主题 | 2 列，列间距 56px，行间距 40px |
| 断点 | 1220 / 860 |

侧栏保留 macOS 红黄绿灯，作为“这是一台 Mac 上的应用”的轻提示；导航选中态是浅色块 + 陶土图标，不使用蓝色高亮。

## 关键组件

**每日引言。** 没有卡片边框，只有 `每日引言` 的小字眉题、23px 宋体正文、作者与出处的小字。底部左侧一句“为什么值得记住”，右侧 `EN/中文`、前后翻页、`61 / 98` 计数与随机一条。每日引言从 98 条已核条目中按日期轮换；文库的引言库收录 1200 条（843 名言 + 357 著作节选），可按类型或主题筛选后带回今日。

**行情条。** 2×2 网格，用内部分隔线而不是外框；代码在上、价格 20px、涨跌 11px、来源时间 9.5px。ETF 会标注代理、宏观会标注 FRED 观测日。

**编辑头条。** 序号用衬线数字，标题 14px，元信息 10.5px；悬停只改变标题颜色，不做位移和阴影。

**研究简报。** 暖色纸面板（`surface-subtle`），无边框；顶部是生成时间与模型，底部是“AI 参与摘要，事实以来源为准”的边界提示。

**报告抽屉。** 720px，覆盖层用暖色半透明；标题 27px 宋体，正文 15px/1.85 宋体，最大 66ch；链接带下划线，悬停转陶土色。

**命令面板。** 620px，居中偏上，宋体输入框，分组小字眉题；选中项用 `selection` 暖色，不使用蓝色。

## 深色模式

暖黑而不是纯黑：`#191816` 画布、`#211F1C` 面板、`#ECE8DE` 文字；陶土提亮到 `#DD8A63`，保证对比度。跟随系统、浅色、深色三档，写入 `localStorage` 与 `settings.theme`。

## 可访问性

- 正文与次要文字在浅色底上 ≥ 4.5:1；accent 只用于非正文强调。
- 所有交互元素保留 `:focus-visible` 轮廓；开关使用 `role="switch"` + `aria-checked`。
- `prefers-reduced-motion` 下关闭动效。
- 图表、行情、头条都有文字标签，不依赖颜色单独传达涨跌（同时显示 `+/-`）。

## 截图

| 浅色今日 | 深色今日 |
| --- | --- |
| ![今日](../assets/screens/prod-today-final.png) | ![深色](../assets/screens/prod-dark-final.png) |

| 市场 | 公司 |
| --- | --- |
| ![市场](../assets/screens/prod-markets.png) | ![公司](../assets/screens/prod-companies.png) |

| 阅读矩阵 | 命令面板 |
| --- | --- |
| ![矩阵](../assets/screens/prod-matrix.png) | ![命令面板](../assets/screens/prod-palette-final.png) |

| 引言库 |
| --- |
| ![引言库](../assets/screens/prod-quotes.png) |
