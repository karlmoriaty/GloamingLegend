# M8-B1 动画数据、glTF 导出与 runtime 契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F18 前半、M8-A
> 分支：`m8-b1-animation-core`
> 估算：≈84h（F18 前半 70h + 20% 缓冲）

## 0. M8 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M8-A | 3 套光照/环境预设 | **已完成**（PR #28，`f985bb7`） |
| **M8-B1** | 动画数据模型、glTF 动画导出、runtime AnimationMixer、动态 applyLighting | 本契约 |
| M8-B2 | Desktop 时间轴、播放/剪辑、4 轨预览 | 待做 |
| M8-C | Starter 模板库 | 待做 |

## 1. 目标

补齐动画核心：SceneDocument 的 clip/track/keyframe 数据模型、glTF 动画导出、runtime AnimationMixer 的播放/暂停/seek，以及 runtime 动态 `applyLighting`（把 M8-A 预设切换从热重载 ~2.9s 降到 <0.5s）。

## 2. 范围

**做**：动画模型与 schema（可选 `animations`）、生成 scene-types、SharpGLTF 动画导出、runtime mixer 与 API、动态 applyLighting、确定性采样测试。

**不做**：Desktop 时间轴 UI/剪辑/轨道预览（M8-B2）、骨骼蒙皮、动画混合树、约束/IK、物理、动画资产导入（.blend 动画）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M8B1-01 | 切片边界 | 只做数据/导出/runtime + applyLighting；时间轴 UI 留 M8-B2 |
| M8B1-02 | 数据模型 | `AnimationClip{id,name,duration,tracks[]}`；`AnimationTrack{nodeId,property(translation\|rotation\|scale),keyframes[]}`；`Keyframe{time,value[3或4]}`；线性插值、时间秒、keyframes 按 time 排序 |
| M8B1-03 | Schema | 可选 `animations` 数组；旧场景无字段行为不变；`schemaVersion` 保持 1；生成 scene-types 同步 |
| M8B1-04 | 导出 | SharpGLTF AnimationTrack（translation/rotation/scale）；节点按 `extras.gloamingLegend.id` 映射；同输入导出字节一致 |
| M8B1-05 | runtime API | `playClip(id,{loop,timeScale,startTime?})`、`pause()`、`resume()`、`seek(t)`、`stop()`；`stats.animationTime`；无动画场景保持原行为 |
| M8B1-06 | applyLighting | runtime 动态应用环境/灯光（替换 Light 节点、toneMapping/曝光、非 custom IBL），Desktop 应用预设后调用；切换 P50 **<0.5s** |
| M8B1-07 | 验收 | 4 轨 60fps 只作为 M8-B2 基准机记录；B1 用确定性采样（t=0/0.5/1 的插值断言）与导出→runtime 一致性 |
| M8B1-08 | 测试 | SceneModel/Schema 契约、Gltf 动画导出、runtime mixer/applyLighting、Desktop 构建 |
| M8B1-09 | 依赖/文件 | 新增文件与生成类型同步 SPDX（预计 +3~5）；无新 NuGet/npm 依赖 |
| M8B1-10 | 停止条件 | 关键帧排序/插值不确定、同输入导出字节漂移、applyLighting >0.5s、无动画场景回归 → 停止 |

## 4. 数据流

```text
SceneDocument.Animations → GltfExporter（SharpGLTF AnimationTrack）
  → GLB animations → runtime AnimationMixer（play/pause/seek）
Desktop 预设 → applyLighting(JSON) → runtime 替换灯光/环境（<0.5s）
```

## 5. 需要回答

```text
M8B1-01=A … M8B1-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- `SceneDocument` 当前无动画字段；M8-B1 增加可选 `Animations`，旧 JSON/GLB 不受影响。
- `GltfExporter` 已按节点 extras id 导出；动画轨道复用该 id 映射。
- runtime 现有 Experience 接口需扩展 animation 控制与 `applyLighting`；M8-A 的 `readEnvironment` 与预设结构可复用。
- Desktop 在应用预设后通过 WebView2 `ExecuteScript` 调用 `applyLighting`；M8-B2 再接入时间轴 UI。