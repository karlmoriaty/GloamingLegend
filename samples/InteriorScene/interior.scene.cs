using System;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Samples;

public sealed class InteriorScene : SceneDefinition
{
    public override SceneDocument Scene()
    {
        return new SceneBuilder("interior", "暮色室内")
            .Environment(environment => environment
                .Background(0.02, 0.022, 0.025)
                .Ambient(1.0, 0.92, 0.8, 0.35))
            .Material("linen", "Linen", material => material
                .BaseColor(0.62, 0.56, 0.48, 1)
                .Roughness(0.82))
            .Material("dark-metal", "Dark metal", material => material
                .BaseColor(0.08, 0.09, 0.1, 1)
                .Metallic(0.75)
                .Roughness(0.3))
            .Material("lamp-glow", "Lamp glow", material => material
                .BaseColor(1, 0.8, 0.45, 0.85)
                .Emissive(1, 0.55, 0.18)
                .AlphaMode(AlphaMode.Blend))
            .Node("room", "Room", NodeKind.Group)
            .Node("floor", "Floor", NodeKind.Mesh, node => node
                .Parent("room")
                .Plane(12, 10)
                .Material("dark-metal"))
            .Node("sofa-01", "Sofa", NodeKind.Mesh, node => node
                .Parent("room")
                .Position(0, 0.45, -2.4)
                .Box(2.4, 0.9, 0.9)
                .Material("linen")
                .Tags("seating", "furniture")
                .Anchor("lamp-mount", new System.Numerics.Vector3(0.9f, 1.2f, 0))
                .Slot("interaction", "sofa-01-trigger"))
            .Node("sofa-01-trigger", "Sofa interaction", NodeKind.Anchor, node => node
                .Parent("sofa-01")
                .Position(0, 0.8, 0.2))
            .Node("lamp-01", "Lamp", NodeKind.Mesh, node => node
                .Parent("room")
                .Position(1.8, 1.4, -2)
                .Sphere(0.28, 24)
                .Material("lamp-glow")
                .Opaque()
                .Tags("lighting", "generated"))
            .Node("sun", "Window sunlight", NodeKind.Light, node => node
                .Parent("room")
                .RotationDegrees(1, 0, 0, -35)
                .Light(light => light
                    .Directional()
                    .Color(1, 0.91, 0.76)
                    .Intensity(2.4)))
            .Node("fill", "Soft fill", NodeKind.Light, node => node
                .Parent("room")
                .Position(-2, 2.2, 1)
                .Light(light => light
                    .Point()
                    .Color(0.72, 0.82, 1)
                    .Intensity(45)
                    .Range(8)))
            .Node("reading-spot", "Reading spotlight", NodeKind.Light, node => node
                .Parent("room")
                .Position(1.8, 2.8, -1.8)
                .RotationDegrees(1, 0, 0, 90)
                .Light(light => light
                    .Spot()
                    .Intensity(80)
                    .Range(6)
                    .Cones(0.18, 0.42)))
            .Node("camera-main", "Main camera", NodeKind.Camera, node => node
                .Position(4, 2.5, 5)
                .PerspectiveCamera(Math.PI / 3, 0.05, 80, 16.0 / 9.0))
            .Node("camera-plan", "Plan camera", NodeKind.Camera, node => node
                .Position(0, 8, 0)
                .OrthographicCamera(6, 5, 0.01, 50))
            .Build();
    }
}