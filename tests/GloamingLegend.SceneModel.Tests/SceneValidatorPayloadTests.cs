using GloamingLegend.SceneModel;
using Xunit;
using static GloamingLegend.SceneModel.Tests.TestSceneFactory;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneValidatorPayloadTests
{
    [Fact]
    public void MeshRequiresGeometry()
    {
        var node = Mesh();
        node.Geometry = null;
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.RequiredValue, diagnostic.Code);
        Assert.Equal("/nodes/0/geometry", diagnostic.Path);
    }

    [Fact]
    public void MeshCannotCarryLightOrCamera()
    {
        var node = Mesh();
        node.Light = new LightSettings { Kind = LightKind.Point };
        node.Camera = new CameraSettings { Kind = CameraKind.Perspective };
        var result = SceneValidator.Validate(WithNodes(node));
        Assert.Equal(2, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Fact]
    public void LightNodeRequiresSettings()
    {
        var node = Group("lamp");
        node.Kind = NodeKind.Light;
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.RequiredValue, diagnostic.Code);
        Assert.Equal("/nodes/0/light", diagnostic.Path);
    }

    [Fact]
    public void CameraNodeRequiresSettings()
    {
        var node = Group("camera");
        node.Kind = NodeKind.Camera;
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.RequiredValue, diagnostic.Code);
        Assert.Equal("/nodes/0/camera", diagnostic.Path);
    }

    [Fact]
    public void GroupCannotCarryAnyPayload()
    {
        var node = Group();
        node.Geometry = new GeometryRef { Kind = GeometryKind.Box };
        node.Light = new LightSettings { Kind = LightKind.Point };
        node.Camera = new CameraSettings { Kind = CameraKind.Perspective };
        var result = SceneValidator.Validate(WithNodes(node));
        Assert.Equal(3, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Fact]
    public void NonMeshCannotReferenceMaterial()
    {
        var node = Group();
        node.MaterialId = "linen";
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidPayload, diagnostic.Code);
        Assert.Equal("/nodes/0/materialId", diagnostic.Path);
    }

    [Fact]
    public void UnknownMaterialReferenceIsRejected()
    {
        var node = Mesh();
        node.MaterialId = "linen";
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.MissingReference, diagnostic.Code);
        Assert.Equal("/nodes/0/materialId", diagnostic.Path);
    }

    [Fact]
    public void DeclaredMaterialReferenceIsAccepted()
    {
        var node = Mesh();
        node.MaterialId = "linen";
        Assert.True(SceneValidator.Validate(WithMaterial(Material(), node)).IsValid);
    }

    [Fact]
    public void DuplicateMaterialIdIsRejected()
    {
        var scene = Empty();
        scene.Materials = [Material(), Material()];
        var diagnostic = SingleDiagnostic(scene);
        Assert.Equal(DiagnosticCodes.DuplicateId, diagnostic.Code);
        Assert.Equal("/materials/1/id", diagnostic.Path);
    }

    [Fact]
    public void MaterialBaseColorMustHaveFourComponents()
    {
        var material = Material();
        material.BaseColor = [1, 1, 1];
        Assert.Equal(DiagnosticCodes.InvalidMaterial, SingleError(WithMaterial(material)));
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(1.1)]
    public void MaterialBaseColorComponentsAreClampedToUnitRange(double value)
    {
        var material = Material();
        material.BaseColor = [value, 0, 0, 1];
        var diagnostic = SingleDiagnostic(WithMaterial(material));
        Assert.Equal(DiagnosticCodes.InvalidMaterial, diagnostic.Code);
        Assert.Equal("/materials/0/baseColor/0", diagnostic.Path);
    }

    [Theory]
    [InlineData(-0.01)]
    [InlineData(1.01)]
    public void MetallicMustBeWithinUnitRange(double value)
    {
        var material = Material();
        material.Metallic = value;
        Assert.Equal(DiagnosticCodes.InvalidMaterial, SingleError(WithMaterial(material)));
    }

    [Theory]
    [InlineData(-0.01)]
    [InlineData(1.01)]
    public void RoughnessMustBeWithinUnitRange(double value)
    {
        var material = Material();
        material.Roughness = value;
        Assert.Equal(DiagnosticCodes.InvalidMaterial, SingleError(WithMaterial(material)));
    }

    [Fact]
    public void NegativeEmissiveIsRejected()
    {
        var material = Material();
        material.Emissive = [-0.1, 0, 0];
        Assert.Equal(DiagnosticCodes.InvalidMaterial, SingleError(WithMaterial(material)));
    }

    [Fact]
    public void EmissiveAboveOneIsAccepted()
    {
        var material = Material();
        material.Emissive = [4, 3, 2];
        Assert.True(SceneValidator.Validate(WithMaterial(material)).IsValid);
    }

    [Theory]
    [InlineData(-0.1)]
    [InlineData(1.5)]
    public void AlphaCutoffMustBeWithinUnitRange(double value)
    {
        var material = Material();
        material.AlphaMode = AlphaMode.Mask;
        material.AlphaCutoff = value;
        Assert.Equal(DiagnosticCodes.InvalidMaterial, SingleError(WithMaterial(material)));
    }

    [Fact]
    public void AlphaCutoffOutsideMaskModeIsRejected()
    {
        var material = Material();
        material.AlphaCutoff = 0.5;
        var diagnostic = SingleDiagnostic(WithMaterial(material));
        Assert.Equal(DiagnosticCodes.InvalidMaterial, diagnostic.Code);
        Assert.Equal("/materials/0/alphaCutoff", diagnostic.Path);
    }

    [Fact]
    public void MaskModeWithCutoffIsAccepted()
    {
        var material = Material();
        material.AlphaMode = AlphaMode.Mask;
        material.AlphaCutoff = 0.25;
        Assert.True(SceneValidator.Validate(WithMaterial(material)).IsValid);
    }

    [Fact]
    public void UnknownAlphaModeIsRejected()
    {
        var material = Material();
        material.AlphaMode = (AlphaMode)9;
        Assert.Equal(DiagnosticCodes.InvalidMaterial, SingleError(WithMaterial(material)));
    }

    [Fact]
    public void UnknownLightKindIsRejected()
    {
        var light = new LightSettings { Kind = (LightKind)9 };
        Assert.Equal(DiagnosticCodes.InvalidLight, SingleError(WithNodes(Light(light))));
    }

    [Fact]
    public void NegativeLightIntensityIsRejected()
    {
        var light = new LightSettings { Kind = LightKind.Point, Intensity = -1 };
        Assert.Equal(DiagnosticCodes.InvalidLight, SingleError(WithNodes(Light(light))));
    }

    [Fact]
    public void InfiniteLightIntensityIsRejected()
    {
        var light = new LightSettings { Kind = LightKind.Point, Intensity = double.PositiveInfinity };
        Assert.Equal(DiagnosticCodes.InvalidLight, SingleError(WithNodes(Light(light))));
    }

    [Fact]
    public void LightColorOutOfRangeIsRejected()
    {
        var light = new LightSettings { Kind = LightKind.Point, Color = [2, 0, 0] };
        Assert.Equal(DiagnosticCodes.InvalidLight, SingleError(WithNodes(Light(light))));
    }

    [Fact]
    public void DirectionalLightCannotHaveRange()
    {
        var light = new LightSettings { Kind = LightKind.Directional, Range = 10 };
        var diagnostic = SingleDiagnostic(WithNodes(Light(light)));
        Assert.Equal(DiagnosticCodes.InvalidLight, diagnostic.Code);
        Assert.Equal("/nodes/0/light/range", diagnostic.Path);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-5)]
    public void LightRangeMustBePositive(double range)
    {
        var light = new LightSettings { Kind = LightKind.Point, Range = range };
        Assert.Equal(DiagnosticCodes.InvalidLight, SingleError(WithNodes(Light(light))));
    }

    [Fact]
    public void PointLightWithRangeIsAccepted()
    {
        var light = new LightSettings { Kind = LightKind.Point, Range = 12.5 };
        Assert.True(SceneValidator.Validate(WithNodes(Light(light))).IsValid);
    }

    [Fact]
    public void NonSpotLightCannotHaveConeAngles()
    {
        var light = new LightSettings { Kind = LightKind.Point, InnerConeAngle = 0.1, OuterConeAngle = 0.5 };
        var result = SceneValidator.Validate(WithNodes(Light(light)));
        Assert.Equal(2, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Theory]
    [InlineData(-0.1, 0.5)]
    [InlineData(0.5, 0.5)]
    [InlineData(0.6, 0.5)]
    [InlineData(0.1, 1.6)]
    public void InvalidSpotConesAreRejected(double inner, double outer)
    {
        var light = new LightSettings { Kind = LightKind.Spot, InnerConeAngle = inner, OuterConeAngle = outer };
        var diagnostic = SingleDiagnostic(WithNodes(Light(light)));
        Assert.Equal(DiagnosticCodes.InvalidLight, diagnostic.Code);
        Assert.Equal("/nodes/0/light", diagnostic.Path);
    }

    [Fact]
    public void ValidSpotConesAreAccepted()
    {
        var light = new LightSettings { Kind = LightKind.Spot, InnerConeAngle = 0.2, OuterConeAngle = 0.6 };
        Assert.True(SceneValidator.Validate(WithNodes(Light(light))).IsValid);
    }

    [Fact]
    public void SpotDefaultsAreAccepted()
    {
        var light = new LightSettings { Kind = LightKind.Spot };
        Assert.True(SceneValidator.Validate(WithNodes(Light(light))).IsValid);
    }

    [Fact]
    public void UnknownCameraKindIsRejected()
    {
        var camera = new CameraSettings { Kind = (CameraKind)7 };
        Assert.Equal(DiagnosticCodes.InvalidCamera, SingleError(WithNodes(Camera(camera))));
    }

    [Fact]
    public void PerspectiveCannotCarryOrthographicMagnitudes()
    {
        var camera = new CameraSettings { Kind = CameraKind.Perspective, Xmag = 1, Ymag = 1 };
        var result = SceneValidator.Validate(WithNodes(Camera(camera)));
        Assert.Equal(2, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Fact]
    public void OrthographicCannotCarryPerspectiveFields()
    {
        var camera = new CameraSettings { Kind = CameraKind.Orthographic, AspectRatio = 1.5, Yfov = 1 };
        var result = SceneValidator.Validate(WithNodes(Camera(camera)));
        Assert.Equal(2, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(3.141592653589793)]
    [InlineData(-1)]
    public void PerspectiveYfovMustBeWithinOpenInterval(double yfov)
    {
        var camera = new CameraSettings { Kind = CameraKind.Perspective, Yfov = yfov };
        Assert.Equal(DiagnosticCodes.InvalidCamera, SingleError(WithNodes(Camera(camera))));
    }

    [Fact]
    public void PerspectiveZnearMustBePositive()
    {
        var camera = new CameraSettings { Kind = CameraKind.Perspective, Znear = 0 };
        Assert.Equal(DiagnosticCodes.InvalidCamera, SingleError(WithNodes(Camera(camera))));
    }

    [Fact]
    public void PerspectiveAspectRatioMustBePositive()
    {
        var camera = new CameraSettings { Kind = CameraKind.Perspective, AspectRatio = 0 };
        Assert.Equal(DiagnosticCodes.InvalidCamera, SingleError(WithNodes(Camera(camera))));
    }

    [Fact]
    public void ZfarMustExceedZnear()
    {
        var camera = new CameraSettings { Kind = CameraKind.Perspective, Znear = 0.5, Zfar = 0.5 };
        var diagnostic = SingleDiagnostic(WithNodes(Camera(camera)));
        Assert.Equal(DiagnosticCodes.InvalidCamera, diagnostic.Code);
        Assert.Equal("/nodes/0/camera/zfar", diagnostic.Path);
    }

    [Fact]
    public void OrthographicZnearCannotBeNegative()
    {
        var camera = new CameraSettings { Kind = CameraKind.Orthographic, Znear = -0.1 };
        Assert.Equal(DiagnosticCodes.InvalidCamera, SingleError(WithNodes(Camera(camera))));
    }

    [Fact]
    public void OrthographicMagnitudesMustBePositive()
    {
        var camera = new CameraSettings { Kind = CameraKind.Orthographic, Xmag = 0 };
        Assert.Equal(DiagnosticCodes.InvalidCamera, SingleError(WithNodes(Camera(camera))));
    }

    [Fact]
    public void OrthographicZfarDefaultIsUsedWhenOmitted()
    {
        var camera = new CameraSettings { Kind = CameraKind.Orthographic, Znear = 0 };
        Assert.True(SceneValidator.Validate(WithNodes(Camera(camera))).IsValid);
    }

    [Fact]
    public void FullPerspectiveCameraIsAccepted()
    {
        var camera = new CameraSettings
        {
            Kind = CameraKind.Perspective,
            AspectRatio = 16.0 / 9,
            Yfov = 0.8,
            Znear = 0.05,
            Zfar = 250,
        };
        Assert.True(SceneValidator.Validate(WithNodes(Camera(camera))).IsValid);
    }

    [Fact]
    public void EnvironmentColorOutOfRangeIsRejected()
    {
        var scene = Empty();
        scene.Environment.BackgroundColor = [1.2, 0, 0];
        var diagnostic = SingleDiagnostic(scene);
        Assert.Equal(DiagnosticCodes.InvalidEnvironment, diagnostic.Code);
        Assert.Equal("/environment/backgroundColor/0", diagnostic.Path);
    }

    [Fact]
    public void EnvironmentAmbientColorLengthIsChecked()
    {
        var scene = Empty();
        scene.Environment.AmbientColor = [1, 1];
        Assert.Equal(DiagnosticCodes.InvalidEnvironment, SingleError(scene));
    }

    [Fact]
    public void NegativeAmbientIntensityIsRejected()
    {
        var scene = Empty();
        scene.Environment.AmbientIntensity = -0.2;
        var diagnostic = SingleDiagnostic(scene);
        Assert.Equal(DiagnosticCodes.InvalidEnvironment, diagnostic.Code);
        Assert.Equal("/environment/ambientIntensity", diagnostic.Path);
    }

    [Fact]
    public void CustomEnvironmentIsAccepted()
    {
        var scene = Empty();
        scene.Environment.BackgroundColor = [0.02, 0.022, 0.025];
        scene.Environment.AmbientColor = [1, 0.92, 0.8];
        scene.Environment.AmbientIntensity = 0.35;
        Assert.True(SceneValidator.Validate(scene).IsValid);
    }
}