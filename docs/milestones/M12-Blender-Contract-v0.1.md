# M12 Blender 管理 + 集成目录 + 3DGS 契约 v0.1（基础切片完成）

> 状态：**部分完成** —— 集成目录治理、受管 Blender 安装/探测与 profile 隔离、MCP `scene_migrate` / `budget profile`、`hdri-export` / `nerf-capture` / `pbr-bake`（albedo/normal/roughness/AO/metallic/emissive 六图，默认全部六图）已实现；`splat-import` 元数据检查/字节估算工具与资产库入库（`splat/` 目录 + `asset import-splat`）已实现，`nerf-capture` 已输出 `points3d.ply`；viewer 已接入懒加载 SparkJS 2.4.0 splat 层（`?backend=webgl2&splat=...`，three 0.180.0 单实例）；并新增工具级 splat 预算检查（`--budget-profile`，超限 `SPL1003`）；但 Scene JSON `assets` 注册表、C# `BudgetReport` splat 预算字段、BlenderNeRF 高级模式、schema `splat` 资产类型与外部训练端到端样例尚未实现（见 [M12-Acceptance-Report-v0.1](M12-Acceptance-Report-v0.1.md)）
>
> 上游：[引擎大改方案 v0.1](../GloamingLegend-Overhaul-Plan-v0.1.md) §4.3、[ADR-051](../adr/ADR-051-Overhaul-Plan-Decisions.md)（D25/D26/D27）、[ADR-053](../adr/ADR-053-Scene-Schema-V2.md)

## 1. 切片

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M12-A | `integrations/catalog.json` + `integrations/README.md`：BlenderNeRF（MIT，commit `30e6691d`，固定依赖）、mcp-for-blender（GPL-3.0，外部进程、不 vendor/不 bundled）、Poly Haven / ambientCG（CC0 资产源）；CLI `gloaming integrations list|show <id>|verify [--json] [--catalog <path>]` 校验必填字段、稳定 ID、URL 与 GPL/不捆绑策略；CI 增加 `integrations verify` 步骤 | 完成 |
| M12-B | 受管 Blender：`BlenderLocator` 查找顺序 `GLOAMING_BLENDER` → 受管根（`--home` / `GLOAMING_BLENDER_HOME` / `%LocalAppData%/GloamingLegend/blender`）→ PATH → Program Files；`BlenderManagedInstaller` 规划官方 zip URL（`https://download.blender.org/release/Blender<major.minor>/blender-<ver>-windows-x64.zip`）、下载/解压/可选 SHA-256 校验/幂等复用；CLI `blender install --version <x.y[.z]> [--home <dir>] [--sha256 <hex>] [--json]`；`BlenderProfile` 将 `BLENDER_USER_SCRIPTS/CONFIG/EXTENSIONS/DATAFILES` 指向项目 `.blender-profile/` 并由 `SystemBlenderProcessRunner` 注入所有 Blender 子进程；`.blender-profile/` 已 gitignore | 完成（单元测试覆盖下载/校验/解压/复用；未在会话内执行 350MB 真下载以遵守数据本地化约束） |
| M12-C | MCP 扩展：`scene_migrate`（强制 `expectedSha256`，经 `gloaming migrate` 输出/原地迁移，返回 from/to version、changed、backup）；`scene_budget` 支持 `profile`（interactive/low/cinematic）；`scene_mutate` 的 toneMapping 枚举加入 `agx`；MCP 测试 18/18 | 完成 |
| M12-D | 配方升级：`hdri-export` equirect Radiance HDR 导出（Cycles CPU，`width == height*2`，可指定 samples/分辨率）、`nerf-capture`（环绕相机数据集 ZIP：`transforms_train/test.json` + PNG 帧 + `points3d.ply` 二进制小端点云（`x/y/z/nx/ny/nz` float + `red/green/blue` uchar，按 `maxPoints` 16..65536 默认 2048 从网格顶点采样，`fl_x/fl_y`、`testEvery` 划分，暂存目录位于工作区内）、`pbr-bake`（Cycles CPU 烘焙 albedo/normal/roughness/AO/metallic/emissive 六图 PNG + `pbr-bake.json` 打包 ZIP，`size` 64–4096 默认 2048，默认六图、可 `maps` 子集；metallic/emissive 通过临时切换 Emission 节点 + EMIT 烘焙捕获 Principled 标量/发光输入并恢复原连接）；`splat-import` 元数据工具 `tools/splat-import.mjs`（3DGS PLY ascii/binary 与 gzip SPZ header 解析、高斯计数/包围盒/不透明度/对数尺度统计、SH 阶数、`estimatedBytes` 运行属性估算，`--budget-profile low|interactive|cinematic` 按目录/运行内存上限检查并输出 `budget` 报告（low 150k/32MiB、interactive 500k/128MiB、cinematic 2M/512MiB，超限 `SPL1003` 且退出码 1），`SPL1001/SPL1002/SPL1003` 错误码；测试 `tools/splat-import.test.mjs` 6/6，CI 步骤 `Splat import check (M12)`）；资产库入库：`AssetLibrary.ImportSplats` 将 `.ply`/`.spz` 导入 `splat/{id}/{name}`（PLY `ply` 魔数、SPZ gzip + `NGSP` header 校验，幂等导入，`GL6002` 错误码），CLI `gloaming asset import-splat <files...> [--library <dir>]`；Assets 测试 8/8、Cli 测试 63/63；C# `BudgetReport` 接入与运行时未做 | **部分完成** |
| M12-E | 3DGS/splat 运行时（`@sparkjsdev/spark` 2.4.0 可插拔层 + schema `splat` 资产类型 + 预算项）与端到端样例（Blender 模型 → 数据集 → 外部训练 → `.spz` → 场景渲染） | **部分完成**：viewer 懒加载 SparkJS 2.4.0 splat 层（WebGL2，`?splat=` 查询参数、`three` 0.180.0 单实例别名去重、48 高斯样例、5 项单测与 Playwright 实测通过，见验收报告）；`splat-import --budget-profile` 工具级预算检查（6/6 测试）；schema `assets` 注册表/`splat` 资产类型、C# `BudgetReport` 预算项、WebGPU splat、外部训练端到端样例待做 |

