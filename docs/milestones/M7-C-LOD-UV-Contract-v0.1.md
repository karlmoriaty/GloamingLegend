# M7-C 配方库 v1（二）：Decimate LOD 链与 UV 展开/贴图烘焙契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F28 后半、ADR-10、M7-B
> 分支：`m7-c-lod-uv`
> 估算：≈84h（F28 后半 70h + 20% 缓冲）

## 0. M7 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M7-A | Blender 探测 / worker / job-result v1 / 进程隔离 | **已完成**（PR #23，`1ce8af7`） |
| M7-B | 修改器/归一化、布尔、材质槽清理 | **已完成**（PR #24，`21be6be`） |
| **M7-C** | Decimate LOD 链、UV 展开/贴图烘焙 | 本契约 |
| M7-D | 编排、内容哈希缓存、批处理、失败恢复 | 待做 |
| M7-E | 碰撞代理与面数治理 | 待做 |

## 1. 目标

在 M7 worker 上实现第 4、5 类配方：`lod-chain`（室内 2 档 / 地图 3 档 / 小物件跳过或 2 档，面数命中率 ≥95%，L0 截图回归）与 `uv-bake`（Smart UV 展开 + baseColor 烘焙 2048 PNG 嵌入 GLB）。

## 2. 范围

**做**：`lod-chain`/`uv-bake` recipe、档位与参数 schema、多 GLB 输出（lod0/lod1/...）、面数统计与命中率、L0 固定相机截图回归、UV/烘焙 golden、CI Blender 复用。

**不做**：impostor/远景代理（v1.1）、手工 UV 编辑、纹理流式加载、运行时 LOD 切换（M7-D 注册元数据、后续运行时消费）、编排缓存（M7-D）、碰撞（M7-E）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M7C-01 | 切片边界 | 只做 LOD 链 + UV 烘焙；运行时 LOD 切换与注册留 M7-D |
| M7C-02 | 档位规则 | `sceneType=interior` → `[1.0, 0.45]`；`map` → `[1.0, 0.5, 0.2]`；`small`：源面数 <500 跳过 LOD（仅 L0），否则 `[1.0, 0.5]`；每档相对源网格面数 |
| M7C-03 | 输出与命名 | `<output>.lod0.glb`、`.lod1.glb`…；`result.outputs` 列全部；`metrics.lodLevels=[{name,ratio,targetRatio,triangles,file}]` |
| M7C-04 | 命中率 | 每档实际/目标比例偏差 ≤5%；总命中率 = 达标档数/总档数 ≥95% |
| M7C-05 | 截图回归 | L0 与源高模固定相机 diff ≤2%（L0 为 100% 复制，预期 0%） |
| M7C-06 | UV/烘焙 | Smart UV Project（angle 66°、margin 0.02）+ Cycles baseColor bake（默认 1024，golden 用 512 快速验证，2048 可选但本机 CPU 耗时高）、PNG 嵌入 GLB；烘焙图非空（平均亮度 >0）、无 NaN；分辨率/采样检查通过 |
| M7C-07 | 测试 | `lod.glb`/`uv-bake.glb` golden fixture；本机 Blender 4.5.10 + CI Blender 4.5.10 golden；命中率与截图断言 |
| M7C-08 | 依赖/文件 | worker 扩展 + fixtures + golden check 扩展；SPDX 同步（预计 +2~3） |
| M7C-09 | 停止条件 | 命中率 <95%、L0 截图 ≥2%、UV/烘焙损坏或分辨率不符、档位规则不明确 → 停止 |

## 4. 数据流

```text
job(recipe=lod-chain|uv-bake) → worker
  lod-chain: 导入 → 按 sceneType 逐档复制+Decimate → 每档导出 <output>.lodN.glb + metrics
  uv-bake:   导入 → Smart UV Project → Cycles bake baseColor 2048 → 嵌入 GLB
  → result.outputs / metrics → CLI
```

## 5. 需要回答

```text
M7C-01=A … M7C-09=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- 复用 M7-A job/result v1 与 M7-B recipe dispatch、`BL7101/7102` 语义；新增 `BL7201`（LOD 命中率不足）、`BL7202`（UV/烘焙失败）。
- `result.outputs` 从单文件扩展为多文件（M7-A 协议已允许数组），不升协议版本。
- CI 已缓存 Blender 4.5.10 LTS（M7-B），M7-C golden 复用同一环境。
- LOD 变体命名与 M6-B 的 `<profile>.glb` 变体并存；M7-D 负责注册为资产变体。