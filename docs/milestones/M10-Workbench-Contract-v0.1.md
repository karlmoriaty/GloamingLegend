# M10 编辑器工作台 v2 契约 v0.1（M10-A 至 M10-E 完成）

> 状态：**已完成（2027-01-02 最终收尾）** —— M10-A/B/C/D/E 全部切片完成；Native Draft、双后端 Drift、视口状态持久化已迁入工作台，旧 WPF 壳与 legacy 冒烟入口已移除；工作台 Playwright E2E 与 viewer E2E 共同覆盖工作台交互、右键环视与 gizmo 拖拽。最终验收报告见 [M10-Acceptance-Report-v0.1](M10-Acceptance-Report-v0.1.md)
> 上游：引擎改造方案 v0.1 §4.1、ADR-051（D22）、ADR-052（工作台消息桥）
> 分支：`feat/m10-editor-workbench`
> 估算：M10 全量 40–60 人天（方案 v0.1 切片表）

## 0. M10 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| **M10-A** | `apps/editor-workbench`（Vue 3 + TS + Vite）骨架、桥接协议 v1、C# `WorkbenchBridge`、Editor 测试与前端测试 | **已完成**（2026-12-21） |
| **M10-B** | Desktop 薄宿主接线：`--workbench` / `--workbench-smoke`、WebView2 加载工作台 + 双虚拟主机映射、桥接真实 `SceneDocumentStore` / 命令总线 / DesignerWriter 保存回调、`scene.loaded` 事件与视口重载 | **已完成**（2026-12-21，冒烟 PASS） |
| **M10-C** | 快照扩展 `animations` / `problems`（SceneValidator 诊断）；Timeline 面板渲染片段/轨道/关键帧；Problems 合并场景诊断与运行日志；DemoHost 增加演示片段；视口同 DOM 评估结论：M10 保留 iframe | **已完成**（2026-12-21） |
| **M10-D** | 默认启动切到工作台、`--workbench-save-smoke` 保存/撤销/重做全链路；2026-12-22 收尾切片：快照中心（list/create/restore）、命令审计、Timeline 关键帧/片段范围编辑、`scene.reload`、Playwright E2E、场景数据迁到场景目录 `.gloaming/`；2026-12-29~2027-01-02 最终收尾：双后端 Drift、原生草稿窗口、视口状态桥接持久化、旧 WPF 壳与 legacy 参数/冒烟移除 | **已完成** |
| **M10-E** | 验收报告 `M10-Acceptance-Report-v0.1.md`（含阶段报告、2026-12-22 收尾附录与 2027-01-02 最终收尾证据） | **已产出（最终验收）** |

### M10-D 收尾切片（2026-12-22，分支 `feat/m10-d-closeout`）

- 桥接新增 `snapshot.list` / `snapshot.create` / `snapshot.restore`、`audit.list`、`scene.reload`；Desktop 宿主接入 `SnapshotStore` / `CommandLog`，快照、Designer 快照与命令日志统一落在场景目录 `.gloaming/`（工作空间内，已 gitignore）。
- 工作台底部新增“快照”“命令审计”页签：快照列表/创建/恢复、命令审计列表（最新在前、刷新）；DemoHost 同步实现。
- Timeline 新增关键帧选中编辑（`moveAnimationKeyframe`）与片段范围裁剪（`setAnimationClipRange`），命令工厂 / 快照刷新 / 撤销重做贯通。
- 菜单栏与命令面板：修正误导性的“重新加载快照”为“重新加载场景模型”（`scene.reload`），构建占位项改为如实说明 watch 自动构建；新增创建快照 / 快照中心 / 命令审计入口。
- 新增 `playwright.workbench.config.ts` + `tests/e2e/workbench.spec.ts`（5 用例：撤销/重做/保存、快捷键清单、时间线编辑、快照/审计、菜单命令），CI 步骤 `Workbench interaction checklist E2E (M10-D)`。
- 旧 `--editor-smoke` / `--timeline-smoke` 在 legacy 模式回归 PASS；`--workbench-save-smoke` 真机 WebView2 回归 `saveVerified=True`。

### M10-D 最终收尾切片（2026-12-29 ~ 2027-01-02）

