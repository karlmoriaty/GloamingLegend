# ADR-021：外部几何以静态网格节点合入

- 状态：已接受
- 日期：2026-12-07
- 对应功能：F2 的 M1 收口缺口
- 详细契约：[M1-F 外部几何契约](../milestones/M1-F-External-Geometry-Contract-v0.1.md)

## 背景

M1-A 对 `GeometryRef.external` 只做 Schema/资源校验，导出返回 GL2101。M1 最后一笔 19h 用于关闭该缺口，但不能把 F14/M6 的资产库、GUID、LOD 和优化器整套提前实现。

## 决策

1. 导出器接收 sourceDirectory，解析已有 relative URI。
2. 选择一个外部静态 mesh node，只导入其网格；外部层级不被保留。
3. 源节点世界变换写入合成的外部几何子节点，目标 SceneNode TRS 为上层变换。
4. 支持 `.glb` / `.gltf` 的 triangles；skin、morph、动画节点和非三角 primitive 返回 GL2102。
5. MaterialId 非空时用内联材质覆盖；否则尽量保留源 SharpGLTF 材质。
6. 外部合入不改变 SceneModel/canonical JSON/GLB extras 契约。
7. 不实现资产 GUID、依赖图、优化、LOD、Blender。

## 后果

- M1 的 external 合法输入不再被拒绝；仍不承诺外部动画/蒙皮。
- 合入结果参与 draw calls/三角形预算与 runtime 渲染。
- 完整资产管线仍按 F14/M6 后续交付。