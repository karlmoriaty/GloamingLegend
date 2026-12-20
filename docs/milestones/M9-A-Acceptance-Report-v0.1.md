# M9-A 视觉回归与场景 Lint 验收报告 v0.1

> 日期：2026-12-14
> 契约：[M9-A 视觉回归与 Lint 契约](M9-A-Visual-Lint-Contract-v0.1.md) / [ADR-045](../adr/ADR-045-Visual-Regression-Lint.md)
> 结论：**7 组提交基线视觉回归、缺基线失败、场景 Lint 与 CI 步骤完成；存量命名 warning 与真实 GPU 基线留后续。**

## 1. 交付

- `tools/visual-regression.mjs`：固定相机截图对比 `tests/visual-baselines/m9-a/*.png`；`--update`；缺基线失败；2% 阈值；非黑屏。
- 7 张基线 PNG（interior 默认+3 预设、gallery、product、street）。
- `LintRules` + `gloaming lint`（GL9001–GL9005，`--json`/`--strict`/可选 `--budget`）。
- CI：Scene lint、Visual regression baselines、`artifacts/m9-a/**` 上传。
- ADR-045。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| 视觉回归 | **7/7 PASS**，diff 0%（阈值 2%） |
| luma | interior 40.367；studio 56.864；sunset 66.171；night 34.746；gallery 141.580；product 89.565；street 54.194 |
| 缺基线 | `--case interior-default` + 空基线目录 → exit 1，“baseline … is missing” |
| Lint CLI | 示例：**0 errors / 4 warnings（GL9001）**；非 strict exit 0，`--strict` exit 1，`--json` 可解析 |
| Lint 规则单测 | GL9001/GL9002/GL9003 覆盖（CLI 测试） |
| CLI.Tests | **41/41** |
| Desktop 构建 | **0 warning / 0 error** |
| SPDX | **65/65** |

复现命令：

```text
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll lint samples/AnimationScene/animation.scene.json
node tools/visual-regression.mjs --inputs artifacts/m9-a/inputs
```

## 3. 与契约的偏离说明

- **存量命名**：示例/模板名称含空格或大写（如 “Main camera”），Lint 记为 GL9001 warning；`--strict` 会使存量场景失败，M9-A 不强制整改。
- **预算**：`--budget` 已实现（GL9005），CI 未接入预算 GLB；预算门禁仍在 M1-E 的 budget 步骤。
- **基线环境**：基线使用 SwiftShader，并基于当前含 RoomEnvironment IBL 的 viewer；真实 GPU 像素/性能基线留 M9-F 基准机。
- **基线重建**：初次基线用旧 dist 生成，CI 因 IBL 差异失败（6–11%）；重建 viewer 后重新生成基线，7/7 diff 0%。
- **Lint 范围**：资产 URI 存在性由 SceneValidator/AssetLibrary 负责，Lint 不重复检查。

## 4. 待办

- M9-B：Schema 版本化与迁移。
- M9-C：MCP；M9-D：视口增强；M9-E：文档；M9-F：Win10/发布包 + 真实 GPU 基线。