<!-- Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty> -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# GloamingLegend（暮色传说）

面向 three.js 的 C# 场景工具链：用 C# 定义场景结构与组件，导出 glTF 2.0（GLB），由 TypeScript / three.js 运行时渲染与交互。配套 Windows 桌面编辑器（WPF + WebView2 保真视口 + Silk.NET 原生 draft 视口），并通过无头 Blender 服务处理重度几何。目前已通过GloamingLegend制作的成果有：[3d-map-everywhere](https://github.com/karlmoriaty/3d-map-everywhere)

> 快速开始：[docs/guide/quickstart.md](docs/guide/quickstart.md) · 示例：[examples/hello-cube](examples/hello-cube/README.md)

![Interior viewer](tests/visual-baselines/m9-a/gallery.png)

## 平台支持

- **主支持：Windows 11**
- **Windows 10 22H2：best-effort，不承诺兼容修复**（Windows 10 已于 2025-10-14 结束官方支持）
- Linux：v1.0 完成后评估，不进入 v1 承诺
- 移动端编辑器：v1.0 前不做；平板仅保证运行时 best-effort

## 项目状态

**M1-A–F、M2-A–C、M3、M4-A/B/C、M5-A/B/C、M6-A/B/C/D 与 M7-A/B/C/D/E 已完成（M7 收官）；
M8-A/B1/B2/C 已完成（M8 收官）；M9-A/B/C/D/E/F 全部完成；真实 GPU 性能待基准机记录。**

