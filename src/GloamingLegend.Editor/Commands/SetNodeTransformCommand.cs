// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public sealed class SetNodeTransformCommand : IEditorCommand
{
    private readonly string _nodeId;
    private readonly double[] _translation;
    private readonly double[] _rotation;
    private readonly double[] _scale;
    private Transform? _previous;

    public SetNodeTransformCommand(string nodeId, IReadOnlyList<double> translation,
        IReadOnlyList<double> rotation, IReadOnlyList<double> scale)
    {
        _nodeId = nodeId;
        _translation = ValidateLength(translation, 3, nameof(translation));
        _rotation = ValidateLength(rotation, 4, nameof(rotation));
        _scale = ValidateLength(scale, 3, nameof(scale));
    }

    public string Id => "set-node-transform";

    public string Title => $"修改节点 {_nodeId} 的变换";

    public void Execute(SceneDocument document)
    {
        var node = FindNode(document);
        _previous ??= Copy(node.Transform);
        node.Transform = new Transform
        {
            Translation = Array.AsReadOnly((double[])_translation.Clone()),
            Rotation = Array.AsReadOnly((double[])_rotation.Clone()),
            Scale = Array.AsReadOnly((double[])_scale.Clone()),
        };
    }

    public void Undo(SceneDocument document)
    {
        if (_previous is null) throw new InvalidOperationException("Command was not executed.");
        FindNode(document).Transform = _previous;
    }

    private SceneNode FindNode(SceneDocument document)
    {
        return document.Nodes.FirstOrDefault(node => string.Equals(node.Id, _nodeId, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Node '{_nodeId}' was not found.");
    }

    private static Transform Copy(Transform source)
    {
        return new Transform
        {
            Translation = Array.AsReadOnly(source.Translation.ToArray()),
            Rotation = Array.AsReadOnly(source.Rotation.ToArray()),
            Scale = Array.AsReadOnly(source.Scale.ToArray()),
        };
    }

    private static double[] ValidateLength(IReadOnlyList<double> values, int length, string name)
    {
        if (values.Count != length) throw new ArgumentException($"{name} must contain {length} values.", name);
        return values.ToArray();
    }
}