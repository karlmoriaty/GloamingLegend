# ADR-042：动画数据、glTF 导出与 runtime 播放

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F18 前半（M8-B1）
- 契约：[M8-B1 动画核心契约](../milestones/M8-B1-Animation-Core-Contract-v0.1.md)

## 背景

SceneDocument 没有动画数据，runtime 没有 AnimationMixer；M8-A 的预设切换仍依赖热重载（~2.9s）。M8-B1 需要完成动画数据 → glTF → runtime 播放的闭环，并提供 runtime 动态 applyLighting，为 M8-B2 的时间轴 UI 打底。

## 决策

1. **数据模型**：`SceneDocument.Animations`（可选）；`AnimationClip{id,name,duration,tracks[]}`、`AnimationTrack{nodeId,property(translation|rotation|scale),keyframes[]}`、`AnimationKeyframe{time,value[3或4]}`；线性插值，keyframes 按时间排序。
2. **Schema**：`animations` 为可选数组；`schemaVersion` 保持 1；`environment` 已有字段不变；生成 scene-types 同步。
3. **导出**：SharpGLTF `Animation.CreateTranslationChannel/RotationChannel/ScaleChannel`（字典 + linear 参数），节点按 extras id 映射；无动画场景不写 `animations`，GLB 哈希不变。
4. **runtime**：新增 `AnimationController`（AnimationMixer 封装）：`playClip/pause/resume/seek/stop`、`time/currentClip`；`seek` 暂停、夹到 duration-ε、零步求值，避免循环回绕。
5. **Experience**：暴露 `animation`、`applyLighting(update)`；`stats.animationTime`。
6. **动态光照**：`applyLightingToScene` 清除场景内灯光，按 update 重建环境光/方向光/点光/聚光；`Experience.applyLighting` 同时更新 toneMapping/曝光，非 custom 且 WebGLRenderer 时重建 PMREM。Desktop 预设后调用并显示实测毫秒。
7. **测试**：SceneModel schema 契约、Gltf 动画 channel、runtime AnimationController/applyLighting。

## 后果

- `SceneDocument` 扩展动画模型；`GltfExporter` 增加动画导出；runtime 增加 AnimationController/applyLighting；Desktop 预设后动态刷新光照；SPDX 维持 **58** 文件。
- 实测：SceneModel 248/248、Gltf 25/25、runtime 26 passed/1 skipped、Editor 15/15、Desktop 构建 0/0。
- 动画导出测试断言 `animations[0].channels[0].target.path=translation` 且 interpolation 为 `LINEAR`。
- **切换延迟**：动态 applyLighting 已落地，桌面状态栏输出实测毫秒；自动化 P50 仍需 WebView2 交互测量（基准机/后续）。
- **范围**：只支持 translation/rotation/scale 线性轨道；4 轨 60fps 预览与剪辑留 M8-B2。

## 备选方案

- 低层手写 animation sampler/accessor：可控但冗长，SharpGLTF 通道 API 已满足，放弃。
- 用 gltf-transform 在 Node 侧追加动画：破坏 C# 事实源与确定性导出，放弃。
- 仅在 Desktop 重载 GLB 实现预设切换：无法达到 <0.5s，放弃。
- 全量动画混合树/骨骼：超出 F18 前半，放弃。