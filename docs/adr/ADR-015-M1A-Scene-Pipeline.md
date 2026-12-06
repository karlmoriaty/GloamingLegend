# ADR-015：M1-A 场景管线初始实现契约

- 状态：已接受
- 日期：2026-12-06
- 对应功能：F1、F2、F4
- 详细契约：[M1-A 实现契约](../milestones/M1-A-Implementation-Contract-v0.1.md)

## 背景

PRD 确定单一 SceneModel、glTF 2.0、SharpGLTF、JSON Schema 和 CLI，但未规定 POCO 字段、序列化字节、extras 形状和 roundtrip 边界。这些属于 A 级契约，不能在实现中静默推断。

## 决策

1. 初始 `schemaVersion = 1`，使用严格、确定性的 `.scene.json` 交换表示。
2. 节点采用平坦表和 `parentId`，父先子后；同级顺序由数组顺序定义。
3. 使用右手 Y-up、米、局部 TRS、xyzw 四元数和弧度；`opaque` 与节点 Kind 正交。
4. M1-A 导出 box/plane/sphere、常量 PBR、相机和标准 KHR 灯光；external 仅校验。
5. 场景环境与节点语义写入 namespaced extras，不创建自定义 glTF 扩展。
6. roundtrip 包括 JSON/Model 可逆与 GLB 回读验证，不包括 GLB → SceneModel。
7. CLI 本切片只提供 `validate` 和 `build`，只接收 `.scene.json`；退出码固定为 0/1/2。
8. CLI 的 win-x64 Native AOT 发布与真实执行是合并门槛。
9. 完整契约及 C01–C14 已由用户全部确认。

## 后果

- C# POCO、JSON Schema、GLB extras、CLI 参数和错误码必须保持一致。
- 不兼容修改必须递增 `schemaVersion`、新增 ADR，并提供迁移策略。
- 本 ADR 不宣称完整 M1、M2 或 M4 已完成。
- M4 前的 AI 治理使用 Git 可恢复基线、生成物不入库、双重建 hash、CI 日志与 PR 文件清单；不冒充应用内四件套。

## 备选与否决

- 嵌套 children JSON：否决，避免层级顺序和稳定 ID 引用混杂。
- 宽松 JSON 反序列化：否决，防止拼写错误和重复字段被静默接受。
- 自研 glTF 序列化：否决，继续使用 SharpGLTF。
- GLB 作为可逆事实源：否决，反向导入归 F14。
- 本切片直接编译 `.scene.cs` 或实现 watch：后置，避免扩大单 PR 范围。