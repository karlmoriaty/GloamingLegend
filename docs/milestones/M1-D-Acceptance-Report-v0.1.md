# M1-D 运行时 v0 验收报告 v0.1

> 日期：2026-12-06  
> 契约：[M1-D Runtime Contract](M1-D-Runtime-Contract-v0.1.md) / ADR-018  
> 结论：**M1-D 完成；WebGPU、预算报告与外部几何仍后置。**

## 交付

- `@gloaminglegend/runtime`：framework-independent ESM TypeScript 包。
- `apps/interior-viewer`：React 19 + Vite + Redux Toolkit + RTK Query 检视台。
- WebGL2 加载 interior GLB，支持 PBR、KHR lights、透视/正交相机、环境 extras、色调映射（M1-D 为 ACES；M2-C/ADR-024 起统一为 Linear 以保证双后端一致）、DPR/阴影质量档位、OrbitControls、ResizeObserver、context loss 与 dispose。
- 视觉：石墨黑画布、暖白排版、琥珀强调、直角细线；无圆角卡片、玻璃拟态、紫绿霓虹。

## 本地验收

| 项目 | 结果 |
| --- | --- |
| runtime TypeScript build | 通过 |
| viewer production build | 通过，JS 902KB / gzip 247KB（three.js 主体） |
| runtime unit tests | 7/7 |
| Playwright Chromium + WebGL2 | 1/1 |
| GLB | 20548 bytes，SHA-256 `7cf84d63e36e80e29a3ad8d26fd59efb3a65e1fea8d9d6f5a2e093126eff15a2` |
| 截图 stats | 3 draw calls、542 triangles、FPS 45.9（headless SwiftShader，不作基准机结论） |
| console/page errors | 0 |

截图：`artifacts/m1-d/viewer.png`；统计：`artifacts/m1-d/runtime-stats.json`。CI 将上传 runtime/viewer 构建日志、Playwright 报告、截图和 stats。

## 与 PRD 的偏离

- D-M1D-01：仅 WebGL2；WebGPU F31 按 M2 计划。
- D-M1D-02：无行为组件、IBL 与阴影质量体系。
- D-M1D-03：viewer 是演示，不是编辑器。
- D-M1D-04：预算报告 F7 留 M1-E。
- D-M1D-05：headless FPS/帧时间不作为基准机 60fps 验收。

构建出现 Vite chunk >500KB 警告，来源为 three.js；不影响功能，后续可做按需拆分。除上述批准边界外无新增偏离。

## 风险

- 当前截图展示的是程序化 box/plane/sphere 样例，不是最终 dogfood 资产。
- WebGL context loss 只上报错误，不自动恢复场景。
- RTK Query 仅读取静态 manifest，不代表已有后端。