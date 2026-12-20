using System.Runtime.InteropServices;
using GloamingLegend.Designer;
using GloamingLegend.SceneModel;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Xunit;

namespace GloamingLegend.Designer.Tests;

public sealed class DesignerWriterTests
{
    [Fact]
    public void WriteIsIdempotentAndCreatesSnapshotOnSecondWrite()
    {
        using var directory = new TempDirectory();
        var scenePath = WriteScene(directory.FullName);
        var document = CreateDocument();
        var snapshotDirectory = Path.Combine(directory.FullName, "snapshots");

        var first = DesignerWriter.Write(scenePath, document,
            new DesignerWriterOptions { SnapshotDirectory = snapshotDirectory, AllowCreate = true });
        Assert.True(File.Exists(first.FilePath));
        Assert.Equal(2, first.NodeCount);
        Assert.Equal(1, first.MaterialCount);
        Assert.Null(first.SnapshotPath);
        var firstBytes = File.ReadAllBytes(first.FilePath);

        var second = DesignerWriter.Write(scenePath, document,
            new DesignerWriterOptions { SnapshotDirectory = snapshotDirectory });
        Assert.Equal(firstBytes, File.ReadAllBytes(second.FilePath));
        Assert.NotNull(second.SnapshotPath);
        Assert.True(File.Exists(second.SnapshotPath));
    }

    [Fact]
    public void WriteRejectsHashMismatchAndPreservesFile()
    {
        using var directory = new TempDirectory();
        var scenePath = WriteScene(directory.FullName);
        var document = CreateDocument();
        var result = DesignerWriter.Write(scenePath, document,
            new DesignerWriterOptions { SnapshotDirectory = Path.Combine(directory.FullName, "snapshots"), AllowCreate = true });
        File.AppendAllText(result.FilePath, "\n// tampered\n");
        var tampered = File.ReadAllText(result.FilePath);

        var exception = Assert.Throws<DesignerWriteException>(() =>
            DesignerWriter.Write(scenePath, document, new DesignerWriterOptions
            {
                SnapshotDirectory = Path.Combine(directory.FullName, "snapshots"),
            }));
        Assert.Equal("GL3001", exception.Code);
        Assert.Equal(tampered, File.ReadAllText(result.FilePath));
    }

