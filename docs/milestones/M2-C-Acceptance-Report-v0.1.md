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

## 4. 待办（F31 收尾）

- 真实 GPU 基准机：固定相机 WebGPU vs WebGL2 截图 diff ≤2%，1080p 60fps，记录到本报告附录。
- 若真实 GPU 上 draw call/triangle 与结构预算差异超出既有 ≤15%，按 W07 停止条件定位后再判定 M2-C 完成。

## 5. CI

- 保持既有 .NET/CLI/SceneHost/AOT/Budget/Desktop 全量。
- `npm run test:runtime` 覆盖后端选择/回退矩阵。
- `npm run test:webgl` 在 SwiftShader Chromium 上验证强制 WebGL2 与 `auto`（可能为 webgpu 或带原因的 webgl2 回退），并上传 `artifacts/m2-c/**`。
- WebView2 `--smoke` 记录实际 `backend`；CI 无真实 GPU 时不要求 `webgpu`，不伪造性能数据。