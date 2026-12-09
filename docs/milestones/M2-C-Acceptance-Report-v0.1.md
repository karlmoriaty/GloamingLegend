# M2-C WebGPU 主路径与回退验收报告 v0.1

> 日期：2026-12-09
> 契约：[M2-C WebGPU 契约](M2-C-WebGPU-Contract-v0.1.md) / [ADR-024](../adr/ADR-024-WebGPU-Renderer-Backends.md)
> 结论：**工程实现完成；WebGPU 主路径功能已自动化验证（SwiftShader Chromium + 真实 WebView2 Edge 内核）；真实 GPU 的 1080p 60fps 与固定相机截图 diff ≤2% 仍待基准机手工记录。**
> 环境：Windows 11，Chromium(SwiftShader)、WebView2 Desktop。

## 1. 交付

- `packages/runtime/src/index.ts`：新增 `RenderBackend` / `BackendPreference` / `ExperienceRenderer` 抽象、`ResolvedQualitySettings`、`selectRenderer` 纯策略、`BackendFactories`、`createDefaultBackendFactories`（动态 `import("three/webgpu")`）；`RuntimeStats.backend`、`Experience.backend` / `fallbackReason`；`GLR3001`（WebGPU 不可用）/`GLR3002`（初始化失败）。
- `apps/interior-viewer/src/App.tsx`：显示所用后端（`Pipeline` 与 `GPU` 遥测）、`data-backend` / `data-fallback-reason` 属性、回退原因提示；支持 `?backend=webgl2|webgpu` 强制后端。
- `tools/webgl-smoke.mjs`：改为双场景——强制 WebGL2 回归 + `auto` 选择（WebGPU 可用则记录 webgpu，否则回退并记录原因），输出 `artifacts/m2-c/webgl-backend-report.json`。
- `apps/GloamingLegend.Desktop/MainWindow.xaml.cs`：`--smoke` 改为读取 viewer 的 `data-backend` / `data-fallback-reason`，记录真实运行时后端，而非仅探测 `navigator.gpu`。

## 2. 本地验收

| 项目 | 结果 |
| --- | --- |
| runtime build (`tsc`) | 0 error |
| runtime/viewer build | 0 error（`three.webgpu` 被拆为懒加载 chunk） |
| Vitest（全部） | **19/19**（runtime 15 + scene-types 4） |
| 后端选择/回退单测 | 覆盖 auto/webgpu/webgl2/未知值、navigator.gpu 缺失、init 抛错、强制 webgpu GLR3001/3002 |
| WebGL smoke | **通过**：强制 webgl2 = 3 draw calls / 542 triangles；`auto` = `backend=webgpu`（4 draw calls / 1087 triangles） |
| Desktop build | 0 warning / 0 error |
| WebView2 smoke | **PASS scene ready backend="webgpu" fallback=""**，exit 0 |

关键命令：

```text
npm run test:runtime          # 19/19
npm run test:webgl            # forced webgl2 + auto(webgpu)
GloamingLegend.Desktop.exe --scene samples/InteriorScene/interior.scene.cs --smoke --smoke-log artifacts/m2-c/desktop-smoke.log
```

`artifacts/m2-c/webgl-backend-report.json` 记录两条路径；`artifacts/m2-c/desktop-smoke.log` 记录 WebView2 `backend=webgpu`。

## 3. 与 PRD 的偏离说明

- **实现结构**：契约 §4 建议拆 `renderer.ts`/`webgpu.ts`/`webgl.ts`；实际保留单 `index.ts`，以最小化 SPDX allowlist 与分发新增面，行为与测试不变。已在 ADR-024 记录。
- **性能口径**：SwiftShader 软件渲染与 WebView2 受限路径仅证明 WebGPU 主路径“能渲染”，draw call/triangle 数值与真实 GPU 语义可能不同（auto-webgpu 记录 4/1087 vs webgl2 3/542）。**不据此宣称 60fps**。
- **W07 后半**：1080p 60fps 与固定相机 WebGPU vs WebGL2 截图 diff ≤2% 需真实 GPU 基准机手工记录，本报告不伪造。

## 4. W07 固定相机截图 diff 诊断（2026-12-09，SwiftShader）

以 1280×720 视口、默认相机 `camera-main`、quality high，对 `?backend=webgl2` 与 `auto`（→webgpu）各截 canvas 图并逐像素比较：

| 对比 | 平均差异 | 判定 |
| --- | ---: | --- |
| 同 WebGL2 重复截图 | 0.03% | 截图噪声基线 |
| 同 WebGPU 重复截图 | 0.008% | 截图噪声基线 |
| WebGL2 ACES vs WebGPU ACES（当前默认） | **3.98%** | 超 W07 2% 阈值 |
| 两后端均 `NoToneMapping` | **0.45%** | 渲染管线一致 |
| 两后端均 `LinearToneMapping` | **0.455%** | 渲染管线一致 |
| 两后端均 `NeutralToneMapping` | 5.74% | 实现差异更大 |

亮度分位：WebGL2 ACES p10/p50/p90 = 12.67/41.33/61；WebGPU ACES = 12.00/23.33/61。中位数差 44%、两端一致，符合 tone mapping 曲线差异而非场景/光照/材质差异。

**定位**：three.js r180 的 WebGPU `ACESFilmicToneMapping`（TSL）与 WebGL GLSL 实现不一致；两后端关闭 tone mapping 后 diff 0.45%，证明渲染装配、光照、材质与色彩空间一致。M1-D 契约强制 `ACESFilmicToneMapping`，不能静默改为 Linear。

**结论**：W07 的 ≤2% 截图项**未通过**；这是 three.js 上游后端实现差异，不是本片场景代码错误。处理选项需作者拍板：

- A：保留 ACES，真实 GPU 基准机复核并接受（需改 W07 口径/记录风险）。
- B：两后端统一 `LinearToneMapping`（需修改 M1-D 契约/ADR，视觉确认）。
- C：另立任务实现跨后端一致的 ACES（自定义 TSL/后处理），本片不宣称截图达标。

另：WebGPU renderer 创建已显式 `alpha: false` 与 WebGLRenderer 默认对齐；实测不影响上述像素结论，但避免透明帧缓冲在页面合成时的潜在差异。

## 5. 待办（F31 收尾）

- 作者对 W07 截图差异选择 A/B/C 并记录。
- 真实 GPU 基准机：1080p 60fps 手工记录。
- 若真实 GPU 上 draw call/triangle 与结构预算差异超出既有 ≤15%，按 W07 停止条件定位后再判定 M2-C 完成。

## 6. CI

- 保持既有 .NET/CLI/SceneHost/AOT/Budget/Desktop 全量。
- `npm run test:runtime` 覆盖后端选择/回退矩阵。
- `npm run test:webgl` 在 SwiftShader Chromium 上验证强制 WebGL2 与 `auto`（可能为 webgpu 或带原因的 webgl2 回退），并上传 `artifacts/m2-c/**`。
- WebView2 `--smoke` 记录实际 `backend`；CI 无真实 GPU 时不要求 `webgpu`，不伪造性能数据。