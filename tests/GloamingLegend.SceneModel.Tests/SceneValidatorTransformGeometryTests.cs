using GloamingLegend.SceneModel;
using Xunit;
using static GloamingLegend.SceneModel.Tests.TestSceneFactory;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneValidatorTransformGeometryTests
{
    [Fact]
    public void DefaultTransformIsIdentityAndValid()
    {
        Assert.True(SceneValidator.Validate(WithNodes(Group())).IsValid);
    }

    [Theory]
    [InlineData(2)]
    [InlineData(4)]
    public void TranslationLengthMustBeThree(int count)
    {
        var node = Group();
        node.Transform.Translation = Enumerable.Repeat(0.0, count).ToArray();
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidTransform, diagnostic.Code);
        Assert.Equal("/nodes/0/transform/translation", diagnostic.Path);
    }

    [Fact]
    public void RotationLengthMustBeFour()
    {
        var node = Group();
        node.Transform.Rotation = [0, 0, 0];
        Assert.Equal(DiagnosticCodes.InvalidTransform, SingleError(WithNodes(node)));
    }

    [Fact]
    public void ScaleLengthMustBeThree()
    {
        var node = Group();
        node.Transform.Scale = [1, 1];
        Assert.Equal(DiagnosticCodes.InvalidTransform, SingleError(WithNodes(node)));
    }

    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(double.NegativeInfinity)]
    [InlineData(double.MaxValue)]
    public void NonFiniteOrOverflowingTranslationIsRejected(double value)
    {
        var node = Group();
        node.Transform.Translation = [value, 0, 0];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidTransform, diagnostic.Code);
        Assert.Equal("/nodes/0/transform/translation/0", diagnostic.Path);
    }

    [Fact]
    public void MaxFloatTranslationIsAccepted()
    {
        var node = Group();
        node.Transform.Translation = [float.MaxValue, -float.MaxValue, 0];
        Assert.True(SceneValidator.Validate(WithNodes(node)).IsValid);
    }

    [Theory]
    [InlineData(0, 0, 0, 0)]
    [InlineData(1, 0, 0, 1)]
    [InlineData(0, 0, 0, 0.5)]
    public void NonNormalizedQuaternionIsRejected(double x, double y, double z, double w)
    {
        var node = Group();
        node.Transform.Rotation = [x, y, z, w];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidQuaternion, diagnostic.Code);
        Assert.Equal("/nodes/0/transform/rotation", diagnostic.Path);
    }

    [Fact]
    public void QuaternionWithinToleranceIsAccepted()
    {
        var node = Group();
        node.Transform.Rotation = [0, 0, 0, 1.00005];
        Assert.True(SceneValidator.Validate(WithNodes(node)).IsValid);
    }

    [Fact]
    public void NaNQuaternionReportsInvalidNumberWithoutNormalizationDiagnostic()
    {
        var node = Group();
        node.Transform.Rotation = [double.NaN, 0, 0, 1];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidTransform, diagnostic.Code);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    public void ZeroOrNegativeScaleIsRejected(double scale)
    {
        var node = Group();
        node.Transform.Scale = [scale, 1, 1];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidScale, diagnostic.Code);
        Assert.Equal("/nodes/0/transform/scale/0", diagnostic.Path);
    }

    [Fact]
    public void NegativeZeroTranslationIsAccepted()
    {
        var node = Group();
        node.Transform.Translation = [-0.0, 0, 0];
        Assert.True(SceneValidator.Validate(WithNodes(node)).IsValid);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-2)]
    public void BoxDimensionsMustBePositive(double size)
    {
        var diagnostic = SingleDiagnostic(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Box,
            Size = [size, 1, 1],
        })));
        Assert.Equal(DiagnosticCodes.InvalidGeometry, diagnostic.Code);
        Assert.Equal("/nodes/0/geometry/size/0", diagnostic.Path);
    }

    [Fact]
    public void BoxSizeLengthMustBeThree()
    {
        var diagnostic = SingleDiagnostic(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Box,
            Size = [1, 1],
        })));
        Assert.Equal(DiagnosticCodes.InvalidGeometry, diagnostic.Code);
    }

    [Fact]
    public void PlaneSizeLengthMustBeTwo()
    {
        Assert.Equal(DiagnosticCodes.InvalidGeometry, SingleError(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Plane,
            Size = [1, 1, 1],
        }))));
    }

    [Fact]
    public void PlaneDimensionsMustBePositive()
    {
        Assert.Equal(DiagnosticCodes.InvalidGeometry, SingleError(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Plane,
            Size = [0, 1],
        }))));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-0.5)]
    public void SphereRadiusMustBePositive(double radius)
    {
        Assert.Equal(DiagnosticCodes.InvalidGeometry, SingleError(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Sphere,
            Radius = radius,
        }))));
    }

    [Theory]
    [InlineData(2)]
    [InlineData(257)]
    public void SphereSegmentsMustBeWithinRange(int segments)
    {
        var diagnostic = SingleDiagnostic(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Sphere,
            Segments = segments,
        })));
        Assert.Equal(DiagnosticCodes.InvalidGeometry, diagnostic.Code);
        Assert.Equal("/nodes/0/geometry/segments", diagnostic.Path);
    }

    [Theory]
    [InlineData(3)]
    [InlineData(256)]
    public void SphereSegmentBoundariesAreAccepted(int segments)
    {
        Assert.True(SceneValidator.Validate(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Sphere,
            Radius = 2,
            Segments = segments,
        }))).IsValid);
    }

    [Fact]
    public void BoxCannotCarrySphereOrExternalFields()
    {
        var scene = WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Box,
            Radius = 1,
            Segments = 8,
            Uri = "model.glb",
            Node = "root",
        }));
        var result = SceneValidator.Validate(scene);
        Assert.Equal(4, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Fact]
    public void SphereCannotCarrySizeOrExternalFields()
    {
        var scene = WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.Sphere,
            Size = [1, 1, 1],
            Uri = "model.glb",
            Node = "root",
        }));
        var result = SceneValidator.Validate(scene);
        Assert.Equal(3, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Fact]
    public void ExternalCannotCarryBuiltInFields()
    {
        var scene = WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.External,
            Uri = "model.glb",
            Size = [1, 1, 1],
            Radius = 1,
            Segments = 8,
        }));
        var result = SceneValidator.Validate(scene);
        Assert.Equal(3, result.Diagnostics.Count);
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticCodes.InvalidPayload, item.Code));
    }

    [Fact]
    public void UnknownGeometryKindIsRejected()
    {
        Assert.Equal(DiagnosticCodes.InvalidGeometry, SingleError(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = (GeometryKind)42,
        }))));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void ExternalRequiresUri(string? uri)
    {
        var diagnostic = SingleDiagnostic(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.External,
            Uri = uri,
        })));
        Assert.Equal(DiagnosticCodes.RequiredValue, diagnostic.Code);
    }

    [Theory]
    [InlineData("/models/chair.glb")]
    [InlineData("C:/models/chair.glb")]
    [InlineData("C:\\models\\chair.glb")]
    [InlineData("https://example.com/chair.glb")]
    [InlineData("file://chair.glb")]
    [InlineData("../chair.glb")]
    [InlineData("models/../chair.glb")]
    [InlineData("models//chair.glb")]
    [InlineData("models\\chair.glb")]
    [InlineData("chair.fbx")]
    [InlineData("chair.glb.txt")]
    [InlineData("chair")]
    public void InvalidExternalUriIsRejected(string uri)
    {
        var diagnostic = SingleDiagnostic(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.External,
            Uri = uri,
        })));
        Assert.Equal(DiagnosticCodes.InvalidResourcePath, diagnostic.Code);
        Assert.Equal("/nodes/0/geometry/uri", diagnostic.Path);
    }

    [Theory]
    [InlineData("chair.glb")]
    [InlineData("models/chair.glb")]
    [InlineData("models/CHAIR.GLTF")]
    public void ExternalUriShapeIsAcceptedWithoutSourceDirectory(string uri)
    {
        Assert.True(SceneValidator.Validate(WithNodes(Mesh(geometry: new GeometryRef
        {
            Kind = GeometryKind.External,
            Uri = uri,
            Node = "RootNode",
        }))).IsValid);
    }

    [Fact]
    public void MissingExternalFileIsRejectedWhenSourceDirectoryProvided()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-tests-");
        try
        {
            var diagnostic = SingleDiagnostic(WithNodes(Mesh(geometry: new GeometryRef
            {
                Kind = GeometryKind.External,
                Uri = "models/chair.glb",
            })), directory.FullName);
            Assert.Equal(DiagnosticCodes.MissingResource, diagnostic.Code);
        }
        finally
        {
            Directory.Delete(directory.FullName, recursive: true);
        }
    }

    [Fact]
    public void ExistingExternalFileIsAccepted()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-tests-");
        try
        {
            Directory.CreateDirectory(Path.Combine(directory.FullName, "models"));
            File.WriteAllBytes(Path.Combine(directory.FullName, "models", "chair.glb"), [0x67, 0x6C, 0x54, 0x46]);
            Assert.True(SceneValidator.Validate(WithNodes(Mesh(geometry: new GeometryRef
            {
                Kind = GeometryKind.External,
                Uri = "models/chair.glb",
            })), directory.FullName).IsValid);
        }
        finally
        {
            Directory.Delete(directory.FullName, recursive: true);
        }
    }
}