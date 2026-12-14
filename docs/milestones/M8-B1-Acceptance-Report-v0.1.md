# M8-B1 动画核心验收报告 v0.1

> 日期：2026-12-14
> 契约：[M8-B1 动画核心契约](M8-B1-Animation-Core-Contract-v0.1.md) / [ADR-042](../adr/ADR-042-Animation-Core.md)
> 结论：**动画数据、schema/类型、glTF 导出、runtime AnimationMixer 与动态 applyLighting 完成；时间轴 UI 与 4 轨 60fps 预览留 M8-B2。**

## 1. 交付

- `SceneDocument.Animations` + `AnimationClip/Track/Keyframe`（translation/rotation/scale，线性插值）。
- `schemas/scene.schema.json` 可选 `animations`；生成 scene-types 同步。
- `GltfExporter.ExportAnimations`：SharpGLTF 通道导出，无动画场景不写字段。
- runtime `AnimationController`（play/pause/resume/seek/stop、time/currentClip）与 `Experience.animation`。
- runtime `applyLightingToScene` + `Experience.applyLighting`；Desktop 预设后动态调用并显示实测毫秒。
- `stats.animationTime`。
- ADR-042。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| SceneModel.Tests | **248/248**（含 schema 契约与动画模型） |
| Gltf.Tests | **25/25**（新增动画 channel + 无动画省略） |
| runtime 测试 | **26 passed / 1 skipped**（AnimationController/applyLighting） |
| Editor.Tests | **15/15** |
| Desktop 构建 | **0 warning / 0 error** |
| 动画导出 | `channels[0].target.path=translation`，interpolation `LINEAR` |
| 无动画 GLB | 不写 `animations`，默认哈希不变 |
| applyLighting | 清除旧灯、重建 ambient+directional；场景替换为毫秒级（Desktop 状态栏实测） |
| SPDX | **58/58** |

复现命令：

```text
dotnet test tests/GloamingLegend.SceneModel.Tests/GloamingLegend.SceneModel.Tests.csproj
dotnet test tests/GloamingLegend.Gltf.Tests/GloamingLegend.Gltf.Tests.csproj
npm run test:runtime
```

## 3. 与契约的偏离说明

- **4 轨 60fps**：B1 只验证数据/导出/runtime 与确定性插值；时间轴 UI、4 轨预览与 60fps 基准留 M8-B2。
- **applyLighting P50**：动态接口已实现，Desktop 状态栏显示实测毫秒；WebView2 自动化交互测量与 P50 归档留 M8-B2/基准机。
- **动画范围**：仅 translation/rotation/scale 线性轨道；未做骨骼/混合树/曲线插值。
- **seek 行为**：夹到 `duration-ε` 并暂停求值，避免 LoopRepeat 在终点回绕；单次播放 `loop=false` 时 clamp。

## 4. 待办

- M8-B2：Desktop 时间轴、播放/剪辑、4 轨预览、60fps 基准记录。
- M8-C：Starter 模板库。
- 动画资产导入（.blend 动画）与曲线插值（后续）。