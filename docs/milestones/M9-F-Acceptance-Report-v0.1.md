# M9-F Win10 验证与公开发布包验收报告 v0.1

- 状态：**已实现，待作者验收**
- 分支：`m9-f-release`
- 契约：[M9-F 发布契约](M9-F-Release-Contract-v0.1.md)
- ADR：[ADR-050](../adr/ADR-050-Release-Package.md)

## 1. 交付物

| 文件 | 说明 |
| --- | --- |
| `LICENSE` | Apache-2.0 全文 |
| `NOTICE` / `AUTHORS` | ADR-019 完整四元组 |
| `CONTRIBUTING.md` | 环境、构建/测试、PR、无 SLA、AI 护栏 |
| `docs/release/Checklist.md` | PRD 8.5 发布检查清单 |
| `docs/release/Win10-Verification.md` | Win10 22H2 检查表（当前未执行） |
| `docs/release/Name-Check.md` | npm/NuGet/GitHub/域名/商标查询记录 |
| `docs/release/Release-Notes-Template.md` | 发布说明模板 |
| `tools/package-release.mjs` | 自包含发布包 + manifest + SHA256SUMS + zip |
| `tools/validate-release.mjs` | 包完整性与哈希校验 |
| `.github/workflows/release.yml` | 手动 release workflow |

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| 版本 | 0.5.0（根/workspace package、CLI banner、MCP、Directory.Build.props） |
| 发布目录 | `gloaming-0.5.0-win-x64`，**970 文件** |
| 包内必需文件 | cli/viewer/docs/examples/samples/templates + LICENSE/NOTICE/AUTHORS/SHA256SUMS/manifest |
| `validate:release` | 必需文件齐全、版本一致、SHA256SUMS 一致 |
| CLI 测试 | 54/54（含 `gloaming 0.5.0` 断言） |
| MCP 测试 | 17/17（serverInfo 0.5.0） |
| 文档校验 | 129 文件 / 297 链接 / 63 命令路径，0 死链 |
| SPDX | **81/81** |
| Win10 22H2 | **未执行**（当前 Win11）；检查表待作者回填 |
| 名称查重 | 已记录实际结果（npm/NuGet 404、域名 000、GitHub 已占用） |

## 3. 复现

```powershell
npm ci
npm run build
npm run package:release
npm run validate:release
```

完整 AOT 发布由 `release.yml` 在发布日执行；本地 `--skip-publish` 用于快速验证目录与校验和。

> 本机为 Windows 11 且未安装 Visual Studio Desktop Development for C++，
> `dotnet publish -r win-x64` 的 AOT 链接无法在本机完成（Platform linker not found）。
> 因此本地只验证 `--skip-publish` 包结构与哈希；完整 AOT 构建由 windows-latest 发布工作流执行。

## 4. 已知边界

- Win10 22H2 未验证，发布说明不得声称通过。
- 演示 GIF、Pages 部署、tag/GitHub Release、宣发由作者在发布日执行。
- 代码签名、MSIX 安装器、自动更新不在本轮范围。
- 名称查重以 2026-12-18 查询为准，发布日需复查。

## 5. M9 完成情况

M9-A～M9-F 全部实现；M9-F 合并后 M9 里程碑完成。真实 GPU 60fps/P50 仍待基准机记录。