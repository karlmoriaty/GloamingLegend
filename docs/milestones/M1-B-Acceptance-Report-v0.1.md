# M1-B C# 场景输入验收报告 v0.1

> 日期：2026-12-06  
> 范围：[M1-B 实现契约](M1-B-CSharp-Input-Contract-v0.1.md) / ADR-016  
> 结论：**M1-B 完成；完整 M1 仍在进行。**

## 1. 交付链路

```text
interior.scene.cs
  → win-x64 Native AOT gloaming.exe
  → dotnet exec scene-host/GloamingLegend.SceneHost.dll
  → Roslyn 编译 + collectible AssemblyLoadContext
  → canonical JSON → CLI 再次校验 → SharpGLTF → GLB
```

- `.scene.json` 原路径保持兼容。
- SceneHost 负载实际随 AOT 发布目录分发，不依赖开发机源码路径。
- 本切片不包含 watch、多文件、自定义 csproj/NuGet、runtime 或热重载。

## 2. 绿色构建与测试

CI run：https://github.com/karlmoriaty/GloamingLegend/actions/runs/47640507102

| 项目 | 结果 |
| --- | --- |
| Release build | 0 warning / 0 error，见 artifact `build.log` |
| SceneModel.Tests | 248/248 |
| Gltf.Tests | 16/16 |
| Cli.Tests | 23/23 |
| CSharpScene.Tests | 29/29 |
| **总计** | **316/316，0 失败、0 跳过** |
| SceneModel 覆盖率 | **97.58% 行 / 97.20% 分支**（889/911、487/501） |
| Native AOT | 发布成功，真实执行 JSON/C# validate/build |
| SceneHost 负载 | CI 显式检查 AOT 目录存在并成功使用 |
| Schema | 0 error / 0 warning |
| Khronos validator | C# 与 AOT C# GLB 均 0 error / 0 warning；3 info；报告未截断 |

四份 TRX 分目录保存，Cobertura 分支覆盖率门槛由 CI 强制执行。

## 3. C# 契约与诊断证据

- `SceneDefinition.Scene()` 提供唯一公开场景入口。
- 支持全局与命名空间入口；InteriorScene 使用命名空间入口。
- 零入口、多入口、无公开无参构造、null 返回均返回 `GL2203` / 退出 1。
- Roslyn `CS0103` 测试锁定绝对文件路径、1-based 行列和结构化 JSON。
- `CS0219` 验证 warning-as-error。
- 场景执行异常返回 `GL2202` / 退出 2；`--diagnostics` 输出完整结构并省略空位置字段。
- JSON 场景诊断不因新增 file/line/column 可空字段而改变原有序列化形状。

## 4. 缓存、并发与进程证据

| 场景 | 真实验收结果 |
| --- | --- |
| 冷缓存 miss → 热缓存 hit | 同 key，canonical JSON 字节一致 |
| 源内容变化 | 生成新 key；旧 key 保留 |
| 缓存 DLL 损坏 | 自动删除并重编译，不执行坏程序集 |
| 两个并发冷缓存 SceneHost | 一次 miss、一次 hit、一个 key、输出一致、无 tmp |
| stdout/stderr 各 >2MiB | 无管道死锁；result 与 CLI JSON 协议不受污染 |
| 无 result 的宿主非零退出 | `GL2202`，保留宿主错误详情 |
| 非法 result JSON | `GL2202` 无效协议诊断 |
| 超时 | `GL2204`，Kill 整棵进程树；fixture 子 PID 确认退出 |
| host 缺失 | `GL2205` / 退出 2 |
| cache-dir 指向文件 | 失败且不覆盖用户文件、不生成 GLB |
| 编译/执行失败 | 保留上一份 GLB，无临时文件残留 |

缓存 key 包含源字节、规范绝对路径、SceneModel 内容 hash、SceneHost 版本和 runtime 标识。缓存只影响性能，可整体删除。

## 5. 字节级确定性

C# 场景生成的 canonical JSON 与仓库 `interior.scene.json` 完全一致：

```text
7c3e7d4bc4b0e3835fa8858a0988edb702af8aacbb1003c8b0615729deec54f2
```

CI 中以下四份 GLB 均为 20548 字节，SHA-256 全部相同：

- 托管 CLI + JSON：`first.glb`
- 托管 CLI + C#：`csharp.glb`
- AOT CLI + JSON：`aot-interior.glb`
- AOT CLI + C#：`aot-csharp.glb`

```text
7cf84d63e36e80e29a3ad8d26fd59efb3a65e1fea8d9d6f5a2e093126eff15a2
```

该值与 M1-A 基线一致，没有通过更新基线掩盖模型漂移。

## 6. 变更内容

- `src/GloamingLegend.SceneModel/`：SceneDefinition、宿主结果协议、可选文件位置诊断。
- `src/GloamingLegend.SceneHost/`：Roslyn 编译、缓存、ALC、入口执行与结果协议。
- `src/GloamingLegend.Cli/`：C# 输入、进程编排、超时、参数与诊断、SceneHost 发布负载。
- `samples/InteriorScene/`：真实 `interior.scene.cs`，与 canonical 样例共用构造逻辑。
- `tests/GloamingLegend.CSharpScene.Tests/`：29 个真实契约/集成测试。
- `tests/GloamingLegend.CSharpScene.Tests.FakeHost/`：无 result/坏 result 协议 fixture。
- `.github/workflows/ci.yml`：四路产物与 AOT SceneHost 验收、artifact 上传。
- `docs/adr/ADR-016-CSharp-SceneHost.md`、本契约/报告、README、CHANGELOG。

精确文件清单见 PR #2。

## 7. 与 PRD 的偏离

仅保留契约已批准的 D-M1B-01～05：

1. C# 输入需要 .NET 10 SDK 与随附托管 SceneHost；完整 dotnet tool 打包归 M5。
2. 仅支持单文件和固定 SceneModel/BCL 引用。
3. 不提供沙箱；C# 是受信任的本机代码。
4. watch 归后续独立切片。
5. 任意 C# 副作用不保证纯度；hash 保证覆盖纯样例和固定 fixture。

Scene JSON `schemaVersion` 仍为 1；无迁移负担。无新增计划外偏离。

## 8. 已知风险与后续

- SceneHost 需要随 CLI 目录完整分发；M5 必须验证 dotnet tool/NuGet 打包，不只验证 publish 目录。
- C# 异常诊断保留完整异常文本，适用于本机受信任开发场景；未来服务化时不能直接暴露给不可信调用方。
- GitHub Actions 对当前 v4 action 报告 Node 20 deprecation annotation，但运行被 runner 强制使用 Node 24 且全绿；属上游 action 运行时提示，不是场景测试 warning。
- 本切片无 UI/runtime，因此无截图；未使用视觉预览冒充运行结果。