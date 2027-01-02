# M11 写实质感验收报告 v0.1

- 状态：**核心管线已实现，Gate 0 自动项通过；人工并排评审与真实 GPU 60 FPS 待作者签收**
- 日期：2026-12-22
- 分支：`feat/m10-d-closeout`
- 契约：[M11-Realism-Contract-v0.1](M11-Realism-Contract-v0.1.md)
- ADR：[ADR-051](../adr/ADR-051-Overhaul-Plan-Decisions.md)（D23/D28）、[ADR-053](../adr/ADR-053-Scene-Schema-V2.md)
- 提交：`b4575f5`（M11-A）、`8e179f2`（M11-B）、`2180593`（M11-C）、`292d13e`（M11-D）、`b776975`（M11-E）、`2eba20b`（M11-F）

## 1. 结论

M11 的工程目标——**Schema v2 材质/环境/后处理扩展与迁移、runtime 消费 v2（Clearcoat / EmissiveStrength / 贴图槽 / HDRI / AgX / 后处理链）、预算画像、编辑器与工作台 v2 字段接入、Gate 0 京都窄巷 v2 样例与自动验收**——已落地并通过自动化验证。**Gate 0 尚未完整签收**：自动项（贴图覆盖 100%、HDRI/IBL + 后处理配置、GLB 确定性、GLB 校验、预算、固定机位视觉基线比对、浏览器渲染零控制台错误、截图产出）通过；人工并排评审与真实 GPU 基准机 1080p ≥60 FPS 两项无法由本机自动证明，留待作者签收。

## 2. 交付物

| 切片 | 交付 | 状态 |
| --- | --- | --- |
| M11-A | `SceneDocument` v2 字段、`SceneSchema.CurrentVersion = 2`、`SchemaV1ToV2Migration`、canonical writer / shape validator / 语义校验扩展、`schemas/scene.schema.json` 与生成 TS 类型、GltfExporter v2 extras、样例/模板/示例 v2 | 完成 |
| M11-B | runtime v2 环境解析、AgX、IBL 策略与 HDRI 加载、材质升级 `MeshPhysicalMaterial`、贴图槽加载与缓存 | 完成 |
| M11-C | WebGL2 后处理链 + `resolvePostSettings` 质量裁剪 + resize/DPR/质量重建 | 完成 |
| M11-D | 预算画像 `interactive` / `low` / `cinematic`、`budget --profile`、报告 `profile`、M1-E 契约同步 | 完成 |
| M11-E | 编辑器命令 / 桥接快照 / DetailsPanel / World Settings v2 字段与后处理参数编辑（贴图槽只读） | 完成 |
| M11-F | 京都窄巷 v2 样例、7 族程序化 PBR 贴图 + `.hdr` 天空、viewer 资产解析、`tools/gate0-check.mjs`、CI 步骤 | 自动项通过 |

## 3. 验收证据（2026-12-22 实测）

| 检查 | 结果 |
| --- | --- |
| `dotnet test GloamingLegend.slnx -c Release` | 13 程序集 **528/528** 通过（SceneModel 267、Gltf 26、Cli 54、CSharpScene 29、Budget 29、Editor 45、Desktop 14、Watch 26、Safety 7、NativePreview 4、Assets 6、Designer 6、Blender 15） |
| 工作台 `vue-tsc --noEmit` / `vitest run` | 通过 / 5 文件 **80/80** |
| 根 `vitest run`（runtime 等） | 7 文件 **73/73** |
| 工作台 Playwright 交互清单 E2E | 5/5 通过（见 M10 报告） |
| `node tools/validate-license-headers.mjs` / `tools/check-docs.mjs` | 见仓库 CI（新增文件均带 SPDX 头；文档链接随本提交更新） |
| `gloaming build samples/KyotoLaneV2/kyoto-v2.scene.json` | 两次构建 SHA-256 一致：`20f30069ea94cdaa33d47c3df80e9f79f47e1bf896c16a5718bd087ef95c0c95`（379,164 bytes） |
| Khronos glTF Validator（Kyoto v2 GLB） | 0 error / 0 warning / 149 info |
| `gloaming budget --profile interactive`（Kyoto v2） | pass：draw calls 149/1500、triangles 3,358/1,500,000、内嵌纹理 0/256 MiB（贴图由 viewer 运行时加载） |
| `node tools/gate0-check.mjs` | `textureCoveragePercent=100`（149/149 主体网格）、`uniqueTextureAssets=21` + HDRI、`consoleErrors=[]`、`failures=[]`；WebGL2 渲染 `drawCalls=635`（含后处理 pass）、`triangles=13001`、`textureBytes=9,835,643`（约 9.4 MiB，贴图缓存复用后）；固定机位视觉基线 `tests/visual-baselines/m11-gate0/kyoto-v2.png`（1280×720，`?drift=1` + `grain=0` + 固定 `Math.random` 种子以稳定 SSAO kernel，`--update` 更新、`--threshold` 默认 2%）本机连续复测 diff 0% |
| 渲染截图 | `artifacts/m11-gate0/kyoto-v2.png`（1280×720，WebGL2 + SwiftShader，AgX + HDRI + Bloom/SSAO/SMAA/Vignette，冻结颗粒用于基线） |
| 既有视觉基线 | 旧 `custom + linear` 场景不启用 IBL/后处理，InteriorScene E2E 视觉与预算测量不受影响；GLB 基线哈希因 extras `schemaVersion=2` 已更新（`bf3ee25e...`、Hello Cube `f1479baf...`） |

