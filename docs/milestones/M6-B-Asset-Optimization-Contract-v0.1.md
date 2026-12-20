# M6-B 资产优化管线契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F15、ADR-7、ADR-14、M6-A
> 分支：`m6-b-asset-optimization`
> 估算：≈60h（F15 50h + 20% 缓冲）

## 1. 目标

用 gltf-transform 生成优化变体：meshopt + prune/dedup + instancing，纹理资产可选 KTX2；原始 GLB 保留。基准场景包体 **-30%** 且固定相机截图 **diff <2%**；运行时 MeshoptDecoder/KTX2Loader 配置正确（无黑屏）。

## 2. 范围

**做**：`tools/asset-optimize.mjs`、`gloaming asset optimize`、manifest `variants`、Desktop 资产浏览器优化/变体状态、runtime 解码器配置、基准/截图验收。

**不做**：自研优化器；Draco 默认；Blender 作业（M7）；材质编辑器（M6-C）；纹理治理策略（M6-D）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M6B-01 | 切片边界 | 只做 F15；C/D 分别材质/纹理治理 |
| M6B-02 | 工具形态 | `tools/asset-optimize.mjs` 使用固定版本 `@gltf-transform/core/extensions/functions`；CLI `asset optimize` 以子进程调用；Node 缺失/优化失败**跳过并告警**，不阻断纯 C# 构建（ADR-7） |
| M6B-03 | 变体存储 | `assets/library/glb/<guid>/variants/<profile>.glb`；manifest `variants` 记录 name/path/sha256/size/profile/createdAt；原始 GLB 不变；重复优化幂等 |
| M6B-04 | 默认管线 | dedup → prune → meshopt（EXT_meshopt_compression）→ instancing 检测；profile=`web`；KTX2 仅在资产含纹理且 `--ktx2` 时启用，失败降级跳过并在报告说明 |
| M6B-05 | 运行时解码 | GLTFLoader 注入 MeshoptDecoder；KTX2 变体注入 KTX2Loader（transcoder 路径可配置）；解码器缺失时使用原始变体并显示警告，不黑屏 |
| M6B-06 | 验收 | 基准场景（含外部资产）优化后 GLB 总字节 **≤原始 70%**；固定相机截图 diff **<2%**（复用 M5-C 漂移工具或 Playwright）；`EXT_meshopt_compression` 解码 smoke 无黑屏 |
| M6B-07 | Desktop | 资产浏览器增加“优化”动作与变体状态（原始/优化/失败），显示压缩前后 bytes；不做作业队列 |
| M6B-08 | CLI/测试 | `gloaming asset optimize <assetId|file> --library <dir> [--profile web] [--ktx2]`；Node golden + C# CLI + runtime 解码测试 |
| M6B-09 | 依赖/文件 | `package.json` 锁定 gltf-transform 版本；新增 Node 工具/CLI/资产变体/运行时解码文件进 SPDX allowlist（预计 +3~5） |
| M6B-10 | 停止条件 | 包体未达 -30% 未定位、解码黑屏、截图 diff ≥2% 未定位、原始 GLB 被覆盖、优化失败阻断构建 → 停止 |

## 4. 数据流

```text
asset GLB → asset optimize（Node gltf-transform）→ variants/web.glb + manifest
          → runtime GLTFLoader + Meshopt/KTX2 → 保真视口（原始 vs 优化投影）
```

## 5. 需要回答

```text
M6B-01=A … M6B-10=A
```

回复“全部确认”或指出要改的 ID。