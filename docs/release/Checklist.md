# 发布检查清单（PRD 8.5）

> 适用：v0.5 起每次公开发布。证据链接/文件在发布 PR 中附上。

## 公开发布前

| 检查项 | 证据 | 状态 |
| --- | --- | --- |
| Apache-2.0 LICENSE | `LICENSE` | ✅ 已就位 |
| NOTICE / AUTHORS（ADR-019 四元组） | `NOTICE`、`AUTHORS` | ✅ 已就位 |
| SPDX 头与 package author 抽查 | `npm run validate:license`（79/79） | ✅ |
| README（快速开始 / 截图 / 已知限制 / 支持矩阵） | `README.md`、`docs/guide/quickstart.md` | ✅ |
| CONTRIBUTING 贡献指南 | `CONTRIBUTING.md` | ✅ |
| 可运行 demo | `examples/hello-cube`、`examples/interior-tour` | ✅ |
| 演示 GIF | — | ⏳ 可选，发布日补 |
| 发布说明（Breaking 与迁移） | `docs/release/Release-Notes-Template.md` | ✅ 模板 |
| 名称查重记录 | `docs/release/Name-Check.md` | ✅ 已记录 |
| 宣发清单 | PRD 8.5 | ⏳ 作者执行 |

## 发布前 3 天

| 检查项 | 证据 | 状态 |
| --- | --- | --- |
| 全量单测 | CI 全绿 | ✅ 每次 PR |
| 截图回归 | M9-A 7 组 diff 0% | ✅ |
| 预算报告与上一版对比 | `gloaming budget` 输出 | 待发布时生成 |
| Schema 迁移测试 | CI Schema migration | ✅ |
| 抽样 20 资产全量重建 | 发布记录 | ⏳ 发布时执行 |
| Blender golden | CI Blender golden | ✅ |

## 发布前 1 天

| 检查项 | 证据 | 状态 |
| --- | --- | --- |
| 版本号与 CHANGELOG | `0.5.0` / CHANGELOG | 待发布提交 |
| Demo 站验证 | Pages URL | ⏳ |
| 回滚 tag 已确认 | `v0.5.0` 前一个 tag | ⏳ |
| 产物 hash 存档 | `SHA256SUMS` | ✅ 脚本生成 |
| Blender LTS / recipes / 缓存键写入 manifest | `release-manifest.json` | ✅ 脚本生成 |

## 发布当天 / 后 24h

| 检查项 | 证据 |
| --- | --- |
| tag → CI 全绿 → 产物校验 → Pages 部署 | Release workflow |
| 桌面 + 手机 30 分钟冒烟 | 冒烟记录 |
| 首帧 P95 / 崩溃 / 资产失败率 | 观察记录 |

> 详细责任人与时间见 PRD 8.5；本文件只做勾选记录。