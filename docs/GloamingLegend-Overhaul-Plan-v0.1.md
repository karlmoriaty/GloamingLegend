# GloamingLegend 引擎改造方案 v0.1（草案）

> 回应 2026-12-20 反馈：京都窄巷场景效果不达标；操作面板向 UE / Unity 看齐；接入 BlenderNeRF 等操作 Blender 的插件与 MCP；产出达到真实世界水平与电影质感；游戏与物理一体（尽量不拆）；语言策略；以「圣诞快乐 · Merry Christmas」为验收基准。

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v0.1（已批准） |
| 日期 | 2026-12-20 |
| 作者 | karlmoriaty · 3070687583@qq.com · https://github.com/karlmoriaty |
| 状态 | 已批准开工（2026-12-21 拍板：D22–D30 全部按推荐；决策记录见 [ADR-051](adr/ADR-051-Overhaul-Plan-Decisions.md)） |
| 基线 | v0.5.0（M1–M9 完成，HEAD `925943d`），Scene Schema v1 |
| 相关文档 | [PRD v0.4.1](GloamingLegend-PRD-v0.4.md) · [Decisions v0.2](GloamingLegend-Decisions-v0.2.md) · [MCP](mcp.md) · [文档入口](README.md) |

## 0. 结论（TL;DR）

1. 京都窄巷效果差成立——但根因不是 three.js 不行（你的 Merry Christmas 基准就是 three.js 0.180 + SparkJS 做的），而是 GloamingLegend 目前停在「白盒验证」阶段：Schema v1 没有贴图字段、runtime 没有后处理与 HDRI、预算把 draw call 锁在 150、编辑器只是三栏壳。
2. 改造走「一个引擎 + 可插拔子系统」，不拆成两份产品。C# 为主（编辑器 / CLI / 编排），C++ 进热路径（Jolt 物理），TS + three.js 管 Web 运行时，Vue 3 + TS 重做编辑器工作台（WebView2 托管），Python 只留在 Blender 生态内，不引入 Java / Rust。
3. 验收分两级：Gate 0 用「京都窄巷 v2」证明写实管线成立；Gate 1 用你仓库的「圣诞快乐 · Merry Christmas」做 1:1 复刻 + 超越清单。
4. 顺序按你提的优先级：M10 编辑器工作台 → M11 写实质感（Schema v2 + 后处理 + HDRI）→ M12 Blender 管理 + BlenderNeRF + 3DGS + 插件目录 → M13 物理 → M14 电影 / 导演模式 → M15 Merry Christmas 基准复刻。
5. 诚实前提：下载插件不会自动带来写实效果。「真实世界水平 / 电影质感」要靠 表达力（Schema 贴图化）→ 渲染（IBL + 后处理 + 调色）→ 资产（Blender 烘焙 / 外部模型 / 3DGS）→ 审批门（固定验收清单）四件事同时到位。

---

## 1. 京都窄巷复盘

### 1.1 事实（可复核）

| 项 | 数值 | 出处 |
| --- | --- | --- |
| 节点 / 网格 / 材质 | 152 / 149 / 28 | `artifacts/kyoto/gen.mjs` |
| 三角形 | 3,358 | `gloaming budget` |
| 贴图 | 0 张（Schema v1 材质没有贴图字段） | `schemas/scene.schema.json` |
| 几何来源 | 全部 box / plane / sphere / beam 图元 | `artifacts/kyoto/gen.mjs` |
| draw call | 149 / 150（默认上限 150，顶格） | 预算引擎 |
| 环境 | `preset: "custom"` → 跳过 RoomEnvironment PMREM | `packages/runtime/src/index.ts` |
| 后处理 | 无（无 EffectComposer / Bloom / AO / DOF / TAA） | `packages/runtime/src/index.ts` |
| 色调映射 | 默认 LinearToneMapping | 同上 |
| 编辑器 | 三栏壳；构建 / 作业 / 审计 / AI / 设置轨道禁用；保存状态仍显示「未写回（M4）」 | `apps/GloamingLegend.Desktop/MainWindow.xaml` |

### 1.2 分层归因

| 层 | 缺什么 | 直接后果 |
| --- | --- | --- |
| 表达层 | Schema v1 材质只有 baseColor / metallic / roughness / emissive 标量 | 任何场景都只能是「纯色塑料模型」 |
| 渲染层 | 无 HDRI、无后处理、默认 Linear、custom 绕过 IBL | 无反射、无发光泛光、无接触阴影与调色 |
| 资产层 | 无完整 PBR 贴图管线（M7-C 只烘了 512 baseColor）；无外部高模 / 3DGS 资产类型 | 主体只能靠图元拼 |
| 预算层 | draw call 默认 150 硬顶 | 场景复杂度与真实资产密度被锁死 |
| 交互层 | 编辑器不是 UE / Unity 式工作台：无 Gizmo、无 Content Browser、无 PIE | 不能当日常创作工具 |