- M1-A：287 测试；M1-B：316；M1-C：341；M1-E：累计 370；M1-F：累计 **374** 个 .NET 测试。
- M1-D：`@gloaminglegend/runtime` WebGL2 运行时、React 19 interior viewer、7 个 runtime 单测与真实 Chromium WebGL2 smoke。
- M1-E：`gloaming budget` 结构预算、首帧/纹理内存实测、退出码 3、Budget 27 个单测（分支覆盖 84.52%）与实测精度 ≤15%。
- M1-F：静态外部 glTF/GLB mesh 节点合入、源世界变换合成、材质覆盖、CLI/watch sourceDirectory 解析与 GL2102 负向测试。
- M2-A：`@gloaminglegend/scene-types`、Schema → TS 类型、interior 节点/材质 ID 常量、生成 diff CI 门禁；Node/Vitest 11/11。
- M2-B：WPF + WebView2 单预览窗口、CLI watch 热重载、`PASS scene ready` smoke、Desktop 7/7 单测；真实 P50/内存指标待基准机记录。
- M2-C：runtime 双后端（WebGPU 动态加载主路径 + WebGL2 自动回退、`GLR3001`/`GLR3002`、`fallbackReason`）；SwiftShader Chromium 与 WebView2 真机 smoke 均记录 `backend=webgpu`；`?backend=webgl2` 强制回归；W07 固定相机截图 diff **0.453% ≤2%** 已由 `test:webgl` 自动断言；真实 GPU 1080p 60fps 待基准机。
- M3：三栏编辑器壳（场景树 / WebView2 视口 / 检查器 / 底部控制台）、`GloamingLegend.Editor` 命令总线（100 步撤销/重做）、Ctrl+K 命令面板、树↔视口选择联动、布局持久化；`--editor-smoke` PASS `editorReadyMs=2304`、`backend=webgpu`；检查器仅内存编辑（M4 写回）。
- M4-A：Designer 写回（Roslyn 生成 `.designer.cs`、`GLOAMINGLEGEND-HASH`、hash 冲突拦截、写前快照、原子写入）；样例迁移后 GLB SHA-256 不变（`7cf84d63…15a2`），第二次写回字节一致；CLI `designer write` 与 Desktop Ctrl+S。
- M4-B：`DesignerFileInspector` + `gloaming designer ids` 输出 `designerNodeIds/opaqueNodeIds`；过程式节点自动 opaque（树 60% + “代码生成”标签、检查器只读）；fixture 验证 4 opaque / 1 editable；手改 watch 实测 2.9s（阈值修订为 3.5s）。
- M4-C：`GloamingLegend.Safety` 目录化快照（manifest + scene/designer、自动 50/手动保留、旧快照兼容）、任意恢复与 before-restore、命令日志、快照中心、异常退出提示；AI 四件套 CLI（`snapshot`/`guard verify|rebuild-check`/`audit`）；`guard rebuild-check` 样例 GLB 哈希一致。
- M5-A：Silk.NET.OpenGL 4.3 原生 draft 渲染核心（SharpGLTF GLB、简化 PBR、多灯光、方向光 shadow map、相机/orbit、PNG/stats）；native smoke 542 triangles/135fps，200978-triangle benchmark 250fps；WPF HwndHost/切换留 M5-B，漂移检测留 M5-C。
- M5-B：WPF `HwndHost` 原生视口（延迟创建、airspace 隐藏 WPF HUD、草稿徽标）、保真/草稿分段切换 **851ms <1s**、原生鼠标 orbit/dolly、WebView2 回退；`--native-host-smoke` PASS。
- M5-C：固定相机双后端漂移检测（`?drift=1` 关闭 orbit/隐藏 HTML UI、WebView2/原生截图、DPI 归一、5% 阈值）；`--drift-smoke` PASS **14.412% warning=True**，报告与 PNG 生成。
- M6-A：`GloamingLegend.Assets` 资产库（`assets/library/assets.json`、GUID、SHA-256、GLB/自包含 glTF 导入、幂等 manifest）、`GeometryRef.assetId`、`gloaming asset import|list|verify`、`GL6001` 缺失引用、Desktop 资产浏览器；100 资产导入 4/4 单测。
- M6-B：gltf-transform 优化管线（dedup/prune/meshopt/instance、可选 KTX2）、`asset optimize` 与 Desktop 优化动作、`glb/<guid>/variants/<profile>.glb`、runtime `MeshoptDecoder`；样例 **20,548 → 11,464 bytes（-44.21%）**，固定相机截图 diff **1.57% ≤2%**；Assets 5/5、CLI 37/37。
- M6-C：基础 PBR 材质编辑器（检查器可编辑 baseColor/metallic/roughness/emissive/doubleSided/alphaMode/alphaCutoff，命令撤销/重做、Designer 写回）、glTF KHR 扩展白名单与 `GL7001` 告警（不阻断）；写回前后 GLB SHA 一致、材质截图 diff **0%**；Editor 14/14、Gltf 21/21、Designer 6/6、CLI 37/37。
- M6-D：纹理治理（`tools/asset-textures.mjs` 扫描尺寸/格式/字节/SHA-256、`GL8001` 4K+ 告警、`GL8002` 重复纹理、`GL8003` 不支持格式）、`asset textures` 与 `asset optimize --texture-max/--texture-format`（WebP）、Desktop 纹理摘要；4096→2048 WebP 压缩 **-95.83%**；Assets 6/6、CLI 38/38；KTX2 按契约明确降级。
- M7-A：Blender 无头工作器（env/PATH/常见目录探测、`--factory-startup`、job/result v1、进程隔离/超时/日志）、`gloaming blender probe|run`；真实 Blender 4.5.10 空跑 3.7s，Blender 11/11。
- M7-B：Blender 配方 `normalize`（修改器/变换/米制/底部中心原点/snake_case）、`boolean`（union/difference + 非流形 BL7101）、`material-cleanup`（未使用槽/重复材质合并/`mat_` 命名）；真实 Blender 4.5.10 golden 3/3，CI 缓存并下载 Blender 4.5.10。
- M7-C：Decimate LOD 链（interior 2 档/map 3 档/small 跳过，L1 44.98%、命中率 100%）、UV 展开 + Cycles baseColor 烘焙（512 golden、纹理嵌入）、L0 截图 diff 0%；真实 Blender 4.5.10 golden 5/5。
- M7-D：Blender 作业编排（四要素内容哈希缓存、`blender batch` 1–4 并行、非确定性失败重试 1 次、取消 ≤2s、batch-report）、`asset variant add`；真实二次构建命中率 **100%**；Blender 15/15、CLI 38/38。
- M7-E：碰撞代理（室内凸包、地图可走面 trimesh + 障碍凸包、chunk ≤20k、BVH 偏差中位数 <5cm）与 `polycount`（目标面数误差 ≤10%）；命名 `_col_convex`/`_col_trimesh` + extras；真实 Blender 4.5.10 golden 8/8。
- M8-A：3 套光照/环境预设（studio/sunset/night，tone mapping/曝光/程序化 IBL）、Desktop 下拉 + 可撤销命令、`lighting preset` CLI；默认 GLB 哈希不变，三套截图 luma 40.8/48.5/19.2；切换 <0.5s 未达（当前走热重载 ~2.9s）。
- M8-B1：动画数据模型（clip/track/keyframe，translation/rotation/scale）、glTF 动画导出、runtime AnimationController（play/pause/resume/seek/stop）与动态 applyLighting；SceneModel 248/248、Gltf 25/25、runtime 26/26；4 轨时间轴留 M8-B2。
- M8-B2：Desktop 4 轨时间轴（播放/暂停/停止/seek、播放头）、clip trim 与关键帧时间拖动（可撤销）、`--timeline-smoke`（tracks=4、P50 **30ms**）；Editor 16/16。
- M8-C：3 套 Starter 模板（gallery/product/street）、`template list|new` CLI、Desktop 模板入口（新实例打开）；3 套 validate/build 与截图（luma 112.5/67.2/36.1），new→build **1s**；CLI 39/39。
- M9-A：提交基线视觉回归（7 组，diff **0%**，缺基线失败）与场景 Lint（GL9001–GL9005、`--json`/`--strict`）；CLI 41/41；CI Scene lint + Visual regression。
- M9-B：Schema 迁移链（legacy v0→v1）、读取时内存自动迁移、`migrate` CLI（默认 `.migrated.json`/in-place 备份/幂等）；SceneModel 252/252、CLI 43/43。
- M9-C：`gloaming edit`（4 类操作、`expectedSha256`、`dry-run`、BeforeAiWrite 快照）与 MCP stdio 服务（describe/mutate/lint/screenshot/budget）；CLI 54/54、MCP 17/17；ADR-047。
- M9-D：视口增强（9 槽相机书签、两点测量、单平面剖切）；
  runtime 20/20、E2E 5/5；sidecar `.gloaming/viewport`；ADR-048。
