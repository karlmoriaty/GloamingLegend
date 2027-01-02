# ADR-052：M10 工作台消息桥协议（workbench bridge v1）

- 状态：已接受
- 日期：2026-12-21
- 更新：2027-01-02（M10-D 最终收尾）
- 对应功能：M10 编辑器工作台 v2（切片 M10-A）
- 契约：[M10 工作台契约 v0.1](../milestones/M10-Workbench-Contract-v0.1.md)
- 上游：[引擎改造方案 v0.1](../GloamingLegend-Overhaul-Plan-v0.1.md) §4.1、[ADR-051](ADR-051-Overhaul-Plan-Decisions.md) D22

## 背景

D22 拍板后，编辑器工作台改为 WebView2 内托管的 Vue 3 + TS + Vite 应用
（`apps/editor-workbench/`），WPF 宿主收缩为薄宿主 + 消息桥接。工作台 UI 与
C# 侧的命令总线、SceneDocument、快照、Designer 写回之间需要一条稳定、可测试、
可版本化的消息协议；同时 three.js 视口要能从工作台内嵌并双向通信。

## 决策

1. **传输**：工作台 → 宿主走 WebView2 `chrome.webview.postMessage`，宿主 →
   工作台走 `PostWebMessageAsJson` 的 message 事件；每条消息是 UTF-8 JSON 对象。
   未检测到 WebView2（独立预览 / 单测）时回退到内置 `DemoHost`（同协议的演示宿主）。
2. **请求/响应模型**：请求 `{ id, type, ...payload }`，响应
   `{ id, ok, result?, error?: { code, message } }`；`id` 由工作台递增分配，
   宿主原样回传，工作台按 `id` 关联并忽略无关/畸形消息；默认 15s 超时。
3. **协议版本**：`workbench.hello` 携带 `protocolVersion = 1`；不一致返回
   `GLW1006`，不产生副作用。`capabilities` 当前列出 `scene.authoring` / `selection` /
   `inspector` / `undo-redo` / `snapshot` / `snapshot.center` / `audit` / `drift.check` /
   `native.draft` / `viewport.state`。
4. **请求集合（v1）**：`workbench.hello`、`scene.snapshot`、`scene.select`、
   `command.execute`、`edit.undo`、`edit.redo`、`scene.save`、`scene.reload`、
   `snapshot.list`、`snapshot.create`、`snapshot.restore`、`audit.list`、`drift.check`、
   `native.open`、`viewport.state.load`、`viewport.state.save`。
5. **命令集合**：沿用 `EditorCommandBus` 的 10 个不可变命令（renameNode、
   setNodeTransform、setMaterialProperty、setLightProperty、setCameraProperty、
   setEnvironment、applyLightingPreset、addNode、deleteNode、duplicateNode），
   全部经总线执行，因此天然支持 100 步撤销/重做与审计事件。
6. **状态投影**：所有场景类请求都返回完整 `WorkbenchSnapshot`（scene / tree /
   materials / world / selection / history），由宿主从 `SceneDocument` 投影生成；
   工作台不持有独立文档，避免双写。
7. **错误码**：`GLW1001` 请求非法、`GLW1002` 未知请求、`GLW1003` 未知命令、
   `GLW1004` 参数非法、`GLW1005` 无场景、`GLW1006` 协议不匹配、
   `GLW2001` 命令/校验/保存失败、`GLW2002` 节点不存在、`GLW7001` 宿主未接入保存。
8. **脏状态与保存**：以 canonical JSON 文本对比判断 `history.dirty`；
   `scene.save` 必须由宿主注入保存回调（Desktop 后续接 Designer 写回 / 快照），
   未注入时返回 `GLW7001`，不谎报已保存。
9. **命令事务性**：`EditorCommandBus.Execute` 在命令执行后校验失败时回滚该命令，
   防止文档停留在非法中间状态（本次修复，覆盖相机 kind 切换等场景）。
