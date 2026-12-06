# M1-A 场景管线验收报告 v0.1

> 日期：2026-12-06
> 范围：[M1-A 实现契约 v0.1](M1-A-Implementation-Contract-v0.1.md)（C01–C14 全部确认）
> 结论：**本切片验收门槛全部达成。M1-A 完成，完整 M1 仍在进行。**

## 1. 构建与测试结论

| 项 | 结果 |
| --- | --- |
| `dotnet build GloamingLegend.slnx -c Release` | 成功，0 警告 0 错误（`TreatWarningsAsErrors` 开启） |
| 测试总数 | **287**（SceneModel 248、Gltf 16、Cli 23），全部 Release 执行 |
| 失败 / 跳过 | 0 / 0 |
| SceneModel 行覆盖率 | **98.11%** |
| SceneModel 分支覆盖率 | **97.59%**（门槛 ≥80%） |
| Khronos validator（样例 GLB） | **0 error / 0 warning**，3 info（info 不属于必须披露的 warning） |
| win-x64 Native AOT | 发布成功；AOT 二进制真实执行 `validate` / `build` 退出码均为 0 |

### 覆盖率口径

- 统计使用 `tests/coverlet.runsettings`，排除带 `GeneratedCodeAttribute` 的 System.Text.Json source-gen 代码（`SceneJsonContext`）。这些为序列化样板，不是手写分支逻辑。
- 最终报告为 886/903 行、487/499 分支；CI 对 SceneModel 分支覆盖率 <80% 强制失败。
- 三个测试项目分别保存 TRX 与 Cobertura，避免 solution 级并行测试使用同名文件而覆盖证据。

## 2. 确定性与 roundtrip 证据

| 证据 | 结果 |
| --- | --- |
| 规范字节 roundtrip | `Deserialize(Serialize(model))` 再序列化字节完全一致（测试） |
| 样例文件 roundtrip | 仓库 canonical 样例读取后再序列化与源文件字节一致（测试） |
| 样例双重建 | `dotnet run --project samples/InteriorScene` 重新生成 canonical JSON 与仓库样例**字节一致**（`cmp` 通过） |
| 同进程两次导出 | GLB 字节与 SHA-256 相同（测试） |
| 跨进程 / 跨 cwd / 不同输出文件名 | 两次 `dotnet exec gloaming.dll build`（不同临时工作目录、不同输出名）SHA-256 相同（测试 + 本地执行） |
| 托管 vs AOT | `cli-interior.glb` 与 `aot-interior.glb` 均为 20548 字节，SHA-256 同为 `7cf84d63e36e80e29a3ad8d26fd59efb3a65e1fea8d9d6f5a2e093126eff15a2` |
| GLB 回读 | SharpGLTF 回读校验原生层级/TRS/几何/材质/灯光/相机与 extras；`parentId` 冗余与原生 children 一致性由测试强制 |

本地证据文件（不入库）：`artifacts/m1-a/`（AOT 输出、`cli-interior.glb`、`aot-interior.glb`、`rebuilt-interior.scene.json`、`validator-cli.json`、`validator-aot.json`、cobertura 覆盖率）。

## 3. 验收矩阵对照

- POCO/Builder：各 Kind 载荷、重复 ID、父先子后、只读快照、默认值、非法分支组合、Tags 输入复制、`RotationDegrees`。
- Transform：identity、非法长度、NaN/Infinity/float 溢出、四元数容差、零/负缩放、`-0` 归一。
- JSON：字节规范（LF/缩进/最终单 LF/无 BOM）、未知/重复字段、错误大小写、注释、尾逗号、版本拒绝、深度 64、非字符串/未知枚举、非法 UTF-8、反序列化后语义校验。
- 引用：材质、slot（前向/自引用/语义环）、外部 URI（绝对/盘符/scheme/`..`/反斜杠/空段/扩展名）、缺失与存在的外部文件。
- 材质/灯光/相机/环境：数值边界、条件字段、枚举与默认值、spot 锥角、无限 zfar。
- GLB：所有支持类型、extras 排序与数值、层级/TRS、几何拓扑与包围盒（box 24 顶点/36 索引、plane 4 顶点、sphere 半径界）、默认材质、标准 KHR 扩展、validator、SharpGLTF 回读。
- CLI：0/1/2 退出码、stdout/stderr 分流、JSON diagnostics、`--diagnostics` 文件、原子替换（失败保留旧产物、无 `.tmp` 残留）、同路径拒绝、帮助不含未实现命令。
- AOT：`dotnet publish` win-x64 后对样例真实执行 validate/build，GLB 与托管字节一致并过 validator。
- 负向验收：非法输入不生成"看似成功"的空 GLB（测试断言输出不存在）。

## 4. 实现期发现并修复的缺陷

