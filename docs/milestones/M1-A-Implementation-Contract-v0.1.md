# M1-A 场景管线实现契约 v0.1

> 状态：**已确认（2026-12-06，C01–C14 全部确认）**  
> 上游：PRD v0.4、决策清单 v0.2  
> 分支：`m1-a-scene-pipeline`  
> 估算：132h（位于用户指定的 100–150h 切片内）  
> 目标：把 M1 中最适合独立验收的部分固化为可测试契约，而不是一次性交付完整 M1。

## 1. 本切片解决什么

建立一条无 GUI、可进 CI 的最小链路：

```text
C# Builder / canonical JSON
        ↓
   SceneModel POCO
        ↓
 严格校验 + 确定性序列化
        ↓
 SharpGLTF 导出
        ↓
 GLB + SharpGLTF 回读 + Khronos validator
```

同时提供 CLI 的 `validate` 与 `build` 子命令、样例场景、自动化测试和 Windows CI。

### 1.1 功能映射

| PRD 功能 | 本切片覆盖 | 本切片不覆盖 |
| --- | --- | --- |
| F1 场景模型核心 | 全部 POCO、Builder、层级、变换、常量 PBR 材质、灯光、相机、环境、元数据 | 与编辑器命令总线集成 |
| F2 glTF 导出器 | 内置几何、常量 PBR、相机、灯光、extras、确定性 GLB、回读与 validator | 外部模型合入、纹理、动画、完整 KHR 白名单 |
| F4 CLI | `build` / `validate`、语义退出码、CI 可用 | `watch`、直接编译 `.scene.cs` |
| F7 预算报告 | 无 | 全部后置到后续 M1 切片 |

### 1.2 非目标

- 不实现 React、WPF、WebView2、three.js runtime、WebGPU 或 Silk.NET。
- 不实现 Roslyn、`.designer.cs`、热重载、撤销重做。
- 不实现资产 GUID 注册表、Blender、缓存、LOD、纹理和预算估算。
- 不复制完整 `interior-moodboard-3d`；只建立覆盖所有本切片节点类型的独立 interior 工程样例。
- 不把 GLB、构建日志、coverage、validator 输出等生成物提交进 Git。

## 2. 工作量冻结

| 工作包 | 估算 |
| --- | ---: |
| 契约收尾、Monorepo/.NET/CI 脚手架、依赖与 Native AOT 可行性探针 | 16h |
| SceneModel POCO、校验与 Builder API | 30h |
| canonical JSON 序列化、反序列化与 roundtrip | 24h |
| SharpGLTF 导出、extras、GLB 回读与确定性治理 | 34h |
| CLI `build` / `validate` | 12h |
| interior 样例、单元/集成测试、文档与交付证据 | 16h |
| **合计** | **132h** |

新增任一非目标能力，都必须另开切片，不挤入本 PR。

## 3. 工程结构与依赖方向

```text
GloamingLegend.slnx
global.json
Directory.Build.props
NuGet.config
src/
  GloamingLegend.SceneModel/
  GloamingLegend.Gltf/
  GloamingLegend.Cli/
samples/
  InteriorScene/
tests/
  GloamingLegend.SceneModel.Tests/
  GloamingLegend.Gltf.Tests/
  GloamingLegend.Cli.Tests/
tools/
  validate-glb.mjs
schemas/
  scene.schema.json
docs/
  adr/
  milestones/
.github/
  workflows/ci.yml
```

依赖只能单向流动：

```text
SceneModel ← Gltf ← Cli
    ↑
 samples / tests
```

- 目标框架统一为 `net10.0`；本切片不评估 `net11.0`。
- CLI 以 `win-x64` Native AOT 发布为一等验收项；不得仅保留普通框架依赖发布。
- `System.Text.Json` 使用 source generation，禁止依赖运行期反射序列化。
- SharpGLTF 只出现在 `GloamingLegend.Gltf` 及其测试，不污染 SceneModel。
- 所有第三方包锁定精确版本并提交 `packages.lock.json`；SharpGLTF 选用可恢复的最新稳定 `1.0.x`，具体版本以实现时 NuGet 恢复结果和锁定文件为准。
- .NET SDK 由 `global.json` 固定为当前勘测到的 `10.0.404`，`rollForward` 仅允许同 feature band 的补丁。
- Node 24 仅用于 Khronos glTF Validator；npm 依赖提交 `package-lock.json`。

