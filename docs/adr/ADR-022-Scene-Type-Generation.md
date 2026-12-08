# ADR-022：Scene Schema 生成 TypeScript 类型包

- 状态：已接受
- 日期：2026-12-08
- 对应功能：F8
- 详细契约：[M2-A 类型生成契约](../milestones/M2-A-Type-Generation-Contract-v0.1.md)

## 背景

M1 的 canonical JSON Schema 是场景交换契约，但运行时和编辑器尚未获得可编译的 TypeScript 类型与稳定节点 ID。手写类型必然漂移，运行时反射又违背 TypeScript 编译期保障目标。

## 决策

1. 新建 `@gloaminglegend/scene-types`，不把生成类型塞进 runtime 公共 API。
2. 使用锁定版本 `json-schema-to-typescript` 从 `schemas/scene.schema.json` 生成 `SceneDocument` 等类型。
3. 从 canonical interior 场景生成 lowerCamel ID 常量：`interiorSceneId`、`interiorNodeIds`、`interiorMaterialIds`。
4. 生成物提交 Git；CI 重新生成并以 `git diff --exit-code` 检查漂移。
5. 生成器使用临时文件原子替换，重复 ID 或生成失败不留下半文件。
6. M2-A 只支持 interior，多场景通过 `tools/scene-types.config.json` 后续扩展。
7. 包零 runtime dependency，TS strict + ESM + declarations。

## 后果

- M2-B 的 WebView2 viewer 与 M2-C 的 WebGPU 代码可以引用同一类型/ID 常量。
- Schema 变更必须同步生成物；未同步的 PR 在 CI 失败。
- Generated 文件不得手改；修复根因在 Schema 或生成器。
- 不改变 runtime API、canonical JSON 或 GLB 字节。