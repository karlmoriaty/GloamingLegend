using System.Diagnostics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using GloamingLegend.Cli;
using GloamingLegend.Gltf;
using GloamingLegend.SceneModel;
using SharpGLTF.Schema2;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class GloamingCliTests
{
    private static string SamplePath => Path.GetFullPath("interior.scene.json");

    private static (int Exit, string Stdout, string Stderr) RunCli(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(args, stdout, stderr);
        return (exit, stdout.ToString(), stderr.ToString());
    }

    private static string WriteTempScene(string directory, string content)
    {
        var path = Path.Combine(directory, "scene.scene.json");
        File.WriteAllText(path, content);
        return path;
    }

    private static string InvalidSceneJson(string id)
    {
        return $$"""
            {
              "schemaVersion": 1,
              "id": "{{id}}",
              "name": "Scene",
              "nodes": [],
              "materials": [],
              "environment": {}
            }
            """;
    }

    [Fact]
    public void HelpListsImplementedCommands()
    {
        var (exit, stdout, _) = RunCli("--help");
        Assert.Equal(0, exit);
        Assert.Contains("gloaming validate", stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming inspect", stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming designer", stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming build", stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming watch", stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming budget", stdout, StringComparison.Ordinal);
        Assert.Contains("3070687583@qq.com", stdout, StringComparison.Ordinal);
        Assert.Contains("https://github.com/karlmoriaty", stdout, StringComparison.Ordinal);
        Assert.DoesNotContain("(M1-", stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void VersionPrintsPublicAttribution()
    {
        var (exit, stdout, stderr) = RunCli("--version");
        Assert.Equal(0, exit);
        Assert.Contains("gloaming 0.5.0", stdout, StringComparison.Ordinal);
        Assert.Contains("karlmoriaty", stdout, StringComparison.Ordinal);
        Assert.Contains("3070687583@qq.com", stdout, StringComparison.Ordinal);
        Assert.Contains("https://github.com/karlmoriaty", stdout, StringComparison.Ordinal);
        Assert.DoesNotContain("karlmoriaty@gmail.com", stdout, StringComparison.Ordinal);
        Assert.Equal(string.Empty, stderr);
    }

    [Fact]
    public void BuildResolvesExternalGeometryRelativeToScene()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-external-cli-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path.Combine(directory, "assets"));
        try
        {
            var external = new SceneBuilder("asset", "Asset")
                .Node("asset-node", "Asset Node", NodeKind.Mesh, node => node.Box(1, 1, 1))
                .Build();
            File.WriteAllBytes(Path.Combine(directory, "assets", "source.glb"), GltfExporter.Export(external));

            var scene = new SceneBuilder("main", "Main")
                .Node("imported", "Imported", NodeKind.Mesh, node => node
                    .External("assets/source.glb", "Asset Node")
                    .Position(1, 2, 3))
                .Build();
            var scenePath = Path.Combine(directory, "main.scene.json");
            var output = Path.Combine(directory, "main.glb");
            SceneJsonSerializer.Save(scene, scenePath);

            var (exit, _, stderr) = RunCli("build", scenePath, "--output", output);
            Assert.Equal(0, exit);
            Assert.Equal(string.Empty, stderr);
            var imported = ModelRoot.Load(output).LogicalNodes
                .Single(node => node.Name == "Imported").VisualChildren.Single();
            Assert.NotNull(imported.Mesh);
            Assert.Equal(12, imported.Mesh.Primitives[0].GetTriangleIndices().Count());
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void BudgetReportsInteriorMetricsAndWarningExitCode()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-budget-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            var glb = Path.Combine(directory, "interior.glb");
            var report = Path.Combine(directory, "budget.json");
            var stats = Path.Combine(directory, "runtime-stats.json");
            var build = RunCli("build", SamplePath, "--output", glb);
            Assert.Equal(0, build.Exit);
            File.WriteAllText(stats, """
                {"drawCalls":3,"triangles":542,"textureBytes":0,"firstFrameMs":100}
                """);

            var budget = RunCli("budget", glb, "--output", report, "--runtime-stats", stats);
            Assert.Equal(0, budget.Exit);
            var json = JsonNode.Parse(File.ReadAllText(report))!.AsObject();
            Assert.Equal(3, json["counts"]!["drawCalls"]!.GetValue<int>());
            Assert.Equal(542, json["counts"]!["triangles"]!.GetValue<int>());
            Assert.Equal(0, json["measuredComparison"]!["drawCalls"]!["deviationPercent"]!.GetValue<double>());

            var warned = RunCli("budget", glb, "--output", Path.Combine(directory, "warn.json"),
                "--max-draw-calls", "2");
            Assert.Equal(3, warned.Exit);
            Assert.Contains("GLB2001", warned.Stderr, StringComparison.Ordinal);

            var lowReport = Path.Combine(directory, "low.json");
            var low = RunCli("budget", glb, "--output", lowReport, "--profile", "low");
            Assert.Equal(0, low.Exit);
            Assert.Contains("Profile: low", low.Stdout, StringComparison.Ordinal);
            Assert.Equal("low", JsonNode.Parse(File.ReadAllText(lowReport))!["profile"]!.GetValue<string>());

            var badProfile = RunCli("budget", glb, "--output", Path.Combine(directory, "bad.json"), "--profile", "ultra");
            Assert.NotEqual(0, badProfile.Exit);
            Assert.Contains("Unknown budget profile", badProfile.Stderr, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void BudgetMergesSplatReportAndWarnsOnOverBudget()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-splat-budget-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            var glb = Path.Combine(directory, "interior.glb");
            var build = RunCli("build", SamplePath, "--output", glb);
            Assert.Equal(0, build.Exit);
            var splatPass = Path.Combine(directory, "splat-pass.json");
            var splatFail = Path.Combine(directory, "splat-fail.json");
            File.WriteAllText(splatPass, """
                {"version":1,"format":"ply","gaussianCount":48,"runtimeAttributes":{"estimatedBytes":2688}}
                """);
            File.WriteAllText(splatFail, """
                {"version":1,"format":"ply","gaussianCount":600000,"runtimeAttributes":{"estimatedBytes":209715200}}
                """);

            var passReport = Path.Combine(directory, "pass.json");
            var pass = RunCli("budget", glb, "--output", passReport, "--splat-report", splatPass);
            Assert.Equal(0, pass.Exit);
            Assert.Contains("Splat gaussians: 48/500000", pass.Stdout, StringComparison.Ordinal);
            Assert.Contains("Splat runtime: 0.003/128.00 MiB", pass.Stdout, StringComparison.Ordinal);
            var passJson = JsonNode.Parse(File.ReadAllText(passReport))!.AsObject();
            Assert.Equal("pass", passJson["splat"]!["status"]!.GetValue<string>());
            Assert.Equal(48, passJson["splat"]!["gaussianCount"]!.GetValue<int>());
            Assert.Equal(0.003, passJson["splat"]!["runtimeMib"]!.GetValue<double>());

            var failReport = Path.Combine(directory, "fail.json");
            var fail = RunCli("budget", glb, "--output", failReport, "--splat-report", splatFail);
            Assert.Equal(3, fail.Exit);
            Assert.Contains("SPLAT2001", fail.Stderr, StringComparison.Ordinal);
            Assert.Contains("SPLAT2002", fail.Stderr, StringComparison.Ordinal);
            var failJson = JsonNode.Parse(File.ReadAllText(failReport))!.AsObject();
            Assert.Equal("fail", failJson["splat"]!["status"]!.GetValue<string>());
            var checks = failJson["splat"]!["checks"]!.AsArray();
            Assert.Equal("fail", checks[0]!["status"]!.GetValue<string>());
            Assert.Equal("fail", checks[1]!["status"]!.GetValue<string>());

            var overrideReport = Path.Combine(directory, "override.json");
            var overridden = RunCli("budget", glb, "--output", overrideReport, "--splat-report", splatFail,
                "--max-splat-gaussians", "1000000", "--max-splat-runtime-mib", "300");
            Assert.Equal(0, overridden.Exit);
            Assert.Contains("Splat gaussians: 600000/1000000", overridden.Stdout, StringComparison.Ordinal);
            Assert.Equal("pass", JsonNode.Parse(File.ReadAllText(overrideReport))!["splat"]!["status"]!.GetValue<string>());

            var lowReport = Path.Combine(directory, "low.json");
            var low = RunCli("budget", glb, "--output", lowReport, "--profile", "low", "--splat-report", splatPass);
            Assert.Equal(0, low.Exit);
            Assert.Contains("Splat gaussians: 48/150000", low.Stdout, StringComparison.Ordinal);
            Assert.Equal("low", JsonNode.Parse(File.ReadAllText(lowReport))!["splat"]!["profile"]!.GetValue<string>());

            var missing = RunCli("budget", glb, "--output", Path.Combine(directory, "missing.json"),
                "--splat-report", Path.Combine(directory, "missing-splat.json"));
            Assert.Equal(2, missing.Exit);
            Assert.Contains("SPLAT1001", missing.Stderr, StringComparison.Ordinal);

            var malformedPath = Path.Combine(directory, "malformed.json");
            File.WriteAllText(malformedPath, """{"version":1}""");
            var malformed = RunCli("budget", glb, "--output", Path.Combine(directory, "malformed-report.json"),
                "--splat-report", malformedPath);
            Assert.Equal(2, malformed.Exit);
            Assert.Contains("SPLAT1001", malformed.Stderr, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }

    [Fact]
    public void NoArgumentsReturnsUsageError()
    {
        var (exit, _, stderr) = RunCli();
        Assert.Equal(2, exit);
        Assert.Contains("gloaming validate", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void UnknownCommandReturnsUsageError()
    {
        var (exit, _, stderr) = RunCli("unknown-command");
        Assert.Equal(2, exit);
        Assert.Contains("Unknown command", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void ValidateAcceptsRepositorySample()
    {
        var (exit, stdout, stderr) = RunCli("validate", SamplePath);
        Assert.Equal(0, exit);
        Assert.Contains("Valid:", stdout, StringComparison.Ordinal);
        Assert.Contains("10 nodes", stdout, StringComparison.Ordinal);
        Assert.Equal(string.Empty, stderr);
    }

    [Fact]
    public void ValidateJsonFormatOutputsEmptyDiagnosticArray()
    {
        var (exit, stdout, _) = RunCli("validate", SamplePath, "--format", "json");
        Assert.Equal(0, exit);
        Assert.Equal("[]\n", stdout);
    }

    [Fact]
    public void ValidateSemanticErrorReturnsOneWithTextDiagnostics()
    {
        using var directory = new TempDirectory();
        var scene = WriteTempScene(directory.FullName, InvalidSceneJson("BAD"));
        var (exit, stdout, stderr) = RunCli("validate", scene);
        Assert.Equal(1, exit);
        Assert.Equal(string.Empty, stdout);
        Assert.Contains("GL1102", stderr, StringComparison.Ordinal);
        Assert.Contains("/id", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void ValidateJsonFormatWritesStructuredDiagnostics()
    {
        using var directory = new TempDirectory();
        var scene = WriteTempScene(directory.FullName, InvalidSceneJson("BAD"));
        var (exit, stdout, stderr) = RunCli("validate", scene, "--format", "json");
        Assert.Equal(1, exit);
        Assert.Equal(string.Empty, stderr);
        var diagnostics = JsonNode.Parse(stdout)!.AsArray();
        var diagnostic = Assert.Single(diagnostics);
        Assert.Equal("GL1102", diagnostic!["code"]!.GetValue<string>());
        Assert.Equal("error", diagnostic["severity"]!.GetValue<string>());
        Assert.Equal("/id", diagnostic["path"]!.GetValue<string>());
    }

    [Fact]
    public void ValidateSyntaxErrorReturnsOne()
    {
        using var directory = new TempDirectory();
        var scene = WriteTempScene(directory.FullName, "{ not json");
        var (exit, _, stderr) = RunCli("validate", scene);
        Assert.Equal(1, exit);
        Assert.Contains("GL1001", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void ValidateMissingFileReturnsTwo()
    {
        var (exit, _, stderr) = RunCli("validate", "does-not-exist.scene.json");
        Assert.Equal(2, exit);
        Assert.Contains("GL2001", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void ValidateRejectsUnknownOption()
    {
        var (exit, _, _) = RunCli("validate", SamplePath, "--wat");
        Assert.Equal(2, exit);
    }

    [Fact]
    public void ValidateRejectsMultipleInputs()
    {
        var (exit, _, _) = RunCli("validate", SamplePath, SamplePath);
        Assert.Equal(2, exit);
    }

    [Fact]
    public void ValidateRequiresInput()
    {
        var (exit, _, _) = RunCli("validate");
        Assert.Equal(2, exit);
    }

    [Fact]
    public void ValidateRejectsInvalidFormatValue()
    {
        var (exit, _, _) = RunCli("validate", SamplePath, "--format", "xml");
        Assert.Equal(2, exit);
    }

    [Fact]
    public void BuildCreatesGlbAndReportsHash()
    {
        using var directory = new TempDirectory();
        var output = Path.Combine(directory.FullName, "out.glb");
        var (exit, stdout, stderr) = RunCli("build", SamplePath, "--output", output);
        Assert.Equal(0, exit);
        Assert.Equal(string.Empty, stderr);
        Assert.Contains("Built:", stdout, StringComparison.Ordinal);
        Assert.Contains("Bytes:", stdout, StringComparison.Ordinal);
        Assert.Contains("SHA-256:", stdout, StringComparison.Ordinal);

        var bytes = File.ReadAllBytes(output);
        Assert.Equal(0x46546C67, BitConverter.ToInt32(bytes, 0));
        var expectedHash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        Assert.Contains(expectedHash, stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void InspectWritesCanonicalModelAndReportsHash()
    {
        using var directory = new TempDirectory();
        var first = Path.Combine(directory.FullName, "first.model.json");
        var second = Path.Combine(directory.FullName, "second.model.json");

        var (exit, stdout, stderr) = RunCli("inspect", SamplePath, "--output", first);
        Assert.Equal(0, exit);
        Assert.Equal(string.Empty, stderr);
        Assert.Contains("Inspected:", stdout, StringComparison.Ordinal);
        Assert.Contains("Nodes:", stdout, StringComparison.Ordinal);
        Assert.Contains("SHA-256:", stdout, StringComparison.Ordinal);

        var scene = SceneJsonSerializer.Load(first);
        Assert.NotEmpty(scene.Nodes);
        Assert.Equal(0, RunCli("inspect", SamplePath, "--output", second).Exit);
        Assert.Equal(File.ReadAllBytes(first), File.ReadAllBytes(second));
    }

    [Fact]
    public void InspectRejectsNonJsonOutput()
    {
        var (exit, _, stderr) = RunCli("inspect", SamplePath, "--output", "model.txt");
        Assert.Equal(2, exit);
        Assert.Contains(".json", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void InspectRejectsSameInputAndOutputPath()
    {
        using var directory = new TempDirectory();
        var scene = WriteTempScene(directory.FullName, InvalidSceneJson("scene"));
        var (exit, _, stderr) = RunCli("inspect", scene, "--output", scene);
        Assert.Equal(2, exit);
        Assert.Contains("must be different", stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void DesignerWriteIsIdempotentAndCreatesSnapshot()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "test.scene.cs");
        File.WriteAllText(scenePath, """
            using GloamingLegend.SceneModel;
            public sealed partial class TestScene : SceneDefinition
            {
                public override SceneDocument Scene()
                {
                    var builder = new SceneBuilder("test", "Test");
                    ComposeDesigner(builder);
                    return builder.Build();
                }
                partial void ComposeDesigner(SceneBuilder builder);
            }
            """);
        var modelPath = Path.Combine(directory.FullName, "scene.model.json");
        var scene = new SceneBuilder("test", "Test")
            .Node("room", "Room", NodeKind.Group)
            .Build();
        SceneJsonSerializer.Save(scene, modelPath);
        var snapshots = Path.Combine(directory.FullName, "snapshots");
        var designerPath = Path.ChangeExtension(scenePath, ".designer.cs");

        var first = RunCli("designer", "write", scenePath, "--input", modelPath, "--create", "--snapshot-dir", snapshots);
        Assert.Equal(0, first.Exit);
        Assert.Equal(string.Empty, first.Stderr);
        Assert.Contains("Written:", first.Stdout, StringComparison.Ordinal);
        var firstBytes = File.ReadAllBytes(designerPath);

        var second = RunCli("designer", "write", scenePath, "--input", modelPath, "--snapshot-dir", snapshots);
        Assert.Equal(0, second.Exit);
        Assert.Equal(string.Empty, second.Stderr);
        Assert.Equal(firstBytes, File.ReadAllBytes(designerPath));
        Assert.Single(Directory.GetFiles(snapshots, "*.designer.cs"));
    }

    [Fact]
    public void DesignerIdsWritesProvenance()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "provenance.scene.cs");
        File.WriteAllText(scenePath, """
            using GloamingLegend.SceneModel;
            public sealed partial class ProvenanceScene : SceneDefinition
            {
                public override SceneDocument Scene() => new SceneBuilder("provenance", "Provenance").Build();
                partial void ComposeDesigner(SceneBuilder builder);
            }
            """);
        File.WriteAllText(Path.ChangeExtension(scenePath, ".designer.cs"), """
            public partial class ProvenanceScene
            {
                partial void ComposeDesigner(SceneBuilder builder)
                {
                    builder.Node("designed-01", "Designed", NodeKind.Group);
                }
            }
            """);
        var modelPath = Path.Combine(directory.FullName, "model.json");
        var scene = new SceneBuilder("provenance", "Provenance")
            .Node("designed-01", "Designed", NodeKind.Group)
            .Node("hand-01", "Hand", NodeKind.Group)
            .Build();
        SceneJsonSerializer.Save(scene, modelPath);
        var outputPath = Path.Combine(directory.FullName, "ids.json");

        var result = RunCli("designer", "ids", scenePath, "--input", modelPath, "--output", outputPath);
        Assert.Equal(0, result.Exit);
        var json = File.ReadAllText(outputPath);
        Assert.Contains("\"designed-01\"", json, StringComparison.Ordinal);
        Assert.Contains("\"hand-01\"", json, StringComparison.Ordinal);
    }

    [Fact]
    public void SnapshotCreateListRestoreRoundTrips()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "snapshot.scene.cs");
        var designerPath = Path.ChangeExtension(scenePath, ".designer.cs");
        File.WriteAllText(scenePath, "scene-v1");
        File.WriteAllText(designerPath, "designer-v1");
        var root = Path.Combine(directory.FullName, "snapshots");

        var create = RunCli("snapshot", "create", scenePath, "--reason", "manual", "--root", root);
        Assert.Equal(0, create.Exit);
        var id = create.Stdout.Split('\n').First(line => line.StartsWith("Snapshot:", StringComparison.Ordinal))
            .Split(':', 2)[1].Trim();
        Assert.Contains(id, RunCli("snapshot", "list", scenePath, "--root", root).Stdout, StringComparison.Ordinal);

        File.WriteAllText(scenePath, "scene-v2");
        var restore = RunCli("snapshot", "restore", scenePath, "--snapshot", id, "--root", root);
        Assert.Equal(0, restore.Exit);
        Assert.Equal("scene-v1", File.ReadAllText(scenePath));
        Assert.Contains("Pre-restore snapshot:", restore.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void AuditAppendAndListUseProvidedLog()
    {
        using var directory = new TempDirectory();
        var artifact = Path.Combine(directory.FullName, "artifact.txt");
        File.WriteAllText(artifact, "artifact");
        var log = Path.Combine(directory.FullName, "audit.jsonl");

        var append = RunCli("audit", "append", "--task", "task-1", "--file", artifact,
            "--before-hash", "before", "--after-hash", "after", "--log", log);
        Assert.Equal(0, append.Exit);
        var list = RunCli("audit", "list", "--log", log);
        Assert.Equal(0, list.Exit);
        Assert.Contains("task-1", list.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void GuardVerifyRejectsHashMismatch()
    {
        using var directory = new TempDirectory();
        var artifact = Path.Combine(directory.FullName, "artifact.bin");
        File.WriteAllText(artifact, "artifact");
        var result = RunCli("guard", "verify", artifact, "--expected", "deadbeef");
        Assert.Equal(1, result.Exit);
        Assert.Contains("GL3202", result.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void AssetImportListAndVerify()
    {
        using var directory = new TempDirectory();
        var glb = GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
        var first = Path.Combine(directory.FullName, "first.glb");
        var second = Path.Combine(directory.FullName, "second.glb");
        File.WriteAllBytes(first, glb);
        File.WriteAllBytes(second, glb);
        var library = Path.Combine(directory.FullName, "assets", "library");

        var import = RunCli("asset", "import", first, second, "--library", library);
        Assert.Equal(0, import.Exit);
        Assert.Contains("Imported: 2", import.Stdout, StringComparison.Ordinal);
        var manifest = JsonNode.Parse(File.ReadAllText(Path.Combine(library, "assets.json")))!;
        var id = manifest["assets"]![0]!["id"]!.GetValue<string>();
        var list = RunCli("asset", "list", "--library", library);
        Assert.Equal(0, list.Exit);
        Assert.Contains(id, list.Stdout, StringComparison.Ordinal);

        var scenePath = Path.Combine(directory.FullName, "scene.json");
        SceneJsonSerializer.Save(new SceneBuilder("scene", "Scene")
            .Node("prop", "Prop", NodeKind.Mesh, node => node.External("first.glb").AssetId(id))
            .Build(), scenePath);
        var verify = RunCli("asset", "verify", scenePath, "--library", library);
        Assert.Equal(0, verify.Exit);
        Assert.Contains("Asset references OK", verify.Stdout, StringComparison.Ordinal);

        var missingPath = Path.Combine(directory.FullName, "missing.json");
        SceneJsonSerializer.Save(new SceneBuilder("missing", "Missing")
            .Node("prop", "Prop", NodeKind.Mesh, node => node
                .External("first.glb")
                .AssetId("00000000-0000-0000-0000-000000000000"))
            .Build(), missingPath);
        var missing = RunCli("asset", "verify", missingPath, "--library", library);
        Assert.Equal(1, missing.Exit);
        Assert.Contains("GL6001", missing.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void AssetOptimizeSkipsWhenToolIsMissing()
    {
        using var directory = new TempDirectory();
        var glb = GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
        var source = Path.Combine(directory.FullName, "prop.glb");
        File.WriteAllBytes(source, glb);
        var library = Path.Combine(directory.FullName, "assets", "library");
        var import = RunCli("asset", "import", source, "--library", library);
        Assert.Equal(0, import.Exit);
        var manifest = JsonNode.Parse(File.ReadAllText(Path.Combine(library, "assets.json")))!;
        var id = manifest["assets"]![0]!["id"]!.GetValue<string>();

        var optimize = RunCli("asset", "optimize", id, "--library", library);
        Assert.Equal(0, optimize.Exit);
        Assert.Contains("SKIPPED: tools/asset-optimize.mjs was not found.", optimize.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void AssetOptimizeRegistersVariantWithRepositoryTool()
    {
        if (!NodeAvailable()) return;
        using var directory = new TempDirectory();
        var tools = Path.Combine(directory.FullName, "tools");
        Directory.CreateDirectory(tools);
        File.WriteAllText(Path.Combine(tools, "asset-optimize.mjs"), """
            import { copyFileSync, mkdirSync } from "node:fs";
            import { dirname } from "node:path";
            const args = process.argv.slice(2);
            const output = args[args.indexOf("--output") + 1];
            mkdirSync(dirname(output), { recursive: true });
            copyFileSync(args[args.indexOf("--input") + 1], output);
            console.log(JSON.stringify({ profile: "web", ratio: 1 }));
            """);

        var glb = GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
        var source = Path.Combine(directory.FullName, "prop.glb");
        File.WriteAllBytes(source, glb);
        var library = Path.Combine(directory.FullName, "assets", "library");
        var import = RunCli("asset", "import", source, "--library", library);
        Assert.Equal(0, import.Exit);
        var manifest = JsonNode.Parse(File.ReadAllText(Path.Combine(library, "assets.json")))!;
        var id = manifest["assets"]![0]!["id"]!.GetValue<string>();

        var optimize = RunCli("asset", "optimize", id, "--library", library, "--profile", "web");
        Assert.Equal(0, optimize.Exit);
        Assert.Contains("Optimized:", optimize.Stdout, StringComparison.Ordinal);
        Assert.Contains($"Variant: glb/{id}/variants/web.glb", optimize.Stdout, StringComparison.Ordinal);

        var updated = JsonNode.Parse(File.ReadAllText(Path.Combine(library, "assets.json")))!;
        var variants = updated["assets"]![0]!["variants"]!.AsArray();
        Assert.Single(variants);
        Assert.Equal("web", variants[0]!["profile"]!.GetValue<string>());
        Assert.True(File.Exists(Path.Combine(library, "glb", id, "variants", "web.glb")));
    }

    [Fact]
    public void AssetTexturesReportsDuplicates()
    {
        if (!NodeAvailable()) return;
        using var directory = new TempDirectory();
        var tools = Path.Combine(directory.FullName, "tools");
        Directory.CreateDirectory(tools);
        File.WriteAllText(Path.Combine(tools, "asset-textures.mjs"), """
            import { writeFileSync } from "node:fs";
            const args = process.argv.slice(2);
            const report = args[args.indexOf("--report") + 1];
            writeFileSync(report, JSON.stringify({
              input: "x",
              maxSize: 4096,
              textures: [{ index: 0, name: "a", mimeType: "image/png", width: 32, height: 32, bytes: 10, sha256: "aa", slots: [] }],
              duplicateGroups: [{ sha256: "aa", textures: [0, 1], count: 2, reclaimableBytes: 10 }],
              warnings: [{ code: "GL8002", message: "dup", texture: 0 }],
              summary: { count: 2, totalBytes: 20, uniqueBytes: 10, duplicateGroups: 1, warningCount: 1 }
            }) + "\n");
            """);

        var glb = GltfExporter.Export(new SceneBuilder("asset", "Asset")
            .Node("box", "Box", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Build());
        var source = Path.Combine(directory.FullName, "textured.glb");
        File.WriteAllBytes(source, glb);
        var library = Path.Combine(directory.FullName, "assets", "library");
        var import = RunCli("asset", "import", source, "--library", library);
        Assert.Equal(0, import.Exit);
        var manifest = JsonNode.Parse(File.ReadAllText(Path.Combine(library, "assets.json")))!;
        var id = manifest["assets"]![0]!["id"]!.GetValue<string>();

        var textures = RunCli("asset", "textures", id, "--library", library);
        Assert.Equal(0, textures.Exit);
        Assert.Contains("Textures: 2", textures.Stdout, StringComparison.Ordinal);
        Assert.Contains("GL8002", textures.Stdout, StringComparison.Ordinal);

        var json = RunCli("asset", "textures", id, "--library", library, "--json");
        Assert.Equal(0, json.Exit);
        var report = JsonNode.Parse(json.Stdout)!;
        Assert.Equal(1, report["summary"]!["warningCount"]!.GetValue<int>());
    }

    [Fact]
    public void TemplateListAndNew()
    {
        using var directory = new TempDirectory();
        var list = RunCli("template", "list");
        Assert.Equal(0, list.Exit);
        Assert.Contains("gallery", list.Stdout, StringComparison.Ordinal);

        var target = Path.Combine(directory.FullName, "gallery.scene.json");
        var created = RunCli("template", "new", "gallery", "--output", target);
        Assert.Equal(0, created.Exit);
        Assert.True(File.Exists(target));
        Assert.Contains("Created:", created.Stdout, StringComparison.Ordinal);

        var refused = RunCli("template", "new", "gallery", "--output", target);
        Assert.Equal(1, refused.Exit);
        Assert.Contains("REFUSED", refused.Stdout, StringComparison.Ordinal);

        var forced = RunCli("template", "new", "product", "--output", target, "--force");
        Assert.Equal(0, forced.Exit);
        Assert.Contains("\"id\": \"product\"", File.ReadAllText(target), StringComparison.Ordinal);
    }

    [Fact]
    public void LintRulesReportsErrorsAndWarnings()
    {
        var scene = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "lint-scene",
            Name = "Lint Scene",
            Nodes =
            [
                new SceneNode
                {
                    Id = "box",
                    Name = "Box Thing",
                    Kind = NodeKind.Mesh,
                    MaterialId = "missing",
                    Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] },
                },
                new SceneNode { Id = "box", Name = "dup", Kind = NodeKind.Group },
            ],
            Materials = [new GloamingLegend.SceneModel.Material { Id = "unused", Name = "Unused Mat" }],
            Environment = new EnvironmentSettings(),
        };

        var diagnostics = LintRules.Analyze(scene);

        Assert.Contains(diagnostics, item => item.Code == "GL9002" && item.Severity == DiagnosticSeverity.Error);
        Assert.Contains(diagnostics, item => item.Code == "GL9001" && item.Severity == DiagnosticSeverity.Warning);
        Assert.Contains(diagnostics, item => item.Code == "GL9003" && item.Severity == DiagnosticSeverity.Warning);
    }

    [Fact]
    public void LintCliStrictFailsOnWarnings()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "lint.scene.json");
        File.WriteAllText(scenePath, """
            {
              "schemaVersion": 1,
              "id": "lint-scene",
              "name": "Lint Scene",
              "nodes": [
                {
                  "id": "box",
                  "name": "Box Thing",
                  "kind": "mesh",
                  "geometry": { "kind": "box", "size": [1, 1, 1] }
                }
              ],
              "materials": [],
              "environment": {
                "backgroundColor": [0.02, 0.022, 0.025],
                "ambientColor": [1, 1, 1],
                "ambientIntensity": 0.2
              }
            }
            """);

        var normal = RunCli("lint", scenePath);
        Assert.Equal(0, normal.Exit);
        Assert.Contains("GL9001", normal.Stdout, StringComparison.Ordinal);

        var strict = RunCli("lint", scenePath, "--strict");
        Assert.Equal(1, strict.Exit);

        var json = RunCli("lint", scenePath, "--json");
        Assert.Equal(0, json.Exit);
        Assert.Contains("GL9001", json.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void MigrateWritesCanonicalAndIsIdempotent()
    {
        using var directory = new TempDirectory();
        var source = Path.Combine(directory.FullName, "legacy.scene.json");
        File.WriteAllText(source, LegacySceneJson);
        var first = Path.Combine(directory.FullName, "first.json");
        var firstResult = RunCli("migrate", source, "--output", first);
        Assert.Equal(0, firstResult.Exit);
        Assert.Contains("\"schemaVersion\": 2", File.ReadAllText(first), StringComparison.Ordinal);

        var second = Path.Combine(directory.FullName, "second.json");
        var secondResult = RunCli("migrate", first, "--output", second);
        Assert.Equal(0, secondResult.Exit);
        Assert.Equal(File.ReadAllBytes(first), File.ReadAllBytes(second));
    }

    [Fact]
    public void MigrateInPlaceBacksUpAndRefusesExistingBackup()
    {
        using var directory = new TempDirectory();
        var source = Path.Combine(directory.FullName, "legacy.scene.json");
        File.WriteAllText(source, LegacySceneJson);
        var migrated = RunCli("migrate", source, "--in-place");
        Assert.Equal(0, migrated.Exit);
        Assert.True(File.Exists(source + ".bak"));
        Assert.Contains("\"schemaVersion\": 2", File.ReadAllText(source), StringComparison.Ordinal);

        var refused = RunCli("migrate", source, "--in-place");
        Assert.Equal(1, refused.Exit);
        Assert.Contains("REFUSED", refused.Stdout, StringComparison.Ordinal);
    }

    private const string LegacySceneJson = """
        {
          "id": "legacy-scene",
          "name": "Legacy Scene",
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

    private static bool NodeAvailable()
    {
        try
        {
            using var process = Process.Start(new ProcessStartInfo("node", "--version")
            {
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
            });
            return process is not null && process.WaitForExit(5000) && process.ExitCode == 0;
        }
        catch (Exception exception) when (exception is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            return false;
        }
    }

    [Fact]
    public void BuildRequiresOutputOption()
    {
        var (exit, _, _) = RunCli("build", SamplePath);
        Assert.Equal(2, exit);
    }

    [Fact]
    public void BuildRejectsNonGlbExtension()
    {
        var (exit, _, _) = RunCli("build", SamplePath, "--output", "scene.txt");
        Assert.Equal(2, exit);
    }

    [Fact]
    public void BuildRejectsSameInputAndOutputPath()
    {
        using var directory = new TempDirectory();
        var scene = Path.Combine(directory.FullName, "scene.glb");
        var content = InvalidSceneJson("scene");
        File.WriteAllText(scene, content);
        var (exit, _, stderr) = RunCli("build", scene, "--output", scene);
        Assert.Equal(2, exit);
        Assert.Contains("must be different", stderr, StringComparison.Ordinal);
        Assert.Equal(content, File.ReadAllText(scene));
    }

    [Fact]
    public void BuildValidationFailureLeavesNoOutput()
    {
        using var directory = new TempDirectory();
        var scene = WriteTempScene(directory.FullName, InvalidSceneJson("BAD"));
        var output = Path.Combine(directory.FullName, "out.glb");
        var (exit, _, stderr) = RunCli("build", scene, "--output", output);
        Assert.Equal(1, exit);
        Assert.Contains("GL1102", stderr, StringComparison.Ordinal);
        Assert.False(File.Exists(output));
    }

    [Fact]
    public void BuildWritesDiagnosticsFileWhenRequested()
    {
        using var directory = new TempDirectory();
        var scene = WriteTempScene(directory.FullName, InvalidSceneJson("BAD"));
        var output = Path.Combine(directory.FullName, "out.glb");
        var diagnostics = Path.Combine(directory.FullName, "diagnostics.json");
        var (exit, _, _) = RunCli("build", scene, "--output", output, "--diagnostics", diagnostics);
        Assert.Equal(1, exit);
        var content = JsonNode.Parse(File.ReadAllText(diagnostics))!.AsArray();
        Assert.Equal("GL1102", content[0]!["code"]!.GetValue<string>());
        Assert.False(File.Exists(output));
    }

    [Fact]
    public void FailedBuildPreservesPreviousSuccessfulOutput()
    {
        using var directory = new TempDirectory();
        var output = Path.Combine(directory.FullName, "out.glb");
        var (firstExit, _, _) = RunCli("build", SamplePath, "--output", output);
        Assert.Equal(0, firstExit);
        var previous = File.ReadAllBytes(output);

        var invalidScene = WriteTempScene(directory.FullName, InvalidSceneJson("BAD"));
        var (secondExit, _, _) = RunCli("build", invalidScene, "--output", output);
        Assert.Equal(1, secondExit);
        Assert.Equal(previous, File.ReadAllBytes(output));
        Assert.Empty(Directory.GetFiles(directory.FullName, "*.tmp"));
    }

    [Fact]
    public void BuildRejectsUnknownOption()
    {
        var (exit, _, _) = RunCli("build", SamplePath, "--output", "out.glb", "--watch");
        Assert.Equal(2, exit);
    }

    [Fact]
    public void InProcessBuildsAreDeterministicAcrossOutputNames()
    {
        using var directory = new TempDirectory();
        var first = Path.Combine(directory.FullName, "first.glb");
        var second = Path.Combine(directory.FullName, "second.glb");
        Assert.Equal(0, RunCli("build", SamplePath, "--output", first).Exit);
        Assert.Equal(0, RunCli("build", SamplePath, "--output", second).Exit);
        Assert.Equal(SHA256.HashData(File.ReadAllBytes(first)), SHA256.HashData(File.ReadAllBytes(second)));
    }

    [Fact]
    public void CrossProcessBuildsAreDeterministicAcrossWorkingDirectories()
    {
        var cliAssembly = LocateCliAssembly();
        using var firstDirectory = new TempDirectory();
        using var secondDirectory = new TempDirectory();

        var first = RunCliProcess(cliAssembly, firstDirectory.FullName,
            "build", SamplePath, "--output", "one.glb");
        var second = RunCliProcess(cliAssembly, secondDirectory.FullName,
            "build", SamplePath, "--output", "two.glb");

        Assert.True(first.Exit == 0, first.Stderr);
        Assert.True(second.Exit == 0, second.Stderr);

        var firstBytes = File.ReadAllBytes(Path.Combine(firstDirectory.FullName, "one.glb"));
        var secondBytes = File.ReadAllBytes(Path.Combine(secondDirectory.FullName, "two.glb"));
        Assert.Equal(Convert.ToHexString(SHA256.HashData(firstBytes)),
            Convert.ToHexString(SHA256.HashData(secondBytes)));
    }

    private static string LocateCliAssembly()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "GloamingLegend.slnx")))
        {
            directory = directory.Parent;
        }
        Assert.NotNull(directory);
        var path = Path.Combine(directory!.FullName,
            "src", "GloamingLegend.Cli", "bin", "Release", "net10.0", "gloaming.dll");
        Assert.True(File.Exists(path), $"CLI assembly not found at {path}; build the solution first.");
        return path;
    }

    private static (int Exit, string Stdout, string Stderr) RunCliProcess(
        string cliAssembly, string workingDirectory, params string[] args)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "dotnet",
            WorkingDirectory = workingDirectory,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        };
        startInfo.ArgumentList.Add("exec");
        startInfo.ArgumentList.Add(cliAssembly);
        foreach (var argument in args)
        {
            startInfo.ArgumentList.Add(argument);
        }
        using var process = Process.Start(startInfo)!;
        var stdout = process.StandardOutput.ReadToEnd();
        var stderr = process.StandardError.ReadToEnd();
        Assert.True(process.WaitForExit(60_000), "CLI process did not exit within 60 seconds.");
        return (process.ExitCode, stdout, stderr);
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-cli-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists)
            {
                Info.Delete(recursive: true);
            }
        }
    }
}