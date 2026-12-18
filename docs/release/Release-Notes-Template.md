# Release Notes 模板

> 复制到 GitHub Release / CHANGELOG 顶部，按实际发布填写。

## GloamingLegend v0.5.0

- 日期：YYYY-MM-DD
- Git tag / commit：`v0.5.0` / `<sha>`
- 发布包：`gloaming-0.5.0-win-x64.zip`（SHA-256 见 `SHA256SUMS`）

## 新增

- M9-A～F：视觉回归、场景 Lint、Schema 迁移、MCP、视口增强、文档与示例、发布包。
- （逐条列出用户可见功能）

## 修复

- （逐条列出）

## Breaking changes / 迁移

- Scene Schema v0 → v1：读取自动迁移；写回用 `gloaming migrate`（见 `docs/guide/migration.md`）。
- MCP 协议：`2025-06-18`，兼容 `2025-03-26` / `2024-11-05`。
- （其他）

## 已知限制

- Windows 11 主支持；Windows 10 22H2 best-effort（验证记录见 `Win10-Verification.md`）。
- WebGPU 性能数据待真实 GPU 基准机记录。
- 文档站/英文版未包含在本版本。

## 校验

```powershell
Get-FileHash gloaming-0.5.0-win-x64.zip -Algorithm SHA256
# 与发布页 SHA256SUMS 对照
```