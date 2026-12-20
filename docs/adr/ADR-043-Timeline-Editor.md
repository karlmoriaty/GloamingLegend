# ADR-043：Desktop 时间轴与剪辑

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F18 后半（M8-B2）
- 契约：[M8-B2 时间轴契约](../milestones/M8-B2-Timeline-Contract-v0.1.md)

## 背景

M8-B1 已有动画数据、GLB 导出与 runtime AnimationController，但 Desktop 没有时间轴。F18 要求 4 轨预览、播放/剪辑与 <0.5s 的光照切换。M8-B2 在 Desktop 底部面板提供时间轴，并把 P50 纳入自动 smoke。

## 决策

1. **布局**：底部面板高度 320，时间轴 150px（左 clip 列表 + trim 输入，右 4 轨 Canvas + 播放控件）。
2. **播放**：播放/暂停/停止/seek 通过 WebView2 调用 runtime `animation.playClip/pause/resume/seek/stop`；播放头每 150ms 读取 `stats.animationTime`，不阻塞渲染。
3. **剪辑**：`SetAnimationClipRangeCommand`（trim，过滤范围外 keyframes、重建轨道）与 `MoveAnimationKeyframeCommand`（仅改时间、排序、undo）；Desktop 支持拖动关键帧与 start/end trim。
4. **命令模型**：两命令实现 `IEditorCommand`，进入 100 步撤销栈；trim 后少于 2 个关键帧的轨道被移除。
5. **Smoke/P50**：`--timeline-smoke` 等待 `_editorReady`，校验 4 轨与 clip，再依次应用 studio/sunset/night，用 Stopwatch 包裹 `applyLighting`，输出 tracks/p50Ms/fps；P50 ≥500ms 失败。
6. **样例**：`samples/AnimationScene/animation.scene.json`（2 个 mesh、directional light、camera、4 条 track、2s）。
7. **4 轨 60fps**：CI 只验证时间轴与播放同步；60fps 以基准机记录为准。

## 后果

- 新增 `MainWindow.Timeline.cs`、`SetAnimationClipRangeCommand`、`MoveAnimationKeyframeCommand`、动画样例与 `--timeline-smoke`；SPDX 扩到 **61** 文件。
- 本机 timeline smoke：`PASS timeline tracks=4 p50Ms=30 fps=165 backend="webgpu"`；Editor 16/16、Desktop 0/0。
- `SceneCanonicalJsonWriter` 补充 animations 写出，Desktop 模型 JSON 才能携带 clip（修复 smoke 最初 no animation clip）。
- 关键帧仅时间编辑；曲线与值编辑器留后续。

## 备选方案

- 直接在 GLB 时间轴上做 UI：无法对应 SceneDocument，undo/回写困难，放弃。
- 用 WPF 自绘完整时间轴控件：成本高，Canvas + Ellipse 足够 M8-B2，放弃。
- 60fps 作为 CI 硬门禁：软件渲染不稳，改为基准机记录，放弃。