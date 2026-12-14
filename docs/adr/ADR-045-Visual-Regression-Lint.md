# ADR-045：提交基线视觉回归与场景 Lint

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F19/F20（M9-A）
- 契约：[M9-A 视觉回归与 Lint 契约](../milestones/M9-A-Visual-Lint-Contract-v0.1.md)

## 背景

M8 的截图检查是“同版本自 diff”，无法发现跨提交的视觉漂移；场景质量也依赖人工审阅。M9-A 把固定相机截图与提交基线 PNG 比较，并提供场景 Lint。

## 决策

1. **视觉回归工具**：`tools/visual-regression.mjs`，复用 `tools/lib/preview.mjs` 与 `png-compare`；基线 `tests/visual-baselines/m9-a/<case>.png`；`--update` 写基线，缺基线失败；阈值 2%，luma>1。
2. **基线集合**：interior-default、interior-studio/sunset/night、gallery、product、street（7 组，1280×720）。
3. **Lint 规则**：id 小写 kebab-case（error）、name snake_case（warning）、重复 node/material id（error）、悬空 parent/material（error）、未使用材质（warning）、重复/空 clip 与 <2 keyframes/缺失节点（error/warning）、可选 GLB 预算（GL9005）。
4. **诊断码**：GL9001 命名、GL9002 引用、GL9003 未使用、GL9004 动画、GL9005 预算；存在 error 时 exit 1。
5. **CLI**：`lint <scene> [--json] [--strict] [--budget <glb>] [--cache-dir] [--scene-timeout]`；`--strict` 时 warning 也 exit 1。
6. **CI**：新增 Scene lint 与 Visual regression baselines 步骤（生成 7 个输入后回归），证据上传 `artifacts/m9-a/**`。

## 后果

- 新增 `tools/visual-regression.mjs`、`LintRules.cs`、7 张基线 PNG；SPDX 扩到 **65** 文件。
- 实测：视觉回归 7/7 PASS（diff 0%，luma 40.367/56.864/66.171/34.746/141.580/89.565/54.194）；缺基线 exit 1。
- CLI 41/41、Desktop 0/0；示例 lint 在非 strict 下 0 errors/4 warnings（GL9001），strict exit 1，JSON 可解析。
- 存量名称（如 “Main camera”）不符合 snake_case，产生 warning；M9-A 不强制整改，`--strict` 会失败。
- 基线由 SwiftShader 渲染；真实 GPU 基线/差值留 M9-F 基准机。

## 备选方案

- 继续自 diff：无法发现跨提交漂移，放弃。
- 把 Lint 做成 error-only：存量场景会大面积失败，放弃。
- 用文本 diff 基线：画面语义不直观，放弃。