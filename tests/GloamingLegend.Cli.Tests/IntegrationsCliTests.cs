// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
using GloamingLegend.Cli;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class IntegrationsCliTests
{
    private static string CatalogPath
    {
        get
        {
            var directory = new DirectoryInfo(AppContext.BaseDirectory);
            while (directory is not null)
            {
                var candidate = Path.Combine(directory.FullName, "integrations", "catalog.json");
                if (File.Exists(candidate)) return candidate;
                directory = directory.Parent;
            }
            throw new InvalidOperationException("integrations/catalog.json was not found above the test binary.");
        }
    }

    private static (int Exit, string Stdout, string Stderr) RunCli(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(args, stdout, stderr);
        return (exit, stdout.ToString(), stderr.ToString());
    }

    [Fact]
    public void CatalogListsAndShowsReviewedIntegrations()
    {
        var list = RunCli("integrations", "list", "--catalog", CatalogPath);
        Assert.Equal(0, list.Exit);
        Assert.Contains("blender-nefr", list.Stdout, StringComparison.Ordinal);
        Assert.Contains("mcp-for-blender", list.Stdout, StringComparison.Ordinal);
        Assert.Contains("poly-haven", list.Stdout, StringComparison.Ordinal);
        Assert.Contains("ambientcg", list.Stdout, StringComparison.Ordinal);
        Assert.Contains("bundled=no", list.Stdout, StringComparison.Ordinal);

        var json = RunCli("integrations", "list", "--json", "--catalog", CatalogPath);
        Assert.Equal(0, json.Exit);
        var root = JsonNode.Parse(json.Stdout)!.AsObject();
        Assert.Equal(1, root["schemaVersion"]!.GetValue<int>());
        Assert.True(root["integrations"]!.AsArray().Count >= 4);

        var show = RunCli("integrations", "show", "mcp-for-blender", "--json", "--catalog", CatalogPath);
        Assert.Equal(0, show.Exit);
        var entry = JsonNode.Parse(show.Stdout)!.AsObject();
        Assert.Equal("external-mcp", entry["type"]!.GetValue<string>());
        Assert.Equal("GPL-3.0", entry["license"]!.GetValue<string>());
        Assert.False(entry["bundled"]!.GetValue<bool>());
        Assert.Equal(40, entry["pinnedCommit"]!.GetValue<string>().Length);

        var text = RunCli("integrations", "show", "blender-nefr", "--catalog", CatalogPath);
        Assert.Equal(0, text.Exit);
        Assert.Contains("Integration: blender-nefr", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("License: MIT", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("Recipe: nerf-capture", text.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void VerifyPassesForCatalogAndRejectsUnknownIds()
    {
        var verify = RunCli("integrations", "verify", "--catalog", CatalogPath);
        Assert.Equal(0, verify.Exit);
        Assert.Contains("Integrations verified: 4", verify.Stdout, StringComparison.Ordinal);

        var missing = RunCli("integrations", "show", "missing-tool", "--catalog", CatalogPath);
        Assert.Equal(2, missing.Exit);
        Assert.Contains("Unknown integration 'missing-tool'", missing.Stderr, StringComparison.Ordinal);

        var badCommand = RunCli("integrations", "explode", "--catalog", CatalogPath);
        Assert.Equal(2, badCommand.Exit);
        Assert.Contains("Unknown integrations command", badCommand.Stderr, StringComparison.Ordinal);

        var missingId = RunCli("integrations", "show", "--catalog", CatalogPath);
        Assert.Equal(2, missingId.Exit);
        Assert.Contains("requires an integration id", missingId.Stderr, StringComparison.Ordinal);

        var missingCatalog = RunCli("integrations", "list", "--catalog", Path.Combine(Path.GetTempPath(), "missing-catalog.json"));
        Assert.Equal(2, missingCatalog.Exit);
        Assert.Contains("GL2001", missingCatalog.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void VerifyReportsGovernanceViolations()
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-integrations-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        try
        {
            var catalog = Path.Combine(directory, "catalog.json");
            File.WriteAllText(catalog, """
                {
                  "schemaVersion": 1,
                  "integrations": [
                    {
                      "id": "Bad ID",
                      "name": "Bad",
                      "type": "external-mcp",
                      "sourceUrl": "ftp://example.com/tool",
                      "license": "GPL-3.0",
                      "installTarget": "vendored",
                      "network": "none",
                      "bundled": true
                    },
                    {
                      "id": "bad-id",
                      "name": "Duplicate",
                      "type": "unknown-kind",
                      "sourceUrl": "https://example.com/tool",
                      "license": "MIT",
                      "installTarget": "external",
                      "network": "none",
                      "bundled": false
                    },
                    {
                      "id": "bad-id",
                      "name": "Missing fields",
                      "type": "blender-addon",
                      "sourceUrl": "https://example.com/addon",
                      "license": "MIT",
                      "installTarget": ".blender-profile",
                      "network": "install",
                      "bundled": true
                    }
                  ]
                }
                """);
            var result = RunCli("integrations", "verify", "--catalog", catalog);
            Assert.Equal(1, result.Exit);
            Assert.Contains("GPL-licensed tools must not be bundled", result.Stderr, StringComparison.Ordinal);
            Assert.Contains("id must match lowercase stable-id format", result.Stderr, StringComparison.Ordinal);
            Assert.Contains("duplicate integration id", result.Stderr, StringComparison.Ordinal);
            Assert.Contains("unsupported type 'unknown-kind'", result.Stderr, StringComparison.Ordinal);
            Assert.Contains("sourceUrl must be an absolute http(s) URL", result.Stderr, StringComparison.Ordinal);
            Assert.Contains("tool entries require pinnedCommit or pinnedVersion", result.Stderr, StringComparison.Ordinal);
            Assert.Contains("Integration catalog invalid", result.Stderr, StringComparison.Ordinal);
        }
        finally
        {
            Directory.Delete(directory, recursive: true);
        }
    }
}
