# M3 编辑器内核契约 v0.1（已确认）

> 状态：**作者已确认（M3-01～M3-12 = A，2026-12-11）**
> 上游：PRD F6、Frontend Design v0.2 §4.3/§6.12/§7.2–7.5/§10、ADR-023/ADR-024
> 分支：`m3-editor-core`
> 估算：120h（PRD 口径）

## 1. 目标

Desktop 从单预览窗口升级为三栏编辑器壳：左侧场景层级、中间 WebView2 保真视口、右侧检查器；C# 内存 `SceneDocument` + 事务化命令总线（100 步撤销/重做）；命令面板与核心快捷键；冷启动 <5s。

## 2. 范围与不做

**做**：标题栏（40）、图标轨道（56，仅“场景”可用，其余入口禁用占位）、场景树（280）、视口（自适应，复用 M2-B WebView2）、检查器（320）、底部控制台（260，可折叠）、状态栏（26）；命令总线；命令面板（Ctrl+K）；树↔视口选择联动；布局持久化。

**不做**：M4 的 .scene.cs 写回/双源双向；M5 的 Silk.NET 原生视口；M6 资产浏览器；M7 作业系统；材质编辑器；多场景；gizmo 拖拽。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M3-01 | 范围边界 | 按 §2；只做 F6 编辑器壳与命令总线，其他轨道占位禁用 |
| M3-02 | 数据通路 | 新增 `gloaming inspect <scene> --output <model.json>` 输出 canonical `SceneDocument` JSON；`gloaming watch` 增加 `--model-output <path>` 每次成功构建同步写模型；Desktop 引用 SceneModel 反序列化，内存 `SceneDocumentStore` 为唯一事实源 |
| M3-03 | 检查器权限 | M3 可编辑**内存**字段（名称、位置/旋转/缩放、材质基础参数）；opaque 节点只读并显示“代码生成 · 只读”；不写回 `.scene.cs`，状态栏显示“未写回（M4）” |
| M3-04 | 命令总线 | C# `EditorCommandBus`：`Execute/Undo/Redo`，容量 100，事务化，新命令清空 redo；所有模型修改必须走命令；选择操作不进 undo |
| M3-05 | 首批命令 | `RenameNode`、`SetNodeTransform`、`SetMaterialProperty`；命令面板可调“重置变换”“重命名选中” |
| M3-06 | 视口联动 | runtime 新增 `setSelection(ids: string[])` 与 `onNodePick`；树→视口强调轮廓、视口点击→树/检查器同步；不做 gizmo 拖拽 |
| M3-07 | 命令面板 | Ctrl+K / Ctrl+Shift+P；命令注册表+搜索+键盘执行；640 宽；Esc 关闭；前缀筛选（`>`/`@`/`#`/`:`/`?`）可后置 |
| M3-08 | 快捷键 | Ctrl+K、Ctrl+Z/Y、Ctrl+1（场景）、Ctrl+J（底部）、Ctrl+\（侧栏）、F2（重命名）、Esc |
| M3-09 | 布局/视觉 | 40/56/280/自适应/320/260/26；最小 1280×800；6px splitter 热区、双击复位；Frontend Design v0.2 深色 tokens；无圆角、1px 线；布局持久化到 `%LocalAppData%\GloamingLegend\editor-layout.json` |
| M3-10 | 冷启动与测试 | `--editor-smoke` 输出 `editorReadyMs`（进程启动→标题栏+场景树 populated+视口 `data-scene-ready=true`）；基准机 <5s；C# 单测覆盖 100 步撤销/树构建/检查器映射；WebView2 smoke 保持 `backend=webgpu` |
| M3-11 | 工时与文件 | 120h；新增 Desktop Editor 文件预计 +6~8，同步 SPDX allowlist、ADR-019、决策清单、D21 文档 |
| M3-12 | 停止条件 | 100 步撤销漂移、命令绕过总线、冷启动 >5s 未定位、任何 `.scene.cs` 写回（M4 范围）→ 停止 |

## 4. 数据流

```text
.scene.cs ──gloaming watch --model-output──► scene.glb ──► WebView2 runtime
     │                                                        │
     └──gloaming inspect──► model.json ──► Desktop SceneDocumentStore
                                              ▲ CommandBus.Execute/Undo
                                     SceneTree / Inspector / ViewportBridge
```

- `inspect` 与 `watch --model-output` 产出同一 canonical JSON（同输入同哈希）。
- Desktop 只消费该 JSON；M3 不重新实现 .scene.cs 编译。

## 5. 命令总线（C#）

```csharp
public interface IEditorCommand
{
    string Id { get; }
    string Title { get; }
    void Execute(SceneDocument document);
    void Undo(SceneDocument document);
}

public sealed class EditorCommandBus
{
    public int UndoCount { get; }
    public int RedoCount { get; }
    public void Execute(IEditorCommand command);
    public void Undo();
    public void Redo();
    public event EventHandler? Changed;
}
```

- 容量 100：第 101 条命令淘汰最旧撤销项。
- 新命令清空 redo 栈。
- 测试：随机 100 条命令后连续 Undo 回到初始快照哈希；Redo 回到终态哈希。

## 6. 验收

1. `--editor-smoke`：三栏元素存在、场景树非空、选中节点后检查器显示、100 步撤销后模型哈希回到初始、输出 `editorReadyMs`。
2. `dotnet test tests/Desktop`（新增命令总线/树/检查器用例）全绿。
3. `npm run test:runtime` / `test:webgl` / Desktop WebView2 smoke 回归全绿。
4. 本地基准机冷启动 <5s（记录命令、时间与机器）。

## 7. 需要回答

```text
M3-01=A … M3-12=A
环境选择=A（当前 Windows 开发机 + WebView2）
```

回复“全部确认”或指出要改的 ID。