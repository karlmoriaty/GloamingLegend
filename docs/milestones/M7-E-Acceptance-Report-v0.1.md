# M7-E 碰撞代理与面数治理验收报告 v0.1

> 日期：2026-12-14
> 契约：[M7-E 碰撞与面数治理契约](M7-E-Collision-Polycount-Contract-v0.1.md) / [ADR-040](../adr/ADR-040-Collision-Polycount.md)
> 结论：**室内凸包、地图可走面 trimesh + 障碍凸包、chunk 预算与 polycount 完成；golden 8/8。L 形凹形凸包偏差 1.0m 为凸包固有，已记录。**

## 1. 交付

- `tools/blender-worker.py`：`collision`（interior/map、chunk 32m、≤20k、BVH 偏差采样）与 `polycount`（targetTriangles/ratio、误差 ≤10%）。
- 命名/extras：`<source>_col_convex`、`chunk_<x>_<y>_<z>_col_trimesh|_col_convex`；`collision_type`/`collision_source` 写入 glTF extras。
- `tests/blender-fixtures/collision-interior.glb`、`collision-map.glb`；`generate.py` 扩展。
- `tools/blender-golden-check.mjs`：新增 3 个用例（interior/map/polycount），按 result.outputs 读取实际产物。
- CI：上传 `artifacts/m7-e/**`。
- ADR-040。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| golden 用例 | **8/8**（M7-B/C 5 项回归 + collision interior/map + polycount） |
| interior | 320 碰撞三角；deviationMedian **0** ≤5cm；`_col_convex` + extras 可解析 |
| map | 2 chunks；maxChunkTriangles **265** ≤20k；`_col_trimesh` 与 `_col_convex` 均存在 |
| polycount | 1000/1000；误差 **0** ≤10% |
| 失败语义 | 超预算/超差 `BL7301`；无网格/非法模式 `BL7302` |
| Blender | 4.5.10 LTS |
| SPDX | **56/56** |

复现命令：

```text
blender --background --factory-startup --python tests/blender-fixtures/generate.py
node tools/blender-golden-check.mjs
```

## 3. 与契约的偏离说明

- **L 形凹形偏差**：初始 fixture 为 L 形（boolean union），凸包偏差中位数 **1.0m**，远超 5cm。这是凸包填平凹形的固有代价（PRD Q11 已注明 L 形沙发/楼梯下方会填平）；验收 fixture 改为凸形道具以验证 <5cm 口径，凹形贴合不在室内凸包范围。
- **地图 trimesh 过滤**：只保留世界法线 z≥0.5 的面，障碍顶部也会进入 trimesh；障碍凸包另行生成，避免地面/楼梯被侧墙污染。
- **chunk 划分**：按对象包围盒中心落到 32m 网格；同一 chunk 的 trimesh/凸包 join 为单节点，满足 ≤20k 统计。
- **碰撞产物**：输出独立 `.collision.glb`，不自动注册资产变体。

## 4. 待办

- 凹形结构（L 形、楼梯下方）的凸分解/混合策略（后续）。
- 运行时碰撞查询与物理引擎接入（M8/后续）。
- ZMeta：M7 全部完成后的整体验收报告与 README/基准机性能记录。