## 4. 场景事实源与文件边界

1. C# Builder 是面向作者的声明式入口；SceneModel 是内存事实源。
2. `.scene.json` 是 SceneModel 的可审查、可版本化交换表示，也是 JSON Schema 与后续 TS 生成的输入契约。
3. 本切片 CLI 只接收 `.scene.json`。直接执行/编译 `.scene.cs` 属后续切片，不在此 PR 假装支持。
4. GLB 是运行时交换产物，**不是 SceneModel 的可逆事实源**。
5. `roundtrip` 不等于 `GLB → SceneModel`；后者涉及外部 glTF 导入，明确留给 F14。

## 5. 坐标、单位与数值契约

| 项 | 固定规则 |
| --- | --- |
| 坐标系 | 右手坐标系 |
| 上方向 | `+Y` |
| 相机/灯光朝向 | 局部 `-Z`，与 glTF/three.js 一致 |
| 长度单位 | 米；序列化和 GLB 不做隐式缩放 |
| 角度 | JSON POCO 中一律弧度；Builder 可提供显式 `Degrees` 辅助方法 |
| 变换 | 节点局部 TRS；层级世界变换由父链计算 |
| 平移 | `[x, y, z]`，默认 `[0, 0, 0]` |
| 旋转 | 四元数 `[x, y, z, w]`，默认 `[0, 0, 0, 1]` |
| 缩放 | `[x, y, z]`，默认 `[1, 1, 1]` |
| 数值 | 仅有限 IEEE-754 双精度输入；导出到 glTF 时显式转换为 `float` |
| 非法数值 | NaN、Infinity、超过 `float` 有限范围均在校验期拒绝 |
| 四元数 | 长度须为 `1 ± 0.0001`；不做静默归一化 |
| 缩放 | 本切片仅允许严格大于 0；零缩放和镜像负缩放报明确诊断 |
| `-0` | canonical JSON 写出前归一为 `0` |

不在 SceneModel 中引入 Blender 的 Z-up；未来 Blender 适配器负责转换，本核心永远不根据文件来源猜测轴向。

## 6. SceneModel POCO 契约

以下字段名为 C# PascalCase；JSON 固定映射为 camelCase。POCO 不携带 GLB 类型。

### 6.1 SceneDocument

| C# 属性 | JSON | 类型 | 必填 | 规则 |
| --- | --- | --- | --- | --- |
| SchemaVersion | schemaVersion | int | 是 | 当前只能为 `1` |
| Id | id | string | 是 | 场景稳定 ID |
| Name | name | string | 是 | 非空显示名，不参与引用 |
| Nodes | nodes | List\<SceneNode\> | 是 | 平坦节点表；数组顺序定义同级顺序 |
| Materials | materials | List\<Material\> | 是 | 可为空；canonical 输出按 `id` 序排序 |
| Environment | environment | EnvironmentSettings | 是 | 常量环境设置，不支持 HDR 文件 |

顶层 JSON 示例形状：

```json
{
  "schemaVersion": 1,
  "id": "interior",
  "name": "暮色室内",
  "nodes": [],
  "materials": [],
  "environment": {
    "backgroundColor": [0.02, 0.022, 0.025],
    "ambientColor": [1.0, 0.92, 0.8],
    "ambientIntensity": 0.35
  }
}
```

### 6.2 SceneNode

