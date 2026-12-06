using GloamingLegend.SceneModel;
using InteriorScene;

if (args.Length != 1)
{
    Console.Error.WriteLine("Usage: dotnet run --project samples/InteriorScene -- <interior.scene.json>");
    return 2;
}

var output = Path.GetFullPath(args[0]);
Directory.CreateDirectory(Path.GetDirectoryName(output)!);
var scene = InteriorSceneDefinition.Create();
SceneJsonSerializer.Save(scene, output);
Console.WriteLine($"Wrote canonical scene: {output}");
return 0;
