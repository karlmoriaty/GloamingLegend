# GloamingLegend MCP 服务使用指南

`gloaminglegend-mcp` 让 AI 编码助手（Claude Desktop、Qoder、VS Code MCP 客户端等）
通过标准 MCP（stdio）驱动场景管线：读取、修改、Lint、截图与预算检查。

## 1. 前置条件

```powershell
dotnet build -c Release
npm ci
npm run build          # interior viewer dist，截图工具需要
```

- CLI：`src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll`
- 截图预览：`apps/interior-viewer/dist`，默认端口 `4174`
- Node：24.x（与仓库 `engines` 一致）

## 2. 启动

```powershell
node tools/mcp-server.mjs --root . 
```

可选参数：

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--root` | 当前目录 | 项目根；所有入参路径必须位于其内 |
| `--cli` | 自动查找 Release/Debug | `gloaming.dll` 路径 |
| `--port` | `4174` | 截图用 vite preview 端口 |
| `--viewer-scene` | `apps/interior-viewer/dist/scenes/interior/interior.glb` | 截图时被替换的场景 GLB |

stdout 只输出 JSON-RPC；日志写 stderr。

## 3. 客户端配置

Claude Desktop（`claude_desktop_config.json`）：

```json
{
  "mcpServers": {
    "gloaminglegend": {
      "command": "node",
      "args": ["I:/workspace1001/work010/tools/mcp-server.mjs", "--root", "I:/workspace1001/work010"]
    }
  }
}
```

VS Code / Qoder 风格的 `.mcp.json`：

```json
{
  "mcpServers": {
    "gloaminglegend": {
      "type": "stdio",
      "command": "node",
      "args": ["tools/mcp-server.mjs"],
      "cwd": "I:/workspace1001/work010"
    }
  }
}
```

协议版本：声明 `2025-06-18`，兼容回显 `2025-03-26` 与 `2024-11-05`。

## 4. 工具

| 工具 | 作用 | 关键参数 |
| --- | --- | --- |
| `scene_describe` | 场景摘要 + SHA-256 + 诊断 | `scene`、`full?` |
| `scene_mutate` | 应用 4 类操作并 canonical 写回 | `scene`、`operations`、`dryRun`、`expectedSha256` |
| `scene_lint` | GL9001–GL9005 诊断 | `scene`、`budget?` |
| `scene_screenshot` | 构建/布光 → 1280×720 截图 | `scene?`/`glb?`、`preset?`、`output`、`compareTo?` |
| `scene_budget` | 绘制调用/三角形/纹理预算 | `glb`、四个可选阈值 |
| `scene_migrate` | 旧场景迁移到当前 schema 并 canonical 输出（写前快照 + `expectedSha256` 护栏） | `scene`、`output?`/`inPlace?`、`expectedSha256` |
| `physics_validate` | 把场景 `physics`/`physicsBody`/`joints` 映射为确定性 Jolt 回放并双跑校验，返回 `steps`/`bodies`/`commandsApplied`/`deterministic`/`stateHash`/`triggerEvents`（含 enter/stay/exit）/`contactEvents`（只读，临时回放文件最后清理） | `scene`、`steps?`（1..100000，默认 60） |

### 4.1 `scene_mutate` 操作

| `op` | 字段 |
| --- | --- |
| `setNodeTransform` | `nodeId` + `translation`(3)/`rotation`(4)/`scale`(3) |
| `setLight` | `nodeId` + `color`(3)/`intensity`/`range`/内外锥角 |
| `setMaterial` | `materialId` + baseColor/metallic/roughness/emissive/alpha |
| `setEnvironment` | backgroundColor/ambientColor/intensity/toneMapping/exposure/preset |

- `dryRun` 必填（不设默认），`expectedSha256` 必填；写前自动快照到 `.gloaming/snapshots`。
- 单次最多 32 个操作；未知 `op`/字段/节点 id 一律拒绝。
- 只改写 `.scene.json`；`.scene.cs` 请改源码后重建。

### 4.2 典型闭环

```text
scene_describe → scene_mutate(dryRun=true) → scene_mutate(dryRun=false)
→ scene_lint → scene_screenshot(compareTo=baseline) → scene_budget
（物理场景）→ physics_validate(steps=60) → 根据 stateHash/triggerEvents 迭代
```

本机实测 DESCRIPTION+MUTATE+LINT+SCREENSHOT+BUDGET 约 17 秒（M9-C 测试套件）。

## 5. 安全与审计

- 路径：realpath 后必须位于 `--root` 内；越界 → `GLMCP0001`。
- 竞态：`edit` 读取前校验 `expectedSha256`，写入前复验并原子替换；不匹配 → `GLMCP0002`。
- 快照：写前 `SnapshotStore.Create(BeforeAiWrite)`，失败则整体中止。
- 审计：每次工具调用追加 `.gloaming/mcp/audit.jsonl`（已 gitignore）。
- 截图 PNG 必须位于根内；黑屏（mean luma ≤ 1）判失败。
- 不提供 shell 执行、不读取根外文件。

错误码：

| 码 | 含义 |
| --- | --- |
| `GLMCP0001` | 路径越界或文件不存在 |
| `GLMCP0002` | SHA-256 不匹配 / 非法 SHA |
| `GLMCP0003` | 缺少显式 `dryRun` |
| `GLMCP0004` | 未知工具/操作/字段或非法参数 |
| `GLMCP0005` | CLI 执行、快照、审计或截图失败 |

## 6. 测试

```powershell
npm run test:mcp
```

覆盖 initialize、tools/list、5 个工具、越界、哈希竞态、未知工具、审计与截图基线对比，
共 17 例；截图用例需要 `npm run build` 后的 dist。