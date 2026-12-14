# ADR-041：光照/环境预设（Studio / Sunset / Night）

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F17（M8-A）
- 契约：[M8-A 光照/环境预设契约](../milestones/M8-A-Lighting-Presets-Contract-v0.1.md)

## 背景

M1–M7 的场景已有 Light/Environment，但 runtime 固定 Linear 色调映射与曝光 1，Desktop 没有光照入口。F17 要求 3 套光照/环境预设、切换与截图基线。M8-A 在不改变默认场景渲染与 GLB 哈希的前提下引入预设。

## 决策

1. **预设集合**：`studio` / `sunset` / `night`，每套固定背景色、环境光、主辅灯、tone mapping、曝光。
2. **数据模型**：`EnvironmentSettings` 增加 `ToneMapping`（Linear/ACESFilmic/Reinhard）、`Exposure`（默认 1.0）、`Preset`（默认 `custom`）；灯光沿用 `LightSettings`，不新增 KHR 扩展。
3. **导出**：environment extras 仅在非默认时写 `toneMapping/exposure/preset`；未应用预设时 GLB 字节与 hash 不变（实测 `7cf84d63…15a2`）。
4. **应用路径**：`ApplyLightingPresetCommand` 可撤销；Desktop 检查器新增“光照预设”下拉；`gloaming lighting preset` 供 CLI/CI 生成预设 GLB。
5. **IBL/阴影**：runtime 读取预设后设置 tone mapping/曝光；`preset != custom` 时用 three 内置 `RoomEnvironment` 生成 PMREM 环境贴图；阴影仍由质量档位控制。
6. **兼容性**：runtime `readEnvironment` 仅在 extras 显式包含新字段时返回它们，旧场景/旧测试保持原对象形状。
7. **截图**：三套预设固定相机截图归档到 `artifacts/m8-a/<preset>`；CI 生成并复核非黑屏与自 diff 0%。

## 后果

- 新增 `LightingPresets`（SceneModel）、`ApplyLightingPresetCommand`（Editor）、`lighting preset` CLI、Desktop 下拉、runtime 预设读取与 PMREM；SPDX allowlist 扩到 **58** 文件。
- 实测（Blender 无关，C#/three）：studio 20,612 bytes/luma 40.776；sunset 20,200/48.525；night 20,208/19.215；三套截图自 diff 0%。
- 默认场景构建 SHA-256 保持 `7cf84d63…15a2`，未应用预设时无回归。
- **切换延迟**：Desktop 应用预设后依赖 M4 热重载刷新 GLB（M4-B 实测约 2.9s），未达到契约的 P50 <0.5s；<0.5s 需要 runtime 动态 `applyLighting` 接口，留 M8-B1 前置项。
- **截图基线**：当前 CI 做同版本自 diff 与非黑屏校验；跨版本基线对比需提交基线 PNG（留 M9 视觉回归）。

## 备选方案

- 始终启用 RoomEnvironment IBL：会改变默认场景渲染与既有截图基线，放弃。
- 直接把新字段写入所有 environment extras：会改变默认 GLB hash，放弃。
- 每套预设写独立 GLB：无法动态切换，放弃。
- HDR 文件 IBL：需要资产治理与更大包体，M8-A 用程序化环境，放弃。