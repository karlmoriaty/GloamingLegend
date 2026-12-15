# ADR-046：Schema 版本化与迁移

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F25（M9-B）
- 契约：[M9-B Schema 迁移契约](../milestones/M9-B-Schema-Migrations-Contract-v0.1.md)

## 背景

SceneSchema 固定为 v1，SceneValidator 对任何非 1 版本直接报 GL1004；没有迁移器，旧场景只能手工修复。M9-B 建立可扩展迁移链，并让 legacy JSON 在读取时自动迁移。

## 决策

1. **版本模型**：`CurrentVersion=1`；缺失 `schemaVersion` 或 0 → legacy **v0**；大于当前版本 → `GL1004`。
2. **迁移器**：`ISceneMigration{FromVersion,ToVersion,Apply(JsonObject)}`；注册表按 From 链式执行；链缺失 → `GL1004`。
3. **v0→v1**：补 `schemaVersion=1`、`nodes/materials` 空数组、默认 environment；未知 legacy 字段拒绝（不静默丢弃）。
4. **自动迁移**：`SceneJsonSerializer.Deserialize` 在形状校验/反序列化前对 JSON 内存迁移；**不写盘**，原文件保持不变。
5. **CLI**：`gloaming migrate <scene.json>`；默认输出 `<stem>.migrated.json`，`--in-place` 原文件写回并默认备份 `<file>.bak`；备份已存在需 `--force-backup`；输出存在需 `--force`；`--json` 报告 from/to/changed/output/backup。
6. **确定性**：写回使用 canonical writer；已是当前版本输出同字节；同输入重复 migrate 字节一致。
7. **测试**：v0 缺失版本/显式 0、未来版本拒绝、未知 legacy 字段、CLI 幂等、in-place 备份与拒绝。

## 后果

- 新增 `SceneMigrations`、`MigrateCli`、`tests/schema-fixtures/v0-minimal.scene.json`；SPDX 扩到 **67** 文件。
- SceneModel 252/252（新增 4 个迁移测试）、CLI 43/43（新增 2 个 migrate 测试）；v0 fixture 迁移为 v1 并可重复输出同字节。
- C# `.scene.cs` 由编译器生成当前版本，不参与迁移；v2 字段演进留后续。
- 迁移不会修改原文件（除非 `--in-place`），默认输出与备份路径显式可见。

## 备选方案

- 直接在 Validator 中接受旧版本：无字段补齐，下游仍会失败，放弃。
- 自动写回原文件：隐式修改用户数据，放弃。
- 虚构 v2 并加字段：无业务需求，放弃。
- 用外部脚本迁移：无法共享 schema/校验逻辑，放弃。