10. **视口通道**：工作台以内嵌 iframe（`embed=1`）承载现有 interior-viewer；
    工作台 → 视口消息 `{ source: "gloaming-workbench", command, ... }`，
    视口 → 工作台消息 `{ source: "gloaming-viewer", type, ... }`（沿用 M10 开工前
    已有实现）；`transform-commit` 经桥接转发为 `setNodeTransform` 命令。
11. **宿主事件推送（M10-B）**：宿主可发送无 `id` 的单向消息
    `{ type: "event", event: "scene.loaded" }`；工作台收到后刷新快照并重载视口 iframe。
    首次快照在场景尚未构建完成时返回 `GLW1005` 属正常竞态：工作台保持“已连接”，
    仅记录 warn，待 `scene.loaded` 后自动恢复。
12. **宿主接入（M10-B）**：Desktop `--workbench` 模式以两个虚拟主机映射加载工作台
    （`workbench.gloaming.local`）与内嵌视口（`workbench-viewer.gloaming.local`），
    保存回调复用 `DesignerWriter.Write`；`LoadModel` 成功后 `MarkSaved()` 并推送
    `scene.loaded`。
13. **快照扩展（M10-C）**：快照新增 `animations`（clip / track / keyframe 只读投影）
    与 `problems`（`SceneValidator` 诊断）；工作台 Timeline 与 Problems 面板消费这些
    字段，不新增写命令。Desktop 默认启动切到工作台（M10-D）。旧 WPF 壳、
    `--legacy-shell` 及旧 smoke 参数（`--smoke`/`--editor-smoke`/`--native-host-smoke`/
    `--drift-smoke`/`--timeline-smoke`）已在最终收尾移除，`DesktopOptions` 对未知参数抛
    `ArgumentException("Unknown option '...'.")`（见决策 24）。
14. **物理扩展（M13-C，向后兼容 v1）**：快照新增 `physics`（`enabled` / `gravity` /
    `fixedDeltaSeconds` / `jointCount` / `hasCollisionMatrix` / `hasSolver`，未声明
    `physics` 时 `enabled:false` 并返回默认值），选择新增可空 `physicsBody`；
    `command.execute` 新增 `setPhysics`（可选 `enabled` / `gravity` /
    `fixedDeltaSeconds`，启停保留既有 solver / collisionMatrix / joints）与
    `setPhysicsBody`（可选 `enabled` / `motion` / `friction` / `restitution` /
    `linearDamping` / `angularDamping` / `collisionLayer` / `trigger`，按字段合并），
    均经 `EditorCommandBus` 执行并可撤销/重做，校验失败自动回滚；参数形状错误
    `GLW1004`，范围/节点缺失 `GLW2001`。`protocolVersion` 保持 1，旧客户端忽略新增
    字段不受影响。
15. **物理求解器扩展（M13-C 追加，向后兼容 v1）**：快照 `physics` 新增可空 `solver`
    （velocitySteps / positionSteps / baumgarte / speculativeContactDistance /
    penetrationSlop / minVelocityForRestitution / timeBeforeSleep /
    pointVelocitySleepThreshold）；`command.execute` 新增 `setPhysicsSolver`
    （可选 `enabled` + 8 字段按字段合并，需先启用世界物理，否则 `GLW2001`；
    启停/参数越界校验失败自动回滚，可撤销/重做），Details World 物理区在启用
    物理后提供求解器开关与 8 项参数编辑；DemoHost 同语义镜像。
    `protocolVersion` 保持 1，旧客户端忽略新增字段不受影响。
16. **物理碰撞矩阵扩展（M13-C 追加，向后兼容 v1）**：快照 `physics` 新增可空
    `collisionMatrix`（32 个无符号 32 位整数掩码，未配置时为 `null`）；`command.execute`
    新增 `setPhysicsCollisionMatrix`（可选 `enabled` 与长度 32 的整数数组 `matrix`，
    启用但省略 `matrix` 时默认全 `4294967295` 全层碰撞，需先启用世界物理，否则
    `GLW2001`；形状/长度错误 `GLW1004`，范围越界与不对称经场景校验回滚 `GLW2001`，
    可撤销/重做），Details World 物理区在启用物理后提供碰撞矩阵开关与 32 层掩码输入
    （修改某层时自动同步对称位）；DemoHost 同语义镜像。`protocolVersion` 保持 1。
