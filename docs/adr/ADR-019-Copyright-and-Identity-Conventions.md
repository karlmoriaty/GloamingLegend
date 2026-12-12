# ADR-019：版权署名与标识命名规范

- 状态：已接受（2026-12-07 作者确认 O1–O5）
- 日期：2026-12-07
- 决策来源：D21（作者 2026-12-07 提议）
- 相关：D4（v0.5 公开）、D5（Apache-2.0）、D19（AI 写生成物护栏）、ADR-015（确定性哈希基线）

## 背景

项目以 Apache-2.0 开源（D5）、v0.5 起公开（D4），但 LICENSE / NOTICE 尚未落地。作者提议加强版权意识：在特定代码场景注释身份信息（`karlmoriaty / karlmoriaty@gmail.com / 3070687583@qq.com / https://github.com/karlmoriaty`），并在部分函数 / 变量名中使用 `karl001` / `karl101` / `karl1001` / `karl101011` / `moriaty1101()` 风格标识。

约束：canonical JSON 字段、GLB 节点 / 材质 / 相机命名与 `gloamingLegend` extras 结构是契约，托管与 AOT 构建的 GLB 字节一致性（M1-A 基线 SHA-256 `7cf84d63…15a2`）是验收项。署名方式不得破坏确定性与兼容性，也不得让标识命名劣化可读性。

## 决策

### 1. 身份与公开联系方式

完整身份四元组：

```text
karlmoriaty / karlmoriaty@gmail.com / 3070687583@qq.com / https://github.com/karlmoriaty
```

**完整四元组只强制出现在 `NOTICE` 与 `AUTHORS`**（v0.5 公开前落地）。本 ADR、D21 决策记录等规范文本引用该四元组不受此限制。

其他允许位置使用短署名：

```text
karlmoriaty · 3070687583@qq.com · https://github.com/karlmoriaty
```

适用位置：

1. `gloaming --version` / `--help` banner；
2. 各 `package.json` 的 `author` 字段与 `.csproj` 的 `<Authors>` / `<Copyright>`；
3. README / 当前活动文档的作者行。

`3070687583@qq.com` 为 package 主联系人；Gmail 仅进入 NOTICE / AUTHORS，避免在两个邮箱之外重复扩大公开面。作者已确认接受公开邮箱。

### 2. 源文件头（短格式，固定 allowlist）

机器可读 allowlist 为 `tools/license-header.manifest.json`，当前覆盖 40 个文件：

```text
src/GloamingLegend.Cli/Program.cs
src/GloamingLegend.Cli/SafetyCli.cs
src/GloamingLegend.SceneModel/SceneDocument.cs
src/GloamingLegend.Gltf/GltfExporter.cs
src/GloamingLegend.Gltf/ExternalGeometry.cs
src/GloamingLegend.Budget/GlbBudgetAnalyzer.cs
src/GloamingLegend.Safety/SnapshotStore.cs
src/GloamingLegend.Safety/CommandLog.cs
src/GloamingLegend.Safety/AuditLog.cs
src/GloamingLegend.Safety/ArtifactGuard.cs
src/GloamingLegend.NativePreview/NativeScene.cs
src/GloamingLegend.NativePreview/GlbSceneLoader.cs
src/GloamingLegend.NativePreview/NativePreviewRenderer.cs
src/GloamingLegend.NativePreview/NativeBenchmark.cs
src/GloamingLegend.NativePreview/PngWriter.cs
apps/GloamingLegend.NativePreview.Smoke/Program.cs
apps/GloamingLegend.Desktop/NativeViewportHost.cs
apps/GloamingLegend.Desktop/DriftAnalyzer.cs
src/GloamingLegend.Assets/AssetLibrary.cs
src/GloamingLegend.Cli/AssetsCli.cs
apps/GloamingLegend.Desktop/AssetBrowserWindow.xaml.cs
src/GloamingLegend.Designer/DesignerWriteException.cs
src/GloamingLegend.Designer/DesignerCodeGenerator.cs
src/GloamingLegend.Designer/DesignerWriter.cs
src/GloamingLegend.Designer/DesignerFileInspector.cs
src/GloamingLegend.Editor/SceneDocumentStore.cs
src/GloamingLegend.Editor/EditorCommandBus.cs
src/GloamingLegend.Editor/SceneTreeBuilder.cs
src/GloamingLegend.Editor/EditorLayoutSettings.cs
src/GloamingLegend.Editor/CommandRegistry.cs
src/GloamingLegend.Editor/InspectorModel.cs
src/GloamingLegend.Editor/Commands/RenameNodeCommand.cs
src/GloamingLegend.Editor/Commands/SetNodeTransformCommand.cs
src/GloamingLegend.Editor/Commands/SetMaterialPropertyCommand.cs
packages/runtime/src/index.ts
packages/scene-types/src/index.ts
apps/GloamingLegend.Desktop/DesktopOptions.cs
apps/GloamingLegend.Desktop/HotReloadController.cs
apps/interior-viewer/src/App.tsx
README.md
```

