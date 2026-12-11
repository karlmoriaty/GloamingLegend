// GLOAMINGLEGEND-HASH: 86678b8b1b7576d54e595d9dc8ffa9baf0a84ba0d707585d68dab44123a81529
using System;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Samples;
public partial class InteriorScene
{
    partial void ComposeDesigner(SceneBuilder builder)
    {
        builder.Material("dark-metal", "Dark metal", material => material.BaseColor(0.08d, 0.09d, 0.1d, 1d).Metallic(0.75d).Roughness(0.3d));
        builder.Material("lamp-glow", "Lamp glow", material => material.BaseColor(1d, 0.8d, 0.45d, 0.85d).Emissive(1d, 0.55d, 0.18d).AlphaMode(AlphaMode.Blend));
        builder.Material("linen", "Linen", material => material.BaseColor(0.62d, 0.56d, 0.48d, 1d).Roughness(0.82d));
        builder.Node("room", "Room", NodeKind.Group);
        builder.Node("floor", "Floor", NodeKind.Mesh, node => node.Parent("room").Plane(12d, 10d).Material("dark-metal"));
        builder.Node("sofa-01", "Sofa", NodeKind.Mesh, node => node.Parent("room").Transform(new Transform { Translation = new[] { 0d, 0.45d, -2.4d }, Rotation = new[] { 0d, 0d, 0d, 1d }, Scale = new[] { 1d, 1d, 1d } }).Box(2.4d, 0.9d, 0.9d).Material("linen").Tags("furniture", "seating").Anchor("lamp-mount", new System.Numerics.Vector3(0.8999999761581421f, 1.2000000476837158f, 0f)).Slot("interaction", "sofa-01-trigger"));
        builder.Node("sofa-01-trigger", "Sofa interaction", NodeKind.Anchor, node => node.Parent("sofa-01").Transform(new Transform { Translation = new[] { 0d, 0.8d, 0.2d }, Rotation = new[] { 0d, 0d, 0d, 1d }, Scale = new[] { 1d, 1d, 1d } }));
        builder.Node("lamp-01", "Lamp", NodeKind.Mesh, node => node.Parent("room").Transform(new Transform { Translation = new[] { 1.8d, 1.4d, -2d }, Rotation = new[] { 0d, 0d, 0d, 1d }, Scale = new[] { 1d, 1d, 1d } }).Sphere(0.28d, 24).Material("lamp-glow").Opaque().Tags("generated", "lighting"));
        builder.Node("sun", "Window sunlight", NodeKind.Light, node => node.Parent("room").Transform(new Transform { Translation = new[] { 0d, 0d, 0d }, Rotation = new[] { -0.30070579051971436d, 0d, 0d, 0.9537169337272644d }, Scale = new[] { 1d, 1d, 1d } }).Light(light => light.Directional().Color(1d, 0.91d, 0.76d).Intensity(2.4d)));
        builder.Node("fill", "Soft fill", NodeKind.Light, node => node.Parent("room").Transform(new Transform { Translation = new[] { -2d, 2.2d, 1d }, Rotation = new[] { 0d, 0d, 0d, 1d }, Scale = new[] { 1d, 1d, 1d } }).Light(light => light.Point().Color(0.72d, 0.82d, 1d).Intensity(45d).Range(8d)));
        builder.Node("reading-spot", "Reading spotlight", NodeKind.Light, node => node.Parent("room").Transform(new Transform { Translation = new[] { 1.8d, 2.8d, -1.8d }, Rotation = new[] { 0.7071067690849304d, 0d, 0d, 0.7071067690849304d }, Scale = new[] { 1d, 1d, 1d } }).Light(light => light.Spot().Intensity(80d).Range(6d).Cones(0.18d, 0.42d)));
        builder.Node("camera-main", "Main camera", NodeKind.Camera, node => node.Transform(new Transform { Translation = new[] { 4d, 2.5d, 5d }, Rotation = new[] { 0d, 0d, 0d, 1d }, Scale = new[] { 1d, 1d, 1d } }).PerspectiveCamera(1.0471975511965976d, 0.05d, 80d, 1.7777777777777777d));
        builder.Node("camera-plan", "Plan camera", NodeKind.Camera, node => node.Transform(new Transform { Translation = new[] { 0d, 8d, 0d }, Rotation = new[] { 0d, 0d, 0d, 1d }, Scale = new[] { 1d, 1d, 1d } }).OrthographicCamera(6d, 5d, 0.01d, 50d));
    }
}