### 1.3 结论

不是引擎选型错误，是引擎缺少写实所需的四层能力。在 M11 / M12 补齐之前，任何场景都做不出写实效果；因此京都场景不再修补，直接作为 M11 的 Gate 0 重做为「京都窄巷 v2」。

---

## 2. 外部参照核实（2026-12-20 经 GitHub REST API / npm registry 核实）

### 2.1 BlenderNeRF（`maximeraafat/BlenderNeRF`）

- **是什么**：Blender 4.0+ 插件（Python），在 Blender 内生成 NeRF / 3D Gaussian Splatting 合成训练数据集。MIT；1,017 stars；最后 push 2024-12-16（稳定、低维护）。
- **核心能力**：三种采集模式 SOF（Subset of Frames）/ TTC（Train and Test Cameras）/ COS（Camera on Sphere）；选项含 Train / Test 划分、AABB（默认 4）、Render Frames、Save Log File、File Format（默认 NGP）、Gaussian Points（导出 `points3d.ply`）、Gaussian Test Camera Poses、Save Path；输出训练图 + `transforms_train.json` / `transforms_test.json`（Instant-NGP 约定）并打包 ZIP。
- **边界（必须说清）**：它不渲染最终画面、不训练模型、不是 MCP。完整链路 = Blender 场景 → BlenderNeRF 采集 → 外部 NeRF / 3DGS 训练器（nerfstudio、gsplat 等，需 NVIDIA CUDA）→ `.spz` / `.ply` → 引擎内高斯泼溅渲染。
- **接入方式**：作为受管 Blender 的按项目插件安装（不写全局配置）；新增 `nerf-capture` 配方由 M7-A 无头 worker 调用；训练器作为可选外部步骤，默认不随引擎分发。

### 2.2 操作 Blender 的 MCP：`ahujasid/mcp-for-blender`（原 blender-mcp）

- **核实**：`ahujasid/blender-mcp` 已 301 重定向到 `ahujasid/mcp-for-blender`；40,242 stars；GPL-3.0；push 2026-12-16；社区插件，非 Blender 官方。
- **定位**：让任意 LLM 通过 MCP 控制 Blender（Blender 侧 addon + MCP server，执行 Python 等）。
- **处理**：列入「可选外部集成目录」，由用户自行安装；不 vendor 进 Apache-2.0 仓库；与本仓库自有 MCP server（M9-C，5 个工具）并存，必要时由自有工具转发。许可证隔离：独立进程 + 用户自装。

### 2.3 验收基准：圣诞快乐 · Merry Christmas（`karlmoriaty/3d-map-everywhere`，MIT）

- **位置**：`maps/merry-christmas-miss-ranran/`；Live：`https://karlmoriaty.github.io/3d-map-everywhere/play/merry-christmas-miss-ranran/`
- **技术栈**：three 0.180.0（WebGL2）+ UnrealBloomPass 后处理 + ACESFilmicToneMapping + PCFSoftShadowMap + PMREMGenerator + PointerLock；`@sparkjsdev/spark` 2.4.0（3DGS，MIT）；Web Audio API 程序化音效（零外部音频）；Vite 7.3.8 + TypeScript；`@gltf-transform/*` + meshoptimizer + sharp 资源管线。
- **资产**：6 个 GLB 潮玩（2.0–2.9 MB）、1 个高斯泼溅 `woobles.spz`（约 12 MB）、4 张 JPG（earth / moon-color / moon-height / clouds）。
- **代码规模**：16 个 TS 模块约 5k 行（`main.ts` 948、`exterior.ts` 688、`ship.ts` 683、`gifts.ts` 665、`living-cabin.ts` 663、`tree.ts` 613、`flight.ts` 438、`splats.ts` 209、`audio.ts` 152 等）。
- **功能**：360° 暖琥珀生活舱 + 深空；6 个可点击礼盒（高斯粒子爆炸 + 爱心 + 糖果珠，再点糖果再爆）；摇树落铃铛；床铺软压 + 明信片；三层抽屉；黑胶机 / 气闸门交互；`V` 穿窗绕飞船与月球 360°；`G` 零重力；`E` 工程线框点云；`H` 隐藏 HUD；两套导演运镜（9:16、16:9）；WASD + Shift + C + 右键拖拽 + F PointerLock + Esc。

### 2.4 基准 vs GloamingLegend 现状

| 能力 | Merry Christmas | GloamingLegend v0.5.0 |
| --- | --- | --- |
| 渲染 | ACES + Bloom + PMREM + SoftShadow | Linear、无后处理、custom 无 IBL |
| 资产 | 贴图 + 优化 GLB + `.spz` 3DGS | 图元 + 标量材质 |
| 交互 | PointerLock 第一人称 + 物理反馈 + 音效 | orbit 浏览 |
| 创作方式 | 手写约 5k 行 TS | C# 场景 + 编辑器 + Blender（但表达力不足） |
| 可复现性 | 手写场景 | 确定性构建、预算、lint、视觉回归、MCP（优势项） |

