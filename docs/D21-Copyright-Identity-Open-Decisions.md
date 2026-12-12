# D21 版权署名与标识规范：拍板记录

| 项目 | 内容 |
| --- | --- |
| 状态 | **已拍板（2026-12-07）** |
| 日期 | 2026-12-07 |
| 上游 | [ADR-019](adr/ADR-019-Copyright-and-Identity-Conventions.md) / [决策清单 D21](GloamingLegend-Decisions-v0.2.md) / [PRD v0.4.1 修订段](GloamingLegend-PRD-v0.4.md) |
| 目的 | 保留决策过程与最终选择；执行规范以 ADR-019 和 D21 为准 |

## 0. 结论摘要

共 **5 组真正需要拍板** 的决策：

| 优先级 | ID | 决策 | 推荐 |
| --- | --- | --- | --- |
| P0 | O1 | D21 追加后文档版本如何表达 | A：文件名不动，正文升为 v0.4.1 / v0.2.1 |
| P0 | O2 | 公开身份信息与邮箱暴露范围 | A：允许但不强制出现在作者行；NOTICE / AUTHORS 完整四元组 |
| P0 | O3 | `karl001` / `moriaty1101()` 命名允许范围 | A：仅非契约、非导出场景；O3-B 采用 `karl[01]{1,10}` 二进制字符串 |
| P1 | O4 | SPDX 文件头的文件覆盖和格式 | A：明确 allowlist + v0.5 CI 100% 检查 |
| P1 | O5 | D21 文档交付方式与 2h 工时归属 | A：M1-D 合并后独立 docs PR，2h 从既有缓冲吸收 |

> 最终答复与规范化解释见第 7 节；此前章节保留为决策过程记录。

以下内容不影响确定性契约，已确认无需决策：

- 署名不进入 canonical JSON 字段或取值。
- 署名不进入 GLB 节点、材质、相机命名或 `gloamingLegend` extras。
- 署名不进入 runtime 公共导出、SceneModel 类型、CLI 命令/参数/诊断码。
- M1-A GLB SHA-256 基线保持 `7cf84d63…15a2`。

---

## O1. 文档版本与状态如何表达

### 背景

`GloamingLegend-PRD-v0.4.md` 文末已经记录：

```text
v0.4.1 | 2026-12-07 | 追加 D21
```

但文档头部仍写 `v0.4 / 2026-12-06 / 决策 20/20 / 待开工`；决策清单头部仍写 `v0.2 / 2026-12-06`，正文却已是 `21/21`。

### 选项

#### A（推荐）文件名不变，正文版本升级

- PRD 文件仍为 `GloamingLegend-PRD-v0.4.md`，正文版本写 `v0.4.1`，日期 `2026-12-07`，状态改为当前实施状态。
- 决策文件仍为 `GloamingLegend-Decisions-v0.2.md`，正文版本写 `v0.2.1`，日期注为“D1–D20 于 2026-12-06；D21 于 2026-12-07 追加”。
- 优点：不破坏已有链接；版本可追溯。
- 代价：文件名与正文补丁版本不完全一致，需要读者理解“文件名沿用大版本锚点”。

#### B 维持 v0.4 / v0.2 作为冻结快照

- 删除文末 `v0.4.1` 记录，把 D21 放到独立 `docs/decisions/D21-...` 文档。
- 优点：PRD v0.4 保持历史快照，不产生补丁版本。
- 代价：D21 不再进入 PRD 决策回填，审计链变长。

#### C 重命名文件为 v0.4.1 / v0.2.1

- 链接、README、ADR 引用全部更新。
- 优点：文件名严格一致。
- 代价：破坏已有链接和交付记录，不推荐。

### 需要你回答

```text
O1=A | B | C
```

---

## O2. 身份四元组的公开范围与邮箱策略

完整四元组：

```text
karlmoriaty / karlmoriaty@gmail.com / 3070687583@qq.com / https://github.com/karlmoriaty
```

### O2-A “允许出现”还是“强制出现”

#### A（推荐）允许出现在列表位置，强制完整只用于 NOTICE / AUTHORS

- 作者行可以只写 `karlmoriaty · <一个公开邮箱> · GitHub URL`。
- v0.5 公开发布包中的 `NOTICE` 与 `AUTHORS` 必须包含完整四元组。
- 好处：减少所有文档重复暴露两个邮箱，同时保留正式归属记录。

#### B 所有活动文档作者行必须完整四元组

- README、PRD、决策清单、Frontend Design 等作者行全部补全两个邮箱与 GitHub URL。
- 好处：署名最显眼。
- 代价：公开面邮箱暴露最多，历史文档噪音最大。

#### C 不在公开文档暴露邮箱

- 只保留姓名与 GitHub URL；邮箱仅私下留档。
- 好处：隐私最佳。
- 代价：与你“加强版权意识”的原始意图偏差最大。

