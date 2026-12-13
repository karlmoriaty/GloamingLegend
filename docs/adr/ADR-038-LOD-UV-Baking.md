# ADR-038：Decimate LOD 链与 UV 展开/贴图烘焙

- 状态：已接受
- 日期：2026-12-13
- 对应功能：F28 后半（M7-C）
- 契约：[M7-C LOD 与 UV 烘焙契约](../milestones/M7-C-LOD-UV-Contract-v0.1.md)

## 背景

M7-B 交付了前三类配方。M7-C 补齐 F28 后两类：Decimate LOD 链（室内 2 档 / 地图 3 档 / 小物件跳过）与 UV 展开/贴图烘焙（第 5 类）。LOD 产物需要可核验的面数命中率与 L0 截图一致性；烘焙需要真实 Blender 4.5 可复现执行。

## 决策

1. **LOD 档位**：`sceneType=interior` → `[1.0, 0.45]`；`map` → `[1.0, 0.5, 0.2]`；`small` 源面数 <500 仅 L0，否则 `[1.0, 0.5]`。每档相对源网格面数。
2. **LOD 输出**：`<output>.lod0.glb`、`.lod1.glb`…；`result.outputs` 列全部；`metrics.lodLevels` 记录 name/targetRatio/actualRatio/triangles/file。
3. **命中率**：每档实际/目标偏差 ≤5%，总命中率 ≥95%；未达标 `BL7201` 并删除已生成档位。
4. **L0 回归**：L0 与源高模固定相机截图 diff ≤2%；L0 为 100% 复制，本次实测 0%。
5. **UV/烘焙**：Smart UV Project（angle 66°、margin 0.02）→ Cycles baseColor bake → 贴图接回 Base Color 并 pack → GLB 嵌入。分辨率可配（默认 1024，golden 用 512；2048 在 CPU 上耗时高，作为可选高精度）。
6. **导出选项**：所有 worker 导出启用 `export_cameras/export_lights`，保证 LOD/烘焙产物可被 viewer 以固定相机验收。
7. **测试**：`tests/blender-fixtures/lod.glb`、`uv-bake.glb` + golden check 的 2 个新用例；CI 复用 Blender 4.5.10 缓存。

## 后果

- `tools/blender-worker.py` 新增 `lod-chain`/`uv-bake`；`tests/blender-fixtures/generate.py` 扩展两个 fixture；`tools/blender-golden-check.mjs` 扩展 2 个用例与 per-case 输出目录。
- 实测（Blender 4.5.10 LTS）：LOD 3968 → 1785 triangles（目标 45%，实际 44.98%，命中 100%）；L0 截图 diff **0%**；UV bake 512 约 6.5–10s，bakeMean 0.4071，输出 GLB 含 1 张纹理。
- CI 在 Blender golden 后新增 L0 截图步骤；证据上传 `artifacts/m7-c/**`。
- 2048 bake 在 CPU Cycles 上耗时不可控（本机 >120s/更久），golden 固定 512；需要高精度烘焙时显式传 `resolution` 并接受更长耗时。
- SPDX allowlist 维持 54 文件（无新增脚本；fixtures 为二进制）。

## 备选方案

- 用 gltf-transform simplify 代替 Blender Decimate：会绕过 M7 的 Blender 服务边界且失去 Blender 材质/UV 语义，放弃。
- LOD 输出不带相机/灯光：固定相机验收无法执行，放弃。
- 烘焙使用 EEVEE：Blender 烘焙仅 Cycles 支持，放弃。
- 2048 作为 CI 默认：CPU 耗时不可控，放弃。