---

## 3. 目标与非目标

### 3.1 目标（对应你的 5 点）

| 编号 | 目标 | 对应要求 |
| --- | --- | --- |
| G1 | 编辑器工作台对齐 UE5 / Unity 约定 | 点 1 |
| G2 | 写实 + 电影质感：PBR 贴图 + HDRI / IBL + 后处理 + 调色 + 导演模式 | 点 2、3 |
| G3 | 内置受管 Blender + BlenderNeRF 等插件 / MCP 目录 + 3DGS 资产链路 | 点 2 |
| G4 | 游戏 + 物理一体（不拆分），同一引擎内的可插拔物理模块 | 点 3 |
| G5 | 语言边界固化；Merry Christmas 1:1 复刻 + 超越 | 点 4、5 |

### 3.2 非目标（这期明确不做）

- 不做新渲染器：Web 端继续 three.js，离线高质量出图继续交给 Blender（Cycles / EEVEE）。
- 不自研物理引擎；不做科学计算级仿真（CFD / FEM / 流体）——如未来需要，单独立项。
- 不引入 Java / Rust；Node.js 不做后端服务。
- 不内置来源不明或许可不明的资产；不打包 GPL 工具进核心仓库。
- 不承诺开放世界级体量（留待后续评估）。

---

## 4. 方案

### 4.1 编辑器工作台 v2（M10）—— UE / Unity 式布局

```text
┌────────────────────────────────────────────────────────────────────────────────────┐
│ 菜单栏  文件 编辑 视图 场景 资产 Blender 构建 窗口 帮助                    [保存状态] │
│ 主工具栏 [保存][撤销][重做] │ 模式:选择▾ │ Q选择 W移动 E旋转 R缩放 │ 吸附 0.25▾ │ 本地/世界 │ Lit▾ │ ▶运行 ⏸ ⏹ │ 构建 │ 截图 │
├──────────────────┬──────────────────────────────────────────────┬──────────────────┤
│ World Outliner   │                                              │ Details          │
│ (场景树 / 搜索 /  │               Viewport                       │ 选中对象          │
│  可见性 / 锁定)   │  (WebGPU/WebGL2 保真 + 原生草稿可选)          │ Transform        │
│                  │  Gizmo · 相机书签 · 剖面 · 测量 · Stats       │ 组件列表          │
│ Place Actors     │                                              │ 材质 / 灯光 / 相机 │
│ 放置面板          │                                              │ World Settings   │
├──────────────────┴──────────────────────────────────────────────┴──────────────────┤
│ Content Drawer │ Output Log │ Timeline │ Blender 作业 │ Lint/Problems                  │
├────────────────────────────────────────────────────────────────────────────────────┤
│ 状态栏: backend=WebGPU · FPS · draw calls · tris · 显存 · Blender 4.5.10 · build 状态 │
└────────────────────────────────────────────────────────────────────────────────────┘
```

**面板映射**

| UE5 / Unity 对应 | GloamingLegend v2 | 现有能力来源 |
| --- | --- | --- |
| 菜单栏 + Main Toolbar / Toolbar | 菜单 + 主工具栏：保存、撤销重做、变换模式、吸附、坐标空间、视口模式、运行组（PIE）、构建、截图 | M3 命令总线、M8-B2 |
| World Outliner / Hierarchy | 左侧 World Outliner：场景树 + 搜索 + 可见性 / 锁定（保留 opaque 标签） | M3、M4-B |
| Place Actors / Create | 左侧「放置」面板：图元、灯光、相机、anchor + 资产拖入 | 新增 |
| Viewport / Scene + Game | 中央视口：WebView2 保真 + 可选原生 draft；Gizmo；书签 / 测量 / 剖切（M9-D 已有 9 槽书签、两点测量、单平面剖切） | M3、M5、M9-D |
| Details / Inspector | 右侧 Details：Transform → 组件 → 材质 / 灯光 / 相机 + 搜索 + 添加组件；未选中时显示 World Settings（HDRI / 曝光 / 后处理 / 重力） | M3、M6-C、M8-A |
| Content Drawer / Project | 底部 Content Drawer：资产库 + 纹理 + 模型 + 材质 + 模板 | M6、M8-C |
| Output Log / Console | 底部 Output Log：构建、Blender 作业、警告过滤 | 新增整合 |
| Timeline / Animation | 底部 Timeline：现有 4 轨 | M8-B2 |
| Play (PIE) / Play | 主工具栏运行组：▶ 运行 / ⏸ 暂停 / ⏹ 停止 | 新增（依赖 M11 视口与 M13 物理） |
| 左侧 Rail（场景 / 资产 / 构建 / 作业 / 审计 / AI / 设置） | 拆为面板入口 + 菜单项，全部接通真实能力：构建→CLI build；作业→BlenderJobOrchestrator；审计→lint / audit；AI→MCP / snapshot；设置→偏好 | M7-D、M9-A、M9-C |
| 状态栏残留 | 修掉 `SaveStateLabel` 写死的「未写回（M4）」 | — |

