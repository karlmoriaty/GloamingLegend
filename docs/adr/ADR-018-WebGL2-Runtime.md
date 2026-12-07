# ADR-018：M1-D 采用框架无关 WebGL2 runtime

- 状态：已接受
- 日期：2026-12-06
- 对应功能：F3；为 F31 双路径预留
- 详细契约：[M1-D runtime 契约](../milestones/M1-D-Runtime-Contract-v0.1.md)

## 背景

GLB 已可由 CLI 确定性生成。M1 的退出标准要求线上 three.js 可见渲染。D8/ADR-11 最终要求 WebGPU 一等路径，但 F31 属于 M2 且需要 100h。M1-D 必须先建立正确、可测试、可释放的 WebGL2 runtime 与演示闭环。

## 决策

1. `@gloaminglegend/runtime` 为框架无关 ESM TypeScript 包，React 19 只用于 viewer。
2. M1-D 只实现 WebGL2；WebGPU 不进入本 PR。
3. 公开 `createExperience` 与 `Experience`，消费 GLB scene extras 和标准 punctual lights。
4. 相机通过 extras ID 选择；未指定时回退 `camera-main`/首个相机。
5. 质量档位控制 DPR/阴影，antialias 在 renderer 创建时决定。
6. runtime 管理加载、render loop、resize、context loss 和幂等 dispose。
7. viewer 使用 React 19 + Vite + Redux Toolkit + RTK Query，只读取本地 manifest。
8. CI 使用真实 Chromium WebGL2 + Playwright，不用 canvas 假渲染或 DOM 截图替代。

## 后果

- M2 的 WebGPU spike 可以在同一 Experience 边界内增加后端选择。
- M1-D 不提供业务行为组件与编辑器体验。
- Headless CI 只验证功能与统计，60fps 基准机数据另行记录。
- Viewer 是展示资产管线的第一张完整视觉验收截图。