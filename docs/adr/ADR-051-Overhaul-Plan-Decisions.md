# ADR-051：引擎改造方案 v0.1 决策拍板（D22–D30）

- 状态：已接受
- 日期：2026-12-21
- 对应功能：M10–M15（引擎改造）
- 契约：[引擎改造方案 v0.1](../GloamingLegend-Overhaul-Plan-v0.1.md) §4、§5、§8

## 背景

2026-12-20 的京都窄巷场景复盘暴露了 GloamingLegend 停在「白盒验证」阶段：
Schema v1 无贴图字段、runtime 无后处理与 HDRI、预算把 draw call 锁在 150、
编辑器只是三栏壳。方案 v0.1 给出 M10–M15 的改造路线，并把九个需要拍板的
决策项（D22–D30）连同推荐选项列出，等待作者确认后才允许写实现代码。
2026-12-21 作者回复「按推荐走」，D22–D30 全部按推荐选项生效，M10 开工。

## 决策

1. **D22 编辑器工作台技术路线**：路线 A —— WebView2 内托管 Vue 3 + TypeScript +
   Vite 工作台，WPF 退为薄宿主（窗口、文件对话框、单实例、启动编排）；WPF 侧
   命令总线、SceneDocument、快照、Designer 写回经本地消息桥接暴露；原生 draft
   视口保留为可选模式；three.js 视口与工作台同处一个 DOM，消除 airspace 限制。
2. **D23 默认色调映射**：AgX 默认，ACES 可选；切换会改既有视觉基线，按迁移流程
   重建并记录原因。
3. **D24 物理后端与拆分**：不拆成两份产品。Jolt Physics（C++ / MIT）作为同引擎
   内可插拔子系统，经 C ABI → C# P/Invoke 供编辑器与无头仿真，Emscripten WASM
   供 Web 运行时；Jolt WASM 受阻时降级 Bullet（C++ / zlib）WASM。
4. **D25 Blender 管理**：受管安装，pin Blender 4.5 LTS，安装到
   `%LocalAppData%/GloamingLegend/blender/<ver>/` 并校验 SHA-256；每项目用
   `.blender-profile/` 隔离 `BLENDER_USER_SCRIPTS` / `CONFIG` / `EXTENSIONS`；
   `GLOAMING_BLENDER` 与系统安装探测仍作回落。
5. **D26 3DGS 路线**：阶段 1 导入 `.spz` / `.ply` 并用 SparkJS 渲染；阶段 2
   用 BlenderNeRF 配方产出数据集，训练端作为可选外部步骤、不随引擎分发。
6. **D27 第三方插件治理**：GPL 工具（如 mcp-for-blender）只作外部进程、不 vendor；
   `integrations/catalog.json` 固定记录 id、来源、版本、许可证、SHA-256、安装目标、
   权限与是否随包分发，并设审核门。
7. **D28 预算**：默认档 `interactive` 为 1500 draw calls / 1.5M 三角面 / 256 MiB
   贴图；`cinematic` 可放宽、`low` ≤ 300；InstancedMesh 计 1 次 draw call；
   保留 hard fail 退出码 3。
8. **D29 基准验收**：按方案 §5 清单（P-01..P-15、B-01..B-08）+ 固定机位对照 +
   1080p ≥ 60 FPS 签收。
9. **D30 语言边界**：按方案 §4.5 —— C# 为引擎主体，C++ 只进独立 native 热路径，
   TypeScript + three.js 负责运行时与工具，Vue 3 + TS + HTML/CSS 只做编辑器 UI，
   Go 可选，Python 仅限 Blender 生态与可选外部训练器，不引入 Java / Rust。

## 后果

- 方案 v0.1 由草案转为已批准，M10 编辑器工作台 v2 立即开工，之后按
  M10 → M11 → M12 → M13（必做）→ M14 → M15 顺序推进，每期只发可验证的一小步。
- 新增前端工程 `apps/editor-workbench/`（Vue 3 + TS + Vite），WPF 宿主从
  「编辑器全部逻辑」收缩为薄宿主 + 消息桥接；M3–M5 编辑器测试需迁移到新层并保持全绿。
- D23（AgX）与 D28（预算档位）会在 M11 改变既有渲染与预算基线，需按迁移流程
  重建基线并记录原因。
- D24 / D25 / D26 引入 C++ 构建产物（Jolt）、受管 Blender 下载与 3DGS 运行时依赖，
  需同步更新 NOTICE、catalog 与 CI。

## 备选方案

- **D22 路线 B（WPF XAML 增量改造）**：交付更快，但停靠 / 浮窗 / 皮肤受限，
  UI 技术长期两套并存，且无法落地 Vue / TS 工作台；已在方案中列为备选，未采纳。
- **拆分游戏引擎与物理引擎**：两套场景描述、两套资产与回归测试，与「尽量别拆」相悖；否决。
- **仅探测系统 Blender（D25 备选）**：无法保证 4.5 LTS 版本基线与项目隔离；否决。
- **物理选 Rapier（Rust）/ 引入 Java**：与 D30 语言边界冲突；否决。
