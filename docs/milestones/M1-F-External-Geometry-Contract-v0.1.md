# M1-F 外部几何合入与 M1 收口契约 v0.1

> 状态：**已实施（2026-12-07）**
> 上游：PRD F2、M1-A D-M1A-03
> 分支：`m1-f-finalization`
> 估算：19h；M1 最后切片。

## 1. 目标

关闭 M1-A 的 external 导出缺口：

```text
scene.json/scene.cs 中的 GeometryRef.external
  → 按源场景目录解析 .glb/.gltf
  → 选择源节点
  → 烘焙源节点世界变换
  → 合入当前 GLB
  → validator / budget / runtime 均可见
```

同时完成 M1 最终验收矩阵，不新增资产 GUID、纹理优化或 Blender。

## 2. 固定边界

- 支持 `.glb` 和 `.gltf`；URI 仍须是场景目录内相对路径。
- 只合入选中的一个源 mesh 节点；不导入外部 source node 的灯光、相机、子节点或动画。
- 源节点世界矩阵放在合成的 `{SceneNodeId}-external` 子节点上，源网格保持局部坐标；目标 SceneNode 的 TRS 再作用于该子节点。
- 静态三角网格；源 primitive 必须是 `TRIANGLES`，不允许 skin、morph target、动画节点。
- 外部材质处理：
  - SceneNode.MaterialId 非空时，所有合入 primitive 使用该内联常量 PBR 材质。
  - 为空时，尽量保留 SharpGLTF `ToMeshBuilder()` 的材质；纹理若被保留，必须由 GLB 正常携带，不得静默丢失。
- 外部模型解析失败、节点缺失、类型不支持：明确 `GL2102`，不生成半成功 GLB。
- 不引入 GUID/资产注册表、LOD、优化器、外部图片 URI 专门解析；属 F14/M6。

## 3. API 与 CLI

后端：

```csharp
GltfExporter.Export(SceneDocument scene, string? sourceDirectory)
GltfExporter.ExportModel(SceneDocument scene, string? sourceDirectory)
```

- 现有无 sourceDirectory 的 built-in 调用保持兼容。
- 存在 external 且 sourceDirectory 为 null：`GL2102`。
- CLI build/watch 必须传入主输入目录。
- `budget` 无需改动；它读取合入后的 GLB。

CLI 行为保持：成功 0；语义错误 1；预算警告仅 budget 退出 3。

## 4. 节点选择与错误

- `GeometryRef.Node` 非空：在外部 default scene 中按 node.name 精确匹配，必须唯一可选中。
- 为空：按 default scene DFS 顺序选择第一个有 mesh 的可见节点。
- 源 mesh 节点必须：
  - 非 skin；
  - 无 morph weights/targets；
  - 非 transform animated；
  - 所有 primitive 为 TRIANGLES；
  - 至少一个有效 primitive。
- 失败 code：
  - GL2102：外部文件不可读、JSON/BIN 损坏、节点不存在、没有 mesh、skin/morph/动画或非三角 primitive 等不支持。
- 不输出空 mesh 或静默跳过。

## 5. 确定性与缓存

- 同一 main scene + 同一外部二进制 + 同一 sourceDirectory 必须字节一致。
- 外部源内容变化不需要 cache key（本切片每次 build 读取）。
- external 路径不进入 GLB；只保留合入的几何。
- 源节点 Name 不写入合入 mesh 的公共节点名；目标节点保持 SceneModel id/name/extras。
- 若 SharpGLTF 材质转换引入随机性/时间戳，必须在导出前规范化并在测试中固定。

## 6. 验收

1. 外部 GLB 三角形合入，SharpGLTF 回读与 Khronos validator 通过。
2. 外部 GLTF 三角形合入通过（fixture 使用外部 buffer 或内嵌 buffer）。
3. 指定 node 与默认首 mesh 节点选择均测试。
4. 源节点世界变换 + 目标节点 TRS 组合可验证。
5. MaterialId 覆盖与保留外部材质至少各一例。
6. 缺失文件/坏 GLB/不存在 node/无 mesh/skin/morph/动画/非三角 primitive 均返回 GL2102 且不产生目标文件替换。
7. 两次导出、不同输出路径、托管/AOT、watch build 产物哈希一致。
8. budget 对合入后三角形数正确；runtime 加载合入样例不新增 console error。
9. 全量 M1-A/B/C/D/E 回归与 80% 覆盖率门禁保持。

## 7. 偏离与后置

| ID | 内容 |
| --- | --- |
| D-M1F-01 | 只导入一个静态 mesh node，不导入外部场景层级/灯光/相机/动画 |
| D-M1F-02 | 不做资产 GUID、依赖图、缓存、LOD、优化、纹理烘焙 |
| D-M1F-03 | 源节点世界矩阵由合成子节点承载，目标节点 TRS 仍是上层变换 |
| D-M1F-04 | M1 完成后进入 M2；WebGPU、编辑器、热重载仍后置 |

## 8. M1 完成定义

M1-F 合并且全绿后：

- M1-A/B/C/D/E/F 全部交付。
- `interior.scene.cs → AOT CLI → GLB → WebGL2 runtime → budget.json` 闭环可复现。
- C# canonical JSON、外部几何、watch、runtime、预算和确定性证据齐备。
- M1 退出标准中“线上渲染”由静态 viewer 构建产物证明；公网部署仍属于发布流程，不是本 PR 偷换成“已上线”。
- 完整 dogfood 资产复刻仍按独立 60–100h 内容工时，不纳入 M1 工程工时。