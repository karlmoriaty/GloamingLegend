# GloamingLegend（暮色传说）

面向 three.js 的 C# 场景工具链：用 C# 定义场景结构与组件，导出 glTF 2.0（GLB），由 TypeScript / three.js 运行时渲染与交互。配套 Windows 桌面编辑器（WPF + WebView2 保真视口 + Silk.NET 原生 draft 视口），并通过无头 Blender 服务处理重度几何。

## 平台支持

- **主支持：Windows 11**
- **Windows 10 22H2：best-effort，不承诺兼容修复**（Windows 10 已于 2025-10-14 结束官方支持）
- Linux：v1.0 完成后评估，不进入 v1 承诺
- 移动端编辑器：v1.0 前不做；平板仅保证运行时 best-effort

## 项目状态

**M1-A 实施中，完整 M1 尚未完成。**

- 决策：20 / 20 已拍板；M1-A 的 C01–C14 已于 2026-12-06 全部确认。
- 首个 dogfood 场景：`interior-moodboard-3d` 复刻（内容工时 60–100h，与 M1/M2 并行，不占 2460h）。
- 发布节奏：v0.5 起公开（Apache-2.0）。
- 网页预览仅为视觉设计展示，不代表 runtime 或交互功能已经实现。

## 文档

- [PRD v0.4](docs/GloamingLegend-PRD-v0.4.md)
- [决策清单 v0.2](docs/GloamingLegend-Decisions-v0.2.md)

## 命名与包

- CLI：`gloaming`（通过 NuGet / dotnet tool 发布）
- npm scope：`@gloaminglegend/*`（运行时包 `@gloaminglegend/runtime`）
- NuGet：`GloamingLegend.*`

## 许可证

Apache-2.0（公开发布时提供 `LICENSE` 与 `NOTICE`）。

## 作者

karlmoriaty · 3070687583@qq.com
