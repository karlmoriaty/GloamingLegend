// GLOAMINGLEGEND-HASH: b9fbcee0f7c99fd2f7af9972c10b29ad41738f425c81e1818139f61c75089221
using System;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Fixtures;
public partial class ProceduralOpaqueScene
{
    partial void ComposeDesigner(SceneBuilder builder)
    {
        builder.Node("designed-01", "Designed", NodeKind.Group);
    }
}
