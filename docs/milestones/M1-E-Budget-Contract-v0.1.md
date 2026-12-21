# M1-E 预算报告实现契约 v0.1

> 状态：**已确认（2026-12-07，B01–B08 全部确认）**
> 上游：PRD F7、D11、D14、M1-D 运行时
> 分支：`m1-e-budget`
> 估算：25h；独立 PR。

## 1. 目标

让预算从“事后看 DevTools”变成可复现构建步骤：

```text
GLB + 可选 runtime stats
  → 结构指标解析
  → 预算报告 JSON
  → 阈值告警/退出码
  → CI artifact 与回归
```

F7 验收目标：draw calls、三角形、纹理内存、首帧数据可见；预算超限构建返回警告码；结构指标与真机/浏览器实测偏差 <15%。

## 2. 需要拍板的决策

| ID | 决策 | 推荐 |
| --- | --- | --- |
| B01 | CLI 入口 | 新增 `gloaming budget <scene.glb>`，不改写现有 build 的退出语义 |
| B02 | 默认阈值 | `interactive` 画像（M11-D / D28）：draw calls 1,500；三角形 1,500,000；纹理 256 MiB；首帧实测 3000ms；另提供 `low`（≤300 calls / 300k tris / 64 MiB）与 `cinematic`（4000 / 4M / 512 MiB）；`--profile` 选择，单项 CLI 覆盖优先 |
| B03 | 超限退出码 | 仅 `budget` 返回 3（成功生成报告但预算警告）；build/validate 保持 0/1/2 |
| B04 | 精度验收 | draw calls/三角形/纹理内存与 M1-D 浏览器 stats 对比 ≤15%；首帧用实测值，不用启发式冒充真值 |
| B05 | 首帧估算 | 无 runtime stats 时只输出 `firstFrameEstimateMs` 并标记 `uncalibrated`，不触发硬告警；有实测时按 3000ms 告警 |
| B06 | 纹理支持 | M1-E 解析 PNG/JPEG 宽高并估解码内存；KTX2/外部未声明格式标记 `unsupported`，不伪造数值 |
| B07 | 报告格式 | `budget.schemaVersion = 1`，UTF-8/LF/2 spaces；同输入同参数字节一致 |
| B08 | 切片边界 | 不做资产优化、不做 WebGPU 预算、不做编辑器历史趋势；F7 单切片关闭 |

回复“全部确认”即采用 B01–B08；也可按编号修改。

## 3. CLI 契约

```text
gloaming budget <scene.glb> --output <budget.json>
    [--runtime-stats <runtime-stats.json>]
    [--profile interactive|low|cinematic]
[--max-draw-calls 1500]
    [--max-triangles 1500000]
    [--max-texture-mib 256]
    [--max-first-frame-ms 3000]
```

- 输入必须是 `.glb`；JSON/C# 场景需要先 build。
- `budget` 不修改 GLB。
- 报告写入沿用同目录临时文件 + 原子替换；失败不破坏上一份成功报告。
- 成功且无警告：退出 0。
- 成功但存在预算警告：退出 3，stdout 仍输出完整摘要与报告路径。
- 输入缺失、GLB 非法、JSON 输出失败：退出 1/2，沿用现有语义。
- `build/validate/watch` 不改变行为；预算步骤在 CI 中显式调用。

## 4. 指标定义

### 4.1 Draw calls（结构估算）

- 默认场景根下遍历 node 层级。
- 每个引用了 mesh 的 node，其 mesh 的每个 primitive 计 1 次 draw call。
- 同一 mesh 被多个 node 引用时按实例重复计数。
- 不含相机/灯光可视化辅助、编辑器 gismo、浏览器内部 render pass。
- 与 three.js `renderer.info.render.calls` 的区别：静态结构值不包含 culling/shadow pass；CI 用固定相机与全可见样例验收。

### 4.2 Triangles

- 对每个 mesh instance 和 primitive 求和。
- 支持 mode `TRIANGLES`；先只对索引或非索引三角形计算。
- 非三角形 primitive 标记 `unsupportedPrimitiveModes`，不计入总数，并在报告中列出。
- 单位：三角形数量，不包含线/点。

### 4.3 Texture memory

- 从 GLB JSON 的 images/textures/samplers 与 bufferViews 追踪图像。
- PNG/JPEG 解析像素宽高；估算解码内存：

```text
width × height × channels × 4 bytes × 1.34 mip factor
```

- `channels`：M1-E 采用读取图像头部（灰度/RGB/RGBA）能确定的通道数；无法确定时保守按 RGBA 4。
- 不含 GPU 对齐、驱动私有格式与 render target；报告字段名必须表达“estimated”。
- KTX2、外部 URI 或无法解析图像：`textureMemory.status = "unsupported"`，不静默按 0 计。

### 4.4 First frame

- runtime stats 增加 `firstFrameMs`：从 `createExperience` 开始到首次真实 renderer render 完成。
- runtime stats 增加 `textureBytes`：从已加载材质的 map 图像宽高估算，字段明示估算。
- 有 `--runtime-stats` 时，报告写 `measuredFirstFrameMs` 并按其检查 3000ms 阈值。
- 无 runtime stats 时，基于 GLB 字节、三角形、纹理估一个参考值：

```text
firstFrameEstimateMs =
  50 + triangles / 1000 * 0.5 + drawCalls * 0.1 + textureMiB * 1.0
```

- 上述估算只用于构建期预警，状态为 `uncalibrated`，不得通过 3000ms 硬门槛；正式 F7 验收使用浏览器实测值。

## 5. 报告 JSON

