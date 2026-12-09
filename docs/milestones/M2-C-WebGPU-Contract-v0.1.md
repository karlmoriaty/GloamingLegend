# M2-C WebGPU 主路径与回退契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F31、ADR-11、M2 Roadmap
> 分支：`m2-c-webgpu`
> 估算：120h
> 环境探测：Playwright Chromium、系统 Chrome、系统 Edge 在当前 Windows 环境均无 `navigator.gpu` / adapter，即使用 `--enable-unsafe-webgpu`、SwiftShader、Vulkan 参数也无法取得 adapter。当前机器不能运行 WebGPU 真机验收。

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

## 6. 环境阻塞与可选路径

当前主机与 Playwright 浏览器均无 WebGPU adapter。需要用户选择：

1. **A（推荐）**：提供有可用 GPU/驱动的 Windows 真机执行 W07，CI 只验证 fallback 与 WebGL2；真实 WebGPU 结果作为发布前手工证据。
2. B：继续在 CI runner 上尝试系统 Chrome/Edge/Dawn 参数；目前多组已失败，可能无法获得 adapter。
3. C：本机无法证明 WebGPU 主路径时暂停 F31，仅交付强制 WebGL2 fallback；不得标记 M2-C 完成。

### 需要回答

```text
W01=A
W02=A
...
W07=有 GPU 基准机 | 暂无
环境选择=A | B | C
```

## 7. 停止条件

- 没有 WebGPU adapter 却要求标记 WebGPU 主路径完成：拒绝。
- 回退失败率不为 100%：停止。
- 两条路径固定相机 diff >2% 且未定位：停止。
- 为掩盖 GPU 缺失而把默认路径改回 WebGL2：需要 A 级变更/ADR，不静默处理。