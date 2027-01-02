# ADR-048：视口增强（书签 / 测量 / 剖切）

- 状态：已接受
- 日期：2026-12-16
- 对应功能：F26（M9-D）
- 契约：[M9-D 视口增强契约](../milestones/M9-D-Viewport-Contract-v0.1.md)

## 背景

Desktop 的 WebView2 保真视口只支持 OrbitControls 与选择；编辑期缺少相机书签、尺寸测量与剖切。
场景 Schema v1 没有视图状态字段，若写入 canonical JSON 会破坏 M9-B 的迁移与哈希基线。

## 决策

1. **分层**：runtime 新增 `ViewportController`（书签应用、测量拾取、裁剪平面）；
   viewer 在 `?tools=1` 时渲染工具栏与快捷键；Desktop 负责 sidecar 持久化与命令面板入口。
2. **书签**：9 槽位 `{slot, position[3], target[3], fov}`；`Ctrl+Alt+1..9` 保存、`Alt+1..9` 调用；
   切换从按键到下一帧 < 300ms。
3. **持久化**：sidecar `.gloaming/viewport/<sceneStem>.bookmarks.json`（gitignore）；
   书签与剖切写入同一文件，测量不持久化；不触碰场景 JSON / GLB / canonical 输出。
4. **测量**：两次表面拾取（Raycaster）返回距离与 ΔX/ΔY/ΔZ；纯函数 `measureDistance`；
   已知 1m 边误差 < 1%；仅视图态，Esc 退出。
5. **剖切**：单平面 X/Y/Z、offset `[-10,10]m`、可翻转；`renderer.localClippingEnabled` +
   材质 `clippingPlanes`；WebGL2 与 WebGPU 均须工作，失败显式报错。
6. **基线保护**：`?tools=1` 才渲染工具栏与快捷键；默认页面与 M9-A 7 组基线 diff 0%。
7. **测试**：runtime 单测 20 例（测量/书签校验/裁剪状态机/书签切换耗时）；
   Playwright `viewport.spec.ts` 5 例（工具栏开关、书签、测量、剖切、Desktop 桥）。

## 后果

- 新增 `packages/runtime/src/viewport.ts`、`apps/interior-viewer/src/ViewportTools.tsx`、
  `apps/GloamingLegend.Desktop/WorkbenchViewportStateStore.cs`（M10-D 最终收尾后取代原
  `ViewportStateStore.cs`，经工作台桥接 `viewport.state.load/save` 持久化）、
  `tests/runtime/viewport.test.ts`、`tests/e2e/viewport.spec.ts`；SPDX 扩到 **78** 文件。
- Desktop 正常加载改为 `index.html?tools=1`；漂移检测仍用 `?drift=1`，基线不受影响。
  M10-D 最终收尾后旧 WPF 壳移除，工作台内嵌视口（`embed=1`）复用同一 sidecar 状态。
- 书签槽位与剖切状态可跨会话恢复；损坏 sidecar 被忽略，不阻塞场景打开。
- 局限：仅单平面、仅 Desktop WebView2 视口；NativePreview、移动端与远程会话不支持。

## 备选方案

- **写入 scene JSON**：需要 schema v2 与迁移，且会改变内容哈希与 MCP 输出，否决。
- **localStorage**：换机器/换工作区丢失，无法被 Desktop 备份，否决。
- **WPF 原生覆盖层绘制测量**：WebView2 内已可 Raycaster 拾取，双套坐标转换成本高，否决。
- **多平面/盒式剖切**：超出 F26 与 72h 预算，留后续。