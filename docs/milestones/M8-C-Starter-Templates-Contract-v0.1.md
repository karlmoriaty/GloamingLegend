# M8-C Starter 模板库契约 v0.1（待确认）

> 状态：**待作者确认**
> 上游：PRD F23、M8-B2
> 分支：`m8-c-starter-templates`
> 估算：≈72h（F23 60h + 20% 缓冲）

## 0. M8 切片进度

| 切片 | 内容 | 状态 |
| --- | --- | --- |
| M8-A | 3 套光照/环境预设 | **已完成**（PR #28） |
| M8-B1 | 动画数据/导出/runtime/applyLighting | **已完成**（PR #29） |
| M8-B2 | Desktop 时间轴/剪辑/P50 | **已完成**（PR #30，`f1d5ca4`） |
| **M8-C** | 3 套 Starter 模板（构图/布光起点） | 本契约 |

## 1. 目标

提供 3 套可直接构建的构图/布光起点（Gallery / Product / Street），支持 CLI 与 Desktop 从模板新建场景；生成 `.scene.json` 后可 validate/build，从新建到预览 **<1 分钟**。

## 2. 范围

**做**：3 个 `templates/<id>.scene.json` + `templates/index.json`；CLI `template list|new`；Desktop 左面板“模板”入口（选择→保存→以新场景启动新实例）；3 套模板截图；测试。

**不做**：模板编辑器、在线模板库、参数化占位符/变量替换、素材打包、模板版本迁移。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M8C-01 | 切片边界 | 3 套模板 + CLI/Desktop 新建入口；不做模板编辑与在线库 |
| M8C-02 | 模板格式 | `templates/<id>.scene.json`（schema 1）+ `templates/index.json`（id/name/description/tags） |
| M8C-03 | 模板集合 | `gallery`（室内画廊：房间+展台+窗光）、`product`（展台+三点布光）、`street`（夜间街角：地面+建筑体块+暖光/冷环境） |
| M8C-04 | CLI | `gloaming template list [--json]`、`gloaming template new <id> --output <path> [--force]`；目标存在且无 `--force` → 拒绝 |
| M8C-05 | Desktop | 左面板“模板”按钮：选择模板 → 保存路径 → 复制并启动新 Desktop 实例打开新场景；覆盖需确认 |
| M8C-06 | 验收 | 3 套模板 validate/build 通过；CLI `new`→`build` <60s；Desktop 入口生成后可打开；3 套固定相机截图归档（`artifacts/m8-c`） |
| M8C-07 | 测试 | 模板 JSON validate/build 单测、CLI 测试、Desktop 构建、模板截图 |
| M8C-08 | 依赖/文件 | 新增 CLI/Desktop 文件与模板；SPDX +2~4；无新依赖 |
| M8C-09 | 停止条件 | 模板构建失败、new→build >60s、覆盖未拦截、截图黑屏/缺失 → 停止 |
| M8C-10 | 后续 | 模板参数化、缩略图、在线模板库留 M9/后续 |

## 4. 数据流

```text
templates/<id>.scene.json ← template new → 目标 .scene.json
  → gloaming build → GLB → Desktop 新实例预览
Desktop 模板按钮 → 选择模板/目标 → 复制 → 启动新实例
```

## 5. 需要回答

```text
M8C-01=A … M8C-10=A
```

回复“全部确认”或指出要改的 ID。

## 6. 与既有实现衔接

- 模板使用已有 scene schema 1 与 M8-A 光照预设参数；可直接被 `validate/build/watch` 消费。
- Desktop 通过新进程打开目标场景（`--scene <path>`），避免当前实例动态换场景的重构。
- 截图复用 `tools/asset-visual-check.mjs`；3 套模板需自带相机与灯光。
- 模板 JSON 不进入 SPDX 头校验（数据文件）。