# M2-A TS 类型生成验收报告 v0.1

> 日期：2026-12-08
> 契约：[M2-A Type Generation](M2-A-Type-Generation-Contract-v0.1.md) / ADR-022
> 结论：**M2-A 完成；M2-B WebView2 与 M2-C WebGPU 待开始。**

## 1. 交付

- `packages/scene-types`：`@gloaminglegend/scene-types`。
- `scene.ts`：由 JSON Schema 生成 `SceneDocument`、`SceneNode`、`Geometry`、`Material`、`Light`、`Camera`、`Environment` 和 enum 别名。
- `interior.ts`：`interiorSceneId`、`interiorNodeIds`、`interiorMaterialIds` 及派生类型。
- `tools/generate-scene-types.mjs`：原子生成、重复 ID 拒绝、可配置输入输出。
- 严格类型消费 fixture：`tests/scene-types/consumer.ts`。

## 2. 验收

| 项目 | 结果 |
| --- | --- |
| `npm run generate:types` | 通过，输出可重复 |
| `npm run build --prefix packages/scene-types` | 0 error / 0 warning |
| `npm run typecheck:examples` | 通过 |
| Node/Vitest | **11/11**（runtime 7 + scene-types 4） |
| 生成物 | LF、UTF-8、SPDX/AUTO-GENERATED 头 |
| interior 节点 ID | 10 个，按 ordinal 排序生成 |
| interior 材质 ID | 3 个 |
| 重复节点 ID | 生成器退出非零且无 generated 半文件 |
| 生成 diff | CI 重生成后 `git diff --exit-code` |
| 回归 | M1 .NET 374、runtime 7、WebGL smoke 保持通过 |

CI 最终结果记录在 PR #9 与 `m2-a-evidence` artifact。

## 3. 与契约/PRD 的偏离

- M2-A 只生成 canonical `interior` 场景 ID；多场景配置留到后续。
- 不生成运行时 JSON Schema validator；校验仍由 C#/独立工具负责。
- 不把 types 包注入 runtime 公共 API；M2-B 再决定消费方式。
- 无 WebView2/WebGPU/编辑器实现；均按 M2-B/M2-C 分开交付。

## 4. 风险

- Schema 变更必须同步生成物，CI diff 会阻止漂移。
- `json-schema-to-typescript` 对后续新增关键字可能有限制；新增 A 级 Schema 关键字先做生成器兼容验证。
- 当前 generated 文件提交在仓库中，代码审查会看到较大 diff；这是刻意选择以保证可 review。