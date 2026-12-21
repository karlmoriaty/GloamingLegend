// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO.Compression;
using System.Security.Cryptography;
using GloamingLegend.Blender;
using Xunit;

namespace GloamingLegend.Blender.Tests;

public sealed class BlenderManagedTests
{
    [Fact]
    public void PlanBuildsOfficialDownloadUrlAndValidatesInputs()
    {
        var plan = BlenderManagedInstaller.Plan("4.5.10", "managed-root", new string('A', 64));
        Assert.Equal("4.5.10", plan.Version);
        Assert.Equal(
            "https://download.blender.org/release/Blender4.5/blender-4.5.10-windows-x64.zip",
            plan.Url);
        Assert.Equal(Path.Combine(Path.GetFullPath("managed-root"), "4.5.10"), plan.TargetDirectory);
        Assert.Equal(new string('a', 64), plan.Sha256);

        var unpinned = BlenderManagedInstaller.Plan("4.5");
        Assert.Equal("https://download.blender.org/release/Blender4.5/blender-4.5-windows-x64.zip", unpinned.Url);
        Assert.Null(unpinned.Sha256);

        Assert.Throws<ArgumentException>(() => BlenderManagedInstaller.Plan("4.5-beta"));
        Assert.Throws<ArgumentException>(() => BlenderManagedInstaller.Plan(""));
        Assert.Throws<ArgumentException>(() => BlenderManagedInstaller.Plan("4.5.10", sha256: "xyz"));
    }

    [Fact]
    public async Task InstallDownloadsExtractsAndReusesExistingInstallation()
    {
        using var temp = new TempDirectory();
        var archive = BuildZip(new Dictionary<string, byte[]>
        {
            ["blender-4.5.10-windows-x64/blender.exe"] = "fake-blender"u8.ToArray(),
            ["blender-4.5.10-windows-x64/readme.txt"] = "readme"u8.ToArray(),
        });
        var hash = Convert.ToHexString(SHA256.HashData(archive)).ToLowerInvariant();
        var plan = BlenderManagedInstaller.Plan("4.5.10", temp.FullName, hash);
        var downloads = 0;

        var executable = await BlenderManagedInstaller.InstallAsync(plan, (url, _) =>
        {
            downloads++;
            Assert.Equal(plan.Url, url);
            return Task.FromResult<Stream>(new MemoryStream(archive));
        });

        Assert.Equal(1, downloads);
        Assert.Equal(
            Path.Combine(plan.TargetDirectory, "blender-4.5.10-windows-x64", "blender.exe"),
            executable);
        Assert.True(File.Exists(executable));
        Assert.Equal("fake-blender", File.ReadAllText(executable));
        Assert.Empty(Directory.GetFiles(plan.TargetDirectory, "*.zip"));

        var reused = await BlenderManagedInstaller.InstallAsync(plan, (_, _) =>
            throw new InvalidOperationException("download should not run for an existing installation"));
        Assert.Equal(executable, reused);
        Assert.Equal(1, downloads);
    }

    [Fact]
    public async Task InstallRejectsShaMismatchAndLeavesNoExecutable()
    {
        using var temp = new TempDirectory();
        var archive = BuildZip(new Dictionary<string, byte[]> { ["blender.exe"] = "fake"u8.ToArray() });
        var plan = BlenderManagedInstaller.Plan("4.5.10", temp.FullName, new string('0', 64));

        var exception = await Assert.ThrowsAsync<BlenderInstallException>(() =>
            BlenderManagedInstaller.InstallAsync(plan, (_, _) => Task.FromResult<Stream>(new MemoryStream(archive))));
        Assert.Equal("BL7011", exception.Code);
        Assert.Null(BlenderLocator.FindManagedExecutable(plan.TargetDirectory));
        Assert.Empty(Directory.GetFiles(plan.TargetDirectory, "*.zip"));
    }

