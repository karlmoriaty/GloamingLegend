// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
namespace GloamingLegend.SceneModel;

public sealed record LightingPresetLight(
    string Id,
    string Name,
    LightKind Kind,
    IReadOnlyList<double> Color,
    double Intensity,
    IReadOnlyList<double> Translation,
    IReadOnlyList<double> Rotation,
    double? Range = null,
    double? InnerConeAngle = null,
    double? OuterConeAngle = null);

public sealed record LightingPreset(
    string Id,
    string Title,
    IReadOnlyList<double> BackgroundColor,
    IReadOnlyList<double> AmbientColor,
    double AmbientIntensity,
    ToneMappingKind ToneMapping,
    double Exposure,
    IReadOnlyList<LightingPresetLight> Lights);

public static class LightingPresets
{
    private static readonly double[] IdentityRotation = [0, 0, 0, 1];

    public static IReadOnlyList<LightingPreset> All { get; } =
    [
        new("studio", "Studio", [0.02, 0.022, 0.025], [1, 1, 1], 0.35, ToneMappingKind.Aces, 1.0,
        [
            new("studio-key", "Studio key", LightKind.Directional, [1, 0.96, 0.9], 2.4,
                [0, 0, 0], [-0.30070579051971436, 0, 0, 0.9537169337272644]),
            new("studio-fill", "Studio fill", LightKind.Point, [0.72, 0.82, 1], 45,
                [-2, 2.2, 1], IdentityRotation, Range: 8),
            new("studio-rim", "Studio rim", LightKind.Spot, [1, 0.95, 0.85], 80,
                [1.8, 2.8, -1.8], [0.7071067690849304, 0, 0, 0.7071067690849304], Range: 6,
                InnerConeAngle: 0.18, OuterConeAngle: 0.42),
        ]),
        new("sunset", "Sunset", [0.06, 0.03, 0.018], [1, 0.72, 0.5], 0.22, ToneMappingKind.Aces, 1.1,
        [
            new("sunset-sun", "Sunset sun", LightKind.Directional, [1, 0.55, 0.3], 3.4,
                [0, 0, 0], [-0.5, 0, 0, 0.8660254037844386]),
            new("sunset-fill", "Sunset fill", LightKind.Point, [1, 0.66, 0.4], 22,
                [-2, 1.8, 1], IdentityRotation, Range: 9),
        ]),
        new("night", "Night", [0.004, 0.006, 0.012], [0.35, 0.45, 0.75], 0.08, ToneMappingKind.Reinhard, 0.8,
        [
            new("night-moon", "Moon", LightKind.Directional, [0.55, 0.65, 1], 0.55,
                [0, 0, 0], [-0.4, 0, 0, 0.916515138991168]),
            new("night-lamp", "Night lamp", LightKind.Point, [1, 0.75, 0.45], 12,
                [1.6, 1.8, -1.4], IdentityRotation, Range: 5),
        ]),
    ];

    public static LightingPreset? Find(string id) =>
        All.FirstOrDefault(preset => string.Equals(preset.Id, id, StringComparison.OrdinalIgnoreCase));

    public static void Apply(SceneDocument document, string presetId)
    {
        var preset = Find(presetId)
            ?? throw new ArgumentException($"Unknown lighting preset '{presetId}'.");
        var previous = document.Environment;
        document.Environment = new EnvironmentSettings
        {
            BackgroundColor = preset.BackgroundColor.ToArray(),
            AmbientColor = preset.AmbientColor.ToArray(),
            AmbientIntensity = preset.AmbientIntensity,
            ToneMapping = preset.ToneMapping,
            Exposure = preset.Exposure,
            Preset = preset.Id,
            Hdri = previous.Hdri,
            EnvironmentIntensity = previous.EnvironmentIntensity,
            RotationY = previous.RotationY,
            Post = previous.Post,
        };
        var nodes = document.Nodes.Where(node => node.Kind != NodeKind.Light).ToList();
        foreach (var light in preset.Lights)
        {
            nodes.Add(new SceneNode
            {
                Id = light.Id,
                Name = light.Name,
                Kind = NodeKind.Light,
                Transform = new Transform
                {
                    Translation = light.Translation.ToArray(),
                    Rotation = light.Rotation.ToArray(),
                    Scale = [1, 1, 1],
                },
                Light = new LightSettings
                {
                    Kind = light.Kind,
                    Color = light.Color.ToArray(),
                    Intensity = light.Intensity,
                    Range = light.Range,
                    InnerConeAngle = light.InnerConeAngle,
                    OuterConeAngle = light.OuterConeAngle,
                },
            });
        }
        document.Nodes = nodes;
    }
}