# M8-B2 Desktop 时间轴与剪辑契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F18 后半、M8-B1
> 分支：`m8-b2-timeline`
> 估算：≈60h（F18 后半 50h + 20% 缓冲）

## 0. M8 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M8-A | 3 套光照/环境预设 | **已完成**（PR #28） |
| M8-B1 | 动画数据/导出/runtime AnimationMixer/applyLighting | **已完成**（PR #29，`0958cbb`） |
| **M8-B2** | Desktop 时间轴、播放/剪辑、4 轨预览、P50 测量 | 本契约 |
| M8-C | Starter 模板库 | 待做 |

## 1. 目标

在 Desktop 增加底部时间轴：4 轨显示、播放头、播放/暂停/停止/seek、clip 列表与基础剪辑（trim、keyframe 时间拖动，可撤销）；并把 `applyLighting` 切换 P50 <0.5s 纳入自动化 smoke。

## 2. 范围

**做**：时间轴面板（4 轨）、播放控制调用 runtime API、播放头刷新、clip trim、keyframe 时间拖动、两个可撤销命令、Desktop smoke 的 P50 测量与截图。

**不做**：曲线/贝塞尔编辑器、动画混合树、骨骼/蒙皮、动画资产导入、逐帧关键帧值编辑器（只改时间）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M8B2-01 | 切片边界 | 只做 Desktop 时间轴/基础剪辑/P50；混合树等留后续 |
| M8B2-02 | UI 布局 | 底部停靠面板高 220px；左 clip 列表，右 4 轨（每 track 一行）；0–duration 刻度与播放头 |
| M8B2-03 | 播放控制 | Desktop 调用 runtime `animation.playClip/pause/resume/seek/stop`；播放头每 100–250ms 读 `stats.animationTime`，不阻塞渲染 |
| M8B2-04 | 剪辑命令 | `SetAnimationClipRangeCommand`（start/end trim，过滤范围外 keyframes）与 `MoveAnimationKeyframeCommand`（仅 time），undo/redo |
| M8B2-05 | 4 轨 60fps | 基准机记录；CI 只验证时间轴可见与播放同步，不做 60fps 硬断言 |
| M8B2-06 | P50 测量 | smoke 依次应用 studio→sunset→night，用 `performance.now()` 包裹 `applyLighting`；目标 P50 **<0.5s** |
| M8B2-07 | 验收 | 4 轨可见；播放/暂停/seek 与 runtime 一致；trim/拖动写回且 undo 恢复；P50 <0.5s（本机+smoke） |
| M8B2-08 | 测试 | Editor 命令单测、Desktop 构建、WebView2 smoke、时间轴截图 |
| M8B2-09 | 依赖/文件 | 新增 Desktop/Editor 文件同步 SPDX（预计 +2~4）；无新依赖 |
| M8B2-10 | 停止条件 | 4 轨不可见、播放与 runtime 不同步、trim 破坏导出、P50 ≥0.5s、undo 漂移 → 停止 |

## 4. 数据流

```text
Clip 列表/4 轨 → 播放头（stats.animationTime）
播放/暂停/seek → WebView2 ExecuteScript → runtime AnimationController
trim/keyframe 拖动 → Editor 命令 → SceneDocument（undo/redo）
smoke：预设切换 → performance.now() 包裹 applyLighting → P50
```

## 5. 需要回答

```text
M8B2-01=A … M8B2-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- M8-B1 提供 `AnimationController`（play/pause/resume/seek/stop）与 `stats.animationTime`；B2 只做 UI/命令与调用。
- Desktop 已有 WebView2 smoke 与固定相机截图脚本；P50 在 smoke 内执行并输出 JSON。
- SceneDocument 动画模型在 B1 已落 schema/类型；B2 命令直接修改 clip/keyframe。
- 4 轨 60fps 属于基准机验收；CI 以“时间轴存在 + 播放同步”为门禁。