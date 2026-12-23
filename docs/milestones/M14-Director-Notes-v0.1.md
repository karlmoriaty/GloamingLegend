# M14 导演/摄影模式阶段记录 v0.1（观看器与工作台）

> 状态：**部分完成** —— 观看器已具备画幅取景（Auto/16:9/9:16/2.39:1）、动画片段走带、PNG 单帧抓取、6 帧 PNG ZIP 序列导出，以及相机轨道移动时间线（6s / 60° 预设，播放/暂停/拖动/停止 + 按时间线逐帧步进录制并写入 `sequence.json`），工作台视口标签栏可同步画幅；自定义相机轨迹关键帧编辑器、物理 PIE、视频编码录制与 M15 成品运镜未实现。

## 1. 已交付

| 切片 | 交付 | 验证 |
| --- | --- | --- |
| 画幅取景（观看器） | Director 区 Auto / 16:9 / 9:16 / 2.39:1 按钮；通过容器查询单位约束 `.viewport` 到目标比例，运行时 `ResizeObserver` 自动重设画布尺寸；`data-aspect` 暴露在 `[data-testid=viewport-shell]` | viewer E2E 断言 9:16 实际比例（误差 < 0.05）、`data-aspect` 状态与 Auto 恢复宽屏比例 |
| 动画片段走带 | `AnimationController.listClips()`、`duration`、`isPaused`；片段下拉（加载后暂停在首帧）、播放/暂停、停止、时间滑杆、120ms 进度轮询；无片段时显示 `NO ANIMATION CLIPS` | 运行时单测 74/74（含 listClips/duration/isPaused 用例）；viewer E2E 断言空态 |
| 单帧抓取 | `Experience.captureFrame()` 同步渲染并返回 PNG data URL；观看器 `CAPTURE PNG` 下载 `gloaming-<ts>.png` 并显示估算 KB | viewer E2E 断言真实下载：PNG 魔数、字节数 > 1000、`SAVED` 提示 |
| 帧序列 ZIP 导出 | `apps/interior-viewer/src/zip.ts`（无依赖 STORE 方法 ZIP 写入器，CRC32 + UTF-8 文件名 + 中央目录/EOCD）；观看器 `CAPTURE 6 FRAMES ZIP` 以 120ms 间隔抓 6 帧 `frames/frame_000..005.png` + `sequence.json`（version/frames/fps/aspect/width/height）打包下载 `gloaming-<ts>.zip` | viewer E2E 断言真实 ZIP 下载：`PK\x03\x04` 头、`PK\x05\x06` EOCD、条目名包含首尾帧与 `sequence.json`、字节数 > 10 KB、`SAVED 6 FRAMES` 提示；本机 PowerShell `Expand-Archive` 解压验证 6 张 PNG（每张约 225 KB）+ 74 字节 `sequence.json`，总计 1,351,692 字节 |
| 工作台画幅同步 | `ViewportHost.vue` 标签栏画幅按钮 `workbench-aspect-*`，向嵌入观看器发送 `{source:"gloaming-workbench", command:"set-aspect", aspect}`；观看器消息处理校验合法值 | 工作台 Vitest 82/82、typecheck/build 通过；workbench E2E 6/6（画幅按钮 aria-pressed 切换） |
| 相机移动时间线与运镜序列 | 运行时新增 `packages/runtime/src/camera-timeline.ts`（`CameraTimeline`、`sampleCameraTimeline`、`orbitCameraTimeline`、`cameraTimelineDuration`、`validateCameraPose`、`CameraKeyframe`/`CameraPose`/`CameraTimelineSample`）并从 `@gloaminglegend/runtime` 导出；`Experience` 新增 `getCameraPose()`/`setCameraPose(pose)`（同步更新相机位置、OrbitControls target 与透视 fov）。观看器 Director 新增 Camera move 控件：`PLAY MOVE`/`PAUSE MOVE`（`timeline-toggle`）、`STOP`（`timeline-stop`）、时间读数（`timeline-time`）与滑杆（`timeline-seek`）；运行时就绪后围绕当前机位创建 6s、60° 水平轨道 3 关键帧循环时间线（ease-in-out）。`CAPTURE 6 FRAMES ZIP` 在时间线存在时按 0..6s 等间隔步进 6 帧并同步 `setCameraPose`，`sequence.json` 写入 `cameraTimeline: { duration, sweepDegrees, loop, frames[{time,position,target,fov?}] }` 与等效 `fps`，捕获后恢复原机位与光标 | `tests/runtime/camera-timeline.test.ts` 10 项通过（关键帧校验、线性/缓动/hold 采样、fov 继承插值、轨道预设几何与非法参数、播放/暂停/拖动/循环/结束/单关键帧零时长）；`npm run test:runtime` **88/88**；viewer E2E（`tests/e2e/viewer.spec.ts`，本机 11.1s 通过）追加断言：播放后相机位移、暂停 350ms 位姿保持、拖动至 3.00s 位姿变化、时间线 ZIP 含 `cameraTimeline`/`sweepDegrees:60`/末帧 6s 且体积 >10KB、捕获后光标与机位恢复到 3.00s、STOP 归零回到起始机位 |
| CI 稳定性 | `tools/lib/capture.mjs` 改用 `page.evaluate(getBoundingClientRect)` 取画布矩形，避免 SwiftShader 满载时 `locator.boundingBox()` 的 30s 超时 | 本机 `asset-visual-check` 0% 差异通过；随后多次 CI 运行该步骤稳定通过 |

## 2. 明确未做 / 已知限制

- **视频编码录制（WebM）未交付**：尝试 `canvas.captureStream` + `MediaRecorder`（含手动 `presentFrame` + `requestFrame`），无头 Chromium/SwiftShader 下仅产出 110 字节空流，无法可靠验证，已移除相关代码与 UI；改为可验证的 PNG 帧序列 ZIP 方案。
- **相机时间线与成品导演运镜**：已交付可复现的相机移动时间线内核与观看器预设轨道运镜（6s/60°、播放/暂停/拖动/停止、时间线步进 ZIP 录制并写回帧位姿）；尚无在 UI 中增删关键帧/修改缓动/导入轨迹的独立轨迹编辑器，也没有 `P-12` 两套 Merry Christmas 成品导演运镜（9:16、16:9）。
- **多段/可配置序列**：当前帧数固定 6、时间线时长固定 6s（对应约 0.833 fps 的 5 段间隔）、ZIP 不压缩（STORE）；未暴露帧数/时长/分辨率设置；无相机时间线时仍退化为 120ms 间隔约 8 fps 的快照序列。
- **工作台演示宿主**：工作台 E2E 使用 DemoHost（无真实 iframe），画幅消息同步未在 E2E 中验证真实 iframe 内比例变化，仅有消息发送与观看器端校验实现。
- **与物理/动画联动的录制**：时间线捕获只驱动相机位姿（`setCameraPose`），不推进 GLB 动画片段（`AnimationController`）或物理步进；捕获在单个微任务内同步抓 6 帧，相机轨道以外的物理/动画运镜录制待后续切片。
