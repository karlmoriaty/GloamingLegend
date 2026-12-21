// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class DeleteNodeCommand : IEditorCommand
{
    private readonly string _nodeId;
    private List<(int Index, SceneNode Node)>? _removed;
    private List<(SceneNode Owner, int Index, SlotReference Slot)>? _strippedSlots;

    public DeleteNodeCommand(string nodeId)
    {
        _nodeId = nodeId;
    }

    public string Id => "delete-node";

    public string Title => $"删除节点 {_nodeId}";

    public void Execute(SceneDocument document)
    {
        var removed = new List<(int Index, SceneNode Node)>();
        for (var i = 0; i < document.Nodes.Count; i++)
        {
            if (string.Equals(document.Nodes[i].Id, _nodeId, StringComparison.Ordinal))
            {
                removed.Add((i, document.Nodes[i]));
                break;
            }
        }

        if (removed.Count == 0)
        {
            throw new InvalidOperationException($"Node '{_nodeId}' was not found.");
        }

        var removedIds = new HashSet<string>(StringComparer.Ordinal) { _nodeId };
        for (var i = removed[0].Index + 1; i < document.Nodes.Count; i++)
        {
            if (IsDescendant(document.Nodes[i], document, removedIds))
            {
                removed.Add((i, document.Nodes[i]));
                removedIds.Add(document.Nodes[i].Id);
            }
        }

        var stripped = new List<(SceneNode Owner, int Index, SlotReference Slot)>();
        foreach (var node in document.Nodes)
        {
            if (removedIds.Contains(node.Id))
            {
                continue;
            }

            for (var slotIndex = node.Slots.Count - 1; slotIndex >= 0; slotIndex--)
            {
                var slot = node.Slots[slotIndex];
                if (!removedIds.Contains(slot.TargetNodeId))
                {
                    continue;
                }

                stripped.Add((node, slotIndex, slot));
                node.Slots = node.Slots.Where((_, index) => index != slotIndex).ToList().AsReadOnly();
            }
        }

        _removed = removed;
        _strippedSlots = stripped;
        document.Nodes = document.Nodes
            .Where(node => !removedIds.Contains(node.Id))
            .ToList()
            .AsReadOnly();
    }

    public void Undo(SceneDocument document)
    {
        if (_removed is null || _strippedSlots is null)
        {
            throw new InvalidOperationException("Command was not executed.");
        }

        var nodes = document.Nodes.ToList();
        foreach (var (index, node) in _removed.OrderBy(entry => entry.Index))
        {
            nodes.Insert(Math.Min(index, nodes.Count), node);
        }

        document.Nodes = nodes.AsReadOnly();
        foreach (var group in _strippedSlots.GroupBy(entry => entry.Owner))
        {
            var slots = group.Key.Slots.ToList();
            foreach (var entry in group.OrderBy(item => item.Index))
            {
                slots.Insert(Math.Min(entry.Index, slots.Count), entry.Slot);
            }

            group.Key.Slots = slots.AsReadOnly();
        }
    }

    private static bool IsDescendant(SceneNode node, SceneDocument document, HashSet<string> ancestorIds)
    {
        var current = node;
        for (var step = 0; step < document.Nodes.Count && current.ParentId is not null; step++)
        {
            if (ancestorIds.Contains(current.ParentId))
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
