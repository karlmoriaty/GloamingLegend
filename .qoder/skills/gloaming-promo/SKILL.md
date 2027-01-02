---
name: gloaming-promo
description: 采集 GloamingLegend 查看器里的游戏/物理场景素材（PNG 帧序列、Physics PIE 确定性步进、WebM 运镜片段），并交给 video-shotcraft 制作宣传片、预告或可预览的演示成片。Use when recording or editing GloamingLegend game/physics scenes into a promo, trailer, or preview, or when the user asks to use video-shotcraft on this project.
---

# gloaming-promo：GloamingLegend 场景宣传片与预览

本 skill 是 [video-shotcraft](../video-shotcraft/SKILL.md) 的项目级桥接：上游负责镜头语言、Remotion 工程、模板/镜头卡、声音与工作台；本 skill 负责把 GloamingLegend 的真实查看器画面稳定采集出来，并说明如何送入上游。

## 1. 快速判断

- 用户要**完整宣传片/预告** → 先读 `.qoder/skills/video-shotcraft/SKILL.md`，按其中三种模式选择；再按本文件第 2、3 节采集素材。
- 用户只要**好预览/演示片段** → 用第 2 节录制 `--webm`（可选同时出 PNG 帧序列）；直接用 `clip.webm` 预览，或接入 `video-shotcraft` 的 Remotion 工程/工作台加字幕、字卡与转场。
- 用户只给**单镜头/动效** → 读 `video-shotcraft` 对应镜头卡 + `demos/` 源码，用 `ClipCard`（`assets/lib/ClipCard.tsx`）或 `<Img>` 序列包装本项目的 `clip.webm` / `frames/*.png`。
- 用户指定 Ink Press 模板 → 走 `.qoder/skills/video-shotcraft/template/TEMPLATE.md`；游戏/3D 场景以真实录制素材替代模板里的网页截图，不要保留模板原有截图与音频作为成片内容。

## 2. 采集 GloamingLegend 素材

前置：`apps/interior-viewer/dist` 已构建（如缺失或改动查看器后先跑 `npm run build`）。

统一入口：

```bash
npm run promo:footage -- [options]
```

等价于 `node tools/capture-promo-footage.mjs [options]`。脚本会自动启动 `apps/interior-viewer` 的 preview、用 Playwright + SwiftShader 打开查看器并保存结果。

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--out <dir>` | `artifacts/promo-footage` | 输出目录；已有 `frames/` 或 `clip.webm` 时拒绝覆盖 |
| `--demo interior\|christmas` | `interior` | `christmas` 打开 `?demo=christmas`（Merry Christmas 物理演示场景） |
| `--physics` | 关 | 追加 `?physics=1`，运行场景声明的物理播放（实时） |
| `--pie` | 关 | 点击 `pie-toggle` 启动 Physics PIE；帧序列捕获按每帧 6 固定步推进，`sequence.json` 写入 `physics` 时间线 |
| `--aspect auto\|16:9\|9:16\|2.39:1` | `16:9` | 画幅；宣传片通常 `16:9`，短视频用 `9:16` |
| `--resolution native\|720p\|1080p\|1440p` | `native` | 按长边缩放，输出偶数尺寸（16:9 + `1080p` = 1920×1080） |
| `--frames 2..24` | `12` | 相机时间线均匀采样的 PNG 帧数 |
| `--move <preset>` | 当前时间线 | `orbit-cw` / `orbit-ccw` / `dolly-in` / `crane-up` / 仅 christmas 的 `christmas-16x9` / `christmas-9x16` |
| `--webm` | 关 | 录制完整时间线为 VP9/VP8 WebM（6s 预设或 10s Christmas 运镜） |
| `--port <port>` | `4173` | 预览端口；被占用时换端口 |
| `--headed` | 关 | 显示浏览器窗口（真实 GPU 下录制更流畅，适合最终预览/成片素材） |

常用组合（在仓库根目录执行）：

```bash
# 默认室内场景：16:9 1920×1080，16 帧 + 6s WebM 运镜
npm run promo:footage -- --out artifacts/promo/interior --frames 16 --resolution 1080p --webm

# Merry Christmas 物理演示：16:9 圣诞导演运镜
npm run promo:footage -- --demo christmas --out artifacts/promo/xmas-16x9 --aspect 16:9 --resolution 1080p --frames 16 --move christmas-16x9 --webm

# 竖屏 9:16 短视频素材
npm run promo:footage -- --demo christmas --out artifacts/promo/xmas-9x16 --aspect 9:16 --resolution 1080p --frames 16 --move christmas-9x16 --webm

# 物理 PIE 确定性序列（每帧推进 6 个固定步并记录 physics 清单）+ 实机 WebM
npm run promo:footage -- --out artifacts/promo/physics --pie --frames 24 --resolution 1080p --move dolly-in --webm

