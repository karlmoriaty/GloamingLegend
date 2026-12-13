# M7-A Blender 无头工作器验收报告 v0.1

> 日期：2026-12-13
> 契约：[M7-A Blender 无头工作器与作业协议契约](M7-A-Blender-Worker-Contract-v0.1.md) / [ADR-036](../adr/ADR-036-Blender-Worker-Protocol.md)
> 结论：**Blender 探测、无头 worker、job/result v1、进程隔离/超时、CLI 与日志完成；真实 Blender 4.5.10 空跑通过。配方、编排缓存与碰撞按计划留 M7-B–E。**

## 1. 交付

- `GloamingLegend.Blender`：`BlenderLocator`（env/PATH/常见安装目录、版本解析与 ≥4.0 校验）、`BlenderProcessRunner`（超时/进程树终止）、`BlenderRunner`（job 校验、绝对路径、input SHA-256、recipe hash、result/log 原子写）。
- `tools/blender-worker.py`：`--background --factory-startup` 下导入 GLB → 导出 GLB，写 result v1（无配方变换）。
- CLI：`gloaming blender probe [--json]`、`gloaming blender run <job.json> [--result] [--log] [--timeout]`；退出码 0/1/2。
- 测试：Blender.Tests 11/11（探测、版本、成功、超时、缺 result、未知字段、100 作业）。
- CI：测试矩阵加入 `Blender` 项目；SPDX allowlist 52 文件（新增 python 头格式）。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Desktop/CLI 构建 | **0 warning / 0 error** |
| Blender.Tests | **11/11** |
| 真实 Blender | `4.5.10 LTS`（`C:\Program Files\Blender Foundation\Blender 4.5\blender.exe`） |
| probe | `Blender: 4.5.10 LTS`；`--json` 输出 `{path,version}` |
| 真实 job | `Status: ok`，3,739ms；input SHA-256 与 M1-A 基线 `7cf84d63…15a2` 一致；输出 GLB 17,812 bytes |
| 日志字段 | Job / Blender / InputSha256 / RecipeHash / Timeout / ExitCode / Status / stdout / stderr |
| 超时/崩溃路径 | fake runner 覆盖 `timeout`（BL7004）与缺失 result（BL7005） |
| 100 作业批处理 | 100/100 成功、零人工 |
| SPDX | **52/52** |

复现命令：

```text
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll blender probe --json
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll blender run artifacts/m7-a/job.json --timeout 300
```

## 3. 与契约的偏离说明

- **重试位置**：契约 M7A-05 的“失败自动重试 1 次”由 M7-D 编排层落地（M7-A 的 `BlenderRunner` 单次执行；fake runner 已覆盖单次失败语义）。M7-A 仅保证进程隔离、超时与结果可重跑。
- **真实路径测试**：CI 无 Blender，真实 job 为本机手工验收；CI 运行 fake runner 全覆盖。
- **输出哈希**：Blender 重新导出的 GLB 与 C# 导出字节不同（17,812 vs 20,548），M7-A 不承诺哈希一致；归一化一致性在 M7-B 配方验收。
- **输入格式**：M7-A 只启用 `.glb` 空跑；`.blend/.fbx` 在 M7-B/C 配方中启用。
- **Worker 占位**：`recipe` 字段被记录但 M7-A 不执行任何变换；配方从 M7-B 开始实现。

## 4. 待办

- M7-B：修改器/归一化、布尔 + 非流形阻断、材质槽与命名清理。
- M7-C：Decimate LOD 链、UV 展开/贴图烘焙。
- M7-D：作业编排、内容哈希缓存、批处理、失败恢复。
- M7-E：碰撞代理与面数治理。