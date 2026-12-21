# ADR-053 Scene Schema v2（材质扩展 / 环境 HDRI 与后处理 / 预算画像）

- 状态：Accepted（M11-A–F 实现，Gate 0 人工评审与真机性能待签收）
- 日期：2026-12-22
- 关联：[ADR-051](ADR-051-Overhaul-Plan-Decisions.md)（D23 AgX、D28 预算）、[ADR-046](ADR-046-Schema-Migrations.md)、[M11 契约](../milestones/M11-Realism-Contract-v0.1.md)

## 决策

1. `SceneSchema.CurrentVersion` 升为 `2`；所有 v2 字段为可选加法扩展，v1→v2 迁移只提升版本号，默认值由模型 / canonical writer 省略。
2. 材质扩展：`emissiveStrength`（默认 1）、`clearcoat`（0）、`clearcoatRoughness`（0）、`textures`（`baseColor` / `normal` / `metallicRoughness` / `occlusion` / `emissive`，每槽 `{ assetId, uvSet? }`）。
3. 环境扩展：`hdri`（assetId）、`environmentIntensity`（默认 1）、`rotationY`（默认 0）、`post`（`bloom` / `ao` / `dof` / `smaa` / `vignette` / `grain`，均有默认值）；`toneMapping` 新增 `agx`（默认仍 `linear`，由场景显式选择，避免旧场景基线漂移）。
4. GLB 导出通过 extras 承载 v2 字段（`materials[].extras.gloamingLegend`、`scenes[].extras.gloamingLegend.environment`），不引入新的必需 GLB 扩展。
5. runtime：材质 clearcoat 升级 `MeshPhysicalMaterial`；贴图按 `assetId` 由宿主 `resolveAssetUrl` 解析并按（资产, 槽位, uvSet）缓存复用；IBL 对 HDRI / 预设 / post / ACES / AgX 启用，HDRI 用 `RGBELoader + PMREMGenerator`，否则 `RoomEnvironment`；旧 `custom + linear` 场景不启用 IBL。
6. 后处理仅在 WebGL2 上启用 `EffectComposer` 链（RenderPass → SSAO → Bokeh → UnrealBloom → Vignette/Grain → SMAA → OutputPass），按 `quality` 档位裁剪 pass；WebGPU 保持直接渲染。
7. 预算采用 D28 画像：`interactive`（默认 1500 / 1.5M / 256 MiB）、`low`（300 / 300k / 64 MiB）、`cinematic`（4000 / 4M / 512 MiB）；`gloaming budget --profile` 选择，单项阈值覆盖优先；报告 JSON 增加 `profile`。

## 后果

- 既有 v1 场景（已升至 v2 的样例 / 模板 / 示例）输出字段与视觉不变；GLB scene extras 的 `schemaVersion` 由 1 变 2，基线 GLB SHA-256 更新为 `bf3ee25ec41c854f100ad91f2c005befdda3bc100d28a546614fca7b3088c808`，Hello Cube 期望哈希更新为 `f1479baf...`。
- 贴图资产需由 viewer / 宿主提供解析映射（Gate 0 样例：`apps/interior-viewer/src/generatedAssets.ts` + `public/assets/gate0/`）。
- 尚未包含：`SceneDocument.assets` 注册表、GLB 内嵌贴图与标准材质扩展、WebGPU 后处理。
