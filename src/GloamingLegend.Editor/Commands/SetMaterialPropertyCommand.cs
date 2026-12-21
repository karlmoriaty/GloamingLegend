// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Commands;

public enum MaterialProperty
{
    BaseColor,
    Metallic,
    Roughness,
    Emissive,
    DoubleSided,
    AlphaMode,
    AlphaCutoff,
    EmissiveStrength,
    Clearcoat,
    ClearcoatRoughness,
}

public sealed class SetMaterialPropertyCommand : IEditorCommand
{
    private readonly string _materialId;
    private readonly MaterialProperty _property;
    private readonly object? _newValue;
    private object? _oldValue;
    private bool _executed;

    public SetMaterialPropertyCommand(string materialId, MaterialProperty property, object? value)
    {
        _materialId = materialId;
        _property = property;
        _newValue = value;
    }

    public string Id => "set-material-property";

    public string Title => $"修改材质 {_materialId} 的 {_property}";

    public void Execute(SceneDocument document)
    {
        var material = FindMaterial(document);
        if (!_executed)
        {
            _oldValue = Read(material);
            _executed = true;
        }
        Write(material, _newValue);
    }

    public void Undo(SceneDocument document)
    {
        if (!_executed) throw new InvalidOperationException("Command was not executed.");
        Write(FindMaterial(document), _oldValue);
    }

    private Material FindMaterial(SceneDocument document)
    {
        return document.Materials.FirstOrDefault(material => string.Equals(material.Id, _materialId, StringComparison.Ordinal))
            ?? throw new InvalidOperationException($"Material '{_materialId}' was not found.");
    }

    private object? Read(Material material)
    {
        return _property switch
        {
            MaterialProperty.BaseColor => material.BaseColor.ToArray(),
            MaterialProperty.Metallic => material.Metallic,
            MaterialProperty.Roughness => material.Roughness,
            MaterialProperty.Emissive => material.Emissive.ToArray(),
            MaterialProperty.DoubleSided => material.DoubleSided,
            MaterialProperty.AlphaMode => material.AlphaMode,
            MaterialProperty.AlphaCutoff => material.AlphaCutoff,
            MaterialProperty.EmissiveStrength => material.EmissiveStrength,
            MaterialProperty.Clearcoat => material.Clearcoat,
            MaterialProperty.ClearcoatRoughness => material.ClearcoatRoughness,
            _ => throw new ArgumentOutOfRangeException(nameof(_property)),
        };
    }

    private void Write(Material material, object? value)
    {
        switch (_property)
        {
            case MaterialProperty.BaseColor:
                material.BaseColor = Array.AsReadOnly(RequireNumbers(value, 4, nameof(MaterialProperty.BaseColor)));
                break;
            case MaterialProperty.Metallic:
                material.Metallic = RequireNumber(value, nameof(MaterialProperty.Metallic));
                break;
            case MaterialProperty.Roughness:
                material.Roughness = RequireNumber(value, nameof(MaterialProperty.Roughness));
                break;
            case MaterialProperty.Emissive:
                material.Emissive = Array.AsReadOnly(RequireNumbers(value, 3, nameof(MaterialProperty.Emissive)));
                break;
            case MaterialProperty.DoubleSided:
                material.DoubleSided = RequireBool(value, nameof(MaterialProperty.DoubleSided));
                break;
            case MaterialProperty.AlphaMode:
                material.AlphaMode = RequireAlphaMode(value);
                break;
            case MaterialProperty.AlphaCutoff:
                material.AlphaCutoff = value switch
                {
                    null => null,
                    double number => number,
                    _ => throw new ArgumentException($"{nameof(MaterialProperty.AlphaCutoff)} requires a nullable double.", nameof(value)),
                };
                break;
            case MaterialProperty.EmissiveStrength:
                material.EmissiveStrength = RequireNumber(value, nameof(MaterialProperty.EmissiveStrength));
                break;
            case MaterialProperty.Clearcoat:
                material.Clearcoat = RequireNumber(value, nameof(MaterialProperty.Clearcoat));
                break;
            case MaterialProperty.ClearcoatRoughness:
                material.ClearcoatRoughness = RequireNumber(value, nameof(MaterialProperty.ClearcoatRoughness));
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(_property));
        }
    }

    private static double RequireNumber(object? value, string name)
    {
        return value is double number ? number : throw new ArgumentException($"{name} requires a double.", name);
    }

    private static bool RequireBool(object? value, string name)
    {
        return value is bool flag ? flag : throw new ArgumentException($"{name} requires a bool.", name);
    }

    private static AlphaMode RequireAlphaMode(object? value)
    {
        return value switch
        {
            AlphaMode mode => mode,
            string text when Enum.TryParse<AlphaMode>(text, ignoreCase: true, out var parsed) => parsed,
            _ => throw new ArgumentException($"{nameof(MaterialProperty.AlphaMode)} requires an alpha mode.", nameof(value)),
        };
    }

    private static double[] RequireNumbers(object? value, int length, string name)
    {
        if (value is not IEnumerable<double> values) throw new ArgumentException($"{name} requires numbers.", name);
        var array = values.ToArray();
        if (array.Length != length) throw new ArgumentException($"{name} requires {length} values.", name);
        return array;
    }
}