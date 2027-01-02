# PBR 素材与电影化后期自研计划 / 进度 v0.1

> 状态：**两条自研线持续推进** —— 程序化 PBR 贴图库（18 套材质 + ORM 通道打包 + 预算档案 + viewer 材质接入）与运行时 clean-room 电影化后期（调色 / 17³ 3D LUT 与自定义 `.cube` 导入导出 / 胶片高光光晕 Halation / 横向变形镜头拉丝 / 径向镜头畸变与色散 / 相机运动模糊与深度视差 / 体积天空散射与体积云 / 宽银幕遮幅 / 屏幕空间体积光 / 深度感知体积雾 + viewer Cinematic FX 控件）。
> 原则：**不引入外部素材/着色器仓库，不复制任何第三方代码或贴图**；本切片所有贴图由项目脚本生成、所有 shader 为项目原创 GLSL。只参考公开图形学思路（PBR 通道、色彩分级、径向散射、Bloom 等通用概念），不携带外部署名或来源依赖。

## 1. 自研线一：程序化 PBR 贴图 / 材质

- 生成器：`tools/pbr-texture-gen.mjs`（PNG 编码、确定性生成、清单、`--check` 校验）+ `tools/lib/pbr-materials.mjs`（18 套可平铺材质配方，纯 Node 内置模块，零运行时依赖）。
- 每套材质输出 **7 张** 256×256 PNG：`albedo.png`（RGB，sRGB）、`normal.png`（RGB，切线空间）、`orm.png`（RGB，R=AO / G=roughness / B=metallic，glTF 约定通道打包，供 three.js `aoMap`/`roughnessMap`/`metalnessMap` 共用）、`roughness.png` / `metallic.png` / `ao.png` / `height.png`（灰度，保留给外部工具与逐通道校验）；全部基于周期噪声/整数周期图形，可无缝平铺。
- 材质清单（`apps/interior-viewer/public/assets/materials/manifest.json`，`origin: "procedural-original"`，`license: "Apache-2.0"`）：
  - `oak`：暖色橡木纹（年轮 + 纤维 + 毛孔，粗糙度 0.55–0.85）
  - `pine`：深绿松针（高/低频噪声混合，粗糙度 0.74–0.90）
  - `brass`：拉丝黄铜（条纹噪声 + 铜绿，金属度 >0.9，粗糙度 0.22–0.56）
  - `marble`：奶油大理石（湍流纹理 + 细矿脉，粗糙度 0.2–0.44）
  - `velvet`：深红丝绒（32 周期织纹 + 绒面噪声，粗糙度 0.68–0.96）
  - `gift-red`：红底金斜纹 + 圆点礼品纸（金墨金属度 0.32–0.52）
  - `gift-green`：墨绿底金细线 + 圆点礼品纸
  - `plaster`：暖灰泥（云状/抹刀叠加 + 细孔斑点，粗糙度 0.78–0.94）
  - `stone`：暖色洞石（层理 + 颗粒 + 孔蚀，粗糙度 0.55–0.89）
  - `terracotta`：釉面陶土（陶胎/釉色混合 + 周期冰裂纹）
  - `linen`：燕麦色亚麻（48 周期经纬织纹 + 竹节/麻点）
  - `walnut`：深色胡桃木（旋涡年轮 + 纤维 + 毛孔）
  - `leather`：焦糖色荔枝纹皮革（细颗粒 + 折痕压暗 + 磨耗噪声）
  - `ceramic`：靛蓝斑点釉面陶（釉料流动 + 高频斑点）
  - `knit`：绯红北欧针织（16 列罗纹 + 24 行针脚 + 斜向费尔岛浅色条带）
  - `brick`：风化红陶砖（4×8 错缝砌筑 + 灰缝凹陷 + 逐砖色差/孔蚀）
  - `snow`：松软积雪（低频雪丘 + 粉末噪声 + 高光冰晶闪点）
  - `frost`：蓝白窗霜（周期羽状结晶纹 + 冰脉噪声 + 低粗糙度冰面）
