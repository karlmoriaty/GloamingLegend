# ADR-030：原生视口宿主与保真/草稿切换

- 状态：已接受
- 日期：2026-12-11
- 对应功能：F12（M5-B）
- 契约：[M5-B 原生宿主契约](../milestones/M5-B-Native-Host-Contract-v0.1.md)

## 背景

M5-A 已交付框架无关的 Silk.NET 渲染核心与独立 smoke。M5-B 把其嵌入 WPF 编辑器：原生视口必须是 `HwndHost` 子窗口（设计 §4.1），并遵守 airspace 约束；保真/草稿切换目标 <1s，原生失败回退 WebView2。M5-C 才做漂移检测。

## 决策

1. **宿主方式**：`NativeViewportHost : HwndHost` 在首次切换到草稿时 **延迟创建**；后台 STA 线程创建 Silk.NET 窗口与 GL 上下文，UI 线程 `SetParent` 到 HwndHost 并设置为 `WS_CHILD`，渲染循环留在该线程。
2. **切换**：WebView2 为“保真”默认；点击“草稿”时创建/显示原生 host、隐藏 WebView2；测得点击→首帧 **851ms**（<1s）。不预加载 host 以避免启动时创建 GL；首次切换包含上下文创建，仍满足阈值。
3. **airspace**：草稿激活时隐藏视口内 WPF HUD/ErrorPanel/CrashBanner/Loading；命令面板保持顶层窗口；检查器/底部在视口外；“草稿视图 · 仅编辑期”徽标放在视口上方标签栏（原生 GL 文本不实现）。
4. **相机/输入**：原生读取同一 GLB `camera-main`；草稿内鼠标左键 orbit、滚轮 dolly，切回保真不改变 WebView2 相机；跨后端相机同步留给 M5-C。
5. **回退**：原生线程/GLB 失败设置 `HasFailed`/`Error`；Desktop telemetry 检测后 `ShowFaithful()` 并显示 `GLR4002`，不关闭窗口；BuildWindowCore 同步失败显示 `GLR4001`。
6. **生命周期**：HwndHost `OnRenderSizeChanged` 同步 Silk 窗口与 Win32 子窗口大小；`DestroyWindowCore` 关闭窗口并 join 线程；隐藏/显示不销毁上下文。
7. **smoke**：新增 `--native-host-smoke`（本地/GPU 基准机）验证 host 首帧与切换时间；`--editor-smoke` 保持不变，CI 不运行原生 host（runner 无 GPU 保证）。
8. **不做**：M5-C 漂移检测；像素级对齐；跨后端相机同步；WPF 覆盖原生视口。

## 后果

- 本地 `--native-host-smoke`：`PASS native host ready switchMs=851 backend="webgpu"`。
- 新增 `NativeViewportHost.cs` 进入 SPDX allowlist（共 36 文件）。
- 首次草稿切换创建窗口/上下文；重复切换只隐藏/显示，延迟更低。
- 若后续需要构建后预热，可在 M5-B-perf/后续切片把 host 创建后移到后台；当前 851ms 已满足契约。

## 备选方案

- 顶层无边框 Silk 窗口覆盖 WPF：绕过 HwndHost/airspace 约束，偏离设计 §4.1，放弃。
- XAML 中常驻 HwndHost：启动即构建导致 editor smoke 超时，改为延迟创建，放弃常驻。
- WGL 自建子窗口上下文：实现量更大，先用 Silk 窗口 reparent 验证；若后续输入/DPI 有缺陷再切换。