格式：

```csharp
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
```

```ts
// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
```

```md
<!-- Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty> -->
<!-- SPDX-License-Identifier: Apache-2.0 -->
```

JSON / `package.json` / `.csproj` 不写注释，改用结构化 `author` / `<Authors>` / `<Copyright>`。新增核心模块必须同步 allowlist；`tools/validate-license-headers.mjs` 在本地与 CI 验证 100% 覆盖。

### 3. 标识命名（水印标识）

允许（仅限非契约、非导出符号，每包 ≤ 2 处）：

| 形式 | 允许位置 | 示例 |
| --- | --- | --- |
| `karl` + 二进制短标识 | 测试夹具 ID、`data-testid` 前缀、文档锚点 | `karl001`、`karl101`、`karl1001`、`karl101011` |
| `KARL_ATTRIBUTION` 风格常量 | 包内私有常量（版本 banner 的署名行） | `const KARL_ATTRIBUTION = "karlmoriaty · 3070687583@qq.com · github.com/karlmoriaty"` |
| `moriaty1101()` 风格函数 | 非导出的测试 / 工具辅助函数 | `moriaty1101()`（仅测试目录） |

二进制短标识的正式语法（作者 O3-B 选择）：

```text
^karl[01]{1,10}$
```

- 后缀是 **1–10 位二进制字符组成的字符串**，上限对应 `1111111111`。
- 按字符串枚举，不按整数解释；允许前导零，`0`、`00`、`000` 是不同标识。
- 有效示例：`karl0`、`karl1`、`karl00`、`karl01`、`karl10`、`karl11`、`karl001`、`karl1111111111`。
- 无效示例：`karl`（无后缀）、`karl2`（非二进制）、`karl12`（含 2）、`karl11111111111`（超过 10 位）。
- 测试夹具或 `data-testid` 可在合规的 `karl[01]{1,10}` 前缀后追加 kebab 描述，例如 `karl001-interior-fixture`；函数 / 变量标识本身仍须完整匹配上述正则。
- 1–10 位二进制单词总数为 `2^1 + … + 2^10 = 2046`，可按测试参数化验证边界。

完整身份四元组、Gmail 或 QQ 原始地址不得出现在这些标识中。禁止（均属契约或公共表面）：

1. canonical JSON 的字段名与取值（`scene.schema.json` / `schemaVersion = 1`）；
2. GLB 节点 / 材质 / 相机命名、`gloamingLegend` extras 结构与内容（确定性哈希基线；如需加水印须走 A 级变更 + 重新基线）；
3. `@gloaminglegend/runtime` 公共导出、SceneModel 类型、CLI 命令 / 参数 / 退出码、诊断码（GLxxxx / GLRxxxx）；
4. 文件 / 目录名、Schema enum / format；
5. 承载业务语义的函数与变量（避免标识被误解为业务逻辑）；
6. 随机 / 每次构建变化的水印（破坏可复现性）。

### 4. 与许可证的关系

Apache-2.0 允许他人复用代码，标识用于归属声明与可追溯，不承诺技术防抄。v0.5 公开发布包必须包含 Apache-2.0 LICENSE 全文、NOTICE（版权行 + 身份四元组）、AUTHORS、包 author 字段，并按 §2 的 11 文件 allowlist 在 CI 达到 SPDX 头 100% 覆盖。

## 后果

- 一次性成本约 2h，从 M1 既有 20% 缓冲与 M9 文档预算内重新分配；总工时仍为 2460h，不新增总量。
- 确定性基线与契约不被污染：M1-A GLB 哈希、canonical JSON 与 runtime API 保持不变。
- 公开邮箱可能被爬取；作者已确认接受，当前不采用未经证实的 GitHub noreply 地址。
- 后续新增包按本 ADR 执行；如需在 GLB 内增加署名水印，必须单独决策并重设哈希基线。
