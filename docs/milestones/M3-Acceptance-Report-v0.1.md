# M3 编辑器内核验收报告 v0.1

> 日期：2026-12-11
> 契约：[M3 编辑器内核契约](M3-Editor-Core-Contract-v0.1.md) / [ADR-025](../adr/ADR-025-Editor-Core.md)
> 结论：**工程实现完成；本地三栏编辑器、100 步撤销与 `editorReadyMs` smoke 通过；真实 GPU 1080p 60fps（M2-C 遗留）仍待基准机。**

## 1. 交付

- **CLI**：`gloaming inspect <scene> --output <model.json>`；`gloaming watch --model-output <path>`；canonical JSON 与确定性哈希。
- **Editor 核心**（`src/GloamingLegend.Editor`）：`SceneDocumentStore`、`EditorCommandBus`（容量 100）、`RenameNodeCommand`、`SetNodeTransformCommand`、`SetMaterialPropertyCommand`、`SceneTreeBuilder`、`InspectorModelBuilder`、`EditorLayoutSettings`、`CommandRegistry`。
- **Desktop 三栏壳**：标题栏/轨道/场景树/WebView2 视口/检查器/底部控制台/状态栏；拖动分隔条、双击复位、布局持久化；Ctrl+K 命令面板；Ctrl+Z/Y、Ctrl+J、Ctrl+\、F2、Esc。
- **选择联动**：runtime `setSelection` + `onNodePick`；viewer 暴露 `__gloamingExperience` 并回传 `node-pick`。
- **`--editor-smoke`**：三栏/树/检查器检查 + 100 步撤销哈希校验 + `editorReadyMs`。

## 2. 本地验收

| 项目 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 0 warning / 0 error |
| `GloamingLegend.Editor.Tests` | **9/9** |
| `GloamingLegend.Cli.Tests` | **29/29**（含 inspect） |
| `GloamingLegend.Watch.Tests` | **26/26**（含 `--model-output`） |
| `GloamingLegend.Desktop.Tests` | **7/7**（含 `--model-output` / `--editor-smoke` 解析） |
| `npm run test:runtime` | **19/19** |
| `npm run test:webgl` | 强制 webgl2 3/542；auto=webgpu；W07 diff 0.45% ≤2% |
| Desktop `--smoke` | **PASS scene ready backend="webgpu" fallback=""** |
| Desktop `--editor-smoke` | **PASS editor ready editorReadyMs=2304 backend="webgpu" fallback=""** |
| `npm run validate:license` | **20/20** |

## 3. 与 PRD 的偏离说明

- **M3 检查器只改内存**：不写回 `.scene.cs`（M4 范围）；状态栏常驻“未写回（M4）”。
- **面板停靠/浮动/多显示器/专注全屏未做**：设计 §4.4–§4.6 留待后续；M3 为固定三栏 + 底部可折叠。
- **左侧轨道仅“场景”可用**：资产/构建/作业/审计/AI 为禁用占位，对应 M6/M7/M8 业务。
- **底部仅控制台**：构建/作业/时间轴标签占位。
- **未实现 gizmo 拖拽**：M3 仅树→视口选择轮廓与视口点击→树/检查器；变换通过检查器数值输入。

## 4. 测试与 CI

- 全解决方案构建通过；测试矩阵新增 `Editor` 项目。
- CI 新增「Desktop editor smoke (M3)」步骤，上传 `artifacts/m3/**`。
- `--editor-smoke` 在 CI 只要求 PASS 与记录 `editorReadyMs`；本地基准机 2.3s < 5s，CI runner 数值仅作记录。

## 5. 待办

- M2-C 遗留：真实 GPU 基准机 1080p 60fps 与截图 diff 复测。
- M3 后续切片：M4 双源双向/Roslyn 写回；面板停靠与布局预设；原生草稿视口（M5）。