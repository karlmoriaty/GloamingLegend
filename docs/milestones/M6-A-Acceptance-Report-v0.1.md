# M6-A 资产导入与引用管理验收报告 v0.1

> 日期：2026-12-12
> 契约：[M6-A 资产库契约](M6-A-Asset-Library-Contract-v0.1.md) / [ADR-032](../adr/ADR-032-Asset-Library.md)
> 结论：**资产库/导入/GUID/assetId 引用/缺失 GL6001/CLI/Desktop 资产浏览器基础完成；M6-B/C/D 未开始。**

## 1. 交付

- `GloamingLegend.Assets`：`assets/library/assets.json`、`glb/<guid>/`、GLB/自包含 glTF 导入、UUID-v5 风格 GUID、SHA-256、幂等 manifest、`assetId` resolver、`asset verify`。
- SceneModel/Schema：`GeometryRef.assetId` 可选属性；canonical JSON 写出；typegen 更新。
- Gltf/CLI：exporter/build/watch/guard 解析 assetId；缺失 `GL6001`；`asset import|list|verify`。
- Desktop：启用资产轨道，`AssetBrowserWindow` 列表/导入/刷新/只读详情。
- 测试：Assets 4/4、CLI 35/35、Desktop 11/11。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| 解决方案构建 | 0 warning / 0 error |
| Assets.Tests | **4/4**（100 资产无冲突/幂等、缺失 GL6001、exporter 解析、外部 buffer 拒绝） |
| CLI.Tests | **35/35**（含 asset import/list/verify） |
| Desktop.Tests | **11/11**（含 `--drift-smoke` 解析回归） |
| schema/typegen | `assetId` 可选属性生成成功 |
| 资产浏览器 | Desktop 构建 0 error（独立窗口；UI 手工验收） |

## 3. 与契约的偏离说明

- **资产浏览器形态**：M6A-07 建议左侧资产网格；实际先以独立 `AssetBrowserWindow` 交付（列表/导入/刷新/详情），左侧上下文面板切换留 M6-C/后续。仍是资产轨道入口。
- **uri 兼容**：`assetId` 为可选；外部几何仍要求 `uri`（schema 兼容），assetId 优先解析。未升 schemaVersion。
- **拖拽放置**：按契约不做。
- 资产浏览器无缩略图/虚拟化，留后续优化。

## 4. 待办

- M6-B：gltf-transform 资产优化（meshopt/KTX2/prune/instancing）。
- M6-C：材质编辑器（基础 PBR + KHR 白名单）。
- M6-D：纹理治理。
- M2-C 遗留：真实 GPU 1080p 60fps 与截图 diff 复测。