# M1-D 运行时 v0 实现契约 v0.1

> 状态：**已确认（2026-12-06，R01–R09）**  
> 上游：PRD F3、F31（后置 M2）、ADR-1/11/14  
> 分支：`m1-d-runtime`  
> 估算：60h；独立 PR。

## 1. 目标

交付可在静态站点使用的 `@gloaminglegend/runtime` WebGL2 运行时与 React 19 interior viewer：

```text
interior.scene.cs → GLB → @gloaminglegend/runtime → WebGL2 canvas
```

本切片验证可见闭环，不包含 WebGPU、行为组件、编辑器或预算报告。

## 2. 公开 API

```ts
export interface CreateExperienceOptions {
  container: HTMLElement;
  sceneUrl: string;
  quality?: "high" | "medium" | "low";
  cameraNodeId?: string;
  controls?: boolean;
  onReady?: (experience: Experience) => void;
  onError?: (error: RuntimeError) => void;
}

export interface Experience {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  readonly renderer: THREE.WebGLRenderer;
  readonly stats: RuntimeStats;
  setQuality(quality: QualityTier): void;
  dispose(): void;
}

export function createExperience(options: CreateExperienceOptions): Promise<Experience>;
```

- runtime 包不依赖 React，不读写全局 `window` 之外的页面框架状态。
- `dispose()` 幂等：停止循环、断开 ResizeObserver、释放 controls/几何/材质/纹理/renderer。
- 同一 container 重复创建由调用方负责销毁；runtime 不自动清理未知兄弟节点。
- 加载、解析、无相机、WebGL 不可用返回带稳定 code 的 `RuntimeError`。

## 3. GLB 与环境

- 使用 three.js `GLTFLoader` 加载 GLB；支持 glTF 核心 PBR 与 `KHR_lights_punctual`。
- `scene.extras.gloamingLegend.environment` 读取：
  - `backgroundColor` → renderer scene background；
  - `ambientColor` + `ambientIntensity` → THREE.AmbientLight；
  - 缺失时使用 runtime 默认值，不报错。
- 不实现 IBL/HDR/阴影贴图预设；高画质开启 PBR 环境默认光照与 renderer 阴影能力，但不承诺资产阴影质量。
- 不修改 GLB 原节点 ID；选择相机通过 `userData.gloamingLegend.id`。

## 4. 相机与控制

- `cameraNodeId` 指定时选择对应 glTF Camera 节点。
- 未指定时依次选择 `camera-main`、场景中第一个相机、错误 `GLR1004`。
- 透视/正交相机均支持。
- `controls: true` 使用 OrbitControls（只做观察，不修改场景语义）；`false` 保持静态。
- 初始相机姿态来自 glTF TRS 与世界矩阵；运行时只应用相机节点世界矩阵，不推断目标点。

## 5. 质量与生命周期

| 档位 | DPR 上限 | 抗锯齿 | 阴影 | 阴影贴图 | 阴影过滤 |
| --- | ---: | --- | --- | ---: | --- |
| high | 2 | 是 | 是 | 2048² | PCFSoftShadowMap |
| medium | 1.5 | 是 | 是 | 1024² | PCFShadowMap |
| low | 1 | 否 | 否 | 512² | BasicShadowMap |

- `high` 为默认；`setQuality` 可切换 DPR/阴影/阴影贴图尺寸与过滤类型，antialias 只能在初始 renderer 创建时确定。
- 2026-12-30 修订：medium 档启用 1024² PCF 阴影实现阴影质量分级（原为无阴影）；`setQuality` 切换过滤类型时标记渲染器 `shadowMap.needsUpdate` 与场景材质 `needsUpdate`，光照阴影贴图尺寸变化时释放旧 `shadow.map` 以便按新尺寸重建。
- renderer：`LinearToneMapping`、`SRGBColorSpace`、`antialias`、`powerPreference: "high-performance"`。
  - 2026-12-09 由 M2-C/ADR-024 修订：原 `ACESFilmicToneMapping` 改为 `LinearToneMapping`，以保证 WebGPU 与 WebGL2 两后端像素一致（W07 实测 diff 0.455%）；观感变化经作者确认。
