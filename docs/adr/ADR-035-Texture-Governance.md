# ADR-035：纹理治理（尺寸告警、重复检测与可选压缩）

- 状态：已接受
- 日期：2026-12-12
- 对应功能：F22（M6-D）
- 契约：[M6-D 纹理治理契约](../milestones/M6-D-Texture-Governance-Contract-v0.1.md)

## 背景

M6-A/B 的资产库与优化管线只处理几何与包体；材质管线（M6-C）没有纹理字段。PRD F22 要求“尺寸/格式规范、重复检测、压缩建议”：4K+ 贴图自动告警，重复纹理检出并合并。同时必须如实处理 KTX2：`@gltf-transform/functions@4.5.1` 的 `textureCompress` 只支持 `jpeg/png/webp/avif`，M6-B 的 `--ktx2` 实际会降级。

## 决策

1. **扫描工具**：`tools/asset-textures.mjs` 用 gltf-transform 读取 GLB，输出 JSON：`textures[]`（name/mimeType/width/height/bytes/sha256/slots）、`duplicateGroups`、`warnings`、`summary`；读取优化变体时注册 `MeshoptDecoder`。
2. **告警语义**：`GL8001` 任一维 ≥ `--max-size`（默认 4096）；`GL8002` 同内容纹理（sha256）出现 ≥2 次；`GL8003` 图片格式非 PNG/JPEG/WebP。均为 warning，CLI 退出码 0、不阻断。
3. **重复合并**：同资产重复由 `asset optimize` 的 `dedup()` 实际合并；治理报告给出 duplicateGroups 与 `reclaimableBytes`。跨资产仅报告，不自动合并（共享纹理库留后续）。
4. **压缩执行**：`asset optimize --texture-max <px> --texture-format <jpeg|png|webp|avif>` 显式启用；`sharp` 作为编码器（随 gltf-transform 依赖树锁定）；失败降级原纹理并写入 `textureCompression.error`；默认不启用以保持原始 GLB 哈希。
5. **KTX2 处理**：`--ktx2` 保留兼容但输出明确 `KTX2 is not supported by @gltf-transform/functions textureCompress; --ktx2 degraded.`，不再尝试无效转换；KTX2/Basis 与 `KTX2Loader` 留后续。
6. **C# 编排**：`AssetTextureInspector` 以子进程调用工具（120s 超时、Node 缺失/失败 `SKIPPED`），解析强类型报告；`AssetOptimizer` 扩展 `textureMax/textureFormat` 参数。
7. **CLI**：`gloaming asset textures <assetId|file> --library [--max-size] [--json]`；`asset optimize` 支持 `--texture-max/--texture-format`。
8. **Desktop**：资产详情追加“纹理 N · X KiB · 告警 M”，按资产缓存，避免重复启动 Node。
9. **测试**：Node golden（重复 → `GL8002`、超限 → `GL8001`、压缩后 32×32 WebP、非法格式拒绝）、Assets 解析测试、CLI 文本/JSON 测试、Desktop 构建。

## 后果

- 新增 `tools/asset-textures.mjs`、`src/GloamingLegend.Assets/AssetTextureInspector.cs`；SPDX allowlist 扩展到 47 文件。
- 实测 4096×4096 渐变纹理：3,952,364 → 164,724 bytes（**-95.83%**），输出 2048×2048 WebP；`asset textures` 可复核尺寸与格式。
- 重复 fixture（2×32×32 同图）：`duplicateGroups=1`、`GL8002`、`reclaimableBytes=141`。
- 样例室内场景无纹理：报告 `count=0`、无告警；不影响既有 GLB 哈希。
- `prune()` 会移除纯色纹理（gltf-transform 的 solid-texture 优化）；治理 fixture 与测试使用渐变图避免误判。
- KTX2 在本里程碑明确为“不支持/降级”，消除 M6-B 参数与实际能力不一致的问题。

## 备选方案

- 扫描输出 GLB 的 images 手写解析：无法复用 gltf-transform 的纹理对象与槽信息，且要重复实现 PNG/JPEG 尺寸解析，放弃。
- 跨资产自动合并纹理：需要共享纹理库与引用重写，超出 F22，留后续。
- KTX2 自研编码（basisu/ktx 外部工具）：工期与依赖不匹配 30h 切片，且 `textureCompress` 不支持，放弃。
- 默认开启纹理压缩：会改变既有资产哈希与画面，违反“未启用时保持原样”，放弃。