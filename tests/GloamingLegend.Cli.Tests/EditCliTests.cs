// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using GloamingLegend.Cli;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class EditCliTests
{
    private static string SamplePath => Path.GetFullPath("interior.scene.json");

    private static string NewDirectory()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-edit-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        return directory;
    }

    private static string WriteScene(string directory)
    {
        var path = Path.Combine(directory, "scene.scene.json");
        File.Copy(SamplePath, path);
        return path;
    }

    private static string WriteOperations(string directory, string json)
    {
        var path = Path.Combine(directory, "operations.json");
        File.WriteAllText(path, json);
        return path;
    }

    private static string Sha256(string path) =>
        Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path))).ToLowerInvariant();

    private static (int Exit, string Stdout) RunEdit(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(["edit", .. args], stdout, stderr);
        return (exit, stdout.ToString() + stderr.ToString());
    }

    private static readonly string AllOperations = """
        [
          { "op": "setNodeTransform", "nodeId": "lamp-01", "translation": [1.2, 0, 0] },
          { "op": "setLight", "nodeId": "sun", "intensity": 3.5, "color": [1, 0.9, 0.8] },
          { "op": "setMaterial", "materialId": "linen", "roughness": 0.85, "baseColor": [0.9, 0.8, 0.7, 1] },
          { "op": "setEnvironment", "exposure": 1.25, "toneMapping": "aces", "preset": "studio" }
        ]
        """;

    [Fact]
    public void EditAppliesAllOperationKindsAndSnapshots()
    {
        var directory = NewDirectory();
        try
        {
            var scene = WriteScene(directory);
            var operations = WriteOperations(directory, AllOperations);
            var before = Sha256(scene);
            var (exit, stdout) = RunEdit(scene, "--ops", operations, "--expected-sha256", before,
                "--json", "--snapshot-dir", Path.Combine(directory, "snapshots"));
            Assert.Equal(0, exit);
            Assert.Contains("\"written\":true", stdout, StringComparison.Ordinal);
            Assert.NotEqual(before, Sha256(scene));

            var document = JsonNode.Parse(File.ReadAllText(scene))!.AsObject();
            var lamp = document["nodes"]!.AsArray()
                .First(node => node!["id"]!.GetValue<string>() == "lamp-01")!;
            Assert.Equal([1.2, 0, 0], lamp["transform"]!["translation"]!.AsArray().Select(
                item => item!.GetValue<double>()).ToArray());
            var sun = document["nodes"]!.AsArray()
                .First(node => node!["id"]!.GetValue<string>() == "sun")!;
            Assert.Equal(3.5, sun["light"]!["intensity"]!.GetValue<double>());
            var linen = document["materials"]!.AsArray()
                .First(material => material!["id"]!.GetValue<string>() == "linen")!;
            Assert.Equal(0.85, linen["roughness"]!.GetValue<double>());
            var environment = document["environment"]!.AsObject();
            Assert.Equal(1.25, environment["exposure"]!.GetValue<double>());
            Assert.Equal("aces", environment["toneMapping"]!.GetValue<string>());
            Assert.Equal("studio", environment["preset"]!.GetValue<string>());
            Assert.Single(Directory.GetDirectories(Path.Combine(directory, "snapshots")));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void DryRunDoesNotModifyScene()
    {
        var directory = NewDirectory();
        try
        {
            var scene = WriteScene(directory);
            var operations = WriteOperations(directory, AllOperations);
            var before = Sha256(scene);
            var (exit, stdout) = RunEdit(scene, "--ops", operations, "--expected-sha256", before, "--dry-run", "--json");
            Assert.Equal(0, exit);
            Assert.Contains("\"written\":false", stdout, StringComparison.Ordinal);
            Assert.Contains("\"dryRun\":true", stdout, StringComparison.Ordinal);
            Assert.Equal(before, Sha256(scene));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void SecondRunIsIdempotent()
    {
        var directory = NewDirectory();
        try
        {
            var scene = WriteScene(directory);
            var operations = WriteOperations(directory, AllOperations);
            Assert.Equal(0, RunEdit(scene, "--ops", operations, "--expected-sha256", Sha256(scene),
                "--json", "--snapshot-dir", Path.Combine(directory, "snapshots")).Exit);
            var after = Sha256(scene);
            var (exit, stdout) = RunEdit(scene, "--ops", operations, "--expected-sha256", after, "--json",
                "--snapshot-dir", Path.Combine(directory, "snapshots"));
            Assert.Equal(0, exit);
            Assert.Contains("\"written\":false", stdout, StringComparison.Ordinal);
            Assert.Equal(after, Sha256(scene));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void HashMismatchRefusesToWrite()
    {
        var directory = NewDirectory();
        try
        {
            var scene = WriteScene(directory);
            var operations = WriteOperations(directory, AllOperations);
            var before = Sha256(scene);
            var (exit, stdout) = RunEdit(scene, "--ops", operations, "--expected-sha256", "deadbeef", "--json");
            Assert.Equal(1, exit);
            Assert.Contains("GLMCP0002", stdout, StringComparison.Ordinal);
            Assert.Equal(before, Sha256(scene));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Theory]
    [InlineData("""[{ "op": "removeNode", "nodeId": "lamp-01" }]""", "GLMCP0004")]
    [InlineData("""[{ "op": "setMaterial", "materialId": "linen", "gloss": 1 }]""", "GLMCP0004")]
    [InlineData("""[{ "op": "setNodeTransform", "nodeId": "missing", "translation": [0, 0, 0] }]""", "GLMCP0004")]
    [InlineData("""[{ "op": "setLight", "nodeId": "lamp-01", "intensity": 1 }]""", "GLMCP0004")]
    [InlineData("""[{ "op": "setEnvironment", "toneMapping": "unknown" }]""", "GLMCP0004")]
    [InlineData("""[{ "op": "setNodeTransform", "nodeId": "lamp-01", "translation": [0, 0] }]""", "GLMCP0004")]
    public void InvalidOperationsAreRejected(string operationsJson, string code)
    {
        var directory = NewDirectory();
        try
        {
            var scene = WriteScene(directory);
            var operations = WriteOperations(directory, operationsJson);
            var before = Sha256(scene);
            var (exit, stdout) = RunEdit(scene, "--ops", operations, "--expected-sha256", before, "--json");
            Assert.Equal(1, exit);
            Assert.Contains(code, stdout, StringComparison.Ordinal);
            Assert.Equal(before, Sha256(scene));
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void EditRequiresHashAndOperations()
    {
        var directory = NewDirectory();
        try
        {
            var scene = WriteScene(directory);
            Assert.Equal(2, RunEdit(scene).Exit);
            var operations = WriteOperations(directory, AllOperations);
            Assert.Equal(2, RunEdit(scene, "--ops", operations).Exit);
            Assert.Equal(1, RunEdit(scene, "--ops", Path.Combine(directory, "missing.json"),
                "--expected-sha256", Sha256(scene)).Exit);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }
}