### O2-B `package.json` 的 author 使用哪个主邮箱

npm 的 `author` 字段通常只容纳一个邮箱。即使 NOTICE 同时保留两个邮箱，包元数据仍需要指定主联系人。

```text
O2-B=Gmail | QQ
```

> 该选择决定 `.csproj` 的 `<Authors>` / `<Copyright>` 与 package 元数据。
> 已拍板主联系人为 QQ；最终规则见第 7 节。

### O2-C GitHub noreply 地址如何处理

ADR-019 曾出现一个未经证实的 noreply 猜测地址。作者选择删除，仓库中不再保留该地址；如需规避爬取，应在 GitHub Settings → Emails 获取真实地址后再单独提案。

#### A（已采纳）删除，直到提供真实 noreply 地址

- 文档只保留两个已知邮箱，不写猜测地址。
- 需要规避爬取时，再从 GitHub Settings → Emails 复制实际地址。

#### B 采用真实 noreply 地址

- 未来若作者提供实际地址，再做替换。

#### C 保留猜测值

- 未采纳；该值未经验证，且已从仓库删除。

- 不推荐：可能永久留下无效联系信息。

### O2-D 邮箱公开隐私是否接受

```text
O2-D=接受公开 | 仅公开一个邮箱 | 不公开邮箱
```

推荐：**接受公开，但只让完整双邮箱出现在 NOTICE / AUTHORS；README 与 CLI banner 使用姓名 + GitHub URL + 单个主邮箱。**

---

## O3. `karl001` / `moriaty1101()` 的命名范围

### 背景

你的原始意图是“部分函数或变量名可以使用 `karl001` / `karl101` / `karl1001` / `karl101011` / `moriaty1101()` 风格标识”。ADR-019 为了不污染契约，主动收窄成：

- 测试夹具 ID；
- `data-testid` 前缀；
- 包内私有常量；
- 非导出的测试/工具辅助函数；
- 每包 ≤ 2 处。

### O3-A 命名边界

#### A（推荐）维持 ADR-019 当前限制

- 仅限非契约、非导出符号和测试辅助。
- 这样不会破坏公共 API、可读性和确定性。
- 业务变量、公共函数、Schema 字段仍使用正常语义命名。

#### B 扩展到所有非导出内部函数/变量

- 业务内部变量可出现标识，但不得进入公共表面。
- 每包上限可提高到 4 处。
- 代价：代码审查需要额外识别“这是署名还是业务语义”。

#### C 允许公共函数与变量

- 不推荐：公共 API 命名不可预测，影响可读性和兼容性。

### O3-B 编号是固定白名单还是连续范围

当前 `ADR-019:47` 写作 `karl001–karl101011`，字面可理解为允许该范围内任意数字。

#### A（推荐）固定白名单

```text
karl001 / karl101 / karl1001 / karl101011
```

#### B 任意 `karl` + 数字

```text
karl001、karl002、karl999 等均允许
```

不推荐：不可枚举，后续无法审计。

### 需要你回答

```text
O3-A=A | B | C
O3-B=A | B
```

---

## O4. SPDX 文件头覆盖范围与格式

### 背景

ADR-019 要求：

- C# / TypeScript 主入口加短格式头；
- 每包 1–3 个核心文件；
- v0.5 抽查 SPDX 头覆盖率。

“核心文件”“覆盖率”尚未量化，容易在后续漂移。

### 选项

#### A（推荐）固定 allowlist，v0.5 达到 100%

首发清单：

```text
src/GloamingLegend.Cli/Program.cs
src/GloamingLegend.SceneModel/<主类型文件>
src/GloamingLegend.Gltf/GltfExporter.cs
packages/runtime/src/index.ts
apps/interior-viewer/src/App.tsx
README.md
```

格式约定：

- C# / TS：`// Copyright ...` + `// SPDX-License-Identifier: Apache-2.0`
- Markdown：顶部或页脚 HTML 注释 `<!-- Copyright ... -->`
- JSON / `package.json` / `.csproj`：不写注释，使用结构化 author / copyright 字段
- 新增核心模块必须同步 allowlist；CI 在 M9 检查 allowlist 100% 覆盖

#### B 所有源文件都加头

- 覆盖最完整，但会造成大量注释噪音，并增加后续文件改动负担。

#### C 只作为约定，不纳入 CI

- 成本最低，但容易漂移，v0.5 发布前无法给出可验证覆盖率。

### 需要你回答

```text
O4=A | B | C
```

---

## O5. D21 的交付方式与 2h 工时归属

### 背景

当前这些文档修改尚未提交，且位于 `m1-d-runtime` 分支、PR #4 尚未合并。直接提交会把版权规范扩大进 runtime PR。

