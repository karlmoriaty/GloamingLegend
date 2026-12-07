<!-- Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty> -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# GloamingLegend（暮色传说）

面向 three.js 的 C# 场景工具链：用 C# 定义场景结构与组件，导出 glTF 2.0（GLB），由 TypeScript / three.js 运行时渲染与交互。配套 Windows 桌面编辑器（WPF + WebView2 保真视口 + Silk.NET 原生 draft 视口），并通过无头 Blender 服务处理重度几何。

## 平台支持

- **主支持：Windows 11**
- **Windows 10 22H2：best-effort，不承诺兼容修复**（Windows 10 已于 2025-10-14 结束官方支持）
- Linux：v1.0 完成后评估，不进入 v1 承诺
- 移动端编辑器：v1.0 前不做；平板仅保证运行时 best-effort

## 项目状态

**M1-A 至 M1-D 已完成；完整 M1 剩余预算报告与外部几何补偿。**

- M1-A：287 测试；M1-B：316；M1-C：341（含 25 个真实 watch 测试）。
- M1-D：`@gloaminglegend/runtime` WebGL2 运行时、React 19 interior viewer、7 个 runtime 单测与真实 Chromium Playwright E2E。
- CI 强制 SceneModel 分支覆盖率 ≥80%；JSON/C# 的托管/AOT GLB 保持 M1-A SHA-256。
- 首个 dogfood 场景：`interior-moodboard-3d` 复刻（内容工时 60–100h，与 M1/M2 并行，不占 2460h）。
- 发布节奏：v0.5 起公开（Apache-2.0）。

## 场景管线（M1-A 至 M1-D）

```text
.scene.cs → AOT CLI → 托管 SceneHost（Roslyn）→ canonical JSON → SceneModel
.scene.json ────────────────────────────────────────↗
    → SharpGLTF 导出 → GLB + 回读 + Khronos validator
    ↳ watch：主输入变化 → 防抖 → 串行重建 → 原子替换
    ↳ runtime：GLB → @gloaminglegend/runtime → WebGL2 → interior viewer
```

| 路径 | 内容 |
| --- | --- |
| `src/GloamingLegend.SceneModel/` | POCO、SceneDefinition、Builder、严格校验、canonical JSON |
| `src/GloamingLegend.Gltf/` | SharpGLTF 导出、内置几何、namespaced extras |
| `src/GloamingLegend.SceneHost/` | 单文件 Roslyn 编译、缓存、可卸载程序集与场景执行 |
| `src/GloamingLegend.Cli/` | `gloaming` CLI、watch 状态机、子进程编排、Native AOT |
| `packages/runtime/` | framework-independent three.js WebGL2 runtime |
| `apps/interior-viewer/` | React 19 + Vite + Redux Toolkit 场景检视台 |
| `samples/InteriorScene/` | `interior.scene.cs` + canonical `interior.scene.json` |
| `schemas/scene.schema.json` | JSON Schema 2020-12（`schemaVersion = 1`） |
| `tests/` | C# xUnit、watch 进程测试、runtime 单测、Playwright E2E |
| `tools/validate-scene.mjs` | Ajv 2020 Schema 独立校验（Node 24） |
| `tools/validate-glb.mjs` | Khronos glTF Validator 封装（Node 24） |

### CLI 用法

```text
gloaming validate <scene.json|scene.cs> [--format text|json]
    [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming build <scene.json|scene.cs> --output <scene.glb>
    [--diagnostics <diagnostics.json>] [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming watch <scene.json|scene.cs> --output <scene.glb>
    [--cache-dir <path>] [--scene-timeout <seconds>] [--debounce-ms <50-10000>]
```

退出码：`0` 成功或用户停止 watch；`1` 输入、编译或语义校验失败；`2` 用法、I/O、宿主执行或超时失败。
构建使用同目录临时文件 + 原子替换，失败不会破坏上一份成功产物。

watch 默认 500ms trailing-edge 防抖，串行重建并合并构建期间变化。初始/后续构建失败会保留旧 GLB 并继续监听；删除后可重建恢复。Ctrl+C/Ctrl+Break 正常退出并终止在途 SceneHost 进程树。

C# 输入需要 .NET 10 SDK，并由随 CLI 发布的 `scene-host/` 托管负载编译。默认缓存为 `cache/scene-csharp`，可用 `--cache-dir` 或 `GLOAMING_CACHE_DIR` 覆盖；`GLOAMING_SCENE_HOST` 用于非标准部署和测试。

**安全边界：`.scene.cs` 是以当前用户权限运行的受信任代码，SceneHost 不是沙箱。** 不支持自定义 `.csproj`、额外 NuGet、多文件编译、依赖递归监听或 WebSocket 热更。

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
- SharpGLTF 的 extras JSON DOM 存在 IL2026/IL2104/IL3053 分析警告，CLI 中显式抑制并以 AOT 真实执行 + validator 作为运行验收。

## 文档

- [PRD v0.4.1](docs/GloamingLegend-PRD-v0.4.md)
- [决策清单 v0.2.1](docs/GloamingLegend-Decisions-v0.2.md)
- [M1-A 实现契约](docs/milestones/M1-A-Implementation-Contract-v0.1.md) / [验收报告](docs/milestones/M1-A-Acceptance-Report-v0.1.md)
- [M1-B C# 输入契约](docs/milestones/M1-B-CSharp-Input-Contract-v0.1.md) / [验收报告](docs/milestones/M1-B-Acceptance-Report-v0.1.md)
- [M1-C watch 契约](docs/milestones/M1-C-Watch-Contract-v0.1.md) / [验收报告](docs/milestones/M1-C-Acceptance-Report-v0.1.md)
- [M1-D runtime 契约](docs/milestones/M1-D-Runtime-Contract-v0.1.md) / [验收报告](docs/milestones/M1-D-Acceptance-Report-v0.1.md)
- [ADR-015：M1-A 场景管线初始实现契约](docs/adr/ADR-015-M1A-Scene-Pipeline.md)
- [ADR-016：托管 SceneHost 子进程](docs/adr/ADR-016-CSharp-SceneHost.md)
- [ADR-017：watch 串行重建状态机](docs/adr/ADR-017-Watch-Serial-Rebuild.md)
- [ADR-018：WebGL2 runtime](docs/adr/ADR-018-WebGL2-Runtime.md)
- [ADR-019：版权署名与标识规范](docs/adr/ADR-019-Copyright-and-Identity-Conventions.md)
- [D21 版权署名与标识拍板记录](docs/D21-Copyright-Identity-Open-Decisions.md)

## 命名与包

- CLI：`gloaming`（通过 NuGet / dotnet tool 发布）
- npm scope：`@gloaminglegend/*`（运行时包 `@gloaminglegend/runtime`）
- NuGet：`GloamingLegend.*`

## 许可证

Apache-2.0（公开发布时提供 `LICENSE` 与 `NOTICE`）。

## 作者

karlmoriaty · 3070687583@qq.com · https://github.com/karlmoriaty
