# ADR-047：AI 协作接口（MCP）

- 状态：已接受
- 日期：2026-12-15
- 对应功能：F21（M9-C）
- 契约：[M9-C MCP 契约](../milestones/M9-C-MCP-Contract-v0.1.md)

## 背景

CLI 已覆盖 validate/inspect/build/lint/migrate/budget 与截图工具，但 AI 助手缺少标准协议入口；
若让 AI 直接改 JSON，会绕过 canonical 写回、语义校验与快照，且并发覆盖不可见。

## 决策

1. **分层**：`tools/mcp-server.mjs` + `tools/lib/mcp-tools.mjs` 做 MCP/stdio 适配；
   场景语义全部落在 C# 新增的 `gloaming edit`，Node 不直接改写场景 JSON。
2. **协议**：JSON-RPC 2.0 over stdio；声明 `2025-06-18`，兼容回显 `2025-03-26`/`2024-11-05`；
   不做 HTTP/SSE、鉴权与多租户。
3. **工具集**：`scene_describe` / `scene_mutate` / `scene_lint` / `scene_screenshot` / `scene_budget`。
4. **写操作**：`dryRun` 必填、`expectedSha256` 必填；`edit` 写前复验哈希、自动
   `BeforeAiWrite` 快照、临时文件原子替换；失败不写半成品。
5. **路径边界**：入参 resolve/realpath 后必须位于 `--root` 内；越界 `GLMCP0001`。
6. **截图**：复用 viewer + Playwright；抽 `tools/lib/capture.mjs` 供三个工具共用，
   1280×720 DPR1、`page.screenshot({clip,animations:"disabled"})`、黑屏判失败。
7. **审计**：每次调用追加 `.gloaming/mcp/audit.jsonl`；审计失败视为工具失败。
8. **错误码**：`GLMCP0001` 路径、`GLMCP0002` 哈希、`GLMCP0003` 缺 dryRun、
   `GLMCP0004` 未知工具/操作、`GLMCP0005` 执行/快照/审计/截图失败。

## 后果

- 新增 `EditCli`、`capture.mjs`、`mcp-tools.mjs`、`mcp-server.mjs`、MCP 测试与 `docs/mcp.md`；
  SPDX 扩到 **73** 文件。
- CLI 54/54（新增 11 个 edit 测试）、MCP stdio 17/17；本机闭环约 17 秒。
- 修复 canonical writer 漏写 `toneMapping`/`exposure`/`preset` 的前置缺陷（否则 edit 会静默丢字段）。
- 截图重构后 M9-A 7 组基线仍 diff 0%。
- add/remove 节点、远程传输、MCP resources/prompts、Blender 作业触发留待后续。

## 备选方案

- **C# 官方 MCP SDK**：需新增 NuGet 依赖与第二套协议/序列化栈，收益有限；Node 侧已有截图与 PNG 比较。
- **Node 直接编辑 JSON**：与 `SceneCanonicalJsonWriter`、`SceneValidator` 重复实现，确定性与校验风险高。
- **HTTP/SSE 传输**：需要鉴权、并发与多客户端生命周期，超出 M9-C 的 48h 范围。
- **不做 `edit` 而复用 `designer write`**：后者是 `.scene.cs` 代码→模型，不适合 AI 的字段级增量编辑。