- 使用 ResizeObserver + DPR 钳制；容器尺寸变化同步 camera aspect。
- `setAnimationLoop` 渲染；不无限创建 timer。
- WebGL 上下文丢失：阻止默认行为，产生 `RuntimeError("GLR1006")`，保留 dispose 能力。
- 页面卸载/调用方 dispose 后不得继续持有 renderer 或动画循环。

## 6. RuntimeStats

```ts
export interface RuntimeStats {
  quality: QualityTier;
  fps: number;
  frameTimeMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}
```

- 帧时间/ FPS 使用最近 120 帧滑动窗口；首帧前为 0。
- drawCalls/triangles 使用 `renderer.info.render`；geometries/textures 使用 memory。
- `stats` 每次读取返回新快照，不暴露可变 renderer 信息。
- 统计不写 GLB、不触发额外 render pass。

## 7. Viewer

- `apps/interior-viewer`：React 19 + TypeScript + Vite + Redux Toolkit + RTK Query。
- 页面：全屏 WebGL 画布 + 左侧场景检视栏 + 底部状态条 + 右上质量/相机控件。
- 视觉方向：**建筑设计工作室检视台**，石墨黑、暖白、琥珀强调，直角细线，紧凑无卡片圆角；不使用紫绿霓虹、玻璃拟态或模板化渐变大标题。
- 组件必须可键盘操作、对比度足够；加载失败显示错误码和可重试按钮。
- RTK Query 仅用于读取本地 scene manifest（URL、名称、版本），不伪造后端。
- 显示 `@gloaminglegend/runtime` 版本、节点/材质统计、FPS、draw calls、triangles。
- 不实现业务交互、编辑器、资产库、Blender。

## 8. 包与构建

- Monorepo npm workspaces：`packages/*`、`apps/*`。
- runtime `package.json`：`name: "@gloaminglegend/runtime"`、ESM、types、exports `dist/index.js` / `dist/index.d.ts`。
- Node 24；TypeScript strict；three.js 与 React 版本锁定在 package-lock。
- viewer 构建前通过现有 `gloaming build` 生成 `public/interior.glb`；生成物不入库。
- viewer 使用 `base: "./"`，可部署到任意静态子目录。

## 9. 验收

1. `npm run build` 同时构建 runtime 和 viewer。
2. runtime 纯函数/生命周期单测（相机选择、质量、环境解析、错误码、dispose 幂等）。
3. Playwright 真实 Chromium + WebGL2：
   - 加载样例 GLB；
   - canvas 非空，drawCalls > 0，triangles > 0；
   - 质量切换生效；
   - 无 console error；
   - 截图保存 artifact；
   - dispose 后无持续 RAF/报错。
4. CI 构建 GLB → 启动 viewer preview → E2E；上传截图、console、stats JSON。
5. Windows 11 主支持；不承诺移动端交互或 WebGPU。

## 10. 偏离与后置

| ID | 内容 |
| --- | --- |
| D-M1D-01 | M1-D 仅 WebGL2；WebGPU 按 F31 留 M2 |
| D-M1D-02 | 不实现行为组件、交互、IBL、阴影质量体系 |
| D-M1D-03 | viewer 是演示，不是编辑器；不做双源编辑 |
| D-M1D-04 | 预算报告 F7 留 M1-E |
| D-M1D-05 | 真实 60fps 基准机验收不放入 headless CI；CI 只验证渲染与统计，性能在基准机手工记录 |

## 11. 停止条件

- WebGL2 无法在 CI Chromium 创建：先报告环境限制，不降低到 canvas 假渲染。
- runtime 无法 dispose 或多次 quality 切换泄漏 renderer：不合并。
- 截图/console/stats 证据缺失：不合并。
- 引入 WebGPU/编辑器/资产管线：另开切片。