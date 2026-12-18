# 贡献指南

感谢关注 GloamingLegend。本项目由个人维护，**自用优先、无 SLA**；
维护窗口与响应时间不承诺，请理解。

## 环境

| 依赖 | 版本 |
| --- | --- |
| Windows | 11 主支持；10 22H2 best-effort |
| .NET SDK | 10.0.404（`global.json` 精确锁定，勿改 `rollForward`） |
| Node.js | 24.x |
| Blender | 4.5 LTS（仅配方/资产相关改动需要） |

## 构建与测试

```powershell
npm ci
dotnet build -c Release
npm run test:runtime
dotnet test GloamingLegend.slnx -c Release
npm run test:mcp
npm run test:e2e -- tests/e2e/viewport.spec.ts
npm run validate:docs
npm run validate:license
```

提交前至少运行与改动相关的门禁；CI 会跑全量（含 Blender golden、Desktop smoke、AOT）。

## 提交与 PR

1. 从最新 `main` 切独立分支；一次 PR 只做一个主题。
2. 提交信息使用 `feat:` / `fix:` / `docs:` / `test:` / `chore:` 前缀，说明“为什么”。
3. PR 描述附：变更、验证命令与结果、已知边界；涉及契约/阈值时先开 issue 或 ADR。
4. 新增核心源文件必须加 SPDX 头：
   `// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>` 与
   `// SPDX-License-Identifier: Apache-2.0`，并更新 `tools/license-header.manifest.json`。
5. 不提交生成物（`artifacts/`、`bin/`、`obj/`、`dist/`、`cache/`）与本地状态（`.gloaming/`）。

## AI 生成物

AI 写入场景必须经过 `gloaming edit` / MCP 的护栏：快照、hash 校验、重建一致性、审计日志。
不接受绕过护栏的直接写盘脚本。

## 行为

- 尊重不同经验水平的贡献者；针对代码，不针对人。
- 不提交他人的私有资产；外部模型需有明确许可。
- 安全问题不要公开 issue，先私下联系维护者（见 NOTICE 的联系方式）。

## 许可

提交即表示你同意以 Apache-2.0 许可贡献代码；见 `LICENSE` 与 `NOTICE`。