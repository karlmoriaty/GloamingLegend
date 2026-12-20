// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Gltf.Tests;

public sealed class AnimationExportTests
{
    [Fact]
    public void ExportsTranslationAnimationChannel()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build();
        scene.Animations =
        [
            new AnimationClip
            {
                Id = "move",
                Name = "Move",
                Duration = 1,
                Tracks =
                [
                    new AnimationTrack
                    {
                        NodeId = "box",
                        Property = AnimationProperty.Translation,
                        Keyframes =
                        [
                            new AnimationKeyframe { Time = 0, Value = [0, 0, 0] },
                            new AnimationKeyframe { Time = 1, Value = [1, 0, 0] },
                        ],
                    },
                ],
            },
        ];

        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));

        var animation = Assert.Single(json["animations"]!.AsArray());
        Assert.Equal("Move", animation!["name"]!.GetValue<string>());
        var channel = Assert.Single(animation["channels"]!.AsArray());
        Assert.Equal("translation", channel!["target"]!["path"]!.GetValue<string>());
        var sampler = animation["samplers"]![0]!;
        Assert.Equal("LINEAR", sampler["interpolation"]?.GetValue<string>() ?? "LINEAR");
    }

    [Fact]
    public void OmitsAnimationsWhenSceneHasNone()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build();

        var (json, _) = GlbContainer.Parse(GltfExporter.Export(scene));

        Assert.Null(json["animations"]);
    }
}