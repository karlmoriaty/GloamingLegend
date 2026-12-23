# M13 物理子系统契约 v0.1（Jolt Physics）

> 状态：**部分完成（M13-A 原生内核 + C# 封装，M13-B 距离/点/铰链/滑动约束与 Schema v2 `physics` 顶层段已实现，M13-C 确定性回放 + CLI 已实现）** —— 真实 Jolt Physics 5.7.0 已接入为 Windows x64 C ABI 动态库与托管封装，确定性单线程步进、四类约束（含回放命令）、顶层 `physics.gravity`/`fixedDeltaSeconds`/`collisionMatrix`/`solver`/`joints`（distance/point/hinge/slider/sixdof）与逐节点 `physicsBody`（motion/friction/restitution/linearDamping/angularDamping/collisionLayer/trigger）schema、`gloaming physics scene --emit-replay` 场景→回放映射与可复现回放 JSON/`gloaming physics simulate` 可用；`_col_*` 自动装配、碰撞层/触发器、6DOF/弹簧组件、WASM/Web 运行时、编辑器碰撞线框、PIE 可视化与全量 Merry Christmas 物理场景尚未实现。

## 1. 目标（摘自 Overhaul Plan §4.4）

- 物理作为同一引擎的可插拔子系统，与 SceneModel、资产库、碰撞代理（`_col_convex` / `_col_trimesh`）、编辑器、运行时、MCP、预算共用场景描述。
- 后端固定为 **Jolt Physics**（C++ / MIT），接入形态：
  - Windows x64 C ABI 动态库 → C# P/Invoke（编辑器与无头仿真）
  - Emscripten WASM → Web 运行时（备选 Bullet WASM，若 Jolt WASM 路线受阻）
- 范围：刚体（static / dynamic / kinematic）、碰撞体复用 `_col_*`、摩擦/弹性、约束与关节、角色控制器、射线/重叠查询、触发器、碰撞层、固定步长 60 Hz + 插值、确定性回放、sleeping。
- 场景层：Schema v2 `physics` 段（gravity、solver 设置、刚体/碰撞体组件）；编辑器碰撞体线框；PIE 运行/暂停/单步。
- 出口：物理单测（落体 / 堆叠 / 关节误差阈值）；用物理模块复现 Merry Christmas 礼盒碎粒、糖果珠、零重力片段。

