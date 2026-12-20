# ADR-034：基础 PBR 材质编辑与 glTF 扩展白名单

- 状态：已接受
- 日期：2026-12-12
- 对应功能：F16（M6-C）
- 契约：[M6-C 材质编辑器契约](../milestones/M6-C-Material-Editor-Contract-v0.1.md)

## 背景

M3/M4 的检查器只读材质，`SetMaterialPropertyCommand` 仅覆盖 4 项；导出器没有扩展白名单，外部资产携带的未知 KHR 扩展会在 SharpGLTF 合并时被静默丢弃，three.js 端表现为材质“差一点”。F16 要求基础 PBR 可视化编辑、KHR 扩展白名单与材质截图回归。

## 决策

1. **可编辑字段**：`baseColor`(RGBA)、`metallic`、`roughness`、`emissive`(RGB)、`doubleSided`、`alphaMode`、`alphaCutoff` 共 7 项，与 schema 取值范围一致（颜色/金属度/粗糙度 0–1）。
2. **命令模型**：扩展 `SetMaterialPropertyCommand` 覆盖 7 项，逐字段 execute/undo，进入 100 步撤销栈；`alphaCutoff` 允许 `null` 表示清除。
3. **检查器**：材质分区展示 7 项且可编辑（`material.id` 保持只读），Opaque/代码生成节点仍整体只读；Desktop 用文本框提交，解析失败回滚并提示。
4. **写回**：复用 `DesignerCodeGenerator.AppendMaterial`，仅写回被节点引用的材质，默认值省略；写回前后 GLB SHA-256 必须一致（当前样例 `7cf84d63…15a2`）。
5. **KHR 白名单 v1**：允许 `KHR_lights_punctual`、`KHR_materials_emissive_strength`、`KHR_texture_transform`；其余扩展判为白名单外。
6. **告警语义**：`GL7001`（severity=warning）在 `build` 与 `validate` 输出，不改变退出码、不阻断产出；扫描同时覆盖输出 GLB 与外部资产 GLB 的 `extensionsUsed/extensionsRequired`（后者是关键，SharpGLTF 会丢弃未知扩展）。
7. **验收**：固定相机材质截图回归 `diff <2%`（复用 `tools/asset-visual-check.mjs`）；同输入两次构建 SHA 一致；构造白名单外扩展 fixture 触发 `GL7001`。
8. **测试**：Editor 7 项命令 execute/undo、检查器字段可见性、Gltf 白名单正反例、Designer 7 项写回文本、CLI 回归。

## 后果

- 修改 `SetMaterialPropertyCommand.cs`、`InspectorModel.cs`、`MainWindow.xaml.cs`、`GltfExporter.cs`、`GloamingCli.cs`、`Diagnostics.cs`（新增 `GL7001`），均已有 SPDX 头；SPDX allowlist 维持 45 文件（无新增核心文件）。
- `GltfExporter` 新增 `ExportWithDiagnostics`，`Export` 保持兼容（丢弃警告）；`GltfExportResult` 携带 GLB 与警告。
- `build`/`validate` 现在会为白名单外扩展输出 `GL7001`；既有样例无警告，GLB 哈希不变。
- 材质编辑仍为数值文本输入，无颜色选择器/滑块；批量编辑与材质库留后续切片。
- `emissive_strength`/`texture_transform` 仅作为允许集合，本切片不新增扩展字段；纹理相关实装留 M6-D。

## 备选方案

- 仅扫描输出 GLB：SharpGLTF 合并外部资产时丢弃未知扩展，扫描不到，放弃。
- 白名单外扩展直接失败退出：违反“告警不阻断”的构建可用性预期，放弃。
- 引入颜色选择器与滑块：增加 UI 复杂度与验收面，M6-C 以可用为先，留后续。
- 在导出器中静默剥离未知扩展：正是本次要消除的行为，放弃。