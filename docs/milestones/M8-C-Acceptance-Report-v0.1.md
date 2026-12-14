# M8-C Starter 模板库验收报告 v0.1

> 日期：2026-12-14
> 契约：[M8-C Starter 模板契约](M8-C-Starter-Templates-Contract-v0.1.md) / [ADR-044](../adr/ADR-044-Starter-Templates.md)
> 结论：**3 套模板、CLI list/new、Desktop 模板入口完成；new→build 1s，3 套截图归档。M8 收官。**

## 1. 交付

- `templates/gallery.scene.json` / `product.scene.json` / `street.scene.json` + `index.json`。
- CLI：`template list [--json]`、`template new <id> --output [--force]`（无 force 拒绝覆盖）。
- Desktop：左面板“模板”按钮 → 选择/保存/覆盖确认 → 启动新实例打开新场景。
- CI：Starter template build and screenshots（3 套 build + 固定相机截图）。
- `ToneMappingKind.ACESFilmic` → `Aces`，JSON `aces` 与 schema 对齐。
- ADR-044。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| CLI.Tests | **39/39**（新增 template list/new/refuse/force） |
| Desktop 构建 | **0 warning / 0 error** |
| gallery | 33,940 bytes；luma 112.483；自 diff 0% |
| product | 60,432 bytes；luma 67.185；自 diff 0% |
| street | 8,512 bytes；luma 36.096；自 diff 0% |
| new→build | 本机 **1s**（<60s） |
| 覆盖语义 | 无 `--force` 返回 1 + `REFUSED`；`--force` 覆盖成功 |
| SPDX | **63/63** |

复现命令：

```text
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll template list
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll template new gallery --output artifacts/m8-c/gallery.scene.json --force
dotnet exec src/GloamingLegend.Cli/bin/Debug/net10.0/gloaming.dll build artifacts/m8-c/gallery.scene.json --output artifacts/m8-c/gallery.glb
node tools/asset-visual-check.mjs --original artifacts/m8-c/gallery.glb --optimized artifacts/m8-c/gallery.glb --output artifacts/m8-c/gallery
```

## 3. 与契约的偏离说明

- **Desktop 入口**：生成后启动新实例打开新场景；入口为手工交互，未纳入自动 smoke。
- **缩略图**：模板索引无截图缩略图，M8-C 不生成；留 M9 文档/模板浏览。
- **参数化**：无占位符/变量替换，模板是完整场景 JSON。
- **模板构建修复**：gallery 太阳四元数未归一化、`ACESFilmic` 与 schema `aces` 不一致；已修正并纳入验证。

## 4. 待办

- M9：质量与开源（截图回归、Lint、MCP、文档、Schema 迁移、视口增强、Win10）。
- 模板缩略图/参数化/在线库（后续）。
- 基准机：真实 GPU 60fps 与 P50 记录。