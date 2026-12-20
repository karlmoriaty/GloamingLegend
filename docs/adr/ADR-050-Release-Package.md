# ADR-050：公开发布包与版本策略

- 状态：已接受
- 日期：2026-12-18
- 对应功能：M9-F（跨项发布）
- 契约：[M9-F 发布契约](../milestones/M9-F-Release-Contract-v0.1.md)

## 背景

M1–M9 的功能已就绪，但缺少可发布的 Windows 包：没有 LICENSE/NOTICE/AUTHORS、
CONTRIBUTING、发布检查清单与打包脚本；版本号仍为 0.1.0；Win10 验证无记录。
PRD 8.5 要求 v0.5 公开发布前完成这些材料。

## 决策

1. **版本**：统一升到 `0.5.0`（根/workspace package.json、package-lock、CLI banner、
   Directory.Build.props、MCP server info）；发布包名 `gloaming-0.5.0-win-x64`。
2. **法务文件**：`LICENSE` 使用 Apache-2.0 全文；`NOTICE`/`AUTHORS` 按 ADR-019
   写完整四元组（含 Gmail，仅限这两个文件）。
3. **贡献指南**：`CONTRIBUTING.md` 写明环境、构建/测试、PR 流程、无 SLA、AI 护栏；
   不引入 DCO/CLA（单人维护，Apache-2.0 默认贡献许可）。
4. **打包**：`tools/package-release.mjs` 生成自包含目录（cli AOT、viewer dist、
   docs/examples/samples/templates、法务文件）与 `release-manifest.json`、
   `SHA256SUMS`，再压缩为 zip；`tools/validate-release.mjs` 校验必需文件、
   版本与校验和。
5. **CI**：`.github/workflows/release.yml` 为 `workflow_dispatch` 手动发布流，
   构建、打包、校验并上传 zip 与 manifest。
6. **Win10**：只提供可重复检查表 `docs/release/Win10-Verification.md`；本轮在
   Win11 环境未执行 22H2 验证，记录“待执行”，不伪造通过。
7. **名称查重**：`docs/release/Name-Check.md` 记录 2026-12-18 实际查询：
   GitHub 已存在（本项目）、npm/NuGet 包名 404、域名 000；商标待专业检索。

## 后果

- 新增 LICENSE/NOTICE/AUTHORS/CONTRIBUTING、`docs/release/`、两个发布脚本、
  release workflow；SPDX 扩到 **81** 文件。
- 本地 `--skip-publish` 包验证 970 文件、版本 0.5.0、SHA256SUMS 一致；
  完整 AOT 发布由 release workflow 执行。
- 实际打 tag、GitHub Release、Pages 与宣发仍由作者在发布日执行。
- Win10 22H2 与演示 GIF 为已知未完成项，发布说明必须如实标注。

## 备选方案

- **MSIX/安装器**：需要签名与更新通道，超出 24h；zip 自包含更透明。
- **只打源码 tag**：不满足「可运行 demo / 发布包」要求。
- **把版本留在 0.1.0**：与 PRD v0.5 公开口径不一致，否决。