**快捷键（对齐 UE / Unity 约定）**

| 键位 | 动作 |
| --- | --- |
| Q / W / E / R | 选择 / 移动 / 旋转 / 缩放 |
| F | 聚焦选中对象 |
| Alt + 鼠标左键拖拽 | 视口 orbit（编辑态） |
| 右键拖拽 | 第一人称环视（运行态） |
| Ctrl + K | 命令面板（保留现有） |
| Ctrl + Z / Y、Ctrl + S、Ctrl + D、Delete | 撤销 / 重做、保存、复制、删除 |
| Alt + P / Esc | 运行（PIE）切换 / 退出运行 |
| Ctrl + Space | 最大化视口 |

**技术路线（D22）**

- **A（推荐）**：工作台整体改为 WebView2 内托管的 Vue 3 + TypeScript + Vite 应用（HTML / CSS），WPF 退为薄宿主（窗口、文件对话框、单实例、启动编排）。WPF 侧已有能力（命令总线、SceneDocument、快照、Designer 写回）通过本地消息桥接暴露。理由：UE / Unity 式停靠、浮窗、主题、快捷键、Gizmo HUD 在 Web 层更容易做；同时落地你点名的 Vue / TS / HTML / CSS；与 three.js 视口同处一个 DOM，消除 HwndHost airspace 限制。现有原生 draft 视口保留为可选模式。
- **B**：保留 WPF XAML 增量改造（重排布局 + 补面板）。更快，但停靠 / 浮窗 / 皮肤受限，两套 UI 技术长期并存。
- **风险**：WebView2 性能与调试链路需验证（M2 / M3 已用 WebView2，基础可行）。

**M10 出口**：编辑器冒烟 PASS；右键 / 拖拽 / 快捷键清单 100% 通过；原 M3–M5 编辑器测试迁移后全绿；禁用入口清零。

### 4.2 写实质感（M11）—— Schema v2 + 渲染管线 + 资产

**（a）Scene Schema v2（材质扩展，兼容 v1，走 M9-B 迁移链）**

| 类别 | 新增字段 |
| --- | --- |
| 贴图槽 | `textures: { baseColor?, normal?, metallicRoughness?, occlusion?, emissive? }`，每项含 `assetId`（可选 `uvSet`） |
| 材质扩展 | `emissiveStrength`（KHR_materials_emissive_strength）、`clearcoat` + `clearcoatRoughness`；P1：`sheen`、`transmission`、`ior`、`iridescence`、`anisotropy` |
| 环境 | `hdri`（资产引用）、`environmentIntensity`、`rotationY`、`backgroundColor`、`exposure`、`toneMapping: linear \| aces \| agx \| reinhard` |
| 后处理组 | `post: { bloom:{threshold,strength,radius}, ao:{enabled,radius,intensity}, dof:{enabled,focusDistance,aperture,focalLength}, smaa, vignette, grain }` |
| 资产类型 | `model`（GLB）、`texture`（KTX2 / WebP / PNG）、`hdri`（equirect，HDR / EXR / KTX2）、`splat`（3DGS `.spz` / `.ply`）、`material`（可复用材质） |

**（b）runtime（`packages/runtime`）**

- 材质：GLTFLoader 的标准 / 物理材质映射（MeshStandardMaterial / MeshPhysicalMaterial）；按贴图类型设定 colorSpace（baseColor / emissive = sRGB；normal / ORM = linear）；anisotropy 8x。
- IBL：有 HDRI 资产时用 `PMREMGenerator.fromEquirectangular`；无 HDRI 才回落 RoomEnvironment；`custom` 不再绕过 IBL。
- 后处理管线：EffectComposer → RenderPass → UnrealBloomPass → GTAO / SSAO → SMAA / FXAA → OutputPass（ACES / AgX / Reinhard / Linear 可切）；可选 BokehPass（DOF）、Vignette / Grain（ShaderPass）。
- 阴影：PCFSoftShadowMap / VSM 可选，阴影贴图 2048 / 4096 档位。
- 质量档位：low / medium / high / cinematic 控制后处理与阴影开关；视口 overlay 暴露 draw calls / tris / 显存。
- WebGPU / WebGL2 双后端保持；后处理两后端都要过回归（更新 M2-C 的 drift 基线并记录原因）。

**（c）预算（Budget）**

- 从「drawCalls ≤ 150」改为「画像档位」：`interactive`（默认）drawCalls ≤ 1500、triangles ≤ 1,500,000、texture ≤ 256 MiB；`cinematic` 可再放宽；`low` ≤ 300。InstancedMesh 计 1 次 draw call。保留 hard fail 退出码 3；同步更新 M1-E 预算单测与文档。

