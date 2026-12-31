// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetPhysicsJointsCommand : IEditorCommand
{
    private readonly IReadOnlyList<PhysicsJointSettings> _next;
    private IReadOnlyList<PhysicsJointSettings> _previous = [];
    private bool _executed;

    public SetPhysicsJointsCommand(IReadOnlyList<PhysicsJointSettings> next)
    {
        _next = SceneCloner.ClonePhysicsJoints(next);
    }

    public string Id => "set-physics-joints";

    public string Title => "修改物理约束";

    public void Execute(SceneDocument document)
    {
        var physics = document.Physics ?? throw new InvalidOperationException("Physics settings are not enabled.");
        if (!_executed)
        {
            _previous = SceneCloner.ClonePhysicsJoints(physics.Joints);
            _executed = true;
        }
        physics.Joints = SceneCloner.ClonePhysicsJoints(_next);
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }
        var physics = document.Physics ?? throw new InvalidOperationException("Physics settings are not enabled.");
        physics.Joints = SceneCloner.ClonePhysicsJoints(_previous);
    }
}
