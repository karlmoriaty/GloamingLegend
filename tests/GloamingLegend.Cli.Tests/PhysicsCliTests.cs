// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
using GloamingLegend.Cli;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class PhysicsCliTests
{
    private const string Replay = """
    {
      "version": 1,
      "fixedDeltaSeconds": 0.016666668,
      "steps": 120,
      "gravity": { "x": 0, "y": -9.81, "z": 0 },
      "bodies": [
        { "shape": "plane", "motion": "static", "params": [], "position": { "x": 0, "y": 0, "z": 0 } },
        { "shape": "sphere", "motion": "dynamic", "params": [0.5], "position": { "x": 0, "y": 2, "z": 0 } }
      ],
      "commands": [
        { "step": 0, "kind": "setVelocity", "body": 1, "value": { "x": 0.5, "y": 0, "z": 0 } }
      ]
    }
    """;

    private static (int Exit, string Stdout, string Stderr) RunCli(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(args, stdout, stderr);
        return (exit, stdout.ToString(), stderr.ToString());
    }

    private static string TempFile(string name, string content)
    {
        var directory = Path.Combine(Path.GetTempPath(), "gloaming-physics-cli-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, name);
        File.WriteAllText(path, content);
        return path;
    }

    [Fact]
    public void SimulateReportsDeterministicHashAndWritesResultJson()
    {
        var input = TempFile("replay.json", Replay);
        var output = Path.Combine(Path.GetDirectoryName(input)!, "result.json");
        var run = RunCli("physics", "simulate", input, "--json", "--output", output);
        Assert.Equal(0, run.Exit);
        Assert.Equal(string.Empty, run.Stderr);
        var payload = JsonNode.Parse(run.Stdout)!;
        Assert.True(payload["deterministic"]!.GetValue<bool>());
        Assert.Equal(120, payload["steps"]!.GetValue<int>());
        Assert.Equal(1, payload["commandsApplied"]!.GetValue<int>());
        var hash = payload["stateHash"]!.GetValue<string>();
        Assert.Equal(64, hash.Length);
        Assert.Equal(2, payload["bodies"]!.AsArray().Count);
        Assert.Equal(run.Stdout.Trim(), File.ReadAllText(output).Trim());

        var summary = RunCli("physics", "simulate", input);
        Assert.Equal(0, summary.Exit);
        Assert.Contains("deterministic=true", summary.Stdout, StringComparison.Ordinal);
        Assert.Contains("steps=120", summary.Stdout, StringComparison.Ordinal);
        Assert.Contains($"stateHash={hash}", summary.Stdout, StringComparison.Ordinal);
    }

    [Fact]
    public void SimulateRejectsBadReplaysAndMissingFiles()
    {
        var invalid = TempFile("bad.json", "{ \"version\": 1, \"steps\": 10, \"bodies\": [] }");
        var bad = RunCli("physics", "simulate", invalid);
        Assert.Equal(1, bad.Exit);
        Assert.Contains("PHY2002", bad.Stderr, StringComparison.Ordinal);

        var missing = RunCli("physics", "simulate", Path.Combine(Path.GetDirectoryName(invalid)!, "missing.json"));
        Assert.Equal(2, missing.Exit);
        Assert.Contains("GL2001", missing.Stderr, StringComparison.Ordinal);

        var unknown = RunCli("physics", "warp");
        Assert.Equal(2, unknown.Exit);
        Assert.Contains("Unknown physics command", unknown.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void SceneCommandReadsPhysicsSegmentAndFallsBackToDefaults()
    {
        var withPhysics = TempFile("physics.scene.json", """{"schemaVersion":2,"id":"physics-cli","name":"Physics CLI","nodes":[],"materials":[],"environment":{},"physics":{"gravity":[0,-3.71,0],"fixedDeltaSeconds":0.02}}""");
        var json = RunCli("physics", "scene", withPhysics, "--json");
        Assert.Equal(0, json.Exit);
        Assert.Equal(string.Empty, json.Stderr);
        var payload = JsonNode.Parse(json.Stdout)!;
        Assert.Equal("physics-cli", payload["scene"]!.GetValue<string>());
        Assert.True(payload["hasPhysics"]!.GetValue<bool>());
        Assert.Equal("[0,-3.71,0]", payload["gravity"]!.ToJsonString());
        Assert.Equal(0.02, payload["fixedDeltaSeconds"]!.GetValue<double>(), 6);

        var text = RunCli("physics", "scene", withPhysics);
        Assert.Equal(0, text.Exit);
        Assert.Contains("id=physics-cli", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("physics=declared", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("gravity=[0,-3.71,0]", text.Stdout, StringComparison.Ordinal);
        Assert.Contains("fixedDeltaSeconds=0.02", text.Stdout, StringComparison.Ordinal);

        var without = TempFile("defaults.scene.json", """{"schemaVersion":2,"id":"no-physics","name":"No Physics","nodes":[],"materials":[],"environment":{}}""");
        var defaults = RunCli("physics", "scene", without, "--json");
        Assert.Equal(0, defaults.Exit);
        var defaultsPayload = JsonNode.Parse(defaults.Stdout)!;
        Assert.False(defaultsPayload["hasPhysics"]!.GetValue<bool>());
        Assert.Equal("[0,-9.81,0]", defaultsPayload["gravity"]!.ToJsonString());
        Assert.Equal(1.0 / 60.0, defaultsPayload["fixedDeltaSeconds"]!.GetValue<double>(), 10);

        var missing = RunCli("physics", "scene", Path.Combine(Path.GetDirectoryName(withPhysics)!, "missing.scene.json"));
        Assert.Equal(2, missing.Exit);
        Assert.Contains("GL2001", missing.Stderr, StringComparison.Ordinal);

        var invalid = TempFile("invalid.scene.json", """{"schemaVersion":2,"id":"bad-physics","name":"Bad Physics","nodes":[],"materials":[],"environment":{},"physics":{"gravity":[0,-9.81,0],"fixedDeltaSeconds":0.5}}""");
        var rejected = RunCli("physics", "scene", invalid);
        Assert.Equal(1, rejected.Exit);
        Assert.Contains("GL1702", rejected.Stderr, StringComparison.Ordinal);
    }

    [Fact]
    public void HelpDocumentsThePhysicsReplayCommand()
    {
        var help = RunCli("physics", "help");
        Assert.Equal(0, help.Exit);
        Assert.Contains("gloaming physics simulate", help.Stdout, StringComparison.Ordinal);
        Assert.Contains("gloaming physics scene", help.Stdout, StringComparison.Ordinal);
    }
}
