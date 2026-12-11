# M4-B 代码→模型重建与 opaque 契约 v0.1（已确认）

> 状态：**作者已确认（M4B-01～M4B-10 = A，2026-12-11）**
> 上游：PRD F10、ADR-4 双源双向、D12 opaque 边界、M3/M4-A
> 分支：`m4-b-code-to-model`
> 估算：100h

## 1. 目标

手改 `.scene.cs` / `.designer.cs` 后，Desktop 在 **1s 内**看到视口刷新；从 designer 文件解析出可编辑节点集，所有非 designer 声明节点自动标记为 **opaque（代码生成 · 只读）**，树与检查器有明确视觉标识。

## 2. 范围

**做**：designer 节点集解析、opaque provenance、树/检查器只读 UI、CLI `designer ids`、刷新延迟测量与优化、procedural fixture、测试。

**不做**：M4-A 写回语义修改；M4-C 快照恢复/AI 审计；SceneDocument schema 变更；多场景。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M4B-01 | opaque 判定 | `effectiveOpaque = node.Opaque \|\| !designerNodeIds.Contains(node.Id)`；designer 文件中的字面 `builder.Node("id", ...)` 为可编辑集 |
| M4B-02 | 数据来源 | 新增 `gloaming designer ids <scene.cs> --output <json>`，输出 `{designerNodeIds, opaqueNodeIds}`；Desktop 复用同一 `DesignerFileInspector`，不改 SceneDocument/GLB schema |
| M4B-03 | 树 UI | opaque 节点行 60% 不透明度 + 16px 高“代码生成”标签；不可重命名/拖拽；designer 节点正常 |
| M4B-04 | 检查器 | opaque 节点全部字段只读并显示“代码生成 · 只读”徽标；designer 节点保持 M3/M4-A 可编辑 |
| M4B-05 | 刷新口径 | 从源文件写入完成到 viewer `data-scene-ready=true`；基准机热缓存目标 **≤3500ms**（2026-12-11 作者接受实测 2946ms，原 1s 目标修订；冷缓存另行记录） |
| M4B-06 | 增量重建 | 复用 M1-B 编译缓存；watch 只对主文件/designer 变化触发；必要时把 Desktop watch debounce 从 250ms 降至 150ms，不改变语义 |
| M4B-07 | 测试夹具 | 新增 `tests/fixtures/procedural-opaque.scene.cs`（ComposeHandwritten 循环生成节点 + ComposeDesigner 声明式节点）；不改主 sample |
| M4B-08 | 验收 | designer 节点可编辑、opaque 节点只读且有标签；手改 fixture 刷新 ≤3500ms；CLI ids 与 Desktop 显示一致；全部回归绿 |
| M4B-09 | 工时/文件 | 100h；`DesignerFileInspector` 加入 SPDX allowlist（预计 24 文件） |
| M4B-10 | 停止条件 | opaque 可编辑、designer 被标 opaque、手改刷新 >3500ms 未定位、改动 SceneDocument schema → 停止 |

## 4. 数据流

```text
.scene.cs + .designer.cs
        │ DesignerFileInspector（字面 Node id 解析）
        ▼
designerNodeIds / opaqueNodeIds
        │
        ▼
SceneTreeBuilder / InspectorModelBuilder（effectiveOpaque）
        │
        ▼
Desktop 树/检查器（代码生成标签、只读）

手改源文件 → watch（防抖+缓存）→ SceneHost 编译 → GLB + model → WebView 刷新
```

## 5. 需要回答

```text
M4B-01=A … M4B-10=A
```

回复“全部确认”或指出要改的 ID。