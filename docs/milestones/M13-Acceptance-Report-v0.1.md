# M13 物理子系统验收报告 v0.1（M13-A 阶段）

- 日期：2026-12-22
- 分支：`feat/m13-jolt-core`
- 状态：**部分完成（仅 M13-A 原生内核 + C# 封装；M13-B/C/D/E 未开始）**
- 对照契约：[M13-Physics-Contract-v0.1](M13-Physics-Contract-v0.1.md)

## 1. 交付物

| 切片 | 交付 | 验证 |
| --- | --- | --- |
| M13-A 原生 | `native/jolt/gloaming_jolt.cpp`（C ABI 封装）、`native/jolt/CMakeLists.txt`（`add_subdirectory` 固定 commit Jolt 5.7.0 + 共享库目标 `gloaming_jolt`）、`tools/build-jolt-native.ps1`（拉取 Jolt 到 `artifacts/m13/JoltPhysics`、构建并复制 `artifacts/m13/native/gloaming_jolt.dll`、输出 SHA-256） | 本机 MSVC 19.44（VS 2022 Build Tools）+ Ninja + 静态运行库构建成功：`gloaming_jolt.dll` 1,420,288 字节，SHA-256 `56c60650a3c70c88e95a235671bf70a0eb973d59ad4d779a8fc69ba7c95df304`，`objdump -p` 仅依赖 `KERNEL32.dll`；脚本 GCC 回退路径亦已实跑通过（`libgloaming_jolt.dll` 6.35 MB） |
| M13-A 托管 | `src/GloamingLegend.Physics`：`PhysicsNative`（P/Invoke + `SetDllImportResolver` 候选路径加载）、`PhysicsWorld`、`FixedStepClock`、`Vec3`/`Quat`/`PhysicsTransform`/`RayHit`、`PhysicsException`（`PHY1000` 原生缺失、`PHY1001` Jolt 拒绝创建、`PHY1002` 参数非法） | `dotnet test tests/GloamingLegend.Physics.Tests/GloamingLegend.Physics.Tests.csproj -c Release` **11/11 通过**（0.04s） |
| M13-A CI | `.github/workflows/ci.yml` 新增 `Build Jolt physics native (M13)` 步骤（测试前执行 `tools/build-jolt-native.ps1`），测试项目列表加入 `Physics`；两个新项目均提交 `packages.lock.json` | `dotnet restore GloamingLegend.slnx --locked-mode` 本机通过；CI 结果见 PR |
| M13-A 文档 | 本报告与契约、CHANGELOG 条目 | `node tools/check-docs.mjs` 通过 |

## 2. 测试与证据（本机真实 Jolt DLL）

- `NativeLibraryIsAvailable`：`IsNativeAvailable == true`，空世界 `BodyCount == 0`。
- `SphereFallsUnderGravityAndRestsOnGroundPlane`：y=2 半径 0.5 球在 `-9.81` 重力下 300 步后停在 y∈[0.45, 0.6]，水平漂移 < 0.05，|vy| < 0.1。
- `IdenticalWorldsProduceIdenticalTransformsAndVelocities`：两个独立世界施加相同初速度/冲量，180 步后位置/旋转/线速度**逐位相等**（单线程确定性）。
- `StackedBoxesSettleWithoutTunneling`：两块 0.5 半高箱体上下堆叠，300 步后 y 分别落在 [0.42, 0.56] 与 [1.38, 1.68]，上层高于下层 0.8 以上。
- `RaycastReturnsClosestHitAndRespectsLayerMask`：静态箱顶命中距离 3.0±0.05 且 bodyId 匹配；`All` 命中动态球；`Static` 穿透球命中地面 5.0±0.05；反向/超距/空掩码返回 null。
- `KinematicBodyMovesAndCanBeRemoved`：运动学箱体移动层射线命中距离 1.5±0.05；设置速度返回 true；移除后计数为 0、重复移除 false、变换 null、射线不再命中。
- `ZeroGravityKeepsBodyStillUntilGravityChanges`：零重力 30 步位置不变；`SetGravity(-9.81)` 后唤醒全部刚体（`ActivateBodies`），30 步内开始下落。
- `InvalidInputsRaiseCodedPhysicsErrors`：负/零半径、NaN 重力、零步长、过大步长、零方向射线、零距离射线、未知 bodyId、重复 Dispose 全部按预期报错或返回 false。
- `FixedStepClockTests` 3 项：60 Hz 步进与 alpha、最大步数截断/丢积压、非法配置与帧时间。

