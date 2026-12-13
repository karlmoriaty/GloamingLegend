# M7-B 配方库 v1（一）：修改器/归一化、布尔、材质槽清理契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F28、ADR-10、M7-A
> 分支：`m7-b-recipes-core`
> 估算：≈84h（F28 前半 70h + 20% 缓冲）

## 0. M7 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M7-A | Blender 探测 / 无头 worker / job-result v1 / 进程隔离 | **已完成**（PR #23，合并 `1ce8af7`） |
| **M7-B** | 修改器/归一化、布尔 + 非流形阻断、材质槽清理 | 本契约 |
| M7-C | Decimate LOD 链、UV 展开/贴图烘焙 | 待做 |
| M7-D | 编排、内容哈希缓存、批处理、失败恢复 | 待做 |
| M7-E | 碰撞代理与面数治理 | 待做 |

## 1. 目标

在 M7-A worker 上实现前 3 类配方：`normalize`（应用修改器/变换、单位/原点/朝向/命名归一化）、`boolean`（union/difference + 非流形阻断）、`material-cleanup`（未使用材质槽删除、重复材质合并、材质命名规范化），并以 golden fixture 验证。

## 2. 范围

**做**：worker recipe dispatch、三类配方参数 schema、golden fixtures、result metrics 扩展、本机真实 Blender 验收、CI 策略。

**不做**：LOD/UV/贴图烘焙（M7-C）、编排与缓存（M7-D）、碰撞/面数（M7-E）、交互式建模/UV 手工编辑、第三方 addon、GUI。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M7B-01 | 切片边界 | 只做配方 1–3；LOD/UV 留 M7-C |
| M7B-02 | 配方调用 | 复用 `blender run <job.json>`；`recipe` ∈ `normalize`/`boolean`/`material-cleanup`；未知 recipe → `BL7102` 失败 |
| M7B-03 | 归一化规则 | 应用全部修改器（按堆栈顺序）→ 应用 rotation/scale（location 保留）→ 单位米、scale=1 → 原点=包围盒底部中心（XZ 中心，Y=min）→ 保持 +Y up 导出；节点/材质名 snake_case（小写、非字母数字→`_`、重名 `_2`） |
| M7B-04 | 布尔规则 | params `{"operation":"union\|difference","targets":["NodeA","NodeB"]}`；按顺序应用；非流形边/点或零面积面 → `BL7101` 失败且不写输出；`metrics.triangles` 记录结果面数（布尔切割会增加面，不设硬上限） |
| M7B-05 | 材质清理 | 删除未使用材质槽；按 `baseColor/metallic/roughness/emissive/doubleSided/alphaMode/alphaCutoff` 全等合并重复材质到首个；材质名 `mat_<snake_case>`，重名 `_2`；保留被引用材质 |
| M7B-06 | 指标 | result.metrics 增加 `triangles`/`materials`/`nonManifold`/`durationMs`；outputs 仅中间 GLB，不写资产库 |
| M7B-07 | golden | 3 类 fixture（GLB）放 `tests/blender-fixtures/`；断言面数/材质数/命名/非流形；本地真实 Blender 4.5.10 验收 |
| M7B-08 | CI Blender | **推荐 CI 下载 Blender 4.5 LTS 官方 zip 并缓存**，跑 golden；下载失败则回退 fake 并在日志明确标注“真实配方未执行” |
| M7B-09 | 依赖/文件 | worker 扩展 + fixtures + 测试进 SPDX（预计 +2~4）；不引入新 NuGet/npm |
| M7B-10 | 停止条件 | 归一化同输入重跑哈希不一致、布尔非流形未阻断、重复材质未合并、命名规则不明确 → 停止 |

## 4. 数据流

```text
job.json(recipe=normalize|boolean|material-cleanup) → blender-worker.py dispatch
  → 配方处理（修改器/变换/单位/原点/命名 | 布尔+非流形 | 材质槽清理）
  → 中间 GLB + result.metrics → CLI 输出
```

## 5. 需要回答

```text
M7B-01=A … M7B-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- M7-A 的 job protocol 已允许任意 `recipe` 字符串与 `params` 对象；M7-B 只增加合法值与参数校验，不改协议版本。
- M7-A result v1 已有 `metrics.blenderVersion/durationMs`；M7-B 追加 `triangles/materials/nonManifold`，保持向后兼容。
- golden fixture 使用 `.glb`（M7-A 已支持导入导出）；`.blend/.fbx` 输入在 M7-C/D 再扩展。
- 本机 Blender 4.5.10 LTS 可用于真实验收；CI 方案见 M7B-08。