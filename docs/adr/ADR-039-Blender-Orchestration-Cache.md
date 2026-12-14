# ADR-039：Blender 作业编排与内容哈希缓存

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F29（M7-D）
- 契约：[M7-D 编排与缓存契约](../milestones/M7-D-Orchestration-Cache-Contract-v0.1.md)

## 背景

M7-A/B/C 已有单作业执行与五类配方，但重复构建会反复启动 Blender，失败作业没有恢复策略，LOD/烘焙产物也尚未进入资产库。M7-D 需要在不改 job/result 协议的前提下，提供缓存、批处理、重试、取消、统计与变体注册。

## 决策

1. **缓存键**：`sha256(inputBytesSha256 + recipeHash + canonicalParams + blenderVersion)`；目录 `cache/blender/<key>/`，存 `result.json` 与全部输出文件（`result.outputs` 重写为 basename）。
2. **缓存命中**：复制输出到作业目录并把 `result.outputs` 改写为实际路径；缓存缺失/JSON 损坏/文件缺失 → 删除该 key 并重跑。
3. **编排**：默认串行；`--jobs 1–4` 使用 `Parallel.ForEach` 限制 Blender 进程并发；结果按输入顺序回填。
4. **重试**：仅非确定性失败（`BL7001/BL7004/BL7005`）自动重试 1 次；配方错误（`BL7101/BL7102/BL7201/BL7202`）不重试。
5. **取消**：`CancellationToken` 注册到 `SystemBlenderProcessRunner`，触发 `Kill(entireProcessTree)`；fake runner 测试验证 <2s。
6. **批处理**：`blender batch <batch.json>`，`batch.json {jobs:[相对路径...]}`；报告 `total/succeeded/failed/cancelled/retried/cacheHits/cacheHitRate/totalDurationMs/items`。
7. **变体注册**：`asset variant add <assetId> --file <glb> --profile <lod0...>` 复用 `AssetLibrary.RegisterVariant`；CLI 取返回记录中对应 profile 的变体（`RegisterVariant` 返回整条 `AssetRecord`）。
8. **测试/CI**：fake runner 覆盖缓存/重试/不重试/取消；真实 Blender 二次 batch 命中率 ≥70%；CI 在 golden 后执行 batch cache check 并上传 `artifacts/m7-d/**`。

## 后果

- 新增 `BlenderJobOrchestrator`、`IBlenderJobRunner`、`blender batch`、`asset variant add`；SPDX allowlist 扩到 **56** 文件。
- 本地真实 Blender 4.5.10：3 个作业首次 0% 命中、第二次 **3/3（100%）** 命中，总耗时 142ms；变体 `lod0` 注册成功。
- 失败重试与取消由编排层负责，`BlenderRunner` 保持单次执行语义。
- 缓存目录不入库（`cache/` 与 `artifacts/` 均被忽略）；manifest 变体仍只记录实际产物。
- 跨机器缓存、运行时 LOD 切换、碰撞与面数治理留 M7-E/后续。

## 备选方案

- 在 worker 内做缓存：Blender 启动成本无法省掉，放弃。
- 命中率按作业数以外口径（字节）：与 PRD 验收口径不一致，放弃。
- 所有失败都重试：会掩盖配方确定性问题，放弃。
- 自动把批处理输出注册为变体：profile 语义由调用方决定，自动注册易错，放弃。