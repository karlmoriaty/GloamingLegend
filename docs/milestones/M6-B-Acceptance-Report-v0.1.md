# M6-B 资产优化管线验收报告 v0.1

> 日期：2026-12-12
> 契约：[M6-B 资产优化契约](M6-B-Asset-Optimization-Contract-v0.1.md) / [ADR-033](../adr/ADR-033-Asset-Optimization-Pipeline.md)
> 结论：**meshopt 变体、跳过语义、CLI/Desktop 入口与固定相机截图验收完成；包体 -44.21%、截图 diff 1.57%，均在契约内。KTX2 仅保留可选降级路径，未做纹理收益验收。**

## 1. 交付

- `tools/asset-optimize.mjs`：`dedup → prune → meshopt(medium) → instance`，可选 `--ktx2`，输出 JSON 统计并支持 `--report`。
- `GloamingLegend.Assets`：`AssetVariant`、`AssetRecord.Variants`、`RegisterVariant`、`ResolveVariantPath`、`AssetOptimizer`（Node 子进程、120s 超时、失败 `SKIPPED`）。
- CLI：`asset optimize <assetId|file> --library --profile --ktx2`；跳过时输出原因且退出码 0。
- Desktop：资产浏览器“优化”动作，详情展示变体 `profile/size/占比`，完成弹窗显示压缩前后字节。
- runtime：`GLTFLoader.setMeshoptDecoder(MeshoptDecoder)`，未压缩 GLB 行为不变。
- 验收工具：`tools/asset-visual-check.mjs` + 共享 `tools/lib/png-compare.mjs`、`tools/lib/preview.mjs`；`test:webgl` 增加固定端口占用检测。
- CI：新增“Asset optimization pipeline”，断言 `ratio ≤ 0.70` 并执行固定相机截图 diff；证据上传 `artifacts/m6/**`。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| 解决方案/Desktop 构建 | **0 warning / 0 error** |
| Assets.Tests | **5/5**（新增 `OptimizeRegistersVariant`；用自包含假工具验证编排，不依赖根 node_modules） |
| CLI.Tests | **37/37**（新增 `asset optimize` 跳过语义与变体登记） |
| Node golden / runtime 单测 | **20/20**（新增 meshopt 变体 ≤70% + 报告/扩展断言） |
| `npm run test:webgl` | PASS：forced webgl2 **3 draw calls / 542 triangles**；auto → `webgpu`；W07 diff **0.455% ≤2%** |
| 优化包体 | 20,548 → 11,464 bytes；ratio **0.5579**；**-44.21%**（阈值 ≤70%） |
| 固定相机截图 | mean diff **1.57% ≤2%**；正反序交叉哈希一致（原始 `f913…`、优化 `e8e7…`） |
| 非黑屏校验 | mean luma 原始 **40.367**、优化 **44.335**，均 >1 |
| SPDX allowlist | **45/45** |
| Desktop 变体展示 | 构建通过；UI 手工验收（原始/变体字节与占比） |

复现命令：

```text
node tools/asset-optimize.mjs --input artifacts/m6/interior.original.glb --output artifacts/m6/interior.opt.glb --profile web --report artifacts/m6/optimize-report.json
node tools/asset-visual-check.mjs
```

## 3. 与契约的偏离说明

- **KTX2**：实现了 `--ktx2` 参数、无纹理跳过与失败降级，但当前室内样例无纹理，CI 未产生真实 KTX2 编码证据；运行时只注入 `MeshoptDecoder`，`KTX2Loader`/transcoder 与纹理带宽收益留 M6-D。
- **截图差异接近阈值**：1.57% 的主要来源是 meshopt 量化后的亮度/阴影偏移（luma +3.968）；无黑屏、无网格缺失或破面。属已知风险，后续可在 profile 中调整量化参数。
- **instancing 未生效**：样例没有 ≥5 父节点的可实例化网格，`instance()` 输出提示；管线保留该步骤，待真实资产验证收益。
- **Desktop 形态**：变体状态显示在详情文本与完成弹窗，未做列表徽标、批量优化或失败态持久标记。
- **优化依赖**：工具依赖根 `node_modules` 的 `@gltf-transform/*` 与 `meshoptimizer`；CLI 找不到工具时按契约跳过，不自动安装。

## 4. 待办

- M6-C：材质编辑器（基础 PBR + KHR 白名单）。
- M6-D：纹理治理与 KTX2 实际编码收益（含纹理内存/带宽基准）。
- 基准机：真实 GPU 1080p 60fps 与 M2-C/M5-C 遗留复测。
- 可选：为 `asset optimize` 增加批量与失败态持久记录。