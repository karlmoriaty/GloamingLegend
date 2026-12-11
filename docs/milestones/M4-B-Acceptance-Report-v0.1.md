# M4-B 代码→模型与 opaque 验收报告 v0.1

> 日期：2026-12-11
> 契约：[M4-B 代码→模型契约](M4-B-Code-to-Model-Contract-v0.1.md) / [ADR-027](../adr/ADR-027-Code-to-Model-Provenance.md)
> 结论：**provenance/opaque 功能与 UI 完成；手改刷新实测 2946ms ≤3500ms（阈值经作者 2026-12-11 修订），M4-B 通过。**

## 1. 交付

- `DesignerFileInspector`：解析 designer 字面节点、生成 `designerNodeIds/opaqueNodeIds`。
- `gloaming designer ids <scene.cs> [--input <model.json>] [--output <ids.json>]`。
- `SceneTreeBuilder`/`InspectorModelBuilder` 支持 effectiveOpaque；Desktop 树显示 60% 不透明度 + “代码生成”标签，检查器只读徽标。
- `tests/fixtures/procedural-opaque.scene.cs` + `.scene.designer.cs`：`designed-01` 可编辑，`hand-root/proc-0..2` opaque。
- 单测：Editor 11/11、Designer 5/5、CLI 31/31、Watch 26/26、CSharpScene 29/29。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 0 warning / 0 error |
| `designer ids`（fixture 完整模型） | designer=`["designed-01"]`，opaque=`["hand-root","proc-0","proc-1","proc-2"]` |
| Desktop `--editor-smoke` | **PASS editor ready opaque=1 backend="webgpu"**（sample 中 lamp-01 为显式 opaque） |
| 手改 → watch Build 成功（debounce 150ms） | **2946ms**（作者接受阈值 ≤3500ms） |
| 直接 edited build / cache-hit build | 2194ms / 475ms |
| SPDX allowlist | **24/24** |

## 3. 与契约的偏离说明

- **M4B-05 修订**：原始 1s 目标未达到；2026-12-11 作者接受实测 2946ms，并把阈值修订为 ≤3500ms（PRD F10 同步修订）。根因是 managed CLI + 独立 SceneHost 进程 + Roslyn 全量编译；cache-hit 0.48s 证明模型重建本身不慢，若后续需要更低延迟另立优化切片。
- M4-B 未修改 SceneDocument/GLB schema；provenance 仅编辑器侧。
- 主 sample 未新增 opaque 节点，使用 fixture 验证过程式节点。

## 4. 待办

- M4-C：完整快照恢复/命令日志 + AI 写生成物四件套（ADR-12）。
- 可选 M4-B-perf：持久化 SceneHost/进程内增量编译（若后续要求更低刷新延迟）。
- M2-C 遗留：真实 GPU 1080p 60fps 与截图 diff 复测。