| C# 属性 | JSON | 类型 | 默认/必填 | 规则 |
| --- | --- | --- | --- | --- |
| Id | id | string | 必填 | 场景内唯一稳定 ID |
| Name | name | string | 必填 | 非空显示名 |
| Kind | kind | enum string | 必填 | `group` / `mesh` / `light` / `camera` / `anchor` |
| ParentId | parentId | string? | `null` | 必须引用数组中更早出现的节点 |
| Transform | transform | Transform | identity | 见 6.3 |
| Geometry | geometry | GeometryRef? | `null` | 仅 `mesh` 必填，其余禁止 |
| MaterialId | materialId | string? | `null` | 仅 `mesh` 可写；引用已声明材质 |
| Light | light | LightSettings? | `null` | 仅 `light` 必填，其余禁止 |
| Camera | camera | CameraSettings? | `null` | 仅 `camera` 必填，其余禁止 |
| Tags | tags | List\<string\> | 空 | 非空字符串、去重、canonical 输出按 ordinal 排序 |
| Opaque | opaque | bool | `false` | 表示过程式来源，与 Kind 正交 |
| Anchors | anchors | List\<Anchor\> | 空 | 本节点局部空间中的命名位置 |
| Slots | slots | List\<SlotReference\> | 空 | 非层级语义引用，不改变父子关系 |

`ParentId` 只能向前引用可在不遍历调整的情况下消除环；这也意味着 canonical 节点数组始终为父先子后的拓扑顺序。子节点顺序等于它们在 `nodes` 中出现的相对顺序，**不按 ID 重排**。

`opaque` 不是第七种节点类型：例如一个由过程式代码生成的 mesh 仍为 `kind: "mesh", opaque: true`。

### 6.3 Transform

```json
{
  "translation": [0.0, 0.0, -2.4],
  "rotation": [0.0, 0.0, 0.0, 1.0],
  "scale": [1.0, 1.0, 1.0]
}
```

三个数组均省略时代表 identity。若对象出现，三个字段都可独立省略并采用各自默认值；数组长度必须精确为 3/3/4。

### 6.4 GeometryRef

采用 `kind` 判别字段，禁止一个对象同时携带多个几何分支的字段。

| kind | 字段 | 本切片导出行为 |
| --- | --- | --- |
| `box` | `size: [x,y,z]`，默认 `[1,1,1]` | 内置盒体，支持 |
| `plane` | `size: [x,z]`，默认 `[1,1]` | XZ 平面、+Y 法线，支持 |
| `sphere` | `radius`，默认 `0.5`；`segments`，默认 `32` | UV 球体，支持；segments 整数 3–256 |
| `external` | `uri`、`node?` | 只参与 Schema/缺失资源校验；导出返回“尚未支持外部几何” |

规则：

- 内置几何尺寸与半径必须大于 0。
- `external.uri` 只能为相对于场景文件的 POSIX 风格相对路径；拒绝绝对路径、盘符、URI scheme、`..` 越界和反斜杠。
- 仅允许 `.glb` / `.gltf`，大小写不敏感；缺失文件为 validate 错误。
- `node` 是可选的源 glTF 节点名，供后续外部几何合入使用，本切片不执行合入。
- 不在本切片引入资产 GUID 注册表；URI 到 GUID 的升级属于 F14 的契约演进。

### 6.5 Material

| 字段 | 类型/默认 | 规则 |
| --- | --- | --- |
| id | string，必填 | 材质稳定 ID |
| name | string，必填 | 显示名 |
| baseColor | double[4]，默认 `[1,1,1,1]` | **线性** RGBA，各分量 0–1 |
| metallic | double，默认 `0` | 0–1 |
| roughness | double，默认 `1` | 0–1 |
| emissive | double[3]，默认 `[0,0,0]` | 线性 RGB，各分量 ≥0 |
| doubleSided | bool，默认 `false` | 直接映射 glTF |
| alphaMode | `opaque` / `mask` / `blend`，默认 `opaque` | 直接映射 glTF |
| alphaCutoff | double，默认 `0.5` | 0–1；仅 `mask` 使用 |

本切片无纹理字段。颜色十六进制/sRGB 转换由未来 UI/Builder 显式辅助函数负责，POCO 与 JSON 只保存线性值，避免双重转换。

### 6.6 LightSettings

| 字段 | 规则 |
| --- | --- |
| kind | `directional` / `point` / `spot` |
| color | 线性 RGB，默认 `[1,1,1]`，分量 0–1 |
| intensity | 有限值且 ≥0；directional 单位 lux，point/spot 单位 candela |
| range | 可选且 >0；仅 point/spot 有效；省略表示 glTF 无限范围 |
| innerConeAngle | 仅 spot；弧度，默认 0；`0 ≤ inner < outer` |
| outerConeAngle | 仅 spot；弧度，默认 `π/4`；`inner < outer ≤ π/2` |

