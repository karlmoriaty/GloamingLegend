# M9-D 视口增强验收报告 v0.1

- 状态：**已实现，待作者验收**
- 分支：`m9-d-viewport`
- 契约：[M9-D 视口增强契约](M9-D-Viewport-Contract-v0.1.md)
- ADR：[ADR-048](../adr/ADR-048-Viewport-Tools.md)

## 1. 交付物

| 文件 | 说明 |
| --- | --- |
| `packages/runtime/src/viewport.ts` | `ViewportController`：书签应用、测量拾取、单平面剖切、纯函数校验 |
| `packages/runtime/src/index.ts` | Experience 暴露 `viewport`，新增 `onMeasure` 回调 |
| `apps/interior-viewer/src/ViewportTools.tsx` | `?tools=1` 下的书签/测量/剖切工具栏与快捷键 |
| `apps/interior-viewer/src/App.tsx` | 视口状态、sidecar 桥、快捷键与 `__gloamingViewport` |
| `apps/GloamingLegend.Desktop/WorkbenchViewportStateStore.cs` | `.gloaming/viewport/<stem>.bookmarks.json` 原子读写（M10-D 最终收尾后由 `WorkbenchViewportStateStore` 取代原 `ViewportStateStore`，经工作台桥接 `viewport.state.load/save` 服务，见 M10 报告 §8） |
| `apps/GloamingLegend.Desktop/MainWindow.xaml.cs` | 正常视口 `?tools=1`、状态加载/保存、命令面板三项（历史；旧 WPF 壳与命令面板已在 M10-D 最终收尾移除，当前为工作台薄宿主） |
| `tests/runtime/viewport.test.ts` | 20 例：测量、书签校验、裁剪、切换耗时 |
| `tests/e2e/viewport.spec.ts` | 5 例：工具栏开关、书签、测量、剖切、Desktop 桥 |

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| runtime viewport 单测 | **20/20** |
| runtime 全量 | 见下方最终门禁命令输出 |
| Playwright 视口 E2E | **5/5**（约 16–27s） |
| 视觉回归 | M9-A 7 组 **diff 0%**（`?tools` 默认不渲染） |
| Desktop 构建 | 0 警告 / 0 错误 |
| SPDX | **78/78** |
| 书签切换 | E2E 断言 `applyBookmark` + 双 rAF **< 300ms** |
| 测量误差 | 1m 已知边 `measureDistance` 误差 0（< 1%） |
| 剖切 | WebGL2 截图像素差 >0.1%，关闭后 diff ≤2% |
| 默认页面 | `/` 无 `viewport-tools`，基线不动 |

复现命令：

```powershell
npm --prefix packages/runtime run build
npm --prefix apps/interior-viewer run build
npm run test:runtime
npm run test:e2e -- tests/e2e/viewport.spec.ts
node tools/visual-regression.mjs --port 4174
dotnet build apps/GloamingLegend.Desktop/GloamingLegend.Desktop.csproj -c Release
```

## 3. 实现说明

1. **书签**：`captureBookmark` 记录当前相机位置/目标/FOV；`applyBookmark` 同时更新
   OrbitControls target 并触发一帧；sidecar 由 Desktop 在场景就绪后注入、变更后回写。
2. **测量**：`beginMeasure` 后两次不超过 4px 位移的点击各取一个表面交点；
   测量完成即退出，Esc 或再次点击按钮可取消。
3. **剖切**：`setSection` 设置 `localClippingEnabled` 与场景内所有 Mesh 材质的
   `clippingPlanes`；关闭时恢复原始引用。sidecar 记录轴/偏移/翻转。
4. **基线保护**：viewer 仅在 `?tools=1` 时挂载工具栏与键盘监听；Desktop 正常视口带
   `?tools=1`，漂移检测/视觉回归仍使用 `?drift=1` 或裸 URL。
5. **命令面板**：新增“保存相机书签”“视口测量”“切换剖切平面”三项，通过
   `window.__gloamingViewport` 触发。

## 4. 偏离与已知边界

- **WebGPU 剖切**：代码路径与 WebGL2 共用，但 E2E 只在 WebGL2 下做像素断言；
  SwiftShader WebGPU 的裁剪行为待补一次专项验证（不伪造结果）。
- 书签切换耗时在 SwiftShader 软件渲染下测得；真实 GPU 上应更快，但不作为性能承诺。
- 仅支持单平面、单场景 sidecar；多视口/多窗口并发写会以后写覆盖。
- NativePreview、远程会话、移动端不支持书签/测量/剖切。

## 5. 待办

- WebGPU 剖切专项 E2E（真实设备/基准机）。
- M9-E 文档与示例、M9-F Win10 验证与发布包。
- 书签导入导出与团队共享（后续）。