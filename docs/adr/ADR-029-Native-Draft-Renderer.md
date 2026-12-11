# ADR-029：原生 draft 渲染核心

- 状态：已接受
- 日期：2026-12-11
- 对应功能：F12（M5-A）
- 契约：[M5-A 原生渲染核心契约](../milestones/M5-A-Native-Renderer-Contract-v0.1.md)

## 背景

M5 需要 Silk.NET 原生 draft 视口作为超大场景导航后端，WebView2 仍是唯一保真基准。M5-A 只实现框架无关的渲染核心、独立 smoke/benchmark；WPF HwndHost、切换与 airspace 约束在 M5-B，漂移检测在 M5-C。

## 决策

1. **图形 API**：Silk.NET.OpenGL 4.3 Core + GLSL 330；独立 Silk.NET 窗口用于 smoke/benchmark，渲染器不依赖 WPF。
2. **GLB 加载**：SharpGLTF 读取 GLB；节点世界矩阵烘焙进顶点/法线；材质读取 BaseColor/Metallic/Roughness/Emissive/DoubleSided；KHR_lights_punctual 方向/点/聚光进入 `NativeScene.Lights`。
3. **着色**：简化 PBR（Lambert 漫反射 + Blinn-Phong 高光 + emissive）；多灯光最多 8 盏；环境光近似；不使用纹理/IBL/后处理。
4. **阴影**：一盏方向光 shadow map（1024²，PCF 3×3）；点/聚光不投影；阴影资源失败会以 `GLR4003` 失败，M5-B 负责回退。
5. **相机**：读取 GLB `camera-main`/正交相机；无相机时按场景包围盒取景；提供 `OrbitCamera`/`DollyCamera` API，M5-B 接入输入。
6. **截图/统计**：自实现 PNG 写出（ZLib），`--native-smoke`/`--native-benchmark` 输出 PNG + stats JSON（drawCalls/triangles/vertices/fps/p50）。
7. **基准**：`NativeBenchmark.Create(200000)` 生成网格（实际 200978 三角形，1280×720），本机最高 250fps；CI 只编译+单测，GPU 性能保留基准机手工记录。
8. **诊断码**：`GLR4001` OpenGL 初始化失败（M5-B 使用）；`GLR4002` GLB/网格上传失败；`GLR4003` 着色器/截图/渲染失败。
9. **不做**：WPF HwndHost/切换/airspace（M5-B）；漂移检测（M5-C）；纹理/IBL；像素级对齐（ADR-3）。

## 后果

- 新增 `GloamingLegend.NativePreview`（5 核心文件）与 smoke Program 进入 SPDX allowlist（共 35 文件）。
- 本机原生 smoke：542 三角形 135fps；200978 三角形 benchmark 250fps；截图非清屏色。
- 矩阵上传使用 System.Numerics 行主序 + `transpose=false` 转成 OpenGL 列向量约定；这是 smoke 从全黑到可见的关键修复。
- M5-A 不接入编辑器；M5-B 负责 HwndHost、保真/草稿切换 <1s、输入与草稿徽标。

## 备选方案

- 直接嵌入独立 Silk.NET 顶层窗口：不满足 M5-B 的 HwndHost/airspace 设计，放弃。
- 使用 D3D11：偏离契约 Silk.NET.OpenGL，放弃。
- 提交 200k GLB 二进制 fixture：仓库体积大且可再生；基准由 `NativeBenchmark` 程序化生成，放弃。