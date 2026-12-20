# M5-A 原生草稿渲染核心契约 v0.1（已确认）

> 状态：**作者已确认（M5A-01～M5A-11 = A，2026-12-11）**
> 上游：PRD F12、ADR-3 双预览后端、D9 完整 draft、Frontend Design §4.1/§7.3
> 分支：`m5-a-native-renderer`
> 估算：M5 总 216h 拆为 A（渲染核心 ≈120h）/ B（宿主与切换 ≈60h）/ C（漂移检测 ≈36h）

## 1. 目标

用 Silk.NET.OpenGL 实现框架无关的原生 draft 渲染核心：加载当前 GLB，渲染简化 PBR + 一盏方向光阴影 + KHR punctual 灯光，支持透视/正交相机与 orbit；200k 三角形基准在基准机上 ≥30fps，并输出可复核的截图/统计。M5-A 不做 WPF 宿主与切换，M5-B 负责 HwndHost/airspace/分段切换。

## 2. 范围

**做**：`GloamingLegend.NativePreview` 渲染库（GLB→网格/材质/灯光、简化 PBR、阴影、相机、orbit）、独立 Silk.NET 窗口 smoke、200k benchmark fixture、统计 JSON、确定性截图。

**不做**：WPF `HwndHost`、WebView2 切换/airspace 覆盖层（M5-B）；双后端漂移检测（M5-C）；纹理/IBL/后处理；像素级对齐（ADR-3 明确不做）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M5A-01 | 切片边界 | 只做渲染核心 + 独立窗口 smoke/benchmark；M5-B 做 HwndHost/切换；M5-C 做 F13 |
| M5A-02 | 图形 API | Silk.NET.OpenGL 4.3 Core（Windows），GLSL 330+；不使用 D3D/Vulkan |
| M5A-03 | 场景来源 | SharpGLTF 读取当前 GLB；网格展平、世界变换烘焙；材质取 baseColor/metallic/roughness/emissive/doubleSided/alphaMode；KHR_lights_punctual 方向/点/聚光 |
| M5A-04 | 着色模型 | 简化 PBR：Lambert 漫反射 + Blinn-Phong 高光 + emissive；环境光近似；**不做**纹理采样/IBL/后处理，UI 明示 draft |
| M5A-05 | 阴影 | 一盏主方向光 shadow map（1024²，PCF 3×3）；点/聚光不投影；阴影可开关；阴影失败降级为无阴影并告警 |
| M5A-06 | 相机 | 读取 GLB `camera-main`/正交相机；Orbit（左键旋转/中键平移/滚轮缩放），draft 相机不写回 GLB |
| M5A-07 | 性能口径 | 200k 三角形 fixture、1280×720、基准机 draft ≥30fps；`artifacts/m5/native-benchmark.json` 记录 fps/drawCalls/triangles/p50；CI 只编译+单测，GPU 性能手工基准 |
| M5A-08 | Smoke | `--native-smoke` 渲染 `samples/InteriorScene` 到 PNG + stats JSON；`--native-benchmark` 渲染 200k fixture 并输出统计；失败退出码 1 |
| M5A-09 | 诊断码 | `GLR4001` OpenGL 初始化失败；`GLR4002` GLB/网格上传失败；`GLR4003` 渲染/截图失败；M5-B 负责回退 WebView2 |
| M5A-10 | 文件/工时 | 新增 `src/GloamingLegend.NativePreview` 4~6 核心文件进 SPDX allowlist；≈120h |
| M5A-11 | 停止条件 | 200k <30fps 未定位、着色器编译失败、同一输入截图非确定、无统计/截图证据 → 停止 |

## 4. 数据流

```text
watch → scene.glb ──► NativePreviewRenderer
                         ├─ SharpGLTF 展平网格/材质/灯光/相机
                         ├─ OpenGL 上传 + shadow map
                         └─ orbit + frame loop → PNG / stats JSON
```

## 5. 需要回答

```text
M5A-01=A … M5A-11=A
```

回复“全部确认”或指出要改的 ID。