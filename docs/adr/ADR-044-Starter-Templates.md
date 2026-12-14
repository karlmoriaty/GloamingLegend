# ADR-044：Starter 模板库

- 状态：已接受
- 日期：2026-12-14
- 对应功能：F23（M8-C）
- 契约：[M8-C Starter 模板契约](../milestones/M8-C-Starter-Templates-Contract-v0.1.md)

## 背景

M8 已有光照预设、动画与时间轴，但新建场景仍从空白/手写 JSON 开始。F23 要求 3 套构图/布光起点，从模板新建到预览 <1 分钟。M8-C 提供模板数据、CLI 与 Desktop 入口。

## 决策

1. **模板格式**：`templates/<id>.scene.json` + `templates/index.json`（id/name/description/tags）；模板直接使用 schema 1，可被 `validate/build/watch` 消费。
2. **模板集合**：`gallery`（室内画廊+窗光）、`product`（展台+三点布光）、`street`（夜间街角+路灯/月光）。
3. **CLI**：`template list [--json]`、`template new <id> --output <path> [--force]`；目标存在且无 `--force` 返回 1 并输出 `REFUSED`。
4. **Desktop**：左面板“模板”按钮 → 选择模板 → 保存目标 → 覆盖确认 → 复制并启动新 Desktop 实例打开目标场景（不重构当前实例的文档生命周期）。
5. **toneMapping 修正**：`ToneMappingKind.ACESFilmic` 重命名为 `Aces`，序列化为 `aces`，与 scene schema 的 `linear/aces/reinhard` 对齐；Gltf extras 仍写 `aces`。
6. **验收**：3 套模板 build、3 套固定相机截图、CLI `new`→`build` 计时；Desktop 入口构建通过。

## 后果

- 新增 `templates/`（4 个 JSON）、`TemplateCli`、`MainWindow.Template.cs`；SPDX 扩到 **63** 文件。
- 实测：gallery 33,940 bytes / product 60,432 / street 8,512；截图 luma 112.483 / 67.185 / 36.096，自 diff 0%；`template new`+`build` 本机 **1s**（<60s）。
- CLI 39/39、Desktop 0/0、SPDX 63/63。
- 模板不含缩略图；Desktop 入口为手工交互，未纳入自动 smoke。
- 模板参数化、在线模板库留 M9/后续。

## 备选方案

- C# 模板类：需要编译与代码生成，JSON 模板更直接，放弃。
- Desktop 当前实例内切换场景：需要重构文档生命周期与 watcher，新实例更稳，放弃。
- 覆盖目标不询问：破坏用户数据，放弃。