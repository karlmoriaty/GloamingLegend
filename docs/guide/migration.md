# 迁移指南

## 1. Scene Schema v0 → v1

### 自动迁移

`SceneJsonSerializer.Deserialize` 在读取时自动把 legacy v0（缺失 `schemaVersion` 或 0）
迁移到当前 v1，**只改内存，不写盘**。旧文件可以直接 `validate` / `build`。

### 显式写回

```powershell
# 默认输出 <stem>.migrated.json
gloaming migrate samples/InteriorScene/interior.scene.json

# 原地写回，默认备份 <file>.bak
gloaming migrate samples/InteriorScene/interior.scene.json --in-place

# 指定备份路径；备份已存在需 --force-backup
gloaming migrate scene.json --in-place --backup backup/scene.bak

# 机器可读报告
gloaming migrate scene.json --json
```

规则：

| 项目 | 行为 |
| --- | --- |
| 缺失 `schemaVersion` / 0 | 视为 v0，迁移到 v1 |
| `schemaVersion > 1` | `GL1004` 拒绝 |
| 未知 legacy 字段 | 拒绝（不静默丢弃） |
| 幂等 | 已是 v1 输出同字节 |
| 输出存在 | 默认拒绝；`--force` 覆盖 |
| 备份存在 | 默认拒绝；`--force-backup` 覆盖 |

迁移链定义见 `src/GloamingLegend.SceneModel/SceneMigrations.cs`，决策记录见
[ADR-046](../adr/ADR-046-Schema-Migrations.md)。

## 2. 工具链迁移

| 版本 | 变更 | 处理 |
| --- | --- | --- |
| M9-B 起 | legacy v0 自动迁移 | 无需手工改文件；需要写回时用 `migrate` |
| M9-C 起 | 新增 `gloaming edit` 与 MCP | 旧 CLI 脚本不受影响；AI 写入走 `edit` 护栏 |
| M9-D 起 | 视口书签/剖切存 sidecar | 不改变 scene JSON / GLB；`.gloaming/` 已 gitignore |
| M9-E 起 | 文档与示例 | 无 API 破坏 |

## 3. MCP 协议版本

服务声明 `2025-06-18`，兼容回显 `2025-03-26` 与 `2024-11-05`。
客户端升级到新版本后无需改配置；若客户端要求更高版本，服务返回自身支持版本。

## 4. CLI 退出码

| 退出码 | 含义 | 常见原因 |
| --- | --- | --- |
| 0 | 成功 | — |
| 1 | 语义/业务失败 | 校验错误、哈希不匹配、快照失败 |
| 2 | 参数或环境错误 | 未知命令/选项、文件不可读 |
| 3 | 预算警告 | `gloaming budget` 超阈值 |

脚本中请显式判断 `$LASTEXITCODE`；不要只检查输出文本。

## 5. 迁移检查清单

- [ ] 备份旧场景与 `packages.lock.json`
- [ ] `gloaming validate` 通过（自动迁移后）
- [ ] `gloaming migrate --in-place` 写回 canonical JSON
- [ ] `gloaming build` 生成 GLB，`node tools/validate-glb.mjs` 0 error
- [ ] `npm run test:runtime` / `npm run validate:license` 通过
- [ ] 若有 MCP 客户端，重跑 `npm run test:mcp`
- [ ] 提交迁移后的 JSON 与 CHANGELOG