导出使用标准 `KHR_lights_punctual`，不是自定义扩展。

### 6.7 CameraSettings

采用 `kind` 判别：

- `perspective`：`aspectRatio? > 0`、`yfov ∈ (0,π)`、`znear > 0`、`zfar? > znear`。
- `orthographic`：`xmag > 0`、`ymag > 0`、`znear ≥ 0`、`zfar > znear`。

默认 perspective：`aspectRatio = null`、`yfov = π/4`、`znear = 0.01`、`zfar = null`。默认 orthographic：`xmag = ymag = 1`、`znear = 0`、`zfar = 1000`。

### 6.8 EnvironmentSettings

| 字段 | 类型/默认 | 含义 |
| --- | --- | --- |
| backgroundColor | 线性 RGB，默认 `[0.02,0.022,0.025]` | runtime 清屏色 |
| ambientColor | 线性 RGB，默认 `[1,1,1]` | runtime 环境光颜色 |
| ambientIntensity | double，默认 `0.2`，≥0 | runtime 环境光强度 |

glTF 核心无统一环境光语义，因此写入 `scene.extras.gloamingLegend.environment`；不伪造自定义 glTF 扩展。后续 runtime 负责消费，当前只验证回读一致。

### 6.9 Anchor 与 SlotReference

Anchor：

```json
{
  "name": "lamp-mount",
  "translation": [0.0, 1.2, 0.0],
  "rotation": [0.0, 0.0, 0.0, 1.0]
}
```

- `name` 在同一节点内唯一，使用与 ID 相同的命名规则。
- Anchor 是相对所属节点的局部变换，不创建隐藏 glTF 子节点。

SlotReference：

```json
{ "name": "interaction", "targetNodeId": "door-handle" }
```

- `name` 在同一节点内唯一；`targetNodeId` 必须引用同场景现有节点。
- Slot 可前向或后向引用，但不得引用自身；允许形成语义引用环，不能把它误当层级环。
- canonical 输出中 anchors 按 name、slots 按 name 排序。

## 7. ID 与命名校验

- `SceneDocument.Id`、`SceneNode.Id`、`Material.Id` 使用正则：`^[a-z][a-z0-9-]{0,63}$`。
- 禁止连续连字符与结尾连字符；最大 64 字符。
- Node ID 全场景唯一；Material ID 独立命名空间内唯一。
- 所有引用区分大小写。
- 显示名允许中英文，Trim 后不能为空，最大 128 字符；稳定引用不得依赖显示名。
- tags Trim 后非空、最大 64 字符、大小写敏感；比较与排序统一 `StringComparer.Ordinal`。

## 8. canonical JSON 契约

### 8.1 字节规则

- UTF-8，无 BOM。
- 换行 LF；文件末尾恰好一个 LF。
- 两个空格缩进，不使用 tab。
- 属性名 camelCase、大小写敏感。
- 不写入 BOM、平台路径、时间戳、机器名、随机 GUID 或 culture-specific 数字。
- 数字使用 invariant culture 和最短可回读表示；禁止 NaN/Infinity；`-0` 输出 `0`。
- 属性顺序按本契约的 POCO 声明顺序固定，不依赖字典枚举顺序。

### 8.2 缺省与集合规则

- 所有必填字段始终输出，包括空 `nodes` / `materials`。
- 可选对象为 `null` 时省略。
- 与默认值完全相等的可选值省略；非默认值必须输出。
- 空 tags/anchors/slots 省略；`opaque: false` 省略。
- materials、tags、anchors、slots 按本契约排序；nodes 保持父先子后及同级语义顺序。

### 8.3 严格读取

- 拒绝未知字段、重复字段、注释、尾随逗号和错误大小写。
- 拒绝不支持的 `schemaVersion`，不得按“最接近版本”猜测。
- 最大 JSON 深度 64；超限按无效输入处理。
- 反序列化后必须运行与 Builder 相同的语义校验，禁止“能反序列化即视为合法”。

### 8.4 roundtrip 的准确验收口径

