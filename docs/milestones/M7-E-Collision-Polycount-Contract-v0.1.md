# M7-E 碰撞代理与面数治理契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F30、ADR-10、M7-D
> 分支：`m7-e-collision-polycount`
> 估算：≈48h（F30 40h + 20% 缓冲）

## 0. M7 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M7-A | Blender 探测 / worker / job-result v1 / 进程隔离 | **已完成**（PR #23） |
| M7-B | 归一化、布尔、材质槽清理 | **已完成**（PR #24） |
| M7-C | Decimate LOD 链、UV 烘焙 | **已完成**（PR #25） |
| M7-D | 编排、内容哈希缓存、批处理、失败恢复、变体注册 | **已完成**（PR #26） |
| **M7-E** | 碰撞代理（室内凸包 / 地图混合）与面数治理 | 本契约 |

## 1. 目标

补齐 F30：为视觉网格生成碰撞代理——室内用**凸包**，地图用**可走面 trimesh + 障碍凸包**混合，每 chunk 碰撞三角 ≤20k；并提供按预算自动减面（目标面数误差 <10%）。代理与优化产物以命名约定和 extras 标记，可被运行时直接引用。

## 2. 范围

**做**：`collision`（interior/map 两种模式、chunk 预算、命名/extras）、`polycount`（按目标面数 Decimate）、deviation 采样统计、golden、CI Blender。

**不做**：物理引擎/角色控制、运行时碰撞查询、BVH 构建（three.js/Rapier 侧）、碰撞体手工编辑、地图分块导入工具链。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M7E-01 | 切片边界 | 只做 F30；运行时碰撞查询与物理引擎留 M8/后续 |
| M7E-02 | 碰撞策略 | `mode=interior`：每个视觉 mesh 生成凸包；`mode=map`：朝上可走面 trimesh（Decimate 5–10%）+ 其余障碍凸包 |
| M7E-03 | 输出/命名 | `<output>.collision.glb`；节点 `<name>_col_convex` / `<name>_col_trimesh`；extras `gloamingLegend.collision={type,source}` |
| M7E-04 | chunk 预算 | map 按 `chunkSize`（默认 32m）分组，每组碰撞三角 ≤20k；超预算 `BL7301` |
| M7E-05 | 面数治理 | `polycount` recipe：`targetTriangles` 或 `ratio`；实际/目标误差 ≤10%；超差 `BL7301` |
| M7E-06 | 室内偏差 | 凸包表面采样 1000 点到视觉网格 BVH 最近距离，中位数 <5cm；超差 `BL7301` |
| M7E-07 | 指标 | `metrics.collisionTriangles/collisionChunks/maxChunkTriangles/deviationMedian/visualTriangles` |
| M7E-08 | 测试/CI | `collision-interior.glb`（L 形/楼梯）与 `collision-map.glb`（地面+障碍）fixtures；golden 本机 + CI Blender 4.5.10 |
| M7E-09 | 依赖/文件 | worker 扩展、fixtures、golden check；SPDX 同步（预计 +1~2） |
| M7E-10 | 停止条件 | 偏差中位数 ≥5cm、chunk >20k、面数误差 >10%、命名/extras 不可解析 → 停止 |

## 4. 数据流

```text
job(recipe=collision|polycount) → worker
  collision interior: 视觉 mesh → convex hull → _col_convex 节点 → collision.glb
  collision map:      可走面 → trimesh（5–10%）; 障碍 → convex; 按 chunk 分组 ≤20k
  polycount:          Decimate 到 targetTriangles/ratio → optimized.glb + 误差指标
  → result.outputs/metrics → CLI
```

## 5. 需要回答

```text
M7E-01=A … M7E-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- 复用 M7-A job/result v1 与 M7-B/C/D 的 recipe dispatch、缓存、批处理；新增错误码 `BL7301`（预算/偏差）、`BL7302`（碰撞生成失败）。
- 碰撞产物不自动注册为资产变体；由 M7-D 的 `asset variant add` 或后续运行时按命名约定引用。
- CI 已缓存 Blender 4.5.10；M7-E golden 复用同一环境与 `blender-batch-check` 缓存。
- 偏差采样使用 Blender `mathutils.bvhtree.BVHTree`；不引入第三方依赖。