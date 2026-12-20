# M9-F Win10 验证与公开发布包契约 v0.1（已确认）

> 状态：**已确认（2026-12-18）并已实现**
> 上游：PRD 8.5 发布检查清单、D4（v0.5 公开）、D5（Apache-2.0）、ADR-019
> 分支：`m9-f-release`
> 估算：≈24h（跨项工程）

## 0. M9 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M9-A | 提交基线视觉回归 + 场景 Lint | **已完成**（PR #32） |
| M9-B | Schema 版本化与迁移 | **已完成**（PR #33） |
| M9-C | AI 协作接口（MCP） | **已完成**（PR #34） |
| M9-D | 视口增强 | **已完成**（PR #35） |
| M9-E | 文档与示例 | **已完成**（PR #36） |
| **M9-F** | Win10 验证 + 公开发布包 | 本契约（已实现） |

## 1. 目标

形成可重复的开源发布包：合法许可文件、贡献指南、发布检查清单、Windows x64
自包含产物、SHA-256 清单与可审计的 release manifest；Win10 22H2 验证有记录可循。

## 2. 范围

**做**：LICENSE / NOTICE / AUTHORS、CONTRIBUTING、发布检查清单与发布说明模板、
`tools/package-release.mjs` 打包脚本、release manifest、`release.yml` 手动工作流、
Win10 验证检查表与名称查重记录。

**不做**：实际打 tag / GitHub Release / Pages 部署 / 宣发执行（由作者在发布日执行）、
代码签名、MSIX 安装器、自动更新、演示 GIF（本轮以静态截图替代）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M9F-01 | 切片边界 | 只做发布包基础设施与验证模板；实际发布动作由作者执行 |
| M9F-02 | 版本号 | 统一升到 `0.5.0`（CLI、package.json、Directory.Build.props、CHANGELOG） |
| M9F-03 | 许可 | `LICENSE` 使用 Apache-2.0 全文；`NOTICE` / `AUTHORS` 按 ADR-019 完整四元组 |
| M9F-04 | 贡献指南 | `CONTRIBUTING.md`：环境、构建/测试、PR 流程、无 SLA、维护窗口、AI 护栏 |
| M9F-05 | 发布产物 | `gloaming-0.5.0-win-x64.zip`：cli/viewer/docs/examples/samples/templates + 法务文件 |
| M9F-06 | 打包脚本 | `tools/package-release.mjs`；`npm run package:release`；输出 `artifacts/release/` |
| M9F-07 | Manifest | `release-manifest.json`：版本、commit、buildTime、SDK/Node、Blender LTS、recipes、缓存键算法 |
| M9F-08 | 校验 | `SHA256SUMS` + `npm run validate:release`（清单完整性、版本、必需文件） |
| M9F-09 | Win10 验证 | `docs/release/Win10-Verification.md` 检查表；当前 Win11 记录“未执行，待作者在 22H2 执行” |
| M9F-10 | 名称查重 | `docs/release/Name-Check.md`：npm/NuGet/GitHub/域名/商标逐项记录；不伪造查询结果 |
| M9F-11 | CI 工作流 | 新增 `.github/workflows/release.yml`，`workflow_dispatch` 手动触发并上传 zip |
| M9F-12 | 验收/停止 | 解压后 CLI `--version` 为 0.5.0、清单齐全、校验和一致；缺项即停止 |

## 4. 发布包结构

```text
gloaming-0.5.0-win-x64/
  cli/                       # dotnet publish -r win-x64（AOT）
  viewer/                    # apps/interior-viewer/dist
  docs/                      # docs/（含 guide、mcp、adr、milestones）
  examples/                  # hello-cube / interior-tour
  samples/                   # InteriorScene / AnimationScene
  templates/                 # gallery / product / street
  LICENSE
  NOTICE
  AUTHORS
  README.md
  SHA256SUMS
  release-manifest.json
```

## 5. 发布日检查（由作者执行）

1. `npm run package:release` 生成 zip 与校验和；
2. 解压后运行 `cli/gloaming.exe --version`，确认 `0.5.0`；
3. `viewer/` 用本地静态服务器打开，确认场景可加载；
4. 按 [Win10 验证表](../release/Win10-Verification.md) 在 22H2 机器逐项勾选；
5. 按 PRD 8.5 完成 tag / GitHub Release / Pages / 宣发。

## 6. 需要回答

```text
M9F-01=A … M9F-12=A
```

回复“全部确认”或指出要改的 ID。