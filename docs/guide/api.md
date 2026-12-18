# API 参考

本文覆盖 runtime、CLI、Scene JSON 与 MCP 四部分；完整字段以
`schemas/scene.schema.json` 与源码为准。

## 1. Runtime（`@gloaminglegend/runtime`）

### createExperience

```ts
import { createExperience } from "@gloaminglegend/runtime";

const experience = await createExperience({
  container: document.querySelector("#viewport")!,
  sceneUrl: "/scenes/interior/interior.glb",
  quality: "high",            // high | medium | low
  backend: "auto",            // auto | webgpu | webgl2
  cameraNodeId: "camera-main",
  controls: true,
  onNodePick: (nodeId) => console.log(nodeId),
  onMeasure: (result) => console.log(result.distance),
});
```

### Experience

| 成员 | 说明 |
| --- | --- |
| `scene` / `camera` / `renderer` | three.js 场景、当前相机、渲染器 |
| `stats` | `{ fps, frameTimeMs, firstFrameMs, drawCalls, triangles, ... }` |
| `backend` / `fallbackReason` | `webgpu` / `webgl2` 与回退原因 |
| `setSelection(ids)` | 用 BoxHelper 显示选中节点 |
| `setQuality(q)` | 切换质量档（DPR/阴影） |
| `applyLighting(update)` | 运行时更新环境与灯光 |
| `animation` | `AnimationController`：play/pause/resume/seek/stop |
| `viewport` | `ViewportController`：书签、测量、剖切 |

### ViewportController

```ts
const bookmark = experience.viewport.captureBookmark(1);
experience.viewport.applyBookmark(bookmark);
experience.viewport.beginMeasure();      // 两次点击后 onMeasure 回调
experience.viewport.setSection({ enabled: true, axis: "x", offset: 0, flip: false });
```

书签：`{ slot: 1..9, position: [x,y,z], target: [x,y,z], fov? }`；
剖切：单平面 `x|y|z`、`offset` 限制在 `[-10, 10]`；测量结果单位米。

## 2. CLI（`gloaming`）

| 命令 | 用途 |
| --- | --- |
| `validate <scene> [--format text\|json]` | 语义校验，退出码 0/1 |
| `inspect <scene> --output <json>` | 输出 canonical JSON 与 SHA-256 |
| `build <scene> --output <glb>` | 导出 GLB（可选 `--diagnostics`） |
| `watch <scene> --output <glb>` | 监听变化并重建 |
| `designer write\|ids <scene.cs>` | Designer 写回 / 识别 designer 节点 |
| `asset import\|list\|verify\|optimize\|textures\|variant` | 资产库 |
| `blender probe\|run\|batch` | Blender 无头服务 |
| `lighting preset <scene> --preset <studio\|sunset\|night>` | 光照预设 |
| `template list\|new <id>` | Starter 模板 |
| `lint <scene> [--json] [--strict] [--budget <glb>]` | 场景规则检查 |
| `migrate <scene.json> [--in-place]` | Schema 迁移 |
| `edit <scene.json> --ops <file> --expected-sha256 <sha>` | 场景字段编辑 |
| `snapshot list\|create\|restore` | 快照中心 |
| `audit append\|list` | 命令审计 |
| `guard verify\|rebuild-check` | 产物护栏 |
| `budget <glb> --output <json>` | 结构预算 |

退出码：`0` 成功、`1` 语义失败、`2` 参数/环境错误、`3` 预算警告。

## 3. Scene JSON（Schema v1）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `schemaVersion` | int | 当前为 `1`；缺失/0 视为 legacy v0 自动迁移 |
| `id` / `name` | string | 场景标识与显示名 |
| `nodes[]` | array | `id/name/kind` + 可选 parentId/transform/geometry/material/light/camera 等 |
| `materials[]` | array | `id/name/baseColor/metallic/roughness/emissive/alpha` |
| `environment` | object | backgroundColor/ambientColor/ambientIntensity/toneMapping/exposure/preset |
| `animations[]` | array | `id/name/duration/tracks[]`（translation/rotation/scale 关键帧） |

完整 Schema：[`schemas/scene.schema.json`](../../schemas/scene.schema.json)。

## 4. MCP

MCP 服务暴露 5 个工具：`scene_describe` / `scene_mutate` / `scene_lint` /
`scene_screenshot` / `scene_budget`。参数、错误码与客户端配置见 [MCP 服务文档](../mcp.md)。

## 5. 错误码

- `GL1xxx`：Scene 校验（JSON、必需字段、引用、变换、几何、材质、灯光、相机、环境）。
- `GL2xxx`：CLI/执行（IO、导出、C# 输入/宿主/超时、watch）。
- `GL3xxx`：快照与护栏；`GL6xxx`：资产；`GL7xxx`：扩展；`GL8xxx`：纹理；`GL9xxx`：Lint。
- `BLxxxx`：Blender worker/recipe；`GLRxxxx`：runtime；`GLMCPxxxx`：MCP 工具。

常见错误与处理见 [FAQ](faq.md)。