# M10 编辑器工作台 v2 契约 v0.1（M10-A / M10-B 已实现）

> 状态：**进行中** —— M10-A（前端工程骨架 + 消息桥）与 M10-B（Desktop 薄宿主接线 + 冒烟）已实现；M10-C–E 待做
> 上游：引擎改造方案 v0.1 §4.1、ADR-051（D22）、ADR-052（工作台消息桥）
> 分支：`feat/m10-editor-workbench`
> 估算：M10 全量 40–60 人天（方案 v0.1 切片表）

## 0. M10 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| **M10-A** | `apps/editor-workbench`（Vue 3 + TS + Vite）骨架、桥接协议 v1、C# `WorkbenchBridge`、Editor 测试与前端测试 | **已完成**（2026-12-21） |
| **M10-B** | Desktop 薄宿主接线：`--workbench` / `--workbench-smoke`、WebView2 加载工作台 + 双虚拟主机映射、桥接真实 `SceneDocumentStore` / 命令总线 / DesignerWriter 保存回调、`scene.loaded` 事件与视口重载 | **已完成**（2026-12-21，冒烟 PASS） |
| M10-C | 面板完整化：视口同 DOM 评估、Timeline 数据、Content Drawer 资产拖入、Blender 作业 / Problems 真实数据、命令面板全量命令 | 待做 |
| M10-D | 旧 M3–M5 编辑器测试迁移到新层并全绿；禁用入口清零；右键 / 拖拽 / 快捷键清单 100% | 待做 |
| M10-E | 编辑器冒烟 PASS + 验收报告 `M10-Acceptance-Report-v0.1.md` | 待做 |

## 1. 目标

按 D22 路线 A 落地 UE / Unity 式工作台：WebView2 内托管 Vue 3 + TS + Vite 应用，
WPF 退为薄宿主；现有命令总线、SceneDocument、快照、Designer 写回通过本地消息桥暴露。
本切片（M10-A）只交付**前端工作台骨架**与**可测试的消息桥**，不改 Desktop 运行路径。

## 2. 范围

**做（M10-A）**：

- 新增 `apps/editor-workbench/`：菜单栏、主工具栏、World Outliner、Place Actors、
  视口宿主、Details（含 World Settings）、底部五页签、状态栏、Ctrl+K 命令面板。
- 快捷键：Q/W/E/R、F、Ctrl+K、Ctrl+Z/Y、Ctrl+S、Ctrl+D、Delete、Alt+P、Esc、Ctrl+Space。
- 桥接协议 v1：`workbench.hello` / `scene.snapshot` / `scene.select` /
  `command.execute` / `edit.undo` / `edit.redo` / `scene.save`（见 ADR-052）。
- C# `GloamingLegend.Editor.Workbench`：`WorkbenchBridge`、`WorkbenchCommandFactory`、
  快照投影 DTO；`EditorCommandBus` 校验失败回滚。
- 前端内置 `DemoHost`（同协议演示宿主，浏览器独立可跑）；68 个 Vitest；
  Editor xUnit 新增 12 个（合计 39/39）。
- 文档：本契约、ADR-052、CHANGELOG；CI 新增工作台 typecheck/test/build 步骤。

**做（M10-B）**：

- `DesktopOptions` 新增 `--workbench`（工作台宿主模式）、`--workbench-smoke`、`--workbench-dir`
  （默认 `<输出目录>/workbench`，缺 `index.html` 时显式报错）。
- Desktop `MainWindow` 在 Workbench 模式下隐藏旧 WPF 壳，整窗托管 `Workbench` WebView2：
  `workbench.gloaming.local` → `apps/editor-workbench/dist`，
  `workbench-viewer.gloaming.local` → 预览 web 根（由 `--viewer` 资产复制而来）；
  通过 `?viewer=https%3A%2F%2Fworkbench-viewer.gloaming.local%2Findex.html%3Fembed%3D1`
  传入内嵌视口地址。
- `WorkbenchBridge` 接真实 `SceneDocumentStore` / `EditorCommandBus`；`scene.save`
  回调复用 `DesignerWriter.Write` + `DesignerFileInspector`，保存后刷新 WPF 壳状态与命令日志。
- 场景构建完成（`LoadModel`）后 `MarkSaved()` 并推送宿主事件 `scene.loaded`；
  工作台刷新快照并重载 iframe 视口（`viewerReloadKey`）。
- 冒烟 `--workbench-smoke`：等待工作台连上 `gloaming-workbench-bridge` 且内嵌视口报告
  WebGPU/WebGL2 → 在大纲点选首个可编辑节点 → 通过 Details 输入框重命名为 `<id>-smoke`
  → 断言文档已改且 `dirty=true` → 点工具栏撤销 → 断言名称恢复且 `dirty=false` → 写 PASS 日志退出。
- Desktop csproj `CopyPreviewPayload` 复制 `apps/editor-workbench/dist` 到输出 `workbench/`；
  CI 把工作台构建提前到 Desktop 构建之前，并新增 `Desktop workbench smoke (M10-B)` 步骤。
- Desktop 测试新增 2 个（`--workbench` 参数解析、缺失资产报错），共 13/13。

**不做（留待后续切片）**：

- 不迁移 M3–M5 编辑器测试（M10-D），不清理旧 WPF 禁用入口（M10-D）；
  旧 WPF 壳在非 `--workbench` 调用下仍为默认路径，直至 M10-D 切换默认并迁移测试。
- 不接入真实 CLI 构建 / 截图 / 快照中心 / Designer 写回 / Blender 作业（M10-B/C）。
- 不修改 Scene Schema、GLB 字节、runtime 与 viewer 渲染输出。

