// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO.Compression;
using System.Text;
using GloamingLegend.Cli;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class AssetsSplatCliTests
{
    private static (int Exit, string Stdout, string Stderr) RunCli(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(args, stdout, stderr);
        return (exit, stdout.ToString(), stderr.ToString());
    }

    [Fact]
    public void ImportSplatRegistersAssetsAndListsThem()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-splat-cli-");
        try
        {
            var ply = Path.Combine(directory.FullName, "toy.ply");
            var spz = Path.Combine(directory.FullName, "gift.spz");
            File.WriteAllText(ply, "ply\nformat ascii 1.0\nend_header\n");
            var raw = new byte[16];
            Encoding.ASCII.GetBytes("NGSP").CopyTo(raw, 0);
            using (var output = new MemoryStream())
            {
                using (var gzip = new GZipStream(output, CompressionLevel.SmallestSize, leaveOpen: true))
                {
                    gzip.Write(raw);
                }
                File.WriteAllBytes(spz, output.ToArray());
            }
            var library = Path.Combine(directory.FullName, "library");

            var import = RunCli("asset", "import-splat", ply, spz, "--library", library);
            Assert.Equal(0, import.Exit);
            Assert.Equal(string.Empty, import.Stderr);
            Assert.Contains("Imported: 2", import.Stdout, StringComparison.Ordinal);
            Assert.Contains("toy  ply", import.Stdout, StringComparison.Ordinal);
            Assert.Contains("gift  spz", import.Stdout, StringComparison.Ordinal);
            Assert.Contains("splat/", import.Stdout, StringComparison.Ordinal);

            var list = RunCli("asset", "list", "--library", library);
            Assert.Equal(0, list.Exit);
            Assert.Contains("toy  ply", list.Stdout, StringComparison.Ordinal);
            Assert.Contains("gift  spz", list.Stdout, StringComparison.Ordinal);
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }

    [Fact]
    public void ImportSplatRejectsBadFilesAndMissingArguments()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-splat-cli-bad-");
        try
        {
            var library = Path.Combine(directory.FullName, "library");
            var badPly = Path.Combine(directory.FullName, "bad.ply");
            File.WriteAllText(badPly, "nope");
            var bad = RunCli("asset", "import-splat", badPly, "--library", library);
            Assert.Equal(1, bad.Exit);
            Assert.Contains("GL6002", bad.Stderr, StringComparison.Ordinal);

            var empty = RunCli("asset", "import-splat", "--library", library);
            Assert.Equal(2, empty.Exit);
            Assert.Contains("PLY/SPZ", empty.Stderr, StringComparison.Ordinal);
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }
}
