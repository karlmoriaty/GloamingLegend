# Changelog

本项目的重要变更记录于此。契约变更同时需要 ADR。

## [Unreleased]

### Added

- 建立 M1-A 场景管线实现契约，初始 `schemaVersion = 1`。
- 新增 ADR-015，固定 SceneModel、canonical JSON、extras、CLI 和 roundtrip 边界。
- 实现 SceneModel POCO、声明式 Builder 与严格语义校验（GL1xxx 稳定诊断码、RFC 6901 path、确定性排序）。
- 实现 canonical JSON：UTF-8 无 BOM、LF、两空格缩进、默认值省略、集合排序、`-0` 归一、严格读取（未知/重复字段、注释、尾逗号、错误大小写、深度 64）与字节级 roundtrip；序列化使用 System.Text.Json source generation。
- 实现 SharpGLTF GLB 导出：box/plane/sphere 确定性索引网格、常量 PBR、`KHR_lights_punctual`、perspective/orthographic 相机、场景与节点 namespaced extras；`external` 几何导出返回 `GL2101`。
- 新增 `gloaming` CLI（`validate` / `build`），语义退出码 0/1/2、JSON 诊断输出、同目录临时文件 + 原子替换、同路径拒绝。
- 新增 InteriorScene 样例（C# Builder + canonical `interior.scene.json`，覆盖五类节点、三种内置几何、三类灯光与两种相机）。
- 新增 `schemas/scene.schema.json`（JSON Schema 2020-12）及 POCO↔Schema 防漂移契约测试。
- 新增 287 个 xUnit 测试（Release 执行），SceneModel 行覆盖率 98.11%、分支覆盖率 97.59%（排除 source-gen 生成代码）。
- 新增 Windows CI：locked-mode 还原、Release 测试（TRX + 分支覆盖率）、跨进程确定性 SHA-256 对比、Khronos validator、win-x64 Native AOT 发布与真实执行。
- 新增 `tools/validate-scene.mjs`（Ajv 2020）与 `tools/validate-glb.mjs`（gltf-validator），Node 24 锁定依赖；样例 Schema 与 GLB 均为 0 error / 0 warning，托管与 AOT 构建 GLB 字节一致。
- 新增 M1-A 验收报告，记录交付证据、实现期修复与已知风险。
- 新增 M1-B `SceneDefinition` 与 `.scene.cs` 输入；AOT CLI 通过托管 SceneHost 子进程执行 Roslyn 编译和场景入口。
- 新增 C# 编译缓存（源码/路径/SceneModel/runtime 联合 hash）、并发锁、损坏重建、60 秒默认超时与进程树终止。
- C# 编译诊断支持原始 CS 错误码、绝对文件路径和 1-based 行列；执行/宿主错误使用 GL2202–GL2205。
- 新增 29 个 C# 场景契约/集成测试，覆盖并发缓存、2MiB 双向输出、异常协议、超时和失败原子性；C# 与 JSON 样例 GLB 哈希保持 M1-A 基线。
- 新增 M1-C `gloaming watch`：单输入监听、500ms trailing-edge 防抖、串行重建、变化合并、删除/重建恢复和失败保留旧 GLB。
- watch 支持 Ctrl+C/Ctrl+Break 正常退出，Windows 原生控制台处理会启用进程组 Ctrl+C 并终止在途 SceneHost 进程树。
- 新增 25 个真实 watch 文件系统/进程测试，包括原子保存、慢构建串行、watcher Error 恢复及 AOT CLI/SceneHost 复用验收。
- 新增 `@gloaminglegend/runtime` WebGL2 运行时：GLB 加载、PBR/灯光/相机、环境 extras、ACES 色彩管理、质量档位、统计、resize、context loss 与幂等 dispose。
- 新增 React 19 + Vite + Redux Toolkit + RTK Query 的 interior viewer，采用直角细线、石墨黑与琥珀色的建筑检视台视觉。
- 新增 runtime 单测与 Playwright Chromium WebGL2 E2E，保存截图、console 与运行统计。
- 新增决策 D21 与 ADR-019：版权署名与标识规范（SPDX 文件头、CLI / NOTICE / 包 author 署名；命名标识仅限非契约场景；O3-B 采用 1–10 位二进制字符串；不进入 canonical JSON 与 GLB）。
- 新增 `gloaming budget` 与预算 schema v1：GLB 结构 draw calls/三角形、PNG/JPEG 纹理内存估算、首帧实测、阈值告警与退出码 3。
- runtime 统计新增 `firstFrameMs` / `textureBytes`；样例实测 3 draw calls、542 triangles、首帧 268.20ms，与结构预算偏差 0%。
- 新增 Budget 27 个单测与 CLI budget 黑盒测试（Budget 分支覆盖率 84.52%）；SPDX allowlist 扩展到 Budget 核心文件（7/7）。
- 新增 M1-F 外部静态 glTF/GLB mesh 节点合入：源世界矩阵合成子节点、目标 MaterialId 覆盖、CLI/watch sourceDirectory 解析、GL2102 负向诊断。
- 新增 3 个外部几何导出测试与 1 个 CLI 黑盒；外部 fixture 经 Khronos validator 0 error / 0 warning。SPDX allowlist 扩展为 8 文件。
- M1-A–F 工程范围完成；M2 待启动。
- 新增 M2-A `@gloaminglegend/scene-types`：Schema 生成 `SceneDocument` 等 TS 类型，canonical interior 生成 `interiorSceneId` / `interiorNodeIds` / `interiorMaterialIds`；生成器原子写入并拒绝重复 ID，CI 用重新生成 diff 做漂移门禁。
- 新增 `tests/scene-types` 四个生成/类型测试；Node/Vitest 总计 11/11。SPDX allowlist 扩展到 scene-types 入口（9 文件）。
- 新增 M2-B WPF + WebView2 预览宿主：CLI watch 热重载、WebView2 virtual host、错误保留帧与 `--smoke` scene-ready 验证。
- 新增 DesktopOptions/HotReloadController 7 个单测；WebView2 smoke 本地 `PASS scene ready`。
- 新增 ADR-023 与 M2-B 验收报告；真实 P50/10 次内存指标保留为 Windows 基准机手工验收。
- 新增 M2-C WebGPU 主路径与 WebGL2 自动回退：`ExperienceRenderer` 抽象、`backend` 默认 `auto`、`selectRenderer` 纯策略、动态 `import("three/webgpu")`、`GLR3001`/`GLR3002` 与稳定 `fallbackReason`；`?backend=webgl2` 强制回归。
- runtime 新增后端选择/回退 7 个单测（Vitest 总 19/19）；`tools/webgl-smoke.mjs` 双场景与 `artifacts/m2-c/webgl-backend-report.json`。
- viewer 显示所用后端与回退原因，WebView2 `--smoke` 记录真实 `backend`（本地 `PASS scene ready backend="webgpu"`）。
- 新增 ADR-024 与 M2-C 验收报告；真实 GPU 1080p 60fps 保留为基准机手工验收。
- 统一两后端 `LinearToneMapping`（修订 M1-D 契约，ADR-024）：消除 three.js r180 WebGPU ACES 与 WebGL 实现差异造成的 3.98% 截图偏差，`test:webgl` 固化为 **0.453% ≤2%** 断言。
- 新增 M3 CLI `gloaming inspect` 与 `watch --model-output`：canonical `SceneDocument` JSON 与确定性哈希；CLI 29/29、Watch 26/26。
- 新增 `GloamingLegend.Editor` 核心库：`SceneDocumentStore`、`EditorCommandBus`（100 步撤销/重做）、Rename/Transform/Material 命令、场景树、检查器投影、布局设置与命令注册表；9/9 单测（含 100 步快照哈希）。
- 新增 Desktop 三栏编辑器壳（标题栏/轨道/场景树/WebView2 视口/检查器/底部控制台/状态栏）、Ctrl+K 命令面板、树↔视口选择联动、布局持久化与 `--editor-smoke`（本地 `PASS editor ready editorReadyMs=2304 backend="webgpu"`）。
- 新增 ADR-025 与 M3 验收报告；SPDX allowlist 扩展到 Editor 核心 9 文件（20/20）。
- 新增 M4-A Designer 写回：partial `ComposeDesigner(SceneBuilder)` 模板、Roslyn 生成 `.designer.cs`、`GLOAMINGLEGEND-HASH` 冲突检测、写前快照与原子写入；样例迁移后 GLB SHA-256 保持 `7cf84d63…15a2`。
- 新增 `gloaming designer write` 与 Desktop Ctrl+S；SceneHost 同时编译 `.designer.cs`，watch 监听 designer 文件；Designer 4/4、CLI 30/30、Watch 26/26、CSharpScene 29/29。
- 新增 ADR-026 与 M4-A 验收报告；SPDX allowlist 扩展为 23 文件。
- 新增 M4-B `DesignerFileInspector` 与 `gloaming designer ids`：输出 `designerNodeIds/opaqueNodeIds`；过程式节点自动 opaque，Desktop 树显示 60% + “代码生成”标签，检查器强制只读。
- 新增 `tests/fixtures/procedural-opaque.scene.cs`（4 opaque / 1 editable）；Editor 11/11、Designer 5/5、CLI 31/31。
- M4-B 手改 watch 实测 2.9s；作者 2026-12-11 接受并把阈值修订为 ≤3.5s（PRD F10 同步）；新增 ADR-027 与 M4-B 验收报告，SPDX 24 文件。
- 新增 M4-C `GloamingLegend.Safety`：目录化快照/恢复（manifest + scene/designer、自动 50/手动保留、旧快照兼容、before-restore）、命令日志（1000 条）、审计日志、ArtifactGuard 与 SessionGuard。
- 新增 CLI `snapshot list|create|restore`、`audit append|list`、`guard verify|rebuild-check`；Desktop 快照中心、Ctrl+K 入口、GL3001 冲突恢复提示与异常退出横幅。
- 新增 ADR-028 与 M4-C 验收报告；Safety 7/7、Editor 12/12、CLI 34/34、SPDX 29 文件。
- 新增 `GloamingLegend.NativePreview`：Silk.NET.OpenGL 4.3 原生 draft 渲染（SharpGLTF GLB、简化 PBR、多灯光、方向光 shadow map、GLB 相机、orbit API、PNG/stats）。
- 新增 `GloamingLegend.NativePreview.Smoke`：`--native-smoke` / `--native-benchmark`；本机 542 triangles/135fps、200978 triangles/250fps（1280×720）。
- 新增 ADR-029 与 M5-A 验收报告；NativePreview 4/4；SPDX 35 文件。
- 新增 `NativeViewportHost`：WPF HwndHost 延迟创建 + Silk.NET GL 上下文、airspace 隐藏 WPF HUD、Resize/DPI、鼠标 orbit/dolly、WebView2 失败回退。
- Desktop 保真/草稿分段切换 **851ms <1s**；草稿徽标与 `--native-host-smoke`；`--editor-smoke` 回归 PASS。
- 新增 ADR-030 与 M5-B 验收报告；SPDX 36 文件。
- 新增 viewer `?drift=1` 固定相机/隐藏 HTML UI；WebView2 `CapturePreviewAsync` + 原生截图桥。
- 新增 `DriftAnalyzer`（StbImageSharp）与 `--drift-smoke`：DPI 同纵横比归一、mean RGB 差、5% 告警、JSON/PNG 报告；本机 **14.412% warning=True**。
- 新增 Desktop 命令“双后端漂移检测”与琥珀告警横幅；ADR-031 与 M5-C 验收报告；SPDX 37 文件。
- 新增 `GloamingLegend.Assets`：`assets/library/assets.json`、UUID-v5 风格 GUID、SHA-256、GLB/自包含 glTF 导入与幂等 manifest；100 资产导入无冲突。
- 新增 `GeometryRef.assetId`（schema 可选）与 `GL6001` 缺失引用；exporter/build/watch/guard 通过 resolver 解析资产。
- 新增 CLI `asset import|list|verify` 与 Desktop `AssetBrowserWindow`；Assets 4/4、CLI 35/35、Desktop 11/11；ADR-032 与 M6-A 验收报告；SPDX 40 文件。
- 新增 `tools/asset-optimize.mjs`：dedup/prune/meshopt(medium)/instance 优化管线，可选 KTX2 失败降级，`--report` JSON 统计；室内样例 20,548 → 11,464 bytes（-44.21%）。
- 新增 `AssetOptimizer`、`AssetVariant` 与 `glb/<guid>/variants/<profile>.glb` 变体登记；CLI `asset optimize` 跳过语义（Node 缺失/失败不阻断）与 Desktop 优化动作/变体状态展示。
- runtime `GLTFLoader` 注入 `MeshoptDecoder`；新增 `tools/asset-visual-check.mjs` 固定相机验收（diff **1.57% ≤2%**，正反序确定性）与 `test:webgl` 端口防污染；Assets 5/5、CLI 37/37、Node/runtime 20/20；ADR-033 与 M6-B 验收报告；SPDX 45 文件。
- 检查器材质 7 项可编辑（baseColor/metallic/roughness/emissive/doubleSided/alphaMode/alphaCutoff），`SetMaterialPropertyCommand` 扩展并接入撤销栈；Designer 写回 7 项，写回前后 GLB SHA-256 保持 `7cf84d63…15a2`。
- 新增 glTF KHR 扩展白名单（`KHR_lights_punctual`/`KHR_materials_emissive_strength`/`KHR_texture_transform`）与 `GL7001` 告警；`build/validate` 输出警告且不阻断，覆盖外部资产扩展扫描。
- 新增材质写回固定相机截图回归（diff **0%**）与 CI 步骤；Editor 14/14、Gltf 21/21、Designer 6/6、CLI 37/37；ADR-034 与 M6-C 验收报告；SPDX 45 文件。
- 新增 `tools/asset-textures.mjs` 纹理治理扫描：尺寸/格式/字节/SHA-256、`GL8001` 4K+ 告警、`GL8002` 重复纹理、`GL8003` 不支持格式；`asset textures` CLI 与 Desktop 纹理摘要。
- `asset optimize` 新增 `--texture-max`/`--texture-format`（sharp、WebP/JPEG，失败降级）；4096×4096 → 2048×2048 WebP 实测 -95.83%；`--ktx2` 改为明确降级诊断。
- 新增 `AssetTextureInspector`、Node/Assets/CLI 测试与 CI 纹理治理步骤；Assets 6/6、CLI 38/38；ADR-035 与 M6-D 验收报告；SPDX 47 文件。
- 新增 `GloamingLegend.Blender`：Blender 探测（env/PATH/常见目录、≥4.0）、`BlenderProcessRunner`（超时/进程树终止）、`BlenderRunner`（job v1 校验、input SHA-256/recipe hash、result/log 原子写）。
- 新增 `tools/blender-worker.py`（`--background --factory-startup` 导入/导出 GLB）与 CLI `blender probe|run`；job/result v1 含 metrics 与 BL7001–BL7006 错误码。
- 新增 Blender.Tests 11/11（成功/超时/缺 result/坏 JSON/100 作业）；真实 Blender 4.5.10 空跑 3.7s；ADR-036 与 M7-A 验收报告；SPDX 52 文件（新增 python 头格式）。
- `blender-worker.py` 新增三类配方：`normalize`（修改器/变换/米制/底部中心原点/snake_case）、`boolean`（union/difference、EXACT、非流形 `BL7101`）、`material-cleanup`（未使用槽删除、重复材质合并、`mat_` 命名）；result metrics 增 triangles/materials/nonManifold。
- 新增 `tests/blender-fixtures/`（3 个 golden GLB + 生成脚本）与 `tools/blender-golden-check.mjs`；真实 Blender 4.5.10 golden 3/3 通过。
- CI 缓存并安装 Blender 4.5.10 LTS（约 380MB zip）并执行 golden；ADR-037 与 M7-B 验收报告；SPDX 54 文件。
- `blender-worker.py` 新增 `lod-chain`（interior 2 档 / map 3 档 / small 跳过，逐档 Decimate、`metrics.lodLevels`、命中率 `BL7201`）与 `uv-bake`（Smart UV + Cycles baseColor bake、纹理嵌入、`BL7202`）。
- 新增 `lod.glb`/`uv-bake.glb` fixtures 与 golden 用例；LOD 3968→1785 triangles（44.98%，命中率 100%），L0 固定相机截图 diff **0%**。
- CI 新增 LOD L0 截图回归并上传 `artifacts/m7-c/**`；ADR-038 与 M7-C 验收报告。
- 新增 `BlenderJobOrchestrator`：四要素内容哈希缓存（输入/配方/参数/Blender 版本）、缓存恢复与损坏重跑、`--jobs 1–4` 受限并行、非确定性失败重试 1 次、取消终止进程树。
- 新增 `blender batch <batch.json>` 与 `asset variant add`（复用 RegisterVariant）；batch-report 含命中率/重试/耗时；真实二次构建 3/3 命中（100%）。
- 新增 Orchestrator 测试（缓存/重试/不重试/取消）与 CI batch cache check；Blender 15/15、CLI 38/38；ADR-039 与 M7-D 验收报告；SPDX 56 文件。
- `blender-worker.py` 新增 `collision`（interior 凸包 / map 朝上 trimesh + 障碍凸包、chunk ≤20k、BVH 偏差采样）与 `polycount`（targetTriangles/ratio、误差 ≤10%）。
- 新增 `collision-interior.glb`/`collision-map.glb` fixtures 与 3 个 golden 用例；命名 `_col_convex`/`_col_trimesh` + extras；真实 Blender 4.5.10 golden 8/8。
- CI 上传 `artifacts/m7-e/**`；ADR-040 与 M7-E 验收报告；SPDX 56 文件。
- 新增 `LightingPresets`（studio/sunset/night）与 `ApplyLightingPresetCommand`；Desktop 检查器光照预设下拉；CLI `lighting preset`。
- `EnvironmentSettings` 增加 toneMapping/exposure/preset；Gltf extras 仅非默认写入，默认 GLB 哈希保持 `7cf84d63…15a2`；runtime 读取预设并在非 custom 时启用 RoomEnvironment PMREM。
- 三套固定相机截图基线（luma 40.8/48.5/19.2，自 diff 0%）；Editor 15/15、Gltf 23/23、runtime 23/1 skip、CLI 38/38；ADR-041 与 M8-A 验收报告；SPDX 58 文件。
- `SceneDocument` 新增可选动画模型（AnimationClip/Track/Keyframe，translation/rotation/scale，线性插值）；schema 增加 `animations` 并同步 scene-types。
- Desktop 新增 4 轨时间轴（clip 列表、trim、播放头、播放/暂停/停止/seek）与关键帧时间拖动；`SetAnimationClipRangeCommand`/`MoveAnimationKeyframeCommand` 支持 undo。
- 新增 `--timeline-smoke`：校验 4 轨并对 studio/sunset/night 测 P50（本机 30ms），CI 步骤与 `artifacts/m8-b/**` 证据。
- `SceneCanonicalJsonWriter` 补 animations 写出；`samples/AnimationScene` 样例；Editor 16/16、Desktop 0/0；ADR-043 与 M8-B2 验收报告；SPDX 61 文件。
- 新增 `templates/`（gallery/product/street + index）与 `template list|new` CLI（无 force 拒绝覆盖）。
- Desktop 左面板“模板”入口：选择/保存/覆盖确认后启动新实例打开新场景。
- 统一 `ToneMappingKind` 枚举为 `Aces`（JSON `aces` 与 schema 对齐）；3 套模板 build+截图（luma 112.5/67.2/36.1），new→build 1s；CLI 39/39；ADR-044 与 M8-C 验收报告；SPDX 63 文件。
- 新增 `tools/visual-regression.mjs` 与 `tests/visual-baselines/m9-a/`（7 组固定相机基线，diff 0%，缺基线失败，`--update` 更新）。
- 新增 `gloaming lint`（GL9001–GL9005，命名/引用/未使用/动画/预算；`--json`/`--strict`）与 Lint 规则单测。
- CI 新增 Scene lint 与 Visual regression 步骤并上传 `artifacts/m9-a/**`；CLI 41/41；ADR-045 与 M9-A 验收报告；SPDX 65 文件。
- 新增 `SceneMigrations` 迁移链（legacy v0→v1）与读取时内存自动迁移（不写盘）；未来版本/未知字段 GL1004。
- 新增 `gloaming migrate`（默认 `.migrated.json`、`--in-place` + `.bak`、`--force`/`--force-backup`、`--json`）。
- CI 新增 Schema migration 确定性步骤并上传 `artifacts/m9-b/**`；SceneModel 252/252、CLI 43/43；ADR-046 与 M9-B 验收报告；SPDX 67 文件。
- 新增 `gloaming edit`（setNodeTransform/setLight/setMaterial/setEnvironment、`--expected-sha256`、`--dry-run`、BeforeAiWrite 快照、canonical 写回）与 MCP stdio 服务（describe/mutate/lint/screenshot/budget）。
- 新增 `tools/lib/capture.mjs` 统一截图；修复 canonical writer 漏写 `toneMapping`/`exposure`/`preset`。
- CI 新增 MCP stdio tools 步骤并上传 `artifacts/m9-c/**`；CLI 54/54、MCP 17/17、视觉 7/7；ADR-047 与 M9-C 验收报告；SPDX 73 文件。
- 新增 runtime `ViewportController`（9 槽相机书签、两点测量、单平面剖切）与 viewer `?tools=1`
  工具栏/快捷键；Desktop sidecar `.gloaming/viewport` 与命令面板三项。
