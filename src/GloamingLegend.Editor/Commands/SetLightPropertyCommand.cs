// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public enum LightProperty
{
    Kind,
    Color,
    Intensity,
    Range,
    InnerConeAngle,
    OuterConeAngle,
}

public sealed class SetLightPropertyCommand : IEditorCommand
{
    private readonly string _nodeId;
    private readonly LightProperty _property;
    private readonly object? _newValue;
    private object? _oldValue;
    private bool _executed;

    public SetLightPropertyCommand(string nodeId, LightProperty property, object? value)
    {
        _nodeId = nodeId;
        _property = property;
        _newValue = value;
    }

    public string Id => "set-light-property";

    public string Title => $"修改灯光 {_nodeId} 的 {_property}";

    public void Execute(SceneDocument document)
    {
        var light = FindLight(document);
        var previous = Read(light);
        Write(light, _newValue);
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

        Write(FindLight(document), _oldValue);
    }

    private LightSettings FindLight(SceneDocument document)
    {
        var node = document.Nodes.FirstOrDefault(candidate => string.Equals(candidate.Id, _nodeId, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Node '{_nodeId}' was not found.");
        return node.Light ?? throw new InvalidOperationException($"Node '{_nodeId}' is not a light.");
    }

    private object? Read(LightSettings light) => _property switch
    {
        LightProperty.Kind => light.Kind,
        LightProperty.Color => light.Color.ToArray(),
        LightProperty.Intensity => light.Intensity,
        LightProperty.Range => light.Range,
        LightProperty.InnerConeAngle => light.InnerConeAngle,
        LightProperty.OuterConeAngle => light.OuterConeAngle,
        _ => throw new ArgumentOutOfRangeException(nameof(_property)),
    };

    private void Write(LightSettings light, object? value)
    {
        switch (_property)
        {
            case LightProperty.Kind:
                light.Kind = RequireLightKind(value);
                break;
            case LightProperty.Color:
                light.Color = RequireNumbers(value, 3, "Color");
                break;
            case LightProperty.Intensity:
                light.Intensity = RequireNumber(value, "Intensity");
                break;
            case LightProperty.Range:
                light.Range = RequireNullableNumber(value, "Range");
                break;
            case LightProperty.InnerConeAngle:
                light.InnerConeAngle = RequireNullableNumber(value, "InnerConeAngle");
                break;
            case LightProperty.OuterConeAngle:
                light.OuterConeAngle = RequireNullableNumber(value, "OuterConeAngle");
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(_property));
        }
    }

    private static LightKind RequireLightKind(object? value) => value switch
    {
        LightKind kind => kind,
        string text when Enum.TryParse<LightKind>(text, ignoreCase: true, out var parsed) => parsed,
        _ => throw new ArgumentException("Light kind must be a LightKind or a valid name.", nameof(value)),
    };

    private static double RequireNumber(object? value, string name)
    {
        if (value is double number)
        {
            return number;
        }

        throw new ArgumentException($"Light property '{name}' must be a number.", nameof(value));
    }

    private static double? RequireNullableNumber(object? value, string name)
    {
        return value switch
        {
            null => null,
            double number => number,
            _ => throw new ArgumentException($"Light property '{name}' must be a number or null.", nameof(value)),
        };
    }

    private static IReadOnlyList<double> RequireNumbers(object? value, int length, string name)
    {
        if (value is IEnumerable<double> numbers)
        {
            var list = numbers.ToArray();
            if (list.Length == length)
            {
                return Array.AsReadOnly(list);
            }
        }

        throw new ArgumentException($"Light property '{name}' must contain {length} numbers.", nameof(value));
    }
}
