# interior-tour

完整室内场景示例，复用 `samples/InteriorScene` 的 C# 定义与 canonical JSON。

## 运行

```powershell
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli build samples/InteriorScene/interior.scene.json --output artifacts/interior.glb
npm run build
npm --prefix apps/interior-viewer run preview
```

打开 `http://127.0.0.1:4173`：左栏切换相机，右栏切换质量档；拖动旋转、滚轮缩放。

桌面编辑器：

```powershell
dotnet run --project apps/GloamingLegend.Desktop -c Release -- --scene samples/InteriorScene/interior.scene.cs
```

## 包含内容

- 10 个节点：房间、地板、沙发、台灯、三盏灯、两台相机与锚点；
- 3 个材质：暗金属、灯罩发光、亚麻；
- 阴影、环境光与透视/正交双相机。

## 截图基线

`tests/visual-baselines/m9-a/gallery.png` 是 M9-A 的 gallery 基线；
interior 基线为 `tests/visual-baselines/m9-a/interior-default.png`。

返回 [快速开始](../../docs/guide/quickstart.md)。