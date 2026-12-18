# ADR-049：文档与示例结构

- 状态：已接受
- 日期：2026-12-18
- 对应功能：F24（M9-E）
- 契约：[M9-E 文档与示例契约](../milestones/M9-E-Docs-Contract-v0.1.md)

## 背景

仓库已有 PRD、ADR 与里程碑契约，但没有面向新用户/贡献者的入口：
缺少快速开始、API、FAQ、迁移与配方指南，也没有可独立运行的示例目录；
F24 要求「未来的你 / 贡献者 30 分钟跑通示例」。

## 决策

1. **文档结构**：`docs/README.md` 作为索引；`docs/guide/` 下五份文档：
   `quickstart.md`、`api.md`、`faq.md`、`migration.md`、`recipes.md`。
2. **示例**：`examples/hello-cube`（最小合法 JSON + 期望 SHA）与
   `examples/interior-tour`（复用 `samples/InteriorScene`，不复制大文件）。
3. **校验**：`tools/check-docs.mjs` 扫描 docs/examples/README 的 Markdown
   内部链接与代码块命令路径；`npm run validate:docs` 失败即阻断。
4. **CI**：新增 `Docs examples` 步骤：validate:docs + hello-cube validate/build +
   GLB validator + SHA-256 与 `expected.sha256` 比对。
5. **语言与命令**：简体中文为主；命令以 PowerShell 为主并说明 bash 等价；
   不复制 PRD/ADR 大段内容，只链接。
6. **不做**：文档站框架、typedoc、演示 GIF、英文全量翻译、视频教程。

## 后果

- 新增 6 份指南/索引、2 个示例目录、1 个校验脚本、1 个 CI 步骤；
  SPDX 扩到 **79** 文件。
- `hello-cube` 构建产物 SHA-256 `c0b571c4…8d6f` 固定为示例基线。
- 文档校验覆盖 120 个 Markdown 文件、290 个链接、60 个命令路径。
- 快速开始按步骤约 8–10 分钟（不含首次依赖下载），满足 30 分钟目标。
- 文档站、英文版与演示 GIF 留到 M9-F 发布包或后续。

## 备选方案

- **VitePress/Docusaurus**：新增 Node 依赖与构建链，72h 内收益低；Markdown 已可被 GitHub 渲染。
- **每个示例复制完整场景**：增加仓库体积与同步成本；interior-tour 直接引用 samples。
- **只写 PRD/ADR 链接**：不能完成「30 分钟跑通」的验收，否决。