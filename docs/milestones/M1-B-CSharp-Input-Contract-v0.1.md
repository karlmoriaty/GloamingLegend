# M1-B C# 场景输入实现契约 v0.1

> 状态：已确认（2026-12-06，用户指令“开始做 M1-B”，采用 B01–B05 推荐值）  
> 上游：M1-A 契约、ADR-015、PRD F1/F4  
> 分支：`m1-b-csharp-scene-input`  
> 估算：72h；独立 PR，不包含 watch 或 M2。

## 1. 目标与边界

打通：

```text
interior.scene.cs
  → Native AOT gloaming CLI
  → 托管 SceneHost 子进程（Roslyn + collectible AssemblyLoadContext）
  → canonical JSON
  → SceneModel 校验
  → 确定性 GLB
```

支持：

- `gloaming validate/build` 接收 `.scene.cs`，原 `.scene.json` 行为保持不变。
- 单文件 C# 场景、固定 SceneModel/BCL 引用、编译诊断、缓存、超时和失败原子性。
- C# 样例与其 canonical JSON 产生相同 GLB。

不支持：

- watch、WebSocket、热重载。
- 自定义 `.csproj`、额外 NuGet 包、多文件编译和源生成器。
- 安全沙箱、不受信任场景执行、跨平台 CLI 发布。
- 外部几何合入、纹理、预算和 runtime。

## 2. C# 作者契约

SceneModel 新增：

```csharp
public abstract class SceneDefinition
{
    public abstract SceneDocument Scene();
}
```

每个 `.scene.cs` 必须包含**恰好一个**公开、非抽象的 SceneDefinition 子类，并具有公开无参构造函数：

```csharp
using GloamingLegend.SceneModel;

public sealed class InteriorScene : SceneDefinition
{
    public override SceneDocument Scene()
    {
        return new SceneBuilder("interior", "暮色室内")
            // ...
            .Build();
    }
}
```

- 类可以位于命名空间或全局命名空间。
- 其他辅助 class/struct/record 可以存在，但不能同时公开第二个可实例化场景入口。
- `Scene()` 必须返回非 null SceneDocument。
- C# 使用 `LanguageVersion.Latest`、Nullable enable、Release 优化；编译 warning 按 error 处理。
- 固定引用为 .NET 10 TPA/BCL 与 GloamingLegend.SceneModel；其他程序集不保证可解析。

## 3. 为什么使用 SceneHost 子进程

| 方案 | 结论 |
| --- | --- |
| 在 AOT CLI 内嵌 Roslyn | 否决：动态编译与加载违反 Native AOT 一等约束 |
| 生成临时 csproj 并引用本机 SceneModel 源码 | 否决：工具安装后源码路径不存在，缓存 PDB 和包分发不可靠 |
| 随 CLI 携带托管 SceneHost 与依赖，AOT CLI 调 `dotnet exec` | **采用** |

- SceneHost 是普通 `net10.0` 托管程序集，允许 Roslyn 和反射。
- CLI 发布目录携带 `scene-host/` 负载；AOT 主程序不反射加载场景。
- 场景在 collectible AssemblyLoadContext 中加载；JSON 写出后即卸载，不把用户类型带入 CLI。
- `.scene.cs` 输入需要 .NET 10 SDK；纯 JSON 路径不需要 Roslyn 或 SDK 编译。

## 4. CLI 扩展

```text
gloaming validate <scene.scene.json|scene.scene.cs> [--format text|json]
    [--cache-dir <path>] [--scene-timeout <seconds>]

gloaming build <scene.scene.json|scene.scene.cs> --output <scene.glb>
    [--diagnostics <diagnostics.json>] [--cache-dir <path>] [--scene-timeout <seconds>]
```

- `--scene-timeout` 默认 60 秒，允许 1–600；只限制 C# 子进程，不改变 JSON 校验。
- `--cache-dir` 默认 `cache/scene-csharp`，相对当前工作目录解析。
- `GLOAMING_CACHE_DIR` 可覆盖默认 cache 根；显式 `--cache-dir` 优先。
- `GLOAMING_SCENE_HOST` 可指定 SceneHost.dll，供测试和非标准部署使用；默认 `<CLI目录>/scene-host/GloamingLegend.SceneHost.dll`。
- `.cs` / `.json` 扩展名不区分大小写；其他扩展名返回输入诊断。
- C# 输出的临时 canonical JSON 不作为事实源，不进入用户输出目录。

## 5. 编译与缓存契约

缓存 key 的 SHA-256 输入至少包括：

1. 源文件字节。
2. 规范化源文件绝对路径（保证 PDB 异常位置不串用）。
3. SceneModel 程序节内容 hash。
4. SceneHost 程序集版本。
5. 当前 .NET runtime 标识。

每个 key 下保存 `scene.dll` / `scene.pdb`；编译失败不写成功缓存。

- 编译和缓存替换使用同 key 的跨进程命名 mutex。
- DLL/PDB 使用同目录临时文件 + 原子替换。
- 缓存损坏时删除该 key 的无效输出并重编译一次，不直接执行损坏程序集。
- 不同 cache key 不共享可变编译输出。
- 缓存路径、临时路径、编译时间和机器名不得进入 GLB。
- 缓存可整体删除；删除后只影响性能，不影响产物字节。
- 运行临时 JSON/result 使用独立 GUID 目录，调用结束清理。

## 6. 诊断与退出码

