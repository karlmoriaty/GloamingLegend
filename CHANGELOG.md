# Changelog

本项目的重要变更记录于此。契约变更同时需要 ADR。

## [Unreleased]

### Added

- 建立 M1-A 场景管线实现契约，初始 `schemaVersion = 1`。
- 新增 ADR-015，固定 SceneModel、canonical JSON、extras、CLI 和 roundtrip 边界。
- 实现 SceneModel POCO、声明式 Builder 与严格语义校验（GL1xxx 稳定诊断码、RFC 6901 path、确定性排序）。
- 实现 canonical JSON：UTF-8 无 BOM、LF、两空格缩进、默认值省略、集合排序、`-0` 归一、严格读取（未知/重复字段、注释、尾逗号、错误大小写、深度 64）与字节级 roundtrip；序列化使用 System.Text.Json source generation。
- 实现 SharpGLTF GLB 导出：box/plane/sphere 确定性索引网格、常量 PBR、`KHR_lights_punctual`、perspective/orthographic 相机、场景与节点 namespaced extras；`external` 几何导出返回 `GL2101`。
- 新增 `gloaming` CLI（`validate` / `build`），语义退出码 0/1/2、JSON 诊断输出、同目录临时文件 + 原子替换、同路径拒绝。
- 新增 InteriorScene 样例（C# Builder + canonical `interior.scene.json`，覆盖五类节点、三种内置几何、三类灯光与两种相机）。
- 新增 `schemas/scene.schema.json`（JSON Schema 2020-12）及 POCO↔Schema 防漂移契约测试。
- 新增 287 个 xUnit 测试（Release 执行），SceneModel 行覆盖率 98.11%、分支覆盖率 97.59%（排除 source-gen 生成代码）。
- 新增 Windows CI：locked-mode 还原、Release 测试（TRX + 分支覆盖率）、跨进程确定性 SHA-256 对比、Khronos validator、win-x64 Native AOT 发布与真实执行。
- 新增 `tools/validate-scene.mjs`（Ajv 2020）与 `tools/validate-glb.mjs`（gltf-validator），Node 24 锁定依赖；样例 Schema 与 GLB 均为 0 error / 0 warning，托管与 AOT 构建 GLB 字节一致。
- 新增 M1-A 验收报告，记录交付证据、实现期修复与已知风险。

### BREAKING

- 首个契约版本，无旧版本迁移负担；后续不兼容修改必须递增 Schema 版本。