1. **规范字节 roundtrip**：`Deserialize(Serialize(model))` 后再序列化，字节完全一致。
2. **样例文件 roundtrip**：仓库中的 canonical 样例读取后重新序列化，与源文件字节一致。
3. **语义等价**：两次模型的节点、引用、变换、材质、灯光、相机、环境和元数据逐项相等。
4. **导出 roundtrip**：SceneModel → GLB → SharpGLTF 回读，校验原生层级/TRS/几何/材质/灯光/相机及 extras。
5. **不包含** GLB → SceneModel 的反向导入，也不承诺任意排版的手工 JSON 原样保留空白或属性顺序。

## 9. Builder API 契约

Builder 只是 SceneModel 的构造入口，不建立第二套对象图。

```csharp
var scene = new SceneBuilder("interior", "暮色室内")
    .Environment(env => env
        .Background(0.02, 0.022, 0.025)
        .Ambient(1.0, 0.92, 0.8, 0.35))
    .Material("linen", "Linen", material => material
        .BaseColor(0.62, 0.56, 0.48, 1.0)
        .Roughness(0.82))
    .Node("room", "Room", NodeKind.Group)
    .Node("sofa-01", "Sofa", NodeKind.Mesh, node => node
        .Parent("room")
        .Position(0, 0, -2.4)
        .Box(2.0, 0.8, 0.9)
        .Material("linen")
        .Tags("furniture", "seating")
        .Anchor("lamp-mount", new Vector3(0.9f, 1.2f, 0))
        .Slot("interaction", "sofa-01-trigger"))
    .Build();
```

要求：

- `Build()` 返回完整 SceneDocument，并运行全部校验；失败抛 `SceneValidationException`，携带有序 diagnostics。
- 节点和材质 ID 重复、父引用未知、载荷与 Kind 不匹配均不得产生半合法模型。
- Builder 提供弧度主 API；角度辅助命名必须含 `Degrees`。
- 所有集合在 Build 后只读化或复制，避免外部修改绕过校验。
- POCO 与 Builder 公共 API 在本切片仍标记 experimental；确认契约不等于承诺 v1 永不变更。

## 10. GLB 导出契约

### 10.1 支持映射

| SceneModel | glTF/GLB |
| --- | --- |
| 平坦节点 + ParentId | scene nodes + children 层级 |
| Transform | 本地 translation/rotation/scale |
| box/plane/sphere | 确定性索引网格，含 POSITION/NORMAL；plane/box 同时含 TEXCOORD_0 |
| Material | metallic-roughness PBR |
| Light | KHR_lights_punctual + 节点扩展引用 |
| Camera | perspective/orthographic camera |
| Environment | scene.extras |
| 元数据 | node.extras |
| external geometry | 本切片明确报不支持，不输出空网格冒充成功 |

### 10.2 extras 形状

场景：

```json
{
  "gloamingLegend": {
    "schemaVersion": 1,
    "sceneId": "interior",
    "environment": {
      "backgroundColor": [0.02, 0.022, 0.025],
      "ambientColor": [1.0, 0.92, 0.8],
      "ambientIntensity": 0.35
    }
  }
}
```

节点：

```json
{
  "gloamingLegend": {
    "id": "sofa-01",
    "parentId": "room",
    "tags": ["furniture", "seating"],
    "opaque": false,
    "anchors": [],
    "slots": [{ "name": "interaction", "targetNodeId": "sofa-01-trigger" }]
  }
}
```

- extras 的 canonical 内容遵循同样的排序与数值规则。
- 原生 glTF 层级是结构事实；`parentId` 是为工具回读提供的冗余校验信息，二者冲突时回读测试必须失败。
- 不定义 `GLOAMING_*` 自定义 glTF 扩展。

### 10.3 确定性要求

- 同一 SceneModel 在不同进程、不同工作目录、不同输出文件名下导出，GLB SHA-256 完全一致。
- 固定几何生成算法、segment 数、顶点/索引顺序、节点遍历、材质关联、extras 属性顺序。
- 禁止写入时间戳、临时路径、绝对路径、进程 ID 或随机标识。
- GLB 容器长度与 padding 按 glTF 2.0 规范处理；JSON chunk 使用紧凑 UTF-8，BIN chunk 对齐稳定。
- 若 SharpGLTF 默认保存引入不稳定内容，必须在其输出上层建立可测试的规范化步骤，不得放宽为“内容大概一致”。

