# M5-C 双后端漂移检测验收报告 v0.1

> 日期：2026-12-12
> 契约：[M5-C 漂移检测契约](M5-C-Drift-Detection-Contract-v0.1.md) / [ADR-031](../adr/ADR-031-Drift-Detection.md)
> 结论：**固定相机漂移检测完成；本机 `PASS drift 14.412% warning=True`，报告与两张截图生成；>5% 告警生效。**

## 1. 交付

- viewer `?drift=1`：关闭 OrbitControls、隐藏 HTML inspector/telemetry/覆盖层（`drift-mode` CSS）。
- `NativeViewportHost.CaptureScreenshotAsync`：GL 线程捕获原生 PNG。
- `DriftAnalyzer`（StbImageSharp）：PNG 解码、DPI 同纵横比归一、mean RGB 差与 changed ratio、5% 阈值。
- Desktop：命令面板“双后端漂移检测”、`--drift-smoke`、`DriftBanner`、JSON 报告。
- 测试：Desktop 11/11（含同图 0%、黑白 100% 告警、不同比例失败、同纵横比归一）。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| 解决方案构建 | 0 warning / 0 error |
| Desktop.Tests | **11/11** |
| Desktop `--drift-smoke` | **PASS drift 14.412% warning=True** |
| 报告 | `artifacts/m5/drift-report.json`（viewport 918×618，threshold 5，warning true） |
| 截图 | `drift-faithful.png` 1379×929 / `drift-native.png` 918×618 |
| 归一规则 | 同纵横比降采样；纵横比差 >0.02 失败 |
| SPDX | **37/37** |

## 3. 与契约的偏离说明

- **DPI 尺寸**：M5C-03 原写“尺寸不一致直接失败”；实际 WebView2 物理像素 1379×929、原生逻辑像素 918×618，同纵横比时把 faithful 降采样到 native 尺寸再比较，纵横比不符才失败。ADR-031/契约注记记录。
- **漂移结果**：14.412% >5% 是 draft 简化渲染与保真的真实差异；M5-C 只检测并告警，不修复像素差异。
- **入口**：`--drift-smoke` 为本地/GPU 验收开关，CI 只编译+单测。
- 原生 host 先预热再捕获，避免首次 HwndHost/GL 创建影响测量。

## 4. 待办

- M2-C 遗留：真实 GPU 基准机 1080p 60fps 与截图 diff 复测。
- M5 至此完成；后续按 PRD M6+ 推进。
- 像素差异修复不在 M5-C 范围；若需降低 draft 偏差，另立视觉/渲染切片。