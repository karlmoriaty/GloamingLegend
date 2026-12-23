# M14 导演/摄影模式阶段记录 v0.1（观看器与工作台）

> 状态：**部分完成** —— 观看器已具备画幅取景（Auto/16:9/9:16/2.39:1）、动画片段走带、PNG 单帧抓取、6 帧 PNG ZIP 序列导出、相机移动时间线（Orbit ±60° / Dolly in / Crane up 预设、当前关键帧插入/删除、播放/暂停/拖动/停止与逐帧步进录制写入 `sequence.json`）、Physics PIE 与动画片段同步逐帧录制，工作台视口标签栏可同步画幅；自由拖拽/导入相机轨迹的完整编辑器、视频编码录制与 M15 成品运镜未实现。

## 1. 已交付

| 切片 | 交付 | 验证 |
| --- | --- | --- |
| 画幅取景（观看器） | Director 区 Auto / 16:9 / 9:16 / 2.39:1 按钮；通过容器查询单位约束 `.viewport` 到目标比例，运行时 `ResizeObserver` 自动重设画布尺寸；`data-aspect` 暴露在 `[data-testid=viewport-shell]` | viewer E2E 断言 9:16 实际比例（误差 < 0.05）、`data-aspect` 状态与 Auto 恢复宽屏比例 |
| 动画片段走带 | `AnimationController.listClips()`、`duration`、`isPaused`；片段下拉（加载后暂停在首帧）、播放/暂停、停止、时间滑杆、120ms 进度轮询；无片段时显示 `NO ANIMATION CLIPS` | 运行时单测 74/74（含 listClips/duration/isPaused 用例）；viewer E2E 断言空态 |
| 单帧抓取 | `Experience.captureFrame()` 同步渲染并返回 PNG data URL；观看器 `CAPTURE PNG` 下载 `gloaming-<ts>.png` 并显示估算 KB | viewer E2E 断言真实下载：PNG 魔数、字节数 > 1000、`SAVED` 提示 |
| 帧序列 ZIP 导出 | `apps/interior-viewer/src/zip.ts`（无依赖 STORE 方法 ZIP 写入器，CRC32 + UTF-8 文件名 + 中央目录/EOCD）；观看器 `CAPTURE 6 FRAMES ZIP` 以 120ms 间隔抓 6 帧 `frames/frame_000..005.png` + `sequence.json`（version/frames/fps/aspect/width/height）打包下载 `gloaming-<ts>.zip` | viewer E2E 断言真实 ZIP 下载：`PK\x03\x04` 头、`PK\x05\x06` EOCD、条目名包含首尾帧与 `sequence.json`、字节数 > 10 KB、`SAVED 6 FRAMES` 提示；本机 PowerShell `Expand-Archive` 解压验证 6 张 PNG（每张约 225 KB）+ 74 字节 `sequence.json`，总计 1,351,692 字节 |
| 工作台画幅同步 | `ViewportHost.vue` 标签栏画幅按钮 `workbench-aspect-*`，向嵌入观看器发送 `{source:"gloaming-workbench", command:"set-aspect", aspect}`；观看器消息处理校验合法值 | 工作台 Vitest 82/82、typecheck/build 通过；workbench E2E 6/6（画幅按钮 aria-pressed 切换） |
| 相机移动时间线与运镜序列 | 运行时新增 `packages/runtime/src/camera-timeline.ts`（`CameraTimeline`、`sampleCameraTimeline`、`orbitCameraTimeline`、`cameraTimelineDuration`、`validateCameraPose`、`CameraKeyframe`/`CameraPose`/`CameraTimelineSample`）并从 `@gloaminglegend/runtime` 导出；`Experience` 新增 `getCameraPose()`/`setCameraPose(pose)`（同步更新相机位置、OrbitControls target 与透视 fov）。观看器 Director 新增 Camera move 控件：`PLAY MOVE`/`PAUSE MOVE`（`timeline-toggle`）、`STOP`（`timeline-stop`）、时间读数（`timeline-time`）与滑杆（`timeline-seek`）；运行时就绪后围绕当前机位创建 6s、60° 水平轨道 3 关键帧循环时间线（ease-in-out）。`CAPTURE 6 FRAMES ZIP` 在时间线存在时按 0..6s 等间隔步进 6 帧并同步 `setCameraPose`，`sequence.json` 写入 `cameraTimeline: { duration, sweepDegrees, loop, frames[{time,position,target,fov?}] }` 与等效 `fps`，捕获后恢复原机位与光标 | `tests/runtime/camera-timeline.test.ts` 10 项通过（关键帧校验、线性/缓动/hold 采样、fov 继承插值、轨道预设几何与非法参数、播放/暂停/拖动/循环/结束/单关键帧零时长）；`npm run test:runtime` **88/88**；viewer E2E（`tests/e2e/viewer.spec.ts`，本机 11.1s 通过）追加断言：播放后相机位移、暂停 350ms 位姿保持、拖动至 3.00s 位姿变化、时间线 ZIP 含 `cameraTimeline`/`sweepDegrees:60`/末帧 6s 且体积 >10KB、捕获后光标与机位恢复到 3.00s、STOP 归零回到起始机位 |
| 导演预设、关键帧编辑与动画同步录制 | 运行时 `camera-timeline.ts` 新增 `dollyCameraTimeline`（朝目标直线推进，`amount` 0.05..0.95 默认 0.35）、`craneCameraTimeline`（`rise` 非零 ±50 默认 0.8 + 可选 `advance`）、`upsertCameraKeyframe`（在时间点容差 0.02s 内替换否则插入并保持排序）与 `removeCameraKeyframe`（移除最近关键帧、至少保留 1 个）；观看器 Camera move 增加预设下拉（`timeline-preset`：Orbit +60° / Orbit -60° / Dolly in / Crane up，均 6s，以加载时锚点机位生成）、关键帧计数（`timeline-key-count`）、`SET KEY`（`timeline-add-key`，把当前机位写入当前光标时刻，播放会暂停）与 `DEL KEY`（`timeline-remove-key`，移除光标附近关键帧）；`sequence.json` 的 `cameraTimeline` 增加 `preset` 与 `keyframes[{time,position,target,easing,fov?}]`。若 Director 已选中并暂停/播放某个 GLB 动画片段，`CAPTURE 6 FRAMES ZIP` 同时在 6 帧间把片段等比例 `seek` 到 0..duration，写入 `animation: { clip, frames }`，捕获后恢复动画时间与播放/暂停状态 | `tests/runtime/camera-timeline.test.ts` 13 项通过（新增 dolly/crane 几何与非法参数、关键帧 upsert/remove 不修改原数组与排序、重建播放）；`npm run test:runtime` **94/94**；viewer E2E 追加断言：切到 dolly-in 后关键帧数 2、拖动到 3.00s 位姿前进 >0.5、SET KEY 后关键帧数 3 且位姿/光标保持、ZIP 含 `"preset":"dolly-in"` 与 `"keyframes":[`、DEL KEY 后回到 2、crane-up 重置 0.00s、切回 orbit-cw 关键帧 3 且位姿回锚点（本机 viewer.spec 16.4s 通过） |
| CI 稳定性 | `tools/lib/capture.mjs` 改用 `page.evaluate(getBoundingClientRect)` 取画布矩形，避免 SwiftShader 满载时 `locator.boundingBox()` 的 30s 超时 | 本机 `asset-visual-check` 0% 差异通过；随后多次 CI 运行该步骤稳定通过 |

