# ADR-037：M7-B 配方库（归一化、布尔、材质槽清理）

- 状态：已接受
- 日期：2026-12-13
- 对应功能：F28 前半（M7-B）
- 契约：[M7-B 配方库 v1（一）契约](../milestones/M7-B-Recipes-Core-Contract-v0.1.md)

## 背景

M7-A 建立了 Blender 无头 worker 与 job/result v1，但 `recipe` 只是占位。M7-B 需要在同一协议下实现前三类配方：修改器/归一化、布尔 + 非流形阻断、材质槽与命名清理，并在真实 Blender 上以 golden fixture 验收。

## 决策

1. **配方 dispatch**：`recipe` 仅允许 `normalize`/`boolean`/`material-cleanup`，未知值返回 `BL7102`；协议版本保持 v1。
2. **归一化**：按堆栈应用全部修改器 → 应用 rotation/scale（location 保留）→ 米制、scale=1 → 原点移到包围盒底部中心（XZ 中心，Y=min）→ 保持 +Y up 导出；对象/材质名 snake_case（小写、非字母数字→`_`、重名 `_2`）。
3. **布尔**：`params {operation: union|difference, targets: [...]}`；按顺序对 base 应用 EXACT 布尔并删除操作数；非流形边/点或零面积面 >0 → `BL7101` 失败且删除输出；`metrics.triangles` 记录结果面数，不设硬上限（切割会增加面）。
4. **材质清理**：删除未被任何面引用的材质槽；按 `baseColor/metallic/roughness/emission/backface/blendMethod/alphaThreshold` 全等合并重复材质到首个；材质名 `mat_<snake_case>`，重名 `_2`。
5. **指标**：result.metrics 追加 `triangles/materials/nonManifold`，保持 M7-A 字段兼容。
6. **golden/CI**：`tests/blender-fixtures/` 提交 3 个 GLB fixture 与生成脚本；`tools/blender-golden-check.mjs` 用真实 Blender 跑三配方并断言；CI 下载 Blender 4.5.10 LTS 官方 zip（actions/cache 缓存）后执行。
7. **失败语义**：配方失败不写输出、不注册资产库；错误码 `BL7101`（布尔/流形）、`BL7102`（未知 recipe）、`BL7001`（其他）。

## 后果

- `tools/blender-worker.py` 扩展三配方；新增 `tools/blender-golden-check.mjs`、`tests/blender-fixtures/{generate.py,normalize.glb,boolean.glb,material-cleanup.glb}`；SPDX allowlist 扩到 **54** 文件。
- 实测（Blender 4.5.10 LTS）：normalize 972 triangles/2 materials；boolean union 44 triangles/1 material/nonManifold 0；material-cleanup 12 triangles/1 material。
- CI 首次下载约 380MB Blender zip，缓存后复用；无 Blender 环境时 golden 脚本返回 2，CI 步骤失败（契约 M7B-08 要求真实执行）。
- 布尔 union 切割会增加三角面（24→44），因此 M7B-04 的“≤ 输入合计”硬上限被移除，改为记录指标。
- `.blend/.fbx` 输入与 LOD/UV 配方仍留 M7-C/D。

## 备选方案

- 在 Node 侧调用 Blender 的 glTF 导入导出（不经 worker）：无法应用修改器/布尔，放弃。
- 在 worker 内使用 bpy.data 直接生成 GLB：丢失材质/节点语义，放弃。
- 布尔失败仍输出部分结果：会污染下游资产，放弃。
- 归一化保留任意命名：下游引用不稳定，放弃。