**（d）资产来源（许可安全）**

- Blender 烘焙：M7-C 升级为完整 PBR 贴图（albedo / normal / ORM / emissive，默认 2K）。
- 外部 GLB 导入（M1-F / M6-A 已有）与资产库（M6）。
- Poly Haven / ambientCG（均为 CC0）作为可选资产源。
- 3DGS（见 §4.3）。

**（e）写实度量门（Gate 0「京都窄巷 v2」通过条件）**

1. 主体网格 100% 使用带贴图的 PBR 材质（白盒调试模式除外）；0 个「纯色图元主体」。
2. HDRI / IBL 生效 + 后处理链默认开启（bloom + AO + ACES / AgX）。
3. 与参考并排人工评审通过（固定 3 个机位、同一曝光）。
4. 1080p ≥ 60 FPS（基准机待记录，沿用 PRD「真实 GPU 性能待基准机」口径）。
5. 构建确定性：GLB SHA 稳定，固定机位视觉回归通过。

### 4.3 Blender 深度集成 + 插件 / MCP 目录（M12）

**受管 Blender**

- 版本基线 Blender 4.5 LTS（本机 4.5.10 已装于 `C:\Program Files\Blender Foundation\Blender 4.5`，不在 PATH，由 BlenderLocator 的 Program Files 探测命中）。
- 新增 `gloaming blender install|probe`：按需下载官方 zip 到 `%LocalAppData%/GloamingLegend/blender/<ver>/` 并校验 SHA-256；`GLOAMING_BLENDER` 环境变量仍优先。
- 隔离：以 `BLENDER_USER_SCRIPTS` / `BLENDER_USER_CONFIG` / `BLENDER_USER_EXTENSIONS` 指向项目内 `.blender-profile/`，不污染用户全局 Blender；无头运行沿用 `--factory-startup`（M7-A 已有）。

**配方升级（在 M7 五类配方之上）**

| 配方 | 内容 | 状态 |
| --- | --- | --- |
| `pbr-bake` | 全套贴图烘焙（albedo / normal / roughness / metallic / AO / emissive，2K），输出带贴图 GLB 或分离纹理资产 | 升级 M7-C（现仅 512 baseColor） |
| `hdri-export` | 从 Blender 场景导出 equirect HDRI（HDR / EXR） | 新增 |
| `nerf-capture` | 无头调用 BlenderNeRF（SOF / TTC / COS），产出 `transforms_train/test.json` + 图像 + 可选 `points3d.ply` 的 ZIP | 新增 |
| `splat-import` | `.spz` / `.ply` 3DGS 转为资产库资产 + 预算检查 | 新增 |
| `collision` / `polycount` | 已有（M7-E） | 复用 |
| `normalize` / `boolean` / `material-cleanup` / `decimate` / `uv-unwrap` | 已有（M7-B / M7-C） | 复用 |

**插件 / 集成目录（新增 `integrations/catalog.json`）**

- 字段：id、名称、来源 URL、固定版本 / commit、许可证、SHA-256、安装目标（Blender addon / 外部 MCP / 资产源 API）、权限与网络需求、是否随包分发。
- 规则：默认只装进项目 `.blender-profile`；GPL 工具只作可选外部进程由用户自装；核心仓库只保留清单与接入代码，不 vendor 第三方 GPL 源码。

| 集成 | 类型 | 许可 | 接入方式 | 状态 |
| --- | --- | --- | --- | --- |
| BlenderNeRF | Blender 插件 | MIT | 目录项 + `nerf-capture` 配方 | 已核实 |
| mcp-for-blender | 外部 MCP | GPL-3.0 | 目录项；用户自装；可选转发 | 已核实 |
| Poly Haven / ambientCG | 资产源 | CC0 | 资产源连接器（按需拉取 HDRI / 贴图） | 待评估 |
| Blender 自带扩展（Node Wrangler 等） | Blender 内置 | GPL（随 Blender） | 不单独分发 | — |

**3DGS 链路与许可**

- 渲染端：`@sparkjsdev/spark` 2.4.0（MIT，基准同款）作为 runtime 可插拔 splat 层；Schema 增加 `splat` 资产类型与预算项。
- 训练端：不随引擎分发（nerfstudio / gsplat 等），需要 NVIDIA CUDA，Windows 原生或 WSL2 需验证；无 CUDA 时 `nerf-capture` 仍可产出数据集，训练由用户自行处理。
- 出口：一条「Blender 模型 → BlenderNeRF 数据集 → 外部训练 → `.spz` 资产 → 场景内渲染」的端到端小物体样例。

**MCP 扩展（自有 server，M9-C 基础）**