## 3. 决策记录

| ID | 决策 | 采用值 |
| --- | --- | --- |
| M10A-01 | 前端工程位置与栈 | `apps/editor-workbench/`，Vue 3.5 + TypeScript 5.9 + Vite 8 |
| M10A-02 | 状态管理 | 轻量 `reactive` store + 注入 key，不引入 Pinia（保持依赖最小） |
| M10A-03 | 宿主传输 | WebView2 `chrome.webview` postMessage；缺失时回退 `DemoHost` |
| M10A-04 | 协议模型 | JSON 请求/响应 + `id` 关联 + `ok/result/error`（ADR-052） |
| M10A-05 | 快照 | 所有场景类请求返回完整 `WorkbenchSnapshot`，宿主为唯一数据源 |
| M10A-06 | 命令集 | 复用 Editor 既有 10 个 `IEditorCommand`，不新增业务命令 |
| M10A-07 | 脏状态 | canonical JSON 对比；保存必须宿主注入回调，未接入返回 `GLW7001` |
| M10A-08 | 视口 | iframe 承载 `interior-viewer?embed=1`，沿用 `gloaming-workbench` / `gloaming-viewer` 消息 |
| M10A-09 | 只读规则 | `node.Opaque` 投影为 `readOnly`，Details 禁用输入；锁定节点同样只读 |
| M10A-10 | 错误处理 | 稳定错误码 `GLW1xxx/2xxx/7xxx`；UI banner + Output Log；校验失败回滚命令 |
| M10A-11 | 测试 | 前端 Vitest（happy-dom + @vue/test-utils）；C# xUnit 直接驱动 JSON 字符串 |
| M10A-12 | 兼容约束 | 不改 Schema/GLB/canonical 字节；既有 489 个 .NET 测试与 65 个 Node 测试保持全绿 |

## 4. 架构

```text
apps/editor-workbench (Vue 3 + TS + Vite)
  App.vue ──provide──> WorkbenchStore (reactive state + actions)
    ├─ MenuBar / MainToolbar / StatusBar / CommandPalette
    ├─ WorldOutliner (搜索 / 可见性 / 锁定 / 代码生成只读标签) + PlaceActors
    ├─ ViewportHost ──iframe?embed=1──> interior-viewer (WebGPU/WebGL2)
    │        ▲ source: gloaming-viewer          │ source: gloaming-workbench
    │        └──────────────────────────────────┘
    ├─ DetailsPanel (节点 / 变换 / 几何 / 材质 / 灯光 / 相机 / World Settings)
    └─ BottomPanel (Content Drawer / Output Log / Timeline / Blender 作业 / Problems)
            │ WorkbenchClient.request()
            ├─ WebView2 chrome.webview.postMessage  ──> Desktop 宿主（M10-B 接线）
            └─ DemoHost（同协议内存实现，独立预览/单测）
                       ▲
C# GloamingLegend.Editor.Workbench.WorkbenchBridge
    Handle(json) ─> Dispatch ─> WorkbenchCommandFactory ─> EditorCommandBus
                                  └─ SceneDocumentStore (SceneDocument) ─> Snapshot DTO
```

## 5. 验收方法（M10-A）

- `npm --prefix apps/editor-workbench run typecheck`：0 错误。
- `npm --prefix apps/editor-workbench test`：5 个文件 68 个测试全绿，覆盖协议守卫、
  客户端超时/错误、快捷键表、演示宿主全部命令、store 事件流、App 挂载与交互
  （选择、重命名+撤销、只读、放置灯光并改属性、World Settings、运行组、底部页签、
  命令面板、菜单、最大化、搜索）。
- `npm --prefix apps/editor-workbench run build`：Vite 生产构建成功（dist 产出）。
- `dotnet test tests/GloamingLegend.Editor.Tests`：39/39 通过（新增 12 个
  `WorkbenchBridgeTests`：hello/协议不匹配、快照投影、选择与只读、重命名撤销重做、
  变换/复制/删除、addNode 基元与非法几何、灯光/相机/材质属性、环境与预设、
  保存回调、畸形请求错误码、空场景、校验失败回滚）。
- 许可证清单与文档链接校验通过（`validate:license`、`validate:docs`）。

### 5.1 M10-B 冒烟实测（2026-12-21）

- `--workbench-smoke`：`PASS workbench ready nodes=10 selected=room editorReadyMs=4844 backend="WebGPU"`
  （工作台 Vue 应用 → WebView2 消息桥 → `WorkbenchBridge` → 命令总线 → 快照回传 → DOM 渲染全链路；
  内嵌 interior-viewer 在 WebView2 中报告 WebGPU）。
- 旧 `--editor-smoke` 回归：`PASS editor ready opaque=1 editorReadyMs=2485 backend="webgpu" fallback=""`。
- 工作台 Vitest 72/72（新增宿主事件 `scene.loaded`、无场景连接态、重载视口测试）；
  Desktop xUnit 13/13。
- 未在冒烟中触发 `scene.save`（避免改写仓库样例的 Designer 文件）；保存回调经代码接线，
  留待 M10-D 用临时场景副本的保存冒烟覆盖。

## 6. 停止条件

- 协议/快照字段与 ADR-052 不一致、错误码漂移 → 停止并修订 ADR。
- 任何既有测试回归（.NET 或 Node）→ 停止修复后再提交。
- 桥接命令绕过 `EditorCommandBus`（丢失撤销/重做）→ 停止。
- 声称保存成功但宿主未注入保存回调 → 禁止。
