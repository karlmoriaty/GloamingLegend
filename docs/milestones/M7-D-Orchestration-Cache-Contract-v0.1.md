# M7-D 作业编排、内容哈希缓存与批处理契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F29、M7-A/B/C
> 分支：`m7-d-orchestration-cache`
> 估算：≈72h（F29 60h + 20% 缓冲）

## 0. M7 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M7-A | Blender 探测 / worker / job-result v1 / 进程隔离 | **已完成**（PR #23） |
| M7-B | 归一化、布尔、材质槽清理 | **已完成**（PR #24） |
| M7-C | Decimate LOD 链、UV 烘焙 | **已完成**（PR #25） |
| **M7-D** | 作业编排、内容哈希缓存、批处理、失败恢复、变体注册 | 本契约 |
| M7-E | 碰撞代理与面数治理 | 待做 |

## 1. 目标

在 M7-A/B/C 之上提供可重复的作业编排：内容哈希缓存（输入/配方/Blender 版本/参数四要素）、串行批处理、失败自动重试 1 次、取消 ≤2s、耗时与命中率统计，并把 LOD/烘焙产物注册为资产变体（补齐 M7-C 遗留）。

## 2. 范围

**做**：`BlenderJobOrchestrator`（队列/缓存/重试/取消/统计）、`blender batch` CLI、缓存目录与键、批处理报告、`asset variant add`（复用 `RegisterVariant`）、缓存与编排测试、CI 二次构建命中率验证。

**不做**：M7-E 碰撞/面数、分布式执行、跨机器缓存、GUI 队列面板、运行时 LOD 切换逻辑（仅注册变体元数据）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M7D-01 | 切片边界 | 只做 F29 + M7-C 遗留变体注册；碰撞留 M7-E |
| M7D-02 | 编排模型 | 默认串行；`--jobs N` 可配 1–4，Blender 进程间并行；单进程内不并行 |
| M7D-03 | 缓存键/目录 | `sha256(inputBytes + recipe + canonicalParams + blenderVersion)`；`cache/blender/<key>/out.glb` + `result.json`；命中直接复制输出与 result；缓存缺失/损坏 → 重跑并覆盖 |
| M7D-04 | 批处理 | `gloaming blender batch <batch.json> [--cache-dir <dir>] [--jobs N] [--report <file>] [--timeout <s>]`；batch.json `{jobs:[<job.json 路径>...]}`；串行/受限并行执行 |
| M7D-05 | 失败重试 | 仅对非确定性失败（`BL7001/BL7004/BL7005`）自动重试 1 次；配方错误（`BL7101/BL7102`、`BL7201/BL7202`）不重试 |
| M7D-06 | 取消 | `CancellationToken` 触发即终止当前 Blender 进程树 ≤2s，清理部分输出；已完成作业保留 |
| M7D-07 | 变体注册 | `gloaming asset variant add <assetId> --file <glb> --profile <lod0|lod1|...>`，复用 `AssetLibrary.RegisterVariant`；批量报告可选 `--register <assetId>` 前缀 |
| M7D-08 | 统计 | `batch-report.json`：total/succeeded/failed/retried/cacheHits/cacheHitRate/totalDurationMs/items[{job,status,cached,attempts,error}] |
| M7D-09 | 测试/CI | fake runner 覆盖缓存命中、重试、取消、并行上限；真实 Blender 二次全量构建缓存命中率 ≥70%；CI 在 golden 后执行二次构建断言 |
| M7D-10 | 停止条件 | 缓存键漏要素、命中率 <70%、取消 >2s、重试放大失败、注册破坏 manifest → 停止 |

## 4. 数据流

```text
batch.json(jobs[]) → BlenderJobOrchestrator
  → cacheKey(input/recipe/params/blenderVersion) → 命中：复制 out/result
  → 未命中：BlenderRunner → 成功写缓存 / 非确定性失败重试 1 次
  → batch-report.json；可选 asset variant add → assets.json variants
```

## 5. 需要回答

```text
M7D-01=A … M7D-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- `BlenderRunner`（M7-A）已有单次执行、超时与进程树终止；M7-D 在其外层加重试/缓存/编排，不改 job/result 协议。
- `AssetLibrary.RegisterVariant`（M6-B）已支持 profile 变体登记；M7-D 只提供 CLI 入口与批处理联动。
- M7-C 的 LOD 产物命名 `<output>.lodN.glb` 与 profile `lod0/lod1` 一一对应，注册前由调用方指定。
- CI 已缓存 Blender 4.5.10；二次构建可在同一 job 内复用缓存目录 `cache/blender`。