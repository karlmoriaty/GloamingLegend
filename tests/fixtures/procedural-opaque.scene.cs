using GloamingLegend.SceneModel;

namespace GloamingLegend.Fixtures;

public sealed partial class ProceduralOpaqueScene : SceneDefinition
{
    public override SceneDocument Scene()
    {
        var builder = new SceneBuilder("procedural-opaque", "Procedural Opaque");
        ComposeHandwritten(builder);
        ComposeDesigner(builder);
        return builder.Build();
    }

    partial void ComposeDesigner(SceneBuilder builder);

    private static void ComposeHandwritten(SceneBuilder builder)
    {
        builder.Node("hand-root", "Hand Root", NodeKind.Group);
        for (var index = 0; index < 3; index++)
        {
            builder.Node($"proc-{index}", $"Proc {index}", NodeKind.Mesh,
                node => node.Parent("hand-root").Box(1, 1, 1));
        }
    }
}