- M9-E：文档与示例（快速开始/API/FAQ/迁移/配方指南 + hello-cube/interior-tour）；
  validate:docs 121 文件/291 链接 0 死链；ADR-049。
- M9-F：公开发布包（LICENSE/NOTICE/AUTHORS、0.5.0、970 文件、SHA256SUMS）与 Win10 检查表；
  `package:release` / `validate:release`；ADR-050。
- CI 强制 SceneModel 与 Budget 分支覆盖率 ≥80%；JSON/C# 的托管/AOT GLB 保持 M1-A SHA-256。
- 首个 dogfood 场景：`interior-moodboard-3d` 复刻（内容工时 60–100h，与 M1/M2 并行，不占 2460h）。
- 发布节奏：v0.5 起公开（Apache-2.0）。

## 场景管线（M1-A–F / M2-A–C / M3 / M4-A/B/C / M5-A/B/C / M6-A/B/C/D / M7-A/B/C/D/E / M8-A/B1/B2/C / M9-A/B/C/D/E/F）

```text
.scene.cs → AOT CLI → 托管 SceneHost（Roslyn）→ canonical JSON → SceneModel
.scene.json → external glTF/GLB static mesh merge ──────↗
    → SharpGLTF 导出 → GLB + 回读 + Khronos validator + budget.json
    ↳ watch：主输入变化 → 防抖 → 串行重建 → 原子替换
    ↳ runtime：GLB → @gloaminglegend/runtime → WebGPU / WebGL2 → interior viewer + stats
    ↳ types：scene.schema.json → @gloaminglegend/scene-types
    ↳ desktop：WPF 三栏编辑器 + WebView2 → CLI watch --model-output → preview / model
    ↳ designer：可视化编辑 → Roslyn 写回 .designer.cs → watch → GLB + model
```

