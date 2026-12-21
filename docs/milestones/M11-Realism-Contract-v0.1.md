# M11 写实质感契约 v0.1（M11-A–F 实现，Gate 0 自动项通过）

> 状态：**核心管线已实现**；Gate 0 的人工并排评审与真实 GPU 60 FPS 基准留待作者签收（见 [M11-Acceptance-Report-v0.1](M11-Acceptance-Report-v0.1.md)）
>
> 上游：[引擎大改方案 v0.1](../GloamingLegend-Overhaul-Plan-v0.1.md) §4.2、[ADR-051](../adr/ADR-051-Overhaul-Plan-Decisions.md)（D23/D28）、[ADR-053](../adr/ADR-053-Scene-Schema-V2.md)

## 1. 切片

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M11-A | Schema v2：材质 `emissiveStrength` / `clearcoat` / `clearcoatRoughness` / `textures`（`baseColor` / `normal` / `metallicRoughness` / `occlusion` / `emissive` 五槽，`assetId` + `uvSet`）；环境 `hdri` / `environmentIntensity` / `rotationY` / `post`（`bloom` / `ao` / `dof` / `smaa` / `vignette` / `grain`）；`toneMapping` 新增 `agx`；v1→v2 迁移；canonical writer / shape validator / 语义校验；JSON Schema + 生成 TS 类型；样例 / 模板 / 示例升至 v2；GLB extras 携带 v2 字段 | 完成 |
| M11-B | runtime 消费 v2：材质升级 `MeshPhysicalMaterial`（clearcoat）、`emissiveIntensity`、贴图槽加载（`colorSpace` / `channel` 按槽位与 `uvSet`，按资产+槽位缓存复用）；IBL 策略（HDRI → `RGBELoader` + `PMREMGenerator`，无 HDRI 回落 `RoomEnvironment`；旧 custom+linear 无 post 场景保持原样以稳定旧基线）；`scene.environmentIntensity` / `environmentRotation.y`；AgX 映射 | 完成 |
| M11-C | WebGL2 后处理链：`RenderPass → SSAO → Bokeh(DOF) → UnrealBloom → Vignette/Grain → SMAA → OutputPass`；`resolvePostSettings(environment, quality)`（low 关闭；medium 去掉 AO/DOF；high 按配置启用）；resize / DPR / 质量切换重建与 `renderer.info` 重置；WebGPU 保持直接渲染路径 | 完成 |
| M11-D | 预算画像（D28）：`interactive` 默认 1500 draw calls / 1.5M tris / 256 MiB / 3000ms；`low` 300 / 300k / 64 MiB；`cinematic` 4000 / 4M / 512 MiB / 5000ms；`gloaming budget --profile`，单项阈值覆盖优先；报告与 JSON 携带 `profile`；M1-E 预算契约同步 | 完成 |
| M11-E | 编辑器与工作台可编辑 / 展示 v2：材质 `emissiveStrength` / `clearcoat` / `clearcoatRoughness` 命令与 Details 输入；World Settings 支持 AgX、HDRI 资产 ID、`environmentIntensity`、`rotationY`、后处理启用/清除与 Bloom/AO/SMAA/Vignette/Grain 参数编辑；贴图槽只读摘要 | 完成 |
| M11-F | Gate 0 京都窄巷 v2 样例：`samples/KyotoLaneV2/kyoto-v2.scene.json`（152 节点、149 主体网格、28 材质）；`tools/generate-gate0-assets.mjs` 生成 7 族 × albedo/normal/ORM 贴图与 equirect `.hdr`；viewer `resolveAssetUrl` 解析资产；`tools/gate0-check.mjs` 自动验收（贴图覆盖率、资产文件、确定性 GLB、预算、浏览器渲染统计、截图、控制台零错误）；CI 步骤接入 | 自动项通过；人工评审 / 真实 GPU 60 FPS 未签收 |

## 2. 关键决策

1. **v2 为向后兼容的加法扩展**：`SceneSchema.CurrentVersion = 2`，v1 文档经 `SchemaV1ToV2Migration` 迁移后字段不变（默认值省略），canonical 输出只提升 `schemaVersion`。
2. **GLB 载体**：`emissiveStrength` / `clearcoat` / `clearcoatRoughness` / `textures` 经 material extras（`extras.gloamingLegend`）携带；环境 v2 字段与 `post` 经 scene extras 的 `environment` 携带。暂不写 `KHR_materials_clearcoat` 等扩展，避免改变既有导出器与基线。
3. **资产解析**：schema 中贴图槽 / HDRI 只存稳定 `assetId`；viewer 通过 `resolveSceneAssetUrl(assetId)` 映射到 `public/assets/...`，runtime 通过 `CreateExperienceOptions.resolveAssetUrl` 加载。贴图资产注册表（`assets` 数组、GLB 内嵌贴图、资产库联动）留待 M12。
4. **IBL 兼容策略**：`hdri` / 非 custom 预设 / 存在 `post` / ACES / AgX 任一成立即启用 IBL；旧 `custom + linear` 场景保持 M9 外观，保证既有视觉基线不漂移。
5. **后处理范围**：WebGL2 走完整 `EffectComposer`；WebGPU（`three/webgpu`）暂保持直接渲染（AgX 由渲染器原生 toneMapping 承接）。DOF 属实验性 pass，Gate 0 样例默认关闭。
6. **预算**：D28 默认画像生效，旧 150 draw calls 阈值仅保留为历史文档；`--profile` 与单项覆盖可组合，覆盖优先。

## 3. 明确不做（留待 M12+）

- `SceneDocument.assets` 资产注册表与 `model` / `texture` / `hdri` / `splat` / `material` 资产类型（M12）。
- GLB 内嵌贴图（KTX2/WebP）与 `KHR_materials_clearcoat` / `KHR_materials_emissive_strength` 标准扩展导出。
- 工作台贴图槽编辑 / 拖放、材质贴图替换与预览缩略图。
- WebGPU 后处理链（TSL / PostProcessing）。
- 真实 GPU 基准机 1080p 60 FPS 记录与固定机位视觉基线签收（需作者在基准机执行）。
