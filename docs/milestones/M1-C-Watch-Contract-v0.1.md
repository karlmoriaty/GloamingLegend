# M1-C watch 本地重建实现契约 v0.1

> 状态：**已确认（2026-12-06，W01–W10 全部确认）**
> 上游：PRD F4、M1-A/M1-B、ADR-015/016  
> 分支：`m1-c-watch`  
> 估算：40h；独立 PR。

## 1. 目标

新增：

```text
gloaming watch <scene.json|scene.cs> --output <scene.glb>
    [--cache-dir <path>] [--scene-timeout <seconds>] [--debounce-ms <milliseconds>]
```

行为链路：

```text
启动 watcher → 初始构建 → 主输入变化 → trailing-edge 防抖
→ 串行重建 → 原子替换 GLB → 失败保留旧产物并继续监听
```

M1-C 只交付本地文件监听与 GLB 重建。浏览器/WebSocket/three.js 热更属于 M1-D/M2，不在此 PR 留下未使用的端口或假协议。

## 2. 范围边界

### 包含

- JSON 与 C# 主输入文件。
- 初始构建、文件修改、原子替换式保存、删除后重建。
- 可配置防抖、重复事件合并、构建期间变化的单槽待办合并。
- 可恢复编译/语义/执行错误。
- Ctrl+C / Ctrl+Break 退出、资源释放、C# 子进程终止。
- 真实文件系统和真实 CLI 进程集成测试。

### 不包含

- 监听外部 glTF、纹理、目录或其他 C# 文件；M1-B 仍是单文件场景。
- 递归监听、glob、多场景、多输出。
- WebSocket、HTTP 服务、浏览器刷新或 runtime patch。
- watch 模式的结构化 JSON 日志协议。
- 跨平台 watcher 承诺；主支持 Windows 11，Windows 10 best-effort。

## 3. 需要拍板的公开行为

| ID | 决策点 | 推荐契约 |
| --- | --- | --- |
| W01 | watch 边界 | 仅本地重建；不提供 WS/浏览器推送 |
| W02 | 防抖 | trailing-edge 默认 500ms；`--debounce-ms` 允许 50–10000 |
| W03 | 初始校验失败 | 打印诊断并继续监听，等待修复；保留旧 GLB |
| W04 | 初始输入不存在/扩展名非法 | 立即诊断，退出 1；不假装监听未知路径 |
| W05 | 监听范围 | 只监听主输入文件名，不跟踪依赖或目录递归 |
| W06 | 日志 | 启动与构建摘要入 stdout；诊断入 stderr；不逐条打印 FS 原始事件 |
| W07 | 正常停止 | Ctrl+C / Ctrl+Break 退出 0，释放 watcher，取消 debounce 并终止在途 C# 子进程树 |
| W08 | 切片规模 | 40h 独立 PR；不并入 runtime 或预算 |
| W09 | 构建并发 | 永远串行；构建期间的变化只保留一个“最新待重建”标记 |
| W10 | 删除/重建输入 | 删除时保留旧 GLB 并报告；重建同路径文件后自动恢复 |

回复“全部确认”即采用 W01–W10；也可按编号修改。

## 4. 启动与初始构建

1. 解析并校验参数、输入/输出不同路径、输出 `.glb`。
2. 校验初始输入存在且扩展名受支持；失败退出 1。
3. 在主输入父目录创建 FileSystemWatcher，`IncludeSubdirectories=false`，Filter 为输入文件名。
4. 先启动 watcher，再执行初始构建，避免启动窗口漏掉变化。
5. 初始构建失败不退出；诊断写 stderr，继续等待变化。
6. 初始构建期间的输入变化进入单槽待办，初始构建结束后必须补建最新状态。

watcher 创建失败、输出目录无法创建等启动执行错误退出 2。

## 5. 事件与防抖状态机

监听 `Changed`、`Created`、`Deleted`、`Renamed`；NotifyFilter 至少包含 LastWrite、FileName、Size、CreationTime。

- 所有事件先规范化目标路径，只接受与主输入相同的文件。
- 每次有效事件重置 500ms trailing-edge timer。
- 防抖窗口内任意数量事件只触发一次重建。
- 不使用 `Thread.Sleep` 作为主状态机。
- timer 回调、事件回调和初始构建通过同一串行状态机协调，禁止并发执行 SceneHost/GLB 导出。
- 构建期间收到变化：设置 `pending = true` 并记录最新防抖到期；当前构建完成后只再构建一次最新状态。
- 若构建期间持续变化，完成后的那次构建仍按防抖规则等待稳定窗口。
- watcher `Error`（含内部缓冲溢出）产生一条可恢复诊断，并调度一次主输入重建；不得静默丢失该恢复机会。

## 6. 重建与失败恢复