## 3. 已知限制与未完成

1. **M13-B**：Schema v2 `physics` 段、`_col_*` 碰撞代理到物理体装配、关节/约束、触发器、角色控制器、碰撞事件、凸包/三角网格碰撞体均未实现；当前仅支持 box/sphere/capsule/无限 plane。
2. **M13-C**：编辑器无物理面板/碰撞线框；PIE 无物理步进/暂停/单步；无确定性回放文件格式（当前仅由测试证明同进程重复运行一致）。
3. **M13-D**：本机无 `emcc`，Web 运行时（WASM）物理未实现；`@gloaminglegend/runtime` 尚未接入物理。
4. **M13-E**：Merry Christmas 物理场景（礼盒碎粒、糖果珠、零重力片段）未实现，依赖 M15 与 M13-B/C/D。
5. 本机 C++ 标准库为 GCC 15.2，MSVC 路径已由本机 Build Tools 实跑并通过；CI 首次运行待 PR 验证。
6. 物理层未实现多线程 JobSystem（为保证确定性刻意使用单线程）；大规模场景吞吐尚未评估。

## 4. 追加切片：确定性回放 + CLI（分支 `feat/m13-replay-cli`）

| 交付 | 说明 | 验证 |
| --- | --- | --- |
| `src/GloamingLegend.Physics/PhysicsReplay.cs` | `ReplayDefinition` / `ReplayBody` / `ReplayCommand` / `ReplayResult` / `ReplayRunner.run / RunVerified` / `ReplayJson.Parse / Write / WriteResult`；纯 `JsonNode` 手写解析与规范化输出（无反射序列化，面向 AOT）；全过程校验失败统一 `PHY2002`，两次运行哈希不一致 `PHY2001` | `GloamingLegend.Physics.Tests` **26/26 通过**（新增 `ReplayTests` 15 项：规范化往返稳定、带 5 条命令的 180 步回放两次逐位一致、胶囊/零步回放、11 种畸形输入 `PHY2002`、运行时越界命令/NaN 重力/重复移除校验） |
| `src/GloamingLegend.Cli/PhysicsCli.cs` + CLI 分发/帮助/项目引用 | `gloaming physics simulate <replay.json> [--json] [--output <result.json>]`，默认执行两次运行并比较状态哈希；错误码 1（物理/回放）、2（参数/文件） | `GloamingLegend.Cli.Tests` **60/60 通过**（新增 `PhysicsCliTests` 3 项：JSON + 结果文件、非法回放/缺失文件/未知子命令退出码、帮助文本）；本机真实运行：`physics simulate artifacts/m13/replay-sample.json --json` 输出 `deterministic:true`、`stateHash cce3d662…`、球体 120 步后停在 `y=0.4860388`、`active=false`，退出码 0 |
| 文档 / CHANGELOG | 契约补充回放 JSON 格式与 CLI 语义、验收报告追加本节 | `node tools/check-docs.mjs` 通过 |

已知限制：本机未完成 CLI Native AOT 发布（缺本地平台链接器前置条件），AOT 兼容性交由 CI `Publish CLI and SceneHost (win-x64 Native AOT)` 步骤验证（后续 CI 已通过）；编辑器/PIE 物理步进、回放文件与场景文件 `physics` 段的关联仍未实现。

## 5. 追加切片：距离约束（分支 `feat/m13-distance-constraint`）

| 交付 | 说明 | 验证 |
| --- | --- | --- |
| 原生 `native/jolt/gloaming_jolt.cpp` | `World` 维护 `ConstraintEntry` 列表（`Ref<Constraint>` + 两刚体 id）；`gj_world_add_distance_constraint` 用 `BodyLockWrite` 锁定两个刚体并创建世界空间 `DistanceConstraintSettings`（`mMinDistance/mMaxDistance`）；`gj_world_remove_constraint`、`gj_world_constraint_count`；`gj_world_remove_body` 与 `~World` 自动移除相关/全部约束 | 本机 MSVC 重建 `gloaming_jolt.dll`：1,424,896 字节，SHA-256 `a50855ca608cfde7cf6f40c4a785a2a67a68b029b0b55418d07c5205a0847f5a`，仅依赖 `KERNEL32.dll` |
| 托管 `GloamingLegend.Physics` | `PhysicsWorld.AddDistanceConstraint` / `TryRemoveConstraint` / `ConstraintCount`；非法输入（同刚体、负距离、min>max、NaN 点、对象不存在）分别抛 `PHY1002`/`PHY1001` | `GloamingLegend.Physics.Tests` **29/29 通过**（新增 `ConstraintTests` 3 项：绳长 2 m 约束下相向/反向速度均保持距离 1.85–2.15 m、移除约束后 0.5s 内自由分离 > 2.4 m；移除刚体自动清理约束；非法输入与未知约束 id 校验） |

