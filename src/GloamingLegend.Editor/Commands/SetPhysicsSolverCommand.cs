// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetPhysicsSolverCommand : IEditorCommand
{
    private readonly PhysicsSolverSettings? _next;
    private PhysicsSolverSettings? _previous;
    private bool _executed;

    public SetPhysicsSolverCommand(PhysicsSolverSettings? next)
    {
        _next = next;
    }

    public string Id => "set-physics-solver";

    public string Title => "修改物理求解器设置";

    public void Execute(SceneDocument document)
    {
        var physics = document.Physics ?? throw new InvalidOperationException("Physics settings are not enabled.");
        if (!_executed)
        {
            _previous = physics.Solver is null ? null : SceneCloner.ClonePhysicsSolver(physics.Solver);
            _executed = true;
        }
        physics.Solver = _next is null ? null : SceneCloner.ClonePhysicsSolver(_next);
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }
        var physics = document.Physics ?? throw new InvalidOperationException("Physics settings are not enabled.");
        physics.Solver = _previous is null ? null : SceneCloner.ClonePhysicsSolver(_previous);
    }
}
