# M8-A 光照/环境预设验收报告 v0.1

> 日期：2026-12-14
> 契约：[M8-A 光照/环境预设契约](M8-A-Lighting-Presets-Contract-v0.1.md) / [ADR-041](../adr/ADR-041-Lighting-Presets.md)
> 结论：**3 套预设、命令撤销、Desktop 入口、runtime 读取/IBL、三套截图基线完成；切换 <0.5s 与跨版本截图基线未达，已记录。**

## 1. 交付

- `LightingPresets`：studio/sunset/night 的环境、灯光、tone mapping 与曝光定义。
- `EnvironmentSettings`：新增 toneMapping/exposure/preset；`ApplyLightingPresetCommand` 可撤销。
- Desktop 检查器“光照预设”下拉；CLI `gloaming lighting preset <scene> --preset <...> --output <glb>`。
- `GltfExporter`：非默认时才写新 environment extras；默认场景 GLB 哈希不变。
- runtime：读取 toneMapping/exposure/preset；非 custom 时 RoomEnvironment PMREM；旧返回形状兼容。
- 三套固定相机截图归档；CI 生成并校验非黑屏/自 diff。
- ADR-041。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Editor.Tests | **15/15**（新增预设命令应用/撤销） |
| Gltf.Tests | **23/23**（新增默认省略与 preset extras） |
| runtime 测试 | **23 passed / 1 skipped**（新增预设读取） |
| CLI.Tests | **38/38** |
| 默认 GLB 哈希 | `7cf84d63…15a2`（与 M1-A 基线一致） |
| studio | 20,612 bytes；mean luma **40.776**；自 diff 0% |
| sunset | 20,200 bytes；mean luma **48.525**；自 diff 0% |
| night | 20,208 bytes；mean luma **19.215**；自 diff 0% |
| SPDX | **58/58** |

复现命令：

```text
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll lighting preset samples/InteriorScene/interior.scene.json --preset studio --output artifacts/m8-a/studio.glb
node tools/asset-visual-check.mjs --original artifacts/m8-a/studio.glb --optimized artifacts/m8-a/studio.glb --output artifacts/m8-a/studio
```

## 3. 与契约的偏离说明

- **切换 P50 <0.5s 未达**：Desktop 应用预设后走 M4 热重载刷新 GLB（M4-B 实测约 2.9s）；<0.5s 需 runtime `applyLighting` 动态接口，留 M8-B1 前置项。三套截图与命令应用本身正常。
- **截图基线口径**：当前 CI 对同版本预设 GLB 做非黑屏与自 diff 0% 校验，未提交跨版本基线 PNG；跨版本视觉回归留 M9（F19）。
- **IBL 范围**：仅 `preset != custom` 启用 RoomEnvironment PMREM；默认场景保持旧渲染，避免基线漂移。
- **预设灯光替换**：应用预设会移除原 Light 节点并写入预设灯光；撤销恢复原节点列表与环境设置。

## 4. 待办

- M8-B1：动画数据/导出/runtime AnimationMixer（含 runtime `applyLighting` 前置项）。
- M8-B2：Desktop 时间轴/播放/剪辑。
- M8-C：Starter 模板库。
- M9：提交截图基线 PNG 与跨版本 visual regression。