| 路径 | 内容 |
| --- | --- |
| `src/GloamingLegend.SceneModel/` | POCO、SceneDefinition、Builder、严格校验、canonical JSON |
| `src/GloamingLegend.Gltf/` | SharpGLTF 导出、内置/外部静态几何、namespaced extras |
| `src/GloamingLegend.Budget/` | GLB 结构预算、纹理内存估算、预算/实测对比 JSON |
| `src/GloamingLegend.SceneHost/` | 单文件 Roslyn 编译、缓存、可卸载程序集与场景执行 |
| `src/GloamingLegend.Cli/` | `gloaming` CLI、budget/watch/inspect、子进程编排、Native AOT |
| `src/GloamingLegend.Editor/` | SceneDocument store、100 步命令总线、场景树/检查器投影、布局设置 |
| `src/GloamingLegend.Designer/` | `.designer.cs` Roslyn 生成、hash 冲突检测、快照与原子写入 |
| `src/GloamingLegend.Safety/` | 目录化快照/恢复、命令日志、审计日志、生成物 hash 与 session guard |
| `src/GloamingLegend.NativePreview/` | Silk.NET.OpenGL 原生 draft 渲染、GLB 加载、阴影/相机/benchmark |
| `src/GloamingLegend.Assets/` | 资产库 manifest、GUID、GLB/自包含 glTF 导入、assetId 解析、meshopt 变体优化、纹理治理报告 |
| `src/GloamingLegend.Blender/` | Blender 探测、无头进程隔离、job/result v1 与日志 |
| `packages/runtime/` | framework-independent three.js WebGPU/WebGL2 runtime |
| `packages/scene-types/` | Schema 生成的 TypeScript 类型与 interior 场景/节点/材质 ID |
| `apps/interior-viewer/` | React 19 + Vite + Redux Toolkit 场景检视台 |
| `apps/GloamingLegend.Desktop/` | WPF 三栏编辑器、WebView2 保真视口、命令面板、材质编辑与编辑器 smoke |
| `samples/InteriorScene/` | `interior.scene.cs` + canonical `interior.scene.json` |
| `schemas/scene.schema.json` | JSON Schema 2020-12（`schemaVersion = 1`） |
| `tests/` | C# xUnit、watch 进程测试、runtime/typegen/Budget/Desktop 测试、Playwright E2E |
| `tools/validate-scene.mjs` | Ajv 2020 Schema 独立校验（Node 24） |
| `tools/validate-glb.mjs` | Khronos glTF Validator 封装（Node 24） |

### CLI 用法

```text
gloaming validate <scene.json|scene.cs> [--format text|json]
    [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming inspect <scene.json|scene.cs> --output <model.json>
    [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming build <scene.json|scene.cs> --output <scene.glb>
    [--diagnostics <diagnostics.json>] [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming watch <scene.json|scene.cs> --output <scene.glb>
    [--model-output <model.json>] [--cache-dir <path>] [--scene-timeout <seconds>] [--debounce-ms <50-10000>]

gloaming designer write <scene.cs> --input <model.json>
    [--snapshot-dir <path>] [--create]

gloaming designer ids <scene.cs> [--input <model.json>] [--output <ids.json>]
    [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming snapshot list|create|restore <scene.cs> [--root <path>]
    [--reason <manual|before-ai-write|before-restore|before-write>] [--snapshot <id>]

gloaming audit append|list [--task <id>] [--file <path>] [--log <path>]
    [--before-hash <sha>] [--after-hash <sha>] [--limit <n>]

gloaming guard verify|rebuild-check <scene.cs|artifact>
    [--expected <sha>] [--expected-glb <sha>] [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming budget <scene.glb> --output <budget.json>
    [--runtime-stats <runtime-stats.json>]
    [--max-draw-calls 150] [--max-triangles 500000]
    [--max-texture-mib 128] [--max-first-frame-ms 3000]
```

退出码：`0` 成功或用户停止 watch；`1` 输入、编译或语义校验失败；`2` 用法、I/O、宿主执行或超时失败；`3` 仅表示 budget 报告已生成但存在预算警告。
构建使用同目录临时文件 + 原子替换，失败不会破坏上一份成功产物。

budget 始终输出结构 draw calls/三角形/纹理内存；“实测”字段来自 runtime stats 的 `drawCalls`/`triangles`/`textureBytes`/`firstFrameMs`。无实测时首帧标记 `uncalibrated`，不会伪装通过真机阈值。

watch 默认 500ms trailing-edge 防抖，串行重建并合并构建期间变化。初始/后续构建失败会保留旧 GLB 并继续监听；删除后可重建恢复。Ctrl+C/Ctrl+Break 正常退出并终止在途 SceneHost 进程树。

C# 输入需要 .NET 10 SDK，并由随 CLI 发布的 `scene-host/` 托管负载编译。默认缓存为 `cache/scene-csharp`，可用 `--cache-dir` 或 `GLOAMING_CACHE_DIR` 覆盖；`GLOAMING_SCENE_HOST` 用于非标准部署和测试。

**安全边界：`.scene.cs` 是以当前用户权限运行的受信任代码，SceneHost 不是沙箱。** 不支持自定义 `.csproj`、额外 NuGet、多文件编译、依赖递归监听或 WebSocket 热更。

