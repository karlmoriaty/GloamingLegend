using GloamingLegend.SceneModel;

namespace InteriorScene;

public static class InteriorSceneDefinition
{
    public static SceneDocument Create() => new GloamingLegend.Samples.InteriorScene().Scene();
}