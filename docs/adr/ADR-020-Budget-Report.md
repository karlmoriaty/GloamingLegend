# ADR-020：预算报告采用结构分析 + 实测对比

- 状态：已接受
- 日期：2026-12-07
- 对应功能：F7，同时服务 D11 性能基准
- 详细契约：[M1-E 预算契约](../milestones/M1-E-Budget-Contract-v0.1.md)

## 背景

PRD 要求预算报告覆盖 draw calls、三角形、纹理内存和首帧；draw calls ≤150，首帧 P95 <3s，并给出阈值告警和 JSON 输出。静态预算不能伪装成真机帧率，纹理显存也无法从文件字节直接得出。

## 决策

1. 新增 `gloaming budget <scene.glb>`，预算独立于 build，不改变现有 0/1/2 退出语义。
2. 结构分析器直接解析 GLB JSON 与访问器计数，确定 draw calls 和三角形。
3. 纹理内存按 PNG/JPEG 像素尺寸估算；KTX2、外部 URI、未知格式标记 unsupported，不伪造 0。
4. 首帧静态公式只标记 uncalibrated；硬阈值仅使用 runtime stats 的实测值。
5. M1-D runtime stats 扩展 `firstFrameMs` 与 `textureBytes`。
6. 结构值与实测偏差 >15% 或任一预算超限时，budget 返回 3；报告仍原子写出。
7. 报告 schemaVersion=1，不包含时间戳、机器名或绝对路径。
8. 预算不进入 canonical JSON、GLB 或 runtime 公共场景数据。

## 结论

- M1 可在 CI 中生成可审查预算 artifact，并真实对比 M1-D 浏览器统计。
- M1-E 不做历史趋势、资产优化或 WebGPU 预算，这些分别属于 F13/M9、M6/F15、M2/F31。
- 若结构值与浏览器统计偏差 >15%，必须解释或修正口径，不允许放宽阈值掩盖。