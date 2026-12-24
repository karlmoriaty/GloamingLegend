# M15 Merry Christmas 基准进展 v0.1（诚实验收记录）

- 日期：2026-12-23
- 状态：**未达 1:1 验收；已完成物理演示切片（M13-E 部分）、viewer 3DGS splat 层（M12-E 部分）、可交互的 `?demo=christmas` WASM 圣诞 diorama（M15 交互外壳部分），以及程序化 PBR 贴图库（11 套）与 clean-room 电影化后期（调色/变形镜头拉丝/径向镜头畸变与色散/体积光/深度感知体积雾，见 `PBR-Render-Plan-v0.1.md`）**

## 已完成

1. 物理演示样例：`samples/MerryChristmas/merry-christmas.scene.json`（Schema v2，45 节点 / 17 材质，38 个可映射刚体：6 礼盒、12 糖果珠（层 2）、2 黄铜铃、舱体/冷杉树/床/抽屉书桌静态体），`physics.solver` 覆盖迭代参数。
2. 确定性回放：
   - `replays/gift-burst.replay.json`：120 步，step 0 径向速度+力矩，step 20 切零重力；静态触发器传感器产生 36 个 enter/exit 事件；双跑确定性。
   - `replays/zero-gravity-candies.replay.json`：90 步零重力 16 糖果珠，32 条线/角速度命令；双跑确定性。
   - 场景 `physics scene --emit-replay --steps 30` 输出 38 刚体回放并确定性通过。
3. 自动化：`tests/GloamingLegend.Cli.Tests/MerryChristmasDemoTests.cs`（场景→回放→仿真、两份回放确定性/命令数/刚体数/触发器事件/零重力不坠落断言），CLI 测试 74/74；`tools/validate-scene.mjs` 0 errors。
4. 3DGS 运行时部分：`@gloaminglegend/runtime/physics-wasm` WASM 回放子集（与本题材无直接 UI 集成）；viewer 懒加载 SparkJS splat 层（`?backend=webgl2&splat=...`）与 48 高斯样例。
5. 可交互圣诞 diorama（M15 交互外壳部分，`apps/interior-viewer/src/christmasDemo.ts`，URL `?demo=christmas`）：在室内场景中央程序化搭建圣诞树（树干 + 三层锥体 + 金顶球 + 10 个自发光挂饰）、2 只黄铜铃、糖果碗与 3 盏暖色点光源；实时 Jolt WASM 会话驱动 12 个礼盒与 14 颗糖果（28 刚体：地面 + 12 礼盒 + 14 糖果 + 静态触发器糖果碗），60Hz 固定步进同步 three.js 网格，糖果穿过触发器碗累计命中数；键盘 `B`/`Space` 爆发（径向+上抛速度 + Web Audio 合成三音铃和弦，可选失败不影响运行）、`G` 切换零重力、`E` 切换线框、`R` 重建世界复位、`H` 显隐 HUD；`handle.pickAndBurst` 用 `Raycaster` 将画布指针位置投射到礼盒/糖果网格，命中第一个对象即单独赋予其径向+上抛速度并记录 `lastHit`（`gift-N`/`candy-N`），画布 `pointerdown`（左键、无修饰键）触发；`W/A/S/D` 以 1.7 m/s（`Shift` 3.4 m/s）沿相机水平朝向前后左右平移，同步平移 `target` 保持朝向并限制在室内 `x/z ∈ [-4.2, 4.2]`，鼠标左键拖拽仍由 OrbitControls 环绕观察，移动时自动暂停相机时间线播放；`window` 失焦清空按键集合；`C` 蹲伏/起立（相机与 target 的 y 同步 ±0.55，下限 0.5）、`Esc` 暂停/恢复 WASM 步进（暂停期间物理世界保持但 `step()` 不推进）、`F` 开关 3 盏暖色点光源（强度 0↔基准，HUD 显示 `LIGHTS OFF`）、`T` 摇树 0.9s（圣诞树组与两只黄铜铃阻尼正弦摆动、礼盒/糖果获得轻推速度并播放铃和弦，累计 `bellsRung`）、`M` 开关程序化 Jingle Bells 循环（Web Audio 三角波 16 步旋律、240ms 步进，关闭/卸载时清理 interval 与 AudioContext，HUD 显示 `MUSIC`）。HUD 显示 `GIFTS 12 · CANDIES hit/14 · BURSTS n · T+秒 · ZERO-G/WIREFRAME/PAUSED/LIGHTS OFF/MUSIC/BELLS n/CROUCH · LAST gift-N`，状态暴露于 `window.__gloamingXmas`。新增 Playwright 测试 `runs the interactive Merry Christmas WASM demo`（本机 9.7s 通过）：断言场景根 `gloaming-xmas-root`、默认 12 礼盒/14 糖果、持续步进与触发器命中 >0、`B` 后 `BURSTS 1`、`G` 后 `ZERO-G`、`E` 后 `WIREFRAME`、`H` 隐藏/恢复 HUD、`R` 后 `BURSTS 0` 且步号回退/重力恢复；随后把 `xmas-gift-2` 投影到屏幕坐标并 `page.mouse.click`，断言 `BURSTS 1` 且 HUD 出现 `LAST gift-`、`lastHit` 为字符串；按住 `W` 450ms 后断言相机在水平面位移 >0.2 且 `target` 位移与 `position` 位移一致（<0.02 误差）；`C` 蹲伏后 y 下降 0.3..0.8 且再按恢复，`Esc` 暂停 350ms 内 `stepIndex` 不变、再按继续步进，`F` 两次切换 `LIGHTS OFF` 与 `lightsOn` false/true，`T` 两次后 HUD `BELLS 2` 且 `bellsRung=2`，`M` 两次切换 HUD `MUSIC` 与 `musicOn` true/false，且无 console 错误。