`SceneDiagnostic` 增加可选 `file` / `line` / `column`，仅非空时写入 JSON；原 JSON 场景诊断保持原形状。

- C# 编译错误使用 Roslyn 原始 `CSxxxx` code，并给出源文件绝对路径、1-based 行列和 invariant message。
- 编译 warning 因视为 error 而使命令失败。
- 文件、行、列字段不参与 SceneModel 的 RFC 6901 `path`；后者仍用于 JSON 字段定位。
- text 格式位置为 `path(line,column): CODE message`；无文件信息时继续使用 `CODE path: message`。
- 多个编译诊断按 file、line、column、code、message 确定性排序。

新增主机诊断：

| code | 含义 | CLI 退出码 |
| --- | --- | ---: |
| GL2200 | 不支持的扩展名、源文件读取失败 | 1 |
| GL2202 | 场景执行异常、宿主崩溃或结果协议无效 | 2 |
| GL2203 | SceneDefinition 入口数量/构造函数/返回值不合法 | 1 |
| GL2204 | 超时或缓存锁等待超时 | 2 |
| GL2205 | dotnet/SceneHost 缺失或进程启动失败 | 2 |

已有语义诊断保持原 code；Builder/SceneValidator 失败退出 1。CLI 进程参数错误仍为 2。

## 7. 进程与输出安全

- CLI 使用 `dotnet exec SceneHost.dll`，不重定向 shell、不拼接命令行字符串。
- 所有参数通过 ProcessStartInfo.ArgumentList 传递。
- stdout/stderr 异步完整读取，避免管道死锁。
- 超时执行 `Kill(entireProcessTree: true)` 并等待退出；测试证明不会遗留宿主进程。
- 宿主通过独立 result JSON 文件与 CLI 通信；场景 Console 输出不能伪造结果协议。
- 编译失败、入口失败、场景异常、超时和导出失败均不生成/替换目标 GLB。
- build 的 GLB 原子替换继续复用 M1-A 实现。

## 8. 信任与确定性边界

- `.scene.cs` 是本机**受信任代码**，具有当前用户权限；SceneHost 不是安全沙箱。
- 不禁止文件、网络、环境变量、反射或当前时间 API；文档必须明确这一点。
- 对同一 SceneModel，canonical JSON/GLB 确定性保证不变。
- 对包含 `DateTime.Now`、随机数等副作用的 C#，不承诺跨次执行得到同一模型；CI 只对纯样例和固定 fixture 验证字节确定性。
- 不用静态扫描伪装成安全隔离或纯度证明。

## 9. InteriorScene 样例

- 新增 `samples/InteriorScene/interior.scene.cs`，包含唯一 SceneDefinition 入口。
- 保留现有 C# sample 项目用于 canonical JSON 重建。
- `.scene.cs` 与 `InteriorSceneDefinition.Create()` 共用场景构造逻辑，避免两份场景悄悄漂移。
- CI 分别执行：
  - JSON → GLB。
  - C# → GLB。
  - 两者 SHA-256 与 M1-A 基线一致。
- 编译诊断、缓存 miss/hit、缓存删除重建、超时和失败原子性均使用独立 fixture。

## 10. 验收矩阵

| 类别 | 必测内容 |
| --- | --- |
| 入口 | 全局/命名空间入口、零入口、多入口、无公开无参构造、抽象类、null 返回 |
| 编译 | 合法 BCL/SceneModel 引用、CS 错误位置、warning-as-error、未知外部包 |
| 缓存 | miss 后 hit、内容变化换 key、路径变化换 key、SceneModel hash 变化、损坏后重编译、并发同 key |
| 进程 | 非零退出、无 result、非法 result、dotnet/host 缺失、超时 Kill 进程树、管道大输出 |
| CLI | .json 回归、.cs validate/build、0/1/2、text/json diagnostics、cache/timeout 参数 |
| 原子性 | 每种 C# 失败均保留旧 GLB；无临时文件残留 |
| 确定性 | C#/JSON 样例 GLB 与 M1-A SHA-256 一致；不同 cache/cwd 不改变 |
| AOT | windows-latest 发布 AOT，携带 SceneHost 后真实构建 C# 样例 |

SceneModel 分支覆盖率门槛仍 ≥80%；新增 SceneHost/CLI 高风险路径必须有实际子进程集成测试，不能只用 mock。

## 11. 与 PRD/M1-A 的偏离

| ID | 偏离 | 后续 |
| --- | --- | --- |
| D-M1B-01 | C# 输入需要 .NET 10 SDK，托管 SceneHost 随 AOT CLI 分发 | M5 完善工具打包与安装文档 |
| D-M1B-02 | 仅单文件、固定引用；不支持自定义 csproj/NuGet | 真实 dogfood 需要时另立契约 |
| D-M1B-03 | 不提供 C# 沙箱或纯度证明 | 文档明确只运行受信任场景 |
| D-M1B-04 | watch 仍后置 | M1-C 独立 PR |
| D-M1B-05 | C# 副作用可导致模型不确定，只对纯样例做 hash 保证 | 长期约束，不宣称静态修复 |

## 12. 实施停止条件

- 若 AOT 发布目录没有完整 SceneHost 负载，或 C# 样例只能在开发机路径运行，停止并修复部署，不通过 CI 特判掩盖。
- 若超时不能可靠终止子进程，停止交付。
- 若 C# 与 JSON 样例 hash 不同，先定位模型漂移，不修改基线 hash。
- 任何多文件/NuGet/watch 新需求均另开决策，不挤入本 PR。