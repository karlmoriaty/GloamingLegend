# M6-A 资产导入与引用管理契约 v0.1（已确认）

> 状态：**作者已确认（M6A-01～M6A-10 = A，2026-12-12）**
> 上游：PRD F14、F22 边界、ADR-13、Frontend Design §7.6
> 分支：`m6-a-asset-library`
> 估算：M6 总 288h 拆为 A（≈96h）/ B 优化（≈60h）/ C 材质编辑器（≈96h）/ D 纹理治理（≈36h）

## 1. 目标

建立资产库与引用管理：GLB/自包含 glTF 批量导入生成稳定 GUID 与 manifest；场景通过 `assetId` 引用资产，缺失引用在构建期报错；Desktop 资产浏览器可浏览/导入/刷新并查看资产详情。100 资产批量导入无冲突。

## 2. 范围

**做**：`GloamingLegend.Assets` 库、`assets/library/assets.json`、GLB/自包含 glTF 导入、GUID、sha256/大小、场景 `assetId` 引用与缺失检测、CLI `asset import|list|verify`、Desktop 资产网格基础。

**不做**：gltf-transform 优化（M6-B）；材质编辑器（M6-C）；纹理治理（M6-D）；Blender 源资产/作业（M7）；拖拽资产到视口创建节点（后续）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M6A-01 | 切片边界 | 只做 F14；B/C/D 分别做优化/材质/纹理治理 |
| M6A-02 | 库布局 | `assets/library/assets.json` + `assets/library/glb/<guid>/<filename>.glb`；manifest 记录 guid/name/kind/path/sha256/size/importedAt |
| M6A-03 | 导入格式 | `.glb` 与自包含 `.gltf`（buffer 内嵌）；外部 buffer/纹理 URI 拒绝 `GL6002`；`.blend/.fbx` 留 M7 |
| M6A-04 | GUID/去重 | GUID 由规范化库相对路径生成（UUID v5 风格，稳定）；内容 SHA-256 单独记录；同路径重导入保留 GUID 更新 hash；不同路径内容重复不冲突、可选 warning |
| M6A-05 | 场景引用 | `GeometryRef` 新增可选 `assetId`（schema 向后兼容，不升 schemaVersion）；exporter/build 解析 assetId 到库内 GLB；缺失/未知 assetId → `GL6001` 构建失败；Uri 保留为兼容 fallback |
| M6A-06 | CLI | `gloaming asset import <files...> --library <dir> [--json]`、`asset list`、`asset verify <scene.json|scene.cs>`；退出码 0/1/2 |
| M6A-07 | Desktop 资产浏览器 | 启用“资产”轨道；网格/列表读取 manifest，支持刷新、导入文件、选择资产并在检查器显示只读档案；虚拟化/懒加载缩略图占位；不做拖拽放置 |
| M6A-08 | 验收 | 100 个 GLB 批量导入无 GUID/路径冲突；同路径重导入稳定、hash 更新；缺失 assetId 构建失败 `GL6001`；manifest 二次导入字节一致；资产浏览器显示数量正确 |
| M6A-09 | 工时/文件 | ≈96h（F14 80h + 20% 缓冲）；新增 Assets 核心/CLI/Desktop 文件进 SPDX allowlist（预计 +4~6） |
| M6A-10 | 停止条件 | 覆盖已有资产、GUID 漂移、缺失引用未在构建期报错、manifest 非确定性、资产浏览器阻塞 UI → 停止 |

## 4. 数据流

```text
.glb/.gltf ──asset import──► assets/library/assets.json + glb/<guid>/
                                      │
scene .cs/.json GeometryRef.assetId ──┴─► build/validate → GL6001 if missing
                                      └─► Desktop 资产网格（只读档案）
```

## 5. 需要回答

```text
M6A-01=A … M6A-10=A
```

回复“全部确认”或指出要改的 ID。