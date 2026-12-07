# M1-E 预算报告验收报告 v0.1

> 日期：2026-12-07
> 范围：[M1-E 预算契约](M1-E-Budget-Contract-v0.1.md) / ADR-020
> 结论：**M1-E 完成；M1 仅剩 M1-F 外部几何补偿。**
> PR：https://github.com/karlmoriaty/GloamingLegend/pull/6

## 1. 交付

```text
gloaming budget <scene.glb> --output <budget.json>
    [--runtime-stats <runtime-stats.json>]
    [--max-draw-calls 150] [--max-triangles 500000]
    [--max-texture-mib 128] [--max-first-frame-ms 3000]
```

- GLB 结构分析：draw calls、三角形、节点/mesh/material 计数。
- PNG/JPEG 纹理解码内存估算；KTX2/外部 URI/损坏图像标记 `unsupported`，不伪装 pass。
- 首帧结构估算始终标记 uncalibrated；有 runtime stats 时使用真实 `firstFrameMs`。
- 预算超限或结构/实测偏差 >15% 返回退出码 3，报告仍原子写出。
- `build/validate/watch` 的退出语义不变。

## 2. 本地验收

| 项目 | 结果 |
| --- | --- |
| 全量 .NET 测试 | **370/370** |
| Budget.Tests | **27/27** |
| Budget 行覆盖率 | **98.45%** |
| Budget 分支覆盖率 | **84.52%** |
| runtime Vitest | **7/7** |
| Playwright Chromium + WebGL2 | **1/1** |
| SPDX allowlist | **7/7** |
| GLB | 20548 bytes，SHA-256 `7cf84d63e36e80e29a3ad8d26fd59efb3a65e1fea8d9d6f5a2e093126eff15a2` |

真实预算结果：

| 指标 | 结构估算 | 浏览器实测 | 偏差 | 结果 |
| --- | ---: | ---: | ---: | --- |
| draw calls | 3 / 150 | 3 | 0% | pass |
| triangles | 542 / 500000 | 542 | 0% | pass |
| texture bytes | 0 | 0 | 0% | pass |
| first frame | uncalibrated estimate | 105.40ms / 3000ms | n/a | pass |

无预算警告，`budget` 退出 0；`--max-draw-calls 2` 的真实警告退出为 3。

## 3. 测试覆盖

- 有效/损坏 GLB、版本/长度错误、JSON 损坏、越界 scene/node/mesh、节点环。
- 索引/非索引三角形、非三角形 primitive 警告、缺失 POSITION。
- PNG 五种 color type、JPEG SOF、缺失 texture source、越界 bufferView、KTX2/外部 URI unsupported。
- 阈值边界、所有 CLI 覆盖参数、实测首帧与偏差 >15% 告警。
- 报告确定性、原子写入、无 warning 与 measured 分支。
- CLI black-box：结构值、实测对比、退出码 0/3、帮助与版本署名。
- 既有 M1-A/B/C/D、AOT 与 watch 全量回归。

## 4. CI

CI 在干净 Windows runner 上执行：

1. 全量 .NET 测试并强制 SceneModel 与 Budget 分支覆盖率 ≥80%。
2. SPDX 7 文件 allowlist。
3. Chromium WebGL2 E2E，输出 `artifacts/m1-e/runtime-stats.json`。
4. `gloaming budget artifacts/first.glb` 读取 stats，断言 3 draw calls、542 triangles、偏差 ≤15%。
5. AOT CLI 再次执行 budget；上传 `budget.json`、`aot-budget.json`、截图、stats、TRX、日志和 GLB。
6. 最终运行日志/URL 记录在 PR #6 与 `m1-e-evidence` artifact。

## 5. 与 PRD 的偏离

| ID | 内容 |
| --- | --- |
| D-M1E-01 | 无历史趋势；留给 F13/M9 |
| D-M1E-02 | 只报告，不做纹理压缩/资产优化 |
| D-M1E-03 | 无 WebGPU 预算；留给 M2/F31 |
| D-M1E-04 | 静态首帧公式不冒充真机；门槛只用 runtime 实测 |
| D-M1E-05 | 预算不进入 canonical JSON/GLB |
| D-M1E-06 | CI 的 SwiftShader 首帧只做 30s 功能 smoke；产品默认阈值仍为 3000ms，真实基准机验收需单独执行 |

无新增计划外偏离。正式 60fps 基准机验收仍属于 M1 退出后的完整性能体系，不以 headless SwiftShader FPS 冒充。

## 6. 风险

- 结构 draw calls 不含 culling/shadow pass；跨场景可能超过 15% 容差，必须按报告比较项解释。
- 纹理内存是像素级估算，不含 GPU 对齐和驱动私有格式。
- KTX2 在 M1-E 为 unsupported；纹理优化/压缩属于 M6。
- CI budget 依赖 M1-D runtime stats，若 viewer 失败则预算实测步骤不会通过。