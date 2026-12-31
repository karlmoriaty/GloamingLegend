// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetPhysicsCommand : IEditorCommand
{
    private readonly PhysicsSettings? _next;
    private PhysicsSettings? _previous;
    private bool _executed;

    public SetPhysicsCommand(PhysicsSettings? next)
    {
        _next = next;
    }

    public string Id => "set-physics";

    public string Title => "修改物理设置";

    public void Execute(SceneDocument document)
    {
        if (!_executed)
        {
            _previous = document.Physics is null ? null : SceneCloner.ClonePhysics(document.Physics);
            _executed = true;
        }
        document.Physics = _next is null ? null : SceneCloner.ClonePhysics(_next);
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }
        document.Physics = _previous is null ? null : SceneCloner.ClonePhysics(_previous);
    }
}
