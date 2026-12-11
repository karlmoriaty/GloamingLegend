// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.RegularExpressions;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Designer;

public sealed record DesignerProvenance(
    IReadOnlySet<string> DesignerNodeIds,
    IReadOnlySet<string> OpaqueNodeIds);

public static partial class DesignerFileInspector
{
    public static IReadOnlySet<string> ReadDesignerNodeIds(string scenePath)
    {
        var designerPath = Path.ChangeExtension(Path.GetFullPath(scenePath), ".designer.cs");
        if (!File.Exists(designerPath)) return new HashSet<string>(StringComparer.Ordinal);
        return ReadNodeIds(File.ReadAllText(designerPath));
    }

    public static DesignerProvenance Inspect(string scenePath, SceneDocument document)
    {
        var designerNodeIds = ReadDesignerNodeIds(scenePath);
        var opaqueNodeIds = document.Nodes
            .Where(node => node.Opaque || !designerNodeIds.Contains(node.Id))
            .Select(node => node.Id)
            .ToHashSet(StringComparer.Ordinal);
        return new DesignerProvenance(designerNodeIds, opaqueNodeIds);
    }

    private static IReadOnlySet<string> ReadNodeIds(string designerText)
    {
        return NodeIdRegex().Matches(designerText)
            .Select(match => match.Groups[1].Value)
            .ToHashSet(StringComparer.Ordinal);
    }

    [GeneratedRegex(@"\.Node\(\s*""([^""]+)""", RegexOptions.CultureInvariant)]
    private static partial Regex NodeIdRegex();
}