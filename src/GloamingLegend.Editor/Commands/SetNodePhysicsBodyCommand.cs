// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetNodePhysicsBodyCommand : IEditorCommand
{
    private readonly string _nodeId;
    private readonly PhysicsBodySettings? _next;
    private PhysicsBodySettings? _previous;
    private bool _executed;

    public SetNodePhysicsBodyCommand(string nodeId, PhysicsBodySettings? next)
    {
        _nodeId = nodeId ?? throw new ArgumentNullException(nameof(nodeId));
        _next = next;
    }

    public string Id => "set-node-physics-body";

    public string Title => $"修改节点 {_nodeId} 的物理体";

    public void Execute(SceneDocument document)
    {
        var node = FindNode(document);
        if (!_executed)
        {
            _previous = node.PhysicsBody is null ? null : SceneCloner.ClonePhysicsBody(node.PhysicsBody);
            _executed = true;
        }
        node.PhysicsBody = _next is null ? null : SceneCloner.ClonePhysicsBody(_next);
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }
        FindNode(document).PhysicsBody = _previous is null ? null : SceneCloner.ClonePhysicsBody(_previous);
    }

    private SceneNode FindNode(SceneDocument document)
    {
        return document.Nodes.FirstOrDefault(candidate => string.Equals(candidate.Id, _nodeId, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Node '{_nodeId}' was not found.");
    }
}
