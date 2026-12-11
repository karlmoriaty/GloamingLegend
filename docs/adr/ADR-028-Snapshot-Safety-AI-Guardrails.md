# ADR-028：快照安全、命令审计与 AI 写生成物护栏

- 状态：已接受
- 日期：2026-12-11
- 对应功能：F11 / ADR-12（M4-C）
- 契约：[M4-C 同步安全契约](../milestones/M4-C-Sync-Safety-Contract-v0.1.md)

## 背景

M4-A 已有 designer hash 与单文件快照，M4-B 已建立 provenance。M4-C 要补齐：目录化快照/任意恢复、编辑器命令日志、GL3001 冲突恢复入口、快照中心、异常退出提示，以及 ADR-12 的 AI 写源文件/生成物四件套（写前快照、生成物 hash、重建一致性、审计日志）。

## 决策

1. **快照存储**：`%LocalAppData%\GloamingLegend\snapshots\<scene>\<utc>-<reason>-<hash>\`；`manifest.json` 记录 files/hashes/size/reason/createdAt，目录内复制 `scene.cs` 与 `designer.cs`。兼容 M4-A 旧扁平 `*.designer.cs` 快照（只读列出，可恢复 designer）。
2. **快照原因**：`manual`、`before-ai-write`、`before-restore`、`before-write`；手动快照永不自动删除，自动快照保留最近 50。
3. **恢复**：恢复前自动创建 `before-restore` 快照；逐文件原子写回并校验 SHA-256；任意快照可恢复；恢复演练纳入 Safety 单测。
4. **命令日志**：`EditorCommandBus` 在 Execute/Undo/Redo 时发出 before/after canonical hash；Desktop 追加到 `%LocalAppData%\GloamingLegend\command-log.jsonl`，保留最近 1000 条。
5. **冲突恢复**：DesignerWriter 仍以 `GL3001` 拒绝覆盖；Desktop 弹窗提示文件/最近快照，可直接打开快照中心恢复最近快照。
6. **快照中心**：独立 `SnapshotWindow`（时间线列表、原因/时间/大小、变更文件、创建手动快照、恢复确认）；M4-C 不实现完整文本 diff 渲染，提供变更文件清单。
7. **异常退出提示**：`SessionGuard` 写入 `session.lock`；启动检测到上轮未正常关闭时显示“上次会话异常退出，已保留快照”横幅并链接快照中心；正常关闭删除标记。
8. **AI 四件套**：
   - 写前：`gloaming snapshot create --reason before-ai-write`（或 SnapshotStore API）；
   - 写后 hash：`gloaming guard verify <artifact> --expected <sha>` 与 `ArtifactGuard`；
   - 重建一致性：`gloaming guard rebuild-check <scene.cs> --expected-glb <sha>`；
   - 审计：`gloaming audit append/list` 的 JSONL（task/action/result/file/before/after hash）。
9. **不做**：AI 任务编排 UI、跨机器同步、多场景；不修改 SceneDocument/GLB schema。

## 后果

- 任意快照恢复前保留当前状态，数据丢失事件可回退。
- 新增 `GloamingLegend.Safety`（4 核心文件）与 `SafetyCli` 进入 SPDX allowlist（共 29 文件）。
- M4-C 的 AI 护栏先提供 CLI/API 基础设施，供后续 AI 任务接入；M5+ 资产/作业不在此片。

## 备选方案

- 继续只保留 M4-A 单文件快照：无法恢复手写 `.scene.cs`，不满足 F11，放弃。
- 快照只存 designer：手写代码丢失风险，放弃。
- 用文件系统时间戳判断冲突：不可靠，继续使用内容 hash，放弃。