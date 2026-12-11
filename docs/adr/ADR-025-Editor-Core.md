# ADR-025：三栏编辑器壳与命令总线

- 状态：已接受
- 日期：2026-12-11
- 对应功能：F6（M3 编辑器内核）
- 契约：[M3 编辑器内核契约](../milestones/M3-Editor-Core-Contract-v0.1.md)

## 背景

M2-B 交付了单 WebView2 预览窗口；M3 要把 Desktop 升级为三栏编辑器壳，并建立 `SceneDocument` 的内存编辑与事务化撤销/重做。M3 只做编辑器内核，不写回 `.scene.cs`（M4）、不实现原生草稿视口（M5）、不实现资产/构建/作业业务（M6/M7）。

## 决策

1. **WPF 三栏壳**：标题栏 40、图标轨道 56、左侧场景面板 280、视口自适应、右侧检查器 320、底部控制台 260（可折叠）、状态栏 26；最小窗口 1280×800；分隔条 6px 热区、双击复位；深色 tokens 按 Frontend Design v0.2。
2. **数据通路**：新增 `gloaming inspect <scene> --output <model.json>` 与 `gloaming watch --model-output <path>`；两者输出同一 canonical `SceneDocument` JSON（同输入同哈希）。Desktop 引用 `GloamingLegend.SceneModel` 反序列化，`SceneDocumentStore` 为唯一内存事实源；M3 不重复实现 `.scene.cs` 编译。
3. **编辑器核心独立成库**：新增 `src/GloamingLegend.Editor`（net10.0，仅依赖 SceneModel），承载 Store、CommandBus、命令、树构建、检查器投影、布局设置与命令注册表；WPF 只做视图与桥接，便于无 UI 单测。
4. **M3 仅内存编辑**：检查器可编辑名称、位置/旋转/缩放、材质金属度/粗糙度；opaque 节点只读；状态栏常驻“未写回（M4）”。关闭应用或重新构建后以磁盘场景为准。
5. **命令总线**：`EditorCommandBus.Execute/Undo/Redo`，容量 100，事务化；新命令清空 redo；所有模型修改必须走命令；选择操作不进撤销栈。
6. **首批命令**：`RenameNodeCommand`、`SetNodeTransformCommand`（平移/四元数旋转/缩放）、`SetMaterialPropertyCommand`（基础色/金属度/粗糙度/自发光）。
7. **选择联动**：runtime 新增 `Experience.setSelection(ids)` 与 `CreateExperienceOptions.onNodePick`；树选择经 WebView2 调用 `__gloamingExperience.setSelection`，视口点击经 `chrome.webview.postMessage({type:"node-pick"})` 回传；选中以琥珀色 `BoxHelper` 轮廓呈现，不实现 gizmo。
8. **命令面板**：Ctrl+K / Ctrl+Shift+P 打开独立顶层窗口（规避 WebView2 空域问题），命令注册表支持标题/id/快捷键搜索、键盘上下与 Enter/Esc。
9. **布局持久化**：窗口尺寸、左右面板宽度、底部高度、折叠状态保存到 `%LocalAppData%\GloamingLegend\editor-layout.json`；损坏文件回退默认值。
10. **编辑器 smoke**：`--editor-smoke` 在 `--smoke` 基础上要求三栏元素存在、场景树非空、检查器非空、`data-scene-ready=true`，并执行 100 次命令后全部撤销、比较 canonical JSON 哈希，输出 `editorReadyMs`。

## 后果

- `GloamingLegend.Editor` 9 个核心 C# 文件加入 SPDX allowlist（总数 20），ADR-019、D21、决策清单同步更新。
- 主窗口从预览页升级为编辑器，M2-B `--smoke` 行为保留；DesktopOptions 增加 `--model-output` / `--editor-smoke`。
- 未实现停靠/浮动/多显示器面板、布局预设与专注/全屏模式（设计 §4.4–§4.6），留待后续切片。
- M3 不写回代码；M4 才实现双源双向与 Roslyn 写回。

## 备选方案

- 把编辑器逻辑直接写在 WPF code-behind：无法单测 100 步撤销与命令矩阵，放弃。
- Desktop 进程内重新编译 `.scene.cs`：与 CLI 重复且违背单一编译管线，放弃。
- 用 WPF Popup 覆盖 WebView2：存在空域风险，采用独立顶层窗口。