    [Fact]
    public void WriteRejectsSceneWithoutDesignerTemplate()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "plain.scene.cs");
        File.WriteAllText(scenePath, """
            using GloamingLegend.SceneModel;
            public sealed class PlainScene : SceneDefinition
            {
                public override SceneDocument Scene() => new SceneBuilder("plain", "Plain").Build();
            }
            """);
        var exception = Assert.Throws<DesignerWriteException>(() =>
            DesignerWriter.Write(scenePath, CreateDocument(), new DesignerWriterOptions { AllowCreate = true }));
        Assert.Equal("GL3003", exception.Code);
    }

    [Fact]
    public void GeneratedDesignerCompilesWithSceneTemplate()
    {
        using var directory = new TempDirectory();
        var scenePath = WriteScene(directory.FullName);
        var result = DesignerWriter.Write(scenePath, CreateDocument(),
            new DesignerWriterOptions { SnapshotDirectory = Path.Combine(directory.FullName, "snapshots"), AllowCreate = true });

        var trees = new[]
        {
            CSharpSyntaxTree.ParseText(File.ReadAllText(scenePath)),
            CSharpSyntaxTree.ParseText(File.ReadAllText(result.FilePath)),
        };
        var references = new[]
        {
            MetadataReference.CreateFromFile(typeof(object).Assembly.Location),
            MetadataReference.CreateFromFile(typeof(SceneBuilder).Assembly.Location),
            MetadataReference.CreateFromFile(typeof(System.Numerics.Vector3).Assembly.Location),
            MetadataReference.CreateFromFile(Path.Combine(RuntimeEnvironment.GetRuntimeDirectory(), "System.Runtime.dll")),
        };
        var compilation = CSharpCompilation.Create(
            "designer-test",
            trees,
            references,
            new CSharpCompilationOptions(OutputKind.DynamicallyLinkedLibrary));
        var errors = compilation.GetDiagnostics()
            .Where(diagnostic => diagnostic.Severity == Microsoft.CodeAnalysis.DiagnosticSeverity.Error)
            .ToArray();
        Assert.Empty(errors);
        Assert.Contains("builder.Node(\"chair\"", File.ReadAllText(result.FilePath), StringComparison.Ordinal);
        Assert.Contains("builder.Node(\"room\"", File.ReadAllText(result.FilePath), StringComparison.Ordinal);
    }

    [Fact]
    public void InspectorReadsDesignerIdsAndClassifiesHandwrittenNodesOpaque()
    {
        using var directory = new TempDirectory();
        var scenePath = Path.Combine(directory.FullName, "procedural.scene.cs");
        File.WriteAllText(scenePath, "// scene");
        File.WriteAllText(Path.ChangeExtension(scenePath, ".designer.cs"), """
            public partial class ProceduralScene
            {
                partial void ComposeDesigner(SceneBuilder builder)
                {
                    builder.Node("designed-01", "Designed", NodeKind.Group);
                }
            }
            """);
        var document = new SceneBuilder("procedural", "Procedural")
            .Node("designed-01", "Designed", NodeKind.Group)
            .Node("hand-root", "Hand Root", NodeKind.Group)
            .Node("proc-0", "Proc", NodeKind.Mesh, node => node.Parent("hand-root").Box(1, 1, 1))
            .Build();

        var provenance = DesignerFileInspector.Inspect(scenePath, document);
        Assert.Contains("designed-01", provenance.DesignerNodeIds);
        Assert.DoesNotContain("hand-root", provenance.DesignerNodeIds);
        Assert.Contains("hand-root", provenance.OpaqueNodeIds);
        Assert.Contains("proc-0", provenance.OpaqueNodeIds);
        Assert.DoesNotContain("designed-01", provenance.OpaqueNodeIds);
    }

    private static string WriteScene(string directory)
    {
        var scenePath = Path.Combine(directory, "test.scene.cs");
        File.WriteAllText(scenePath, """
            using GloamingLegend.SceneModel;
            namespace TestScenes;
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
        return scenePath;
    }

    [Fact]
    public void WriteEmitsAllMaterialProperties()
    {
        using var directory = new TempDirectory();
        var scenePath = WriteScene(directory.FullName);
        var document = new SceneBuilder("test", "Test")
            .Material("linen", "Linen", material => material
                .BaseColor(0.2, 0.3, 0.4, 1)
                .Metallic(0.5)
                .Roughness(0.7)
                .Emissive(0.1, 0.2, 0.3)
                .DoubleSided()
                .AlphaMode(AlphaMode.Mask)
                .AlphaCutoff(0.25))
            .Node("room", "Room", NodeKind.Group)
            .Node("chair", "Chair", NodeKind.Mesh, node => node.Parent("room").Box(1, 1, 1).Material("linen"))
            .Build();

        var result = DesignerWriter.Write(scenePath, document, new DesignerWriterOptions
        {
            SnapshotDirectory = Path.Combine(directory.FullName, "snapshots"),
            AllowCreate = true,
        });

        var text = File.ReadAllText(result.FilePath);
        Assert.Contains("BaseColor(", text, StringComparison.Ordinal);
        Assert.Contains("Metallic(0.5d)", text, StringComparison.Ordinal);
        Assert.Contains("Roughness(0.7d)", text, StringComparison.Ordinal);
        Assert.Contains("Emissive(", text, StringComparison.Ordinal);
        Assert.Contains("DoubleSided()", text, StringComparison.Ordinal);
        Assert.Contains("AlphaMode(AlphaMode.Mask)", text, StringComparison.Ordinal);
        Assert.Contains("AlphaCutoff(0.25d)", text, StringComparison.Ordinal);
    }

    private static SceneDocument CreateDocument()
    {
        return new SceneBuilder("test", "Test")
            .Material("linen", "Linen", material => material.BaseColor(0.6, 0.5, 0.4, 1).Roughness(0.8))
            .Node("room", "Room", NodeKind.Group)
            .Node("chair", "Chair", NodeKind.Mesh, node => node
                .Parent("room")
                .Position(1, 0.5, 2)
                .Box(1, 1, 1)
                .Material("linen"))
            .Build();
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-designer-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}