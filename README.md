# GloamingLegend（暮色传说）

面向 three.js 的 C# 场景工具链：用 C# 定义场景结构与组件，导出 glTF 2.0（GLB），由 TypeScript / three.js 运行时渲染与交互。配套 Windows 桌面编辑器（WPF + WebView2 保真视口 + Silk.NET 原生 draft 视口），并通过无头 Blender 服务处理重度几何。

## 平台支持

- **主支持：Windows 11**
- **Windows 10 22H2：best-effort，不承诺兼容修复**（Windows 10 已于 2025-10-14 结束官方支持）
- Linux：v1.0 完成后评估，不进入 v1 承诺
- 移动端编辑器：v1.0 前不做；平板仅保证运行时 best-effort

## 项目状态

**M1-A 场景管线已完成；完整 M1 仍在进行。**

- 决策：20 / 20 已拍板；M1-A 的 C01–C14 已于 2026-12-06 全部确认。
- M1-A 验收：287 个测试全部通过；SceneModel 行覆盖率 98.11%、分支覆盖率 97.59%（排除 source-gen 生成代码）；样例 GLB 通过 Khronos validator（0 error / 0 warning）；win-x64 Native AOT 与托管构建产出字节一致。
- 首个 dogfood 场景：`interior-moodboard-3d` 复刻（内容工时 60–100h，与 M1/M2 并行，不占 2460h）。
- 发布节奏：v0.5 起公开（Apache-2.0）。
- 网页预览仅为视觉设计展示，不代表 runtime 或交互功能已经实现。

## M1-A 场景管线

```text
C# Builder / canonical JSON → SceneModel POCO → 严格校验 + 确定性序列化
    → SharpGLTF 导出 → GLB + 回读 + Khronos validator
```

| 路径 | 内容 |
| --- | --- |
| `src/GloamingLegend.SceneModel/` | POCO、Builder、严格校验（GL1xxx 诊断）、canonical JSON |
| `src/GloamingLegend.Gltf/` | SharpGLTF 导出、box/plane/sphere 内置几何、namespaced extras |
| `src/GloamingLegend.Cli/` | `gloaming` CLI，win-x64 Native AOT 发布 |
| `samples/InteriorScene/` | C# Builder 样例 + canonical `interior.scene.json` |
| `schemas/scene.schema.json` | JSON Schema 2020-12 机器可读契约（`schemaVersion = 1`） |
| `tests/` | xUnit 测试与 coverlet 分支覆盖率配置 |
| `tools/validate-scene.mjs` | Ajv 2020 Schema 独立校验（Node 24） |
| `tools/validate-glb.mjs` | Khronos glTF Validator 封装（Node 24） |

### CLI 用法

```text
gloaming validate <scene.scene.json> [--format text|json]
gloaming build <scene.scene.json> --output <scene.glb> [--diagnostics <diagnostics.json>]
```

退出码：`0` 成功；`1` 输入/JSON/Schema/资源/语义校验失败；`2` 用法错误、I/O 或导出执行失败。
`build` 先完整校验再生成 GLB，使用同目录临时文件 + 原子替换，失败不会破坏上一份成功产物。
本切片不提供 `watch`，也不直接编译 `.scene.cs`（见实现契约偏离 D-M1A-01/02）。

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

# Khronos GLB 合规校验
npm ci
node tools/validate-glb.mjs <scene.glb> [report.json]

# Native AOT 发布（Windows，需 VS2022 C++ 桌面开发负载）
dotnet publish src/GloamingLegend.Cli/GloamingLegend.Cli.csproj -c Release -r win-x64 --self-contained true -o artifacts/aot
```

### 已知边界

- `external` 几何只参与 Schema 与资源校验，导出返回 `GL2101`；GLB 不是 SceneModel 的可逆事实源（反向导入归 F14）。
- 坐标固定右手 Y-up、米、弧度、xyzw 四元数；四元数不静默归一，缩放仅允许正值。
- SharpGLTF 的 extras JSON DOM 存在 IL2026/IL2104/IL3053 分析警告，CLI 中显式抑制并以 AOT 真实执行 + validator 作为运行验收（详见验收报告）。

## 文档

- [PRD v0.4](docs/GloamingLegend-PRD-v0.4.md)
- [决策清单 v0.2](docs/GloamingLegend-Decisions-v0.2.md)
- [M1-A 实现契约 v0.1](docs/milestones/M1-A-Implementation-Contract-v0.1.md)
- [M1-A 验收报告 v0.1](docs/milestones/M1-A-Acceptance-Report-v0.1.md)
- [ADR-015：M1-A 场景管线初始实现契约](docs/adr/ADR-015-M1A-Scene-Pipeline.md)

## 命名与包

- CLI：`gloaming`（通过 NuGet / dotnet tool 发布）
- npm scope：`@gloaminglegend/*`（运行时包 `@gloaminglegend/runtime`）
- NuGet：`GloamingLegend.*`

## 许可证

Apache-2.0（公开发布时提供 `LICENSE` 与 `NOTICE`）。

## 作者

karlmoriaty · 3070687583@qq.com
