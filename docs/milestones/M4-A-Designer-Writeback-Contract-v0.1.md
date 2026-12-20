# M4-A Designer 写回契约 v0.1（已确认）

> 状态：**作者已确认（M4A-01～M4A-11 = A，2026-12-11）**
> 上游：PRD F9 / F11、ADR-4 双源双向、D12 opaque 边界、M3 编辑器内核
> 分支：`m4-a-designer-writeback`
> 估算：F9 100h + F11 最小护栏 20h = 120h

## 1. 目标

把 M3 检查器的内存编辑通过 Roslyn 写回机器所有的 `.designer.cs`：连续两次写回字节一致（幂等）、写回后 `dotnet build` 0 error、写回前后声明式场景的 GLB 哈希一致；写入前自动快照，hash 冲突 100% 拦截。

## 2. 范围

**做**：`ComposeDesigner(SceneBuilder)` partial 模板（样例迁移）、Roslyn 确定性生成器、designer 文件 hash 与冲突检测、原子写入、写前快照、Desktop Ctrl+S 保存与状态、CLI `designer write`、golden/回归测试。

**不做**：代码→模型重建与 opaque 识别（M4-B）；完整快照恢复中心与 AI 四件套审计（M4-C）；多场景；代码格式化 UI。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M4A-01 | 模板兼容 | 新增 partial `ComposeDesigner(SceneBuilder)` 模板；仅迁移 `samples/InteriorScene`；旧 `Scene()` 场景保持可运行但写回禁用（编辑器显示“未启用 Designer”） |
| M4A-02 | 文件位置 | `<scene 基名>.designer.cs` 与 `.scene.cs` 同目录；文件头 `// GLOAMINGLEGEND-HASH: <sha256>` |
| M4A-03 | 生成方式 | Roslyn `SyntaxFactory`；LF、两空格缩进；节点/材质按 id 排序；省略默认值；只生成 designer-owned 节点/材质，手写节点不动 |
| M4A-04 | 幂等 | 同一 `SceneDocument` 连续写两次字节一致；CI golden 校验 |
| M4A-05 | 冲突 | 写前校验现有 designer body hash；不一致或缺少 hash 头 → `GL3001`，停止写入、保留原文件；不静默覆盖 |
| M4A-06 | 快照 | 每次写前复制 designer 到 `%LocalAppData%\GloamingLegend\snapshots\<scene>\<utc>-<hash>.designer.cs`，保留最近 50；M4-A 只创建快照，恢复入口在 M4-C |
| M4A-07 | 保存 UX | Ctrl+S 写回；状态栏“已保存”/“未写回（M4）”；成功后触发 watch 重建；失败保留内存状态并显示 `GL3001/GL3002` |
| M4A-08 | CLI | `gloaming designer write <scene.cs> --input <model.json> [--snapshot-dir <path>]`；退出码 0/1/2；输出写入路径、hash、快照路径 |
| M4A-09 | 验收 | 100 节点 golden；两次写回无 diff；写回后 `dotnet build` 0 error；`gloaming build` GLB SHA-256 与写前一致；冲突演练 100% 拦截；快照文件可读取 |
| M4A-10 | 诊断码 | `GL3001` designer 冲突；`GL3002` 写回/快照失败；`GL3003` 无 Designer 模板（写回禁用） |
| M4A-11 | 停止条件 | 任何无 hash 覆盖、写回后 build 失败、两次写回 diff、快照不可读取、写回改动手写节点 → 停止 |

## 4. 数据流

```text
M3 内存 SceneDocument + designer-owned id 集
        │ Ctrl+S / gloaming designer write
        ▼
DesignerWriter：校验 hash → 生成 .designer.cs（Roslyn）→ 快照 → 原子替换
        │
        ▼
watch → Roslyn 编译 → GLB + model.json → 视口/树/检查器刷新
```

## 5. 模板形态

```csharp
// InteriorScene.cs（手写）
public sealed partial class InteriorScene : SceneDefinition
{
    public override SceneDocument Scene()
    {
        var builder = new SceneBuilder("interior", "暮色室内");
        ComposeHandwritten(builder);
        ComposeDesigner(builder);
        return builder.Build();
    }

    partial void ComposeDesigner(SceneBuilder builder);
}

// InteriorScene.designer.cs（机器所有）
// GLOAMINGLEGEND-HASH: <sha256>
public partial class InteriorScene
{
    partial void ComposeDesigner(SceneBuilder builder)
    {
        builder.Node("sofa-01", "Sofa", NodeKind.Mesh, node => node /* ... */);
    }
}
```

## 6. 需要回答

```text
M4A-01=A … M4A-11=A
```

回复“全部确认”或指出要改的 ID。