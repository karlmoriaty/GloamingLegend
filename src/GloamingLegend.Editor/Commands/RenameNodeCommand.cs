// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class RenameNodeCommand(string nodeId, string newName) : IEditorCommand
{
    private string? _oldName;

    public string Id => "rename-node";

    public string Title => $"重命名节点为 {newName}";

    public void Execute(SceneDocument document)
    {
        var node = FindNode(document, nodeId);
        _oldName ??= node.Name;
        node.Name = newName;
    }

    public void Undo(SceneDocument document)
    {
        if (_oldName is null) throw new InvalidOperationException("Command was not executed.");
        FindNode(document, nodeId).Name = _oldName;
    }

    private static SceneNode FindNode(SceneDocument document, string id)
    {
        return document.Nodes.FirstOrDefault(node => string.Equals(node.Id, id, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Node '{id}' was not found.");
    }
}