# M7-A Blender 无头工作器与作业协议契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F27、ADR-10（Blender 无头几何服务）、M6
> 分支：`m7-a-blender-worker`
> 估算：≈72h（F27 60h + 20% 缓冲）

## 0. M7 总览与切片计划

M7（Blender 几何服务，360h）按单里程碑小步交付拆为 5 片；本契约只覆盖 M7-A，其余待逐片确认。

| 切片 | 内容 | 功能 | 估算 |
| --- | --- | --- | --- |
| **M7-A** | Blender 探测、`--factory-startup` 无头 worker、作业协议、进程隔离、超时/重试、日志 | F27 | 72h |
| M7-B | 配方 1–3：修改器/归一化、布尔 + 非流形阻断、材质槽与命名清理 | F28 前半 | 84h |
| M7-C | 配方 4–5：Decimate LOD 链（室内 2 档/地图 3 档）、UV 展开/贴图烘焙 | F28 后半 | 84h |
| M7-D | 作业编排、内容哈希缓存、批处理、失败恢复、耗时统计 | F29 | 72h |
| M7-E | 碰撞代理（室内凸包/地图混合）与面数治理（≤20k/chunk） | F30 | 48h |

## 1. 目标

M7-A 建立可复用的 Blender 执行壳：探测本机 Blender 版本，以 `--background --factory-startup` 运行无头 worker，按 JSON 作业协议接收输入/输出/配方占位，提供进程隔离、超时终止、失败重试与可审计日志。后续 M7-B/C 的 5 类配方只扩展 worker 内的 recipe 实现，不再改协议。

## 2. 范围

**做**：Blender 探测与版本约束、`tools/blender-worker.py`、job/result schema v1、C# `BlenderRunner`、CLI `blender probe|run`、日志字段（输入哈希/配方哈希/Blender 版本）、fake worker 测试。

**不做**：5 类配方实现（M7-B/C）、编排与缓存（M7-D）、碰撞/面数（M7-E）、Blender GUI 自动化、第三方 addon、分布式执行、在保存热路径调用 Blender。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M7A-01 | 切片边界 | 只做 F27；配方/编排/碰撞分别由 M7-B/C/D/E 交付 |
| M7A-02 | Blender 探测 | 优先级：`GLOAMING_BLENDER` 环境变量 → `PATH` 的 `blender` → Windows 常见安装目录（`C:\Program Files\Blender Foundation\Blender <ver>\blender.exe`）；版本下限 **4.0**，推荐 4.5 LTS；版本串写入日志与缓存键 |
| M7A-03 | Worker 形态 | `tools/blender-worker.py`，由 `blender --background --factory-startup --python tools/blender-worker.py -- --job <job.json> --result <result.json>` 执行；禁止 GUI 与第三方 addon |
| M7A-04 | 作业协议 v1 | `job.json`：`{version:1, id, input, output, recipe, params, cacheKey?}`；`result.json`：`{version:1, id, status:ok\|failed\|timeout, outputs[], metrics{inputSha256,recipeHash,blenderVersion,durationMs}, error{code,message}}`；UTF-8、原子写、未知字段拒绝 |
| M7A-05 | 进程隔离 | 默认超时 **600s**（可配 1–3600s）；超时/崩溃 `kill(entireProcessTree)`；失败自动重试 **1 次**；主进程 0 崩溃；stdout/stderr 写入日志 |
| M7A-06 | CLI | `gloaming blender probe [--json]` 输出版本/路径；`gloaming blender run <job.json> [--result <path>] [--timeout <s>]`；退出码 0=成功、1=作业失败、2=Blender 环境缺失 |
| M7A-07 | 输入输出 | M7-A 支持 `.glb` 空跑（导入→导出）；`.blend/.fbx` 识别并在 M7-B 起启用；输出中间 GLB 仅写缓存目录，不注册资产库（注册留 M7-D） |
| M7A-08 | 测试 | fake worker 注入成功/崩溃/超时/坏 JSON；100 作业批处理零人工；重跑幂等；日志字段断言；本机真实 Blender 4.5.10 手测 1 次（CI 无 Blender 时仅跑 fake 路径） |
| M7A-09 | 依赖/文件 | Blender 不作为 npm/NuGet 依赖（自行安装）；新增 worker/runner 等进 SPDX allowlist（预计 +2~3） |
| M7A-10 | 停止条件 | Blender 崩溃拖垮主进程、超时无法终止进程树、日志缺关键字段、作业协议不确定 → 停止 |

## 4. 数据流

```text
job.json → gloaming blender run → BlenderRunner（探测版本/超时/重试/日志）
  → blender --background --factory-startup --python tools/blender-worker.py -- --job ... --result ...
  → result.json → CLI 输出（+ 退出码）
```

## 5. 需要回答

```text
M7A-01=A … M7A-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- 复用 `AssetOptimizer` 的 Node 子进程编排模式（参数列表、超时、进程树终止、`SKIPPED` 语义），但 Blender 缺失时 `blender run` 返回 2（环境缺失），与优化器的“不阻断构建”不同。
- `AssetLibrary` 当前只导入 `.glb/.gltf`；M7-A 的中间 GLB 不入库，M7-D 再接入注册与变体。
- 本机已安装 Blender **4.5.10 LTS**（`C:\Program Files\Blender Foundation\Blender 4.5\blender.exe`），作为真实路径手测环境；CI 使用 fake worker。