    [Fact]
    public async Task InstallRejectsInvalidArchiveAndArchivesWithoutBlender()
    {
        using var temp = new TempDirectory();
        var plan = BlenderManagedInstaller.Plan("4.5.10", temp.FullName);
        var invalid = await Assert.ThrowsAsync<BlenderInstallException>(() =>
            BlenderManagedInstaller.InstallAsync(plan, (_, _) => Task.FromResult<Stream>(new MemoryStream("not a zip"u8.ToArray()))));
        Assert.Equal("BL7012", invalid.Code);

        var noExecutable = BuildZip(new Dictionary<string, byte[]> { ["readme.txt"] = "missing"u8.ToArray() });
        var missing = await Assert.ThrowsAsync<BlenderInstallException>(() =>
            BlenderManagedInstaller.InstallAsync(plan, (_, _) => Task.FromResult<Stream>(new MemoryStream(noExecutable))));
        Assert.Equal("BL7012", missing.Code);
        Assert.Null(BlenderLocator.FindManagedExecutable(plan.TargetDirectory));
    }

    [Fact]
    public void ManagedLocatorFindsNestedExecutablesAcrossVersions()
    {
        using var temp = new TempDirectory();
        var oldExe = Path.Combine(temp.FullName, "4.4.0", "blender-4.4.0-windows-x64", "blender.exe");
        var newExe = Path.Combine(temp.FullName, "4.5.10", "blender-4.5.10-windows-x64", "blender.exe");
        Directory.CreateDirectory(Path.GetDirectoryName(oldExe)!);
        Directory.CreateDirectory(Path.GetDirectoryName(newExe)!);
        File.WriteAllText(oldExe, string.Empty);
        File.WriteAllText(newExe, string.Empty);
        Directory.CreateDirectory(Path.Combine(temp.FullName, "4.6.0"));

        var executables = BlenderLocator.FindManaged(temp.FullName);
        Assert.Equal([Path.GetFullPath(newExe), Path.GetFullPath(oldExe)], executables);
        Assert.Equal(Path.GetFullPath(newExe), BlenderLocator.FindManagedExecutable(Path.Combine(temp.FullName, "4.5.10")));
        Assert.Null(BlenderLocator.FindManagedExecutable(Path.Combine(temp.FullName, "4.6.0")));
        Assert.Equal(Path.GetFullPath(temp.FullName), BlenderLocator.ManagedRoot(temp.FullName));
    }

    [Fact]
    public void ProfileKeepsBlenderUserDataInsideProjectDirectory()
    {
        using var temp = new TempDirectory();
        var project = Path.Combine(temp.FullName, "project");
        var root = BlenderProfile.ResolveRoot(project);
        Assert.Equal(Path.Combine(Path.GetFullPath(project), ".blender-profile"), root);
        Assert.Equal(
            Path.Combine(Path.GetFullPath(temp.FullName), "explicit-profile"),
            BlenderProfile.ResolveRoot(project, Path.Combine(temp.FullName, "explicit-profile")));

        BlenderProfile.EnsureDirectories(root);
        foreach (var subdirectory in new[] { "scripts", "config", "extensions", "datafiles" })
        {
            Assert.True(Directory.Exists(Path.Combine(root, subdirectory)));
        }
        var environment = BlenderProfile.BuildEnvironment(root);
        Assert.Equal(Path.Combine(root, "scripts"), environment["BLENDER_USER_SCRIPTS"]);
        Assert.Equal(Path.Combine(root, "config"), environment["BLENDER_USER_CONFIG"]);
        Assert.Equal(Path.Combine(root, "extensions"), environment["BLENDER_USER_EXTENSIONS"]);
        Assert.Equal(Path.Combine(root, "datafiles"), environment["BLENDER_USER_DATAFILES"]);
    }

    private static byte[] BuildZip(IReadOnlyDictionary<string, byte[]> entries)
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, content) in entries)
            {
                var entry = archive.CreateEntry(name);
                using var entryStream = entry.Open();
                entryStream.Write(content);
            }
        }
        return stream.ToArray();
    }

    private sealed class TempDirectory : IDisposable
    {
        public TempDirectory()
        {
            Info = Directory.CreateTempSubdirectory("gloaming-blender-managed-");
        }

        private DirectoryInfo Info { get; }

        public string FullName => Info.FullName;

        public void Dispose()
        {
            if (Info.Exists) Info.Delete(recursive: true);
        }
    }
}