## 11. 校验诊断与 CLI 契约

### 11.1 诊断结构

每条诊断包含：

```json
{
  "code": "GL1103",
  "severity": "error",
  "message": "Node 'sofa-01' references missing parent 'room-02'.",
  "path": "/nodes/4/parentId"
}
```

- code 稳定、可供 CI 匹配；message 面向人，不作为机器判据。
- path 使用 RFC 6901 JSON Pointer；无法定位时为 `null`。
- 排序：输入 path 字典序，其次 code，再次 message；Build() 不依赖异常抛出先后。
- 本切片不引入 warning 退出码；出现 error 即不生成/替换目标 GLB。

首批错误码：

| 范围 | 含义 |
| --- | --- |
| GL1001–GL1099 | JSON 语法、重复/未知字段、Schema 版本、结构 |
| GL1101–GL1199 | ID、层级、引用、tags/anchors/slots |
| GL1201–GL1299 | Transform 与数值范围 |
| GL1301–GL1399 | Geometry 与外部资源 |
| GL1401–GL1499 | Material |
| GL1501–GL1599 | Light |
| GL1601–GL1699 | Camera |
| GL1701–GL1799 | Environment |
| GL2001–GL2099 | 文件读写与导出执行 |
| GL2101 | 本切片尚未支持的合法契约能力（如 external 导出） |

### 11.2 命令

```text
gloaming validate <scene.scene.json> [--format text|json]
gloaming build <scene.scene.json> --output <scene.glb> [--diagnostics <diagnostics.json>]
```

- `validate` 默认 text；`--format json` 输出结构化 diagnostics，适合 CI。
- `build` 默认 text；生成 GLB 前先完整 validate。
- 输出文件使用同目录临时文件 + 原子替换；失败不得留下半截 GLB，也不得破坏上一份成功产物。
- 输入与输出规范化后不得指向同一路径。
- stdout 只输出成功摘要（输出路径、字节数、SHA-256）；诊断写 stderr。
- 路径可为绝对或相对路径；相对路径以调用者当前目录解析，但不得进入 GLB。

退出码：

| code | 含义 |
| ---: | --- |
| 0 | 校验/构建成功 |
| 1 | 用户输入、JSON、Schema、资源或语义校验失败 |
| 2 | 参数用法错误、I/O、导出器异常或其他执行失败 |

`watch` 不在本切片提供；帮助中不得列出未实现命令。

## 12. JSON Schema

`schemas/scene.schema.json` 是 `schemaVersion = 1` 的机器可读契约：

- 使用 JSON Schema 2020-12。
- `additionalProperties: false`，required 与本契约一致。
- enum、数组长度、数值范围、ID pattern、条件载荷均由 Schema 表达。
- `oneOf` 用于 Geometry/Camera 判别分支；Light 的字段条件由 `allOf/if/then` 表达。
- Schema 校验不能替代跨节点引用、父先子后、文件存在性、四元数归一和 float 范围校验。
- C# POCO 与手写 Schema 的字段一致性用契约测试防漂移；后续 F8 再实现生成器，当前不提前引入代码生成框架。

## 13. 样例场景

`InteriorScene` 同时提供：

1. 使用 C# Builder 构造场景的 sample 项目。
2. 由 sample 写出的 canonical `interior.scene.json`。
3. 可由 CLI 直接构建的独立输入，无外部资产依赖。

必须覆盖：

- group、mesh、light、camera、anchor 五类 Kind。
- box、plane、sphere 三种内置几何。
- directional、point、spot 三类灯光。
- perspective 与 orthographic 相机各至少一个。
- opaque mesh、tags、anchor、slot、材质引用、父子层级。
- 空材质引用与常量 PBR 各至少一种。

另用测试 fixture 覆盖 external 缺失资源与合法 external 的“导出未支持”路径；这些 fixture 不进入可发布样例。

## 14. 测试与验收矩阵