- 生成物总计 **126 张贴图 + manifest，5,803,650 字节**；运行时实际上传 albedo/normal/orm 共 3 张/材质，估算 GPU 字节 **14,155,776**（18×3×256²×4，较分离 5 贴图方案 23,592,960 降低 40%）；`node tools/pbr-texture-gen.mjs` 生成，`--check` 解码 PNG 逐像素校验（跨 zlib 版本稳定）。
- PBR 资产预算档案：`PBR_BUDGET_PROFILES` 提供 `mobile`（≤128 / ≤8 材质 / ≤2,500,000 文件字节 / ≤6,000,000 GPU 字节）、`desktop`（≤256 / ≤20 / ≤6,000,000 / ≤16,000,000）、`cinematic`（≤512 / ≤32 / ≤16,000,000 / ≤64,000,000）；`evaluatePbrBudget(summary, profile)` 返回 `{ profile, status, checks[resolution,materials,fileBytes,gpuBytes] }`；CLI `--budget-profile mobile|desktop|cinematic` 在超限时输出 `PBRT1002` 并退出 1，当前 18 套 256² 库通过 `desktop` 与 `cinematic`、按设计拒绝 `mobile`；CI `PBR procedural texture check (M12)` 步骤升级为 `--check --budget-profile desktop`。
- 测试 `tools/pbr-texture-gen.test.mjs` **5/5**：确定性/通道布局/18 材质覆盖、PNG 编解码往返、接缝连续性 + 法线长度/材质金属度/粗糙度语义 + ORM 逐像素等于 R=ao/G=roughness/B=metallic、CLI 生成/manifest/篡改检测、预算档案（desktop/cinematic 通过、mobile 拒绝并输出 `PBRT1002`、未知/缺失 profile 报错）；CI 新增 `PBR procedural texture check (M12)` 步骤。
- viewer 接入 `apps/interior-viewer/src/christmasDemo.ts`：
  - 启动时并行加载 18 套材质、**每套仅 3 张贴图**（`albedo.png` / `normal.png` / `orm.png`，`TextureLoader`，`RepeatWrapping`，albedo sRGB、normal/orm 线性空间），同一张 `orm.png` 同时担当 `roughnessMap`（G）/`metalnessMap`（B）/`aoMap`（R），失败自动回退到纯色 `MeshStandardMaterial`。
  - 应用：树干 `oak`、三层树冠 `pine`、树顶与两只黄铜铃 `brass`、糖果碗 `marble`、树下丝绒地毯 `xmas-velvet-rug` `velvet`、12 个礼盒按红/绿两款礼品纸贴图（`gift-red`/`gift-green`）、石材壁炉地台 `xmas-stone-hearth` `stone`、陶土花盆 `xmas-terracotta-pot` `terracotta`、亚麻礼盒垫 `xmas-linen-mat` `linen`、两支灰泥蜡烛 `xmas-plaster-candle-*` `plaster`，以及新增胡桃木柴 `xmas-walnut-log-*` `walnut`、两本皮革颂歌书 `xmas-leather-book-*` `leather`、靛蓝陶瓷马克杯与把手 `xmas-ceramic-mug`/`xmas-ceramic-mug-handle` `ceramic`、两条折叠针织毯 `xmas-knit-throw-*` `knit`，以及新增砖砌壁炉 `xmas-brick-fireplace` `brick`、气闸旁两处积雪堆 `xmas-snow-drift-*` `snow`、床头冰霜窗 `xmas-frost-window` `frost`；为 `aoMap` 补齐 `uv1`。
  - `ChristmasDemoSnapshot.materials` 暴露已加载材质 ID；HUD 显示 `PBR 18`；`dispose()` 统一释放几何、材质与贴图。
  - 混合场景验证：Playwright E2E `renders a mixed PBR Christmas diorama with a 3DGS splat layer` 同时启用 `?demo=christmas&backend=webgl2&splatAsset=sample-lobby`，断言 18 套 PBR 材质与 48 高斯 splat 层共存、场景根/砖砌壁炉贴图正常且无 console 错误（15.9s 通过）。

## 2. 自研线二：clean-room 电影化渲染后期

