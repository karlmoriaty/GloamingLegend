# ADR-032：资产库、GUID 与 assetId 引用

- 状态：已接受
- 日期：2026-12-12
- 对应功能：F14（M6-A）
- 契约：[M6-A 资产库契约](../milestones/M6-A-Asset-Library-Contract-v0.1.md)

## 背景

M1-F 的外部几何只按 `uri` 相对路径引用，缺少稳定身份、资产库与缺失引用构建期检查。M6-A 建立资产库（GUID + manifest），并以可选 `assetId` 作为场景引用；GLB/自包含 glTF 批量导入、100 资产无冲突。

## 决策

1. **库布局**：`assets/library/assets.json` + `assets/library/glb/<guid>/<filename>`；manifest 字段 id/name/kind/path/sha256/size/importedAt，按 id 排序，原子写入。
2. **GUID**：由文件名的 UTF-8 规范化键生成 UUID-v5 风格稳定值；同文件名重导入保留 GUID。SHA-256 单独记录内容；同内容同路径二次导入不重写 manifest（幂等）。
3. **导入格式**：`.glb` 与自包含 `.gltf`；外部 buffer/image URI 拒绝 `GL6002`；`.blend/.fbx` 留给 M7。导入 100 个 GLB 无 GUID/路径冲突。
4. **场景引用**：`GeometryRef.assetId` 可选（JSON Schema 追加可选属性，保持 schemaVersion=1；`uri` 仍为必填兼容 fallback）。exporter/build/watch/guard 解析 assetId 到库内 GLB；缺失/未知 → `GL6001`。解析器为 `Func<string,string?>`，Gltf 项目不直接依赖 Assets。
5. **CLI**：`gloaming asset import|list|verify`；import 支持批量与 `--library`，verify 读取场景并报告 `GL6001`，退出码 0/1/2。
6. **Desktop**：资产轨道启用，打开独立 `AssetBrowserWindow`（网格列表、导入、刷新、只读档案）；不做拖拽资产到视口（后续切片）。
7. **测试**：Assets 4/4（100 导入/幂等、缺失引用、exporter 解析、外部 buffer 拒绝）、CLI 35/35（含 asset import/list/verify）、Desktop 11/11。

## 后果

- 新增 `GloamingLegend.Assets`（AssetLibrary.cs）、`AssetsCli.cs`、`AssetBrowserWindow.xaml.cs` 进入 SPDX allowlist（共 40 文件）。
- schema/typegen 生成物新增可选 `assetId`；现有场景/GLB 哈希不变（未使用 assetId）。
- 资产浏览器为独立窗口，不是左侧上下文面板；airspace/复杂网格虚拟化留后续。
- M6-B/C/D 分别做优化、材质编辑器、纹理治理。

## 备选方案

- 只按 URI 引用、不引入 assetId：无法稳定识别资产/缺失检查，放弃。
- GUID 由内容哈希生成：内容更新会破坏引用，放弃。
- 将 Assets 依赖放进 Gltf：会造成反向依赖；用 resolver 注入，放弃。
- 拖拽资产到视口：M6-A 范围外，留后续。