| 类别 | 必测内容 |
| --- | --- |
| POCO/Builder | 各 Kind 载荷、重复 ID、父引用、只读结果、默认值、非法分支组合 |
| Transform | 默认 identity、非法长度、NaN/Infinity、float 溢出、四元数、零/负缩放、-0 |
| JSON | 字节规范、未知/重复字段、大小写、注释、尾逗号、版本、深度、排序、最终 LF |
| 引用 | 材质、slot、外部 URI、自引用、路径逃逸、缺失文件 |
| 材质/灯光/相机/环境 | 每个数值边界、条件字段、枚举与默认值 |
| GLB | 所有支持类型、extras、层级/TRS、validator、回读语义 |
| 确定性 | 同进程两次、跨进程两次、不同 cwd、不同输出路径 SHA-256 相同 |
| CLI | 0/1/2 退出码、stdout/stderr、JSON diagnostics、原子替换、同路径拒绝 |
| AOT | `dotnet publish` win-x64 Native AOT 后，对样例真实执行 validate/build |
| 负向验收 | 任一反例均不得生成“看似成功”的空 GLB |

质量门槛：

- SceneModel **分支覆盖率 ≥80%**，同时报告行覆盖率，禁止只报行覆盖。
- 所有测试在 Release 配置执行。
- Khronos validator：样例 GLB **0 error**；warning 若出现必须列入偏离/风险说明，不能隐藏。
- 构建生成的 GLB、coverage、TRX、日志、AOT 输出全部进入 `artifacts/` 或 CI artifact，不入库。

## 15. CI 与交付证据

Windows CI 顺序：

```text
dotnet restore --locked-mode
dotnet build -c Release --no-restore
dotnet test -c Release --no-build（TRX + branch coverage）
CLI validate canonical 样例
CLI 跨进程 build 两次并比较 SHA-256
Node 24 + Khronos validator 检查 GLB
dotnet publish CLI -c Release -r win-x64（Native AOT）
运行 AOT gloaming validate/build 并再次验证 GLB
上传 build.log、test-results、Coverage、cobertura、validator.json、SHA-256、样例 GLB
```

PR 固定附：

- 构建与测试结论及 CI 链接。
- 测试总数、失败/跳过数、行/分支覆盖率。
- 变更文件清单。
- 与 PRD 的偏离说明（直接引用本文第 17 节）。
- 本切片明确不覆盖的后续事项。
- 无截图时说明原因：本切片无 UI/runtime，不用静态视觉预览冒充渲染截图。

## 16. 实施期隐性需求与保护措施

| 隐性需求 | 本切片处理 |
| --- | --- |
| 构建失败不能破坏上次成功产物 | 同目录临时文件 + 成功后原子替换；集成测试验证 |
| 路径与区域设置不能影响产物 | invariant culture；相对资源路径仅用于读取，不写入 GLB；跨 cwd 测试 |
| JSON 可被安全审查 | 严格字段、最大深度、拒绝路径逃逸、不执行任何场景脚本 |
| Builder 与 JSON 校验不能漂移 | 共用同一 validator 与 diagnostics |
| POCO/Schema 不能漂移 | 契约测试 + Schema fixture；变更必须升 schemaVersion 并写 ADR |
| extras 不能被第三方库悄悄改形 | SharpGLTF 回读断言完整结构与数值 |
| Native AOT 不能到最后才暴露问题 | 脚手架完成后先做 SharpGLTF + JSON source-gen 的最小发布探针 |
| 生成物不能成为事实源 | artifacts/cache 不入库；canonical JSON 和 C# 可独立重建 GLB |
| 外部 glTF 不能冒充 SceneModel 可逆 | 文档和测试明确 roundtrip 边界 |
| 完整 M1 不能被切片误标完成 | README/PR 使用“M1-A 完成，M1 仍在进行” |

## 17. 与 PRD 的已知偏离（随本契约一起审批）