- 新增工具候选：`asset_import`、`blender_run`、`splat_import`、`capture_view`、`physics_validate`、`scene_migrate`（均沿用 `expectedSha256` 与快照护栏）。

### 4.4 游戏 + 物理一体（M13）—— 不拆

**结论：不拆成「游戏引擎 + 物理引擎」两份。** 物理作为同一引擎内的可插拔子系统：

- 共用：SceneModel、资产库（M6）、碰撞代理（M7-E 已有 `_col_convex` / `_col_trimesh`）、编辑器、运行时、MCP、预算。
- 拆分的代价：两套场景描述、两套资产、两套回归测试与发布，与「尽量别拆」相悖。
- 物理后端：**Jolt Physics**（C++，MIT，13,338 stars，2026-12-20 仍有提交；仓库自述被 Horizon Forbidden West、Death Stranding 2 使用）。
  - 接入形态：C ABI 动态库（Windows x64，MSVC 构建）→ C# P/Invoke 供编辑器与无头仿真；Emscripten WASM 版 → Web 运行时使用（源码 C++，不是 JS / Rust 实现）。
  - 备选：若 Jolt WASM 路线受阻，降级为 Bullet（C++，zlib）WASM。
- 物理范围：刚体（static / dynamic / kinematic）、碰撞体（复用 `_col_*` 命名）、材质（摩擦 / 弹性）、约束与关节、角色控制器（胶囊 + 行走 / 跳跃）、射线与重叠查询、触发器事件、碰撞层、固定步长（60 Hz）+ 插值、确定性回放、sleeping。
- 场景层：Schema v2 增加 `physics` 段（gravity、solver 设置、刚体 / 碰撞体组件）；编辑器提供碰撞体线框可视化；PIE 可运行、暂停、单步。
- 真实物理环境模拟：刚体 / 碰撞 / 零重力 / 约束可直接在引擎内做实验并确定性回放；科学级连续介质仿真不在承诺内。
- 出口：用物理模块复现 Merry Christmas 的礼盒碎粒、糖果珠、零重力片段；物理单测（落体 / 堆叠 / 关节误差阈值）。

### 4.5 语言策略（D30）

| 语言 | 角色 | 允许边界 |
| --- | --- | --- |
| C#（.NET 10；AOT 已用于 CLI） | 引擎主体：SceneModel、Gltf、Budget、Editor 宿主、CLI、Safety、Assets、Blender / 物理编排、测试 | 核心与业务逻辑首选 |
| C++ | 原生热路径：Jolt 物理（C ABI + P/Invoke + WASM）；后续可选原生渲染加速 | 只放在独立 native 模块，不侵入 C# 业务层 |
| TypeScript + three.js | `@gloaminglegend/runtime`、Web 视口、MCP / 工具脚本 | 仅浏览器 / 运行时与工具，不写服务端 |
| Vue 3 + TS + HTML + CSS | 编辑器工作台 UI（M10，WebView2 托管） | 仅 UI 层，经桥接调用 C# 宿主 |
| Go | 可选：CLI 辅助工具、资产目录 / sidecar 服务 | 按需引入，不作引擎核心 |
| Python | 仅 Blender 生态（Blender 自带、BlenderNeRF、烘焙脚本）与可选外部训练器 | 不进入引擎运行时 |
| Java / Rust | 不引入 | 物理选 Jolt（C++）而非 Rapier（Rust）；Web 逻辑全部 TS，无 Java |

> 「避免 JavaScript」与「加入 Vue / TS / three.js」的边界：JS / TS 只存在于浏览器运行时与编辑器 UI，不进引擎核心或后端；Node 仅作构建 / 工具脚本（现状如此）。

---

## 5. 验收基准：Merry Christmas 1:1 复刻 + 做得更好（M15）

### 5.1 1:1 复刻清单（功能对齐）

| 编号 | 基准能力 | 复刻验收 |
| --- | --- | --- |
| P-01 | 360° 暖琥珀生活舱 + 深空；WASD + Shift + C 蹲下 + 右键环视 + F PointerLock + Esc | 键位与移动手感一致 |
| P-02 | 窗外发光地球 / 月球、云层、星空 | 固定机位视觉对照一致 |
| P-03 | 6 个可点击礼盒（1 个 3DGS + 5 个 GLB 潮玩），触发高斯粒子爆炸 + 爱心 + 满地糖果珠；糖果珠可再点再爆 | 交互与粒子结果一致 |
| P-04 | 摇树落黄铜铃铛 | 一致 |
| P-05 | 床铺软压褶皱 + 掀被角露明信片 | 一致 |
| P-06 | 三层阻尼抽屉书桌（拍立得 / 拐杖糖 / 迷你礼盒） | 一致 |
| P-07 | 黑胶唱片机 + 后舱气闸门转盘交互 | 一致 |
| P-08 | `V` 穿窗飞入深空，360° 绕飞船与月球 | 一致 |
| P-09 | `G` 零重力 | 一致（优先用物理模块实现） |
| P-10 | `E` 工程线框 + 点云透视 | 一致 |
| P-11 | `H` 隐藏 HUD | 一致 |
| P-12 | 两套导演运镜（9:16、16:9） | 运镜节奏与构图一致 |
| P-13 | 程序化音效（Web Audio，零外部音频） | 事件对应一致 |
| P-14 | 潮玩 GLB / `.spz` / 贴图资产 | 全部经资产库导入并通过预算 |
| P-15 | 60 FPS @ 1920×1080 | 达标（基准机实测记录） |