## 2. 明确未做 / 已知限制

- **视频编码录制（WebM）未交付**：尝试 `canvas.captureStream` + `MediaRecorder`（含手动 `presentFrame` + `requestFrame`），无头 Chromium/SwiftShader 下仅产出 110 字节空流，无法可靠验证，已移除相关代码与 UI；改为可验证的 PNG 帧序列 ZIP 方案。
- **相机时间线与成品导演运镜**：已交付可复现的相机移动时间线内核、四种 6s 预设（Orbit ±60°、Dolly in、Crane up）、在光标时刻写入/删除关键帧、时间线步进 ZIP 录制并写回帧位姿与关键帧列表；尚无在 UI 中逐关键帧编辑时间/坐标/缓动、拖拽轨迹或导入导出轨迹的完整编辑器，也没有 `P-12` 两套 Merry Christmas 成品导演运镜（9:16、16:9）。
- **多段/可配置序列**：当前帧数固定 6、时间线时长固定 6s（对应约 0.833 fps 的 5 段间隔）、ZIP 不压缩（STORE）；未暴露帧数/时长/分辨率设置；无相机时间线时仍退化为 120ms 间隔约 8 fps 的快照序列。
- **工作台演示宿主**：工作台 E2E 使用 DemoHost（无真实 iframe），画幅消息同步未在 E2E 中验证真实 iframe 内比例变化，仅有消息发送与观看器端校验实现。
- **与物理/动画联动的录制**：时间线捕获已把当前选中的 GLB 动画片段按 6 帧等比例 `seek` 并写回 `animation` 清单，捕获后恢复动画时间/播放状态；不推进物理 PIE 世界（Physics PIE 独立实时运行），且默认 `interior.glb` 无动画片段，动画同步路径目前仅有代码与运行时 `AnimationController` 既有单测覆盖、没有带动画片段的 viewer E2E。