### 类型生成（M2-A）

```bash
npm ci
npm --prefix packages/scene-types ci
npm run generate:types
npm run typecheck:examples
npm --prefix packages/scene-types run build
```

生成物位于 `packages/scene-types/src/generated/`，已提交 Git；修改 Schema 后必须重新生成并通过 CI diff 门禁。

### 构建与测试

```bash
dotnet restore GloamingLegend.slnx --locked-mode
dotnet build GloamingLegend.slnx -c Release
dotnet test GloamingLegend.slnx -c Release

# 行/分支覆盖率（排除 System.Text.Json source-gen 生成代码）
dotnet test GloamingLegend.slnx -c Release --settings tests/coverlet.runsettings `
  --collect:"XPlat Code Coverage" --results-directory artifacts/coverage

# 重建样例 canonical JSON（输出应与仓库样例字节一致）
dotnet run --project samples/InteriorScene -c Release -- <output.scene.json>

# 从 C# 场景直接构建 GLB
dotnet exec src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll build `
  samples/InteriorScene/interior.scene.cs --output artifacts/interior.glb

# Khronos GLB 合规校验
npm ci
node tools/validate-glb.mjs <scene.glb> [report.json]

# Native AOT 发布（Windows，需 VS2022 C++ 桌面开发负载）
dotnet publish src/GloamingLegend.Cli/GloamingLegend.Cli.csproj -c Release -r win-x64 --self-contained true -o artifacts/aot
```

### 已知边界

- `external` 几何只参与 Schema 与资源校验，导出返回 `GL2101`；GLB 不是 SceneModel 的可逆事实源（反向导入归 F14）。
- 坐标固定右手 Y-up、米、弧度、xyzw 四元数；四元数不静默归一，缩放仅允许正值。
- C# 场景可包含时间、随机数或 I/O；只有纯样例保证跨次 hash 一致，不对任意 C# 做纯度承诺。
- watch 只监听主输入文件，不推送浏览器，不提供结构化 JSON 流协议。
- budget 的 draw calls/三角形按 GLB 结构计数；含 culling、阴影 pass 或纹理驱动细节时与 runtime 实测可能有差异，CI 要求 ≤15%。
- 外部几何只导入选中的静态 TRIANGLES mesh；不导入外部层级、灯光、相机、动画、skin/morph。`.gltf` 外部资源解析依赖 SharpGLTF。
- SharpGLTF 的 extras JSON DOM 存在 IL2026/IL2104/IL3053 分析警告，CLI 中显式抑制并以 AOT 真实执行 + validator 作为运行验收。

## 文档

