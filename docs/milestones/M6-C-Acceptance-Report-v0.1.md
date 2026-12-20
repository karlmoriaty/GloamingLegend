# M6-C 材质编辑器验收报告 v0.1

> 日期：2026-12-12
> 契约：[M6-C 材质编辑器契约](M6-C-Material-Editor-Contract-v0.1.md) / [ADR-034](../adr/ADR-034-Material-Editor-and-Extension-Whitelist.md)
> 结论：**基础 PBR 7 项可视化编辑、命令撤销/重做、Designer 写回、KHR 白名单与 `GL7001` 告警、固定相机材质截图回归完成；纹理与扩展字段实装留 M6-D。**

## 1. 交付

- `SetMaterialPropertyCommand`：覆盖 `baseColor/metallic/roughness/emissive/doubleSided/alphaMode/alphaCutoff`，支持 `alphaCutoff=null` 清除。
- `InspectorModel`：材质分区展示 7 项且可编辑，`material.id` 只读；Opaque 节点整体只读。
- `MainWindow`：材质字段文本框编辑，`baseColor`/`emissive` 向量、`doubleSided` 布尔、`alphaMode` 枚举、`alphaCutoff` 数值，解析失败提示并重绘。
- `DesignerCodeGenerator`：沿用既有 7 项材质写回（默认值省略）。
- `GltfExporter.ExportWithDiagnostics`：扫描输出 GLB 与外部资产 GLB 的 `extensionsUsed/extensionsRequired`，白名单外输出 `GL7001`。
- `gloaming build/validate`：输出 `GL7001` 警告，不改变退出码。
- `DiagnosticCodes`：新增 `GL7001`。
- CI：新增 “Material writeback visual regression”，比较写回前后 GLB 的固定相机截图；证据上传 `artifacts/m6-c/**`。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| 解决方案/Desktop 构建 | **0 warning / 0 error** |
| Editor.Tests | **14/14**（新增 7 项命令 roundtrip、检查器材质字段可见性） |
| Gltf.Tests | **21/21**（新增白名单外 `GL7001`、白名单内不告警） |
| Designer.Tests | **6/6**（新增 7 项材质写回文本断言） |
| CLI.Tests | **37/37** |
| 写回一致性 | `interior.scene.json` 与写回后 `.scene.cs` 构建 GLB SHA-256 均为 `7cf84d63…15a2`；`git status samples/` 无变更 |
| 材质截图回归 | 写回前后固定相机截图 **diff 0% ≤2%**，mean luma 均 40.367 |
| 白名单告警 | 注入 `KHR_materials_clearcoat` 的外部 GLB → `GL7001` 触发、退出码 0、GLB 仍产出；`KHR_texture_transform` 不告警 |
| SPDX allowlist | **45/45** |

复现命令：

```text
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll designer write samples/InteriorScene/interior.scene.cs --input samples/InteriorScene/interior.scene.json --snapshot-dir artifacts/m6-c/snapshots
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll build samples/InteriorScene/interior.scene.cs --output artifacts/m6-c/designer.glb --cache-dir artifacts/m6-c/cache
node tools/asset-visual-check.mjs --original artifacts/m6-c/first.glb --optimized artifacts/m6-c/designer.glb --output artifacts/m6-c
```

## 3. 与契约的偏离说明

- **validate 的实现**：`validate` 本身不导出，但为输出扩展警告会额外执行一次内存导出并仅取警告；导出异常时静默跳过警告，不改变 `validate` 原有结果与退出码。
- **白名单为允许集合**：`KHR_materials_emissive_strength`、`KHR_texture_transform` 仅列入允许，不新增 schema 字段；真实纹理/发光强度实装留 M6-D。
- **Desktop 交互**：材质值为文本输入，未提供颜色选择器、滑块或材质库；批量编辑与预设留后续。
- **截图基线**：当前用“写回前后同一场景”的零差异作为回归门槛；视觉风格变更需另行更新基线。

## 4. 待办

- M6-D：纹理治理、`KHR_texture_transform`/KTX2 消费与纹理内存基准。
- 材质库预设、颜色选择器、批量材质替换。
- 基准机：真实 GPU 1080p 60fps 与 M2-C/M5-C 遗留复测。