- **视口帧捕获与双后端 Drift**：viewer embed 模式新增 `capture-frame` 宿主命令（`requestId` + 可选 16..4096 尺寸，PNG data URL 回传）；工作台 store 新增 `captureViewerFrame`，桥接新增 `drift.check` capability 与 `WorkbenchDriftRequest`/`WorkbenchDriftResultDto`，Desktop `WorkbenchDriftRunner` 复用 `DriftAnalyzer` 与 `NativePreviewCapture` 输出 `artifacts/m10/drift` 报告与双端 PNG；工作台工具栏/场景菜单/命令面板接入入口与结果 chip。
- **原生草稿入口**：桥接新增 `native.draft` capability 与 `native.open` 请求，Desktop 新增独立非模态 `NativeDraftWindow`（复用 `NativeViewportHost`），模型构建成功后自动刷新已打开窗口；工具栏/场景菜单/命令面板接入“原生草稿”。
- **视口状态持久化迁入工作台**：桥接新增 `viewport.state` capability 与 `viewport.state.load`/`viewport.state.save`；Desktop `WorkbenchViewportStateStore` 原子读写 `.gloaming/viewport/<stem>.bookmarks.json`（UTF-8 无 BOM，拒绝非对象/坏 JSON）；工作台在 `viewer-ready` 后加载状态，对 `viewport-state` 串行合并保存，损坏状态不阻塞且不覆盖已存有效状态。
- **旧壳与 legacy 入口清理**：移除旧 WPF 壳窗口/命令/模板/时间轴代码、旧 `ViewportStateStore` 与 `--legacy-shell`/`--editor-smoke`/`--timeline-smoke` 等 legacy 冒烟入口；`DesktopOptions` 仅保留工作台宿主相关参数（未知参数报错），CI 仅保留工作台 `--workbench-save-smoke` 真机步骤。
- **交互 E2E 补齐**：工作台 Playwright 增至 8 用例（撤销/重做/保存、快捷键、时间线编辑、快照/审计、画幅、菜单命令、显式碰撞形状、图形化物理约束）；viewer E2E 新增嵌入视口 gizmo 实际拖拽与运行态右键环视用例（与既有 Christmas 右键环视用例共同覆盖），并验证 `transform-commit` 回传。
- **测试与门禁**：`GloamingLegend.Editor.Tests` 65/65、`GloamingLegend.Desktop.Tests` 25/25、工作台 Vitest 100/100、工作台 Playwright 8/8、许可证清单 115/115；runtime/viewer 与 Desktop 构建通过。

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
- Desktop `MainWindow` 在 Workbench 模式下隐藏旧 WPF 壳（历史描述；旧壳已在 M10-D 最终收尾移除），整窗托管 `Workbench` WebView2：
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

**做（M10-C / M10-D 本轮）**：

- 快照新增 `animations`（clip / track / keyframe 只读投影）与 `problems`
  （`SceneValidator.Validate(document)` 诊断列表）；桥接 `ComputeDocumentJson`
  容忍非法文档（校验异常返回 null → 视为脏）并照常返回 `problems`。
- Timeline 面板：渲染片段名/时长/轨数/关键帧数、每条轨道（`nodeId · property`）与
  按时间比例定位的关键帧标记；无片段时显示空态。Problems 面板：合并场景诊断
  （code/severity/path/message）与运行期 warn/error 日志；页签徽标同步计数。
- DemoHost 增加 `lamp-pulse` 演示片段（lamp · translation，3 个关键帧）。
- （历史机制，当前已移除）Desktop 默认启动进入工作台模式；当时 `--legacy-shell` 或任一旧 smoke 参数（`--smoke`/`--editor-smoke`/`--native-host-smoke`/`--drift-smoke`/`--timeline-smoke`）回到 WPF 旧壳。最终收尾后上述参数均已删除，传入任一会作为未知参数报错。
- 新增 `--workbench-save-smoke`：在临时场景副本上走
  Details 改名 → 断言脏 → 点保存（`DesignerWriter.Write` 写回 designer 文件并清脏）
  → 断言文件含新名称 → 撤销（恢复原名且再次变脏）→ 重做（回到已保存状态且干净）。
- 修复工作台冒烟定时器 250ms 重入（`_workbenchSmokeBusy` 互斥），避免并发 ticks
  重复执行保存/撤销步骤。
- 视口同 DOM 评估：保留 iframe 承载 `interior-viewer?embed=1`（跨虚拟主机同源策略
  清晰、现有 viewer 不改动）；同 DOM 合并推迟到 M11 视口升级时再评估，理由记入验收报告。

**当时不做（后续已由 M10-D 与最终收尾完成）**：

- 不把快照中心 / 审计 / Drift / NativeHost / Timeline 编辑迁入工作台 UI（已由 M10-D 与最终收尾完成）；
  不删除旧 WPF 壳代码（保留为 `--legacy-shell` 与旧冒烟兼容路径）（旧壳与 legacy 入口已在最终收尾移除）。
- 不新增 Playwright 交互清单 E2E（右键环视 / 拖拽 gizmo 由 runtime+viewer 单测与
  M9-D E2E 覆盖；工作台内交互由 Vitest App 集成测试 + WebView2 真机冒烟覆盖）（工作台
  Playwright 8 用例与 viewer 嵌入视口 gizmo/右键环视 E2E 已由 M10-D 与最终收尾补齐）。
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
- 旧 `--editor-smoke` 回归（历史证据；旧壳与旧 smoke 已在最终收尾移除）：`PASS editor ready opaque=1 editorReadyMs=2485 backend="webgpu" fallback=""`。
- 工作台 Vitest 72/72（新增宿主事件 `scene.loaded`、无场景连接态、重载视口测试）；
  Desktop xUnit 13/13。
- 未在冒烟中触发 `scene.save`（避免改写仓库样例的 Designer 文件）；保存回调经代码接线，
  留待 M10-D 用临时场景副本的保存冒烟覆盖。

## 6. 停止条件

- 协议/快照字段与 ADR-052 不一致、错误码漂移 → 停止并修订 ADR。
- 任何既有测试回归（.NET 或 Node）→ 停止修复后再提交。
- 桥接命令绕过 `EditorCommandBus`（丢失撤销/重做）→ 停止。
- 声称保存成功但宿主未注入保存回调 → 禁止。