- [PRD v0.4.1](docs/GloamingLegend-PRD-v0.4.md)
- [决策清单 v0.2.1](docs/GloamingLegend-Decisions-v0.2.md)
- [M1-A 实现契约](docs/milestones/M1-A-Implementation-Contract-v0.1.md) / [验收报告](docs/milestones/M1-A-Acceptance-Report-v0.1.md)
- [M1-B C# 输入契约](docs/milestones/M1-B-CSharp-Input-Contract-v0.1.md) / [验收报告](docs/milestones/M1-B-Acceptance-Report-v0.1.md)
- [M1-C watch 契约](docs/milestones/M1-C-Watch-Contract-v0.1.md) / [验收报告](docs/milestones/M1-C-Acceptance-Report-v0.1.md)
- [M1-D runtime 契约](docs/milestones/M1-D-Runtime-Contract-v0.1.md) / [验收报告](docs/milestones/M1-D-Acceptance-Report-v0.1.md)
- [M1-E budget 契约](docs/milestones/M1-E-Budget-Contract-v0.1.md) / [验收报告](docs/milestones/M1-E-Acceptance-Report-v0.1.md)
- [M1-F 外部几何契约](docs/milestones/M1-F-External-Geometry-Contract-v0.1.md) / [验收报告](docs/milestones/M1-F-Acceptance-Report-v0.1.md)
- [M2 路线图](docs/milestones/M2-Roadmap.md)
- [M2-A 类型生成契约](docs/milestones/M2-A-Type-Generation-Contract-v0.1.md) / [验收报告](docs/milestones/M2-A-Acceptance-Report-v0.1.md)
- [M2-B WebView2 契约](docs/milestones/M2-B-WebView2-HotReload-Contract-v0.1.md) / [验收报告](docs/milestones/M2-B-Acceptance-Report-v0.1.md)
- [M2-C WebGPU 契约](docs/milestones/M2-C-WebGPU-Contract-v0.1.md) / [验收报告](docs/milestones/M2-C-Acceptance-Report-v0.1.md)
- [M3 编辑器内核契约](docs/milestones/M3-Editor-Core-Contract-v0.1.md) / [验收报告](docs/milestones/M3-Acceptance-Report-v0.1.md)
- [M4-A Designer 写回契约](docs/milestones/M4-A-Designer-Writeback-Contract-v0.1.md) / [验收报告](docs/milestones/M4-A-Acceptance-Report-v0.1.md)
- [M4-B 代码→模型契约](docs/milestones/M4-B-Code-to-Model-Contract-v0.1.md) / [验收报告](docs/milestones/M4-B-Acceptance-Report-v0.1.md)
- [M4-C 同步安全契约](docs/milestones/M4-C-Sync-Safety-Contract-v0.1.md) / [验收报告](docs/milestones/M4-C-Acceptance-Report-v0.1.md)
- [M5-A 原生渲染契约](docs/milestones/M5-A-Native-Renderer-Contract-v0.1.md) / [验收报告](docs/milestones/M5-A-Acceptance-Report-v0.1.md)
- [M5-B 原生宿主契约](docs/milestones/M5-B-Native-Host-Contract-v0.1.md) / [验收报告](docs/milestones/M5-B-Acceptance-Report-v0.1.md)
- [M5-C 漂移检测契约](docs/milestones/M5-C-Drift-Detection-Contract-v0.1.md) / [验收报告](docs/milestones/M5-C-Acceptance-Report-v0.1.md)
- [ADR-015：M1-A 场景管线初始实现契约](docs/adr/ADR-015-M1A-Scene-Pipeline.md)
- [ADR-016：托管 SceneHost 子进程](docs/adr/ADR-016-CSharp-SceneHost.md)
- [ADR-017：watch 串行重建状态机](docs/adr/ADR-017-Watch-Serial-Rebuild.md)
- [ADR-018：WebGL2 runtime](docs/adr/ADR-018-WebGL2-Runtime.md)
- [ADR-019：版权署名与标识规范](docs/adr/ADR-019-Copyright-and-Identity-Conventions.md)
- [ADR-020：预算报告结构与实测口径](docs/adr/ADR-020-Budget-Report.md)
- [ADR-021：外部静态几何合入](docs/adr/ADR-021-External-Geometry-Merge.md)
- [ADR-022：Scene Schema TypeScript 类型生成](docs/adr/ADR-022-Scene-Type-Generation.md)
- [ADR-023：WebView2 预览宿主](docs/adr/ADR-023-WebView2-Preview-Host.md)
- [ADR-024：WebGPU 主路径与 WebGL2 自动回退](docs/adr/ADR-024-WebGPU-Renderer-Backends.md)
- [ADR-025：三栏编辑器壳与命令总线](docs/adr/ADR-025-Editor-Core.md)
- [ADR-026：Designer 文件写回](docs/adr/ADR-026-Designer-Writeback.md)
- [ADR-027：代码→模型 provenance 与 opaque 标记](docs/adr/ADR-027-Code-to-Model-Provenance.md)
- [ADR-028：快照安全、命令审计与 AI 写生成物护栏](docs/adr/ADR-028-Snapshot-Safety-AI-Guardrails.md)
- [ADR-029：原生 draft 渲染核心](docs/adr/ADR-029-Native-Draft-Renderer.md)
- [ADR-030：原生视口宿主与保真/草稿切换](docs/adr/ADR-030-Native-Host-Switch.md)
- [ADR-031：双后端固定相机漂移检测](docs/adr/ADR-031-Drift-Detection.md)
- [D21 版权署名与标识拍板记录](docs/D21-Copyright-Identity-Open-Decisions.md)

## 命名与包

- CLI：`gloaming`（通过 NuGet / dotnet tool 发布）
- npm scope：`@gloaminglegend/*`（运行时包 `@gloaminglegend/runtime`）
- NuGet：`GloamingLegend.*`

## 许可证

Apache-2.0（公开发布时提供 `LICENSE` 与 `NOTICE`）。

## 作者

karlmoriaty · 3070687583@qq.com · https://github.com/karlmoriaty
