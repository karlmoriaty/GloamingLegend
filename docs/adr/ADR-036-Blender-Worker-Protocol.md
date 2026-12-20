# ADR-036：Blender 无头工作器与作业协议

- 状态：已接受
- 日期：2026-12-13
- 对应功能：F27（M7-A）
- 契约：[M7-A Blender 无头工作器与作业协议契约](../milestones/M7-A-Blender-Worker-Contract-v0.1.md)

## 背景

M7 需要把 Blender 作为几何处理服务接入资产管线。第一个切片的职责不是配方，而是建立稳定的执行壳：探测 Blender、以无头模式运行 worker、定义 job/result 协议、保证 Blender 崩溃/卡死不会拖垮主进程，并留下可审计日志。后续 5 类配方只扩展 worker 内部实现。

## 决策

1. **Blender 探测**：`GLOAMING_BLENDER` 环境变量 → `PATH` 的 `blender(.exe)` → Windows `Program Files/Blender Foundation/Blender *`（版本倒序）；版本下限 **4.0**，推荐 4.5 LTS；版本串写入日志与 result metrics。
2. **Worker 形态**：`tools/blender-worker.py` 由 `blender --background --factory-startup --python <worker> -- --job <job> --result <result>` 执行；禁止 GUI/第三方 addon。
3. **作业协议 v1**：`job.json` 字段 `{version:1, id, input, output, recipe, params, cacheKey?}`，未知字段拒绝（`BL7002`）；`result.json` 字段 `{version:1, id, status:ok|failed|timeout, outputs[], metrics{inputSha256,recipeHash,blenderVersion,durationMs}, error}`；UTF-8、临时文件 + `os.replace`/`File.Replace` 原子写。
4. **进程隔离**：默认超时 600s（可配 1–3600s）；超时/崩溃 `Kill(entireProcessTree)`；M7-A 单次执行，失败自动重试 1 次由 M7-D 编排层落地；主进程 0 崩溃。
5. **日志**：`<job>.log` 记录 Job、Blender 路径、`InputSha256`、`RecipeHash`、Timeout、ExitCode、Status、stdout、stderr。
6. **CLI**：`gloaming blender probe [--json]` 与 `gloaming blender run <job.json> [--result] [--log] [--timeout]`；退出码 0=成功、1=作业失败、2=Blender/worker 环境缺失。
7. **输入输出**：M7-A 支持 `.glb` 导入→导出空跑；`.blend/.fbx` 在 M7-B/C 配方中启用；输出中间 GLB 只写缓存目录，不注册资产库。
8. **测试**：`IBlenderProcessRunner` 可注入 fake runner，覆盖成功/超时/崩溃（无 result）/坏 JSON/100 作业批处理；真实 Blender 4.5.10 本机手测 1 次。

## 后果

- 新增 `GloamingLegend.Blender` 项目（`BlenderLocator`、`BlenderProcessRunner`、`BlenderRunner`）、`tools/blender-worker.py`、CLI `BlenderCli`；SPDX allowlist 扩到 **52** 文件（新增 python 头格式）。
- 实测：本机 Blender 4.5.10 LTS，室内样例 GLB 导入→导出 3,739ms，input SHA-256 与 M1-A 基线一致；日志字段齐全。
- `BlenderRunner` 以接口注入进程执行，CI 无 Blender 时仍可跑全部 fake 路径；真实路径只在有 Blender 的机器执行。
- 中间 GLB 由 Blender 重新导出，字节与 C# 导出不同（17,812 vs 20,548 bytes），不承诺与 M1-A 哈希一致；M7-D 才定义缓存与入库口径。

## 备选方案

- 直接在 CLI 内嵌 Blender Python：破坏进程隔离，放弃。
- 用 subprocess 启动 `blender --python-expr`：无法稳定传递 job/result 与日志，放弃。
- 以 `.blend` 为唯一输入：PRD 要求 `.blend/.fbx/.glb` 三格式，放弃。
- 失败重试放在 worker 内：Blender 崩溃时 worker 已死，重试必须由 C# 侧编排，放弃。