# ADR-016：通过托管 SceneHost 子进程支持 C# 场景

- 状态：已接受
- 日期：2026-12-06
- 对应功能：F1、F4；为 F10 的 Roslyn 路径建立基础
- 详细契约：[M1-B C# 场景输入契约](../milestones/M1-B-CSharp-Input-Contract-v0.1.md)

## 背景

M1-A CLI 以 Native AOT 为一等约束，但只接收 JSON。M1-B 必须接受 `.scene.cs`。Roslyn 编译、用户程序集反射加载和动态代码生成不能直接放入 Native AOT 主进程。

## 决策

1. AOT CLI 保持只负责参数、进程、校验和 GLB 导出。
2. 新增随 CLI 分发的托管 `SceneHost`，由 `dotnet exec` 启动。
3. SceneHost 使用 Roslyn 编译单文件 C#，在 collectible AssemblyLoadContext 中执行唯一 SceneDefinition 入口。
4. SceneHost 输出临时 canonical JSON，CLI 从原场景目录解析资源并再次校验。
5. 使用内容/路径/依赖/runtime 联合 hash 缓存 DLL/PDB；缓存不参与产物事实源。
6. C# 编译问题退出 1；执行、启动和超时问题退出 2。
7. 仅执行受信任代码，不声称沙箱、安全隔离或纯度保证。
8. watch、自定义 csproj 和额外 NuGet 引用后置。

## 后果

- AOT 发布由单程序扩展为“AOT CLI + scene-host 托管负载”。
- C# 输入需要 .NET 10 SDK；JSON 路径不受影响。
- 进程协议、超时终止、缓存并发与损坏恢复必须有真实集成测试。
- SceneHost 的 Roslyn 能力可在 M4/F10 复用，但本切片不实现热重载。

## 备选与否决

- CLI 内嵌 Roslyn：与 Native AOT 冲突，否决。
- 放弃 AOT：违反既定约束，否决。
- 临时 csproj 引用仓库源码：安装后不可用，否决。
- 把 C# 输出 JSON 当作另一份人工事实源：否决；它只是缓存中的进程交换数据。