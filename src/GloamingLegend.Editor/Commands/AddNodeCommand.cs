// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class AddNodeCommand : IEditorCommand
{
    private readonly SceneNode _node;
    private readonly string? _parentId;
    private bool _executed;

    public AddNodeCommand(SceneNode node, string? parentId = null)
    {
        _node = node ?? throw new ArgumentNullException(nameof(node));
        _parentId = parentId ?? node.ParentId;
    }

    public string Id => "add-node";

    public string Title => $"添加节点 {_node.Name}";

    public void Execute(SceneDocument document)
    {
        if (document.Nodes.Any(existing => string.Equals(existing.Id, _node.Id, StringComparison.Ordinal)))
        {
            throw new InvalidOperationException($"Node '{_node.Id}' already exists.");
        }

        var node = SceneCloner.Clone(_node);
        node.ParentId = _parentId;
        var nodes = document.Nodes.ToList();
        var index = _parentId is null ? nodes.Count : LastSubtreeIndex(document, _parentId) + 1;
        nodes.Insert(index, node);
        document.Nodes = nodes.AsReadOnly();
        _executed = true;
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }

        document.Nodes = document.Nodes
            .Where(existing => !string.Equals(existing.Id, _node.Id, StringComparison.Ordinal))
            .ToList()
            .AsReadOnly();
    }

    private static int LastSubtreeIndex(SceneDocument document, string parentId)
    {
        var index = -1;
        for (var i = 0; i < document.Nodes.Count; i++)
        {
            if (string.Equals(document.Nodes[i].Id, parentId, StringComparison.Ordinal))
            {
                index = i;
                break;
            }
        }

        if (index < 0)
        {
            throw new InvalidOperationException($"Parent node '{parentId}' was not found.");
        }

        while (index + 1 < document.Nodes.Count && IsDescendant(document.Nodes[index + 1], document, parentId, document.Nodes.Count))
        {
            index++;
        }

        return index;
    }

    private static bool IsDescendant(SceneNode node, SceneDocument document, string ancestorId, int maxDepth)
    {
        var current = node;
        for (var step = 0; step < maxDepth && current.ParentId is not null; step++)
        {
            if (string.Equals(current.ParentId, ancestorId, StringComparison.Ordinal))
            {
                return true;
            }

            current = document.Nodes.FirstOrDefault(candidate => string.Equals(candidate.Id, current.ParentId, StringComparison.Ordinal));
            if (current is null)
            {
                return false;
            }
        }

        return false;
    }
}