17. **物理约束编辑扩展（M13-C 追加，向后兼容 v1）**：快照 `physics` 新增
    `joints`（完整关节 DTO 数组：`id` / `kind` / `bodyA` / `bodyB` / `pointA` /
    `pointB` / `axis` / `min` / `max` / `springFrequency` / `springDamping` /
    `axisX` / `axisY` / `axisX2` / `axisY2` / `linearLimits` / `angularLimits`，
    `kind` 取 distance/point/hinge/slider/sixdof，`linearLimits`/`angularLimits`
    为 `{mode, min, max}` 三元数组，未启用物理时为空数组）；`command.execute`
    新增 `setPhysicsJoints`（`joints` 数组整体替换，需先启用世界物理，否则
    `GLW2001`；形状/类型错误 `GLW1004`；引用缺失节点、关节 ID 非法/重复、轴与
    限位等场景语义校验失败经 `EditorCommandBus` 回滚 `GLW2001`，可撤销/重做），
    Details World 物理区在启用物理后提供约束编辑与应用按钮（见决策 18）；DemoHost
    同语义镜像（含关节语义校验消息）。`protocolVersion` 保持 1。
18. **物理约束图形化表单（M13-C 追加，向后兼容 v1）**：协议 DTO 与 `setPhysicsJoints`
    命令不变；Details World 物理区用结构化卡片表单替代 JSON 文本编辑：按
    distance/point/hinge/slider/sixdof 模板添加、删除并编辑约束卡片，刚体 A/B 从
    场景节点树下拉选择，覆盖锚点、轴、min/max、限位弹簧、6DOF 两端参考轴与线性/角
    限位模式（fixed/free/limited）；应用时 trim 字段并组装完整 DTO，本地非有限数字
    提示“非法数字”，语义错误仍由宿主校验回滚并提示；未应用草稿在快照刷新时保留，
    重置按钮恢复为快照约束。`protocolVersion` 保持 1。

19. **显式碰撞形状编辑（M13-C 追加，向后兼容 v1）**：`selection.physicsBody` 新增可选
    `shape`（box/sphere/plane/convex/trimesh）与 `params`/`points`/`vertices`/`indices`；
    `setPhysicsBody` 新增上述可选字段：`shape:null` 清除显式形状与载荷，声明 `shape` 时
    切换形状并清空旧载荷后再按字段写入数组（类型错误 `GLW1004`），省略 `shape` 的标量
    编辑保留既有载荷；形状语义与载荷匹配（box 3 正半长、sphere 1 正半径、plane 空 params +
    static + 非 trigger、convex 4..256 有限点、trimesh 顶点 ≥3 + 索引正整数倍 3/范围内/
    每三角形互异 + 仅 static）由场景校验回滚报 `GLW2001`。Details 物理体区提供形状下拉、
    载荷输入与应用按钮（`physics-body-shape`、`physics-body-shape-params`/`points`/`vertices`/
    `indices`、`physics-body-shape-apply`、`physics-body-shape-error`），本地数字解析失败提示
    并保持场景不变；DemoHost 同语义镜像。`protocolVersion` 保持 1。

20. **快照中心、审计与重载（M10-D，向后兼容 v1）**：新增 `snapshot.list`/
    `snapshot.create`/`snapshot.restore`（桌面写入场景快照目录并恢复文档）、
    `audit.list`（返回命令审计事件）与 `scene.reload`（重读磁盘场景并刷新快照）。
    capabilities 增补 `snapshot.center` 与 `audit`；Desktop 侧保存/快照回调复用
    Designer 写回与快照目录。`protocolVersion` 保持 1。

