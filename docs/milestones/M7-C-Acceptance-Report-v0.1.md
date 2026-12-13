# M7-C 配方库 v1（二）验收报告 v0.1

> 日期：2026-12-13
> 契约：[M7-C LOD 与 UV 烘焙契约](M7-C-LOD-UV-Contract-v0.1.md) / [ADR-038](../adr/ADR-038-LOD-UV-Baking.md)
> 结论：**Decimate LOD 链与 UV 展开/贴图烘焙完成；真实 Blender 4.5.10 golden 5/5（含 M7-B 回归）、L0 截图 diff 0%。**

## 1. 交付

- `tools/blender-worker.py`：新增 `lod-chain`（interior/map/small 档位、逐档 Decimate、`metrics.lodLevels`、命中率 `BL7201`）与 `uv-bake`（Smart UV + Cycles baseColor bake、贴图接回 Base Color、GLB 嵌入、`BL7202`）。
- `tests/blender-fixtures/`：新增 `lod.glb`（含 camera-main/Sun）与 `uv-bake.glb`；`generate.py` 扩展并导出相机/灯光。
- `tools/blender-golden-check.mjs`：新增 lod-chain/uv-bake 用例与 per-case 输出目录。
- CI：Blender golden 后新增 “LOD L0 screenshot regression”，上传 `artifacts/m7-c/**`。
- ADR-038。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Blender | **4.5.10 LTS** |
| golden 用例 | **5/5**（M7-B 3 项回归 + LOD + UV） |
| LOD 面数 | L0 3,968；L1 1,785，目标 45%，实际 **44.98%**；命中率 **100%** |
| LOD 输出 | `out.lod0.glb` / `out.lod1.glb`（含相机/灯光） |
| L0 截图回归 | **diff 0% ≤2%**（283,672 → 286,680 bytes，均值 luma 一致） |
| UV 烘焙 | 512×512，bakeMean 0.4071，GLB 含 1 张纹理；耗时约 6.5–10s |
| 失败语义 | 未达 95% → `BL7201`；烘焙失败 → `BL7202` |
| SPDX | **54/54** |

复现命令：

```text
blender --background --factory-startup --python tests/blender-fixtures/generate.py
node tools/blender-golden-check.mjs
node tools/asset-visual-check.mjs --original tests/blender-fixtures/lod.glb --optimized artifacts/m7-c/golden/lod-chain/out.lod0.glb --output artifacts/m7-c
```

## 3. 与契约的偏离说明

- **烘焙分辨率**：M7C-06 原写 2048；CPU Cycles 实测 1024 已约 75–230s、2048 超时，故改为默认 1024、golden 固定 512（约 6.5–10s）；`resolution` 参数仍支持 2048，需接受更长耗时。此偏离已同步契约与 ADR-038。
- **L0 截图实现**：复用 `tools/asset-visual-check.mjs`；为可渲染，LOD fixture/输出均保留相机与灯光（worker 导出 `export_cameras/export_lights`）。
- **小物件规则**：源面数 <500 只产出 L0，未做运行时档位元数据（M7-D 注册）。
- **UV 烘焙范围**：golden 为单对象立方体；多对象/复杂材质场景留 M7-D 编排验证。

## 4. 待办

- M7-D：作业编排、内容哈希缓存、批处理、失败恢复与 LOD 变体注册。
- M7-E：碰撞代理与面数治理。
- 2048/4096 高精度烘焙基准与更长超时策略（可选）。