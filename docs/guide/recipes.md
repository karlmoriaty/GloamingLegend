# 配方编写指南（Blender）

## 1. 配方范围

v1 只允许 5 类配方（见 [PRD 09 风险 R1](../GloamingLegend-PRD-v0.4.md)）：

| 配方 | 作用 | 关键参数 |
| --- | --- | --- |
| `normalize` | 应用修改器、米制、底部中心原点、snake_case 命名 | 无 |
| `boolean` | union / difference，非流形阻断 | `operation`、`targets` |
| `material-cleanup` | 删除未使用槽、合并重复材质、`mat_` 命名 | 无 |
| `lod` | Decimate LOD 链（interior/map/small 策略） | `profile`、目标档位 |
| `uv-bake` | UV 展开 + Cycles baseColor 烘焙 | 分辨率、贴图格式 |

所有配方通过 `gloaming blender run <job.json>` / `batch` 调用，输入只读、输出写入
白名单目录；不支持在工具内提交任意 Python 脚本。

## 2. Job 示例

```json
{
  "version": 1,
  "recipe": "normalize",
  "input": "assets/source/chair.glb",
  "output": "artifacts/blender/chair.normalized.glb",
  "params": {},
  "timeoutSeconds": 300
}
```

```powershell
gloaming blender run job.json --result artifacts/blender/result.json
```

结果包含 `status`、`metrics`（triangles/materials/nonManifold）与输出 SHA-256。

## 3. 新增配方步骤

1. 在 `tools/blender-worker.py` 的 dispatch 注册 recipe 名称（未知返回 `BL7102`）。
2. 定义 `params` 校验（类型、范围、必填），非法参数返回 `BL7001`。
3. 实现纯函数式处理：输入 GLB → 临时输出 → 成功才原子移动；失败删除输出。
4. 在 `tests/blender-fixtures/` 添加 golden GLB 与生成脚本，并扩展
   `tools/blender-golden-check.mjs` 断言 metrics 与哈希。
5. 更新 ADR（记录边界与失败语义）与本文档的配方表。
6. 在 CI 的 Blender 步骤验证（本地需要 Blender 4.5 LTS）。

## 4. 缓存键（四要素）

编排层按以下内容哈希缓存作业结果：

```text
recipe 名称 + recipe 版本 + 输入 SHA-256 + 规范化参数 JSON
```

任一变化都会 miss；连续 3 次重建哈希不一致会阻断缓存并告警（R10）。
不要把手写时间戳、随机数或本机路径放进参数。

## 5. 安全约束

- 只执行仓库内评审过的 recipes；禁用第三方 Blender addon。
- 输入目录只读；输出目录白名单；日志完整可审计。
- 失败不注册资产库、不覆盖既有产物。
- 布尔/流形失败（`BL7101`）必须删除中间文件。

## 6. 验收

```powershell
node tools/blender-golden-check.mjs
```

需要真实 Blender 4.5 LTS；无 Blender 时脚本返回 2（CI 会失败，不允许跳过）。
相关 ADR：[ADR-037](../adr/ADR-037-Blender-Recipes-Core.md)、
[ADR-038](../adr/ADR-038-LOD-UV-Baking.md)、[ADR-039](../adr/ADR-039-Blender-Orchestration-Cache.md)、
[ADR-040](../adr/ADR-040-Collision-Polycount.md)。