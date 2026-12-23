# M15 Merry Christmas 基准进展 v0.1（诚实验收记录）

- 日期：2026-12-23
- 状态：**未达 1:1 验收；仅完成物理演示切片（M13-E 部分）与 viewer 3DGS splat 层（M12-E 部分）**

## 已完成

1. 物理演示样例：`samples/MerryChristmas/merry-christmas.scene.json`（Schema v2，45 节点 / 17 材质，38 个可映射刚体：6 礼盒、12 糖果珠（层 2）、2 黄铜铃、舱体/冷杉树/床/抽屉书桌静态体），`physics.solver` 覆盖迭代参数。
2. 确定性回放：
   - `replays/gift-burst.replay.json`：120 步，step 0 径向速度+力矩，step 20 切零重力；静态触发器传感器产生 36 个 enter/exit 事件；双跑确定性。
   - `replays/zero-gravity-candies.replay.json`：90 步零重力 16 糖果珠，32 条线/角速度命令；双跑确定性。
   - 场景 `physics scene --emit-replay --steps 30` 输出 38 刚体回放并确定性通过。
3. 自动化：`tests/GloamingLegend.Cli.Tests/MerryChristmasDemoTests.cs`（场景→回放→仿真、两份回放确定性/命令数/刚体数/触发器事件/零重力不坠落断言），CLI 测试 74/74；`tools/validate-scene.mjs` 0 errors。
4. 3DGS 运行时部分：`@gloaminglegend/runtime/physics-wasm` WASM 回放子集（与本题材无直接 UI 集成）；viewer 懒加载 SparkJS splat 层（`?backend=webgl2&splat=...`）与 48 高斯样例。

## 未完成（相对 M15 验收 P-01..P-15 / B-01..B-08）

- 无参考基准仓库（`karlmoriaty/3d-map-everywhere`）资产/场景的 1:1 复刻与固定机位视觉对照；无 5 个潮玩 GLB + `.spz` 经资产库导入与预算签收。
- 无交互式游戏外壳：WASD/Shift/C/右键/F/Esc 控制、点击礼盒爆裂玩法、摇树落铃、床铺褶皱/明信片、三层阻尼抽屉、黑胶唱片机/气闸门、穿窗飞行、`G` 零重力交互、`E` 工程线框、`H` HUD、两套导演运镜、程序化 Web Audio、60 FPS@1080p 实测。
- 物理引擎已可在 viewer 内实时运行：WASM 约束命令已接入回放，且新增 `createPhysicsSession` 实时会话与 Director `Physics PIE`（19 刚体独立演示堆 + BURST/零重力/停止清理）；但尚未把场景 `physicsBody`/`joints` 或 Merry Christmas 专属道具映射进 PIE/`createExperience`；无外部 CUDA 训练器，无法完成 Blender→数据集→训练→`.spz` 渲染端到端样例。
- M12-E Schema `assets` 注册表/`splat` 资产类型与预算项、WebGPU splat 支持未完成；M14 相机轨道预设时间线已完成（6s/60° 播放/暂停/拖动/停止与时间线步进 ZIP 录制），但自定义关键帧轨迹编辑器与两套成品导演运镜未完成；`_col_*` 碰撞代理自动装配未完成。

结论：本报告不将 M15 标记为通过；已交付可复现的物理演示数据、回放与测试，为后续补齐 1:1 视觉/交互资产提供可执行基线。
