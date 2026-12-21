// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetEnvironmentCommand : IEditorCommand
{
    private readonly EnvironmentSettings _next;
    private EnvironmentSettings? _previous;

    public SetEnvironmentCommand(EnvironmentSettings next)
    {
        _next = next ?? throw new ArgumentNullException(nameof(next));
    }

    public string Id => "set-environment";

    public string Title => "修改环境设置";

    public void Execute(SceneDocument document)
    {
        _previous ??= SceneCloner.Clone(document.Environment);
        document.Environment = SceneCloner.Clone(_next);
    }

    public void Undo(SceneDocument document)
    {
        if (_previous is null)
        {
            throw new InvalidOperationException("Command was not executed.");
        }

        document.Environment = _previous;
    }
}
