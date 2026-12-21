// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.RegularExpressions;

namespace GloamingLegend.Blender;

public sealed record BlenderInstallPlan(string Version, string Url, string TargetDirectory, string? Sha256);

public sealed class BlenderInstallException(string code, string message, Exception? innerException = null)
    : Exception(message, innerException)
{
    public string Code { get; } = code;
}

public static partial class BlenderManagedInstaller
{
    [GeneratedRegex(@"^\d+\.\d+(\.\d+)?$", RegexOptions.CultureInvariant)]
    private static partial Regex VersionPattern();

    public static BlenderInstallPlan Plan(string version, string? managedRoot = null, string? sha256 = null)
    {
        if (string.IsNullOrWhiteSpace(version) || !VersionPattern().IsMatch(version))
        {
            throw new ArgumentException($"Invalid Blender version '{version}'; expected <major>.<minor>[.<patch>].");
        }
        if (sha256 is not null && (sha256.Length != 64 || !sha256.All(Uri.IsHexDigit)))
        {
            throw new ArgumentException("--sha256 must be a 64 character hex digest.");
        }
        var parts = version.Split('.');
        var series = $"{parts[0]}.{parts[1]}";
        var root = BlenderLocator.ManagedRoot(managedRoot);
        return new BlenderInstallPlan(
            version,
            $"https://download.blender.org/release/Blender{series}/blender-{version}-windows-x64.zip",
            Path.Combine(root, version),
            sha256?.ToLowerInvariant());
    }

    /// <summary>
    /// Downloads and extracts the official Blender zip into the managed target directory.
    /// Existing installations are reused; archives with a supplied SHA-256 must match byte-for-byte.
    /// </summary>
    public static async Task<string> InstallAsync(
        BlenderInstallPlan plan,
        Func<string, CancellationToken, Task<Stream>> download,
        CancellationToken cancellationToken = default)
    {
        var existing = BlenderLocator.FindManagedExecutable(plan.TargetDirectory);
        if (existing is not null) return existing;
        Directory.CreateDirectory(plan.TargetDirectory);
        var archive = Path.Combine(plan.TargetDirectory, $"download-{Guid.NewGuid():N}.zip");
        try
        {
            await using (var source = await download(plan.Url, cancellationToken))
            await using (var destination = File.Create(archive))
            {
                await source.CopyToAsync(destination, cancellationToken);
            }

            await using (var stream = File.OpenRead(archive))
            {
                var actual = Convert.ToHexString(await SHA256.HashDataAsync(stream, cancellationToken)).ToLowerInvariant();
                if (plan.Sha256 is not null && !string.Equals(actual, plan.Sha256, StringComparison.OrdinalIgnoreCase))
                {
                    throw new BlenderInstallException(
                        "BL7011",
                        $"Blender archive SHA-256 mismatch: expected {plan.Sha256}, got {actual}.");
                }
            }

            var staging = Path.Combine(plan.TargetDirectory, ".staging-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(staging);
            try
            {
                ZipFile.ExtractToDirectory(archive, staging);
                if (BlenderLocator.FindManagedExecutable(staging) is null)
                {
                    throw new BlenderInstallException("BL7012", "Downloaded Blender archive does not contain blender.exe.");
                }
                foreach (var entry in Directory.EnumerateFileSystemEntries(staging))
                {
                    var destination = Path.Combine(plan.TargetDirectory, Path.GetFileName(entry));
                    if (Directory.Exists(entry)) Directory.Move(entry, destination);
                    else File.Move(entry, destination);
                }
            }
            finally
            {
                if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true);
            }

            return BlenderLocator.FindManagedExecutable(plan.TargetDirectory)
                ?? throw new BlenderInstallException("BL7012", "Extracted Blender archive does not contain blender.exe.");
        }
        catch (InvalidDataException exception)
        {
            throw new BlenderInstallException("BL7012", "Downloaded Blender archive is not a valid zip file.", exception);
        }
        finally
        {
            if (File.Exists(archive)) File.Delete(archive);
        }
    }
}
