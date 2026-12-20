# M5-B 原生视口宿主与双后端切换契约 v0.1（已确认）

> 状态：**作者已确认（M5B-01～M5B-10 = A，2026-12-11）**
> 上游：PRD F12、ADR-3、D9、Frontend Design §4.1/§7.3
> 分支：`m5-b-native-host`
> 估算：≈60h（M5 216h 中的宿主/切换部分）

## 1. 目标

把 M5-A 的 Silk.NET 渲染核心嵌入 WPF 编辑器：原生视口为 `HwndHost` 子窗口，保真/草稿分段切换 <1s；草稿模式遵守 airspace 约束（WPF 不覆盖原生视口）；原生不可用时回退 WebView2 并给出诊断。

## 2. 范围

**做**：`HwndHost` 宿主、子窗口/GL 上下文生命周期、Resize/DPI、保真/草稿切换、相机读取、原生鼠标 orbit/dolly、草稿徽标/状态、WebView2 回退、宿主 smoke。

**不做**：M5-C 漂移检测；像素级对齐；纹理/IBL；把相机/选择写回 GLB；多视口/并排对比（M5-C/后续）。

## 3. 需要拍板

| ID | 决策 | 推荐值 |
| --- | --- | --- |
| M5B-01 | 宿主方式 | WPF `HwndHost` 子窗口（Win32 child HWND）+ Silk.NET/OpenGL 上下文；不使用顶层覆盖窗口，不使用 WPF Popup 覆盖 |
| M5B-02 | 切换 | 分段控制默认“保真”（WebView2）；构建完成后预加载原生 GLB；点击“草稿”显示 Native host、隐藏 WebView2；切换目标 **<1s**（点击→原生首帧） |
| M5B-03 | 相机 | 原生读取同一 GLB `camera-main`；草稿内 orbit/dolly 独立，切回保真不改变 WebView2 相机；跨后端相机同步/对比留给 M5-C |
| M5B-04 | airspace | 草稿激活时隐藏视口内 WPF HUD/提示/徽标（ErrorPanel/Loading/CrashBanner 等）；命令面板保持顶层窗口；检查器/底部在视口外；草稿徽标放在视口上方标签栏/状态栏（原生 GL 文本不实现） |
| M5B-05 | 输入 | 原生子窗口接收鼠标左键 orbit、滚轮 dolly；键盘快捷键仍由 WPF 主窗口处理；焦点切换不丢选择 |
| M5B-06 | 回退 | 原生上下文/GLB 加载失败 → 保持 WebView2、禁用“草稿”并显示 `GLR4001/GLR4002`；已有窗口不崩溃 |
| M5B-07 | 生命周期 | 窗口 Resize/DPI 变化同步 `HwndHost` 与 GL viewport；关闭/切换释放 GL 资源；不闪白、不残留子窗口 |
| M5B-08 | smoke | `--editor-smoke` 增加草稿切换检查：原生 host 创建、首帧、切回保真、`switchMs` 输出；GPU 依赖的 native host smoke 保留本地/基准机，CI 只编译+单测 |
| M5B-09 | 文件/工时 | 新增 `NativeViewportHost` 等 2~4 文件进 SPDX allowlist；≈60h |
| M5B-10 | 停止条件 | 切换 >1s 未定位、草稿模式被 WPF 覆盖、Resize/DPI 崩溃、原生失败无回退 → 停止 |

## 4. 数据流

```text
watch → scene.glb ──► WebView2（保真）
                     └► NativePreviewRenderer（preloaded）
[保真 | 草稿] ──► 显示/隐藏 HwndHost ──► 原生首帧
```

## 5. 需要回答

```text
M5B-01=A … M5B-10=A
```

回复“全部确认”或指出要改的 ID。