- `packages/runtime/src/index.ts` `PostSettings` 扩展：
  - `grade?: { preset: "neutral"|"warm"|"cool"|"teal-orange"|"noir"|"vivid"; intensity: 0..2 }`
  - `lut?: { preset?: "bleach-bypass"|"golden-hour"|"moonlight"|"cross-process"; custom?: { size: 2..65; title; values: R-fastest RGB rows }; intensity: 0..2 }`
  - `volumetric?: { enabled; intensity: 0..3; decay: 0.5..0.99; threshold: 0..2; samples: 4..48; center: [u,v] }`
  - `fog?: { enabled; density: 0..1; color: [r,g,b] 0..4; heightFalloff: 0..2; baseHeight: -100..100; maxDistance: 1..100; steps: 4..48; sunDirection: 归一化向量; sunColor: 0..4 }`
  - `anamorphic?: { enabled; strength: 0..2.5; threshold: 0.4..6; tint: [r,g,b] 0..1; stretch: 0.05..0.8 }`
  - `lens?: { enabled; distortion: -0.8..0.8; chromatic: 0..0.05; center: [u,v] }`
  - `halation?: { enabled; strength: 0..2.5; threshold: 0.4..6; radius: 0.005..0.1; tint: [r,g,b] 0..1 }`
  - `matte?: { enabled; aspect: 1.0..3.0; feather: 0..0.1; opacity: 0..1 }`
  - `motionBlur?: { enabled; strength: 0..2; samples: 2..24; maxBlur: 0.002..0.08; depthParallax?: 0..1 }`（`depthParallax` 可选，省略或 0 时保持原均匀相机运动模糊）
  - `sky?: { enabled; intensity: 0..2; coverage: 0..1; density: 0..1; speed: 0..2; steps: 4..24; sunDirection: 归一化向量; zenithColor: [r,g,b] 0..2; horizonColor: [r,g,b] 0..2; sunColor: [r,g,b] 0..2; cloudColor: [r,g,b] 0..2 }`
  - 解析函数 `readPostSettings` 导出并容错/夹取；`resolvePostSettings` 在 high/medium 保留 grade/lut/volumetric/fog/sky/halation/anamorphic/lens/matte/motionBlur，low 关闭整条链。
