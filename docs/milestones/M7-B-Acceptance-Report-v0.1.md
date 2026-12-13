# M7-B 配方库 v1（一）验收报告 v0.1

> 日期：2026-12-13
> 契约：[M7-B 配方库 v1（一）契约](M7-B-Recipes-Core-Contract-v0.1.md) / [ADR-037](../adr/ADR-037-Blender-Recipes-Core.md)
> 结论：**normalize / boolean / material-cleanup 三类配方完成，真实 Blender 4.5.10 golden 全绿；LOD/UV、编排缓存与碰撞留 M7-C–E。**

## 1. 交付

- `tools/blender-worker.py`：recipe dispatch（`normalize`/`boolean`/`material-cleanup`），未知 recipe `BL7102`；result metrics 增加 triangles/materials/nonManifold。
- 归一化：应用修改器/旋转缩放、米制、底部中心原点、snake_case 命名。
- 布尔：union/difference、EXACT solver、非流形/零面积面 `BL7101` 阻断且删除输出。
- 材质清理：未使用槽删除、重复材质合并、`mat_<snake>` 命名。
- `tests/blender-fixtures/`：3 个 GLB fixture + `generate.py`（Blender 4.5 生成）。
- `tools/blender-golden-check.mjs`：真实 Blender 跑三配方并断言。
- CI：缓存并安装 Blender 4.5.10 LTS，执行 golden；证据上传 `artifacts/m7-b/**`。
- SPDX allowlist：**54** 文件。

## 2. 验收证据

| 项目 | 结果 |
| --- | --- |
| Blender 版本 | **4.5.10 LTS** |
| normalize golden | PASS：972 triangles / 2 materials / nonManifold 0；节点与材质名 snake_case |
| boolean golden | PASS：union 44 triangles / 1 material / nonManifold 0 |
| material-cleanup golden | PASS：12 triangles / 1 material（3 槽 → 1，未使用与重复合并） |
| 失败语义 | 非流形 `BL7101`、未知 recipe `BL7102`；失败不写输出 |
| CI | Blender zip `blender-4.5.10-windows-x64.zip`（约 380MB）缓存 + golden 步骤 |
| SPDX | **54/54** |

复现命令：

```text
blender --background --factory-startup --python tests/blender-fixtures/generate.py
node tools/blender-golden-check.mjs
```

## 3. 与契约的偏离说明

- **布尔面数上限**：M7B-04 原推荐“结果三角面 ≤ 输入合计”在真实 union 上不成立（24 → 44，相交切割必然增面），已改为记录 `metrics.triangles`、不设硬上限；布尔仍以非流形/零面积面为阻断条件。
- **golden 输入格式**：使用 `.glb`（M7-A 已支持）；`.blend/.fbx` 输入留 M7-C/D。
- **CI 下载失败回退**：契约允许回退 fake，但实现选择让 golden 步骤显式失败（M7B-08 要求真实执行），避免“未执行却显示通过”。

## 4. 待办

- M7-C：Decimate LOD 链（室内 2 档/地图 3 档）、UV 展开/贴图烘焙。
- M7-D：作业编排、内容哈希缓存、批处理、失败恢复。
- M7-E：碰撞代理与面数治理。