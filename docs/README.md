# GloamingLegend 文档

面向 three.js 的 C# 场景工具链文档入口。

## 新手

- [快速开始](guide/quickstart.md)：30 分钟从零跑通 hello-cube 与 interior-tour。
- [示例：hello-cube](../examples/hello-cube/README.md)：最小合法场景与构建命令。
- [示例：interior-tour](../examples/interior-tour/README.md)：完整室内场景与运行方式。

## 规划

- [引擎改造方案 v0.1（草案）](GloamingLegend-Overhaul-Plan-v0.1.md)：写实质感、UE / Unity 式编辑器、Blender / BlenderNeRF 集成、物理一体与 Merry Christmas 验收基准。
- [PRD v0.4.1](GloamingLegend-PRD-v0.4.md)：M1–M9 的需求与决策基线。
- [Decisions v0.2](GloamingLegend-Decisions-v0.2.md)：D1–D21 决策记录。

## 参考

- [API 参考](guide/api.md)：runtime、CLI、Scene Schema 与 MCP 工具。
- [MCP 服务](mcp.md)：AI 助手接入、工具参数与安全边界。
- [Scene Schema](../schemas/scene.schema.json)：JSON Schema 2020-12 源文件。

## 迁移与运维

- [迁移指南](guide/migration.md)：Schema v0→v1、CLI 退出码与 MCP 协议版本。
- [FAQ](guide/faq.md)：安装、WebGPU/WebGL2、Blender、端口与错误码。

## 贡献者

- [配方编写指南](guide/recipes.md)：Blender 5 类配方、golden 与缓存要求。
- [ADR 索引](adr/)：架构决策记录（按编号）。
- [里程碑文档](milestones/)：各切片契约与验收报告。

## 版本

- 文档对应 `gloaming 0.5.0`、Scene Schema `v1`、MCP 协议 `2025-06-18`。
- 平台：Windows 11 主支持；Windows 10 22H2 best-effort。