- 新原创 GLSL Pass：
  - 管线顺序：`RenderPass → VolumetricFog → SkyScattering → SSAO → Bokeh → Bloom → Halation → AnamorphicStreak → ColorGrade → Lut → VolumetricLight → LensDistortion → CameraMotionBlur → Vignette/Grain → WidescreenMatte → SMAA → OutputPass`。
  - 相机运动模糊（`computeCameraMotionVector` + `CameraMotionBlurShader`，LensDistortion 后、Vignette/Grain 前）：纯函数根据前后帧相机世界位置/四元数/fov/aspect 估计相机局部旋转（YXZ 欧拉：yaw/pitch/roll）与当前相机局部平移（right/up/forward），换算成 UV 平移 `velocity`、径向 `zoom` 与屏幕旋转 `rotation`（角度增益 6、平移增益 0.22、变焦增益 0.6，按 `maxBlur` 峰值夹取）；Pass 每帧采样相机并与上一帧比较，静态相机输出零向量；`CameraMotionBlurShader` 在 2..24（上限 24 循环）个时间采样上沿 `velocity + swirl(centered, rotation) + centered * zoom` 对称积分，零向量时严格退化为原像素，避免静态画面回归。
  - 带深度视差的物体运动模糊（`motionBlur.depthParallax`，当前 `motion-blur` 预设 0.65）：启用时在运动帧以同一相机把场景深度渲染到独立 `Gloaming.MotionBlurDepth` 深度目标（静态帧跳过额外深度渲染），`CameraMotionBlurShader` 逐像素按透视深度线性化，计算中心焦平面深度与当前像素深度之比（夹取 0.15..4.0）并按 `depthParallax` 混合缩放运动向量，使近景物体模糊大于远景/天空；resize/DPR 同步深度目标尺寸，`dispose()` 释放深度纹理与目标；`depthParallax` 省略时输出对象保持原字段（向后兼容）。
  - 体积天空散射与体积云（`SkyScatteringShader` + `sky` 预设，VolumetricFog 后、SSAO 前）：启用时以同一相机把场景深度渲染到独立 `Gloaming.SkyDepth` 深度目标（颜色目标 `Gloaming.SkyDepthColor`），避免占用 EffectComposer 供体积雾读取的深度；片元用逆投影与相机世界矩阵重建视线，按线性深度 `smoothstep(cameraFar*0.995, cameraFar, depth)` 仅替换远景/天空像素，保留前景几何；天空按仰角混合 `zenithColor`/`horizonColor` 与太阳方向幂次辉光（`sunColor`），在相机上方 28..72 高度区间（`28/dir.y`..`72/dir.y`，上限 600）沿视线至多 24 步（`steps` 4..24）采样 3D value-noise 云层，`coverage`/`density`/`speed`/`time` 控制云量、密度与漂移，`cloudColor` 受太阳前向散射照亮并做透过率累积，结果乘 `intensity`；resize/DPR 同步深度目标，`dispose()` 释放；`sunDirection` 解析归一化、颜色夹取 0..2、字段容错默认。
  - 3D LUT（`buildColorLutData` + `LutShader`，ColorGrade 后、VolumetricLight 前）：纯 TS 确定性烘焙 17³ LUT（`COLOR_LUT_SIZE=17`，RGBA8 19,652 字节）为 2D atlas（宽 17 = R，高 289 = B 切片×G），内置 4 套原创色彩变换：`bleach-bypass`（去色 45% + 高对比 + 冷银提升）、`golden-hour`（暖金高光 + 提亮）、`moonlight`（冷蓝降饱和 + 暗部蓝移）、`cross-process`（强 S 曲线 + 青蓝暗部/暖黄高光）；`LutShader` 将 HDR 输入按 peak 归一化，在两个相邻 B 切片上以 `texture2D` 采样并由硬件完成 R/G 双线性，再按 B 小数 `mix` 得到三线性 LUT 结果并乘回 peak，按 `intensity` 与原色混合；`DataTexture`（LinearFilter/ClampToEdge/无 mipmap）随管线 dispose 释放。
  - 自定义 `.cube` I/O：`parseCubeLut(text)` 解析 Adobe CUBE 3D LUT（`TITLE`、`LUT_3D_SIZE 2..65`、`DOMAIN_MIN/MAX 0..1`、`#` 注释、BOM/CRLF、大小写不敏感），严格校验行数（N³）、数值有限性、尺寸范围与输入 domain，拒绝 1D LUT/`LUT_3D_INPUT_RANGE`/未知关键字并抛出可读错误；`serializeCubeLut({size,title,values})` 写出 6 位小数 `.cube` 文档；`buildColorLutCube(preset)` 将内置预设烘焙为 17³ `.cube` 文本；`readPostSettings` 对 `lut.custom` 校验 size 2..65 与 values 数量 `size³×3` 并夹取到 0..1，无效 custom 回退到 preset（默认 bleach-bypass），`resolvePostSettings` 深拷贝 custom values；管线优先使用 custom atlas，否则使用内置预设。
  - `WidescreenMatteShader`（Vignette/Grain 后、SMAA/OutputPass 前）：比较目标内容宽高比 `aspect` 与视口 `viewAspect`，目标更宽时按 `0.5 * viewAspect / aspect` 计算上下黑边、更窄时按 `0.5 * aspect / viewAspect` 计算左右黑边，`smoothstep` 羽化 `feather` UV 后按 `opacity` 叠加黑边；`viewAspect` 随 resize 更新，遮幅区域不受 grain/vignette 污染。
  - `HalationShader`（Bloom 后、AnamorphicStreak 前）：16 点黄金角螺旋核（半径 `radius`，X 方向按 `aspect` 校正保持像素圆形，权重随距离从 1 线性衰减到 0.55），以 `smoothstep(threshold, threshold*1.6, luma)` 提取 HDR 高光，平均后乘 `tint * strength * 1.9` 叠加回原图，形成环绕亮部的暖红胶片光晕；aspect 随 resize 更新。
  - `AnamorphicStreakShader`（Halation 后、ColorGrade 前）：以当前 UV 为中心做 24 组水平对称采样（最大偏移 `stretch` UV，高斯权重），对左右样本按 `smoothstep(threshold, threshold*1.8, luma)` 提取 HDR 高光并加权平均，再乘 `tint * strength * 2.8` 叠加回原图，形成冷色横向镜头拉丝；静态画面下结果确定可复现。
  - `ColorGradeShader`（AnamorphicStreak 后）：线性 HDR 空间的饱和度/对比度（0.18 灰点）/色温/阴影与高光分离色调；`GRADE_PRESET_PARAMS` 6 组参数，强度从恒等（1,1,0,0）线性插值。
  - `VolumetricLightShader`（ColorGrade 后）：屏幕空间径向散射（沿指向 `center` 的射线采样最多 48 步，亮部阈值 + 逐样本 decay + 画面边缘渐隐），aspect 随 resize 更新。
  - `LensDistortionShader`（VolumetricLight 后、Vignette/Grain 前）：以 `center` 为中心按宽高比归一化半径 `r²`，`scale = 1 - distortion * 0.6 * (1 - r²)`（四角 scale=1 不采样越界；正 distortion 放大中心形成鱼眼/桶形，负值枕形），R/B 通道按 `scale ± chromatic * r²` 径向错位采样并夹取到 `[0.001, 0.999]`，aspect 随 resize 更新。
  - `VolumetricFogShader`（紧接 RenderPass，位于 SSAO/Bokeh/Bloom 之前）：给 composer 两个 render target 挂载 `DepthTexture`，在 RenderPass 写出场景后读取 readBuffer 深度重建世界空间视线；沿视线最多 48 步（4..48）做指数高度衰减 + 3D value-noise 雾絮的 Beer-Lambert 积分，带太阳方向前向散射项，并按场景深度在几何表面截断；`setSize/setPixelRatio` 同步深度纹理尺寸并更新 `cameraNear/Far`、逆投影与相机矩阵。
  - 阴影质量分级与 PCSS 接触硬化软阴影：`ResolvedQualitySettings` 新增 `shadowMapSize`、`shadowType` 与 `shadowRadius`，`qualitySettings` 返回 high（2048²/PCFSoftShadowMap/PCSS radius 6）、medium（1024²/PCFShadowMap/radius 1，启用阴影）、low（512²/BasicShadowMap/radius 0，关闭）；运行时把原创 Gloaming PCSS GLSL 安装到 `shadowmap_pars_fragment` 的 PCFSoft 分支（`shadowRadius > 0` 时先做 12 点黄金角阻塞物搜索，再按接收面与平均阻塞物深度比缩放 16 点黄金角 PCF 滤镜半径，实现接触处硬、远离处软的可变半影；`shadowRadius = 0` 保持原 9-tap PCFSoft），导出的 `applyShadows(root, settings)` 统一设置 DirectionalLight/SpotLight `castShadow`、`shadow.mapSize`、`shadow.radius`，禁用或尺寸变化时释放旧 `shadow.map`；`Experience.setQuality` 同步切换 `shadowMap.enabled/type/needsUpdate` 并标记场景材质重编译；viewer 质量按钮说明更新；runtime 新增 `applyShadows` 与 PCSS chunk 单测（31/31），Playwright 主 E2E 在 low/medium/high 切换后断言 renderer 阴影开关/过滤类型（0/1/2）、全部投影灯贴图尺寸（2048/1024）与半径（0/1/6）并 22.1s 通过且无 console 错误。
  - 运行时 API：`Experience.setPostSettings(post | null): boolean`、`Experience.getPostSettings(): PostSettings | null`；WebGL2 动态重建 post 管线，WebGPU 直渲后端返回 false（不做隐式降级）；`CINEMATIC_FX_PRESET_IDS` / `CINEMATIC_FX_PRESETS` / `postSettingsForFxPreset` 提供 14 套 viewer 预设（`filmic`/`warm`/`cool`/`teal-orange`/`noir`/`volumetric`/`atmosphere`/`anamorphic`/`fisheye`/`halation`/`widescreen`/`bleach-bypass`/`motion-blur`/`sky`），均返回深度拷贝的新对象。