## 2. 切片与状态

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M13-A | 原生内核：固定 Jolt 源码 commit `44fbfa7b3fa6727daf7b1200c8e238bbe99a71c8`（Jolt 5.7.0，MIT，仅构建期下载到 `artifacts/m13`，不 vendor 进仓库）；`native/jolt/gloaming_jolt.cpp` 导出 C ABI；`native/jolt/CMakeLists.txt` 包装构建静态 Jolt + `gloaming_jolt.dll`；`tools/build-jolt-native.ps1` 自动拉取并构建（MSVC 静态运行库，DLL 仅依赖 `KERNEL32.dll`）；`tools/build-jolt-native.ps1` 在 CI 的测试步骤前执行 | 完成 |
| M13-A（托管） | `GloamingLegend.Physics`：`PhysicsWorld`（box/sphere/capsule/无限地面 plane、static/dynamic/kinematic、摩擦/弹性、线速度/冲量、重力、射线查询 + 层掩码 `Static`/`Moving`、运动学 `MoveKinematic`、移除/计数/句柄释放）、`FixedStepClock`（60 Hz 累加器 + 插值 alpha + 防螺旋 cap）、`PHY1000/1001/1002` 错误码、原生加载候选路径（`GLOAMING_JOLT_DLL`、输出目录、`artifacts/m13/native`） | 完成 |
| M13-B | 距离约束（rope）：`AddDistanceConstraint(bodyA, bodyB, worldPointA, worldPointB, minDistance, maxDistance)`；点约束（ball joint）：`AddPointConstraint(bodyA, bodyB, worldPointA, worldPointB)`；铰链约束（hinge）：`AddHingeConstraint(bodyA, bodyB, worldPointA, worldPointB, worldAxis)`（全旋转）或带角度限位重载 `(..., minAngle, maxAngle)`（弧度，`-π ≤ min ≤ 0 ≤ max ≤ π`）；滑动约束（slider，锁定旋转）：`AddSliderConstraint(...)`（无限行程）或带行程限位重载 `(..., minLimit, maxLimit)`（`min ≤ 0 ≤ max`）；`TryRemoveConstraint` / `ConstraintCount`；移除刚体自动清理其约束；Schema v2 顶层 `physics` 段：`gravity`（3 元数组，默认 `[0,-9.81,0]`）与 `fixedDeltaSeconds`（0.001–0.25，默认 1/60），规范 JSON 仅在场景声明 `physics` 时输出（位于 `environment` 之后），克隆/Builder/校验（`GL1702`）/JSON Schema/TS 类型同步；逐节点 `physicsBody` 组件（mesh 节点可选：`motion: static|dynamic|kinematic`、`friction ≥ 0` 默认 0.5、`restitution ∈ [0,1]` 默认 0；由节点 geometry 推导形状）；`_col_*` 碰撞代理自动映射未做 | **部分完成**（距离（含软限位弹簧） + 点 + 铰链（含角度限位） + 滑动（含行程限位） + 6DOF（Pyramid swing，逐轴 fixed/free/limited，含纯回放） + 32 层碰撞矩阵/逐刚体 `collisionLayer` + 触发器传感器 enter/exit 事件 + solver/sleep 参数 + 顶层 `physics` 段（含 `joints`） + 逐节点 `physicsBody` 组件） |
| M13-C | 确定性回放文件格式（`ReplayDefinition` v1 JSON：gravity/steps/fixedDeltaSeconds/bodies/commands）、`ReplayRunner.RunVerified`（两次独立运行比较 SHA-256 状态哈希，漂移报 `PHY2001`）、CLI `gloaming physics simulate <replay.json> [--json] [--output <result.json>]`；编辑器物理面板 + 碰撞线框与 PIE 运行/暂停/单步仍未开始 | **部分完成** |
| M13-D | Web 运行时 WASM 版（Emscripten）；`@gloaminglegend/runtime` 物理步进与角色控制器 | 未开始（本机无 `emcc`） |
| M13-E | Merry Christmas 礼盒碎粒、糖果珠、零重力片段（依赖 M15 场景与 M13-B/C/D） | 未开始 |

## 3. 关键决策与边界

1. **确定性优先**：世界使用单线程 `JobSystemSingleThreaded` 与 `TempAllocatorImpl`（16 MiB，预分配），调用方以固定步长（默认 1/60 s）驱动；托管的 `FixedStepClock` 负责帧时间累加、最大步数截断与插值 alpha。
2. **ABI 边界**：C ABI 仅暴露 POD 参数与不透明 `world` 句柄；Jolt 对象生命周期完全封装在 DLL 内，托管侧不持有 Jolt 指针。非法输入先由托管层校验，再由原生层二次校验并写入线程局部 `gj_last_error`。
3. **构建隔离**：Jolt 源码与构建产物只存在于 `artifacts/m13/`（gitignore）；仓库仅提交 `native/jolt` 源码与 `tools/build-jolt-native.ps1`。CI 每次从固定 commit 拉取并构建（MSVC + Ninja + 静态运行库），本机无 MSVC 时脚本自动回退到默认 CMake 工具链（MinGW GCC 已验证）。
4. **层模型**：层 0 = 静态（`NON_MOVING`）、层 1 = 运动（`MOVING`）；静态与静态不碰撞，运动与所有层碰撞；射线层掩码直接映射 `1 << layer`。

## 4. 当前 C ABI（`native/jolt/gloaming_jolt.cpp`）

- 生命周期：`gj_version`、`gj_last_error`、`gj_world_create(gx,gy,gz)`、`gj_world_destroy`、`gj_world_set_gravity`、`gj_world_step(dt)`
- 刚体：`gj_world_add_body(shape, params, motion, pos, rot(x,y,z,w), friction, restitution)`、`gj_world_remove_body`、`gj_world_body_count`、`gj_world_set_linear_velocity`、`gj_world_apply_impulse`、`gj_world_move_kinematic`
- 查询：`gj_world_get_transform`、`gj_world_get_linear_velocity`、`gj_world_is_active`、`gj_world_cast_ray(origin, dir, maxDist, layerMask, outDist, outBody)`

