# M9-C AI 协作接口（MCP）验收报告 v0.1

- 状态：**已实现，待作者验收**
- 分支：`m9-c-mcp`
- 契约：[M9-C MCP 契约](M9-C-MCP-Contract-v0.1.md)
- ADR：[ADR-047](../adr/ADR-047-MCP-Server.md)

## 1. 交付物

| 文件 | 说明 |
| --- | --- |
| `src/GloamingLegend.Cli/EditCli.cs` | `gloaming edit`：4 类操作、哈希护栏、快照、dry-run、JSON 报告 |
| `src/GloamingLegend.Cli/GloamingCli.cs` | 注册 `edit` 与帮助行 |
| `tools/mcp-server.mjs` | MCP stdio：initialize / tools/list / tools/call / ping |
| `tools/lib/mcp-tools.mjs` | 5 个工具实现、路径边界、审计、CLI 调用 |
| `tools/lib/capture.mjs` | 截图公共模块（scene swap + ready 等待 + canvas 截图） |
| `tools/asset-visual-check.mjs`、`tools/visual-regression.mjs` | 改用公共 capture |
| `tests/mcp/mcp-server.test.mjs` | 17 例 stdio 端到端测试 |
| `tests/GloamingLegend.Cli.Tests/EditCliTests.cs` | 11 例 edit 测试 |
| `docs/mcp.md` | 接入配置、工具 schema、错误码 |
| `docs/adr/ADR-047-MCP-Server.md` | 决策记录 |
| `.github/workflows/ci.yml` | 新增 `MCP stdio tools` 步骤 |

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| CLI 测试 | **54/54**（新增 11 例 edit） |
| SceneModel 测试 | **252/252** |
| Gltf 测试 | **25/25** |
| MCP stdio 测试 | **17/17**（约 13–17s，含真实截图） |
| SPDX | **73/73** |
| 视觉回归 | M9-A 7 组基线 **diff 0%**（capture 重构后复跑） |
| 闭环 | describe→mutate→lint→screenshot→budget 约 **17s**（< 120s） |
| 幂等 | 同操作二次执行 `written=false`、字节不变 |
| 竞态 | 错误 `expectedSha256` → `GLMCP0002`，文件未变 |
| 越界 | `../outside.scene.json` → `GLMCP0001` |
| 快照 | `.gloaming/snapshots/scene.scene/<id>` 生成 |
| 审计 | `.gloaming/mcp/audit.jsonl` 含成功与失败记录 |
| 截图对比 | `compareTo` M9-A `interior-default.png` → `match=true` |

复现命令：

```powershell
dotnet build -c Release
npm run build
npm run validate:license
npm run test:mcp
node tools/visual-regression.mjs --port 4174
```

## 3. 实现期修复

1. **canonical writer 漏写环境字段**：`SceneCanonicalJsonWriter.WriteEnvironment`
   原本只写 backgroundColor/ambientColor/ambientIntensity，`toneMapping`/`exposure`/`preset`
   在 `inspect`/`migrate`/`edit` 中会静默丢失。已改为非默认时写出；默认值仍省略，
   既有空环境输出不变。
2. **截图等待不稳定**：三个截图工具统一走 `captureScene`，使用
   `page.screenshot({clip, animations:"disabled"})`，保持 M9-A 的 CI 修复。
3. **`GLMCP0001` 语义**：除路径越界外，也用于文件不存在；客户端无需区分。

## 4. 已知边界

- 仅 stdio；无 HTTP/SSE、鉴权、多租户。
- 仅 `.scene.json` 可直接改写；`.scene.cs` 需改源码后重建。
- 仅 4 类操作；不支持 add/remove 节点、动画轨道编辑。
- 截图依赖 `npm run build` 的 dist 与 4174/4175 端口；端口占用时明确报错。
- 本机截图与预算为非 GPU 的 SwiftShader 测量，不作为性能证据。

## 5. 待办

- M9-D 视口增强、M9-E 文档与示例、M9-F Win10 验证与发布包。
- 远程 MCP（HTTP/SSE）与 resources/prompts、Blender 作业触发（后续里程碑）。
- 基准机真实 GPU 的 60fps/P50 记录。