21. **双后端 Drift 检测（M10-D，向后兼容 v1）**：新增 `drift.check` capability 与
    `drift.check` 请求：`faithfulPngBase64`（非空、有效 PNG 签名）、`width`/`height`
    （16..4096 整数）、可选 `thresholdPercent`（默认 5.0，0..100 有限）；宿主经
    `WorkbenchDriftRunner` 调用 `NativePreviewCapture.Capture` 渲染原生帧并与保真帧
    对比，输出 `WorkbenchDriftResultDto`（Width/Height/MeanDiffPercent/
    ChangedPixelRatio/ThresholdPercent/Warning/Error/FaithfulPng/NativePng/ReportPath），
    报告与双端 PNG 写入 `artifacts/m10/drift/`。工作台先经 `capture-viewer-frame` 捕获
    保真帧再请求宿主，演示宿主同语义镜像。`protocolVersion` 保持 1。

22. **原生草稿入口（M10-D，向后兼容 v1）**：新增 `native.draft` capability 与
    `native.open` 请求（无回调或缺少已构建模型返回稳定错误）；Desktop 打开非模态
    `NativeDraftWindow` 复用 `NativeViewportHost`，构建成功后自动刷新，返回
    `WorkbenchNativeDraftDto(bool Opened)`。`protocolVersion` 保持 1。

23. **视口状态持久化（M10-D，向后兼容 v1）**：新增 `viewport.state` capability 与
    `viewport.state.load`/`viewport.state.save`：`load` 无回调返回 `GLW7002`，空串/坏
    JSON/非对象返回 `{state:null}`；`save` 要求对象字段 `state`（否则 `GLW1004`），
    回调返回 false 时报 `GLW2001`，成功 `{saved:true}`。Desktop 以
    `WorkbenchViewportStateStore` 原子读写 `.gloaming/viewport/<stem>.bookmarks.json`
    （UTF-8 无 BOM）；工作台在视口就绪后 hydrate 并串行保存变更。`protocolVersion` 保持 1。

24. **最终单工作台宿主与 CI（M10-D 最终收尾）**：Desktop 移除旧 WPF 壳与
    `--legacy-shell`/旧 smoke 参数，`DesktopOptions` 仅保留 `--scene`/`--cli`/`--output`/
    `--model-output`/`--viewer`/`--workbench`/`--workbench-smoke`/`--workbench-save-smoke`/
    `--workbench-dir`/`--smoke-log`，未知参数抛 `ArgumentException("Unknown option '...'.")`
    并由 `DesktopOptionsTests` 覆盖；CI 桌面冒烟仅运行工作台冒烟与保存冒烟。嵌入视口
    仍以 iframe（`embed=1`）承载，已具备 gizmo 拖拽与 PIE 右键环视的 E2E 覆盖；同 DOM
    视口在 M11 再评估。

## 后果

- 工作台与宿主解耦：前端可在浏览器中用演示宿主独立开发/测试（100 个 Vitest），
  C# 侧可用 xUnit 直接驱动 `WorkbenchBridge`（Editor 65 个测试），无需 WPF / WebView2。
- Desktop 宿主为单一工作台路径（M10-D 最终收尾）：旧 WPF 壳与 legacy smoke 入口已移除，
  CI 仅运行 `--workbench-smoke`/`--workbench-save-smoke`。
- 协议新增请求/命令需递增 `protocolVersion` 或向后兼容扩展，并在本 ADR 登记。
- 已知边界：视口仍以 iframe 承载（与 D22「同处一个 DOM」的终态尚有差距，M10-C
  评估后保留，M11 再评估直接并入工作台）；Designer opaque 节点仅按 `node.Opaque` 投影，
  DesignerFileInspector 的局部只读在 M10-B 接入。

## 备选方案

- **直接 ExecuteScript 传递命令字符串**：可快速接线，但无请求关联、无版本与错误码，
  难以做契约测试和独立前端开发；否决。
- **在前端复刻一份 SceneDocument 状态**：减少往返但引入双写与漂移；否决。
- **REST / 本地 HTTP 服务**：多开端口与鉴权面，WebView2 原生消息已足够；否决。