ADR-019 写“一次性约 2h，并入 M1 收尾 / M9，不改变 2460h 总账”，但没有说明是吸收既有预算还是新增工时。

### 选项

#### A（推荐）M1-D 合并后独立 docs PR

- 从最新 `main` 建立 `docs/copyright-identity` 分支。
- 只提交 D21、ADR-019、版本修补、若你选择的 author 修补。
- 2h 从 M1 既有 20% 缓冲 / M9 文档预算中吸收，2460h 总量不变。
- 优点：不污染 M1-D；决策链独立、可审查。

#### B 并入 M1-D PR

- 当前未提交文档直接提交到 `m1-d-runtime`。
- 优点：一次完成。
- 代价：违反“一个 PR 一个切片”的既定交付规则。

#### C 独立 docs PR，并新增 2h 到总账

- 总工时变为 2462h，所有排期表需重算。
- 不建议，除非你明确认为版权工作是新增范围。

### 需要你回答

```text
O5=A | B | C
```

---

## O6. 我可以在你拍板后直接处理的机械问题

以下**不需要你逐项拍板**，确认 O1–O5 后我会一并修正：

1. PRD 头部 `v0.4 / 2026-12-06 / 20/20 / 待开工` 改为与 O1 一致的版本、日期、状态。
2. PRD 10.3 前言拆成“D1–D20 于 2026-12-06；D21 于 2026-12-07 追加”。
3. 决策清单头部版本、日期、实施状态同步。
4. ADR-019 增加“规范文本自身是规则定义，不受仅出现位置限制”的例外句。
5. 删除或替换未证实的 GitHub noreply 地址。
6. 不修改 StarRaft 历史文档中正确的 20/20 记录。
7. 不修改 canonical JSON、GLB、runtime 公共 API、CLI 诊断码。
8. 任何署名变化后重跑确定性检查：GLB hash 必须仍为 `7cf84d63…15a2`。

---

## 7. 最终拍板结果（2026-12-07）

```text
O1=A
O2-A=A
O2-B=QQ
O2-C=A
O2-D=接受公开
O3-A=A
O3-B=自定义 karl 二进制字符串语法
O4=A
O5=A
```

### O3-B 正式语法

```text
^karl[01]{1,10}$
```

- 这是 1–10 位二进制字符组成的字符串，不是十进制编号，也不做整数归一。
- 前导零有意义：`karl0`、`karl00`、`karl000` 是三个不同标识。
- 上限对应 `1111111111`；1–10 位二进制单词总数为 `2^1 + … + 2^10 = 2046`。
- 有效：`karl0`、`karl1`、`karl00`、`karl01`、`karl10`、`karl11`、`karl001`、`karl101011`、`karl1111111111`。
- 无效：`karl`、`karl2`、`karl12`、`karl11111111111`。
- `moriaty1101()` 保留为固定的非导出测试/工具辅助函数名。
- 测试夹具或 `data-testid` 可在合规前缀后追加 kebab 描述，例如 `karl001-interior-fixture`；函数/变量标识本身必须完整匹配正则。
- 仍受 O3-A=A 约束：每包 ≤ 2 处，只用于非契约、非导出场景。

### 其他结果

- O2：完整四元组只强制进入 `NOTICE` / `AUTHORS`；当前活动作者行与 CLI banner 使用 `karlmoriaty · 3070687583@qq.com · https://github.com/karlmoriaty`；Gmail 不进入日常文档。删除未经证实的 GitHub noreply 地址。
- O4：采用 40 文件 allowlist（M2-A 加入 scene-types 入口，M2-B 加入 Desktop 控制器/选项，M3 加入 Editor 核心 9 文件，M4-A/M4-B 加入 Designer 4 文件，M4-C 加入 Safety 4 文件与 SafetyCli，M5-A 加入 NativePreview 5 文件与 smoke Program，M5-B 加入 NativeViewportHost，M5-C 加入 DriftAnalyzer，M6-A 加入 AssetLibrary/AssetsCli/AssetBrowserWindow），C#/TS 使用 SPDX 两行头，Markdown 使用 HTML 注释；v0.5 CI 验证 allowlist 100% 覆盖。
- O5：M1-D 已合并；本文档在独立 `docs/copyright-identity` PR 交付。2h 从既有 M1/M9 缓冲吸收，总工时仍为 2460h。

## 8. 后续执行

1. 本轮修订 PRD、决策清单、README、ADR-019 和本文档。
2. 给 O4 allowlist 文件加入版权头。
3. 主包 `package.json` 写入 QQ 主联系人，公共 C# 包继承 `<Authors>` / `<Copyright>`。
4. `gloaming --version` / `--help` 输出短署名。
5. 合并前重跑 .NET、npm、AOT、Schema/GLB hash 与文档链接检查。