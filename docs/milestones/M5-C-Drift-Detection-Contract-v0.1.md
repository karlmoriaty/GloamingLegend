# M5-C 双后端漂移检测契约 v0.1（已确认）

> 状态：**作者已确认（M5C-01～M5C-10 = A，2026-12-12）**
> 上游：PRD F13、ADR-3、R8、M5-A/M5-B
> 分支：`m5-c-drift-detection`
> 估算：≈36h（F13 30h + 20% 缓冲）

## 1. 目标

固定相机下分别捕获 WebView2（保真）与 Silk.NET（草稿）截图，计算像素差；平均 RGB 差 >5% 时显示琥珀告警并生成 JSON/PNG 报告。WebView2 始终是 ground truth，报告只用于发现双后端偏差。

## 2. 范围

**做**：`?drift=1` 固定相机/隐藏 HTML 视口 UI、WebView2 `CapturePreviewAsync`、原生截图、PNG 解码、差异统计、`artifacts/m5/drift-report.json` + PNG、Desktop 命令与告警、`--drift-smoke` 本地验收。

**不做**：像素级对齐修复；自动修复漂移；CI GPU 截图（runner 无保证）；M5 之外资产/作业。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M5C-01 | 入口 | Desktop 命令面板“双后端漂移检测” + `--drift-smoke`（本地/GPU 基准机）；CI 只编译+单测 |
| M5C-02 | 固定相机 | viewer `?drift=1` 关闭 OrbitControls 并隐藏 HTML HUD/telemetry；原生使用同一 GLB `camera-main`；捕获期间不改变相机/窗口尺寸 |
| M5C-03 | 捕获 | WebView2 `CapturePreviewAsync(Png)`；原生 renderer 输出 PNG；同纵横比 DPI 尺寸差把 faithful 降采样到 native 尺寸，纵横比差 >0.02 直接失败并写报告 |
| M5C-04 | 差异算法 | 逐像素 RGB 平均绝对差 /255 *100 = `meanDiffPercent`；同时记录 `changedPixelRatio`（通道差>5.1 的像素比例）；**>5% 告警** |
| M5C-05 | 报告 | `artifacts/m5/drift-report.json`：时间、scene、camera、viewport、backend、meanDiffPercent、changedPixelRatio、threshold=5、warning、两张 PNG 路径；PNG 为 `drift-faithful.png`/`drift-native.png` |
| M5C-06 | UI | 结果 >5% 时显示视口上方琥珀横幅“双后端漂移 >5%”并链接报告；不自动弹窗；≤5% 状态栏显示“漂移 X% ≤5%” |
| M5C-07 | 失败/回退 | 原生不可用、尺寸不一致、捕获失败 → 报告 `skipped/failed + reason`，不得伪告警；WebView2 保持可用 |
| M5C-08 | 验收 | 合成相同图 diff 0%；合成 >5% 图告警；本地 `--drift-smoke` 产出报告与两张 PNG；PNG 解码正确、尺寸一致 |
| M5C-09 | 文件/工时 | 新增 DriftAnalyzer/截图桥等 2~3 文件进 SPDX allowlist（预计 38~39）；≈36h |
| M5C-10 | 停止条件 | 差异非对称、尺寸不一致被忽略、>5% 未告警、报告/PNG 缺失 → 停止 |

## 4. 数据流

```text
?drift=1 → WebView2 固定相机截图 ─┐
GLB camera-main → Native 固定相机截图 ─┤→ DriftAnalyzer → JSON + PNG
                                        └→ >5% 横幅 / report
```

## 5. 需要回答

```text
M5C-01=A … M5C-10=A
```

回复“全部确认”或指出要改的 ID。