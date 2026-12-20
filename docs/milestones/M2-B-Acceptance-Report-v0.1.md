# M2-B WebView2 预览与热重载验收报告 v0.1

> 日期：2026-12-08
> 契约：[M2-B WebView2 Hot Reload](M2-B-WebView2-HotReload-Contract-v0.1.md) / ADR-023
> 结论：**工程实现完成；真实桌面性能 P50/10 次内存指标仍待手工记录。**
> PR：https://github.com/karlmoriaty/GloamingLegend/pull/10

## 1. 交付

- `apps/GloamingLegend.Desktop`：WPF `net10.0-windows` + WebView2 `1.0.4370.26`。
- `HotReloadController`：启动现有 `gloaming watch`，解析成功行并通知刷新。
- `DesktopOptions`：场景/CLI/输出/viewer/smoke 参数解析。
- `MainWindow`：单预览窗口、石墨黑/暖白/琥珀 UI、状态与错误面板。
- `tests/GloamingLegend.Desktop.Tests`：Options 与成功行解析 7 个测试。
- `--smoke`：真实初始化 WebView2，等待 viewer `data-scene-ready=true` 后退出 0。

## 2. 本地验收

| 项目 | 结果 |
| --- | --- |
| Desktop build | 0 warning / 0 error |
| Desktop tests | **7/7** |
| WebView2 smoke | **PASS scene ready**，exit 0 |
| Viewer 载荷 | `web/index.html`、`web/assets/*`、manifest 均复制 |
| CLI/SceneHost 载荷 | `cli/gloaming.dll` + `cli/scene-host/*` 复制 |
| M1 回归 | 既有 .NET 374、runtime 7、WebGL smoke 保持 |

本地 `--smoke` 运行命令：

```text
GloamingLegend.Desktop.exe --scene samples/InteriorScene/interior.scene.cs --smoke --smoke-log artifacts/m2-b/smoke.log
```

## 3. 手工性能验收边界

H08 的 2s P50 与连续 10 次修改工作集增长 <10% 需要在有交互桌面的 Windows 11 基准机执行；当前自动化 smoke 只证明 WebView2 初始化、viewer 加载和 scene ready，不伪造帧率/内存数字。记录模板：

```text
Windows 版本:
WebView2 Runtime:
Scene:
10 次修改耗时（ms）:
P50:
初始 WorkingSet:
第 10 次 WorkingSet:
增长:
结论:
```

## 4. 偏离与后置

- 不包含 M3 三栏编辑器/命令总线。
- 不包含 M5 Silk.NET 双后端。
- 不捆绑 WebView2 Runtime。
- 不宣称 60fps；M2-C WebGPU 和基准机性能另片处理。

## 5. CI

- 构建 WPF、viewer、CLI/SceneHost 载荷。
- 运行 Desktop 7 个单测。
- 运行 WebView2 `--smoke`（Windows runner 可用时）；若 runner 无桌面上下文，记录环境限制而不是伪造 PASS。
- 上传 `m2-b-evidence`、smoke log、既有 M1/M2-A 回归证据。