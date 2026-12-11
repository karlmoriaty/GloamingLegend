# M4-C 同步安全与 AI 护栏验收报告 v0.1

> 日期：2026-12-11
> 契约：[M4-C 同步安全契约](M4-C-Sync-Safety-Contract-v0.1.md) / [ADR-028](../adr/ADR-028-Snapshot-Safety-AI-Guardrails.md)
> 结论：**M4-C 完成；快照/恢复/命令日志/冲突入口/快照中心/异常退出提示与 AI 四件套基础设施通过本地验收。**

## 1. 交付

- `GloamingLegend.Safety`：`SnapshotStore`（目录化 manifest、保留策略、旧快照兼容、恢复前快照）、`CommandLog`、`AuditLog`、`ArtifactGuard`、`SessionGuard`。
- CLI：`snapshot list|create|restore`、`audit append|list`、`guard verify|rebuild-check`。
- Desktop：`SnapshotWindow` 快照中心；Ctrl+K 命令“打开快照中心/创建手动快照”；`GL3001` 冲突提示可打开快照中心；异常退出横幅；`EditorCommandBus` 命令自动写入命令日志。
- 文档：ADR-028、M4-C 验收报告、README/CHANGELOG；SPDX allowlist 29 文件。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 0 warning / 0 error |
| Safety 测试 | **7/7**（快照恢复/保留/旧快照/命令日志/审计/artifact guard/session guard） |
| Editor 测试 | **12/12**（含 command audit before/after hash） |
| CLI 测试 | **34/34**（含 snapshot/audit/guard） |
| Designer / Watch / CSharpScene | 5/5 · 26/26 · 29/29 |
| `guard rebuild-check`（样例） | `7cf84d63…15a2` 一致 → exit 0；错误 hash → exit 1 |
| Desktop `--editor-smoke` | PASS opaque=1 backend="webgpu" |
| SPDX | **29/29** |

## 3. 验收演练

- 快照创建 → 修改 `scene.cs`/`designer.cs` → 恢复 → 文件恢复且恢复前自动生成 `before-restore` 快照（Safety 单测）。
- 52 个自动快照 + 1 个手动快照：自动保留 50、手动保留（Safety 单测）。
- 旧 M4-A 扁平 designer 快照列出并可恢复（Safety 单测）。
- 编辑命令 Execute/Undo 均产生 before/after hash 日志（Editor 测试 + Desktop 订阅）。
- `guard rebuild-check` 对样例 GLB 哈希一致/不一致分别 0/1。

## 4. 与契约的偏离说明

- 快照中心只实现设计 §7.9 的核心列表/详情/创建/恢复，未实现完整文本 diff 渲染（契约 M4C-09 已注明）。
- 异常退出仅提示并链接快照中心，不自动恢复文件（M4C-10 已注明）。
- AI 四件套提供 CLI/API 基础设施，尚未接入具体 AI 任务编排（M4-C 范围外）。

## 5. 待办

- M2-C 遗留：真实 GPU 基准机 1080p 60fps 与截图 diff 复测。
- M5 起按 PRD 后续里程碑推进；M4 至此完成。