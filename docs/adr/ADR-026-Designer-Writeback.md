# ADR-026：Designer 文件写回

- 状态：已接受
- 日期：2026-12-11
- 对应功能：F9 / F11（M4-A）
- 契约：[M4-A Designer 写回契约](../milestones/M4-A-Designer-Writeback-Contract-v0.1.md)

## 背景

M3 的检查器只改内存，不落码。M4-A 需要把可视化编辑写回机器所有的 `.designer.cs`（Roslyn partial 方法），同时保证写回幂等、写回后构建通过、写回前后声明式场景 GLB 哈希一致，并在写入前提供快照与 hash 冲突保护。

## 决策

1. **partial 模板**：`.scene.cs` 手写文件声明 `partial void ComposeDesigner(SceneBuilder builder)` 并在 `Scene()` 中调用；`.designer.cs` 提供实现。仅迁移 `samples/InteriorScene`；旧 `Scene()` 直出场景保持可运行，但写回返回 `GL3003`。
2. **文件命名**：`Path.ChangeExtension(scene.cs, ".designer.cs")`，与场景同目录；首行 `// GLOAMINGLEGEND-HASH: <sha256>`。
3. **生成器**：`GloamingLegend.Designer` 使用 Roslyn `CSharpSyntaxTree` + `NormalizeWhitespace`（LF、4 空格缩进）；节点/材质按 `SceneDocument` 原顺序生成（见偏离说明）；只生成 `.designer.cs` 已有的 designer-owned id。
4. **幂等**：同一模型连续写回字节一致；CI 与单测校验。
5. **hash/冲突**：写前校验现有 designer body hash；缺失或不等 → `GL3001`，不覆盖原文件。
6. **快照**：每次覆盖前复制到 `%LocalAppData%\GloamingLegend\snapshots\<scene>\<utc>-<hash>.designer.cs`，保留最近 50；M4-A 只创建，恢复入口在 M4-C。
7. **原子写入**：同目录临时文件 + `File.Replace`/`Move`；失败返回 `GL3002` 且保留原文件。
8. **编译与监听**：SceneHost 将 `<scene>.designer.cs` 作为第二语法树一起编译，并把它纳入缓存键；watch 同时监听主场景与 designer 文件。
9. **CLI/Desktop**：`gloaming designer write <scene.cs> --input <model.json> [--snapshot-dir] [--create]`；Desktop Ctrl+S 调用同一 writer，成功后状态“已保存”，失败显示 `GL3001/GL3002/GL3003`。
10. **诊断码**：`GL3001` 冲突、`GL3002` 写回/快照失败、`GL3003` 无 Designer 模板或未知几何。

## 后果

- 样例迁移后 GLB SHA-256 与迁移前一致（`7cf84d63…15a2`）。
- 新增 3 个 Designer 核心文件进入 SPDX allowlist（共 23）。
- M4-A 的 designer 只覆盖已存在的 designer-owned id；首次迁移通过 `--create` 生成。M4-B 才处理代码→模型与 opaque 识别；M4-C 才提供完整快照恢复与 AI 审计。
- **偏离契约**：M4A-03 原推荐“节点/材质按 id 排序”；实际按 `SceneDocument` 原顺序生成，因为 GLB 导出对节点顺序敏感，排序会破坏“写回前后 GLB 哈希一致”的验收。幂等性仍由 canonical model 保证。

## 备选方案

- 直接重写 `.scene.cs`：会覆盖手写逻辑，放弃。
- 生成独立 JSON/GLB 作为事实源：违背 ADR-4 的单一 SceneModel + 双投影，放弃。
- 写回后不校验 GLB 哈希：不能证明声明式场景等价，放弃。