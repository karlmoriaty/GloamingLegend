# FAQ

## 安装与构建

**Q：`dotnet build` 报 NU1004 / packages.lock.json 不一致。**
A：确认 `global.json` 的 SDK 为 10.0.404 且 `rollForward=disable`；运行
`dotnet --version` 应输出 `10.0.404`。不要手动改 `packages.lock.json`，用
`dotnet restore <project> --force-evaluate` 更新后提交。

**Q：`npm ci` 很慢或失败。**
A：确认 Node 24.x 与仓库根目录的 `package-lock.json`；公司网络下可配置
`npm config set registry https://registry.npmmirror.com`（仅镜像，不改变依赖版本）。

**Q：`npm run build` 报 viewer 找不到 `public/scenes/interior/interior.glb`。**
A：这是生成物。先运行 CLI build：
```powershell
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli build samples/InteriorScene/interior.scene.json `
  --output apps/interior-viewer/public/scenes/interior/interior.glb
```
再执行 `npm run build`。

## 运行与渲染

**Q：浏览器显示空白或 `GLR1006`。**
A：WebGL 上下文丢失。刷新页面；若仍失败，用 `?backend=webgl2` 强制回退；
检查显卡驱动与浏览器版本。

**Q：WebGPU 不可用，自动回退到 WebGL2。**
A：`fallbackReason` 会说明原因（`WebGPU is not available` / `初始化失败`）。
功能不受影响；性能数据需在真实 GPU 基准机记录。

**Q：截图是黑屏。**
A：确认 `npm run build` 成功、场景 GLB 存在、预览端口未被占用；
截图工具会断言 `meanLuma > 1`，黑屏会直接失败。

**Q：本地 4173 端口被占用。**
A：`npm --prefix apps/interior-viewer run preview -- --port 4174`，并给截图工具传
`--port 4174`。

## Schema 与 CLI

**Q：旧场景没有 `schemaVersion` 能打开吗？**
A：可以。读取时自动按 v0→v1 内存迁移（不写盘）；显式写回用
`gloaming migrate <scene.json>`。详见 [迁移指南](migration.md)。

**Q：`GL1004` 是什么？**
A：Schema 版本错误（高于当前版本或迁移链缺失）。检查 `schemaVersion` 与
`docs/guide/migration.md`。

**Q：`gloaming lint` 退出码 0/1/3 分别代表什么？**
A：0 无问题；1 有 error；3 仅 warning（`--strict` 时 warning 也返回 1）。

## MCP

**Q：AI 客户端连不上 MCP。**
A：确认 `node tools/mcp-server.mjs --root .` 可启动；客户端配置使用 stdio；
路径为绝对路径；先运行 `dotnet build -c Release`。

**Q：`scene_mutate` 返回 `GLMCP0002`。**
A：`expectedSha256` 与当前文件不一致（文件已被改动）。重新 `scene_describe`
获取最新 SHA 后重试。

**Q：截图工具返回 `GLMCP0005`。**
A：检查 `.gloaming` 写权限、4174 端口、`npm run build` 的 dist 是否存在。

## Blender

**Q：`blender probe` 找不到 Blender。**
A：设置 `GLOAMING_BLENDER` 环境变量指向 `blender.exe`，或安装 Blender 4.5 LTS 到常见目录。

**Q：配方失败，错误码 `BL7101`。**
A：布尔运算检测到非流形边/点或零面积面。先清理模型或调整操作数。

## 平台

**Q：Windows 10 能用吗？**
A：22H2 为 best-effort；主支持 Windows 11。详见 README 平台支持。

**Q：Linux / macOS 支持？**
A：v1.0 后评估；当前桌面编辑器仅 Windows。

## 错误码速查

| 系列 | 含义 | 入口 |
| --- | --- | --- |
| `GL1xxx` | Scene 校验与字段语义 | [API](api.md) |
| `GL2xxx` | CLI、C# 输入、watch | [API](api.md) |
| `GL3xxx` | 快照、护栏、预算 | [API](api.md) |
| `GL6xxx`–`GL9xxx` | 资产、扩展、纹理、Lint | [API](api.md) |
| `BLxxxx` | Blender worker / recipe | [配方指南](recipes.md) |
| `GLRxxxx` | runtime 渲染 | [API](api.md) |
| `GLMCPxxxx` | MCP 工具 | [MCP 文档](../mcp.md) |

仍未解决？提 issue 时附：命令、完整 stderr、`gloaming --version`、OS 版本。