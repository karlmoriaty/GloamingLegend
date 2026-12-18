# M9-E 文档与示例契约 v0.1（已确认）

> 状态：**已确认（2026-12-18）并已实现**
> 上游：PRD F24（文档与示例）、PRD 8.5 发布清单、M9-A～D
> 分支：`m9-e-docs`
> 估算：≈72h（F24 80h，按 M9 切片表）

## 0. M9 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M9-A | 提交基线视觉回归 + 场景 Lint | **已完成**（PR #32，`6f10807`） |
| M9-B | Schema 版本化与迁移 | **已完成**（PR #33，`da68169`） |
| M9-C | AI 协作接口（MCP） | **已完成**（PR #34，`ca18fe2`） |
| M9-D | 视口增强 | **已完成**（PR #35，`c770e02`） |
| **M9-E** | 文档与示例 | 本契约（已实现） |
| M9-F | Win10 验证 + 公开发布包 | 待做 |

## 1. 目标

让「未来的你 / 贡献者」在干净机器上 **30 分钟内跑通首个示例**；
文档覆盖 F24 五项：快速开始、API、FAQ、迁移指南、配方编写指南。

## 2. 范围

**做**：`docs/guide/` 五项文档 + 索引；`examples/hello-cube` 与 `examples/interior-tour`；
文档校验脚本（死链/命令/路径）；示例冒烟 CI 步骤；README 首屏导航与截图。

**不做**：文档站框架（VitePress/Docusaurus）、typedoc 生成、演示 GIF、LICENSE/NOTICE/
CONTRIBUTING/发布说明（归 M9-F 发布包）、英文全量翻译、视频教程。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M9E-01 | 切片边界 | 只做 F24 文档 + 可运行示例 + 校验脚本；发布包材料留 M9-F |
| M9E-02 | 文档结构 | `docs/guide/{quickstart,api,faq,migration,recipes}.md` + `docs/README.md` 索引 |
| M9E-03 | 示例范围 | `examples/hello-cube`（最小 JSON）与 `examples/interior-tour`（复用 InteriorScene） |
| M9E-04 | 文档校验 | `tools/check-docs.mjs`：内部链接、示例路径、代码块命令白名单；`npm run validate:docs` |
| M9E-05 | 示例冒烟 | CI 新增 `Docs examples`：hello-cube validate/build/budget + hash 清单 |
| M9E-06 | README 首屏 | 加快速开始、截图（复用 M9-A gallery 基线）、支持矩阵与已知限制 |
| M9E-07 | API 范围 | runtime（Experience/ViewportController/AnimationController）、CLI 命令表、Scene 字段表、MCP 工具表 |
| M9E-08 | 迁移指南 | schema v0→v1（`gloaming migrate`）、MCP 协议版本、CLI 退出码；引用 ADR-046/047 |
| M9E-09 | 配方指南 | 5 类 recipe 边界、新增 recipe 步骤、golden/缓存要求、安全约束（引用 M7 ADR） |
| M9E-10 | FAQ | GL 错误码、WebGPU/WebGL2、端口占用、Blender 路径、MCP 配置、Win10/11 支持 |
| M9E-11 | 语言/风格 | 简体中文为主；命令 PowerShell + bash 双写法；不复制 PRD/ADR 大段，只链接 |
| M9E-12 | 验收/停止 | 死链 0、30 分钟计时、示例 SHA 一致、CI 绿；任一失败即停止 |

## 4. 文档目录

```text
docs/
  README.md                 # 文档索引（用户 / 贡献者 / 参考）
  guide/
    quickstart.md           # 10 分钟 hello-cube + 20 分钟 interior-tour
    api.md                  # runtime / CLI / Scene / MCP 参考
    faq.md                  # 错误码与常见问题
    migration.md            # schema 与工具链迁移
    recipes.md              # Blender 配方编写
examples/
  hello-cube/
    README.md
    hello.scene.json
    expected.sha256
  interior-tour/
    README.md
    (引用 samples/InteriorScene)
```

## 5. 示例验收命令

```powershell
# hello-cube
dotnet build -c Release
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli validate examples/hello-cube/hello.scene.json
dotnet exec $cli build examples/hello-cube/hello.scene.json --output artifacts/hello.glb
node tools/validate-glb.mjs artifacts/hello.glb

# interior-tour（30 分钟内）
dotnet exec ... build samples/InteriorScene/interior.scene.json --output artifacts/interior.glb
npm run build
node tools/visual-regression.mjs --case gallery
```

`docs/guide/quickstart.md` 记录实测耗时；示例 GLB 的 SHA-256 写入 `expected.sha256`，
CI `Docs examples` 步骤比对。

## 6. 需要回答

```text
M9E-01=A … M9E-12=A
```

回复“全部确认”或指出要改的 ID。