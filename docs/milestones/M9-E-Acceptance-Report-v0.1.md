# M9-E 文档与示例验收报告 v0.1

- 状态：**已实现，待作者验收**
- 分支：`m9-e-docs`
- 契约：[M9-E 文档与示例契约](M9-E-Docs-Contract-v0.1.md)
- ADR：[ADR-049](../adr/ADR-049-Docs-And-Examples.md)

## 1. 交付物

| 文件 | 说明 |
| --- | --- |
| `docs/README.md` | 文档索引（新手 / 参考 / 迁移 / 贡献者） |
| `docs/guide/quickstart.md` | 30 分钟快速开始（hello-cube + interior-tour） |
| `docs/guide/api.md` | runtime、CLI、Scene Schema、MCP 参考 |
| `docs/guide/faq.md` | 安装、渲染、Schema、MCP、Blender、平台与错误码 |
| `docs/guide/migration.md` | Schema v0→v1、CLI 退出码、MCP 协议版本 |
| `docs/guide/recipes.md` | Blender 5 类配方、job 示例、缓存与安全 |
| `examples/hello-cube/` | 最小合法场景 + expected.sha256 |
| `examples/interior-tour/` | 完整室内场景运行说明（复用 samples） |
| `tools/check-docs.mjs` | Markdown 链接与命令路径校验 |
| `.github/workflows/ci.yml` | 新增 `Docs examples` 步骤 |

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| `npm run validate:docs` | **121 文件 / 291 链接 / 60 命令路径，0 死链** |
| hello-cube validate | `Valid: ... (3 nodes, 1 materials)` |
| hello-cube build | 3016 bytes；GLB 0 error / 0 warning |
| hello-cube SHA-256 | `c0b571c454dd42039a4f9ee90e182bc14f090ddf7f684b9be5758d41ca848d6f` |
| expected.sha256 | 与实际构建一致 |
| README 首屏 | 快速开始链接 + gallery 截图 + 平台支持 |
| SPDX | **79/79** |
| CI | `Docs examples` 步骤（validate/build/GLB/hash） |

复现命令：

```powershell
npm run validate:docs
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli validate examples/hello-cube/hello.scene.json
dotnet exec $cli build examples/hello-cube/hello.scene.json --output artifacts/m9-e/hello.glb
node tools/validate-glb.mjs artifacts/m9-e/hello.glb
```

## 3. 说明与偏离

- 快速开始按步骤参考约 **8–10 分钟**（不含首次依赖下载），满足 30 分钟目标；
  该数字为估算与分步实测，不是干净机器端到端计时（M9-F 发布验证再记录）。
- `examples/interior-tour` 复用 `samples/InteriorScene`，不复制大文件。
- 按要求不做文档站框架、typedoc、演示 GIF、英文全量翻译；这些留 M9-F 或后续。
- 文档以简体中文为主；命令以 PowerShell 为主。

## 4. 待办

- M9-F：LICENSE / NOTICE / CONTRIBUTING / 发布说明 / 可运行 demo 与 GIF / Win10 验证。
- 文档站与英文版（公开发布后按需）。
- 基准机真实 GPU 性能记录。