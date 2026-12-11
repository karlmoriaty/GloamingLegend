# M4-C 同步安全与 AI 护栏契约 v0.1（已确认）

> 状态：**作者已确认（M4C-01～M4C-12 = A，2026-12-11）**
> 上游：PRD F11、ADR-12、R2/R14、Frontend Design §7.9
> 分支：`m4-c-sync-safety`
> 估算：F11 40h + ADR-12 20h + 20% 缓冲 = 72h

## 1. 目标

补齐 M4 同步安全：快照可列出、可恢复（含恢复前快照）；编辑器命令可审计；designer 冲突显示恢复入口；AI 写源文件/生成物前自动快照、写后 hash/重建一致性/审计日志四件套生效。数据丢失事件 = 0。

## 2. 范围

**做**：目录化快照（scene.cs + designer.cs + manifest）、快照列表/恢复、恢复演练、命令日志、冲突恢复入口、AI 四件套（快照/hash/重建一致性/审计）、桌面快照中心（设计 §7.9 核心）、崩溃恢复提示。

**不做**：M5+ 资产/作业；AI 任务编排 UI；跨机器同步；多场景。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M4C-01 | 快照存储 | `%LocalAppData%\GloamingLegend\snapshots\<scene>\<utc>-<reason>-<hash>\`，含 `manifest.json`、`scene.cs`、`designer.cs`；读取兼容 M4-A 旧扁平快照 |
| M4C-02 | 快照原因 | `manual`、`before-ai-write`、`before-restore`、`before-write`；M4-C 自动创建 before-ai-write/before-restore，手动创建 manual |
| M4C-03 | 保留策略 | 自动快照保留最近 50；手动快照永不自动删除；manifest 记录 files/hashes/size/reason/时间 |
| M4C-04 | 恢复 | 任意快照可恢复；恢复前自动创建 `before-restore` 快照；原子写回 + 恢复后 hash 校验；演练脚本通过 |
| M4C-05 | 命令日志 | `%LocalAppData%\GloamingLegend\command-log.jsonl`；字段 seq/time/commandId/title/beforeHash/afterHash；EditorCommandBus 每次 Execute/Undo/Redo 追加；保留最近 1000 条 |
| M4C-06 | CLI | `gloaming snapshot list\|create\|restore <scene.cs>`、`gloaming audit append\|list`、`gloaming guard rebuild-check <scene.cs>` |
| M4C-07 | 冲突恢复 | Desktop 遇 `GL3001` 显示冲突提示（文件、hash、最近快照）并提供“恢复最近快照”；不覆盖原文件 |
| M4C-08 | AI 四件套 | ①写前快照；②写后生成物 hash 校验（designer/scene/glb/d.ts）；③重建一致性（同版本同输入→同 GLB hash）；④审计 JSONL（task/files/before/after hash）；缺一不可 |
| M4C-09 | 快照中心 UI | 设计 §7.9 核心：时间线按日分组、详情、查看差异、恢复确认；手动快照不自动删除；M4-C 不做完整 diff 渲染，提供变更文件列表 |
| M4C-10 | 崩溃恢复 | 启动检测未正常关闭标记；顶部横幅“上次会话异常退出”，入口到快照中心；不自动覆盖用户文件 |
| M4C-11 | 工时/文件 | 72h；新增 `GloamingLegend.Safety` 核心文件进 SPDX allowlist（预计 +4~6） |
| M4C-12 | 停止条件 | 任何恢复 hash 不一致、快照不可读、AI 写入未走四件套、命令绕过日志、数据丢失 → 停止 |

## 4. 数据流

```text
Ctrl+S / AI 写入 / 恢复
        │
        ▼
SnapshotStore（manifest + scene.cs + designer.cs）
        │
        ▼
DesignerWriter / AI 写入 → hash 校验 → 重建一致性 → AuditLog
        │
        ▼
EditorCommandBus → CommandLog（before/after canonical hash）
        │
        ▼
Desktop 快照中心 / 冲突提示 / 崩溃恢复横幅
```

## 5. 需要回答

```text
M4C-01=A … M4C-12=A
```

回复“全部确认”或指出要改的 ID。