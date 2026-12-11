using GloamingLegend.SceneModel;

namespace GloamingLegend.Samples;

public sealed partial class InteriorScene : SceneDefinition
{
    public override SceneDocument Scene()
    {
        var builder = new SceneBuilder("interior", "暮色室内");
        ComposeHandwritten(builder);
        ComposeDesigner(builder);
        return builder.Build();
    }

    partial void ComposeDesigner(SceneBuilder builder);

    private static void ComposeHandwritten(SceneBuilder builder)
    {
        builder.Environment(environment => environment
            .Background(0.02, 0.022, 0.025)
            .Ambient(1.0, 0.92, 0.8, 0.35));
    }
}