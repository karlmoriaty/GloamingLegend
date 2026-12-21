# M10 编辑器工作台 v2 阶段验收报告 v0.1（M10-A / M10-B / M10-C 完成，M10-D 收尾中）

- 日期：2026-12-21
- 分支：`feat/m10-editor-workbench`
- 契约：[M10-Workbench-Contract-v0.1](M10-Workbench-Contract-v0.1.md)
- ADR：[ADR-051](../adr/ADR-051-Overhaul-Plan-Decisions.md)（D22）、[ADR-052](../adr/ADR-052-Workbench-Bridge-Protocol.md)（消息桥协议）
- 提交：`8bbc736`（M10-A）、`c814482`（M10-B）、本轮 M10-C/D 提交见分支 HEAD

## 1. 结论

M10 的核心工程目标——**Vue 3 + TS + Vite 工作台、WebView2 宿主消息桥、真实命令总线 /
SceneDocument / Designer 写回接线、内嵌保真视口、默认启动切换**——已落地并经真机
WebView2 冒烟验证。**M10 出口尚未 100% 达成**：旧 WPF 壳的功能级迁移（快照中心 /
审计 / Drift / NativeHost / Timeline 编辑迁入工作台 UI、旧壳代码移除）与交互清单的
正式签收留待 M10-D 收尾，本报告如实列明完成项、证据与剩余项。

## 2. 交付物

| 切片 | 交付 | 状态 |
| --- | --- | --- |
| M10-A | `apps/editor-workbench/`（Vue 3.5 + TS 5.9 + Vite 8）：菜单栏、主工具栏、World Outliner、Place Actors、视口宿主、Details/World Settings、底部五页签、状态栏、Ctrl+K 命令面板、全套快捷键；桥接协议 v1、`WorkbenchClient`、`DemoHost`；C# `WorkbenchBridge` / `WorkbenchCommandFactory`；`EditorCommandBus` 校验失败回滚 | 完成 |
| M10-B | Desktop `--workbench` / `--workbench-smoke` / `--workbench-dir`；双虚拟主机映射（`workbench.gloaming.local` / `workbench-viewer.gloaming.local`）；真实 `SceneDocumentStore` / `EditorCommandBus` 接线；`scene.save` → `DesignerWriter.Write`；`scene.loaded` 事件与视口重载；csproj 复制工作台 dist；CI workbench 构建与冒烟步骤 | 完成 |
| M10-C | 快照 `animations` / `problems`；Timeline 面板真实片段/轨道/关键帧渲染；Problems 合并场景诊断与运行日志；DemoHost 演示片段；视口保留 iframe 的评估结论 | 完成 |
| M10-D | 默认启动切工作台、`--legacy-shell` 保留旧壳；`--workbench-save-smoke` 验证 保存→撤销→重做；旧 `--editor-smoke` / `--timeline-smoke` 在 legacy 模式回归 | 部分完成（见 §4） |
| M10-E | 本阶段验收报告 | 已产出 |

## 3. 验收证据（2026-12-21 实测）

| 检查 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 成功，0 警告 0 错误 |
| `dotnet test GloamingLegend.slnx -c Release` | 13 个程序集、全部通过（Editor 40、Desktop 14、SceneModel 252、CLI 54、CSharpScene 29、Watch 26、Gltf 25、Budget 27、Blender 15、Safety 7、Assets 6、Designer 6、NativePreview 4） |
| 工作台 `vue-tsc --noEmit` | 通过 |
| 工作台 `vitest run` | 5 文件 72/72（协议 11 / 快捷键 23 / DemoHost 14 / Store 12 / App 集成 12） |
| 工作台 `vite build` | 成功（dist 产出，Desktop 构建时复制到输出 `workbench/`） |
| 根 `vitest run` | 7 文件 65/65 |
| `node tools/validate-license-headers.mjs` | 110/110 |
| `node tools/check-docs.mjs` | 通过（含本报告与新增链接） |
| `--workbench-smoke`（样例场景，不保存） | `PASS workbench ready nodes=10 selected=room editorReadyMs=4870 backend="WebGPU"` |
| `--workbench-save-smoke`（临时场景副本） | `PASS workbench ready nodes=10 selected=room editorReadyMs=6982 saveVerified=True backend="WebGPU"` |
| 旧 `--editor-smoke`（legacy 模式） | `PASS editor ready opaque=1 editorReadyMs=2442 backend="webgpu" fallback=""` |
| 旧 `--timeline-smoke`（legacy 模式） | `PASS timeline tracks=4 p50Ms=47 fps=106.4 samples=29,47,62 backend="webgpu" fallback=""` |
| 样例场景未被冒烟改动 | `git status samples/` 仅剩原有未跟踪 `samples/KyotoLane/`（本次未触碰） |

`--workbench-save-smoke` 验证链路：真实 WebView2 中加载 Vue 工作台 → 桥接连接
`gloaming-workbench-bridge` → 内嵌 interior-viewer 报告 WebGPU → 大纲点选首个可编辑
节点（`room`）→ Details 输入框改名 `room-smoke` → 断言文档已改且 `dirty=true` →
点击工具栏保存 → `DesignerWriter.Write` 写回临时副本 designer 文件（文件内容含
`room-smoke`）且 `dirty=false` → 撤销（恢复原名且 `dirty=true`）→ 重做（回到已保存
状态且 `dirty=false`）。

## 4. 与 M10 出口对照

