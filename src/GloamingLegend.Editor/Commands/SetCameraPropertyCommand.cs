// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public enum CameraProperty
{
    Kind,
    AspectRatio,
    Yfov,
    Znear,
    Zfar,
    Xmag,
    Ymag,
}

public sealed class SetCameraPropertyCommand : IEditorCommand
{
    private readonly string _nodeId;
    private readonly CameraProperty _property;
    private readonly object? _newValue;
    private object? _oldValue;
    private bool _executed;

    public SetCameraPropertyCommand(string nodeId, CameraProperty property, object? value)
    {
        _nodeId = nodeId;
        _property = property;
        _newValue = value;
    }

    public string Id => "set-camera-property";

    public string Title => $"修改相机 {_nodeId} 的 {_property}";

    public void Execute(SceneDocument document)
    {
        var camera = FindCamera(document);
        var previous = Read(camera);
        Write(camera, _newValue);
        if (!_executed)
        {
            _oldValue = previous;
            _executed = true;
        }
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed)
        {
            throw new InvalidOperationException("Command was not executed.");
        }

        Write(FindCamera(document), _oldValue);
    }

    private CameraSettings FindCamera(SceneDocument document)
    {
        var node = document.Nodes.FirstOrDefault(candidate => string.Equals(candidate.Id, _nodeId, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Node '{_nodeId}' was not found.");
        return node.Camera ?? throw new InvalidOperationException($"Node '{_nodeId}' is not a camera.");
    }

    private object? Read(CameraSettings camera) => _property switch
    {
        CameraProperty.Kind => camera.Kind,
        CameraProperty.AspectRatio => camera.AspectRatio,
        CameraProperty.Yfov => camera.Yfov,
        CameraProperty.Znear => camera.Znear,
        CameraProperty.Zfar => camera.Zfar,
        CameraProperty.Xmag => camera.Xmag,
        CameraProperty.Ymag => camera.Ymag,
        _ => throw new ArgumentOutOfRangeException(nameof(_property)),
    };

    private void Write(CameraSettings camera, object? value)
    {
        switch (_property)
        {
            case CameraProperty.Kind:
                camera.Kind = RequireCameraKind(value);
                break;
            case CameraProperty.AspectRatio:
                camera.AspectRatio = RequireNullableNumber(value, "AspectRatio");
                break;
            case CameraProperty.Yfov:
                camera.Yfov = RequireNullableNumber(value, "Yfov");
                break;
            case CameraProperty.Znear:
                camera.Znear = RequireNullableNumber(value, "Znear");
                break;
            case CameraProperty.Zfar:
                camera.Zfar = RequireNullableNumber(value, "Zfar");
                break;
            case CameraProperty.Xmag:
                camera.Xmag = RequireNullableNumber(value, "Xmag");
                break;
            case CameraProperty.Ymag:
                camera.Ymag = RequireNullableNumber(value, "Ymag");
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(_property));
        }
    }

    private static CameraKind RequireCameraKind(object? value) => value switch
    {
        CameraKind kind => kind,
        string text when Enum.TryParse<CameraKind>(text, ignoreCase: true, out var parsed) => parsed,
        _ => throw new ArgumentException("Camera kind must be a CameraKind or a valid name.", nameof(value)),
    };

    private static double? RequireNullableNumber(object? value, string name)
    {
        return value switch
        {
            null => null,
            double number => number,
            _ => throw new ArgumentException($"Camera property '{name}' must be a number or null.", nameof(value)),
        };
    }
}
