# M2 路线图 v0.1

> 目标：M2 预览闭环，PRD 工时 204h（F5 + F8 + F31）。
> 原则：每个切片独立分支/PR，不把 WebView2、类型生成和 WebGPU 混进同一交付。

## 切片顺序

| 切片 | 内容 | 工时 | 依赖 | 退出标准 |
| --- | --- | ---: | --- | --- |
| M2-A | F8：Schema → TS 类型 + 场景 ID 常量 | 24h | M1 Schema 1.0 | 生成器可重复、CI diff 为零、TS 类型检查 100% |
| M2-B | F5：WebView2 预览窗口与热重载 | 60h | M2-A、M1 runtime | C# 修改到视口更新 P50 <2s；10 次修改内存增长 <10% |
| M2-C | F31：WebGPU 主路径 + WebGL2 自动回退 | 120h | M2-B | WebGPU 可用；初始化失败回退 WebGL2 100%；双路径截图 diff ≤2% |

## 全局边界

- 不开始 M3 编辑器内核（三栏壳、命令总线、撤销重做）。
- 不开始 M4 双源双向与 Roslyn `.designer.cs` 写回。
- M2-C 只做渲染路径切换和能力回退，不把编辑器业务交互搬入 runtime。
- 所有生成物必须可重建；生成物不进 canonical JSON/GLB 的语义字段。
- M2-B/C 的 GUI/GPU 决策另立契约，不在 M2-A 内假设。

## M2 完成定义

```text
C# 场景修改
→ 生成类型与节点 ID 常量 CI 通过
→ WebView2 视口 P50 <2s 可见更新
→ WebGPU 主路径渲染
→ 初始化失败自动回退 WebGL2，成功率 100%
```