点约束（球铰，同分支）：新增 `gj_world_add_point_constraint(world, body1, body2, worldPoint1, worldPoint2)`（世界空间 `PointConstraintSettings`，`BodyLockWrite` 双锁）与托管 `AddPointConstraint(bodyA, bodyB, worldPointA, worldPointB)`；`ConstraintTests` 新增单摆用例（静态锚点 + 动态球，球心距支点约 1 m 摆动 120 步后半径保持 0.85–1.15 m，移除约束 30 步后自由下落半径 > 1.2 m），Physics 测试 **30/30 通过**；重建 DLL 1,426,432 字节，SHA-256 `94b8466b61b2f581d70afb49ed1b7affaa485603af239ffc410f91cef652f299`，仍仅依赖 `KERNEL32.dll`。

回放约束命令（同分支）：回放 JSON 新增 `addDistanceConstraint`（`body/bodyB/value/pointB/minDistance/maxDistance`）与 `addPointConstraint`（`body/bodyB/value/pointB`）的解析、规范化写出与执行；`ReplayTests` 新增绳约束回放（两球反向 2 m/s、60 步后距离保持 1.85–2.15 m）与单摆回放（点约束 90 步后半径 0.85–1.15 m）确定性验证，以及 3 种畸形约束命令（bodyB 越界、负 maxDistance、缺 pointB）报 `PHY2002`；Physics 测试 **31/31 通过**。铰链回放命令 `addHingeConstraint`（需 `axis`，零轴/缺 axis 报 `PHY2002`）随后加入：`ReplayCanCreateHingeConstraint` 用重力下门板 30 步验证半径 0.42–0.58 m、y < −0.2、z ∈ [−0.05, 0.05] 与规范化往返稳定，Physics 测试 **33/33 通过**。

铰链约束（同分支）：新增 `gj_world_add_hinge_constraint(world, body1, body2, worldPoint1, worldPoint2, worldAxis)`（世界空间 `HingeConstraintSettings`，轴归一化、自动取垂直法向轴、默认 ±π 全旋转）与托管 `AddHingeConstraint`；`ConstraintTests` 新增重力下门板绕 Z 轴铰链摆下用例（锚点不与门板重叠，30 步后门中心距转轴 0.42–0.58 m、y < −0.2、z 保持在 ±0.05、四元数 z 分量 \|qz\| > 0.1；移除约束后计数归零）及同刚体/零轴/NaN 轴/不存在刚体校验；Physics 测试 **32/32 通过**；重建 DLL 1,428,480 字节，SHA-256 `ea2b66154cff8304db7f6971d1851835427b599495362a7fc1fe861724eaa524`，仅依赖 `KERNEL32.dll`。

滑动约束（同分支）：新增 `gj_world_add_slider_constraint(world, body1, body2, worldPoint1, worldPoint2, worldAxis)`（世界空间 `SliderConstraintSettings`，`mAutoDetectPoint=false`，轴归一化 + 自动垂直法向轴，默认无限行程）与托管 `AddSliderConstraint`；回放 JSON 增加 `addSliderConstraint`（沿用 `axis` 字段，零轴/缺 axis 报 `PHY2002`）。`ConstraintTests` 新增滑块用例（静态锚点 + 动态车厢，初始速度 `(1,0,5)` 60 步后仅沿 X 移动：x 0.85–1.15、y/z ±0.03；移除约束后沿 Z 20 步位移 > 0.4 m）及同刚体/零轴/NaN 轴/不存在刚体校验；`ReplayTests.ReplayCanCreateSliderConstraint` 验证规范化往返与确定性；Physics 测试 **35/35 通过**；重建 DLL 1,430,016 字节，SHA-256 `f0c66d8d20ff94f97435dd27249f0804593516609d21e8af953a53370acc35dc`，仅依赖 `KERNEL32.dll`。

