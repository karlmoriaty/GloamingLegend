# M1-F 外部几何与 M1 收口验收报告 v0.1

> 日期：2026-12-07
> 契约：[M1-F External Geometry](M1-F-External-Geometry-Contract-v0.1.md) / ADR-021
> 结论：**M1-A–F 工程范围完成；M1-F 合并后进入 M2。**
> PR：https://github.com/karlmoriaty/GloamingLegend/pull/7

## 1. 交付

- `GeometryRef.external` 现可合入外部 `.glb`/`.gltf` 的静态 mesh 节点。
- 目标节点使用合成 `{id}-external` 子节点承载源节点世界矩阵；目标 SceneNode TRS 仍为上层。
- 指定 `node` 名称时精确选择；省略时选择 default scene 首个 mesh 节点。
- 目标 MaterialId 可覆盖源材质；为空时尝试保留源材质。
- CLI/`watch` 传入主输入目录，外部相对 URI 可解析。
- 失败明确返回 `GL2102`，不生成/替换目标 GLB。

### 支持边界

- 支持静态 TRIANGLES mesh；不支持 skin、morph、transform animation、非三角 primitive。
- 支持 POSITION/NORMAL/TEXCOORD_0；其他顶点属性直接报 GL2102，不静默丢弃。
- 不实现资产 GUID、依赖图、LOD、优化器、Blender。

## 2. 本地证据

| 项目 | 结果 |
| --- | --- |
| Release build | 0 warning / 0 error |
| 全量 .NET | **374/374** |
| Gltf.Tests | **19/19**（含 3 个外部几何测试） |
| Cli.Tests | **26/26**（含外部 sourceDirectory 黑盒） |
| 外部 fixture GLB | 2504 bytes，SHA-256 `63ca6560d8ee22154ed3e94ad2e4c76b09d441a002f9212af4eae3b62d30b172` |
| 外部 GLB Khronos validator | **0 error / 0 warning** |
| M1 主样例 GLB | 20548 bytes，基线 `7cf84d63…15a2` 不变 |
| SPDX allowlist | **8/8** |
| runtime Vitest | 7/7 |
| WebGL2 真实浏览器 smoke | 通过（3 draw calls / 542 triangles / 0 console error） |

CI 继续执行真实外部 fixture build、Khronos validator、budget、托管/AOT 哈希比对、SPDX、AOT 和 watch 回归；最终 artifact 为 `m1-f-evidence`。

## 3. 验收映射

| 契约 | 证据 |
| --- | --- |
| 外部 GLB 合入 | `ExternalGeometryTests.ExternalGlbNodeIsMerged...` |
| 默认 node 选择 | `ExternalWithoutNodeUsesFirstMesh...` |
| 世界变换 + 目标 TRS | 合成子节点的 WorldMatrix.Translation.Y = 3 测试 |
| 材质覆盖/保留 | override 与 source-material 两个测试 |
| 确定性 | 两次导出 bytes 相等；CI 托管/AOT 外部 GLB hash 比对 |
| 缺失节点/目录 | GL2102 测试 |
| CLI sourceDirectory | `BuildResolvesExternalGeometryRelativeToScene` 黑盒 |
| budget | 外部 fixture 通过 budget 并产出 report；主样例预算继续 pass |
| M1 runtime | M1-D WebGL2 E2E 保持；本切片不改变 runtime |
| 回归 | 350→374 测试全绿，既有 M1-A–E 不变 |

## 4. 与契约/PRD 的偏离

- D-M1F-03：实际通过合成子节点 + 源世界矩阵实现；目标节点 TRS 在上层，语义等价。
- 仅支持静态 mesh node；外部场景层级、灯光、相机、动画不导入。
- 外部 .gltf 由 SharpGLTF Loader 负责；CI 主要外部 fixture 使用 .glb；外部 URI 资源解析仍需 SharpGLTF 能力。
- M1 退出标准中的“线上”由可构建静态 viewer 证明；**未执行公网部署**，发布流程留 M9/v0.5。
- D-M1F-05：CI 使用独立 Playwright Chromium WebGL2 smoke（真实 GPU 软件路径）执行与 `@playwright/test` 相同的核心断言。
  `@playwright/test` runner 在 GitHub Windows SwiftShader 的浏览器 teardown 会卡住，故不作为 CI 阻塞入口；完整 E2E 测试文件保留供本地/硬件 runner。

## 5. M1 收口状态

- M1-A 场景模型/JSON/CLI
- M1-B C# 输入/SceneHost
- M1-C watch 串行重建
- M1-D WebGL2 runtime/interior viewer
- M1-E budget 报告/实测对比
- M1-F 外部静态几何合入

M1 工程范围完成。M2（WebView2 热重载、TS 类型生成、WebGPU）另行开切片。