- 观看器 Director 新增 **Cinematic FX** 区块：`fx-preset` 下拉（Off + 14 预设 + 导入后动态 `custom` 项）与 `fx-status` 读数，以及 `IMPORT LUT`（`fx-lut-file`，接受 `.cube`）/ `EXPORT LUT`（`fx-lut-export`，下载当前预设或自定义 LUT 的 `.cube`）与 `fx-lut-note` 状态（`CUBE LUT`/`LUT LOADED · N³`/`LUT EXPORTED · N³`/`LUT IMPORT FAILED`/`NO ACTIVE LUT`）；导入时基于当前 `getPostSettings()` 合并 `lut.custom` 并保留其余后期参数，解析失败不改动当前画面；切换时即时重建管线；WebGL2 后端生效，WebGPU 提示 `FX NEEDS WEBGL2 BACKEND`；默认 Off，不改变既有 WebGL2/WebGPU 对比基线。
- 测试：
  - `tests/runtime/post-effects.test.ts` **7 项**（lut/custom 解析/夹取/质量档深拷贝/预设/GLB 读取、17³ LUT 烘焙测试、`.cube` 解析/序列化/预设导出回读与 15 种畸形文档拒绝，以及 `motionBlur` 解析/夹取/深拷贝/预设/GLB（含可选 `depthParallax` 0..1 解析与省略兼容）与 `computeCameraMotionVector` 相机运动向量测试：静止为零、yaw/pitch/roll/推拉/横移方向分量、fov 与 aspect 缩放、峰值夹取与下限，并包含 `sky` 解析/夹取/方向归一化/默认值/深拷贝/预设/GLB 与 `CINEMATIC_FX_PRESET_IDS` 14 预设断言）；runtime 测试 **114/114**。
  - `tests/e2e/viewer.spec.ts` `applies clean-room cinematic post effects through WebGL2`（`?backend=webgl2`）：默认 `getPostSettings()=null`；选择 `volumetric` 后校验 grade/bloom/volumetric/vignette/grain 设置、前后画布截图 `meanPercent > 0.8` 且 `over2PercentRatio > 0.01`；切 `noir` 后 grade 为 noir 且无 volumetric；切 `atmosphere` 后校验 fog(density 0.09/steps 16/maxDistance 14)/grade warm 0.7 且截图相对基线 `meanPercent > 0.5`、`over2PercentRatio > 0.005`；切 `anamorphic` 后校验 anamorphic(strength 0.9/threshold 0.95/tint [0.35,0.55,1]/stretch 0.4)/grade cool 0.55、无 fog/volumetric，且截图相对基线 `meanPercent > 0.8`、`over2PercentRatio > 0.008`；切 `fisheye` 后校验 lens(distortion 0.55/chromatic 0.012/center [0.5,0.5])/grade warm 0.7、无 fog/anamorphic，且截图相对基线 `meanPercent > 0.8`、`over2PercentRatio > 0.008`；切 `halation` 后校验 halation(strength 0.85/threshold 0.9/radius 0.035/tint [1,0.36,0.16])/grade teal-orange 0.6/grain 0.05、无 lens/anamorphic，且截图相对基线 `meanPercent > 0.8`、`over2PercentRatio > 0.008`；切 `widescreen` 后校验 matte(aspect 2.39/feather 0.004/opacity 1)/grade warm 0.75、无 halation/lens，且截图相对基线 `meanPercent > 2`、`over2PercentRatio > 0.1`；切 `bleach-bypass` 后校验 lut(bleach-bypass/1)/grade warm 0.35/grain 0.045、无 matte/lens，且截图相对基线 `meanPercent > 0.8`、`over2PercentRatio > 0.008`；导出当前 `.cube` 断言文件名 `gloaming-bleach-bypass-*.cube`、`TITLE "bleach-bypass (GloamingLegend procedural LUT)"`、`LUT_3D_SIZE 17`；导入畸形 `.cube` 断言 `LUT IMPORT FAILED` 且保留原 bleach-bypass 设置；导入 2³ 通道互换 `.cube` 后断言 `FX CUSTOM LUT`、下拉为 `custom`、`lut.custom` 为 `{size:2,title:"Channel Swap",values:[...]}`、`intensity 1`、grade 仍为 warm 0.35 且截图相对基线 `meanPercent > 0.8`、`over2PercentRatio > 0.008`；再次导出断言 `gloaming-custom-*.cube` 包含 `TITLE "Channel Swap"` 与 `LUT_3D_SIZE 2`；切 `motion-blur` 后校验 motionBlur(strength 1.25/samples 12/maxBlur 0.035/depthParallax 0.65)/grade warm 0.7、无 lut，先截静态帧再播放相机时间线 500ms 截运动帧，断言两帧差异 `meanPercent > 0.5`、`over2PercentRatio > 0.005`，随后暂停并 STOP 重置时间线到 `0.00s`；切 `sky` 后校验 sky(enabled/intensity 1.05/coverage 0.52/density 0.6/speed 0.14/steps 12/四组颜色/归一化 sunDirection 约 [0.32075,0.83395,0.44905])/grade warm 0.6、无 motionBlur，且截图相对基线 `meanPercent > 0.5`、`over2PercentRatio > 0.005`；切回 Off 清空；无 console 错误。

## 3. 未完成与后续切片

- 渲染：WebGPU（TSL）后端 post 管线；渲染特效逐项 WebGL2/WebGPU 截图基线与 60 FPS 性能预算实测。
- PBR 素材：KTX2 压缩编码接入（当前 `--ktx2` 在缺少 KTX2 编码器时降级告警；WebP 已通过 `@gltf-transform/functions` + sharp 支持）；更多室内材质继续扩充（已加入 `brick`/`snow`/`frost`）；splat 与 PBR 材质混合场景已完成基础共存与 E2E 验证。
- 持续遵守：不引入任何第三方仓库/贴图/着色器源码；如需直接引入必须单独评审许可证与署名义务。
