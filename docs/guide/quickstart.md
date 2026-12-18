# 快速开始（30 分钟）

本指南在一台干净的 Windows 11 机器上跑通两个示例：
hello-cube（最小场景，约 10 分钟）与 interior-tour（完整室内场景，约 20 分钟）。

## 0. 前置

| 依赖 | 版本 |
| --- | --- |
| Windows | 11（主支持）；10 22H2 best-effort |
| .NET SDK | 10.0.404（`global.json` 精确锁定） |
| Node.js | 24.x |
| Git | 任意近期版本 |

```powershell
git clone https://github.com/karlmoriaty/GloamingLegend.git
cd GloamingLegend
npm ci
dotnet build -c Release
```

首次构建会还原 NuGet 与 npm 依赖，约 3–5 分钟。

## 1. hello-cube（约 10 分钟）

场景文件在 `examples/hello-cube/hello.scene.json`：一个立方体、一盏方向光、一个材质、默认环境。

```powershell
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli validate examples/hello-cube/hello.scene.json
dotnet exec $cli build examples/hello-cube/hello.scene.json --output artifacts/hello.glb
node tools/validate-glb.mjs artifacts/hello.glb
```

预期：validate 输出 `Valid: ... (2 nodes, 1 materials)`；GLB 校验 0 error / 0 warning；
`artifacts/hello.glb` 的 SHA-256 应等于 `examples/hello-cube/expected.sha256` 中的值。

```powershell
(Get-FileHash artifacts/hello.glb -Algorithm SHA256).Hash.ToLower()
```

## 2. interior-tour（约 20 分钟）

```powershell
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli build samples/InteriorScene/interior.scene.json --output artifacts/interior.glb
npm run build
npm --prefix apps/interior-viewer run preview
```

浏览器打开 `http://127.0.0.1:4173`：
- 左栏可切换相机 Main perspective / Orthographic plan；
- 拖动旋转、滚轮缩放；
- 右栏可切换 High / Balanced / Draft 质量档位。

也可以打开桌面编辑器：

```powershell
dotnet run --project apps/GloamingLegend.Desktop -c Release -- --scene samples/InteriorScene/interior.scene.cs
```

## 3. 常用命令

| 目的 | 命令 |
| --- | --- |
| 校验场景 | `gloaming validate <scene.json|scene.cs>` |
| 构建 GLB | `gloaming build <scene> --output <glb>` |
| 监听重建 | `gloaming watch <scene> --output <glb>` |
| 预算检查 | `gloaming budget <glb> --output <json>` |
| 场景 Lint | `gloaming lint <scene> --json` |
| AI 助手接入 | `node tools/mcp-server.mjs --root .` |

## 4. 30 分钟计时

| 步骤 | 参考耗时（估算，不含首次依赖下载） |
| --- | --- |
| clone + npm ci + dotnet build | 约 4 分钟 |
| hello-cube validate/build/GLB 校验 | 约 1 分钟 |
| interior-tour build + viewer 启动 | 约 3 分钟 |
| 合计 | **约 8 分钟**（不含下载缓存与阅读） |

若耗时明显超过上表，先看 [FAQ](faq.md) 的“构建很慢 / 还原失败”。

## 5. 下一步

- 修改 `examples/hello-cube/hello.scene.json` 的材质颜色，重新 build 观察 GLB；
- 阅读 [API 参考](api.md) 的 CLI 与 runtime 章节；
- 用 [MCP 服务](../mcp.md) 让 AI 助手完成 describe → mutate → screenshot 闭环。