# M9-B Schema 版本化与迁移验收报告 v0.1

> 日期：2026-12-14
> 契约：[M9-B Schema 迁移契约](M9-B-Schema-Migrations-Contract-v0.1.md) / [ADR-046](../adr/ADR-046-Schema-Migrations.md)
> 结论：**v0→v1 迁移链、读取时自动迁移、migrate CLI（备份/幂等/拒绝覆盖）完成；v2 字段演进留后续。**

## 1. 交付

- `SceneMigrations`：`ISceneMigration`、注册表、v0→v1（补 schemaVersion/nodes/materials/environment，拒绝未知字段）。
- `SceneJsonSerializer`：读取时内存迁移，不写盘；未来版本/非法版本 GL1004。
- `gloaming migrate`：默认 `.migrated.json`、`--in-place` + 默认 `.bak`、`--force`/`--force-backup`、`--json`。
- `tests/schema-fixtures/v0-minimal.scene.json`；CI Schema migration 步骤（确定性哈希校验）。
- ADR-046。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| SceneModel.Tests | **252/252**（新增 4 个迁移测试） |
| CLI.Tests | **43/43**（新增 2 个 migrate 测试） |
| v0→v1 | 无版本 JSON → schemaVersion 1，nodes 保留，materials 补空，env 默认 |
| 幂等 | 已 v1 文件再 migrate → same bytes（canonical） |
| 备份 | `--in-place` 生成 `.bak`；第二次因备份存在 REFUSED exit 1 |
| 未来版本 | schemaVersion 99 → GL1004 |
| 未知 legacy 字段 | `extra` → GL1004 |
| SPDX | **67/67** |

复现命令：

```text
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll migrate tests/schema-fixtures/v0-minimal.scene.json --output artifacts/m9-b/v0.migrated.json --force
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll migrate artifacts/m9-b/v0.migrated.json --output artifacts/m9-b/v1.copy.json --force
```

## 3. 与契约的偏离说明

- **v2 未定义**：当前保持 v1，迁移框架为未来字段演进预留；没有虚构 v2。
- **C# 场景**：`.scene.cs` 由编译器生成当前版本，不迁移。
- **默认输出覆盖**：需 `--force`；`--in-place` 备份默认 `.bak`，已存在需 `--force-backup`。
- **未知字段**：legacy v0 中未列入允许集合的字段直接 GL1004，不静默丢弃。

## 4. 待办

- M9-C：MCP；M9-D：视口增强；M9-E：文档；M9-F：Win10/发布包。
- v2 真实字段演进与批量迁移报告（后续）。
- 基准机真实 GPU 60fps/P50。