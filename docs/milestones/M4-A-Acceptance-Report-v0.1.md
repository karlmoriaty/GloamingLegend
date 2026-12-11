# M4-A Designer 写回验收报告 v0.1

> 日期：2026-12-11
> 契约：[M4-A Designer 写回契约](M4-A-Designer-Writeback-Contract-v0.1.md) / [ADR-026](../adr/ADR-026-Designer-Writeback.md)
> 结论：**M4-A 工程实现完成；样例迁移后 GLB 哈希不变、写回幂等、冲突拦截与快照通过；完整快照恢复与 AI 治理留 M4-C。**

## 1. 交付

- `GloamingLegend.Designer`：Roslyn 代码生成、hash 校验、快照、原子写入；诊断 `GL3001/GL3002/GL3003`。
- `gloaming designer write <scene.cs> --input <model.json> [--snapshot-dir] [--create]`。
- SceneHost 同时编译 `.designer.cs` 并把 designer 内容纳入缓存键；watch 监听 designer 文件。
- 样例 `samples/InteriorScene` 迁移为 `partial` 模板 + `interior.scene.designer.cs`；Desktop Ctrl+S 保存。
- 单测：Designer 4/4、CLI 30/30、Watch 26/26、CSharpScene 29/29。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 0 warning / 0 error |
| Designer.Tests | **4/4** |
| 迁移前 GLB SHA-256 | `7cf84d63e36e80e29a3ad8d26fd59efb3a65e1fea8d9d6f5a2e093126eff15a2` |
| 迁移后 GLB SHA-256 | **同值**（20548 bytes） |
| 第二次 `designer write` | 文件 SHA-256 不变，生成快照文件 |
| Desktop `--editor-smoke`（缓存热） | **PASS editor ready editorReadyMs=2367 backend="webgpu"** |
| Desktop `--editor-smoke`（首次冷缓存） | 6663ms（C# 编译占主导，非 M4-A 写回路径） |
| hash 冲突 | `GL3001`，原文件保留 |
| SPDX allowlist | **23/23** |

## 3. 与契约的偏离说明

- **生成顺序**：M4A-03 推荐按 id 排序；实际按 `SceneDocument` 原顺序生成，因为 GLB 导出对节点顺序敏感，排序会破坏“写回前后 GLB 哈希一致”。ADR-026 已记录。
- **快照恢复**：M4-A 只创建快照；恢复入口在 M4-C（F11 剩余）。
- **旧场景**：旧 `Scene()` 直出场景保持可运行但写回返回 `GL3003`，需迁移到 partial 模板后才可写回。

## 4. 待办

- M4-B：代码→模型重建、opaque 识别与只读标识。
- M4-C：完整快照恢复/命令日志 + AI 写生成物四件套（ADR-12）。
- M2-C 遗留：真实 GPU 1080p 60fps 与截图 diff 复测。