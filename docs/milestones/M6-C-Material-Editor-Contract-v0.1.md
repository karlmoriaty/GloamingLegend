# M6-C 材质编辑器（基础 PBR + KHR 白名单）契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F16、ADR-6、ADR-7、M6-A/B
> 分支：`m6-c-material-editor`
> 估算：≈80h（F16）

## 1. 目标

让基础 PBR 材质在桌面编辑器内可视化编辑：检查器可改 `baseColor / metallic / roughness / emissive / doubleSided / alphaMode / alphaCutoff`，经命令总线支持撤销/重做并写回 `.designer.cs`；导出期对 glTF 扩展执行 **KHR 白名单**，白名单外扩展显式告警；材质固定相机截图回归通过。

## 2. 范围

**做**：编辑器材质命令扩展（7 项属性）、检查器材质字段可编辑、Designer 材质写回、Gltf 导出 KHR 扩展白名单与 `GL7xxx` 告警、Desktop 检查器交互、固定相机材质截图回归。

**不做**：纹理槽/贴图与 `KHR_texture_transform` 实际编码（M6-D）、节点式材质/Shader Graph、材质库预设与批量替换、UV 展开、Blender 材质槽清理（M7 recipe）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M6C-01 | 切片边界 | 只做 F16 基础 PBR；纹理与纹理扩展留 M6-D；不做节点材质编辑器 |
| M6C-02 | 可编辑字段 | 7 项：`baseColor`(RGBA)、`metallic`、`roughness`、`emissive`(RGB)、`doubleSided`、`alphaMode`、`alphaCutoff`；范围与 schema 一致（颜色/金属度/粗糙度 0–1） |
| M6C-03 | 命令模型 | 扩展现有 `SetMaterialPropertyCommand` 覆盖 7 项，逐项 execute/undo；一次字段修改=一条命令，进入 100 步撤销栈 |
| M6C-04 | 写回 | 复用 `DesignerCodeGenerator` 的 Material 生成（仅写回被节点引用的材质）；写回为默认值时省略，保证同输入 GLB SHA 不变 |
| M6C-05 | KHR 白名单 v1 | 允许 `KHR_lights_punctual`（已有）、`KHR_materials_emissive_strength`、`KHR_texture_transform`；其余（clearcoat/transmission/volume/sheen/iridescence/specular/anisotropy 等）判为白名单外 |
| M6C-06 | 告警语义 | 白名单外扩展在 `build/validate` 输出 `GL7001`（severity=warning），**不改变退出码**；缺失/损坏扩展仍按既有错误码处理 |
| M6C-07 | 验收 | 固定相机材质截图回归 diff **<2%**；同输入两次 `build` GLB SHA-256 一致；构造白名单外扩展 fixture 必须触发 `GL7001` 且仍产出 GLB |
| M6C-08 | 测试 | Editor 命令 7 项 execute/undo、Designer 材质写回 golden、Gltf 白名单单测、Desktop 检查器 smoke、材质截图回归 |
| M6C-09 | 依赖/文件 | 修改/新增文件同步 SPDX allowlist；不引入新 NuGet/npm 依赖 |
| M6C-10 | 停止条件 | 写回导致 GLB 哈希漂移、白名单外扩展被静默丢弃、截图回归 ≥2% 未定位、undo/redo 材质状态不一致 → 停止 |

## 4. 数据流

```text
检查器材质字段 → EditorCommandBus（SetMaterialProperty ×7）→ SceneDocument
  → DesignerCodeGenerator 写回 .designer.cs → watch → GltfExporter（KHR 白名单 + GL7001）
  → GLB → runtime → 固定相机材质截图回归
```

## 5. 需要回答

```text
M6C-01=A … M6C-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现的衔接

- `Material` 模型已含 7 项字段（`SceneDocument.cs`），`SetMaterialPropertyCommand` 已支持前 4 项，需补 `doubleSided/alphaMode/alphaCutoff`。
- `InspectorModel` 当前材质字段只读，需改为可编辑并接入命令总线；`DesignerCodeGenerator.AppendMaterial` 已能生成材质代码，写回路径可复用。
- `GltfExporter.CreateMaterial` 已导出 metallic-roughness/doubleSided/alpha/emissive，新增白名单校验挂在导出前后扫描模型扩展。
- 截图回归复用 `tools/asset-visual-check.mjs` 的固定相机与 `tools/lib/png-compare.mjs`。