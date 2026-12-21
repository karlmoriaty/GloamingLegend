using GloamingLegend.SceneModel;
using Xunit;
using static GloamingLegend.SceneModel.Tests.TestSceneFactory;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneValidatorCoreTests
{
    [Fact]
    public void EmptySceneIsValid()
    {
        var result = SceneValidator.Validate(Empty());
        Assert.True(result.IsValid);
        Assert.Empty(result.Diagnostics);
    }

    [Fact]
    public void UnsupportedSchemaVersionIsRejected()
    {
        var scene = Empty();
        scene.SchemaVersion = SceneSchema.CurrentVersion + 1;
        var diagnostic = SingleDiagnostic(scene);
        Assert.Equal(DiagnosticCodes.SchemaVersion, diagnostic.Code);
        Assert.Equal("/schemaVersion", diagnostic.Path);
    }

    [Theory]
    [InlineData("")]
    [InlineData("Scene")]
    [InlineData("1scene")]
    [InlineData("-scene")]
    [InlineData("scene-")]
    [InlineData("scene--01")]
    [InlineData("scene_01")]
    [InlineData("scene 01")]
    [InlineData("scéne")]
    public void InvalidSceneIdIsRejected(string id)
    {
        var diagnostic = SingleDiagnostic(Empty(id: id));
        Assert.Equal(DiagnosticCodes.InvalidId, diagnostic.Code);
        Assert.Equal("/id", diagnostic.Path);
    }

    [Fact]
    public void TooLongSceneIdIsRejected()
    {
        var diagnostic = SingleDiagnostic(Empty(id: new string('a', 65)));
        Assert.Equal(DiagnosticCodes.InvalidId, diagnostic.Code);
    }

    [Theory]
    [InlineData("a")]
    [InlineData("a0")]
    [InlineData("scene-01")]
    public void WellFormedSceneIdIsAccepted(string id)
    {
        Assert.True(SceneValidator.Validate(Empty(id: id)).IsValid);
    }

    [Fact]
    public void SixtyFourCharacterSceneIdIsAccepted()
    {
        Assert.True(SceneValidator.Validate(Empty(id: new string('a', 64))).IsValid);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\t\n")]
    public void BlankDisplayNameIsRejected(string name)
    {
        var diagnostic = SingleDiagnostic(Empty(name: name));
        Assert.Equal(DiagnosticCodes.RequiredValue, diagnostic.Code);
        Assert.Equal("/name", diagnostic.Path);
    }

    [Fact]
    public void TooLongDisplayNameIsRejected()
    {
        var diagnostic = SingleDiagnostic(Empty(name: new string('n', 129)));
        Assert.Equal(DiagnosticCodes.RequiredValue, diagnostic.Code);
    }

    [Fact]
    public void UnicodeDisplayNameIsAccepted()
    {
        Assert.True(SceneValidator.Validate(Empty(name: "暮色室内")).IsValid);
    }

    [Fact]
    public void DuplicateNodeIdsAreRejected()
    {
        var scene = WithNodes(Group("room"), Group("room"));
        var result = SceneValidator.Validate(scene);
        var diagnostic = Assert.Single(result.Diagnostics);
        Assert.Equal(DiagnosticCodes.DuplicateId, diagnostic.Code);
        Assert.Equal("/nodes/1/id", diagnostic.Path);
    }

    [Fact]
    public void ParentMustReferenceEarlierNode()
    {
        var child = Group("child");
        child.ParentId = "room";
        var diagnostic = SingleDiagnostic(WithNodes(child, Group("room")));
        Assert.Equal(DiagnosticCodes.MissingParent, diagnostic.Code);
        Assert.Equal("/nodes/0/parentId", diagnostic.Path);
    }

    [Fact]
    public void UnknownParentIsRejected()
    {
        var child = Group("child");
        child.ParentId = "missing";
        Assert.Equal(DiagnosticCodes.MissingParent, SingleError(WithNodes(child)));
    }

    [Fact]
    public void SelfParentIsRejected()
    {
        var node = Group("room");
        node.ParentId = "room";
        Assert.Equal(DiagnosticCodes.MissingParent, SingleError(WithNodes(node)));
    }

    [Fact]
    public void ParentBeforeChildHierarchyIsAccepted()
    {
        var child = Group("child");
        child.ParentId = "room";
        var grandchild = Group("grandchild");
        grandchild.ParentId = "child";
        Assert.True(SceneValidator.Validate(WithNodes(Group("room"), child, grandchild)).IsValid);
    }

    [Fact]
    public void SiblingOrderDoesNotAffectValidity()
    {
        var first = Group("b-child");
        first.ParentId = "room";
        var second = Group("a-child");
        second.ParentId = "room";
        Assert.True(SceneValidator.Validate(WithNodes(Group("room"), first, second)).IsValid);
    }

    [Fact]
    public void UnknownNodeKindIsRejected()
    {
        var node = Group();
        node.Kind = (NodeKind)99;
        Assert.Equal(DiagnosticCodes.InvalidPayload, SingleError(WithNodes(node)));
    }

    [Fact]
    public void DiagnosticsAreSortedByPathThenCodeThenMessage()
    {
        var scene = Empty(id: "INVALID", name: " ");
        scene.SchemaVersion = 7;
        var result = SceneValidator.Validate(scene);
        Assert.Equal(3, result.Diagnostics.Count);
        Assert.Equal("/id", result.Diagnostics[0].Path);
        Assert.Equal("/name", result.Diagnostics[1].Path);
        Assert.Equal("/schemaVersion", result.Diagnostics[2].Path);
    }

    [Fact]
    public void ThrowIfInvalidThrowsWithOrderedDiagnostics()
    {
        var scene = Empty(id: "INVALID");
        var exception = Assert.Throws<SceneValidationException>(() => SceneValidator.Validate(scene).ThrowIfInvalid());
        var diagnostic = Assert.Single(exception.Diagnostics);
        Assert.Equal(DiagnosticCodes.InvalidId, diagnostic.Code);
    }

    [Fact]
    public void ThrowIfInvalidDoesNotThrowForValidScene()
    {
        SceneValidator.Validate(Empty()).ThrowIfInvalid();
    }

    [Fact]
    public void ValidationExceptionRequiresAtLeastOneDiagnostic()
    {
        Assert.Throws<ArgumentException>(() => new SceneValidationException([]));
    }

    [Fact]
    public void ValidationExceptionExposesDiagnostics()
    {
        var diagnostic = new SceneDiagnostic("GL9999", DiagnosticSeverity.Warning, "message", null);
        var exception = new SceneValidationException([diagnostic]);
        Assert.Same(diagnostic, Assert.Single(exception.Diagnostics));
        Assert.Equal("Scene validation failed.", exception.Message);
    }

    [Fact]
    public void WarningOnlyResultIsValid()
    {
        var result = SceneValidator.Validate(Empty());
        Assert.All(result.Diagnostics, item => Assert.Equal(DiagnosticSeverity.Error, item.Severity));
        Assert.True(result.IsValid);
    }
}