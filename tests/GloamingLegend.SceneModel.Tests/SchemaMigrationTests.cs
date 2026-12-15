// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SchemaMigrationTests
{
    private const string LegacyV0 = """
        {
          "id": "legacy",
          "name": "Legacy",
          "nodes": [
            {
              "id": "box",
              "name": "Legacy Box",
              "kind": "mesh",
              "geometry": { "kind": "box", "size": [1, 1, 1] }
            }
          ]
        }
        """;

    [Fact]
    public void MigratesLegacyV0WithoutVersion()
    {
        var scene = SceneJsonSerializer.Deserialize(LegacyV0);

        Assert.Equal(SceneSchema.CurrentVersion, scene.SchemaVersion);
        Assert.Single(scene.Nodes);
        Assert.Empty(scene.Materials);
        Assert.Equal(0.2, scene.Environment.AmbientIntensity, 5);
    }

    [Fact]
    public void MigratesExplicitVersionZero()
    {
        var scene = SceneJsonSerializer.Deserialize("""
            {
              "schemaVersion": 0,
              "id": "legacy",
              "name": "Legacy",
              "nodes": [],
              "materials": [],
              "environment": {}
            }
            """);

        Assert.Equal(SceneSchema.CurrentVersion, scene.SchemaVersion);
    }

    [Fact]
    public void RejectsFutureSchemaVersion()
    {
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize("""
            {
              "schemaVersion": 99,
              "id": "future",
              "name": "Future",
              "nodes": [],
              "materials": [],
              "environment": {}
            }
            """));

        Assert.Equal(DiagnosticCodes.SchemaVersion, exception.Diagnostics[0].Code);
    }

    [Fact]
    public void RejectsUnknownLegacyField()
    {
        var exception = Assert.Throws<SceneValidationException>(() => SceneJsonSerializer.Deserialize("""
            {
              "id": "legacy",
              "name": "Legacy",
              "nodes": [],
              "extra": 1
            }
            """));

        Assert.Equal(DiagnosticCodes.SchemaVersion, exception.Diagnostics[0].Code);
    }
}