### 5.2 复刻的「怎么算通过」

- **功能**：每条 P-0x 有自动化脚本（Playwright 键盘 / 点击序列断言状态）或人工检查单记录。
- **视觉**：5 个固定机位下对基准截屏与本引擎截屏并排对照，差异项逐条记录、逐条签收。
- **性能**：基准机 1080p 60 FPS 与加载时间不劣于基准。
- **一致性**：全部资产经资产库、预算、lint、视觉回归门禁。

### 5.3 「做得更好」清单（相对基准的新增）

| 编号 | 增量 |
| --- | --- |
| B-01 | 用 GloamingLegend 自身管线（场景 + 资产库 + 编辑器 + Blender）制作，而非手写 5k 行 TS；场景可编辑、可复现构建 |
| B-02 | 物理：礼盒 / 糖果珠 / 零重力走 Jolt 刚体，可确定性回放 |
| B-03 | 画质：PBR 贴图 + HDRI + Bloom + GTAO + SMAA（+ 可选 DOF），质量档位可切 |
| B-04 | 导演模式：Timeline 相机轨、9:16 / 16:9 一键切换、曝光 / 调色可编辑 |
| B-05 | 质量门禁：预算、lint、固定机位视觉回归、确定性 SHA |
| B-06 | 可访问性：键位重映射、HUD 对比度 |
| B-07 | 性能：meshopt / KTX2 / 实例化，首包与运行时显存不高于基准 |
| B-08 | AI 工作流：MCP 工具可 describe / mutate / lint / screenshot / budget / 运行验证 |

### 5.4 前置 Gate 0：京都窄巷 v2

在原 `artifacts/kyoto/` 场景基础上，用 M11 新管线重做（贴图资产 + HDRI + 后处理 + 更高预算），作为 M11 出口的写实证明；不通过不进 M15。

---

## 6. 里程碑与排期（草案）

| 里程碑 | 目标 | 主要交付 | 出口标准 | 依赖 | 预估（人天） |
| --- | --- | --- | --- | --- | --- |
| M10 编辑器工作台 v2 | 面板 UE / Unity 化 | D22 选定；布局、Outliner / Details / Content Drawer / Output Log / Timeline、Gizmo、PIE 工具栏、快捷键、禁用入口接线 | 冒烟 + 交互清单 100% 通过；旧编辑器测试迁移全绿 | D22 | 40–60 |
| M11 写实质感 | Schema v2 + PBR + 后处理 + HDRI + 预算画像 | Schema v2 + 迁移、runtime 后处理 / IBL / 物理材质、预算档位、检查器贴图槽、京都窄巷 v2 | Gate 0 五条全过 | 可与 M10 并行 | 50–70 |
| M12 Blender 管理 + 插件目录 + 3DGS | 受管 Blender、配方升级、catalog、BlenderNeRF 管线、splat 运行时 | 安装器、`pbr-bake` / `hdri-export` / `nerf-capture` / `splat-import`、`catalog.json`、splat 渲染、MCP 扩展 | 端到端样例（含小物体 3DGS）+ 许可清单审查通过 | M11 | 45–65 |
| M13 物理一体 | Jolt 模块 + 场景 / 编辑器 / 运行时接入 | C ABI + C# 绑定 + WASM、`physics` schema、碰撞体可视化、PIE、确定性回放、单测 | 物理单测阈值通过 + 礼盒 / 零重力片段演示 | M11 | 50–70 |
| M14 电影质感 + 导演模式 | 调色 / DOF / 曝光 / 运镜时间线 / 录屏 | 后处理参数面板、Timeline 相机轨、9:16 / 16:9、录制 | 两套导演运镜在 v2 场景跑通 | M10、M11 | 25–40 |
| M15 Merry Christmas 1:1 + 更好 | 基准复刻 | P-01..P-15、B-01..B-08、验收报告与截图 | 复刻清单 + 视觉对照签收 + 60 FPS | M10–M14 | 60–90 |

> 工时按 PRD 的 25 h/周口径折算需开工后校准（草案合计约 270–395 人天）。必做顺序：M10、M11、M12、M13；M14、M15 为验收型里程碑。每期只发可验证的一小步。

---

## 7. 风险与应对

