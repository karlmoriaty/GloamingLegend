// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO.Compression;
using System.Text;
using GloamingLegend.Assets;
using Xunit;

namespace GloamingLegend.Assets.Tests;

public sealed class AssetLibrarySplatTests
{
    private static byte[] SpzBytes()
    {
        var raw = new byte[16];
        Encoding.ASCII.GetBytes("NGSP").CopyTo(raw, 0);
        using var output = new MemoryStream();
        using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, leaveOpen: true))
        {
            gzip.Write(raw);
        }
        return output.ToArray();
    }

    [Fact]
    public void ImportsPlyAndSpzUnderSplatFolderIdempotently()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-splat-library-");
        try
        {
            var plyPath = Path.Combine(directory.FullName, "cloud.ply");
            var spzPath = Path.Combine(directory.FullName, "scene.spz");
            File.WriteAllText(plyPath, "ply\nformat ascii 1.0\nelement vertex 0\nend_header\n");
            File.WriteAllBytes(spzPath, SpzBytes());
            var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));

            var imported = library.ImportSplats([plyPath, spzPath]);
            Assert.Equal(2, imported.Count);
            Assert.Contains(imported, item => item.Kind == "ply" && item.Name == "cloud" && item.RelativePath.StartsWith("splat/", StringComparison.Ordinal));
            Assert.Contains(imported, item => item.Kind == "spz" && item.Name == "scene" && item.RelativePath.StartsWith("splat/", StringComparison.Ordinal));
            foreach (var record in imported)
            {
                var resolved = library.ResolvePath(record.Id);
                Assert.NotNull(resolved);
                Assert.True(File.Exists(resolved));
            }
            var manifest = File.ReadAllBytes(library.ManifestPath);

            var again = library.ImportSplats([plyPath, spzPath]);
            Assert.Equal(2, again.Count);
            Assert.Equal(2, library.Load().Count);
            Assert.Equal(manifest, File.ReadAllBytes(library.ManifestPath));
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }

    [Fact]
    public void RejectsInvalidSplatInputs()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-splat-invalid-");
        try
        {
            var library = new AssetLibrary(Path.Combine(directory.FullName, "assets", "library"));
            var badPly = Path.Combine(directory.FullName, "bad.ply");
            var badSpz = Path.Combine(directory.FullName, "bad.spz");
            var wrongMagic = Path.Combine(directory.FullName, "wrong.spz");
            var wrongExtension = Path.Combine(directory.FullName, "asset.bin");
            File.WriteAllText(badPly, "not a ply file");
            File.WriteAllText(badSpz, "not gzip");
            File.WriteAllBytes(wrongMagic, [0x1f, 0x8b, 0x08, 0x00]);
            File.WriteAllText(wrongExtension, "binary");

            Assert.Equal("GL6002", Assert.Throws<AssetException>(() => library.ImportSplats([badPly])).Code);
            Assert.Equal("GL6002", Assert.Throws<AssetException>(() => library.ImportSplats([badSpz])).Code);
            Assert.Equal("GL6002", Assert.Throws<AssetException>(() => library.ImportSplats([wrongMagic])).Code);
            Assert.Equal("GL6002", Assert.Throws<AssetException>(() => library.ImportSplats([wrongExtension])).Code);
            Assert.Equal("GL6002", Assert.Throws<AssetException>(() => library.ImportSplats([Path.Combine(directory.FullName, "missing.ply")])).Code);
            var raw = Encoding.ASCII.GetBytes("NOPE");
            using var compressed = new MemoryStream();
            using (var gzip = new GZipStream(compressed, CompressionLevel.SmallestSize, leaveOpen: true))
            {
                gzip.Write(raw);
            }
            var nopeSpz = Path.Combine(directory.FullName, "nope.spz");
            File.WriteAllBytes(nopeSpz, compressed.ToArray());
            Assert.Equal("GL6002", Assert.Throws<AssetException>(() => library.ImportSplats([nopeSpz])).Code);
            Assert.Empty(library.Load());
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }
}
