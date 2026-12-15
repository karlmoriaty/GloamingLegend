# M9-C AI 协作接口（MCP）契约 v0.1（已确认）

> 状态：**已确认（2026-12-15）并已实现**
> 上游：PRD F21（40h）、M9-A（截图/Lint）、M9-B（Schema 迁移）
> 分支：`m9-c-mcp`
> 估算：≈48h（F21 40h + 20% 缓冲）

## 0. M9 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M9-A | 提交基线视觉回归 + 场景 Lint | **已完成**（PR #32，`6f10807`） |
| M9-B | Schema 版本化与迁移 | **已完成**（PR #33，`da68169`） |
| **M9-C** | AI 协作接口（MCP） | 本契约（已实现） |
| M9-D | 视口增强 | 待做 |
| M9-E | 文档与示例 | 待做 |
| M9-F | Win10 验证 + 公开发布包 | 待做 |

## 1. 目标

让 AI 编码助手经标准 MCP（stdio）完成一次完整闭环：
**describe → mutate → lint → screenshot → budget**，端到端 < 2 分钟，
所有写操作可审计、可回滚、不可越出项目根。

## 2. 范围

**做**：`tools/mcp-server.mjs`（MCP stdio 适配层）、CLI 新增 `gloaming edit`（场景语义在 C#）、
5 个工具、路径/哈希/快照三重护栏、审计日志、stdio 端到端测试、CI 步骤、`docs/mcp.md`、ADR-047。

**不做**：HTTP/SSE 远程传输、鉴权与多租户、MCP resources/prompts/sampling、
Blender 作业触发（P2）、GUI 编辑器内嵌 MCP 客户端、`.scene.cs` 直接改写。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M9C-01 | 实现载体 | Node 零依赖 stdio 适配层 + C# `gloaming edit`；语义只在 C#，Node 只做协议与截图 |
| M9C-02 | 协议/传输 | JSON-RPC 2.0 over stdio；声明 `2025-06-18`，兼容回显 `2024-11-05`/`2025-03-26`；不做 HTTP |
| M9C-03 | 工具集 | 5 个：`scene_describe` / `scene_mutate` / `scene_lint` / `scene_screenshot` / `scene_budget` |
| M9C-04 | 写护栏 | `scene_mutate` 必须显式 `dryRun`（无默认）与 `expectedSha256`；不匹配 → `GLMCP0002` |
| M9C-05 | mutate 操作集 | `setNodeTransform` / `setLight` / `setMaterial` / `setEnvironment` 四类；不做 add/remove 节点 |
| M9C-06 | 路径边界 | `--root`（默认 cwd）；所有入参 realpath 后必须位于 root 内，越界 → `GLMCP0001` |
| M9C-07 | 快照/审计 | `edit` 写前自动快照（`BeforeAiWrite`）；审计写 `.gloaming/mcp/audit.jsonl`（gitignore） |
| M9C-08 | 截图 | 复用 viewer + Playwright，1280×720 DPR1；预设 `default`/`studio`/`sunset`/`night`；可选 `compareTo` 返回 diff% |
| M9C-09 | 预算 | 复用 `gloaming budget`；无 runtime stats 时 `firstFrameMs=null`，不伪造测量 |
| M9C-10 | 复用重构 | 抽 `tools/lib/capture.mjs` 供三个截图工具共用；M9-A 7 组基线必须仍为 0% |
| M9C-11 | 错误模型 | 协议错误用 JSON-RPC code；业务错误 `isError=true` + `{code,message,details}`；专用码 `GLMCP0001..0005` |
| M9C-12 | 验收/停止条件 | stdio 测试 ≥14 例、CI MCP 步骤、闭环 <2 分钟；越界/竞态未被拦截或帧超时 → 停止 |

## 4. 架构与数据流

```text
AI 客户端 ──stdio JSON-RPC──> tools/mcp-server.mjs
                                 ├─ 路径根校验 / 参数校验 / 审计
                                 ├─ dotnet gloaming edit|validate|lint|build|lighting|budget
                                 └─ tools/lib/capture.mjs（vite preview + Playwright 截图）
```

- `scene_describe`：`.json` 直接读取并复验 sha；`.cs` 先 `inspect` 到临时 canonical JSON；
  合并 `validate --format json` 诊断，返回摘要或 `full=true` 的完整 canonical 文档。
- `scene_mutate`：经 `gloaming edit --ops <file> --expected-sha256 <hash> [--dry-run] [--json]`；
  `edit` 内部加载 → 应用操作 → 验证 → canonical 写回；返回 `{changed, sha256Before, sha256After, snapshotId}`。
- `scene_lint`：`gloaming lint <scene> --json [--budget <glb>]`，返回诊断数组。
- `scene_screenshot`：`build`/`lighting preset` 生成临时 GLB → 截图 → 返回
  `{png, width, height, meanLuma, sha256, diffPercent?}`；`meanLuma < 1` 视为失败。
- `scene_budget`：`gloaming budget <glb> --output <tmp>` → 读报告 JSON，返回 `{verdict, report, warnings}`。

### 4.1 mutate 操作（camelCase，与 Scene Schema v1 一致）

| op | 参数 |
| --- | --- |
| `setNodeTransform` | `nodeId` + 可选 `translation[3]` / `rotation[4]` / `scale[3]` |
| `setLight` | `nodeId` + 可选 `color[3]` / `intensity` / `range` / `innerConeAngle` / `outerConeAngle` |
| `setMaterial` | `materialId` + 可选 baseColor(4)/metallic/roughness/emissive(3)/doubleSided/alphaMode/alphaCutoff |
| `setEnvironment` | 可选 backgroundColor/ambientColor/ambientIntensity/toneMapping/exposure/preset |

约束：未知 `op`/字段 → `GLMCP0004`；目标 id 不存在 → 业务错误并列出可用 id；
数值必须有限且在既有校验范围内；一次调用最多 32 个操作。

## 5. 安全与审计

- 路径：拒绝绝对路径越界、`..`、UNC、符号链接逃逸；临时文件统一放 `.gloaming/tmp/` 并清理。
- 竞态：`edit` 读取后复验 sha；写回采用临时文件 + 原子替换，写前再次比对。
- 快照：写前 `SnapshotStore.Create(BeforeAiWrite)`，失败则整体中止（不写半成品）。
- 审计：每次工具调用追加一行 JSON（时间、工具、参数摘要、sha 前后、snapshotId、耗时、结果码）；
  审计写入失败视为工具失败。
- 不提供任意命令执行、不读取 root 外文件、不把绝对路径回显给客户端（返回相对路径）。
- `scene_screenshot` 输出 PNG 必须位于 root 内；预览端口默认 4174，冲突时报错而非复用。

## 6. 验收

| 项目 | 门槛 |
| --- | --- |
| CLI `edit` 单测 | 4 类操作、dryRun、sha 竞态、未知 id/字段、canonical 幂等 |
| MCP stdio 测试 | initialize、tools/list、5 工具成功路径、越界、sha 不匹配、未知工具/参数 |
| 闭环 | describe→mutate→lint→screenshot→budget 全绿且 < 120s（本机实测记录） |
| 截图回归 | M9-A 7 组基线 diff 0%（抽公共 capture 后） |
| 门禁 | SceneModel/CLI/Editor 测试全绿；SPDX 覆盖新增文件；CI 新增 MCP 步骤 |
| 文档 | `docs/mcp.md`（工具 schema + Claude Desktop/Qoder 配置示例）+ ADR-047 |

## 7. 需要回答

```text
M9C-01=A … M9C-12=A
```

回复“全部确认”或指出要改的 ID。