| # | 偏离 | 原因与后续 |
| --- | --- | --- |
| D-M1A-01 | CLI 暂时只接收 `.scene.json`，不接收 PRD 示例中的 `.scene.cs` | 避免把 Roslyn/程序集加载提前塞入本切片；后续 M1 切片增加 C# 入口，不改变 SceneModel |
| D-M1A-02 | F4 暂不实现 `watch` | 文件监听属高风险模块，单独带测试交付 |
| D-M1A-03 | 外部几何只建 Schema/validate 契约，导出返回 GL2101 | 外部 glTF 合入与资产引用依赖后续导出/资产切片 |
| D-M1A-04 | 暂不实现纹理、动画、完整 KHR 白名单和 F7 预算 | 保持 132h 边界；不是从完整 M1 永久删除 |
| D-M1A-05 | 样例是独立 interior 工程样例，不是完整 dogfood 复刻 | 当前工作区没有 dogfood 源资产；后续用真实资产补充验收 |
| D-M1A-06 | ADR-12 的应用内快照/hash/审计四件套按计划仍在 M4 | 本 PR 临时采用 Git 基线可恢复、生成物不入库、双重建 hash、CI 日志与 PR 文件清单；不宣称 M4 护栏已完成 |
| D-M1A-07 | F2 的“interior 全部节点类型”仅按本契约支持类型验收 | 外部资产、纹理等覆盖在后续切片扩展，本 PR 不标记完整 F2 完成 |

## 18. 需要用户拍板的实现决策

以下均为本契约推荐值；回复“全部确认”即全部生效，也可按编号指定修改。

| ID | 决策点 | 推荐值 | 不确认的风险 |
| --- | --- | --- | --- |
| C01 | 首切片的 CLI 输入 | 仅 `.scene.json`，C# Builder 由 sample 覆盖 | 直接编译 C# 会显著扩大范围 |
| C02 | 层级表示 | 平坦 nodes + parentId；父必须先出现；数组顺序即同级顺序 | 不明确会导致 canonical 排序与层级语义冲突 |
| C03 | opaque 表示 | 与 Kind 正交的 bool | 把 opaque 当 Kind 会丢失 mesh/light 等真实类型 |
| C04 | 旋转与角度 | quaternion xyzw + 弧度；严格校验不静默归一 | 静默修复会破坏可预测性 |
| C05 | 缩放 | 本切片仅正缩放 | 负缩放涉及 winding/handedness，需另测 |
| C06 | 几何范围 | box/plane/sphere 可导出；external 只校验 | 外部模型合入不是“导出骨架”的小附属工作 |
| C07 | 材质颜色 | JSON/POCO 全部线性 RGBA/RGB，常量 PBR | sRGB/linear 混淆会产生视觉回归 |
| C08 | 灯光单位与朝向 | glTF 标准 lux/candela、局部 -Z | 自定义单位会导致 three.js 亮度漂移 |
| C09 | Environment 的 GLB 表达 | scene.extras，不创建自定义扩展 | 伪扩展会违背 ADR-1 |
| C10 | Slot 语义 | 命名的 targetNodeId 非层级引用；Anchor 为局部命名 TRS | PRD 未定义，不能自行假定其为行为脚本或任意 JSON |
| C11 | roundtrip 边界 | JSON/Model 可逆 + GLB 回读验证；不做 GLB→SceneModel | GLB 回导实际属于 F14 |
| C12 | 严格 JSON | 拒绝未知/重复字段、注释、尾逗号与错误大小写 | 宽松读取会掩盖拼写错误与契约漂移 |
| C13 | Native AOT | CLI win-x64 AOT 是合并硬门槛，先做依赖探针 | SharpGLTF 若后期才发现不兼容会返工 |
| C14 | AI 临时治理 | 采用第 17 节 D-M1A-06，不提前伪实现 M4 四件套 | PRD 的“立即需要”与“M4 落地”存在时序张力 |

## 19. 审批与变更规则

- 用户确认后，本文件状态改为“已确认”，并新增 ADR-015 记录 SceneModel/canonical JSON/extras/CLI 的初始契约。
- 初始 `schemaVersion = 1` 不需要迁移器；后续不兼容修改必须递增版本并同时提供迁移策略。
- 实施中若发现 SharpGLTF 无法保证字节确定性或 Native AOT 不兼容，先提交最小复现与备选方案，不静默换库、不降低验收。
- 若确认项需要变更，只修改对应 ID，并在 PR 偏离说明中记录；其他冻结范围不变。