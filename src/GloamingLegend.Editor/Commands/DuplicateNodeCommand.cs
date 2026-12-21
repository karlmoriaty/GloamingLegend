// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class DuplicateNodeCommand : IEditorCommand
{
    private readonly string _nodeId;
    private readonly string _newId;
    private bool _executed;

    public DuplicateNodeCommand(string nodeId, string newId)
    {
        _nodeId = nodeId;
        _newId = newId;
    }

    public string Id => "duplicate-node";

    public string Title => $"复制节点 {_nodeId}";

    public void Execute(SceneDocument document)
    {
        var source = document.Nodes.FirstOrDefault(node => string.Equals(node.Id, _nodeId, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Node '{_nodeId}' was not found.");
        if (document.Nodes.Any(node => string.Equals(node.Id, _newId, StringComparison.Ordinal)))
        {
            throw new InvalidOperationException($"Node '{_newId}' already exists.");
        }

        var copy = SceneCloner.Clone(source);
        copy.Id = _newId;
        copy.Name = $"{source.Name} Copy";
        var nodes = document.Nodes.ToList();
        nodes.Insert(LastSubtreeIndex(document, _nodeId) + 1, copy);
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
            .Where(node => !string.Equals(node.Id, _newId, StringComparison.Ordinal))
            .ToList()
            .AsReadOnly();
    }

    private static int LastSubtreeIndex(SceneDocument document, string nodeId)
    {
        var index = -1;
        for (var i = 0; i < document.Nodes.Count; i++)
        {
            if (string.Equals(document.Nodes[i].Id, nodeId, StringComparison.Ordinal))
            {
                index = i;
                break;
            }
        }

        while (index + 1 < document.Nodes.Count && IsDescendant(document.Nodes[index + 1], document, nodeId))
        {
            index++;
        }

        return index;
    }

    private static bool IsDescendant(SceneNode node, SceneDocument document, string ancestorId)
    {
        var current = node;
        for (var step = 0; step < document.Nodes.Count && current.ParentId is not null; step++)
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
