// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json.Nodes;
using GloamingLegend.Cli;
using GloamingLegend.Physics;
using Xunit;

namespace GloamingLegend.Cli.Tests;

public sealed class MerryChristmasDemoTests
{
    private static string RepoRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "samples", "MerryChristmas", "merry-christmas.scene.json")))
            {
                return directory.FullName;
            }
            directory = directory.Parent;
        }
        throw new InvalidOperationException("Repository root with samples/MerryChristmas was not found.");
    }

    private static (int Exit, string Stdout, string Stderr) RunCli(params string[] args)
    {
        var stdout = new StringWriter();
        var stderr = new StringWriter();
        var exit = GloamingCli.Run(args, stdout, stderr);
        return (exit, stdout.ToString(), stderr.ToString());
    }

    [Fact]
    public void SceneEmitsDeterministicReplayAndPhysicsDemosRun()
    {
        var root = RepoRoot();
        var scenePath = Path.Combine(root, "samples", "MerryChristmas", "merry-christmas.scene.json");
        var replayPath = Path.Combine(root, "artifacts", "m13", "merry-christmas-test-replay.json");
        Directory.CreateDirectory(Path.GetDirectoryName(replayPath)!);

        var emit = RunCli("physics", "scene", scenePath, "--emit-replay", replayPath, "--steps", "30", "--json");
        Assert.Equal(0, emit.Exit);
        Assert.Equal(string.Empty, emit.Stderr);
        var emitJson = JsonNode.Parse(emit.Stdout)!;
        Assert.Equal("merry-christmas-physics-demo", emitJson["scene"]!.GetValue<string>());
        Assert.True(emitJson["hasPhysics"]!.GetValue<bool>());
        Assert.Equal(38, emitJson["replayBodies"]!.GetValue<int>());
        Assert.Equal(30, emitJson["steps"]!.GetValue<int>());

        var definition = ReplayJson.Parse(File.ReadAllText(replayPath));
        Assert.Equal(38, definition.Bodies.Count);
        Assert.Equal(30, definition.Steps);
        Assert.True(definition.Bodies.Count(static body => body.Shape == PhysicsShapeKind.Sphere) >= 14);
        var simulate = RunCli("physics", "simulate", replayPath, "--json");
        Assert.Equal(0, simulate.Exit);
        Assert.Equal(string.Empty, simulate.Stderr);
        var sceneResult = JsonNode.Parse(simulate.Stdout)!;
        Assert.True(sceneResult["deterministic"]!.GetValue<bool>());
        Assert.Equal(30, sceneResult["steps"]!.GetValue<int>());
        Assert.Equal(38, sceneResult["bodies"]!.AsArray().Count);

        var burstPath = Path.Combine(root, "samples", "MerryChristmas", "replays", "gift-burst.replay.json");
        var burstSim = RunCli("physics", "simulate", burstPath, "--json");
        Assert.Equal(0, burstSim.Exit);
        Assert.Equal(string.Empty, burstSim.Stderr);
        var burstResult = JsonNode.Parse(burstSim.Stdout)!;
        Assert.True(burstResult["deterministic"]!.GetValue<bool>());
        Assert.Equal(120, burstResult["steps"]!.GetValue<int>());
        Assert.Equal(25, burstResult["commandsApplied"]!.GetValue<int>());
        Assert.Equal(20, burstResult["bodies"]!.AsArray().Count);
        var burstEvents = burstResult["triggerEvents"]!.AsArray();
        Assert.NotEmpty(burstEvents);
        var burstEventTypes = burstEvents.Select(item => item!["type"]!.GetValue<string>()).ToArray();
        var firstEnter = Array.IndexOf(burstEventTypes, "enter");
        var firstStay = Array.IndexOf(burstEventTypes, "stay");
        var firstExit = Array.IndexOf(burstEventTypes, "exit");
        Assert.True(firstEnter >= 0, "gift burst should emit a trigger enter event");
        Assert.True(firstStay > firstEnter, "gift burst should emit a trigger stay event after enter");
        Assert.True(firstExit > firstStay, "gift burst should emit a trigger exit event after stay");

        var zeroPath = Path.Combine(root, "samples", "MerryChristmas", "replays", "zero-gravity-candies.replay.json");
        var zeroSim = RunCli("physics", "simulate", zeroPath, "--json");
        Assert.Equal(0, zeroSim.Exit);
        Assert.Equal(string.Empty, zeroSim.Stderr);
        var zeroResult = JsonNode.Parse(zeroSim.Stdout)!;
        Assert.True(zeroResult["deterministic"]!.GetValue<bool>());
        Assert.Equal(90, zeroResult["steps"]!.GetValue<int>());
        Assert.Equal(32, zeroResult["commandsApplied"]!.GetValue<int>());
        Assert.Equal(16, zeroResult["bodies"]!.AsArray().Count);
        var minimumY = zeroResult["bodies"]!.AsArray().Min(body => body!["position"]!["y"]!.GetValue<float>());
        Assert.True(minimumY > 0.4f, $"zero-gravity candies should not fall, minimum y={minimumY}");
    }
}
