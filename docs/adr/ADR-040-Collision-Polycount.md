# ADR-040：碰撞代理与面数治理

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F30（M7-E）
- 契约：[M7-E 碰撞与面数治理契约](../milestones/M7-E-Collision-Polycount-Contract-v0.1.md)

## 背景

M7 前四片交付了配方、LOD、烘焙与编排，但还没有碰撞代理与按预算减面。F30 要求：室内凸包、地图「可走面 trimesh + 障碍凸包」混合、每 chunk 碰撞三角 ≤20k、目标面数误差 <10%，并让代理可被运行时按命名/extras 直接引用。

## 决策

1. **碰撞配方**：`collision`，`params.mode=interior|map`；室内对每个视觉 mesh 生成凸包；地图按 `chunkSize`（默认 32m）分组，朝上可走面生成 trimesh（Decimate 5%），其余生成凸包。
2. **命名/元数据**：`<source>_col_convex`（室内）与 `chunk_<x>_<y>_<z>_col_trimesh|_col_convex`（地图）；对象自定义属性 `collision_type`/`collision_source` 经 `export_extras` 写入 glTF extras。
3. **预算**：地图每组碰撞三角 ≤20k，超限 `BL7301`；室内偏差采样 1000 点到源网格 BVH 的最近距离，中位数 <5cm，超限 `BL7301`；无网格/模式非法 `BL7302`。
4. **面数治理**：`polycount`，`targetTriangles` 或 `ratio`；对全部 mesh 应用 Decimate；实际/目标误差 ≤10%，超差 `BL7301`。
5. **输出**：碰撞输出 `<output>.collision.glb`；polycount 走常规输出；metrics 记录 collisionTriangles/collisionChunks/maxChunkTriangles/deviationMedian/polycountTarget/polycountActual/polycountError。
6. **测试**：`collision-interior.glb`（凸形道具）、`collision-map.glb`（地面 grid + 两障碍）、复用 `lod.glb` 做 polycount；golden 全量 8 例；CI 复用 Blender 4.5.10 缓存。

## 后果

- `tools/blender-worker.py` 新增 `collision`/`polycount`；`tests/blender-fixtures/generate.py` 增加两个碰撞 fixture；`tools/blender-golden-check.mjs` 增加 3 个用例；SPDX 维持 56 文件（无新增脚本）。
- 实测（Blender 4.5.10 LTS）：interior 320 碰撞三角、deviationMedian 0；map 2 chunks、max 265 ≤20k；polycount 1000/1000、误差 0。
- **凸包固有代价**：L 形凹形 fixture 的偏差中位数为 1.0m，远超 5cm；因此室内 <5cm 口径对凸形资产成立，对 L 形/楼梯下方等凹形结构不成立（PRD 已注明凸包会填平凹形）。凹形贴合需地图混合或后续凸分解。
- 地图 trimesh 仅保留朝上面（法线 z≥0.5），避免地面/楼梯被侧面污染；障碍凸包与 trimesh 同 chunk 共存。
- 碰撞产物不自动注册为资产变体；由 M7-D 的 `asset variant add` 按需登记。

## 备选方案

- 室内对凹形资产用 trimesh：成本与查询开销高，违背“室内凸包”决策，放弃。
- 地图全凸包：楼梯/坡道贴合差，放弃。
- 碰撞与视觉网格同文件导出：运行时需按命名过滤，且碰撞会进入渲染，放弃。
- polycount 按对象独立目标：全局预算更符合 F30，放弃。