| 出口条件 | 状态 | 说明 |
| --- | --- | --- |
| 编辑器冒烟 PASS | 达成 | `--workbench-smoke` 与 `--workbench-save-smoke` 均 PASS；旧 `--editor-smoke` 在 legacy 模式仍 PASS |
| 原 M3–M5 编辑器测试迁移后全绿 | 部分达成 | 共享核心层的 Editor 40 个测试即新层测试并全绿；Desktop 旧 M3–M5 冒烟（editor / timeline）在 legacy 模式全绿，但快照中心、审计、Drift、NativeHost、Timeline 编辑尚未迁入工作台 UI |
| 禁用入口清零 | 部分达成 | 默认启动已为工作台，旧 WPF 壳（含其禁用 rail 按钮）仅在 `--legacy-shell`/旧 smoke 下出现且默认隐藏；旧壳代码与入口尚未删除 |
| 右键 / 拖拽 / 快捷键清单 100% 通过 | 部分达成 | 快捷键映射 23 个单测 + App 集成测试覆盖 Q/W/E/R、F、Ctrl+K/Z/Y/S/D、Delete、Alt+P、Esc、Ctrl+Space；右键环视 / gizmo 拖拽由 runtime/viewer（M9-D 单测 + E2E）承载，**工作台层的 Playwright 交互清单尚未新建** |
| 视口同 DOM（D22 终态） | 延后 | 评估结论：M10 保留 iframe 承载 `interior-viewer?embed=1`（跨虚拟主机、现有 viewer 零改动、冒烟已证 WebGPU 可用）；同 DOM 合并与 M11 后处理/AgX 视口升级一并评估 |

## 5. 剩余工作（M10-D 收尾清单）

1. 旧 WPF 壳功能迁入工作台（或经桥接暴露）：快照中心（list/create/restore）、审计 /
   命令日志、双后端 Drift 检测入口、原生 Draft 视口切换、Timeline 关键帧编辑、
   构建/截图入口（CLI 调用）。
2. 迁移完成后删除旧 WPF 壳与 `--legacy-shell`、`--editor-smoke`/`--timeline-smoke`
   等 legacy 冒烟路径，CI 仅保留工作台冒烟。
3. 新建工作台 Playwright 交互清单 E2E（右键环视、gizmo 拖拽、快捷键清单逐条断言），
   作为“交互清单 100% 通过”的正式证据。
4. 视口同 DOM 评估落地（与 M11 视口升级合并考虑）。
5. 更新 M10 契约状态为“完成”并发布 M10 最终验收报告。

## 6. 偏差与修复记录

- 工作台 `connect()` 原先在场景未编译完成时把快照 `GLW1005` 当作连接失败并清空
  `connected`；M10-B 改为保持已连接、记录 warn，由 `scene.loaded` 事件恢复。
- 工作台冒烟由 250ms 定时器驱动，保存步骤中的 `Task.Delay` 导致检查函数重入、
  并发点到保存；M10-D 增加 `_workbenchSmokeBusy` 互斥守卫修复。
- `EditorCommandBus.Execute` 在校验失败时原先不会回滚已执行命令；M10-A 已修复并
  由 `SetCameraProperty(kind)` 非法中间态测试覆盖。
- `WorkbenchBridge.ComputeDocumentJson` 未捕获 `SceneValidationException`；M10-C
  修复后非法文档仍可返回快照与 `problems`。

## 7. 附录：2026-12-22 收尾切片（分支 `feat/m10-d-closeout`）

在阶段验收之后交付的 M10-D 切片（提交 `7ee3960`、`e80bb33`、`0e8c442`、`a12ead0`）：

| 切片 | 交付 | 验证 |
| --- | --- | --- |
| 快照中心 + 命令审计 | 桥接 `snapshot.list` / `snapshot.create` / `snapshot.restore` / `audit.list`；Desktop 回调 `SnapshotStore` / `CommandLog`；工作台“快照”“命令审计”页签（创建/恢复/刷新）；DemoHost 对等实现；场景数据（快照、Designer 快照、命令日志）迁到场景目录 `.gloaming/` | Editor 42→45/45、工作台 Vitest 80/80、`--workbench-save-smoke` 真机 PASS |
| Timeline 编辑 | `moveAnimationKeyframe` / `setAnimationClipRange` 命令接入桥接；面板支持选中关键帧改时间、片段范围裁剪与撤销重做 | Editor 43/43、工作台单测 + Playwright 用例通过 |
| 交互清单 E2E | `playwright.workbench.config.ts`（vite preview 4174）+ `tests/e2e/workbench.spec.ts` 5 用例（改名/撤销/重做/保存；Q/W/E/R、F、Ctrl+K、Ctrl+Space、Alt+P/Esc、Ctrl+D、Delete 快捷键；时间线编辑；快照创建/恢复 + 审计；菜单命令），CI 接入 | 本地 5/5 通过（5.1s） |
| `scene.reload` 与菜单诚实化 | 桥接 `scene.reload`（Desktop 重读已构建模型，DemoHost 返回快照）；工作台 `reloadScene`；菜单/命令面板“重新加载场景模型”，构建项改为 watch 自动构建说明 | Editor 44/44、工作台单测通过 |

**M10 出口更新对照**：编辑器冒烟 PASS（继续满足）；快捷键清单由 23 个映射单测 + App 集成测试 + Playwright 5 用例共同覆盖（满足）；右键环视 / gizmo 拖拽仍由 runtime/viewer 单测与 E2E 承载，不在工作台演示宿主 E2E 内。**仍未完成**：Native Draft 视口与双后端 Drift 入口迁入工作台；旧 WPF 壳代码、`--legacy-shell` 与旧 smoke 路径未移除（“禁用入口清零”仅通过默认隐藏达成，未通过删除达成）。
