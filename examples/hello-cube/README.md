# hello-cube

最小合法 GloamingLegend 场景：一个立方体、一盏方向光、一个 PBR 材质、一台透视相机。

## 文件

- `hello.scene.json`：Schema v1 场景定义。
- `expected.sha256`：构建产物的 SHA-256（确定性构建基线）。

## 运行

```powershell
$cli = "src/GloamingLegend.Cli/bin/Release/net10.0/gloaming.dll"
dotnet exec $cli validate examples/hello-cube/hello.scene.json
dotnet exec $cli build examples/hello-cube/hello.scene.json --output artifacts/hello.glb
node tools/validate-glb.mjs artifacts/hello.glb
(Get-FileHash artifacts/hello.glb -Algorithm SHA256).Hash.ToLower()
```

预期：

- `validate` 输出 `Valid: ... (3 nodes, 1 materials)`；
- GLB 校验 0 error / 0 warning；
- 哈希与 `expected.sha256` 一致。

## 练习

1. 把 `amber.baseColor` 改为 `[0.3, 0.6, 0.9, 1]`，重新 build，观察字节变化。
2. 把 `sun.intensity` 改为 `4.0`，比较 GLB 大小与截图。
3. 用 `gloaming edit examples/hello-cube/hello.scene.json --ops <file> --expected-sha256 <sha> --dry-run`
   预览一次字段修改。

返回 [快速开始](../../docs/guide/quickstart.md)。