| # | 缺陷 | 修复 |
| --- | --- | --- |
| F-01 | tags 空/超长诊断 path 缺节点前缀（`/tags/0`） | 改为 `/nodes/{i}/tags/{j}`，测试锁定 |
| F-02 | perspective 无限 zfar 使用 `float.NaN`，SharpGLTF Guard 直接拒绝 | 改用 `float.PositiveInfinity`（SharpGLTF 的无限哨兵），测试验证 zfar 省略且回读正常 |
| F-03 | `JsonArray.Add<T>` 泛型重载触发 IL3050，AOT 编译失败 | 显式走非泛型 `Add(JsonNode)` 重载 |
| F-04 | JSON Schema `light.required` 含 `intensity`，与 POCO/canonical 默认省略规则冲突 | required 改为 `["kind"]`，`intensity` 增加 `default: 1`；契约测试防回归 |
| F-05 | 判别分支禁止字段的显式 `null` 被 POCO 反序列化当作未设置，与 Schema 不一致 | 增加反序列化前形状校验；用 group.geometry=null、sphere.radius=null、box 携带 uri、perspective 携带 xmag、directional 携带锥角五个独立反例验证，均返回 GL1003 和精确 RFC 6901 path |

## 5. Native AOT 风险处置（契约 C13 / 第 19 条）

- **SharpGLTF 1.0.7 裁剪/AOT 分析警告**：`SharpGLTF.IO.UnknownNode`（extras JSON DOM）调用带 `RequiresUnreferencedCode` / `RequiresDynamicCode` 注解的 `JsonValue.Create<T>` 等 API，产生 IL2026，聚合为 IL2104/IL3053。
- 处置：CLI 项目显式 `NoWarn` IL2026/IL2104/IL3053 并附注释；未换库、未降低验收。我们的 extras 仅含 primitive/数组/对象（走特化安全路径），自身 `JsonArray` 用法已改为非泛型重载。
- 运行兜底：AOT 二进制真实执行 validate/build 成功，产物与托管字节一致、validator 0/0。若后续引入非 primitive extras，必须重新评估该抑制。
- **本机环境问题（非代码问题）**：本机 VS2022 BuildTools 含 MSVC 14.44 与 Windows SDK 10.0.26100，但 VS 实例未注册，`findvcvarsall.bat` 探测失败导致 `Platform linker not found`。本地发布使用手动 `PATH`/`LIB`/`INCLUDE` + `-p:IlcUseEnvironmentalTools=true` 完成；CI `windows-latest` 工具链完整，无需该补丁。

## 6. 变更文件清单（新增，未提交生成物）

```text
.github/workflows/ci.yml
Directory.Build.props / GloamingLegend.slnx / NuGet.config / global.json
package.json / package-lock.json
schemas/scene.schema.json
src/GloamingLegend.SceneModel/  （POCO、Builder、校验、canonical JSON、cloner、诊断）
src/GloamingLegend.Gltf/        （导出器、内置几何）
src/GloamingLegend.Cli/         （gloaming CLI）
samples/InteriorScene/          （样例工程 + canonical interior.scene.json）
tests/GloamingLegend.SceneModel.Tests/  （8 个测试文件 + 工厂）
tests/GloamingLegend.Gltf.Tests/        （GLB 容器辅助 + 导出测试）
tests/GloamingLegend.Cli.Tests/         （CLI 与跨进程确定性测试）
tests/coverlet.runsettings
tools/validate-scene.mjs / tools/validate-glb.mjs
README.md / CHANGELOG.md / docs/milestones/M1-A-Acceptance-Report-v0.1.md
```

各工程 `packages.lock.json` 已提交；`artifacts/`、`node_modules/`、`bin/obj` 均不入库。

## 7. 与 PRD 的偏离

维持实现契约第 17 节 D-M1A-01～07，**无新增偏离**：

- CLI 仅接收 `.scene.json`（D-M1A-01）；无 `watch`（D-M1A-02）；`external` 仅校验、导出 GL2101（D-M1A-03）。
- 无纹理/动画/完整 KHR 白名单/F7 预算（D-M1A-04）；样例为独立 interior 工程（D-M1A-05）。
- M4 四件套未提前实现；本切片治理为 Git 基线 + 生成物不入库 + 双重建 hash + CI 日志与文件清单（D-M1A-06）。
- F2 仅按本切片支持类型验收，不标记完整 F2 完成（D-M1A-07）。

## 8. 明确不覆盖的后续事项

`watch`、`.scene.cs` 直接编译（Roslyn）、外部 glTF 合入与资产 GUID、纹理/动画、F7 预算、React/WPF/three.js runtime、撤销重做与热重载、M4 应用内快照/hash/审计四件套。

## 9. 无截图说明

本切片无 UI 与 runtime，不使用静态视觉预览冒充渲染截图；视觉验证以后续 runtime 切片为准。

## 10. 风险与建议

1. SharpGLTF extras 的 AOT 抑制依赖"primitive-only extras"约束，建议在后续切片引入非 primitive extras 前先补最小复现。
2. CI 首次运行前需在 GitHub 仓库启用 Actions；`global.json` 锁定 SDK 10.0.404，`rollForward` 仅同 feature band 补丁。
3. 后续 M1 切片优先项：`watch` 或 `.scene.cs` 入口（按 PRD 优先级），二者均不改变 SceneModel 契约。