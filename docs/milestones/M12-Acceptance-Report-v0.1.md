# M12 Blender 管理 + 集成目录 + 3DGS 阶段验收报告 v0.1

- 状态：**部分完成（M12-A/B/C 通过；M12-D 部分完成：hdri-export、nerf-capture、pbr-bake 六图已实跑通过，splat-import 元数据工具已完成、资产化入库/预算与 M12-E 未开始）**
- 日期：2026-12-22
- 分支：`feat/m12-blender`
- 契约：[M12-Blender-Contract-v0.1](M12-Blender-Contract-v0.1.md)
- ADR：[ADR-051](../adr/ADR-051-Overhaul-Plan-Decisions.md)（D25/D26/D27）、[ADR-053](../adr/ADR-053-Scene-Schema-V2.md)

## 1. 结论

M12 的基础治理与接入层已落地：集成目录与许可校验、受管 Blender 的安装规划/下载解压/Profile 隔离、MCP `scene_migrate` 与 `budget profile` 扩展。**M12 出口（配方升级 + 3DGS 端到端样例 + splat 运行时）未达成**，本报告如实列明完成项与缺口。

## 2. 交付物

| 切片 | 交付 | 验证 |
| --- | --- | --- |
| M12-A | `integrations/catalog.json`（4 项：blender-nefr MIT@30e6691d、mcp-for-blender GPL-3.0@ed60f22a 外部、poly-haven / ambientcg CC0），`integrations/README.md`，`IntegrationsCli`（list/show/verify，JSON 输出），CI `Validate integration catalog` 步骤 | Cli 57/57（新增 IntegrationsCliTests 3 个：列表/展示/校验、未知 ID 错误、GPL 捆绑与重复 ID 等违规报告） |
| M12-B | `BlenderLocator.ManagedRoot/FindManaged/FindManagedExecutable`、`BlenderManagedInstaller.Plan/InstallAsync`（SHA-256 校验、zip 解压、幂等复用、失败清理）、`BlenderProfile`（项目 `.blender-profile` 与 4 个 `BLENDER_USER_*` 环境变量）、`SystemBlenderProcessRunner` 注入隔离环境；CLI `blender install --version [--home] [--sha256] [--json]` | Blender 测试 21/21（新增 6 个：安装计划与 URL、下载解压与幂等、SHA 不匹配 `BL7011`、非法 zip/缺 blender.exe `BL7012`、受管查找、Profile 环境与目录）；本机真实 Blender 4.5.10 LTS 探测：`{"path":"C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe","version":"4.5.10 LTS"}`（使用工作区内 Profile 路径运行） |
| M12-C | MCP `scene_migrate`（`expectedSha256` 护栏、输出/原地迁移、返回 from/to version 与 changed/backup）、`scene_budget.profile`、`scene_mutate` 支持 `agx`；`tools/mcp-server.test.mjs` 期望更新 | `npm run test:mcp` 18/18 通过（新增 scene_migrate 成功/失败用例、budget profile 断言、工具列表 6 项） |
| M12-D（部分） | `tools/blender-worker.py` 新增 `hdri-export`（Cycles CPU equirect Radiance HDR，`width==height*2`，输出 `#?RADIANCE` 头）与 `nerf-capture`（4–64 帧环绕相机，ZIP 内含 `transforms_train/test.json`（`fl_x/fl_y/cx/cy/w/h` + 4x4 `transform_matrix`）与 `images/frame_*.png`）；新增 `tools/blender-capture-check.mjs` 真实 Blender 验证脚本；CI 新增 `Blender capture recipes (M12)` 步骤 | 本机真实 Blender 4.5.10 LTS：`hdri-export` 128×64@2samples 3.2s 输出 1328B `#?RADIANCE`；`nerf-capture` 4 帧 64×64@1sample 0.7s 产出 25KB ZIP（3 train / 1 test + 4 PNG）；`node tools/blender-capture-check.mjs` 通过（3.6s）；`tools/blender-worker.py` 真实 CLI `blender run` 两次 status=ok；`pbr-bake`（size 64，四图）0.7s 产出 2215B ZIP（albedo mean 0.5686 / normal mean 0.668 / roughness mean 0.502 / ao mean 0.9681，含 `pbr-bake.json`）；`node tools/blender-capture-check.mjs` 三项配方全部 PASS（3.8s）；六图升级（分支 `feat/m12-pbr-six-maps`）：默认 `maps` 扩展为 albedo/normal/roughness/AO/metallic/emissive，新增 `tests/blender-fixtures/pbr-maps.glb`（metallic 0.8、橙色自发光立方体）用于实测，`node tools/blender-capture-check.mjs` 三项 PASS，pbr-bake 64px 六图均值 albedo 0.1571 / normal 0.668 / roughness 0.1138 / ao 0.4535 / **metallic 0.3628** / **emissive 0.2271**（metallic/emissive 非零，脚本断言 > 0.05）；`tools/splat-import.mjs` 检查 3DGS `.ply`（ASCII 与 binary little-endian、必需 14 个字段、`f_rest_*` 推导 SH 阶数、包围盒/不透明度/对数尺度统计、截断与缺失字段报 `SPL1002`）与 gzip `.spz`（`NGSP` magic、version 1–4、count、SH degree、fractionalBits、flags、压缩/解压字节与运行属性估算）；`node --test tools/splat-import.test.mjs` **4/4 通过**（0.5s），CI 新增 `Splat import check (M12)` 步骤 |

## 3. 未完成与后续

1. **M12-D 剩余**：`pbr-bake` 已完成 albedo/normal/roughness/AO/metallic/emissive 六图（PNG + `pbr-bake.json` ZIP，size 64–4096 默认 2048，默认六图、`maps` 子集可选；metallic/emissive 通过临时 Emission + EMIT 烘焙捕获 Principled 输入）；`splat-import` 已实现 `.ply`/`.spz` 元数据检查与运行属性字节估算（`tools/splat-import.mjs`），并接入资产库入库：`AssetLibrary.ImportSplats` 将 `.ply`/`.spz` 写入 `splat/{id}/{name}`（校验 PLY `ply` 魔数、SPZ gzip + `NGSP` header；同 SHA 幂等复用；`GL6002` 拒绝缺失/未知扩展名/畸形文件），CLI `gloaming asset import-splat <files...> [--library <dir>]`；`AssetLibrarySplatTests` 2 项（Assets 8/8）、`AssetsSplatCliTests` 2 项（Cli 63/63）通过。预算接入与运行时仍未实现；`nerf-capture` 当前为内置环绕相机采集（输出 NeRF 兼容 transforms 格式 + PNG 帧，含 `testEvery` 划分，暂存目录在工作区内），BlenderNeRF 插件 SOF/TTC/COS 高级模式与可选 `points3d.ply` 待接入。`hdri-export`、`nerf-capture` 与 `pbr-bake` 六图已用真实 Blender 4.5.10 实跑并纳入 `tools/blender-capture-check.mjs` 与 CI。
2. **M12-E 3DGS / splat**：`@sparkjsdev/spark` 2.4.0 运行时插件、Schema `assets` 注册表与 `splat` 资产类型、预算项、端到端样例（Blender 模型 → 数据集 → 外部训练 → `.spz` → 场景渲染）。
3. 真实 `blender install` 下载未在会话内执行（约 350MB；遵守“数据只在工作空间”的约束，单元测试已用合成 zip 覆盖安装器路径）。
4. 许可清单复核：catalog 已记录固定 commit 与许可，但 NOTICE/第三方清单的最终法务审查未做。