6. 程序化 PBR 贴图与材质（自研，无外部仓库/贴图）：`tools/pbr-texture-gen.mjs` + `tools/lib/pbr-materials.mjs` 生成 **11 套** 256² 可平铺 PBR 贴图（每套 albedo/normal/roughness/metallic/ao/height，共 66 张 + manifest 2,780,662 字节）：`oak`/`pine`/`brass`/`marble`/`velvet`/`gift-red`/`gift-green` 及扩展的 `plaster`/`stone`/`terracotta`/`linen`；`?demo=christmas` 将 11 套全部应用于树干、树冠、顶球与黄铜铃、糖果碗、丝绒地毯 `xmas-velvet-rug`、12 个礼盒，以及新增石材地台 `xmas-stone-hearth`、陶土花盆 `xmas-terracotta-pot`、亚麻礼盒垫 `xmas-linen-mat`、两支灰泥蜡烛 `xmas-plaster-candle-*`；HUD 显示 `PBR 11`，`window.__gloamingXmas.materials` 暴露 11 个 ID，缺失贴图自动回退纯色材质；Playwright 断言 11 套材质全部加载且无 console 错误。
7. 电影化后期（clean-room，自研 GLSL）：`PostSettings` 新增 `grade`、`volumetric`、`fog`、`anamorphic` 与 `lens`；WebGL2 后期链顺序 `RenderPass → VolumetricFog → SSAO → Bokeh → Bloom → AnamorphicStreak → ColorGrade → VolumetricLight → LensDistortion → Vignette/Grain → SMAA → OutputPass`，原创 `AnamorphicStreakShader`（Bloom 后 24 组水平对称 HDR 高光采样 + 冷色 tint 叠加形成横向变形镜头拉丝）、`ColorGradeShader`（neutral/warm/cool/teal-orange/noir/vivid）、`VolumetricLightShader`（屏幕空间径向散射 4..48 采样）、`LensDistortionShader`（以 center 为中心按宽高比归一化半径做径向畸变 + R/B 通道径向色散）与 `VolumetricFogShader`（读取场景深度重建世界空间射线，4..48 步指数高度雾 + 3D value-noise + 太阳前向散射 Beer-Lambert 积分，几何表面截断）；`Experience.setPostSettings/getPostSettings` 支持运行时重建；viewer Director 新增 Cinematic FX 预设（filmic/warm/cool/teal-orange/noir/volumetric/atmosphere/anamorphic/fisheye，共 9 套）与状态读数，默认 Off 保持既有 WebGL2/WebGPU 基线；runtime post-effects 测试与 Playwright FX 截图差异 E2E 均覆盖 `atmosphere`、`anamorphic` 与 `fisheye`；详见 `docs/milestones/PBR-Render-Plan-v0.1.md`。

## 未完成（相对 M15 验收 P-01..P-15 / B-01..B-08）

- 无参考基准仓库（`karlmoriaty/3d-map-everywhere`）资产/场景的 1:1 复刻与固定机位视觉对照；无 5 个潮玩 GLB + `.spz` 经资产库导入与预算签收。
- 交互式游戏外壳仅部分完成：`?demo=christmas` 已交付程序化圣诞 diorama、`B`/`Space` 全体爆发、鼠标点击指定礼盒/糖果单体爆发、`W/A/S/D` 水平平移 + `Shift` 加速（配合鼠标拖拽环绕观察）、`C` 蹲伏、`F` 灯光开关、`T` 摇树落铃/轻推道具、`M` 程序化 Jingle Bells 循环与单次铃和弦、`Esc` 暂停/恢复物理步进、`G` 零重力、`E` 工程线框、`R` 复位、`H` HUD、触发器糖果碗计数；仍缺右键上下文交互、指针锁定第一人称自由飞行、碰撞体阻挡与穿墙限制、床铺褶皱/明信片、三层阻尼抽屉、黑胶唱片机/气闸门、穿窗飞行、两套导演运镜、多轨完整背景音乐与 60 FPS@1080p 实测。
- 物理引擎已可在 viewer 内实时运行：WASM 约束命令已接入回放，且新增 `createPhysicsSession` 实时会话与 Director `Physics PIE`（19 刚体独立演示堆 + BURST/零重力/停止清理）；但尚未把场景 `physicsBody`/`joints` 或 Merry Christmas 专属道具映射进 PIE/`createExperience`；无外部 CUDA 训练器，无法完成 Blender→数据集→训练→`.spz` 渲染端到端样例。
- M12-E Schema `assets` 注册表/`splat` 资产类型与预算项、WebGPU splat 支持未完成；M14 相机轨道预设时间线已完成（6s/60° 播放/暂停/拖动/停止与时间线步进 ZIP 录制），但自定义关键帧轨迹编辑器与两套成品导演运镜未完成；`_col_*` 碰撞代理自动装配未完成。

结论：本报告不将 M15 标记为通过；已交付可复现的物理演示数据、回放与测试，为后续补齐 1:1 视觉/交互资产提供可执行基线。
