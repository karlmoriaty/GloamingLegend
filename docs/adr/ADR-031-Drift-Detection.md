# ADR-031：双后端固定相机漂移检测

- 状态：已接受
- 日期：2026-12-12
- 对应功能：F13（M5-C）
- 契约：[M5-C 漂移检测契约](../milestones/M5-C-Drift-Detection-Contract-v0.1.md)

## 背景

WebView2 是唯一保真基准，Silk.NET draft 只用于超大场景导航。M5-C 需要固定相机截图并比较像素差，>5% 告警，避免 draft 偏差被静默当成保真结果。

## 决策

1. **固定相机**：viewer `?drift=1` 关闭 OrbitControls，并通过 `drift-mode` CSS 隐藏 inspector、viewport-meta、telemetry、加载/错误覆盖层；原生使用同一 GLB `camera-main`。捕获期间不改变相机或窗口尺寸。
2. **捕获**：WebView2 `CapturePreviewAsync(Png)`；原生渲染器通过 `NativeViewportHost.CaptureScreenshotAsync` 在 GL 线程保存 PNG。先预热原生 host，再进行保真捕获，避免首次 HwndHost/GL 创建干扰测量。
3. **DPI 归一**：WebView2 捕获为物理像素（例 1379×929），原生为逻辑像素（918×618）；同纵横比时把 faithful 降采样到 native 尺寸后比较，纵横比差 >0.02 直接失败并写报告。原契约“尺寸不一致直接失败”按此实现注记修正。
4. **差异**：逐像素 RGB 平均绝对差 /255×100 = `meanDiffPercent`；`changedPixelRatio` 为任一通道差 >13 的像素比例；`meanDiffPercent > 5` 即告警。
5. **报告**：`artifacts/m5/drift-report.json` + `drift-faithful.png` + `drift-native.png`；记录 scene/camera/viewport/backends/mean/changed/threshold/warning/error/paths。
6. **UI/入口**：Desktop 命令面板“双后端漂移检测”与 `--drift-smoke`（本地/GPU 基准机）；>5% 显示视口上方琥珀横幅，点击打开报告；≤5% 状态栏显示数值。
7. **失败/回退**：原生不可用、捕获失败、纵横比不符 → 报告 `error` 且不告警；WebView2 保持可用。
8. **CI**：只编译 + Desktop/Drift 单测；`--drift-smoke` 依赖 GPU/Desktop，本地执行。

## 后果

- 本机 `--drift-smoke`：`PASS drift 14.412% warning=True`；faithful 1379×929、native 918×618 归一为 918×618，报告与 PNG 生成。
- `DriftAnalyzer.cs` 进入 SPDX allowlist（共 37 文件）。
- draft 与保真的差异被发现并告警；M5-C 不修复像素差异，只提供证据。
- 新增 StbImageSharp 依赖用于 PNG 解码；Desktop lock 文件更新。

## 备选方案

- 直接比较不同 DPI 图像：会放大差异，放弃。
- 通过 WebView2 ZoomFactor 对齐像素：受浏览器 DPI 行为影响，放弃。
- CI 运行 GPU 截图：runner 无保证，放弃。