限位版本（同分支）：新增原生 `gj_world_add_hinge_constraint_limited`（`-π ≤ min ≤ 0 ≤ max ≤ π`）与 `gj_world_add_slider_constraint_limited`（`min ≤ 0 ≤ max`），托管重载 `AddHingeConstraint(..., minAngle, maxAngle)` / `AddSliderConstraint(..., minLimit, maxLimit)`，越界/非法限位抛 `PHY1002`。`ConstraintTests` 新增：0.3 rad 限位门板在重力下 60 步后 |qz| 0.08–0.24、y ∈ [−0.24, −0.06]、半径 0.42–0.58 m（不越限）；0–0.5 m 行程滑块以 2 m/s 推动 60 步后 x ∈ [0.4, 0.6]（无限位时约 2 m）；非法限位校验。Physics 测试 **37/37 通过**；重建 DLL 1,433,600 字节，SHA-256 `03e97d645a5aece66278afdb6dafda7fe63e49f42d5347dfd8e761808ac7d1b0`，仅依赖 `KERNEL32.dll`。回放命令同步支持可选成对字段 `limitMin`/`limitMax`（hinge 弧度、slider 米；缺一或越界 `PHY2002`）：`ReplayHonorsHingeAndSliderLimitFields` 验证限位 0–0.5 m 滑块以 2 m/s 推动 60 步停在 x ∈ [0.4, 0.6]、规范化往返包含限位字段，并覆盖缺 limitMax、正 limitMin、hinge 超 π 三种畸形输入；Physics 测试 **38/38 通过**，Cli 测试 60/60 通过。

已知限制：已支持距离约束（rope）、点约束（ball joint）、铰链约束（hinge，含角度限位）与滑动约束（slider，含行程限位）；六自由度/弹簧参数未暴露；四种约束及铰链/滑动限位均已进入回放 JSON；编辑器/PIE 约束可视化未实现。

## 6. 追加切片：Schema v2 `physics` 顶层段（分支 `feat/m13-physics-schema`）

| 交付 | 说明 | 验证 |
| --- | --- | --- |
| `SceneDocument` / `PhysicsSettings` | 可选顶层 `Physics`（`Gravity` 默认 `[0,-9.81,0]`，`FixedDeltaSeconds` 默认 `1/60`）；`SceneModelCloner` 深拷贝；`SceneBuilder.Physics(...)`（`PhysicsBuilder.Gravity/FixedDeltaSeconds`） | `GloamingLegend.SceneModel.Tests` **274/274 通过**（新增 `PhysicsSchemaTests` 7 项：往返与规范输出结构、缺省省略且规范往返稳定、字段缺省值、非法 `fixedDeltaSeconds` 0.5/0.0001、NaN 重力、2 元重力、显式 null 字段 `GL1003` 与旧场景无影响） |
| `SceneValidator` / `SceneJsonShapeValidator` | 新诊断码 `GL1702 InvalidPhysics`：gravity 必须 3 元有限数字、`fixedDeltaSeconds` ∈ [0.001, 0.25]；显式 `physics/gravity/fixedDeltaSeconds: null` 在形状校验阶段报 `/physics`、`/physics/gravity`、`/physics/fixedDeltaSeconds` | 同上单测；`dotnet test` 0 失败 |
| `SceneCanonicalJsonWriter` | 仅当 `scene.Physics != null` 时在 `environment` 之后输出 `physics`（gravity 数组规范化 `-0 → 0`，fixedDeltaSeconds 规范化），现有无 physics 场景规范输出不变 | 既有 267 项测试全部保持通过（规范哈希/契约/迁移测试无回归）；规范 JSON 中 `physics` 解析为 `{"gravity":[0,-3.71,0],"fixedDeltaSeconds":0.02}` |
| `schemas/scene.schema.json` + TS 类型 | 顶层 `physics` 引用 `$defs.physics`（`additionalProperties:false`、gravity 默认值/3 元、fixedDeltaSeconds 0.001–0.25，默认 1/60）；`tools/generate-scene-types.mjs` 重新生成 `packages/scene-types/src/generated/scene.ts`（新增 `Physics` 接口与 `SceneDocument.physics?`） | `node tools/validate-scene.mjs`：带 physics 场景 `0 errors`；`fixedDeltaSeconds: 0.5` 报 `1 errors`；额外 `bogus` 字段报 `1 errors`；JSON/TS 生成成功 |

