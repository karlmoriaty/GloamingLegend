// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class ApplyLightingPresetCommand : IEditorCommand
{
    private readonly string _presetId;
    private EnvironmentSettings? _previousEnvironment;
    private IReadOnlyList<SceneNode>? _previousNodes;

    public ApplyLightingPresetCommand(string presetId)
    {
        _presetId = presetId;
    }

    public string Id => "apply-lighting-preset";

    public string Title => $"应用光照预设 {_presetId}";

    public void Execute(SceneDocument document)
    {
        _previousEnvironment ??= Clone(document.Environment);
        _previousNodes ??= document.Nodes;
        LightingPresets.Apply(document, _presetId);
    }

    public void Undo(SceneDocument document)
    {
        if (_previousEnvironment is null || _previousNodes is null)
        {
            throw new InvalidOperationException("Command was not executed.");
        }
        document.Environment = _previousEnvironment;
        document.Nodes = _previousNodes;
    }

    private static EnvironmentSettings Clone(EnvironmentSettings environment) => new()
    {
        BackgroundColor = environment.BackgroundColor.ToArray(),
        AmbientColor = environment.AmbientColor.ToArray(),
        AmbientIntensity = environment.AmbientIntensity,
        ToneMapping = environment.ToneMapping,
        Exposure = environment.Exposure,
        Preset = environment.Preset,
    };
}