# M9-D 视口增强契约 v0.1（已确认）

> 状态：**已确认（2026-12-16）并已实现**
> 上游：PRD F26（相机书签/测量/剖切）、Frontend Design 7.3/10.2、M9-A 视觉基线
> 分支：`m9-d-viewport`
> 估算：≈72h（M9 切片表；PRD RICE 原估 80h）

## 0. M9 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M9-A | 提交基线视觉回归 + 场景 Lint | **已完成**（PR #32，`6f10807`） |
| M9-B | Schema 版本化与迁移 | **已完成**（PR #33，`da68169`） |
| M9-C | AI 协作接口（MCP） | **已完成**（PR #34，`ca18fe2`） |
| **M9-D** | 视口增强（书签/测量/剖切） | 本契约 |
| M9-E | 文档与示例 | 待做 |
| M9-F | Win10 验证 + 公开发布包 | 待做 |

## 1. 目标

在 Desktop 的 WebView2 保真视口提供三项编辑期能力：
**相机书签（9 槽位，切换 < 0.3s）、两点测量（误差 < 1%）、单平面剖切（X/Y/Z）**；
不改场景 JSON/GLB 字节，不影响 M9-A 基线。

## 2. 范围

**做**：runtime `ViewportController`（书签应用/测量/剖切）、viewer `?tools=1` 工具栏与快捷键、
Desktop 书签 sidecar 读写与消息桥、runtime 单测、viewer Playwright E2E、CI 步骤、ADR-048。

**不做**：NativePreview 视口增强、多点折线测量、多平面/盒式剖切、视口框选/拖拽资产/对比模式、
书签写入 schema v2、跨机器同步、WebView2 之外的宿主。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M9D-01 | 切片边界 | 只做 F26 三能力，面向 Desktop WebView2 视口；NativePreview 不增强 |
| M9D-02 | 实现层级 | runtime 暴露 `ViewportController`；viewer 仅在 `?tools=1` 渲染工具栏；Desktop 负责持久化与消息桥 |
| M9D-03 | 书签模型 | 9 槽位；`{slot, position[3], target[3], fov}`；`Ctrl+Alt+1..9` 保存、`Alt+1..9` 调用；切换 < 0.3s |
| M9D-04 | 书签存储 | sidecar `.gloaming/viewport/<sceneStem>.bookmarks.json`（gitignore），不写 scene JSON/GLB、不改 schema |
| M9D-05 | 测量 | 两次表面拾取（Raycaster），显示距离与 ΔX/ΔY/ΔZ，单位 m、3 位小数；仅视图态；误差 < 1% |
| M9D-06 | 剖切 | 单平面 X/Y/Z、offset `[-10,10]m`、可翻转；WebGL2 与 WebGPU 均须支持；不可用则显式禁用并提示 |
| M9D-07 | 视图状态 | 书签 + 剖切写入同一 sidecar；测量不持久化；切换场景重新加载 |
| M9D-08 | UI | 书签槽位、测量读数、剖切面板沿用 Frontend Design 7.3 的实色 HUD；默认 `?tools=0`，基线无变化 |
| M9D-09 | 快捷键归属 | viewer `keydown` 处理；Desktop `PreviewKeyDown` 不拦截 Alt/Ctrl+Alt+数字；命令面板提供同动作 |
| M9D-10 | 测试/CI | runtime 单测（书签/测量/裁剪状态机）+ viewer E2E（tools=1 三能力 + 切换耗时）+ CI Viewport tools 步骤 |
| M9D-11 | 兼容约束 | scene JSON/GLB/canonical 字节不变；M9-A 7 组基线 diff 0%；MCP 工具不受影响 |
| M9D-12 | 停止条件 | 切换 ≥0.3s、测量误差 ≥1%、剖切崩溃或基线变化、sidecar 越界、快捷键冲突 → 停止 |

## 4. 架构

```text
Desktop WPF ──ExecuteScript──> window.__gloamingViewport（runtime ViewportController）
      ▲                              │
      │ postMessage                  ├─ captureBookmark / applyBookmark
      └── viewport-state ────────────├─ beginMeasure / finishMeasure
                                     └─ setSection / clearSection
viewer（?tools=1）：书签栏、测量读数、剖切面板、快捷键
sidecar：<场景目录>/.gloaming/viewport/<sceneStem>.bookmarks.json
```

### 4.1 sidecar 格式

```json
{
  "version": 1,
  "sceneId": "interior",
  "bookmarks": [
    { "slot": 1, "position": [4.2, 2.1, 6.0], "target": [0, 1.1, 0], "fov": 45 }
  ],
  "section": { "enabled": false, "axis": "x", "offset": 0, "flip": false }
}
```

- sidecar 损坏 → 忽略并重新生成，不阻塞场景打开；写入使用临时文件 + 原子替换。
- 书签/剖切仅编辑态，不进入 canonical JSON、GLB、MCP describe 输出。

## 5. 测量与书签验收方法

- **测量**：E2E 在 `?tools=1` 下进入测量，点击已知 1m 边长 box 的两个角点邻域，
  显示值 1.000m ±1%；运行时同时用纯函数 `measureDistance(a,b)` 断言浮点精度。
- **书签切换**：连续保存 3 个机位并调用，记录 `keydown` 到 `requestAnimationFrame`
  下一帧的时间，P50 与最大值均 < 300ms（SwiftShader 软件渲染下记录）。
- **剖切**：三轴各开一次，断言 canvas 像素变化且无 console error；关闭后恢复原截图（diff ≤2%）。

## 6. 需要回答

```text
M9D-01=A … M9D-12=A
```

回复“全部确认”或指出要改的 ID。