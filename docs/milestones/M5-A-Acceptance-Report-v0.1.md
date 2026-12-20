# M5-A 原生草稿渲染核心验收报告 v0.1

> 日期：2026-12-11
> 契约：[M5-A 原生渲染核心契约](M5-A-Native-Renderer-Contract-v0.1.md) / [ADR-029](../adr/ADR-029-Native-Draft-Renderer.md)
> 结论：**渲染核心、smoke、200k 基准与截图/统计通过本地验收；WPF 宿主/切换与漂移检测分别留 M5-B/M5-C。**

## 1. 交付

- `GloamingLegend.NativePreview`：Silk.NET.OpenGL 4.3 渲染器、SharpGLTF GLB 加载、多灯光简化 PBR、方向光 shadow map、GLB 相机/正交相机、Orbit/Dolly API、自实现 PNG、benchmark 网格。
- `apps/GloamingLegend.NativePreview.Smoke`：`--native-smoke` / `--native-benchmark`，输出 PNG + stats JSON。
- 测试：NativePreview 4/4（GLB 网格、相机、200k 三角形、PNG 写出）。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 0 warning / 0 error |
| NativePreview.Tests | **4/4** |
| native smoke（interior GLB） | 3 meshes / 542 triangles；**135.09 fps**；PNG 非清屏色 |
| 200k benchmark | **200978 triangles** / 101124 vertices；**250.05 fps**；1280×720 |
| stats JSON | `artifacts/m5/native-smoke.json`、`native-benchmark.json` |
| PNG 截图 | `artifacts/m5/native-smoke.png`、`native-benchmark.png` |
| 矩阵修复 | 行主序 + `transpose=false` 后从全黑变为可见场景 |

## 3. 与契约的偏离说明

- **基准 fixture**：`NativeBenchmark` 程序化生成 200978 三角形，未提交 200k GLB 二进制（仓库体积/可再生性）；契约 M5A-07 的“fixture”按生成式实现。
- **Orbit 输入**：渲染器提供 Orbit/Dolly API；M5-B 接入 HwndHost 后绑定鼠标输入，M5-A smoke 不消费输入。
- **阴影**：仅一盏方向光 shadow map；点/聚光不投影（契约 M5A-05）。
- **纹理/IBL/后处理**：按契约不做。

## 4. 待办

- M5-B：WPF HwndHost、airspace 约束、保真/草稿切换 <1s、草稿徽标、WebView2 回退。
- M5-C：F13 固定相机双后端截图对比与 >5% 告警报告。
- M2-C 遗留：真实 GPU 基准机 1080p 60fps 与截图 diff 复测。