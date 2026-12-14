# M8-B2 Desktop 时间轴验收报告 v0.1

> 日期：2026-12-14
> 契约：[M8-B2 时间轴契约](M8-B2-Timeline-Contract-v0.1.md) / [ADR-043](../adr/ADR-043-Timeline-Editor.md)
> 结论：**4 轨时间轴、播放/暂停/停止/seek、trim 与关键帧时间拖动、P50 smoke 完成；4 轨 60fps 以基准机为准。**

## 1. 交付

- 底部时间轴（320px 面板）：clip 列表、trim 输入、4 轨 Canvas、播放头、播放控件与 seek。
- Desktop 调用 runtime `AnimationController`；播放头 150ms 刷新。
- `SetAnimationClipRangeCommand`（trim、过滤 keyframes）与 `MoveAnimationKeyframeCommand`（时间拖动、排序、undo）。
- `--timeline-smoke`：校验 4 轨与 clip，应用 studio/sunset/night 并测 P50。
- `samples/AnimationScene/animation.scene.json`（4 tracks / 2s）+ `SceneCanonicalJsonWriter` animations 写出修复。
- ADR-043。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Editor.Tests | **16/16**（新增 trim/keyframe 拖动 undo） |
| Desktop 构建 | **0 warning / 0 error** |
| Timeline smoke（本机） | **PASS timeline tracks=4 p50Ms=30 fps=165 backend=webgpu** |
| P50 | **30ms < 500ms** |
| 4 轨 | clip 的 4 条 track 全部渲染 |
| trim | 范围过滤后轨道重建；undo 恢复 |
| keyframe 拖动 | 时间更新并排序；undo 恢复 |
| SPDX | **61/61** |

复现命令：

```text
apps/GloamingLegend.Desktop/bin/Debug/net10.0-windows/GloamingLegend.Desktop.exe \
  --scene samples/AnimationScene/animation.scene.json --timeline-smoke \
  --smoke-log artifacts/m8-b/timeline-smoke-local.log \
  --cli src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll
```

## 3. 与契约的偏离说明

- **4 轨 60fps**：本机 smoke 读到的 fps 为软件渲染瞬时值（165），不作为 60fps 基准；真实 GPU 基准留基准机记录。
- **剪辑范围**：关键帧只支持时间拖动，不支持值/曲线编辑；trim 后不足 2 个关键帧的轨道被移除。
- **P50 口径**：Stopwatch 包裹 C# → WebView2 ExecuteScript → runtime applyLighting 往返；30ms 为本机结果，CI Release 环境另行记录。
- **模型 JSON**：B1 的 `SceneCanonicalJsonWriter` 未写 animations，B2 修复后 smoke 才能读到 clip。

## 4. 待办

- M8-C：Starter 模板库（3 套构图/布光）。
- 基准机：4 轨 60fps 记录与真实 GPU P50。
- 关键帧值/曲线编辑器（后续）。