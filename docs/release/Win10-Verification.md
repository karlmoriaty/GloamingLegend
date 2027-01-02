# Win10 22H2 验证记录

## 目的

Windows 10 22H2 为 best-effort 支持。每次公开发布前，在一台真实 Win10 22H2
机器执行本表；通过项打勾并附日志/截图，失败项记录 issue 编号（不承诺修复）。

## 环境

| 项目 | 要求 | 实际 |
| --- | --- | --- |
| OS | Windows 10 22H2（build 19045） | 待填写 |
| WebView2 | Evergreen Runtime 最新稳定版 | 待填写 |
| .NET | 不要求安装（发布包为 self-contained AOT） | 待填写 |
| GPU | 集显或独显，驱动为厂商稳定版 | 待填写 |
| 屏幕 | 1920×1080，100% 缩放 | 待填写 |

## 检查表

| # | 检查项 | 命令/操作 | 结果 |
| --- | --- | --- | --- |
| 1 | CLI 启动 | `cli\gloaming.exe --version` → `gloaming 0.5.0` | 待执行 |
| 2 | 场景校验 | `cli\gloaming.exe validate samples\InteriorScene\interior.scene.json` | 待执行 |
| 3 | GLB 构建 | `cli\gloaming.exe build ... --output artifacts\interior.glb` | 待执行 |
| 4 | GLB 校验 | `node tools\validate-glb.mjs artifacts\interior.glb`（需 Node） | 待执行 |
| 5 | Viewer 打开 | 静态服务器打开 `viewer/index.html`，场景可加载 | 待执行 |
| 6 | 桌面工作台 | `desktop\GloamingLegend.Desktop.exe --scene samples\InteriorScene\interior.scene.cs --workbench-smoke --smoke-log artifacts\workbench-smoke.log` | 待执行 |
| 7 | 工作台保存全链路 | 在临时场景副本上 `--workbench-save-smoke --smoke-log artifacts\workbench-save-smoke.log`（改名 → 保存 → 撤销 → 重做） | 待执行 |
| 8 | 原生草稿 / Drift 检测 | 工作台工具栏点击“原生草稿”与“Drift 检测”，检查独立原生窗口与漂移报告 | 待执行 |
| 9 | 截图/渲染 | 截图非黑屏，UI 无 DPI 错位 | 待执行 |
| 10 | MCP 闭环 | `npm run test:mcp`（需 Node/dotnet） | 待执行 |

## 当前结果（2026-12-18）

本机为 **Windows 11**，未执行 Win10 22H2 验证。上表结果均为「待执行」，
不得在发布说明中声称 Win10 已验证；由作者在 22H2 机器执行后回填。

## 失败处理

- 记录：检查项、错误码/日志、WebView2 版本、GPU 驱动版本。
- 不在发布前 1 天做高风险修复；必要时降级为「不承诺支持」并在发布说明明示。
- 发布后 24h 观察崩溃与回退率（见 Checklist）。