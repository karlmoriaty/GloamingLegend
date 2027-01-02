# M2-C WebGPU 主路径与回退契约 v0.1（已确认）

> 状态：**作者已确认（W01–W09 = A，环境选择 = A）**
> 上游：PRD F31、ADR-11、M2 Roadmap
> 分支：`m2-c-webgpu`
> 估算：120h
> 环境探测更新（2026-12-09）：Playwright Chromium 加 `--enable-unsafe-swiftshader`（ANGLE + SwiftShader）**可运行 WebGPU**，`auto` 解析为 `backend=webgpu`；WPF WebView2 真实桌面 Edge 内核 smoke 亦得到 `backend=webgpu`。因此 WebGPU 主路径可在自动化中验证；但 SwiftShader/WebView2 为软件或受限路径，**真实 GPU 的 1080p 60fps 性能与截图 diff 仍需基准机手工记录**，不得据软件渲染数字宣称性能达标。

## 1. 目标

让 runtime 默认尝试 WebGPU，初始化失败自动回退 WebGL2：

```text
createExperience(auto)
  → WebGPURenderer 初始化
  → 成功：backend=webgpu
  → 失败/不支持：GLR3001 + WebGL2 fallback，backend=webgl2
```

同一 GLB、同一相机、同一质量参数下两条路径均能渲染。

## 2. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| W01 | API | `Experience.backend: "webgpu" \| "webgl2"`、`RuntimeStats.backend`；`renderer` 抽象为最小公共接口 |
| W02 | 后端选择 | `backend?: "auto" \| "webgpu" \| "webgl2"`，默认 `auto`（先 WebGPU） |
| W03 | 回退范围 | 仅首帧前的初始化/能力失败自动回退；运行中 device lost 报错并提示重建，不在渲染循环里热切 backend |
| W04 | 实现库 | three.js `WebGPURenderer` + 现有 WebGLRenderer；动态 import，避免无 WebGPU 浏览器加载失败 |
| W05 | 失败诊断 | `GLR3001 WebGPU unavailable`、`GLR3002 WebGPU init failed`；回退成功后 `fallbackReason` 可观测 |
| W06 | CI 验证 | 无 WebGPU runner 时只验证 forced WebGL2 + WebGPU-unavailable fallback 100%；不得声称 WebGPU 路径已在 CI 跑通 |
| W07 | 真机验收 | 固定相机 WebGPU vs WebGL2 截图 diff ≤2%、WebGPU 1080p 60fps 需 GPU 机器手工记录；无记录不得标记 F31 完成 |
| W08 | 切片边界 | 不改 WebView2/M2-B；Desktop 自动兼容 runtime 的 backend 选择。不做 M3 编辑器 |
| W09 | 工时 | 120h；若需要自研 Dawn/驱动兼容矩阵则另立 |

回复“全部确认”即采用 W01–W09；可指定修改。

## 3. Runtime API 变化

```ts
export type RenderBackend = "webgpu" | "webgl2";

export interface CreateExperienceOptions {
  // existing...
  backend?: "auto" | RenderBackend;
}

export interface Experience {
  readonly backend: RenderBackend;
  readonly fallbackReason?: string;
  readonly renderer: ExperienceRenderer; // domElement / info / render / setAnimationLoop / setPixelRatio / setSize / dispose
  // ...
}

export interface RuntimeStats {
  backend: RenderBackend;
  // existing...
}
```

- 默认 `auto` 是行为变化：支持 WebGPU 的环境会走新路径。
- 强制 `webgl2` 保持 M1-D 行为，作为回归与降级开关。
- WebGPU 初始化阶段失败可回退；首帧成功后的 device lost 返回明确 RuntimeError，不悄悄切换。
- `fallbackReason` 是稳定字符串码，不包含驱动私有文本；详细错误只进 onError。

## 4. 实现结构

```text
packages/runtime/src/
  renderer.ts        // createBackend、WebGPU unavailable/init fallback
  webgpu.ts          // 动态 import("three/webgpu")，仅 WebGPU 路径
  webgl.ts           // 现有 WebGL2 逻辑
  index.ts           // 公共 API / 生命周期
```

- GLTF 加载、相机、环境、材质、统计在两条路径共用。
- 两条路径共享 render loop/resize/dispose 生命周期；不得复制两套场景装配。
- WebGPU 不可用时 `navigator.gpu` 为 undefined 或 requestAdapter null，立即回退。
- `--force-webgl2` 仅测试/降级配置，不进入 scene schema/GLB。

