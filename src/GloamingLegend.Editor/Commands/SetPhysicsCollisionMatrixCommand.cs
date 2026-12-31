// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetPhysicsCollisionMatrixCommand : IEditorCommand
{
    private readonly IReadOnlyList<long>? _next;
    private IReadOnlyList<long>? _previous;
    private bool _executed;

    public SetPhysicsCollisionMatrixCommand(IReadOnlyList<long>? next)
    {
        _next = SceneCloner.CloneCollisionMatrix(next);
    }

    public string Id => "set-physics-collision-matrix";

    public string Title => "修改物理碰撞矩阵";

    public void Execute(SceneDocument document)
    {
        var physics = document.Physics ?? throw new InvalidOperationException("Physics settings are not enabled.");
        if (!_executed)
        {
            _previous = SceneCloner.CloneCollisionMatrix(physics.CollisionMatrix);
            _executed = true;
        }
        physics.CollisionMatrix = SceneCloner.CloneCollisionMatrix(_next);
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }
        var physics = document.Physics ?? throw new InvalidOperationException("Physics settings are not enabled.");
        physics.CollisionMatrix = SceneCloner.CloneCollisionMatrix(_previous);
    }
}