## 2. 关键决策与边界

1. **许可治理（D27）**：GPL 工具只作为外部进程由用户自装；catalog 强制 `bundled=false`，`integrations verify` 拒绝捆绑 GPL / 资产源；核心仓库不 vendor 任何第三方源码。
2. **Blender 隔离（D25）**：所有由 GloamingLegend 发起的 Blender 进程（含 `--version` 探测）都携带项目 `.blender-profile` 环境；不写用户全局 Blender 配置。
3. **下载受管 Blender**：安装器默认根遵循方案（`%LocalAppData%/GloamingLegend/blender`），但支持 `--home` / `GLOAMING_BLENDER_HOME` 指向工作区内目录；CI 仅验证 catalog 与单元测试，不在测试中联网下载 Blender。
4. **MCP 安全**：`scene_migrate` 与 `scene_mutate` 一样要求精确 `expectedSha256`，`inPlace` 与 `output` 互斥，路径限制在项目根内。

## 3. 明确不做（本轮）

- 真实下载安装 Blender 二进制（约 350MB；由用户按需执行 `gloaming blender install`）。
- `splat-import` 资产化入库与预算接入未实现（当前仅提供元数据校验与运行属性字节估算，工具 `tools/splat-import.mjs`）。
- 真实 BlenderNeRF 插件下载/安装（当前 `nerf-capture` 为内置环绕相机采集，输出 NeRF 兼容 transforms 格式；BlenderNeRF SOF/TTC/COS 高级模式待接入）。
- 3DGS 训练（外部 CUDA 工具链）与 splat 渲染。
- `hdri-export`、`nerf-capture` 与 `pbr-bake`（六图）已用真实 Blender 4.5.10 无头实跑（见验收报告），CI 步骤 `Blender capture recipes (M12)` 覆盖。
