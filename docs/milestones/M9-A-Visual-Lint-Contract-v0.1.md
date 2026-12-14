# M9-A 无头截图回归与场景 Lint 契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F19/F20、M8
> 分支：`m9-a-visual-lint`
> 估算：≈84h（F19 40h + F20 40h + 缓冲）

## 0. M9 总览与切片

M9（质量与开源，336h）拆为 6 片；本契约只覆盖 M9-A。

| 切片 | 内容 | 功能 | 估算 |
| --- | --- | --- | --- |
| **M9-A** | 提交基线 PNG 的无头视觉回归 + 场景 Lint | F19/F20 | 84h |
| M9-B | Schema 版本化与迁移 | F25 | 36h |
| M9-C | AI 协作接口（MCP） | F21 | 48h |
| M9-D | 视口增强 | F26 | 72h |
| M9-E | 文档与示例 | F24 | 72h |
| M9-F | Win10 验证 + 公开发布包 | 跨项 | 24h |

## 1. 目标

把现有“同版本自 diff”升级为**提交基线 PNG 的视觉回归**：固定相机截图与 `tests/visual-baselines/` 比较，diff >2% 失败；`--update` 更新基线。同时提供场景 Lint，对命名、引用、未使用资源、动画轨道与预算给出可解析诊断。

## 2. 范围

**做**：视觉回归工具与基线目录、6 组场景/视图基线、CI 回归步骤；`gloaming lint` 与规则集、诊断码、JSON 输出、CLI/单测。

**不做**：MCP、Schema 迁移、视口增强、文档站、Win10/发布包（M9-B–F）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M9A-01 | 切片边界 | 只做 F19+F20；其余留 M9-B–F |
| M9A-02 | 视觉回归 | `tools/visual-regression.mjs`：基线 `tests/visual-baselines/<case>/<view>.png`；`--update` 写入；缺基线失败；阈值 2%；非黑屏（luma>1） |
| M9A-03 | 基线集合 | `interior`（默认 + studio/sunset/night）、`gallery`、`product`、`street`；固定相机 1280×720 |
| M9A-04 | 运行方式 | 复用 `tools/lib/preview.mjs` + Playwright；替换 dist 场景截图；CI 在现有截图步骤后执行回归 |
| M9A-05 | Lint 规则 | 节点/材质命名 snake_case；重复 id；悬空 parent/material/asset 引用；未使用材质；空/单关键帧动画轨道；可选 GLB 预算（面数/纹理/绘制） |
| M9A-06 | 诊断码 | `GL9001` 命名、`GL9002` 引用、`GL9003` 未使用、`GL9004` 动画、`GL9005` 预算；severity error/warning；存在 error → exit 1 |
| M9A-07 | CLI | `gloaming lint <scene.json|scene.cs> [--json] [--strict] [--budget <glb>]`；`--strict` 时 warning 也 exit 1 |
| M9A-08 | 测试 | Lint 规则单测、CLI 测试、基线对比/`--update` 测试、CI 回归 |
| M9A-09 | 依赖/SPDX | 新增工具/CLI/测试进 SPDX（预计 +3~4）；无新依赖 |
| M9A-10 | 停止条件 | 基线不可复现、diff 误报未定位、Lint 规则误报/漏报、`--strict` 语义不一致 → 停止 |

## 4. 数据流

```text
场景/预设 → GLB → 固定相机截图 → 与 tests/visual-baselines 比较（≤2%）
scene.json/.cs → lint 规则 → 诊断（GL9001–GL9005）→ text/json → exit code
```

## 5. 需要回答

```text
M9A-01=A … M9A-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- `tools/asset-visual-check.mjs` 已有固定相机与 PNG diff；M9-A 抽出可复用截图/比较逻辑，新增基线对比与 `--update`。
- 现有 CI 的 lighting/template 截图是自 diff；M9-A 改为对提交基线比较，保留非黑屏检查。
- Lint 复用 `SceneValidator`/`GltfExporter` 的诊断模型与 CLI 文本/JSON 输出。
- 预算部分复用 `Budget.GlbBudgetAnalyzer`，`--budget <glb>` 可选；无 GLB 时跳过预算规则。