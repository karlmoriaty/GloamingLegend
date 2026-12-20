# M6-D 纹理治理验收报告 v0.1

> 日期：2026-12-12
> 契约：[M6-D 纹理治理契约](M6-D-Texture-Governance-Contract-v0.1.md) / [ADR-035](../adr/ADR-035-Texture-Governance.md)
> 结论：**纹理扫描、4K+ 告警、重复检测、可选 WebP/尺寸压缩、CLI/Desktop 入口完成；KTX2 按契约明确降级，留后续切片。**

## 1. 交付

- `tools/asset-textures.mjs`：GLB 内嵌纹理扫描（name/mime/width/height/bytes/sha256/slots）、duplicateGroups、`GL8001/GL8002/GL8003` 告警、JSON 报告。
- `tools/asset-optimize.mjs`：`--texture-max`/`--texture-format`（sharp 编码，失败降级）；`--ktx2` 改为明确降级诊断。
- `AssetTextureInspector`：Node 子进程编排、120s 超时、`SKIPPED` 语义、强类型报告解析。
- `AssetOptimizer`：扩展 `textureMax/textureFormat` 参数。
- CLI：`asset textures <assetId|file> --library [--max-size] [--json]`；`asset optimize` 支持纹理压缩参数。
- Desktop：资产详情显示“纹理 N · X KiB · 告警 M”（按资产缓存）。
- CI：新增 “Texture governance report”，上传 `artifacts/m6-d/**`。
- SPDX allowlist：47 文件。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Desktop 构建 | **0 warning / 0 error** |
| Assets.Tests | **6/6**（新增 `TextureInspectorParsesReport`） |
| CLI.Tests | **38/38**（新增 `asset textures` 文本/JSON） |
| Node 测试 | **22 passed / 1 skipped**（新增 3 个纹理治理测试；跳过项为既有 `asset-optimize` 用例：主仓缺少 gitignored 的 `public/scenes/interior/interior.glb`，CI `prep:viewer` 后执行） |
| 4K+ 告警 | 64×64 fixture 以 `--max-size 64` 扫描 → **`GL8001`**；4096×4096 渐变图默认阈值 → `GL8001` |
| 重复检测 | 2×32×32 同图 → `duplicateGroups=1`、**`GL8002`**、`reclaimableBytes=141` |
| 压缩执行 | 4096×4096 渐变 PNG → 2048×2048 WebP；3,952,364 → 164,724 bytes（**-95.83%**） |
| KTX2 降级 | `--ktx2` 输出明确警告、`textureCompression=null`、GLB 正常产出（ratio 1.0001） |
| CLI 输出 | `Textures: 2 (total 282 bytes, unique 141 bytes)` + `GL8002`；`--json` 可被解析 |
| SPDX allowlist | **47/47** |

复现命令：

```text
node tools/asset-textures.mjs --input <textured.glb> --report artifacts/m6-d/textures.json
node tools/asset-optimize.mjs --input <textured.glb> --output artifacts/m6-d/web.glb --texture-max 2048 --texture-format webp
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll asset textures <assetId|glb> --library <library> [--json]
```

## 3. 与契约的偏离说明

- **KTX2**：确认 `@gltf-transform/functions@4.5.1` 的 `TEXTURE_COMPRESS_SUPPORTED_FORMATS` 仅 `jpeg/png/webp/avif`；`--ktx2` 按 M6D-07 改为明确降级，不再尝试无效转换。
- **重复合并范围**：同资产由 `dedup()` 合并；跨资产只报告 `duplicateGroups` 与可节省字节，未做共享纹理库。
- **告警对象**：`GL8003` 针对非 PNG/JPEG/WebP 的图片格式；KTX2 资产会先命中该告警（不支持的格式），符合“格式规范”语义。
- **Desktop**：仅详情文本摘要，无独立纹理面板/缩略图。
- **Node 测试跳过项**：既有 `asset-optimize` 测试依赖 `apps/interior-viewer/public/scenes/interior/interior.glb`（gitignored，本地未生成）；CI 在 `prep:viewer` 后运行，不受影响。

## 4. 待办

- KTX2/Basis 编码与 `KTX2Loader`（后续切片，需外部工具链或新依赖）。
- 跨资产共享纹理库与自动合并。
- 纹理缩略图、材质纹理槽可视化编辑。
- 基准机：真实 GPU 1080p 60fps 与 M2-C/M5-C 遗留复测。