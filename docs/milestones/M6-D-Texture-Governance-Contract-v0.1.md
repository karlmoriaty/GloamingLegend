# M6-D 纹理治理契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F22、ADR-7、M6-A/B/C
> 分支：`m6-d-texture-governance`
> 估算：≈30h（F22）

## 1. 目标

对资产库与任意 GLB 做纹理治理：扫描内嵌纹理的尺寸/格式/字节/哈希，**4K+ 贴图自动告警**、**重复纹理检出并给出合并建议**（同资产合并复用 `asset optimize` 的 dedup），可选执行**尺寸压缩与格式转换**（最大边 2048、WebP/JPEG），输出可解析 JSON 报告，且未启用压缩时保持原始 GLB 哈希不变。

## 2. 范围

**做**：GLB 内嵌纹理扫描（PNG/JPEG/WebP）、`GL8001/GL8002/GL8003` 告警、重复组与可节省字节报告、同资产重复合并、可选 `--texture-max/--texture-format` 压缩（sharp）、CLI `asset textures`、Desktop 资产纹理摘要、测试与 CI 证据。

**不做**：独立图片文件导入、UV 展开/编辑、跨资产共享纹理库自动合并、KTX2/Basis 编码（`@gltf-transform/functions` 的 `textureCompress` 仅支持 jpeg/png/webp/avif，不支持 ktx2）、纹理流式加载、材质纹理槽可视化编辑。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M6D-01 | 切片边界 | 只做 F22；不做独立图片导入、UV、跨资产自动合并、KTX2 编码 |
| M6D-02 | 工具形态 | `tools/asset-textures.mjs` 输出 JSON；C# `AssetTextureInspector` 以子进程编排（与 `AssetOptimizer` 同模式，Node 缺失/失败 `SKIPPED`） |
| M6D-03 | 扫描指标 | 每张纹理：name、mimeType、width、height、bytes、sha256（原始编码字节）、引用材质数、duplicateGroup |
| M6D-04 | 告警语义 | `GL8001` 任一维 ≥4096；`GL8002` 同内容纹理出现 ≥2 次；`GL8003` 图片格式非 PNG/JPEG/WebP；均为 warning、不改变退出码 |
| M6D-05 | 重复合并 | 同资产由 `asset optimize` 默认 `dedup()` 合并；报告输出 duplicateGroups 与可节省字节；跨资产只报告不自动合并 |
| M6D-06 | 压缩执行 | `asset optimize --texture-max 2048 --texture-format webp` 显式启用；sharp 编码；失败降级原纹理并在报告说明；默认关闭以保持原始哈希 |
| M6D-07 | KTX2 参数处理 | M6-B 的 `--ktx2` 改为明确输出“不支持/已降级”诊断，不再静默尝试；KTX2/Basis 与 `KTX2Loader` 留后续切片 |
| M6D-08 | CLI | `gloaming asset textures <assetId|file> --library [--json]`；告警时退出码仍为 0 |
| M6D-09 | Desktop | 资产详情展示“纹理 N · X KiB · 告警 M”；不新增独立纹理面板 |
| M6D-10 | 验收/停止 | 4K fixture 触发 `GL8001`；重复 fixture 触发 `GL8002`；压缩后最大边 ≤2048 且固定相机截图 diff <2%；未压缩时原始 GLB SHA 不变。告警误报/漏报未定位、压缩后截图 ≥2%、去重损坏引用、报告不可解析 → 停止 |

## 4. 数据流

```text
GLB → tools/asset-textures.mjs（gltf-transform 读取 textures/images）
  → JSON：textures[] + duplicateGroups + warnings（GL8001/8002/8003）
  → C# AssetTextureInspector → CLI `asset textures` / Desktop 资产详情
  → （可选）asset optimize --texture-max/--texture-format → sharp 压缩变体 → 截图回归
```

## 5. 需要回答

```text
M6D-01=A … M6D-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现的衔接

- `Budget.GlbBudgetAnalyzer` 已有 PNG/JPEG 尺寸与纹理内存估算（`GLB1003`）；M6-D 在 Node 侧用 `Texture.getSize()/getImage()/getMimeType()` 做治理报告，两者口径一致（宽 × 高 × 通道 × 4 × 1.34）。
- `asset optimize` 的 `dedup()` 已能合并同资产相同纹理；M6-D 报告负责“检出 + 量化可节省字节”，不重复实现合并器。
- `KHR_texture_transform` 已在 M6-C 白名单中（仅允许），M6-D 不新增纹理扩展字段。
- 资产库现有 `AssetRecord.Kind` 只支持 `.glb/.gltf`；M6-D 不改变导入类型。