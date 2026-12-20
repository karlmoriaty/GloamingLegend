// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor;

public sealed record SceneTreeNode(
    string Id,
    string Name,
    NodeKind Kind,
    bool Opaque,
    IReadOnlyList<SceneTreeNode> Children);

public static class SceneTreeBuilder
{
    public static IReadOnlyList<SceneTreeNode> Build(SceneDocument document, IReadOnlySet<string>? designerNodeIds = null)
    {
        var knownIds = new HashSet<string>(document.Nodes.Select(node => node.Id), StringComparer.Ordinal);
        var childrenByParent = new Dictionary<string, List<SceneNode>>(StringComparer.Ordinal);
        var roots = new List<SceneNode>();
        foreach (var node in document.Nodes)
        {
            if (node.ParentId is null || !knownIds.Contains(node.ParentId))
            {
                roots.Add(node);
                continue;
            }
            if (!childrenByParent.TryGetValue(node.ParentId, out var children))
            {
                children = [];
                childrenByParent[node.ParentId] = children;
            }
            children.Add(node);
        }

        var visited = new HashSet<string>(StringComparer.Ordinal);
        return roots.Select(node => BuildNode(node, childrenByParent, visited, designerNodeIds)).ToList();
    }

    private static SceneTreeNode BuildNode(
        SceneNode node,
        IReadOnlyDictionary<string, List<SceneNode>> childrenByParent,
        ISet<string> visited,
        IReadOnlySet<string>? designerNodeIds)
    {
        var opaque = node.Opaque || (designerNodeIds is not null && !designerNodeIds.Contains(node.Id));
        if (!visited.Add(node.Id))
        {
            return new SceneTreeNode(node.Id, node.Name, node.Kind, opaque, []);
        }
        var children = childrenByParent.TryGetValue(node.Id, out var childNodes)
            ? childNodes.Select(child => BuildNode(child, childrenByParent, visited, designerNodeIds)).ToList()
            : [];
        return new SceneTreeNode(node.Id, node.Name, node.Kind, opaque, children);
    }
}