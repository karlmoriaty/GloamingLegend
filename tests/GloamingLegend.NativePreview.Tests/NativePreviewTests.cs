using GloamingLegend.Gltf;
using GloamingLegend.NativePreview;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.NativePreview.Tests;

public sealed class NativePreviewTests
{
    [Fact]
    public void LoadsExportedBoxIntoNativeMesh()
    {
        using var directory = new TempDirectory();
        var scene = new SceneBuilder("native-test", "Native Test")
            .Material("linen", "Linen", material => material.BaseColor(0.6, 0.5, 0.4, 1).Roughness(0.8))
            .Node("room", "Room", NodeKind.Mesh, node => node.Box(1, 1, 1).Material("linen"))
            .Build();
        var path = Path.Combine(directory.FullName, "scene.glb");
        File.WriteAllBytes(path, GltfExporter.Export(scene));

        var native = GlbSceneLoader.Load(path);
        var mesh = Assert.Single(native.Meshes);
        Assert.Equal(12, native.TriangleCount);
        Assert.True(mesh.BaseColor.X > 0.5f);
        Assert.NotEmpty(native.Lights);
    }

    [Fact]
    public void BenchmarkMeetsTwoHundredThousandTriangles()
    {
        var scene = NativeBenchmark.Create();
        Assert.True(scene.TriangleCount >= 200_000, $"triangles={scene.TriangleCount}");
        Assert.Single(scene.Meshes);
    }

    [Fact]
    public void PngWriterWritesValidSignatureAndDimensions()
    {
        using var directory = new TempDirectory();
        var path = Path.Combine(directory.FullName, "image.png");
        PngWriter.Write(path, 2, 2, new byte[16]);
        var bytes = File.ReadAllBytes(path);
        Assert.Equal(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }, bytes[..8]);
        Assert.Equal(2u, System.Buffers.Binary.BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(16, 4)));
        Assert.Equal(2u, System.Buffers.Binary.BinaryPrimitives.ReadUInt32BigEndian(bytes.AsSpan(20, 4)));
    }

    [Fact]
    public void LoadsGlbCameraFromScene()
    {
        using var directory = new TempDirectory();
        var scene = new SceneBuilder("native-camera", "Native Camera")
            .Node("room", "Room", NodeKind.Mesh, node => node.Box(1, 1, 1))
            .Node("camera-main", "Camera", NodeKind.Camera, node => node
                .Position(1, 2, 3)
                .PerspectiveCamera(MathF.PI / 3, 0.1, 100))
            .Build();
        var path = Path.Combine(directory.FullName, "camera.glb");
        File.WriteAllBytes(path, GltfExporter.Export(scene));

        var native = GlbSceneLoader.Load(path);
        Assert.False(native.Camera.Orthographic);
        Assert.InRange(native.Camera.Position.X, 0.9f, 1.1f);
        Assert.InRange(native.Camera.Position.Y, 1.9f, 2.1f);
    }

    [Fact]
    public void CapturesStandalonePngFromHiddenWindow()
    {
        using var directory = new TempDirectory();
        var scene = new SceneBuilder("native-capture", "Native Capture")
            .Node("room", "Room", NodeKind.Mesh, node => node.Box(2, 1, 2))
            .Build();
        var glbPath = Path.Combine(directory.FullName, "scene.glb");
        File.WriteAllBytes(glbPath, GltfExporter.Export(scene));
        var outputPath = Path.Combine(directory.FullName, "native.png");

        var result = NativePreviewCapture.Capture(glbPath, outputPath, 320, 180);

        Assert.True(File.Exists(outputPath));
        Assert.Equal("native.png", Path.GetFileName(result.Path));
        Assert.Equal(320, result.Width);
        Assert.Equal(180, result.Height);
        Assert.Equal(1, result.DrawCalls);
        Assert.Equal(12, result.Triangles);
        var bytes = File.ReadAllBytes(outputPath);
        Assert.Equal(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }, bytes[..8]);
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-native-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}