```json
{
  "schemaVersion": 1,
  "scene": "interior",
  "input": "artifacts/interior.glb",
  "bytes": 20548,
  "counts": {
    "nodes": 10,
    "meshes": 3,
    "materials": 3,
    "textures": 0,
    "drawCalls": 3,
    "triangles": 542
  },
  "textureMemory": {
    "status": "estimated",
    "estimatedBytes": 0,
    "estimatedMib": 0
  },
  "firstFrame": {
    "status": "uncalibrated",
    "estimateMs": 50.4,
    "measuredMs": null,
    "targetMs": 3000
  },
  "budgets": {
    "drawCalls": { "actual": 3, "max": 1500, "status": "pass" },
    "triangles": { "actual": 542, "max": 1500000, "status": "pass" },
    "textureMemory": { "actualMib": 0, "maxMib": 256, "status": "pass" },
    "firstFrame": { "status": "waiting-for-measurement" }
  },
  "warnings": [],
  "measuredComparison": null
}
```

- 存在 runtime stats 时追加：

```json
{
  "measuredComparison": {
    "drawCalls": { "estimated": 3, "measured": 3, "deviationPercent": 0, "status": "pass" },
    "triangles": { "estimated": 542, "measured": 542, "deviationPercent": 0, "status": "pass" },
    "textureMemory": { "estimatedBytes": 0, "measuredBytes": 0, "deviationPercent": 0, "status": "pass" }
  }
}
```

- 偏差定义：`abs(estimated - measured) / max(measured, 1) × 100`。
- 任一可用指标偏差 >15%：预算警告 `GLBUDGET_ACCURACY`，退出 3。
- 报告属性顺序、数组顺序、浮点格式固定；不得包含时间戳、机器名、绝对路径或哈希以外的不稳定信息。

## 6. 诊断码

| code | 含义 | 退出 |
| --- | --- | --- |
| GLB1001 | GLB 容器/JSON 解析失败 | 2 |
| GLB1002 | 不支持的 primitive mode | 3（警告） |
| GLB1003 | 纹理尺寸无法估算 | 3（警告） |
| GLB2001 | draw calls 超预算 | 3 |
| GLB2002 | 三角形超预算 | 3 |
| GLB2003 | 纹理内存超预算 | 3 |
| GLB2004 | 首帧实测 P95/单次预算超标 | 3 |
| GLB2005 | 估算与实测偏差 >15% | 3 |

## 7. Runtime stats 扩展

新增字段，不破坏既有字段：

```ts
export interface RuntimeStats {
  // existing...
  firstFrameMs: number;
  textureBytes: number;
}
```

- `firstFrameMs` 记录首个完整 render 的耗时，不一致时保留最近一次场景初始化值。
- `textureBytes` 从场景材质纹理的 source.data 尺寸估算，不读取 GPU 驱动私有数据。
- E2E 将 JSON 写入 `artifacts/m1-e/runtime-stats.json`；预算命令读取它。

## 8. 验收矩阵

| 类别 | 必须覆盖 |
| --- | --- |
| GLB 解析 | 有效 GLB、坏 magic/长度/JSON、空 scene、默认 scene 索引 |
| Draw calls | box/plane/sphere 三个样例；同 mesh 多实例；父子 node；不可见/无 mesh |
| Triangles | indexed/non-indexed、mode triangles、非三角形标记 |
| Texture | 无纹理、PNG RGBA、JPEG、未知尺寸、外部 URI、KTX2 unsupported |
| 首帧 | 无 stats 时 uncalibrated；有 stats 时 measured |
| 阈值 | 每项刚好等于上限、超一单位、全部 CLI 覆盖 |
| 精度 | sample 结构 drawcalls/triangles 与 M1-D Playwright stats 偏差 ≤15% |
| 报告 | JSON Schema/字段、确定性字节、原子替换、旧报告保留 |
| CLI | 0/3/1/2、stdout/stderr、输入输出同路径拒绝 |
| 回归 | 全部 M1-A/B/C/D 测试、AOT、watch、GLB hash 不变 |

SceneModel 分支覆盖率门槛保持 ≥80%；新增预算库与 CLI 分支覆盖目标 ≥80%，关键失败路径必须有真实 GLB fixture，不能只 mock。

## 9. CI

1. 构建 `interior.glb`。
2. viewer Playwright 生成含 `firstFrameMs`/`textureBytes` 的 runtime stats。
3. `gloaming budget artifacts/first.glb --output artifacts/budget.json --runtime-stats ...`。
4. 断言 sample 预算通过，结构/实测偏差 ≤15%。
5. 上传 `budget.json`、预算日志、runtime stats、已有全部 M1 证据。
6. AOT 与 watch 回归保持全绿。

## 10. 偏离与后置

| ID | 内容 |
| --- | --- |
| D-M1E-01 | 不做历史趋势（F13/M9）；只做单次报告 |
| D-M1E-02 | 不做纹理压缩/优化，只报告 |
| D-M1E-03 | WebGPU 预算与双路径对比留给 M2/F31 |
| D-M1E-04 | 首帧静态估算不冒充真机测量；硬门槛仅用 runtime stats |
| D-M1E-05 | 预算不进入 canonical JSON 或 GLB；报告是独立 artifact |
| D-M1E-06 | CI SwiftShader 首帧仅做 30s 功能 smoke；产品默认 3000ms 阈值不变，真实 60fps/首帧基准需在基准机单独验收 |

## 11. 停止条件

- 无法从 GLB 结构稳定复算 draw calls/triangles，或与 runtime stats 偏差 >15% 无法解释：停止，不交付假预算。
- 纹理内存只能输出 0 或未知却标 pass：停止。
- budget 命令破坏已有 build/validate/watch 退出码或确定性：停止。
- 引入 WebGPU、资产优化、编辑器趋势图：另开切片。