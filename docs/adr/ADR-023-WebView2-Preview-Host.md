# ADR-023：WebView2 预览宿主与 CLI watch 子进程

- 状态：已接受
- 日期：2026-12-08
- 对应功能：F5
- 详细契约：[M2-B WebView2 热重载契约](../milestones/M2-B-WebView2-HotReload-Contract-v0.1.md)

## 背景

M1 runtime 已能在浏览器渲染 GLB，M1-C 已有稳定的 `gloaming watch` 串行重建。M2-B 需要 Windows 桌面预览窗，但不能提前实现 M3 编辑器壳；同时必须避免 WebView2 与 CLI 进程边界造成不可恢复的卡死。

## 决策

1. 新建 WPF `apps/GloamingLegend.Desktop`，只做单预览窗口。
2. 复用 `apps/interior-viewer/dist`，通过 WebView2 virtual host 加载，不启动 Vite dev server。
3. Desktop 启动 `gloaming watch` 子进程，监听成功行后刷新 WebView2。
4. CLI 位置通过 `GLOAMING_CLI_DLL` 或 app 目录 `cli/gloaming.dll` 解析。
5. WebView2 初始化失败显示明确定位，不捆绑 Runtime。
6. 失败保留上一帧并显示 stderr 摘要；关闭时终止 watch 进程树。
7. 2s P50、连续 10 次内存增长等真机指标 Windows 手工记录；CI 做构建/单测/启动 smoke。

## 后果

- M2-B 不包含编辑器三栏、命令总线、Roslyn 写回和 WebGPU。
- Desktop 需要系统 WebView2 Runtime；发行包在 M5 处理。
- `gloaming watch` 成为桌面预览的唯一构建源，不形成第二套热重载实现。