CLI 读取（同分支）：`gloaming physics scene <scene.json> [--json]` 使用 `SceneJsonSerializer.Load` 解析场景并输出 `scene/hasPhysics/gravity/fixedDeltaSeconds`（未声明 `physics` 时回退默认 `[0,-9.81,0]` 与 `1/60`），场景校验错误按 `GL1702` 等诊断退出码 1；`PhysicsCliTests.SceneCommandReadsPhysicsSegmentAndFallsBackToDefaults` 覆盖声明场景 JSON/文本输出、缺省回退、缺失文件 `GL2001` 退出码 2、非法 `fixedDeltaSeconds` 0.5 拒绝；Cli 测试 **61/61 通过**。

场景 → 回放生成（同分支）：`gloaming physics scene <scene.json> --emit-replay <replay.json> [--steps <n>]` 将带 `physics:static|physics:dynamic|physics:kinematic` 标签的节点映射为 `ReplayDefinition` 刚体（box `size` 折半为半长、sphere `radius`、plane 仅 static 且高度为 `translation.y`；写出的回放可直接交给 `physics simulate` 验证确定性）；`PhysicsCliTests.SceneCommandEmitsReplayFromPhysicsTaggedNodes` 验证 3 个标签节点（ground plane / 1×2×3 动态箱 / 半径 0.5 运动学球）生成 30 步、gravity −3.71、dt 0.02 的回放，box 参数 [0.5,1,1.5]、sphere 参数 [0.5]，并对生成回放真实 `simulate` 输出 `deterministic:true`；无标签场景 `--emit-replay` 报 `PHY2002`；Cli 测试 **64/64 通过**。

父级层级累积（同分支）：`ResolveWorldTransform` 沿 `ParentId` 递归累积 TRS（父缩放作用于子局部位移，四元数按 parent × child 相乘，超过 64 层报 `PHY2002`）。`PhysicsCliTests.SceneCommandAccumulatesParentTranslationRotationAndScale`：父节点平移 (10,0,0)、绕 Y 90°、缩放 (2,1,1)，子节点局部平移 (1,0,2)、绕 Z 180° → 世界位置 (12,0,−2)、世界旋转 (0.7071,0,0.7071,0)（绕 (1,0,1)/√2 转 180°），Cli 测试 **65/65 通过**。

逐节点 `physicsBody` 组件（同分支）：`SceneNode.PhysicsBody`（`PhysicsMotionKind` + `Friction` 默认 0.5 + `Restitution` 默认 0，`NodeBuilder.PhysicsBody(...)`），形状由 geometry 推导；规范 JSON 在节点内输出 `physicsBody`（默认值省略），显式 `null`/缺省字段校验同顶层；`schemas/scene.schema.json` 增加 `$defs.physicsBody` 与 `sceneNode.physicsBody?`，TS 类型重新生成；`gloaming physics scene --emit-replay` 优先使用 `physicsBody`（含摩擦/弹性）并保留标签回退。`PhysicsSchemaTests` 新增 2 项（规范化往返/Builder/默认值；负摩擦、restitution 1.5、4 种 null 字段拒绝）使 SceneModel 测试 **276/276**；`PhysicsCliTests.SceneCommandUsesPhysicsBodyComponentWithoutTags` 验证无标签节点经 `physicsBody` 映射为 Box 参数 [1,1,1]、dynamic、friction 0.3、restitution 0.8，Cli 测试 **66/66**；Ajv `validate-scene`：带 `physicsBody` 场景 0 errors，restitution 1.8 / motion "flying" 均报错（anyOf + 具体约束 3 errors）。

`physics.joints` 场景关节（同分支）：`PhysicsSettings.Joints` + `PhysicsJointSettings`（distance/point/hinge/slider，bodyA/bodyB/pointA/pointB/axis/min/max），canonical 按 id 排序输出；校验覆盖未知/相同 body 引用、重复关节 id（`GL1103`）、distance `0 <= min <= max`、point 禁止 axis/min/max、hinge 限位 `-π..π` 成对、slider 限位跨 0、hinge/slider 非零轴，全部 `GL1702`；显式 null 字段 `GL1003`。`PhysicsSchemaTests.PhysicsJointsRoundTripCanonicallyAndValidate` 使 SceneModel 测试 **277/277**；`PhysicsCliTests.SceneCommandEmitsAndSimulatesPhysicsJoints` 验证两个带 `physicsBody` 的节点 + hinge(-0.5..0.5, axis [0,1,0]) + distance(0.5..2) 场景：`--steps 0` 报 `PHY2002`，`--steps 5 --emit-replay` 生成 2 条 step-0 约束命令并 `physics simulate` 成功（commandsApplied=2、deterministic=true），Cli 测试 **67/67**；Ajv 合法场景 0 errors，`kind: "spring"` 报 1 error。