- CI 新增 Viewport tools E2E 步骤；runtime viewport 20/20、Playwright 5/5、视觉 7/7 diff 0%；ADR-048 与 M9-D 验收报告；SPDX 78 文件。
- 新增文档索引与五份指南（快速开始/API/FAQ/迁移/配方）、`examples/hello-cube` 与 `examples/interior-tour`。
- 新增 `tools/check-docs.mjs` 与 CI `Docs examples` 步骤；validate:docs 121 文件/291 链接 0 死链；ADR-049 与 M9-E 验收报告；SPDX 79 文件。
- 版本统一 0.5.0；新增 LICENSE/NOTICE/AUTHORS/CONTRIBUTING、`docs/release/` 检查表与发布说明模板。
- 新增 `package:release` / `validate:release` 与 release workflow；发布包 970 文件、SHA256SUMS 一致；ADR-050 与 M9-F 验收报告；SPDX 81 文件。
- `GltfExporter` 支持 SharpGLTF 动画通道导出；无动画场景不写字段，默认 GLB 不变。
- runtime 新增 `AnimationController`（play/pause/resume/seek/stop）与 `applyLightingToScene`/`Experience.applyLighting`；Desktop 预设后动态刷新光照；ADR-042 与 M8-B1 验收报告；SceneModel 248/248、Gltf 25/25、runtime 26/1 skip。
- 新增 `apps/editor-workbench/`（Vue 3 + TS + Vite）M10 工作台前端骨架：菜单栏、主工具栏（保存/撤销/重做/QWER/坐标空间/吸附/运行组/聚焦/最大化）、World Outliner（搜索/可见性/锁定/代码生成标签）、Place Actors、视口宿主（iframe 承载 interior-viewer `embed=1`）、Details（对象/变换/几何/材质/灯光/相机 + World Settings 与灯光预设）、底部五页签（Content Drawer / Output Log / Timeline / Blender 作业 / Problems）、状态栏与 Ctrl+K 命令面板；支持 Q/W/E/R、F、Ctrl+K、Ctrl+Z/Y、Ctrl+S、Ctrl+D、Delete、Alt+P、Esc、Ctrl+Space。
- 新增工作台消息桥协议 v1 与前端客户端：`WorkbenchClient`（id 关联、15s 超时、错误码）、WebView2 传输回退、内置 `DemoHost` 演示宿主；工作台 Vitest 5 文件 68/68（协议/快捷键/演示宿主/状态仓库/App 集成）。
- 新增 `GloamingLegend.Editor.Workbench`：`WorkbenchBridge`（hello/snapshot/select/command.execute/undo/redo/save，GLW1xxx/GLW2xxx/GLW7xxx 错误码，快照投影与脏状态）与 `WorkbenchCommandFactory`（10 个既有命令的 JSON 参数解析）；Editor 测试新增 12 个（39/39）；ADR-052 与 M10 工作台契约 v0.1（M10-A 已完成，M10-B–E 待做）。
- CI 新增 Editor workbench typecheck / test / build 步骤；SPDX allowlist 加入工作台与桥接 30 个文件。
- 新增 Desktop 工作台宿主模式 `--workbench` 与 `--workbench-smoke`：整窗 WebView2 托管 Vue 工作台（`workbench.gloaming.local`）并内嵌保真视口（`workbench-viewer.gloaming.local`），`WorkbenchBridge` 接真实 `SceneDocumentStore` / 命令总线，`scene.save` 回调复用 `DesignerWriter.Write`；场景构建完成后推送 `scene.loaded` 事件刷新快照并重载视口；Desktop csproj 复制 `apps/editor-workbench/dist` 到输出 `workbench/`；Desktop 测试新增 2 个（13/13）。
- 工作台桥接新增宿主事件通道（`scene.loaded`）与视口重载（`viewerReloadKey`）；修复场景尚未构建完成时首次快照 `GLW1005` 导致连接态被误清的问题；工作台 Vitest 72/72；`--workbench-smoke` 实测 `PASS workbench ready nodes=10 selected=room editorReadyMs=4844 backend="WebGPU"`，旧 `--editor-smoke` 保持 PASS；CI 新增 Desktop workbench smoke 步骤并把工作台构建提前到 Desktop 构建之前；M10 契约与 ADR-052 更新。
- 工作台快照新增 `animations`（片段/轨道/关键帧只读投影）与 `problems`（SceneValidator 诊断）；Timeline 面板渲染片段/轨道/关键帧标记（空场景显示空态），Problems 面板合并场景诊断与运行日志；DemoHost 增加 `lamp-pulse` 演示片段；桥接容忍非法文档并照常返回诊断；Editor 测试 40/40。
- Desktop 默认启动切到工作台模式（`--legacy-shell` 或旧 smoke 参数回到 WPF 壳）；新增 `--workbench-save-smoke`：在临时场景副本上验证 改名→脏标记→保存（DesignerWriter 写回 designer 文件并清脏）→撤销→重做 全链路，实测 `PASS workbench ready nodes=10 selected=room editorReadyMs=6982 saveVerified=True backend="WebGPU"`；修复工作台冒烟定时器 250ms 重入；Desktop 测试 14/14；CI workbench 冒烟改用临时场景副本并校验 `saveVerified=True`。
- 新增 M10 阶段验收报告 `docs/milestones/M10-Acceptance-Report-v0.1.md`：列明 M10-A/B/C 完成项、M10-D 剩余项与证据。
- M10-D 收尾：桥接新增 `snapshot.list` / `snapshot.create` / `snapshot.restore` / `audit.list` / `scene.reload`；Desktop 接入 `SnapshotStore` / `CommandLog`，快照、Designer 快照与命令日志统一落在场景目录 `.gloaming/`；工作台新增“快照”“命令审计”底部页签（创建/恢复/刷新、最新在前）、Timeline 关键帧改时间与片段范围裁剪（`moveAnimationKeyframe` / `setAnimationClipRange`）、菜单与命令面板重新加载场景模型；DemoHost 对等实现。
- 新增 `playwright.workbench.config.ts` 与 `tests/e2e/workbench.spec.ts`（5 用例：撤销/重做/保存、快捷键清单、时间线编辑、快照/审计、菜单命令）；`npm run test:e2e:workbench` 本地 5/5 通过，CI 新增 `Workbench interaction checklist E2E (M10-D)` 步骤；Editor 45/45、Desktop 14/14、工作台 Vitest 80/80；M10 契约与验收报告附录更新。
- 新增 M11 Schema v2（ADR-053）：材质 `emissiveStrength` / `clearcoat` / `clearcoatRoughness` / `textures` 五槽，环境 `hdri` / `environmentIntensity` / `rotationY` / `post`（bloom/ao/dof/smaa/vignette/grain）与 `agx`；`SceneSchema.CurrentVersion = 2` 与 v1→v2 迁移；canonical writer / shape validator / 语义校验 / JSON Schema / 生成 TS 类型 / GLB extras 同步；样例、模板、示例升至 v2；基线 GLB SHA 更新为 `bf3ee25e…`、Hello Cube 期望哈希更新。SceneModel 267/267、Gltf 26/26、Cli 54/54、CSharpScene 29/29。
- runtime 消费 Schema v2：材质 clearcoat 升级 `MeshPhysicalMaterial`、`emissiveStrength`、贴图槽加载（colorSpace / uvSet / 按资产+槽位缓存复用）、HDRI（RGBELoader + PMREM）与 IBL 策略（旧 custom+linear 场景保持原样）、`environmentIntensity` / `environmentRotation`、AgX；WebGL2 后处理链（RenderPass → SSAO → Bokeh → UnrealBloom → Vignette/Grain → SMAA → OutputPass）与 `resolvePostSettings` 质量裁剪（WebGPU 保持直接路径）；根 Vitest 7 文件 73/73。
- 预算画像（D28）：`interactive` 默认 1500 draw calls / 1.5M triangles / 256 MiB；`low` 300 / 300k / 64 MiB；`cinematic` 4000 / 4M / 512 MiB；`gloaming budget --profile` 与报告 `profile` 字段；M1-E 预算契约同步；Budget 29/29、CLI 54/54。
- 编辑器/工作台接入 v2 字段：材质 `emissiveStrength` / `clearcoat` / `clearcoatRoughness` 命令与 Details 输入；World Settings 支持 AgX、HDRI、`environmentIntensity`、`rotationY`；快照 DTO 携带材质贴图槽摘要；Editor 45/45、工作台单测通过、`--workbench-save-smoke` 真机 PASS。
- Gate 0 京都窄巷 v2：新增 `samples/KyotoLaneV2/kyoto-v2.scene.json`（152 节点、149 主体网格、28 带贴图材质）、`tools/generate-gate0-assets.mjs`（7 族 albedo/normal/ORM + `.hdr` 天空）、`tools/upgrade-kyoto-v2.mjs`、viewer 资产解析器与 `tools/gate0-check.mjs`；GLB 确定性 SHA `20f30069…`，Khronos 0 error/0 warning，预算 pass（149/1500 calls），自动检查 149/149 贴图覆盖、浏览器零控制台错误、runtime 纹理约 9.4 MiB；CI 新增 Gate 0 步骤。
- 新增 M11 契约与验收报告 `docs/milestones/M11-Realism-Contract-v0.1.md` / `M11-Acceptance-Report-v0.1.md` 与 ADR-053；M10 契约/报告更新收尾切片附录。
- M12-A：新增 `integrations/catalog.json` 与 README（BlenderNeRF MIT@30e6691d、mcp-for-blender GPL-3.0@ed60f22a 外部进程、Poly Haven / ambientCG CC0 资产源）；CLI `gloaming integrations list|show|verify [--json] [--catalog]` 校验字段/稳定 ID/URL/GPL 不捆绑策略，CI 步骤 `Validate integration catalog`；Cli 测试 57/57。
- M12-B：受管 Blender 安装与隔离：`BlenderLocator` 查找顺序（`GLOAMING_BLENDER` → 受管根 → PATH → Program Files）、`BlenderManagedInstaller`（官方 zip URL 规划、下载解压、SHA-256 校验、幂等复用）、CLI `blender install --version [--home] [--sha256] [--json]`；`BlenderProfile` 将 4 个 `BLENDER_USER_*` 指向项目 `.blender-profile/` 并由 `SystemBlenderProcessRunner` 注入；Blender 测试 21/21；`.blender-profile/` 加入 gitignore。
- M12-C：MCP 新增 `scene_migrate`（强制 `expectedSha256`、输出/原地迁移、返回版本与 `changed`/`backup`），`scene_budget` 支持 `profile`，`scene_mutate` 支持 `agx`；MCP 测试 18/18。
- M12 契约与阶段验收报告（基础切片完成、配方/3DGS/splat 待做）；修复 MCP `scene_describe` 对 schemaVersion 2 的断言。
- M12-D（部分）：	ools/blender-worker.py 新增 hdri-export（Cycles CPU equirect Radiance HDR）与 
erf-capture（环绕相机 NeRF 数据集 ZIP：transforms_train/test.json + PNG 帧）配方；新增 	ools/blender-capture-check.mjs 并在 CI 增加 Blender capture recipes (M12) 步骤；真实 Blender 4.5.10 实跑通过（hdri 3.2s / nerf 4 帧 0.7s）。
- 工作台 World Settings 新增后处理编辑（M11/M14 基础）：快照 world 携带 post（bloom/ao/dof/smaa/vignette/grain），setEnvironment 支持 post 补丁合并/置空清除并通过 SceneValidator 校验，DemoHost 对等实现且灯光预设保留 post；DetailsPanel 提供后处理启用/清除、Bloom 强度/阈值、AO 开关/强度、SMAA、Vignette、Grain 输入；Editor 46/46、工作台 Vitest 测试通过。

### Fixed

- `EditorCommandBus.Execute` 在命令执行后校验失败时回滚该命令，文档不再停留在非法中间状态。
- 移除 CLI `--help` 横幅中的 `(M1-D)` 硬编码切片标签，改为不随里程碑漂移的标题。
- CLI 标准输出/错误固定为 UTF-8（含重定向场景），修复 zh-CN 控制台把署名分隔符 `·` 写成 GBK 字节的问题。

### BREAKING

- 首个契约版本，无旧版本迁移负担；后续不兼容修改必须递增 Schema 版本。