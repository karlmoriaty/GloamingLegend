// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Gltf.Tests;

public sealed class LightingPresetExtrasTests
{
    [Fact]
    public void DefaultEnvironmentOmitsPresetFields()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build();

        var environment = ReadEnvironment(GltfExporter.Export(scene));

        Assert.Null(environment["toneMapping"]);
        Assert.Null(environment["exposure"]);
        Assert.Null(environment["preset"]);
    }

    [Fact]
    public void AppliedPresetWritesToneMappingExposureAndPreset()
    {
        var scene = new SceneBuilder("scene", "Scene")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build();
        LightingPresets.Apply(scene, "sunset");

        var environment = ReadEnvironment(GltfExporter.Export(scene));

        Assert.Equal("aces", environment["toneMapping"]!.GetValue<string>());
        Assert.Equal(1.1, environment["exposure"]!.GetValue<double>(), 5);
        Assert.Equal("sunset", environment["preset"]!.GetValue<string>());
    }

    private static JsonNode ReadEnvironment(byte[] glb)
    {
        var (json, _) = GlbContainer.Parse(glb);
        return json["scenes"]!.AsArray()[0]!["extras"]!["gloamingLegend"]!["environment"]!;
    }
}