## 4. Gate 0 五条对照

| Gate 0 条件 | 状态 | 说明 |
| --- | --- | --- |
| 1. 主体网格 100% 带贴图 PBR 材质 | 自动验证通过 | `gate0-check.mjs`：149/149 mesh 的材质均含 `baseColor` / `normal` / `metallicRoughness` / `occlusion` 槽，21 个贴图资产映射与文件均存在；材质基色保留场景色调，贴图提供细节 |
| 2. HDRI / IBL 生效 + 后处理默认开启（bloom + AO + AgX） | 自动配置验证通过 | 场景 `toneMapping=agx`、`hdri=gate0-sky-hdri`、`post.bloom` / `post.ao` / `smaa` 配置齐全；runtime `resolvePostSettings` 在 high 档启用；截图无黑面 / 缺贴图、控制台零错误。WebGPU 仍为直接渲染路径（AgX 原生），WebGL2 走完整链 |
| 3. 与参考并排人工评审（固定 3 机位、同一曝光） | **未签收** | 缺参考场景并排图；本机仅输出 1 张 1280×720 截图，需作者在基准机按 3 机位并排确认 |
| 4. 1080p ≥ 60 FPS（基准机） | **未验证** | 本机无真实 GPU 基准；SwiftShader 软件渲染 720p 约 2.4 FPS（含 SSAO/Bloom/SMAA），不能代表真机；需基准机实测记录 |
| 5. 构建确定性：GLB SHA 稳定、固定机位视觉回归 | 自动验证通过 | GLB 两次构建 SHA 完全一致；固定机位基线已入库（`tests/visual-baselines/m11-gate0/kyoto-v2.png`），`gate0-check.mjs` 默认逐次差分并在超阈值或缺失时报失败，本机连续复测 diff 0% |

## 5. 偏差与已知限制

1. **资产注册表未接入**：v2 贴图槽 / HDRI 只存 `assetId`，由 viewer `resolveAssetUrl` 映射到 `public/assets/...`；未实现 `SceneDocument.assets` 与模型/贴图/HDRI/3DGS 资产类型（M12 范围）。
2. **GLB 不带内嵌贴图 / 标准材质扩展**：clearcoat / emissiveStrength / textures 走 extras；GLB 体积仍很小（379KB），运行时按需加载贴图。
3. **WebGPU 无后处理链**：仅 WebGL2 走 `EffectComposer`；WebGPU 渲染器保留直接路径（AgX 原生支持）。
4. **DOF 为实验性 pass**：Gate 0 样例默认关闭；质量档位 medium 会移除 AO/DOF，low 关闭整条链。
5. **旧版 WPF 壳与 M10-D 遗留项**：已解决（2027-01-02 最终收尾）：native draft 视口、双后端 Drift、视口状态持久化已迁入工作台，旧 WPF 壳与 legacy smoke 入口已移除（见 M10 报告 §8）。
6. **测试覆盖**：`SceneModel`/`Budget` 的 CI 覆盖率门槛（分支 ≥80%）需在 PR CI 上确认；新增校验与预算画像已补单测。

## 6. 后续（M12+）

1. M12 资产注册表与资产库联动：`assets` 数组、GLB 内嵌 / KTX2 贴图、`clearcoat` 标准扩展导出、受管 Blender 与 `pbr-bake` / `hdri-export` / `nerf-capture` / `splat-import`、`integrations/catalog.json`、splat 运行时。
2. Gate 0 签收：基准机 3 机位并排评审 + 1080p 60 FPS 测量（固定机位视觉基线已入库并自动比对）。
3. M13 物理（Jolt）、M14 电影质感与导演模式、M15 Merry Christmas 1:1 复刻。