# 带场景物理元数据（?physics=1）的实时播放录制
npm run promo:footage -- --out artifacts/promo/scene-physics --physics --move orbit-cw --resolution 1080p --webm
```

产物：

- `frames/frame_000.png …`：按相机时间线均匀采样的 PNG（`2..24` 帧，分辨率与画幅由参数决定）
- `sequence.json`：`frames` / `fps` / `width` / `height` / `aspect`，并按场景附带 `cameraTimeline`（时间、位置、目标、FOV）、选中动画片段的 `animation.frames`、Physics PIE 的 `physics.frames`（step 与 elapsedSeconds）
- `sequence.zip`：查看器原始 ZIP，便于复用/归档
- `clip.webm`（`--webm`）：相机时间线实时录制的视频片段
- `capture.json`：本次参数、帧信息、WebM 字节数、控制台错误列表

注意：

- 帧序列上限 24 帧，是给风格帧/分镜/定格动画用的；连续画面用 `--webm`。需要高帧率确定性成片时，优先在真实 GPU 上 `--headed` 录制，或在 Remotion 里用 `frames/*.png` 做受限帧率动画。
- headless SwiftShader 软件渲染较慢；`clip.webm` 的时长由时间线决定，但快动作可能丢帧。做最终宣传片素材时用 `--headed` 或手动在真实浏览器中录制。
- `--physics` 与 `--pie` 是两条不同路径：`--physics` 是 `?physics=1` 实时场景物理播放；`--pie` 是点击 PIE 按钮的确定性步进（`sequence.json` 含 `physics`），二者不要混用来表达同一段物理。
- 查看器其余交互可直接用 Playwright 驱动：`data-testid` 包括 `capture-frame`、`sequence-capture`、`sequence-frames`、`sequence-resolution`、`timeline-preset`、`timeline-toggle`、`timeline-seek`、`timeline-duration-input`、`timeline-record`、`director-move-16x9`、`director-move-9x16`、`pie-toggle`、`pie-pause`、`pie-step`、`aspect-16:9`、`aspect-9:16`；运行时 `window.__gloamingExperience.captureFrame({width,height})` 可返回 PNG data URL（宽高为 16..4096 整数）。

## 3. 接入 video-shotcraft 做片

上游资产位于 `.qoder/skills/video-shotcraft/`（含 `SKILL.md`、`references/`、`template/`、`demos/`、`assets/`、`workbench/` 等）。当前安装版本：`Vincentwei1021/video-shotcraft@7c8f06b6720833a48809f2201d8085b78fa4a486`（Apache-2.0）；更新时整目录替换，不混入本地改动。

1. **先选模式**：按上游 `SKILL.md` 判断模板 / 自主自由创作 / 共同创作；再按其 `references/pipeline.md` 或 `template/TEMPLATE.md` 推进。游戏/物理场景的真实素材就是上游所说的“产品真实截图/录屏”。
2. **建独立成片工程**：不要把成片工程写进 `.qoder/skills/video-shotcraft/`；另建目录（例如 `artifacts/promo-project/`，已被 `.gitignore` 忽略），复制 `template/package.json` 依赖（`remotion`、`@remotion/cli`、`react`、`react-dom`）并 `npm install`。
3. **接素材**：
   - 视频：把 `clip.webm` 复制到工程 `public/clips/`，复制上游 `assets/lib/ClipCard.tsx` 到工程，使用 `ClipCard`（传 `src`、`size`、`caption`、`durationInFrames`；如需循环再传 `loopDurationInFrames`）。也可直接用 Remotion `<OffthreadVideo src={staticFile("clips/xxx.webm")} />`。
   - 帧序列：复制 `frames/*.png` 到 `public/frames/`，用 `<Img src={staticFile(`frames/frame_${String(i).padStart(3, "0")}.png`)} />` 配合 `useCurrentFrame()` 做定格/手绘感运镜，或作为 spotlight 卡片/分屏卡片的画面源。
   - 物理/相机时间线：读 `sequence.json` 的 `cameraTimeline.frames`、`physics.frames`、`animation.frames` 来对齐字幕时间码、步骤数字或速度曲线，不要凭感觉编时间。
4. **选镜头与声音**：从上游 `references/shots/` 选卡并读对应 `demos/<类别>/<卡名>/` 源码；需要加音乐/音效时按 `references/sound-design.md`、`references/sfx-sourcing.md` 执行。GloamingLegend 的品牌/画面色板以其场景渲染与现有 UI 为准，不照搬模板的纸墨皮肤。
5. **预览与验收**：
   - 快速预览：直接播放 `clip.webm`；或 `npx remotion studio src/index.ts` 交互预览 Remotion 工程。
   - 静帧检查：`npx remotion still src/index.ts <CompositionId> out/qa/f150.png --frame=150`（每镜头至少入场中/动作峰值/落定三帧）。
   - 成片渲染：`npx remotion render src/index.ts <CompositionId> out/promo.mp4`。
   - 动效工作台：工程含 `src/workbench.ts` 时运行 `node .qoder/skills/video-shotcraft/workbench/scripts/open.mjs <成片工程目录>`（首次会自动 `npm install` 工作台依赖，端口 5198）。
   - 首次 Remotion 渲染会下载无头 Chrome，需要网络；本机未预装系统 `ffmpeg`/`ffprobe`，上游的抽帧/音频回测脚本如依赖它们，请先安装 ffmpeg，或在当前阶段改用查看器帧序列与 Remotion 静帧做验收并如实说明。

## 4. 边界与约束

- 采集输出统一放 `artifacts/`（已被忽略），不要把成片工程、下载依赖或临时素材提交进仓库。
- 不要修改 `.qoder/skills/video-shotcraft/` 里的上游代码来适配 GloamingLegend；需要适配时写在成片工程或本桥接 skill/脚本中。
- 本仓库有未跟踪的 `samples/KyotoLane/`，提交时只按文件名精确 stage，绝不纳入它。
- 上游模板/示例里的产品截图、品牌与音频仅作参考与回归，最终片需换成 GloamingLegend 自己的录制素材，并遵守上游许可（Apache-2.0）与音频署名要求。
