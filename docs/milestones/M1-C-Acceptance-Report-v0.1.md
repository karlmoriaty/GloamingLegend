# M1-C watch 本地重建验收报告 v0.1

> 日期：2026-12-06  
> 范围：[M1-C watch 契约](M1-C-Watch-Contract-v0.1.md) / ADR-017  
> 结论：**M1-C 完成；完整 M1 仍在进行。**

## 1. 交付行为

```text
gloaming watch <scene.json|scene.cs> --output <scene.glb>
    [--cache-dir <path>] [--scene-timeout <seconds>] [--debounce-ms <50-10000>]
```

- 默认 500ms trailing-edge 防抖。
- watcher 先于初始构建启动；主循环串行执行所有构建。
- Changed/Created/Deleted/Renamed 只更新版本和最后事件时间。
- 构建期间变化合并为一个最新待办，仍遵守稳定窗口。
- 失败保留旧 GLB 并继续；删除后可重建恢复。
- Ctrl+C/Ctrl+Break 退出 0；C# 在途宿主及子进程树终止。
- 不包含 WS、递归依赖监听、runtime 或 watch JSON 流协议。

## 2. 绿色 CI 与测试

CI run：https://github.com/karlmoriaty/GloamingLegend/actions/runs/47648823395

| 项目 | 结果 |
| --- | --- |
| Release build | 0 warning / 0 error |
| SceneModel.Tests | 248/248 |
| Gltf.Tests | 16/16 |
| Cli.Tests | 23/23 |
| CSharpScene.Tests | 29/29 |
| Watch.Tests（托管） | 25/25 |
| **唯一测试总计** | **341/341，0 失败、0 跳过** |
| Watch.Tests（AOT CLI + 发布 SceneHost） | **25/25 再验通过** |
| SceneModel 覆盖率 | 97.58% 行 / 97.20% 分支 |
| Khronos validator | 0 error / 0 warning，3 info |
| Native AOT | 发布成功，JSON/C# build 与完整 watch suite 均真实执行 |

证据 artifact：`m1-c-evidence`，包含 build/AOT 日志、六份 TRX（含 Watch/WatchAot）、Cobertura、托管/AOT watch 日志、validator 和四份 GLB。

## 3. 真实文件系统验收

| 契约 | 证据 |
| --- | --- |
| 初建与修改 | 修改场景名后 hash 改变；SharpGLTF 回读新场景名 |
| 防抖 | 快速连续写入只产生一个稳定窗口后的构建 |
| 串行合并 | 门闩式慢 SceneHost 中多次变化，无并发，最新状态只补建一次 |
| 错误恢复 | 非法 JSON 保留旧 GLB；修复后成功；进程不退出 |
| 删除/重建 | 删除输出 `GL2200` 并保留旧 GLB；重建后替换 |
| 原子保存 | move/replace 保存触发有效重建，不读取半截 JSON |
| 输出安全 | 输出变化不循环；同路径拒绝；失败保留旧产物 |
| C# 缓存重建 | watch 复用 SceneHost 与缓存，修改后产生新 GLB |
| 初始失败 | 初始非法内容继续监听；缺失/非法扩展退出 1 |
| watcher Error | 可控 OnError 触发 `GL2301`，随后真实完成 build #2 |
| 参数 | debounce 50/500/10000 边界与非法值均验证 |

## 4. Ctrl+C 根因与最终证据

实现期发现：Windows `CREATE_NEW_PROCESS_GROUP` 默认禁用 Ctrl+C。测试从共享控制台改为被测进程独立控制台后，仍需在 CLI 内显式 `SetConsoleCtrlHandler(NULL, false)` 启用。

最终生产行为：

1. 原生控制台处理器接收 Ctrl+C/Ctrl+Break。
2. 取消 watch token 和 debounce 等待。
3. C# Loader 的取消注册调用 `Kill(entireProcessTree: true)`。
4. 等待管道与进程收束，清理 `cache/runs/<guid>`。
5. watch 退出 0。

两个真实用例分别覆盖：

- 成功构建后的空闲 watch：退出 0、GLB 保留、无 tmp。
- 门闩阻塞的在途 C# SceneHost：watch 退出 0、宿主 PID 确认退出、run 目录与 tmp 清理。

同一套 25 个 watch 测试已在 AOT CLI 上再次通过，未使用普通 Kill 冒充 Ctrl+C 成功。

## 5. 确定性与回归

JSON/C# × 托管/AOT 四份 GLB 均保持 M1-A 基线：

```text
20548 bytes
7cf84d63e36e80e29a3ad8d26fd59efb3a65e1fea8d9d6f5a2e093126eff15a2
```

Scene JSON `schemaVersion = 1` 不变；现有 build/validate 和 C# 缓存测试全部通过。

## 6. 变更文件与文档

- `src/GloamingLegend.Cli/WatchRunner.cs`：串行防抖重建状态机。
- `ConsoleCancellation.cs`：Windows 原生 Ctrl 处理与进程组启用。
- `SceneCSharpLoader.cs`：取消注册和进程树终止。
- `tests/GloamingLegend.Watch.Tests/`：25 个真实测试及可控 SceneHost/watcher fixture。
- CI、README、CHANGELOG、ADR-017、本契约和本报告。

精确 23 文件清单见 PR #3。

## 7. 与 PRD 的偏离

维持已确认 D-M1C-01～04：

1. 仅本地 GLB 重建，不推送 WS/浏览器。
2. 仅主输入，不跟踪外部依赖。
3. 不提供 watch 结构化 JSON 流协议。
4. 主支持 Windows 11，其他平台不在本切片承诺。

无新增计划外偏离。

## 8. 风险与后续

- watch 长期运行依赖 Windows FileSystemWatcher；Error 后会重建，但不做跨平台承诺。
- 目前只观察主输入；外部资产/多文件需要独立依赖图契约。
- M1-D 才实现 three.js runtime 加载；M2 才定义 WS/patch 热更。
- 本切片无 UI/runtime，因此没有渲染截图。