distance 关节软限位弹簧（同分支）：新增原生导出 `gj_world_add_distance_constraint_spring`（Jolt `mLimitsSpringSettings = SpringSettings(FrequencyAndDamping, frequency, damping)`，校验 `0 < frequency <= 100`、`0 <= damping <= 10`），DLL 重建为 1,435,648 bytes / SHA-256 `2c5c8b143e909746e18ff647ba01e0e3d0967cc59120d794d2d96161ab2018ef`；`PhysicsWorld.AddDistanceConstraint(..., springFrequency, springDamping)` 重载、回放命令 `addDistanceConstraint` 可选成对 `springFrequency`/`springDamping`（仅 distance 允许，否则 `PHY2002`）与 Runner 分支；场景 `physics.joints` 同名字段、canonical 输出、`GL1702` 校验（成对/范围/仅 distance）、JSON Schema 上限与 TS 类型同步。`PhysicsSchemaTests.PhysicsJointsRoundTripCanonicallyAndValidate` 扩展弹簧往返与 4 类非法（缺 damping、frequency 0、damping 10.5、hinge 带 spring）断言，SceneModel 测试 **277/277**；`PhysicsCliTests.SceneCommandEmitsAndSimulatesPhysicsJoints` 在 distance 关节加入 `springFrequency: 3, springDamping: 0.7`，验证映射字段写入回放 JSON 且 `physics simulate` 成功（commandsApplied=2、deterministic=true），Cli 测试 **67/67**；Ajv：合法弹簧场景 0 errors，`springFrequency: 0` 报 1 error。

角速度/力矩回放命令（同分支）：新增原生导出 `gj_world_set_angular_velocity`（`SetAngularVelocity` + `ActivateBody`）与 `gj_world_apply_torque`（`AddTorque`），对非有限输入报错返回 0；DLL 重建为 1,436,672 bytes / SHA-256 `9a971492dffce65154dd831edd1ca315374cc11b895dcb3113a9fb4d9005dd18`。`PhysicsWorld.SetAngularVelocity`/`ApplyTorque`、回放 `setAngularVelocity`/`applyTorque` 解析/写出/执行全链路；`PhysicsCliTests.ReplayAppliesAngularVelocityAndTorque` 验证 30 步回放中 step 0 设置角速度、step 2 施加力矩后 `physics simulate --json` 成功（commandsApplied=2、deterministic=true），并验证 `ReplayJson` 往返保留命令与值，Cli 测试 **68/68**、Physics 测试 **38/38**。

逐刚体阻尼（同分支）：新增原生导出 `gj_world_set_body_damping`（范围 0..100，经 `BodyLockWrite` 写入 `MotionProperties::SetLinearDamping/SetAngularDamping`，静态刚体报错并返回 0），DLL 重建为 1,437,184 bytes / SHA-256 `636e310a6bc15f3a93767cd3712639729e49d55a8c07367fa24813dc97a67aab`；`PhysicsWorld.SetDamping`、回放 `bodies[].linearDamping`/`angularDamping`（默认 0.05，仅非默认写出；Runner 只对非静态刚体调用）、场景 `physicsBody` 同名字段（仅 mesh、默认 0.05、canonical 省略默认、`GL1702` 范围校验、`GL1003` null 拒绝、Builder/Cloner 同步、JSON Schema/TS 更新）及 CLI `--emit-replay` 映射。`PhysicsSchemaTests` 扩展阻尼往返/Builder/默认值、负线性阻尼与 100.5 角阻尼、两类 null 字段拒绝，SceneModel 测试 **277/277**；`PhysicsCliTests.SceneCommandUsesPhysicsBodyComponentWithoutTags` 断言 `linearDamping: 0.25, angularDamping: 0.5` 进入 `ReplayBody` 与写出 JSON，Cli 测试 **68/68**、Physics 测试 **38/38**；Ajv 合法阻尼场景 0 errors、`linearDamping: -1` 报错（anyOf + minimum 共 3 errors）。

