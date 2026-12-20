# M2-A TypeScript 类型生成契约 v0.1

> 状态：**已确认并实施（2026-12-08，T01–T08 全部确认）**
> 上游：PRD F8、ADR-8、`schemas/scene.schema.json`、M1 canonical sample
> 分支：`m2-a-scene-types`
> 估算：24h（F8 raw 20h + 20% buffer）

## 1. 目标

把 Schema 与节点 ID 从“文档约定”变成运行时/编辑器可消费的生成物：

```text
schemas/scene.schema.json
  → packages/scene-types/src/generated/scene.ts

samples/InteriorScene/interior.scene.json
  → packages/scene-types/src/generated/interior.ts
  → 运行时 TS 类型与节点/材质 ID 常量
```

M2-A 不修改 runtime 渲染行为，也不创建 WebView2 窗口。

## 2. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| T01 | 包位置/名称 | 新建 `@gloaminglegend/scene-types`，目录 `packages/scene-types` |
| T02 | 生成器 | Node 24 脚本 + 锁定版本 `json-schema-to-typescript`；不手写生成器 |
| T03 | 生成输出 | `scene.ts`（类型）+ `interior.ts`（场景/节点/材质 ID）+ `index.ts` 显式导出 |
| T04 | ID 范围 | M2-A 只生成 canonical `interior`；未来多场景通过 `scenes.generated.json` 配置扩展 |
| T05 | 生成物策略 | 生成物提交 Git；CI 重生成后 `git diff --exit-code` 必须为 0 |
| T06 | TS 消费方式 | 纯类型 + `as const` 常量；不依赖 runtime、three.js 或 DOM |
| T07 | 兼容性 | TS strict、ESM、`types`/`exports` 声明；不引入运行时依赖 |
| T08 | 切片边界 | 不做 WebView2 热重载、WebGPU、运行时 import、场景编辑器 |

回复“全部确认”即采用 T01–T08；也可按编号修改。

## 3. 包契约

```text
packages/scene-types/
  package.json
  tsconfig.json
  src/index.ts
  src/generated/scene.ts
  src/generated/interior.ts
```

`package.json`：

- `name: "@gloaminglegend/scene-types"`
- `type: "module"`、`private: false`
- exports `.` → `dist/index.js` / `dist/index.d.ts`
- 无 runtime dependencies；生成器工具作为 devDependency 锁定版本
- author 使用 D21 短署名（QQ + GitHub URL）

## 4. 生成类型

从 JSON Schema 2020-12 生成至少：

```ts
export interface SceneDocument { schemaVersion: 1; id: string; name: string; nodes: SceneNode[]; materials: Material[]; environment: EnvironmentSettings; }
export interface SceneNode { id: string; name: string; kind: NodeKind; parentId?: string; transform?: Transform; geometry?: GeometryRef; materialId?: string; light?: LightSettings; camera?: CameraSettings; tags?: string[]; opaque?: boolean; anchors?: Anchor[]; slots?: SlotReference[]; }
export type NodeKind = "group" | "mesh" | "light" | "camera" | "anchor";
// GeometryRef / Material / LightSettings / CameraSettings / EnvironmentSettings / Anchor / SlotReference 同样生成
```

约束：

- 与 Schema 的 enum、required、oneOf、additionalProperties=false 对齐。
- 生成文件第一行必须标注 `AUTO-GENERATED — DO NOT EDIT`，并附 SPDX 头。
- 空默认值/optional 字段与 Schema 一致，不手写第二套接口。
- 生成器失败必须非零退出，不能写出半文件；输出使用 LF、UTF-8、无 BOM。

## 5. 场景 ID 常量

从 `samples/InteriorScene/interior.scene.json` 生成：

```ts
export const interiorSceneId = "interior" as const;
export const interiorNodeIds = {
  room: "room",
  floor: "floor",
  // ...
} as const;
export type InteriorNodeId = typeof interiorNodeIds[keyof typeof interiorNodeIds];

export const interiorMaterialIds = { linen: "linen", ... } as const;
export type InteriorMaterialId = ...
```

- key 和 value 都来自 canonical scene 的稳定 id，按 key ordinal 排序。
- 不生成 display name，不把中文名当引用。
- 重复 ID 在生成前即失败。
- 多场景扩展格式：`tools/scene-types.config.json` 的 `scenes[]`，M2-A 只登记 interior。

## 6. 生成器与构建

```text
npm run generate:types
npm run build --prefix packages/scene-types
```

根 `package.json` 增加：

```json
"generate:types": "node tools/generate-scene-types.mjs"
```

生成器要求：

1. 读取 Schema 与 scene 文件，校验 JSON 可解析。
2. 拒绝不支持的 Schema 关键字（例如未知 `$ref` 目标），明确退出码 1。
3. 使用临时文件 + move，任一输出失败不留下半文件。
4. 生成文件顺序、格式、换行、缩进固定；同输入两次字节一致。
5. 运行时不引用 Node/生成器。

## 7. 测试与 CI

| 类别 | 必须覆盖 |
| --- | --- |
| 生成 | 两份 canonical 输出、重复运行字节一致、LF/BOM |
| Schema 对齐 | required/enum/oneOf 的 TS 类型可被 strict fixture 使用 |
| ID | interior 全部节点/材质 ID；重复 ID 失败；排序稳定 |
| 构建 | `tsc` 0 error / 0 warning |
| CI diff | 重生成后 `git diff --exit-code -- packages/scene-types/src/generated` |
| 类型消费 | 测试 fixture import `SceneDocument`、`interiorNodeIds` 并通过 `tsc --noEmit` |
| 边界 | 生成器失败不破坏已有 generated 文件 |

CI 步骤：

```text
npm ci --prefix packages/scene-types
npm run generate:types
git diff --exit-code -- packages/scene-types/src/generated
npm run build --prefix packages/scene-types
npm run typecheck:examples
```

## 8. 交付物

- `packages/scene-types/` 源码与生成物。
- `tools/generate-scene-types.mjs` + config。
- 测试/示例类型 fixture。
- README 的 TypeScript 使用片段。
- M2-A 验收报告与 CI artifact。

## 9. 偏离与后置

| ID | 内容 |
| --- | --- |
| D-M2A-01 | M2-A 只生成 interior 场景 ID；多场景配置后续扩展 |
| D-M2A-02 | 不生成运行时 schema validator；校验仍由 C#/JSON Schema 工具负责 |
| D-M2A-03 | 不把 generated 文件注入 runtime 公共 API；M2-B 再决定消费方式 |
| D-M2A-04 | 不包含 WebView2/WebGPU/编辑器 |

## 10. 停止条件

- Schema 无法生成稳定的 oneOf/required 类型：停止并报告 Schema 与生成器限制，不手写替代类型。
- 生成结果不可重复或需要手工修补 generated 文件：停止。
- 需引入 runtime/three.js/DOM 依赖才能生成：另立决策。
- 用户要求多场景或生成器插件系统：另开切片。