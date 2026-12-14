# M7-D 作业编排与缓存验收报告 v0.1

> 日期：2026-12-14
> 契约：[M7-D 编排与缓存契约](M7-D-Orchestration-Cache-Contract-v0.1.md) / [ADR-039](../adr/ADR-039-Blender-Orchestration-Cache.md)
> 结论：**内容哈希缓存、批处理、失败重试、取消、统计与变体注册完成；真实 Blender 二次构建命中率 100%。**

## 1. 交付

- `BlenderJobOrchestrator`：四要素缓存键、缓存恢复/损坏重跑、受限并行、非确定性失败重试 1 次、取消、batch 报告。
- `IBlenderJobRunner` 与 `BlenderRunner` 接入 `CancellationToken`；`SystemBlenderProcessRunner` 取消时终止进程树。
- CLI：`gloaming blender batch <batch.json> [--cache-dir] [--jobs 1-4] [--report] [--timeout]`；`asset variant add <assetId> --file <glb> --profile <name>`。
- `tools/blender-batch-check.mjs`：CI 二次构建命中率与变体注册验证。
- ADR-039。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Blender.Tests | **15/15**（新增缓存命中、重试、不重试、取消） |
| CLI.Tests | **38/38** |
| 二次构建（真实 Blender 4.5.10） | 3 个作业首次 0% → 第二次 **3/3（100%）**，142ms |
| 重试 | `BL7001` → 1 次重试成功；`BL7101` → 不重试 |
| 取消 | fake runner 取消在 **<2s** 内终止 |
| 变体注册 | `asset variant add ... --profile lod0` 写入 `assets.json` variants |
| CI | Blender golden 后新增 batch cache check，上传 `artifacts/m7-d/**` |
| SPDX | **56/56** |

复现命令：

```text
node tools/blender-batch-check.mjs --cli src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll
```

## 3. 与契约的偏离说明

- **RegisterVariant 返回值**：`AssetLibrary.RegisterVariant` 返回整条 `AssetRecord`（含全部变体），CLI 初版误用 `record.RelativePath` 导致打印原始资产路径；已修正为按 profile 取变体，未改库行为。
- **CI CLI 路径**：CI 使用 `bin/Release` 的 `gloaming.dll`；本地脚本支持 `--cli` 覆盖为 Debug。
- **并行上限**：实现上限 4；默认 1，避免 Blender 内存峰值叠加。
- **缓存位置**：默认 `cache/blender`，可用 `--cache-dir` 覆盖；缓存不进 Git。

## 4. 待办

- M7-E：碰撞代理与面数治理。
- 跨机器/共享缓存与运行时 LOD 切换（非 F29）。
- 更细的取消语义（批量中途停止后自动重跑剩余作业）。