6DOF 约束（同分支）：原生 `gj_world_add_six_dof_constraint` 基于 Jolt `SixDOFConstraintSettings`（`ESwingType::Pyramid`，共享世界帧 X/Y 轴归一化正交化，6 轴 fixed/free/limited，限定角限位 `[-π, π]`），DLL 重建为 1,440,768 bytes / SHA-256 `1a48233b147a38e99299572ed8da7514be44eb067f0d6923ab355fcdfd88d84a`；`PhysicsWorld.AddSixDofConstraint` + `SixDofAxisMode`/`SixDofLimit`（托管侧校验非零/非共线帧轴、每轴 min≤max、角范围）。回放新增 `addSixDofConstraint`（解析/写出/执行 + `axisX`/`axisY`/`linearLimits`/`angularLimits` 校验与往返，禁止与非 6DOF 命令混用字段）；场景 `physics.joints` 新增 `kind: "sixdof"`、`PhysicsAxisMode`/`PhysicsAxisLimit`、`axisX/axisY/linearLimits/angularLimits`，canonical 默认轴写出，`GL1702` 校验缺限位数组、项数、limited 成对/范围/角限位、非 limited 携带 min/max、共线轴、单边轴及非 sixdof 携带 6DOF 字段，`GL1003` 校验嵌套 null；JSON Schema/TS 类型（`sixdof`、`PhysicsAxisLimit`）同步；CLI `--emit-replay` 映射 6DOF 关节。测试：`PhysicsSchemaTests.SixDofJointRoundTripsCanonicallyAndValidates` 覆盖往返/默认轴/9 类非法值/嵌套 null，SceneModel **278/278**；`PhysicsCliTests.SceneCommandEmitsAndSimulatesSixDofJoint` 验证 5 步回放仅 1 条 `addSixDofConstraint`、轴/限位与 JSON 往返、`physics simulate` 成功（commandsApplied=1、deterministic=true），Cli **69/69**；Physics **38/38**；Ajv 合法 sixdof 场景 0 errors、`mode: "locked"` 报 1 error。

32 层碰撞矩阵与逐刚体 `collisionLayer`（同分支）：Jolt 对象层扩展为 64（移动/运动学 `layer 0..31`，静态 `layer+32`），`ObjectPairFilter` 改为读取 `CollisionMasks`（32×32 默认全 1），新增原生导出 `gj_world_reset_collision_groups`、`gj_world_set_collision_group`，`gj_world_add_body` 增加 `collisionLayer` 参数；射线过滤按静态/移动粗粒度映射保持原 `RayLayerMask` 语义。DLL 重建为 1,441,792 bytes / SHA-256 `aa9f2b2b73c1baf1fd0724180114a7772355ed03ea68fb960c65dc23c7a42259`（在 6DOF 基础上含碰撞层）。托管 `PhysicsWorld.SetCollisionGroup/ResetCollisionGroups`、`AddBox/AddSphere/AddCapsule/AddGround` 增加可选 `collisionLayer`；回放根 `collisionMatrix`（32 整数、对称校验 `PHY2002`）与 `bodies[].collisionLayer`，Runner 创建刚体前应用矩阵；场景 `physics.collisionMatrix`（`GL1702` 项数/范围/对称校验、`GL1003` 显式 null 项与字段）与 `physicsBody.collisionLayer`（0..31，canonical 非 0 写出，Builder `PhysicsBody(..., collisionLayer)` / `PhysicsBuilder.CollisionMatrix`）；JSON Schema/TS 同步；CLI 映射。测试：新增 `Physics.Tests/CollisionLayerTests`，验证关闭 0↔1 层碰撞时动态箱子穿透地板（y < -5），默认与 `ResetCollisionGroups` 后静止在地板上（y ∈ 0.45..0.55），Physics **39/39**；`PhysicsSchemaTests.CollisionMatrixAndLayerRoundTripValidate` 覆盖往返/Builder/4 类非法矩阵与层号/显式 null，SceneModel **279/279**；`PhysicsCliTests.SceneCommandEmitsCollisionMatrixAndLayers` 验证 32 项矩阵与层号进入 ReplayBody/回放 JSON 且 simulate 确定性运行，Cli **70/70**；Ajv 合法场景 0 errors，31 项矩阵 + `collisionLayer: 32` 场景 4 errors。