形状枚举：`0=Box(hx,hy,hz)`、`1=Sphere(radius)`、`2=Capsule(radius, cylinderHalfHeight)`、`3=Plane(无限地面, +Y)`。运动枚举：`0=Static`、`1=Dynamic`、`2=Kinematic`。刚体上限 4096，body pairs 8192，contact constraints 4096。

约束（M13-B 部分）：`gj_world_add_distance_constraint(world, body1, body2, worldPoint1[3], worldPoint2[3], minDistance, maxDistance)` 返回 1 起始的约束 id（世界空间 DistanceConstraint，`0 <= min <= max`，刚体必须存在且不同）；`gj_world_add_point_constraint(world, body1, body2, worldPoint1[3], worldPoint2[3])` 创建世界空间 PointConstraint（球铰，使两刚体指定世界点重合）并返回约束 id；`gj_world_add_hinge_constraint(world, body1, body2, worldPoint1[3], worldPoint2[3], worldAxis[3])` 创建世界空间 HingeConstraint（轴自动归一化，法向轴自动取与铰链轴垂直的向量，默认全旋转 ±π 无限制）；`gj_world_add_slider_constraint(world, body1, body2, worldPoint1[3], worldPoint2[3], worldAxis[3])` 创建世界空间 SliderConstraint（`mAutoDetectPoint=false`，轴归一化 + 自动垂直法向轴，默认无限行程 `[-FLT_MAX, FLT_MAX]`，旋转锁定）；限位版本：`gj_world_add_hinge_constraint_limited(..., minAngle, maxAngle)`（`-π ≤ min ≤ 0 ≤ max ≤ π`）与 `gj_world_add_slider_constraint_limited(..., minLimit, maxLimit)`（`min ≤ 0 ≤ max`）；`gj_world_remove_constraint(id)` 返回 1/0；`gj_world_constraint_count(world)` 返回活动约束数；移除刚体或销毁世界时自动移除相关约束。

## 5. 回放 JSON 与 CLI（M13-C 部分）

- 输入：`{"version":1,"fixedDeltaSeconds":0.016666668,"steps":N,"gravity":{x,y,z},"collisionMatrix":[32 integers]?,"solver":{...8 optional fields}?,"bodies":[{"shape":"box|sphere|capsule|plane","motion":"static|dynamic|kinematic","params":[...],"position":{x,y,z},"rotation":{x,y,z,w}?,"friction":0.5?,"restitution":0?,"linearDamping":0.05?,"angularDamping":0.05?,"collisionLayer":0?,"trigger":false?}],"commands":[{"step":k,"kind":"setVelocity|applyImpulse|setAngularVelocity|applyTorque|moveKinematic|setGravity|removeBody|addDistanceConstraint|addPointConstraint|addHingeConstraint|addSliderConstraint|addSixDofConstraint","body":i?,"bodyB":j?,"value":{x,y,z}?,"pointB":{x,y,z}?,"minDistance":0?,"maxDistance":2?,"axis":{x,y,z}?,"limitMin":0?,"limitMax":0.5?,"rotation":{...}?}]}`
- 约束命令：`addDistanceConstraint` 需 `body`、`bodyB`（不同且未移除）、`value`（世界点 A）、`pointB`（世界点 B）、`minDistance`、`maxDistance`（`0 <= min <= max`）；`addPointConstraint` 需 `body`、`bodyB`、`value`、`pointB`；`addHingeConstraint` 与 `addSliderConstraint` 还需非零 `axis`（`{x,y,z}`），可选 `limitMin`/`limitMax`（必须成对：hinge 为弧度且 `-π ≤ min ≤ 0 ≤ max ≤ π`，slider 为米且 `min ≤ 0 ≤ max`；省略则无限位）；约束在指定 step 的 `world.Step` 之前创建并持续到回放结束（随刚体移除/世界销毁自动清理）。
- 语义：`commands[].step` 在该步 `world.Step` 之前执行（0 起）；`plane` 仅允许 `static`，其 `position.y` 为地面高度；`params`：box `[hx,hy,hz]`、sphere `[radius]`、capsule `[radius, cylinderHalfHeight]`、plane `[]`；对已移除刚体发命令或越界步数报 `PHY2002`。
- 验证：`ReplayRunner.RunVerified` 用同一 `ReplayDefinition` 独立创建两个世界各跑一遍，比较 SHA-256 状态哈希（包含步数、dt、每个刚体位置/旋转/线速度/active/removed 的 round-trip 文本），不一致抛 `PHY2001`。
- CLI：`gloaming physics simulate <replay.json> [--json] [--output <result.json>]`；成功输出 `physics replay: ok deterministic=true steps=… bodies=… commands=… stateHash=…` 或结果 JSON；回放/物理错误退出码 1（`PHY2002` 等），文件/参数错误退出码 2。`gloaming physics scene <scene.json> [--json]` 读取场景顶层 `physics` 段（未声明时报告 defaults 与 `hasPhysics:false`，非法场景按 `GL1702` 等诊断失败退出码 1）。`--emit-replay <replay.json> [--steps <n>]` 将带 `physics:static|physics:dynamic|physics:kinematic` 标签的场景节点映射为回放刚体：box 用 `size` 的一半作为半长、sphere 用 `radius`、plane 仅允许 static（高度取世界变换 y）；位置/旋转按 `parentId` 递归累积父级 TRS（缩放作用于子节点局部位移，旋转四元数相乘；父链超过 64 层报 `PHY2002`）；无匹配节点或不可映射几何报 `PHY2002`（退出码 1）。
- 输出 JSON：`{"steps","commandsApplied","deterministic","stateHash","bodies":[{"index","position","rotation","linearVelocity","active","removed"}]}`。

