# M14 导演/摄影模式阶段记录 v0.1（观看器与工作台）

> 状态：**部分完成** —— 观看器已具备画幅取景（Auto/16:9/9:16/2.39:1）、动画片段走带、PNG 单帧抓取与 6 帧 PNG ZIP 序列导出，工作台视口标签栏可同步画幅；相机时间线、物理 PIE、视频编码录制与 M15 成品运镜未实现。

## 1. 已交付

| 切片 | 交付 | 验证 |
| --- | --- | --- |
| 画幅取景（观看器） | Director 区 Auto / 16:9 / 9:16 / 2.39:1 按钮；通过容器查询单位约束 `.viewport` 到目标比例，运行时 `ResizeObserver` 自动重设画布尺寸；`data-aspect` 暴露在 `[data-testid=viewport-shell]` | viewer E2E 断言 9:16 实际比例（误差 < 0.05）、`data-aspect` 状态与 Auto 恢复宽屏比例 |
| 动画片段走带 | `AnimationController.listClips()`、`duration`、`isPaused`；片段下拉（加载后暂停在首帧）、播放/暂停、停止、时间滑杆、120ms 进度轮询；无片段时显示 `NO ANIMATION CLIPS` | 运行时单测 74/74（含 listClips/duration/isPaused 用例）；viewer E2E 断言空态 |
| 单帧抓取 | `Experience.captureFrame()` 同步渲染并返回 PNG data URL；观看器 `CAPTURE PNG` 下载 `gloaming-<ts>.png` 并显示估算 KB | viewer E2E 断言真实下载：PNG 魔数、字节数 > 1000、`SAVED` 提示 |
| 帧序列 ZIP 导出 | `apps/interior-viewer/src/zip.ts`（无依赖 STORE 方法 ZIP 写入器，CRC32 + UTF-8 文件名 + 中央目录/EOCD）；观看器 `CAPTURE 6 FRAMES ZIP` 以 120ms 间隔抓 6 帧 `frames/frame_000..005.png` + `sequence.json`（version/frames/fps/aspect/width/height）打包下载 `gloaming-<ts>.zip` | viewer E2E 断言真实 ZIP 下载：`PK\x03\x04` 头、`PK\x05\x06` EOCD、条目名包含首尾帧与 `sequence.json`、字节数 > 10 KB、`SAVED 6 FRAMES` 提示；本机 PowerShell `Expand-Archive` 解压验证 6 张 PNG（每张约 225 KB）+ 74 字节 `sequence.json`，总计 1,351,692 字节 |
| 工作台画幅同步 | `ViewportHost.vue` 标签栏画幅按钮 `workbench-aspect-*`，向嵌入观看器发送 `{source:"gloaming-workbench", command:"set-aspect", aspect}`；观看器消息处理校验合法值 | 工作台 Vitest 82/82、typecheck/build 通过；workbench E2E 6/6（画幅按钮 aria-pressed 切换） |
| CI 稳定性 | `tools/lib/capture.mjs` 改用 `page.evaluate(getBoundingClientRect)` 取画布矩形，避免 SwiftShader 满载时 `locator.boundingBox()` 的 30s 超时 | 本机 `asset-visual-check` 0% 差异通过；随后多次 CI 运行该步骤稳定通过 |

## 2. 明确未做 / 已知限制

- **视频编码录制（WebM）未交付**：尝试 `canvas.captureStream` + `MediaRecorder`（含手动 `presentFrame` + `requestFrame`），无头 Chromium/SwiftShader 下仅产出 110 字节空流，无法可靠验证，已移除相关代码与 UI；改为可验证的 PNG 帧序列 ZIP 方案。
- **相机时间线与成品导演运镜**：观看器播放 GLB 动画片段，但尚无独立相机轨迹编辑器/时间线 UI；`P-12` 两套导演运镜（9:16、16:9）属于 M15，未实现。
- **多段/可配置序列**：当前帧数固定 6、约 8 fps、ZIP 不压缩（STORE）；未暴露帧数/时长/分辨率设置。
- **工作台演示宿主**：工作台 E2E 使用 DemoHost（无真实 iframe），画幅消息同步未在 E2E 中验证真实 iframe 内比例变化，仅有消息发送与观看器端校验实现。
- **与物理/场景联动的录制**：序列抓取不推进动画时间（帧间隔仅等待，不驱动时间线），可作为当前画面的多帧快照序列；运镜录制待后续切片。
