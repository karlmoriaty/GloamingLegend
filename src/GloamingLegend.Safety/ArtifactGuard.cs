// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Security.Cryptography;

namespace GloamingLegend.Safety;

public sealed class ArtifactGuardException : Exception
{
    public ArtifactGuardException(string code, string message)
        : base(message)
    {
        Code = code;
    }

    public string Code { get; }
}

public static class ArtifactGuard
{
    public static string ComputeSha256(string path)
    {
        return Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path))).ToLowerInvariant();
    }

    public static void Verify(string path, string expectedSha256)
    {
        if (!File.Exists(path))
        {
            throw new ArtifactGuardException("GL3201", $"Artifact '{path}' does not exist.");
        }
        var actual = ComputeSha256(path);
        if (!string.Equals(actual, expectedSha256, StringComparison.OrdinalIgnoreCase))
        {
            throw new ArtifactGuardException("GL3202",
                $"Artifact '{path}' hash mismatch: {actual} != {expectedSha256}.");
        }
    }
}

public static class SessionGuard
{
    public static string DefaultPath => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GloamingLegend",
        "session.lock");

    public static bool Begin(string? path = null)
    {
        path ??= DefaultPath;
        var unclean = File.Exists(path);
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(path))!);
        File.WriteAllText(path, DateTimeOffset.UtcNow.ToString("O"));
        return unclean;
    }

    public static void MarkClean(string? path = null)
    {
        path ??= DefaultPath;
        if (File.Exists(path)) File.Delete(path);
    }
}