# ADR-024：WebGPU 主路径与 WebGL2 自动回退

- 状态：已接受
- 日期：2026-12-09
- 对应功能：F31
- 详细契约：[M2-C WebGPU 契约](../milestones/M2-C-WebGPU-Contract-v0.1.md)

## 背景

M1-D 的 `@gloaminglegend/runtime` 只有 `THREE.WebGLRenderer`，`Experience.renderer` 直接暴露 `WebGLRenderer`。F31 要求默认走 WebGPU 并在不可用/初始化失败时自动回退 WebGL2，且两条路径对同一 GLB、同一相机、同一质量参数都能渲染。桌面预览（M2-B WebView2 真实 Edge 内核）已确认可获得 `navigator.gpu` adapter，因而需要一条不破坏 WebGL2 回归的双后端路径。

## 决策

1. 用最小公共接口 `ExperienceRenderer`（`domElement`、`info`、`shadowMap?`、色彩/色调映射、`setPixelRatio/setSize/setAnimationLoop/render/dispose`）抽象渲染器，`Experience.renderer` 不再固定为 `WebGLRenderer`。
2. 新增 `BackendPreference = "auto" | "webgpu" | "webgl2"`，`CreateExperienceOptions.backend` 默认 `auto`（先 WebGPU）；`Experience.backend` 与 `RuntimeStats.backend` 暴露实际使用的 `RenderBackend`。
3. 后端选择抽成纯策略 `selectRenderer(factories, settings, preference)`，实例化通过注入的 `BackendFactories` 完成，使“选择/回退矩阵”可在无 DOM、无 GPU 的 Vitest 中测试。
4. WebGPU 通过动态 `import("three/webgpu")` 懒加载并 `await renderer.init()`；无 WebGPU 的浏览器不会因静态导入而加载失败。
5. 回退只发生在首帧前的初始化/能力失败：`navigator.gpu` 缺失或 WebGPU 初始化抛错时 `auto` 回退 WebGL2 并记录稳定码 `fallbackReason`；显式 `webgpu` 则抛 `GLR3001`（不可用）/`GLR3002`（初始化失败）。首帧成功后的 device lost 不在渲染循环里热切后端。
6. `fallbackReason` 只用稳定字符串码（`"WebGPU is not available in this browser."` / `"WebGPU initialization failed."`），驱动私有文本只进 `onError`。
7. 强制 `?backend=webgl2` 作为回归与降级开关，保持 M1-D 行为；不进入 scene schema/GLB。
8. WebGPU 路径不可见 `WebGLRenderer.capabilities`，故 `shadowMap` 按可选处理（`if (renderer.shadowMap)`），避免双路径分叉场景装配。
9. 两后端统一 `LinearToneMapping`（2026-12-09 作者拍板 B）：three.js r180 的 WebGPU ACES TSL 与 WebGL GLSL 实现不一致，固定相机截图 diff 3.98%；统一 Linear 后实测 **0.453% ≤2%**，并由 `test:webgl` 强制断言。该决定修订 M1-D 契约中的 `ACESFilmicToneMapping`。
10. 电影化后期（Cinematic FX）采用双后端同语义实现（2027-01-02）：WebGL2 走 GLSL `ShaderPass` 链，WebGPU 走 TSL/`PostProcessing` 链（`createWebGPUPostPipeline`），两者共享同一 `PostSettings` 解析/预设与 viewer 控件，`setPostSettings` 在两后端均重建管线。WebGPU 链使用单采样场景 pass（避免多重采样深度破坏 GTAO 法线重建）、`DepthOfFieldNode` 保留为图根、雾/天空射线按 TSL y 向下 uv 翻转以对齐 WebGL2 约定；SwiftShader 功能冒烟（`npm run test:webgpu`）断言无告警且各预设产生预期画面差异。
11. WebGPU 初始化后校验真实后端（2027-01-02）：three.js `WebGPURenderer` 在适配器/设备创建失败时会静默切换到 `WebGLBackend` 而不是抛错。`createDefaultBackendFactories().createWebGPU` 在 `await renderer.init()` 后通过导出谓词 `isWebGPUBackendActive(renderer)` 检查 `renderer.backend.isWebGPUBackend === true`；不符时释放渲染器并抛错，使 `auto` 走既有回退路径得到 `backend: "webgl2"` 与稳定 `fallbackReason: "WebGPU initialization failed."`，显式 `webgpu` 得到 `GLR3002`。

## 后果

- 默认 `auto` 是行为变化：支持 WebGPU 的环境会走新路径；`?backend=webgl2` 可强制回归。
- `Experience.renderer` 类型从 `THREE.WebGLRenderer` 收窄为 `ExperienceRenderer`，属对外 API 变更；调用方只应使用公共接口方法。
- 实现保留在 `packages/runtime/src/index.ts`（未按契约“实现结构”拆成 renderer/webgpu/webgl 多文件），以最小化 SPDX allowlist 与分发面；两条路径共用加载/相机/环境/材质/生命周期。
- 功能验证：Vitest 覆盖选择/回退矩阵；Playwright SwiftShader Chromium 与 WebView2 真机 smoke 均验证 `backend=webgpu` 与强制 `webgl2` 渲染。真实 GPU 的 1080p 60fps 与固定相机截图 diff ≤2% 仍为基准机手工项。
- **已知差异（2026-12-09）**：SwiftShader 下 WebGL2 ACES 与 WebGPU ACES 固定相机截图 diff 约 3.98%；两后端均关闭 tone mapping 或改用 Linear 时 diff 约 0.45%。定位为 three.js r180 的 WebGPU ACES TSL 与 WebGL GLSL 实现不一致。已按作者决策统一 `LinearToneMapping` 并修订 M1-D，`test:webgl` 实测 0.453% ≤2%；若恢复 ACES 需重新评估 W07。
- WebGPU renderer 显式 `alpha: false`，与 WebGLRenderer 默认一致，避免透明帧缓冲差异。
- 不引入 M3 编辑器、不改 M2-B 宿主结构；Desktop 自动兼容 runtime 的 backend 选择。
- 后期链双后端实现（2027-01-02）：后期效果不再限定 WebGL2；`setPostSettings` 在 WebGPU 后端通过 TSL 管线重建，`test:webgpu` 覆盖真实 SwiftShader WebGPU 设备（需额外 `--enable-unsafe-webgpu`），功能正确性可自动验证，但软件 WebGPU 不作性能结论；真实 GPU 下开启各后期特效的 60fps 预算仍为基准机手工项。
- 静默回退检测（2027-01-02）：本机硬件 Chromium（Intel UHD Graphics）`requestAdapter()` 成功但 `requestDevice()` 因 `dxcompiler.dll` Windows Error 87 失败，修复前运行时误报 `backend=webgpu` 而实际 three.js 使用 `WebGLBackend`；修复后 `auto` 正确解析为 `backend=webgl2` 并记录 `"WebGPU initialization failed."`，显式 `?backend=webgpu` 显示 FAULT。真实 SwiftShader WebGPU（`--enable-unsafe-webgpu`）下 `isWebGPUBackendActive` 为 true，`test:webgl`（W07 diff 0.457% ≤2%）与 `test:webgpu`（10 预设 + AO/DOF 3.343%）仍通过。

## 备选方案

- 保留 `WebGLRenderer` 具体类型、另加旁路 WebGPU：会导致两套场景装配与类型泄漏，放弃。
- 用静态导入 `three/webgpu`：无 WebGPU 浏览器会整体加载失败，放弃。
- 运行中 device lost 热切后端：状态复杂且易产生半初始化场景，本片不做。