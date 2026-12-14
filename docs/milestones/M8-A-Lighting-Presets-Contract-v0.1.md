# M8-A 光照/环境预设契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F17、M8 总览、M3/M5/M6
> 分支：`m8-a-lighting-presets`
> 估算：≈60h（F17 50h + 20% 缓冲）

## 0. M8 总览与切片

M8（动画与美术，276h）拆为 4 片；本契约只覆盖 M8-A。

| 切片 | 内容 | 功能 | 估算 |
| --- | --- | --- | --- |
| **M8-A** | 3 套光照/环境预设（色调映射、曝光、阴影策略、程序化 IBL） | F17 | 60h |
| M8-B1 | 动画数据模型、glTF 动画导出、runtime AnimationMixer | F18 前半 | 84h |
| M8-B2 | Desktop 时间轴、播放/剪辑、轨道预览 | F18 后半 | 60h |
| M8-C | 3 套 Starter 模板（构图/布光起点） | F23 | 72h |

## 1. 目标

提供三套可一键切换的光照/环境预设（Studio / Sunset / Night），覆盖背景/环境光、主辅灯、tone mapping、曝光与阴影策略；Desktop 通过命令总线应用并可撤销；runtime 读取预设并快速切换；三套固定相机截图基线归档。

## 2. 范围

**做**：预设定义、`ApplyLightingPresetCommand`、Desktop 检查器下拉、`EnvironmentSettings` 增加 `toneMapping/exposure/preset`、runtime 读取与程序化 IBL（three `RoomEnvironment`）、3 套截图基线、测试。

**不做**：HDR 文件资产/IBL 烘焙、动画时间轴与模板库（M8-B/C）、逐灯手工编辑 UI（M8-A 只到预设级）、真实 GPU 60fps 断言（基准机另记）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M8A-01 | 切片边界 | 只做 F17 预设；动画/模板留 M8-B/C |
| M8A-02 | 预设集合 | `studio`（中性白、柔和阴影、ACESFilmic、曝光 1.0）、`sunset`（暖橙低角度、长阴影、ACESFilmic、1.1）、`night`（冷色低照度、局部暖光、Reinhard、0.8） |
| M8A-03 | 数据模型 | `EnvironmentSettings` 增加 `toneMapping`（Linear/ACESFilmic/Reinhard）、`exposure`（0.1–4）、`preset`（studio/sunset/night/custom）；灯光沿用 `LightSettings` |
| M8A-04 | IBL/阴影 | 使用 three 内置 `RoomEnvironment` 生成 PMREM（不引入 HDR 资产）；阴影由质量档位控制，预设仅声明建议 |
| M8A-05 | Desktop | 检查器新增“光照预设”下拉，应用经 `ApplyLightingPresetCommand`（可撤销）；不提供逐灯编辑 |
| M8A-06 | 导出 | environment extras 写入 `toneMapping/exposure/preset`；预设灯光作为普通 Light 节点导出；未应用预设时 GLB 哈希不变 |
| M8A-07 | 验收 | 3 套固定相机截图归档（`artifacts/m8-a`）；切换 P50 **<0.5s**；截图 diff 与基线一致；runtime 无黑屏/NaN |
| M8A-08 | 测试/依赖 | Editor 命令 undo、Gltf extras、runtime 单测、Desktop 构建、截图脚本；无新 NuGet/npm 依赖（three 内置） |
| M8A-09 | 停止条件 | 预设黑屏/曝光异常、切换 >0.5s、截图基线不可复现、extras 丢失或未应用时 GLB 哈希变化 → 停止 |

## 4. 数据流

```text
Desktop 光照预设下拉 → ApplyLightingPresetCommand → SceneDocument.Environment/Lights
  → GltfExporter（environment extras + KHR_lights_punctual）
  → runtime readEnvironment + RoomEnvironment PMREM + toneMapping/exposure
  → 固定相机截图基线（3 套）
```

## 5. 需要回答

```text
M8A-01=A … M8A-09=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- `EnvironmentSettings` 已有 backgroundColor/ambientColor/ambientIntensity；M8-A 追加 toneMapping/exposure/preset，保持旧场景默认值（Linear/1.0/custom）与 GLB 哈希不变。
- `LightSettings` 已支持 directional/point/spot、颜色/强度/范围/锥角；预设只生成这些灯光，不新增 KHR 扩展。
- runtime 当前固定 `LinearToneMapping`/exposure 1；M8-A 改为读取 extras 并按预设选择，`RoomEnvironment` 随 three 内置模块引入。
- 截图基线复用 `tools/asset-visual-check.mjs` 的固定相机与 PNG diff。