触发器/传感器事件（同分支）：原生 World 增加 `SensorBodies` 集合、`TriggerEvent` 队列与 `TriggerContactListener`（`OnContactAdded`→enter、`OnContactRemoved`→exit，仅记录涉及传感器的接触对），每次 step 前清空队列，新增 `gj_world_get_trigger_events`；`gj_world_add_body` 追加 `isSensor` 参数（plane+sensor 拒绝），移除刚体同步清理传感器集合；DLL 重建为 1,447,936 bytes / SHA-256 `13ad1df179027819417f900586354fa52cdbd3ca54618bca1ce1893458452ee4`。托管 `AddBox/AddSphere/AddCapsule` 新增可选 `trigger`，新增 `DrainTriggerEvents`、`PhysicsTriggerEventKind`、`PhysicsTriggerEvent`；回放 `bodies[].trigger`、`ReplayTriggerEvent`、`ReplayResult.TriggerEvents`，`RunVerified` 比较两次事件序列（不一致 `PHY2001`），`WriteResult` 写出 `triggerEvents`；场景 `physicsBody.trigger`（`GL1003` null 拒绝、Builder/Cloner/canonical、JSON Schema/TS 同步，CLI 平面 trigger 抛 `PHY2002` 并映射到回放）。测试：`PhysicsSchemaTests` 扩展 trigger 往返/Builder/默认值/null 拒绝，SceneModel **279/279**；`PhysicsCliTests.SceneCommandEmitsTriggerAndSimulatesSensorEvents` 用静态传感器 box（y=3, 2×2×2）+ 动态球（y=6）90 步回放，验证 `trigger` 写出、simulate 确定性、`triggerEvents` 同时含 enter 与 exit 且 bodyA=0/bodyB=1，Cli **71/71**；Physics **39/39**；Ajv 合法 trigger 场景 0 errors，`trigger: "yes"` 报 3 errors。

solver/sleep 参数（同分支）：新增原生导出 `gj_world_set_solver_settings` 写入 Jolt `PhysicsSettings` 8 项（迭代次数、Baumgarte、推测接触距离、穿透容差、恢复速度阈值、睡眠时间/点速度阈值），DLL 重建为 1,448,960 bytes / SHA-256 `d01c06d69849334d7ab31fbfb6389360cd751500251b48e279a690e0bc356ce0`（在 6DOF/碰撞层/触发器基础上加入 solver 导出）；托管 `PhysicsSolverSettings` 与 `PhysicsWorld.SetSolverSettings`（PHY1002 范围校验 / PHY1001 原生失败）；回放根可选 `solver` 对象（字段可省略取默认；解析 `PHY2002`；写出全部 8 字段；Runner 建刚体前应用）；场景 `physics.solver`（`PhysicsSolverSettings`、Cloner、`PhysicsBuilder.Solver`、canonical 声明即全量输出、`GL1702` 范围校验、`GL1003` null/字段拒绝、JSON Schema/TS `PhysicsSolver` 同步）；CLI 映射。测试：`PhysicsSchemaTests.SolverSettingsRoundTripCanonicallyAndValidate` 覆盖往返/默认全量/Builder/9 类越界/2 类显式 null，SceneModel **280/280**；`PhysicsCliTests.SceneCommandEmitsSolverSettingsAndSimulates` 验证自定义 8 项写入 ReplayDefinition/回放 JSON 且 simulate 确定性运行，Cli **72/72**；Physics **39/39**；Ajv 合法 solver 场景 0 errors，`velocitySteps: 0` + `baumgarte: 2` 报 2 errors。

逐碰撞层射线过滤（同分支）：新增原生 `gj_world_cast_ray_layers(world, origin, dir, maxDist, uint32 layerMask, outDist, outBodyId)`，使用 `CollisionLayerMaskFilter` 按 `layer & 31` 位掩码匹配（不区分静态/移动）；DLL 重建为 1,450,496 bytes / SHA-256 `789ea3e73ef144b0f0f94236f9bb389c5fbeef03e8c5a8dbb061d04847da07aa`（在 6DOF/碰撞层/触发器/solver 基础上加入逐层射线导出）。托管新增 `PhysicsWorld.CastRay(Vec3 origin, Vec3 direction, float maxDistance, uint collisionLayerMask)` 重载（掩码 0 返回 null，保留 `RayLayerMask` 粗粒度重载）。测试 `CollisionLayerTests.LayeredRaycastHitsOnlyRequestedCollisionLayers`：层 1 墙（z=0）与层 2 墙（z=3）前依次被射线命中（距离约 4.5 / 7.5），`1<<3` 与 0 掩码返回 null，粗粒度 `RayLayerMask` 仍命中近墙，Physics **40/40**。

缺口：触发器仅 enter/exit（无 stay/接触点/冲量）；6DOF 暂不支持两端独立参考帧与软限位弹簧；`_col_*` 自动映射、运行时物理步进与编辑器/PIE 尚未消费该组件。
