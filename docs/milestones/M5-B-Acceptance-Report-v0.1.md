# M5-B 原生视口宿主与切换验收报告 v0.1

> 日期：2026-12-11
> 契约：[M5-B 原生宿主契约](M5-B-Native-Host-Contract-v0.1.md) / [ADR-030](../adr/ADR-030-Native-Host-Switch.md)
> 结论：**原生 HwndHost、保真/草稿切换、airspace 隐藏、相机/输入与回退路径完成；本地切换 851ms < 1s。**

## 1. 交付

- `NativeViewportHost`：延迟创建 HwndHost 子窗口、Silk.NET GL 上下文、后台 STA 渲染线程、Resize/DPI 同步、鼠标 orbit/dolly、FirstFrame/HasFailed 状态。
- Desktop：保真/草稿分段控制、草稿时隐藏 WPF HUD/提示、草稿徽标、WebView2 回退、原生首帧计时。
- `--native-host-smoke` 本地验收开关；`--editor-smoke` 保持无 GPU 依赖。
- 测试：DesktopOptions 7/7（含 `--native-host-smoke` 解析）。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 0 warning / 0 error |
| Desktop.Tests | **7/7** |
| Desktop `--editor-smoke` | **PASS editor ready opaque=1 editorReadyMs=3648 backend="webgpu"** |
| Desktop `--native-host-smoke` | **PASS native host ready switchMs=851 backend="webgpu"** |
| 切换口径 | 点击→原生首帧 **851ms**（<1000ms） |
| SPDX | **36/36** |

## 3. 与契约的偏离说明

- **预加载**：M5B-02 建议构建后预加载；实际为首次切换时延迟创建 host（避免启动时 HwndHost/GL 卡住），首次切换 851ms 仍满足 <1s；重复切换更快。
- **草稿徽标**：放在视口上方标签栏，而非视口底部；因原生 HwndHost airspace 禁止 WPF 覆盖（M5B-04 已允许）。
- **smoke 入口**：M5B-08 建议扩展 `--editor-smoke`；实际新增独立 `--native-host-smoke`，CI 只编译+单测，GPU 验证保留本地/基准机。
- 原生 orbit/dolly 已接到 Silk 鼠标事件；自动化未模拟鼠标轨迹。

## 4. 待办

- M5-C：F13 固定相机双后端截图对比、>5% 告警与报告。
- M2-C 遗留：真实 GPU 基准机 1080p 60fps 与截图 diff 复测。
- 可选 M5-B-perf：构建后后台预热原生 host，进一步降低首次切换。