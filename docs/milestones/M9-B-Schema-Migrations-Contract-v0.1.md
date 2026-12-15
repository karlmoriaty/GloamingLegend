# M9-B Schema 版本化与迁移契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F25、M9-A
> 分支：`m9-b-schema-migrations`
> 估算：≈36h（F25 30h + 20% 缓冲）

## 0. M9 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M9-A | 提交基线视觉回归 + 场景 Lint | **已完成**（PR #32，`6f10807`） |
| **M9-B** | Schema 版本化与迁移 | 本契约 |
| M9-C | AI 协作接口（MCP） | 待做 |
| M9-D | 视口增强 | 待做 |
| M9-E | 文档与示例 | 待做 |
| M9-F | Win10 验证 + 公开发布包 | 待做 |

## 1. 目标

建立版本化迁移框架：legacy v0（缺失/0）自动迁移到当前 v1，未来 vN 可注册迁移链；`Deserialize` 在验证前完成内存迁移；CLI `migrate` 显式写回、默认备份、幂等且确定。

## 2. 范围

**做**：迁移接口/注册表、v0→v1、读取时自动迁移、`gloaming migrate`、备份/幂等、测试与文档。

**不做**：v2 真实字段演进（随字段变更另立契约）、C# `.scene.cs` 迁移（编译器始终生成当前版本）、跨仓库/跨机器数据搬迁。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M9B-01 | 切片边界 | 只做 F25 迁移框架与 v0→v1；v2 随真实字段变更 |
| M9B-02 | 版本模型 | `CurrentVersion=1`；缺失或 0 → legacy **v0**；`>CurrentVersion` → `GL1004` 拒绝；未来 vN 通过注册链 |
| M9B-03 | 迁移器 | `ISceneMigration{FromVersion,ToVersion,Apply(JsonObject)}`；注册表按 From 排序；链不完整 → `GL1004` |
| M9B-04 | 自动迁移 | `Deserialize` 解析 JSON → 迁移到当前版本 → 反序列化 + 验证；**不写盘**，原文件不变 |
| M9B-05 | CLI | `gloaming migrate <scene.json> [--output <path>] [--in-place] [--backup <path>] [--json]`；默认输出 `<stem>.migrated.json`；`--in-place` 默认备份 `<file>.bak`，备份已存在则拒绝（`--force-backup` 覆盖） |
| M9B-06 | v0→v1 规则 | 补 `schemaVersion:1`；缺失 `environment` 用默认值；缺失 `materials/nodes` → 空数组；未知字段拒绝（不静默丢弃） |
| M9B-07 | 幂等/确定性 | 已是当前版本 → canonical 输出同字节；同输入两次 migrate 输出字节一致；备份内容等于原文件 |
| M9B-08 | 测试/文件 | v0 fixture 迁移、未来版本拒绝、链缺失、幂等、备份、CLI 文本/JSON；新增文件进 SPDX（+2~4） |
| M9B-09 | 停止条件 | 迁移丢字段/不确定、幂等失败、备份覆盖未拦截、错误码不一致 → 停止 |
| M9B-10 | 后续 | v2 字段演进、迁移报告/历史目录（跨版本批量） |

## 4. 数据流

```text
JSON → 解析 → 版本检测 → 迁移链(v0→v1→…Current) → 反序列化/验证 → 内存文档
CLI migrate：JSON → 迁移 → canonical 写回（默认 .migrated.json / --in-place + 备份）
```

## 5. 需要回答

```text
M9B-01=A … M9B-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- `SceneValidator` 目前对 `SchemaVersion != CurrentVersion` 报 `GL1004`；迁移必须在验证前执行，否则 v0 无法加载。
- `SceneCanonicalJsonWriter` 是写回的唯一格式；migrate 输出与 `SceneJsonSerializer.Serialize` 一致。
- `samples/` 均为 v1；v0 fixture 放 `tests/schema-fixtures/`（缺失版本/版本 0）。
- C# 场景通过 `SceneBuilder` 始终生成 `CurrentVersion`，不参与迁移。