## 5. 测试

| 类别 | 必须覆盖 |
| --- | --- |
| Selection | auto 正常、显式 webgpu、显式 webgl2、未知值 |
| Fallback | navigator.gpu 缺失、requestAdapter null、WebGPURenderer init throw → webgl2 且 fallbackReason |
| Render | 两路径同一 GLB、同一相机、质量切换、dispose 幂等 |
| Screenshot | 有 GPU 的 Windows 基准机固定相机 diff ≤2% |
| Performance | WebGPU 1080p 60fps @ 基准机;无硬件则 mark pending |
| Regression | M1-D/M2-B/CLI/Budget 全量；WebGL2 强制路径保持通过 |
| CI | 无 WebGPU runner 时测试 forced webgl2 + fallback 100%，不上传伪 GPU 结果 |

## 6. 环境结论与验收路径

W01–W09 选择 A。环境选择 A（提供/使用可运行 WebGPU 的执行环境做功能验证，性能保留基准机）。

本轮探测结果（2026-12-09）：

1. **WebView2 真实 Edge 内核**：`--smoke` 直接读 viewer 的 `data-backend` 得到 `backend="webgpu"`、`fallback=""`，即真实桌面内核已跑通 WebGPU 主路径（功能证据，非性能证据）。
2. **Playwright Chromium + `--enable-unsafe-swiftshader`**：`auto` 解析为 `backend=webgpu`，`?backend=webgl2` 强制 WebGL2 同样渲染 3 draw calls / 542 triangles；`artifacts/m2-c/webgl-backend-report.json` 记录两路径。
3. 早期“无 adapter”结论仅在未启用 SwiftShader 的探测下成立，已被上述配置推翻。

后续探测（2027-01-02）：在当前 Chromium 中仅启用 `--enable-unsafe-swiftshader` 时 `requestAdapter()` 返回 `null`，`auto` 会回退 WebGL2；需同时启用 `--enable-unsafe-webgpu` 才获得真实 SwiftShader WebGPU 适配器。`tools/webgl-smoke.mjs` 已补充该参数，实测 `auto` 解析为 `webgpu` 且 `renderer.backend.isWebGPUBackend=true`、W07 截图 diff **0.454% ≤2%**。新增 `tools/webgpu-post-smoke.mjs`（`npm run test:webgpu`）在真实 WebGPU 设备上验证 TSL 后期链（10 预设、运动模糊、自定义 LUT、AO+DOF），无告警通过，报告写入 `artifacts/m2-c/webgpu-post-report.json`。

剩余手工项（W07 后半）：真实 GPU 基准机上 1080p 60fps。固定相机 WebGPU vs WebGL2 截图 diff 已在 SwiftShader 上由 `test:webgl` 自动断言 **0.453% ≤2%**（统一 `LinearToneMapping` 后），真实 GPU 复测保留。软件渲染（SwiftShader）draw call/triangle 计数与真实 GPU 语义可能不同，不作为性能结论。

静默回退修正（2027-01-02）：本机硬件 Chromium（Intel UHD Graphics）`requestAdapter()` 返回硬件适配器但 `requestDevice()` 报 `dxcompiler.dll Windows Error: 87`；three.js `WebGPURenderer` 此时静默改用 `WebGLBackend` 而 `init()` 正常返回。runtime 现于 `init()` 后校验 `backend.isWebGPUBackend === true`（导出 `isWebGPUBackendActive`），否则释放并抛错：`auto` 正确解析 `backend=webgl2`、`fallbackReason="WebGPU initialization failed."`，显式 `webgpu` 报 `GLR3002`。真实 SwiftShader WebGPU 路径不受影响，`test:webgl` 实测 W07 diff **0.457% ≤2%**、`test:webgpu` 通过；真实 GPU WebGPU 性能仍需基准机复测。

### 已确认回答

```text
W01–W09 = A
W07 = 功能路径与截图 diff 已自动化通过（0.453%）；1080p 60fps 待真实 GPU 基准机
环境选择 = A
```

## 7. 停止条件

- 没有 WebGPU adapter 却要求标记 WebGPU 主路径完成：拒绝。
- 回退失败率不为 100%：停止。
- 两条路径固定相机 diff >2% 且未定位：停止。
- 为掩盖 GPU 缺失而把默认路径改回 WebGL2：需要 A 级变更/ADR，不静默处理。