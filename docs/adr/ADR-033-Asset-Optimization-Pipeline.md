# ADR-033：资产优化管线（meshopt 变体、跳过语义与视觉验收）

- 状态：已接受
- 日期：2026-12-12
- 对应功能：F15（M6-B）
- 契约：[M6-B 资产优化契约](../milestones/M6-B-Asset-Optimization-Contract-v0.1.md)

## 背景

M6-A 的资产库只保存原始 GLB。运行时要同时满足包体约束与 WebGL 解码稳定性：优化变体不得大于原始 70%，固定相机截图 diff 需小于 2%，meshopt/KTX2 解码不得黑屏；同时 Node 缺失或优化失败不能阻断日常构建与 CI。

## 决策

1. **变体布局**：`assets/library/glb/<guid>/variants/<profile>.glb`；原始 GLB 与 `assets.json` 中的原始记录不变，变体以 `profile`（默认 `web`）为键登记 `path/sha256/size/createdAt`，按 profile 覆盖写、原子替换。
2. **默认管线**：`dedup → prune → meshopt(level=medium) → instance`。`instance()` 只对 ≥5 个父节点的网格生效；当前室内样例无可实例化网格，工具输出该提示但不视为失败。
3. **跳过语义**：Node 缺失、gltf-transform 失败或 120s 超时 → `SKIPPED` + 原因，CLI 退出码仍为 0，Desktop 弹窗提示；不删除已有变体，不阻断构建。
4. **KTX2**：仅 `--ktx2` 显式启用；无纹理时跳过；编码器不可用或压缩失败时 `console.warn` 降级为原纹理，不中断优化。
5. **CLI**：`gloaming asset optimize <assetId|file> --library <dir> --profile web [--ktx2]`；输出 `Bytes: before -> after` 与变体相对路径；`--report` 可写 JSON 统计供 CI 断言。
6. **Desktop**：资产浏览器新增“优化”动作；详情展示原始大小与各变体 `profile/size/占比`，优化完成弹窗显示压缩前后字节。
7. **运行时解码**：`@gloaminglegend/runtime` 的 `GLTFLoader` 固定注入 `MeshoptDecoder`，未压缩 GLB 不受影响；KTX2 变体当前不生成，`KTX2Loader` 与 transcoder 路径随 M6-D 纹理治理接入，避免在无纹理样例上引入无效依赖。
8. **视觉验收**：`tools/asset-visual-check.mjs` 在固定相机（`?backend=webgl2&drift=1`）下分别截取原始/优化变体，断言 `meanPercent ≤ 2`，并校验截图非黑屏；正反序各跑一次可确认差异来自文件而非截图时相。

## 后果

- 新增 `src/GloamingLegend.Assets/AssetOptimizer.cs`、`tools/asset-optimize.mjs`、`tools/asset-visual-check.mjs`、`tools/lib/preview.mjs`、`tools/lib/png-compare.mjs`；SPDX allowlist 扩展到 45 文件。
- 室内样例实测：20,548 → 11,464 bytes（ratio 0.5579，**-44.21%**），优于 ≤70% 契约；截图 diff **1.57% ≤2%**。
- meshopt 量化带来可测的亮度偏移（mean luma 40.367 → 44.335），截图无黑屏、无网格缺失或破面；差异接近阈值，留作已知风险。
- `test:webgl` 增加固定端口占用检测，避免误连旧 preview；共享 `tools/lib/` 的 PNG 解码与 preview 生命周期，后续视觉检查复用。
- 变体不进入 canonical JSON/GLB 内容，原始资产哈希与 M6-A 基线保持一致。
- 纹理压缩的带宽收益留到 M6-D 纹理治理，与 KTX2 实际编码一起验收。

## 备选方案

- 直接覆盖原始 GLB：破坏可回溯性与原始哈希，放弃。
- 优化失败即失败退出：会让本地无 Node 环境无法构建，放弃。
- 默认启用 KTX2：需要额外编码器与纹理预算，超出 M6-B，放弃。
- 仅比较文件哈希/尺寸：无法证明解码无黑屏，必须做固定相机截图，放弃。