| 风险 | 概率 | 影响 | 应对 |
| --- | --- | --- | --- |
| 「真实世界水平」无客观阈值，验收争议 | 高 | 高 | Gate 0 五条 + §5 清单 + 固定机位并排评审，先立标准再动工 |
| Jolt WASM 在 Web 端构建 / 性能不达标 | 中 | 中 | 先做 1 天 spike；失败回落 Bullet WASM；原生侧不受影响 |
| 3DGS 训练需要 NVIDIA CUDA（Windows 支持不确定） | 中 | 中 | 训练端保持可选外部步骤；引擎只承诺消费 `.spz` / `.ply`；BlenderNeRF 数据集功能不依赖 GPU 训练 |
| 许可：GPL 插件 / 第三方资产 | 中 | 高 | catalog 固定许可字段；GPL 仅外部进程；CC0 资产源；同步更新 NOTICE |
| WebView2 工作台重写影响既有 M3–M5 能力与测试 | 高 | 中 | 分步迁移；保留命令总线 / 桥接；每步冒烟回归 |
| 后处理 + HDRI 改变渲染基线，M2-C / M7-C / M9-A 视觉回归失败 | 高 | 中 | 按新管线重建基线并记录原因（沿用既有迁移流程） |
| Blender 烘焙（Cycles）耗时 / 依赖 GPU | 中 | 低 | 内容哈希缓存（M7-D 已有）+ 采样 / 分辨率档位 |
| 范围膨胀（一次做到 UE 级） | 高 | 高 | 里程碑出口写死；非目标清单（§3.2）；每期只发可验证的一小步 |

---

## 8. 拍板结果（D22–D30）

2026-12-21 作者确认「按推荐走」：D22–D30 全部按推荐选项拍板，已记录于 [ADR-051](adr/ADR-051-Overhaul-Plan-Decisions.md)，本方案由草案转为已批准，M10 起开工。

| 编号 | 议题 | 推荐（已采纳） | 状态 |
| --- | --- | --- | --- |
| D22 | 编辑器工作台技术路线 | WebView2 内 Vue 3 + TS 重写工作台，WPF 退为薄宿主；备选 WPF 增量改造 | 已拍板 |
| D23 | 默认色调映射 | AgX 默认、ACES 可选（会改既有基线） | 已拍板 |
| D24 | 物理后端与拆分 | Jolt（C++ / MIT）+ C ABI / WASM；不拆引擎 | 已拍板 |
| D25 | Blender 管理 | 受管安装（pin 4.5 LTS）+ 每项目 addon profile；备选仅探测系统安装 | 已拍板 |
| D26 | 3DGS 路线 | 阶段 1 导入 `.spz` / `.ply` 渲染（SparkJS）；阶段 2 BlenderNeRF 数据集 + 可选外部训练 | 已拍板 |
| D27 | 第三方插件治理 | GPL 仅外部进程、不 vendor；catalog 字段与审核门 | 已拍板 |
| D28 | 预算 | 默认档 1500 draw calls / 1.5M tris / 256 MiB 贴图；InstancedMesh 计 1 | 已拍板 |
| D29 | 基准验收 | 按 §5 清单 + 固定机位对照 + 60 FPS @ 1080p 签收 | 已拍板 |
| D30 | 语言边界 | 按 §4.5 表 | 已拍板 |

---

## 9. 附：13 个 skill 诉求的落点

| 诉求 | 落点 |
| --- | --- |
| 竞品拆解（bench） | §2 基准技术拆解与 §2.4 差距对照 |
| 问题框定 / 读需求（frame / scope） | §1 复盘、§3 目标与非目标 |
| 用户故事 / 写PRD / PRD生成（stories / prd） | §4 方案、§5 复刻清单与验收标准 |
| 需求优先级排序 | §6 里程碑顺序与依赖 |
| 设计验收（qa）/ 设计复盘（retro） | §5.2 通过条件、§7 风险、M15 出口 |
| Web 页面设计（flow-web）/ 设计提取（extract） | §4.1 工作台布局与面板映射、§4.2 材质与资产字段 |
| 用户研究（probe） | 本方案未做新访谈；后续可用访谈校准「日常创作痛点」 |

---

## 10. 参考来源（核实时间 2026-12-20）

- BlenderNeRF：https://github.com/maximeraafat/BlenderNeRF
- mcp-for-blender（原 blender-mcp）：https://github.com/ahujasid/mcp-for-blender
- 验收基准仓库：https://github.com/karlmoriaty/3d-map-everywhere （`maps/merry-christmas-miss-ranran/`，MIT）
- 基准 Live：https://karlmoriaty.github.io/3d-map-everywhere/play/merry-christmas-miss-ranran/
- SparkJS：https://www.npmjs.com/package/@sparkjsdev/spark （2.4.0，MIT）
- Jolt Physics：https://github.com/jrouwe/JoltPhysics （MIT）
- three.js：https://github.com/mrdoob/three.js
