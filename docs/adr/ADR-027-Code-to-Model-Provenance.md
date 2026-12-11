# ADR-027：代码→模型 provenance 与 opaque 标记

- 状态：已接受
- 日期：2026-12-11
- 对应功能：F10（M4-B）
- 契约：[M4-B 代码→模型契约](../milestones/M4-B-Code-to-Model-Contract-v0.1.md)

## 背景

M4-A 已把可视化编辑写回 `.designer.cs`。M4-B 需要让编辑器区分 designer 声明节点（可编辑）与手写/过程式节点（opaque 只读），并给出手改代码后的刷新口径。

## 决策

1. **provenance 来源**：解析 `.designer.cs` 中字面 `builder.Node("id", ...)` 得到 `designerNodeIds`；`effectiveOpaque = node.Opaque || !designerNodeIds.Contains(node.Id)`。不修改 SceneDocument/GLB schema。
2. **共享解析器**：新增 `DesignerFileInspector`（Designer 项目），同时供 CLI `designer ids` 与 Desktop 使用；输出 `{designerNodeIds, opaqueNodeIds}`。
3. **UI**：树中 opaque 节点行 60% 不透明度 + “代码生成”标签；检查器用 effectiveOpaque 强制全字段只读并显示“代码生成 · 只读”。designer 节点保持 M3/M4-A 可编辑。
4. **测试夹具**：`tests/fixtures/procedural-opaque.scene.cs` + `.designer.cs`：手写循环生成 `hand-root/proc-0..2`，designer 声明 `designed-01`；用于验证 4 opaque + 1 editable。
5. **刷新口径**：从源文件写入到 watch Build 成功（并以 viewer `data-scene-ready=true` 为最终口径）；M4-B 实测 CLI watch 2.9s，2026-12-11 作者接受并把目标修订为 **≤3500ms**（原 1s 目标不再适用）。
6. **性能根因**：当前 C# 路径为 managed CLI → 独立 SceneHost 进程 → Roslyn 全量编译；edited build 2.2s、cache-hit 0.48s，进程启动与全量编译占主导。更低延迟需持久化 SceneHost/进程内增量编译，列为可选 M4-B-perf。
7. **不做**：不把 provenance 写入 SceneDocument；不自动改写 `.scene.cs`；不改变写回冲突/快照语义（M4-A）。

## 后果

- opaque 判定可测试、无 schema 变更；CLI 与 Desktop 共用同一解析器。
- M4-B 功能（provenance/opaque/UI）完成；刷新性能目标未达，发布前需决定优化或调整阈值。
- SPDX allowlist 加入 `DesignerFileInspector`（24 文件）。

## 备选方案

- 在 `.scene.cs` 中手动 `Opaque()` 标记：依赖作者，放过过程式节点，放弃。
- 修改 SceneDocument 加 provenance 字段：污染 canonical JSON/GLB 契约，放弃。