# M2-B WebView2 预览与热重载契约 v0.1

> 状态：**已确认并实施（2026-12-08，H01–H09）**
> 上游：PRD F5、ADR-3、ADR-5、M2 Roadmap
> 分支：`m2-b-webview-hot-reload`
> 估算：60h
> 环境实测：WPF 模板可用；WebView2 Runtime `158.0.4370.61` 已安装

## 1. 目标

在 M2-B 交付一个可运行的 Windows 预览窗口：

```text
scene.cs / scene.json
  → gloaming watch → preview.glb
  → WebView2 加载 @gloaminglegend/runtime
  → 场景可见更新，P50 < 2s
```

本切片不是 M3 编辑器。只交付预览宿主、热重载、状态/错误显示和内存稳定性验证。

## 2. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| H01 | 宿主技术 | 新建 `apps/GloamingLegend.Desktop`，WPF `net10.0-windows` + WebView2 |
| H02 | 预览页面 | 构建/复用 `apps/interior-viewer/dist`，通过 WebView2 virtual host 静态加载，不内置 Vite dev server |
| H03 | 热重载来源 | Desktop 启动现有 `gloaming watch` 子进程；监听其成功事件后重载 WebView2 |
| H04 | CLI 发现 | 优先级 `GLOAMING_CLI_DLL` → app 输出 `cli/gloaming.dll`；构建目标复制 CLI + SceneHost |
| H05 | WebView2 初始化失败 | 明确错误页/退出码，不假装视口可用；不捆绑 WebView2 Runtime |
| H06 | 窗口范围 | 单预览窗口 + 顶栏 + 状态栏 + 画布；不做三栏编辑器、停靠、命令总线 |
| H07 | 失败恢复 | 编译/导出失败保留上一帧，显示 stdout/stderr 摘要；修复后自动恢复 |
| H08 | 内存验证 | 连续 10 次成功修改，进程工作集增长 < 10%；记录在验收报告 |
| H09 | CI | 构建 WPF/Viewer/CLI，运行热重载控制器单测与 WebView2 启动 smoke；GUI 截图/2s P50 作为 Windows 手工验收记录 |

回复“全部确认”即采用 H01–H09；可按编号修改。

## 3. Desktop 结构与边界

```text
apps/GloamingLegend.Desktop/
  App.xaml / App.xaml.cs
  MainWindow.xaml / MainWindow.xaml.cs
  HotReloadController.cs
  WebViewHost.cs
  DesktopOptions.cs
  GloamingLegend.Desktop.csproj
tests/GloamingLegend.Desktop.Tests/
```

- 启动参数：`--scene <path>`，默认仓库 `samples/InteriorScene/interior.scene.cs`（开发环境）。
- 输出：`%LOCALAPPDATA%\GloamingLegend\preview\interior.glb`（可由 `--output` 覆盖）。
- UI 使用石墨黑/暖白/琥珀色、直角；不使用圆角卡片或紫绿霓虹。
- 顶栏显示 scene 路径、运行状态；底部状态显示最后一次 build、耗时、错误摘要。
- WebView2 用户数据放 `%LOCALAPPDATA%\GloamingLegend\WebView2`。

## 4. HotReloadController

- 启动 CLI watch 子进程：`dotnet exec <cli.dll> watch <scene> --output <glb> --debounce-ms 250`。
- stdout 行协议：只解析 M1-C 的 `Build #N succeeded: ...` 与失败摘要；原始 CLI 输出保留日志。
- 成功事件经 Dispatcher 调度 WebView2 reload；同一时间最多一个 reload。
- 进程退出/CLI 缺失/输出路径不可写时显式显示错误，可重试。
- App 关闭时取消 watch 并终止整棵进程树。
- 不将 scene 内容或 webview 数据写入仓库。

## 5. WebViewHost

- 初始化 `CoreWebView2`，映射 `https://app.gloaming.local` 到 viewer dist。
- 加载 manifest/GLB 的现有静态路径；每次成功构建后刷新 WebView2（页内资源缓存需在测试中确认）。
- WebView2 初始化失败显示可读错误，不白屏。
- 不启用任意 WebView2 远程调试或外部 URL。

## 6. 测试矩阵

| 类别 | 必须覆盖 |
| --- | --- |
| HotReloadController | 启动参数、成功行解析、失败行、进程退出、取消、重复事件合并 |
| 进程 | CLI 缺失、watch 子进程树终止、路径含空格 |
| WebView | virtual host 映射、runtime/viewer 加载、WebView2 初始化失败 |
| 热重载 | 修改 scene → 新 GLB → reload；连续 10 次后工作集增长 <10% |
| 失败恢复 | 非法 scene 保留上一帧；修复后恢复 |
| UI | 单窗口、状态栏、错误文本可见；键盘焦点不进入不可操作元素 |
| 回归 | M2-A 生成、M1 全量、AOT/watch、budget、WebGL smoke |

GUI/2s P50/内存需要 Windows 11 桌面手工执行并记录；CI 用单元测试 + WebView2 能否启动做无头验证，不能伪造帧率/截图结论。

## 7. 交付物

- Desktop WPF 应用与构建输出。
- HotReloadController/WebViewHost 与测试。
- 使用说明与手工验收记录模板。
- M2-B 验收报告、CI artifact、WebView2 版本/Runtime 信息。

## 8. 偏离与后置

| ID | 内容 |
| --- | --- |
| D-M2B-01 | 单预览窗口不是 M3 编辑器 |
| D-M2B-02 | 不内嵌 Vite dev server，使用构建后的 viewer dist |
| D-M2B-03 | 不捆绑 WebView2 Runtime，要求系统已安装 |
| D-M2B-04 | 不做双后端/Silk.NET（M5） |
| D-M2B-05 | 不做增量 mesh patch；复用 M1-C watch 的完整重建 |
| D-M2B-06 | 2s P50 和内存增长在 Windows 桌面手工验证，CI 不做虚假帧率 |

## 9. 停止条件

- WebView2 Runtime 不可用且无法给出可操作错误：停止。
- CLI watch 子进程不能可靠退出/清理：停止。
- 重载后无法保证上一帧保留或错误状态不可见：停止。
- 需要跨平台 GUI、编辑器停靠或 WebGPU：另开切片。