## 5.1 场景 Schema v2 `physics` 顶层段

- `physics` 为可选顶层对象（`additionalProperties: false`）：`gravity: [x,y,z]`（默认 `[0,-9.81,0]`，每项必须为有限数字）、`fixedDeltaSeconds`（默认 `1/60`，合法范围 `0.001..0.25`）。
- 规范 JSON：缺省时完全不输出 `physics`（现有场景规范输出不变）；声明时输出 `physics: { gravity: [...], fixedDeltaSeconds: ... }` 并位于 `environment` 之后、`animations` 之前。
- 校验：C# `SceneJsonShapeValidator` 拒绝显式 `physics: null` / `gravity: null` / `fixedDeltaSeconds: null`（`GL1003` JsonStructure，路径 `/physics` 等）；`SceneValidator` 拒绝非 3 元/非有限 gravity 与越界 `fixedDeltaSeconds`（`GL1702` InvalidPhysics）。JSON Schema 同步限制 `minItems/maxItems` 与 `minimum/maximum`。
- 逐节点 `physicsBody`（仅 mesh 节点；非 mesh 在 C# 形状校验被 `RejectFields` 拒绝）：`{ motion: "static"|"dynamic"|"kinematic"（默认 static）, friction ≥ 0（默认 0.5）, restitution ∈ [0,1]（默认 0）, linearDamping ∈ [0,100]（默认 0.05）, angularDamping ∈ [0,100]（默认 0.05） }`；规范 JSON 在 node 内输出 `physicsBody`（默认 friction/restitution/linearDamping/angularDamping 省略），`collisionLayer ∈ 0..31`（默认 0，越界报 `GL1702`），`trigger`（boolean，默认 false，canonical 仅 true 时写出，显式 null 报 `GL1003`；`physics:static` 的平面几何不允许 `trigger: true`，`physics scene --emit-replay` 抛 `PHY2002`）；`GL1702` 校验负摩擦/越界弹性/越界阻尼，显式 `physicsBody`/字段 `null` 报 `GL1003`。`gloaming physics scene --emit-replay` 优先读取 `physicsBody`（并用其摩擦/弹性/阻尼），无组件时回退到 `physics:static|dynamic|kinematic` 标签映射（阻尼默认 0.05）；形状仍由节点 geometry（box/sphere/static plane）推导。
- `physics.joints`（可选数组，默认省略）：每项 `{ id: 唯一 id, kind: "distance"|"point"|"hinge"|"slider", bodyA, bodyB（两个不同节点 id）, pointA/pointB: 3 数局部锚点, axis?: 3 数非零轴（hinge/slider 必填，distance/point 禁止）, min?/max? }`；`distance` 必填 `0 <= min <= max`，`point` 禁止 min/max，`hinge` 的 min/max 必须成对且 `-π <= min <= 0 <= max <= π`，`slider` 的 min/max 必须成对且 `min <= 0 <= max`；错误均报 `GL1702`（重复关节 id 报 `GL1103`），显式 `joints`/字段 `null` 报 `GL1003`。规范 JSON 在 `physics` 内按 id 排序输出 `joints`（pointA/pointB 恒定写出，axis/min/max 按存在写出），TS 生成 `PhysicsJoint`。回放刚体可选 `linearDamping`/`angularDamping`（默认 0.05，范围 0..100；解析后经 `gj_world_set_body_damping` 写入 Jolt `MotionProperties`，静态刚体跳过；缺省 0.05 不写出）。回放还支持 `setAngularVelocity` 与 `applyTorque`（`value` 为有限 3 向量，作用于对应刚体）。`distance` 可选成对 `springFrequency ∈ (0,100]` / `springDamping ∈ [0,10]`（仅 distance 允许；映射为回放 `addDistanceConstraint` 的 `springFrequency`/`springDamping`，Jolt 以 `FrequencyAndDamping` 软限位弹簧实现）；`hinge`/`slider`/`point` 带任一弹簧字段报 `GL1702`。`gloaming physics scene --emit-replay --steps N` 把场景关节按原顺序在 step 0 映射为 `addDistanceConstraint`/`addPointConstraint`/`addHingeConstraint`/`addSliderConstraint` 命令（关节引用未映射为刚体的节点或 `--steps 0` 时抛 `PHY2002`）。
- `sixdof` 关节：`kind: "sixdof"`，共享世界空间参考帧（`axisX`/`axisY` 可选，成对给出、非零且不共线；均省略时默认 `[1,0,0]`/`[0,1,0]`，Z 轴由 X×Y 推导；`axis` 字段禁止）；必须提供 `linearLimits` 与 `angularLimits` 各 3 项（平移/旋转 X、Y、Z），每项 `{ mode: "fixed"|"free"|"limited", min?, max? }`——`limited` 才允许且必须同时有有限 `min ≤ max`，角限位限制在 `[-π, π]`；非 `sixdof` 关节禁止 `axisX/axisY/linearLimits/angularLimits`，显式 null 字段报 `GL1003`。原生以 Jolt `SixDOFConstraintSettings`（`ESwingType::Pyramid`、帧轴归一化正交化）实现，默认 `axisX/axisY` 在 canonical 中恒定写出。回放命令 `addSixDofConstraint` 使用 `body`/`bodyB`/`value`（pointA）/`pointB`/`axisX`/`axisY`/`linearLimits`/`angularLimits`，`gloaming physics scene --emit-replay --steps N` 自动映射并在 `physics simulate` 中确定性运行。
- `physics.collisionMatrix`（可选，32 个无符号 32 位整数，范围 0..4294967295）：第 `a` 项第 `b` 位为 1 表示层 `a` 与层 `b` 允许碰撞；必须对称（`a↔b` 位一致），否则 `GL1702`；数组项数不等于 32 或数值越界报 `GL1702`，显式 null 项/字段报 `GL1003`；省略时全部层两两碰撞。原生 `gj_world_add_body` 增加 `collisionLayer` 参数，Jolt 对象层编码为 `layer + (static ? 32 : 0)`（移动/运动学 0..31、静态 32..63，宽相位类别仍为非移动/移动两类）；`gj_world_set_collision_group(world,a,b,collide)` / `gj_world_reset_collision_groups` 维护 32×32 掩码矩阵并对称更新，层 `a` 与层 `b` 碰撞要求双方掩码互含（对称矩阵下等价于矩阵位为 1）。射线查询保持 `Static`/`Moving` 粗粒度掩码，不暴露逐碰撞层射线过滤。回放根新增可选 `collisionMatrix`（32 整数、对称、范围 0..4294967295），`bodies[]` 新增可选 `collisionLayer`（默认 0，省略不写出）；Runner 在创建刚体前应用矩阵（先 reset 再逐对 `SetCollisionGroup`），并在 `AddGround/AddBox/AddSphere/AddCapsule` 传入层号。`gloaming physics scene --emit-replay` 映射场景矩阵与刚体层号（静态平面同样带层）。
- 触发器/传感器：`physicsBody.trigger: true`（仅 box/sphere/capsule；平面禁止）映射为 Jolt `BodyCreationSettings::mIsSensor`；回放 `bodies[].trigger`（默认 false，仅 true 写出，plane + trigger 解析报 `PHY2002`）。World 挂载 `ContactListener`，仅当接触对至少一方为传感器时记录事件：`OnContactAdded` → enter(0)，`OnContactRemoved` → exit(1)，body id 按 Jolt 升序；每次 `gj_world_step` 开始清空队列，`gj_world_get_trigger_events(world, types, bodyA, bodyB, max)` 读取并清空（返回最多 max 条，当前每步最多 256 条）。托管 `PhysicsWorld.DrainTriggerEvents(maxEvents=256)` 返回 `PhysicsTriggerEvent(Kind=Enter|Exit, BodyA, BodyB)`；回放每步结束收集并映射为 `ReplayTriggerEvent(Step, BodyA, BodyB, Enter)`（A/B 为 bodies 数组下标），`RunVerified` 除状态哈希外还比对两次运行的事件序列（不一致报 `PHY2001`）；`physics simulate --json` 结果新增 `"triggerEvents":[{"step":k,"type":"enter|exit","bodyA":i,"bodyB":j}]`（无事件时为空数组）。
- `physics.solver`（可选对象，缺省沿用 Jolt 默认）：`{ velocitySteps: int 1..64 默认 10, positionSteps: int 0..32 默认 2, baumgarte: 0..1 默认 0.2, speculativeContactDistance: 0..1 默认 0.02, penetrationSlop: 0..1 默认 0.02, minVelocityForRestitution: 0..100 默认 1.0, timeBeforeSleep: 0..60 默认 0.5, pointVelocitySleepThreshold: 0..10 默认 0.03 }`；越界报 `GL1702`，显式 `solver`/字段 null 报 `GL1003`；canonical 在声明 `solver` 时恒定写出全部 8 字段（按上述顺序），省略则不写；`gloaming physics scene --emit-replay` 原样写入回放根 `solver`（对象、字段可省略，缺省取 Jolt 默认；非法/越界解析报 `PHY2002`）。原生 `gj_world_set_solver_settings` 将 8 项写入 Jolt `PhysicsSettings`（`mNumVelocitySteps`/`mNumPositionSteps`/`mBaumgarte`/`mSpeculativeContactDistance`/`mPenetrationSlop`/`mMinVelocityForRestitution`/`mTimeBeforeSleep`/`mPointVelocitySleepThreshold`），托管 `PhysicsWorld.SetSolverSettings(PhysicsSolverSettings)`，Runner 在创建刚体前应用。
- 缺口：触发器仅 enter/exit（无 stay 持续事件、接触点/冲量、传感器过滤脚本）；六面体 6DOF 不能为 bodyA/bodyB 指定不同参考帧朝向与软限位弹簧（仅共享世界帧 + 硬限位）；射线暂不支持按 32 碰撞层过滤；`physics` 段仍不直接驱动运行时或编辑器/PIE。

## 6. 明确不做（本轮 / 本切片）

- 三角网格碰撞体、凸包碰撞体、关节/约束、角色控制器、触发器事件、sleeping 事件回调。
- WASM 运行时与 Web 侧物理。
- Schema v2 `physics` 段与 `_col_*` 自动装配（M13-B）。
- 编辑器物理面板、碰撞线框与 PIE 物理单步的 UI（M13-C 剩余）。