- 每次重建都重新读取主输入；不使用事件中的旧文本。
- JSON/C# 均复用 M1-B `LoadScene` 和 SceneValidator；C# 继续使用缓存与 `--scene-timeout`。
- 输出继续使用 M1-A 同目录临时文件 + 原子替换。
- 编译错误、JSON 错误、场景异常、C# 超时、缺失资源：打印诊断，保留旧 GLB，watch 不退出。
- 文件暂时不存在：报告 `GL2200`，保留旧 GLB，继续监听 Created/Renamed。
- 输出 I/O 错误：报告执行错误并继续监听；后续输入变化可恢复。
- 同一失败签名连续出现时仍报告每次实际构建结果；不声称去重日志代表去重构建。

## 7. 停止与进程生命周期

- Ctrl+C / Ctrl+Break 设置取消并阻止事件再次排队。
- 取消防抖 timer，停止 watcher，释放事件订阅。
- 若在 C# 子进程中，取消必须触发 `Kill(entireProcessTree: true)` 并等待退出；不能仅等待 60 秒超时。
- 若正在纯 JSON 导出，取消在下一个安全点生效；不得留下半截 GLB。
- 已完成原子替换的 GLB 保持有效；未完成的临时文件清理。
- 正常用户停止退出 0；内部生命周期/协议错误退出 2。
- 重复 Ctrl+C 不触发多个并发清理。

## 8. 输出与诊断

成功摘要示例：

```text
Watching: <input>
Output: <output.glb>
Build #1 succeeded: 20548 bytes, SHA-256 <hash>
Build #2 succeeded: ...
```

- 启动摘要只在 watcher 创建成功后输出。
- 每次实际成功构建输出一次单调递增序号、字节数和 hash；duration 可输出但不得进入 GLB。
- 诊断继续使用 M1-B text 位置格式和原错误码。
- watcher 内部错误使用 `GL2301`；生命周期错误使用 `GL2302`。
- 原始事件时间戳、临时路径、机器名不得进入 GLB。
- watch 不提供 `--format json`，避免暗示尚未定义的稳定流式协议。

## 9. 测试矩阵

全部使用真实临时目录；关键路径使用真实 `gloaming` 进程，不仅 mock FileSystemWatcher。

| 类别 | 必测内容 |
| --- | --- |
| 初始构建 | JSON/C# 成功、失败继续、缺失/非法输入退出 1 |
| 修改 | 修改场景名/节点后 GLB hash 改变；成功后内容可被 SharpGLTF 回读 |
| 防抖 | 快速连续写入在一次稳定窗口后只构建一次；debounce 参数边界 |
| 串行 | 慢 C# 构建期间多次变化，无并发构建，结束后仅一次最新补建 |
| 错误恢复 | 非法编辑保留旧 GLB；修复后自动成功；连续失败不退出 |
| 删除/重建 | 删除保留旧 GLB；Created/Renamed 重建恢复 |
| 原子保存 | 模拟 replace/move 保存触发一次有效重建，不读半截 JSON |
| 输出安全 | 输出变化不触发循环；同路径拒绝；失败不破坏旧 GLB |
| 停止 | Ctrl+C 退出 0；C# 在途子进程/其孙进程退出；无 watcher/timer 残留 |
| watcher Error | 注入/可控触发后调度恢复重建并报告 GL2301 |
| 回归 | 全部 M1-A/M1-B 测试；build/validate 输出与 hash 不变 |

测试使用有界等待和文件/输出观察，不依赖无限 sleep；失败时打印最近 stdout/stderr。

## 10. CI 验收

1. locked restore + Release build。
2. 全部单元测试与真实 watch 集成测试。
3. SceneModel 分支覆盖率仍 ≥80%。
4. JSON watch：初建 → 非法编辑 → 修复 → 新 hash。
5. C# watch：初建 → 缓存重建 → Ctrl+C。
6. Native AOT 发布后执行真实 watch JSON/C#，验证 SceneHost 生命周期。
7. 上传 build/AOT 日志、分项目 TRX/Cobertura、watch stdout/stderr、validator 和 GLB。

## 11. 与 PRD 的偏离

| ID | 偏离 | 后续 |
| --- | --- | --- |
| D-M1C-01 | watch 只重建本地 GLB，不推送浏览器 | M1-D runtime 加载；M2 F6 WS/patch |
| D-M1C-02 | 仅主输入文件，不跟踪外部依赖 | 外部资产切片另定依赖图 |
| D-M1C-03 | 不提供 watch 的结构化 JSON 流协议 | 有编辑器机器需求时再冻结 |
| D-M1C-04 | 主支持 Windows 11，其他 OS 不做本切片验收 | 与 ADR-5 一致 |

## 12. 停止条件

- 无法可靠终止在途 SceneHost/孙进程：停止交付。
- 构建可并发进入或失败覆盖旧 GLB：停止交付。
- 删除/重建或原子保存不能恢复：停止交付。
- 为通过测试而降低防抖断言、删除真实进程测试或引入无限等待：不接受。
- 若需要 WS、依赖图或多文件支持，另开决策，不扩大本 PR。