// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.RegularExpressions;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Cli;

public static class LintRules
{
    private static readonly Regex IdPattern = new("^[a-z][a-z0-9-]*$", RegexOptions.Compiled);
    private static readonly Regex SnakePattern = new("^[a-z0-9_]+$", RegexOptions.Compiled);

    public static IReadOnlyList<SceneDiagnostic> Analyze(SceneDocument scene)
    {
        var diagnostics = new List<SceneDiagnostic>();
        var nodeIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var node in scene.Nodes)
        {
            if (!IdPattern.IsMatch(node.Id))
            {
                Add(diagnostics, "GL9001", DiagnosticSeverity.Error,
                    $"Node id '{node.Id}' must be lowercase kebab-case.", $"nodes/{node.Id}");
            }
            if (!nodeIds.Add(node.Id))
            {
                Add(diagnostics, "GL9002", DiagnosticSeverity.Error,
                    $"Duplicate node id '{node.Id}'.", $"nodes/{node.Id}");
            }
            if (!SnakePattern.IsMatch(node.Name))
            {
                Add(diagnostics, "GL9001", DiagnosticSeverity.Warning,
                    $"Node name '{node.Name}' is not snake_case.", $"nodes/{node.Id}/name");
            }
            if (node.ParentId is not null
                && !scene.Nodes.Any(item => string.Equals(item.Id, node.ParentId, StringComparison.Ordinal)))
            {
                Add(diagnostics, "GL9002", DiagnosticSeverity.Error,
                    $"Node '{node.Id}' references missing parent '{node.ParentId}'.", $"nodes/{node.Id}/parentId");
            }
            if (node.MaterialId is not null
                && !scene.Materials.Any(item => string.Equals(item.Id, node.MaterialId, StringComparison.Ordinal)))
            {
                Add(diagnostics, "GL9002", DiagnosticSeverity.Error,
                    $"Node '{node.Id}' references missing material '{node.MaterialId}'.", $"nodes/{node.Id}/materialId");
            }
        }

        var materialIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var material in scene.Materials)
        {
            if (!IdPattern.IsMatch(material.Id))
            {
                Add(diagnostics, "GL9001", DiagnosticSeverity.Error,
                    $"Material id '{material.Id}' must be lowercase kebab-case.", $"materials/{material.Id}");
            }
            if (!materialIds.Add(material.Id))
            {
                Add(diagnostics, "GL9002", DiagnosticSeverity.Error,
                    $"Duplicate material id '{material.Id}'.", $"materials/{material.Id}");
            }
            if (!SnakePattern.IsMatch(material.Name))
            {
                Add(diagnostics, "GL9001", DiagnosticSeverity.Warning,
                    $"Material name '{material.Name}' is not snake_case.", $"materials/{material.Id}/name");
            }
        }

        var usedMaterials = scene.Nodes
            .Where(node => node.MaterialId is not null)
            .Select(node => node.MaterialId!)
            .ToHashSet(StringComparer.Ordinal);
        foreach (var material in scene.Materials.Where(item => !usedMaterials.Contains(item.Id)))
        {
            Add(diagnostics, "GL9003", DiagnosticSeverity.Warning,
                $"Material '{material.Id}' is not used by any node.", $"materials/{material.Id}");
        }

        var clipIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var clip in scene.Animations)
        {
            if (!clipIds.Add(clip.Id))
            {
                Add(diagnostics, "GL9004", DiagnosticSeverity.Error,
                    $"Duplicate animation clip id '{clip.Id}'.", $"animations/{clip.Id}");
            }
            if (clip.Duration <= 0)
            {
                Add(diagnostics, "GL9004", DiagnosticSeverity.Error,
                    $"Animation clip '{clip.Id}' duration must be positive.", $"animations/{clip.Id}/duration");
            }
            foreach (var track in clip.Tracks)
            {
                if (!nodeIds.Contains(track.NodeId))
                {
                    Add(diagnostics, "GL9004", DiagnosticSeverity.Error,
                        $"Animation track references missing node '{track.NodeId}'.",
                        $"animations/{clip.Id}/tracks/{track.NodeId}");
                }
                if (track.Keyframes.Count < 2)
                {
                    Add(diagnostics, "GL9004", DiagnosticSeverity.Warning,
                        $"Animation track '{track.NodeId}.{track.Property}' needs at least two keyframes.",
                        $"animations/{clip.Id}/tracks/{track.NodeId}");
                }
            }
        }
        return diagnostics;
    }

    private static void Add(List<SceneDiagnostic> diagnostics, string code, DiagnosticSeverity severity,
        string message, string path)
    {
        diagnostics.Add(new SceneDiagnostic(code, severity, message, path));
    }
}