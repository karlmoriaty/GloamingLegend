using GloamingLegend.SceneModel;
using Xunit;
using static GloamingLegend.SceneModel.Tests.TestSceneFactory;

namespace GloamingLegend.SceneModel.Tests;

public sealed class SceneValidatorMetadataTests
{
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    public void BlankTagIsRejectedWithNodeScopedPath(string tag)
    {
        var node = Group();
        node.Tags = [tag];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidMetadata, diagnostic.Code);
        Assert.Equal("/nodes/0/tags/0", diagnostic.Path);
    }

    [Fact]
    public void TooLongTagIsRejected()
    {
        var node = Group();
        node.Tags = [new string('t', 65)];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidMetadata, diagnostic.Code);
        Assert.Equal("/nodes/0/tags/0", diagnostic.Path);
    }

    [Fact]
    public void DuplicateTagsAreRejected()
    {
        var node = Group();
        node.Tags = ["furniture", "furniture"];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidMetadata, diagnostic.Code);
        Assert.Equal("/nodes/0/tags/1", diagnostic.Path);
    }

    [Fact]
    public void TagsAreCaseSensitive()
    {
        var node = Group();
        node.Tags = ["Furniture", "furniture"];
        Assert.True(SceneValidator.Validate(WithNodes(node)).IsValid);
    }

    [Fact]
    public void AnchorNameMustBeStableId()
    {
        var node = Group();
        node.Anchors = [new Anchor { Name = "Lamp Mount" }];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidId, diagnostic.Code);
        Assert.Equal("/nodes/0/anchors/0/name", diagnostic.Path);
    }

    [Fact]
    public void DuplicateAnchorNamesAreRejected()
    {
        var node = Group();
        node.Anchors =
        [
            new Anchor { Name = "mount" },
            new Anchor { Name = "mount" },
        ];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidMetadata, diagnostic.Code);
        Assert.Equal("/nodes/0/anchors/1/name", diagnostic.Path);
    }

    [Fact]
    public void AnchorTranslationLengthIsChecked()
    {
        var node = Group();
        node.Anchors = [new Anchor { Name = "mount", Translation = [0, 1] }];
        Assert.Equal(DiagnosticCodes.InvalidTransform, SingleError(WithNodes(node)));
    }

    [Fact]
    public void AnchorRotationMustBeNormalized()
    {
        var node = Group();
        node.Anchors = [new Anchor { Name = "mount", Rotation = [0, 0, 0, 2] }];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.InvalidQuaternion, diagnostic.Code);
        Assert.Equal("/nodes/0/anchors/0/rotation", diagnostic.Path);
    }

    [Fact]
    public void AnchorWithCustomTransformIsAccepted()
    {
        var node = Group();
        node.Anchors = [new Anchor
        {
            Name = "lamp-mount",
            Translation = [0.9, 1.2, 0],
            Rotation = [0, 0.7071067811865476, 0, 0.7071067811865476],
        }];
        Assert.True(SceneValidator.Validate(WithNodes(node)).IsValid);
    }

    [Fact]
    public void DuplicateSlotNamesAreRejected()
    {
        var node = Group("a");
        var other = Group("b");
        node.Slots =
        [
            new SlotReference { Name = "use", TargetNodeId = "b" },
            new SlotReference { Name = "use", TargetNodeId = "b" },
        ];
        var diagnostic = SingleDiagnostic(WithNodes(node, other));
        Assert.Equal(DiagnosticCodes.InvalidMetadata, diagnostic.Code);
        Assert.Equal("/nodes/0/slots/1/name", diagnostic.Path);
    }

    [Fact]
    public void SlotTargetMustExist()
    {
        var node = Group("a");
        node.Slots = [new SlotReference { Name = "use", TargetNodeId = "missing" }];
        var diagnostic = SingleDiagnostic(WithNodes(node));
        Assert.Equal(DiagnosticCodes.MissingReference, diagnostic.Code);
        Assert.Equal("/nodes/0/slots/0/targetNodeId", diagnostic.Path);
    }

    [Fact]
    public void SlotCannotReferenceItsOwnNode()
    {
        var node = Group("a");
        var other = Group("b");
        node.Slots = [new SlotReference { Name = "use", TargetNodeId = "a" }];
        var diagnostic = SingleDiagnostic(WithNodes(node, other));
        Assert.Equal(DiagnosticCodes.InvalidMetadata, diagnostic.Code);
        Assert.Equal("/nodes/0/slots/0/targetNodeId", diagnostic.Path);
    }

    [Fact]
    public void SlotNameMustBeStableId()
    {
        var node = Group("a");
        var other = Group("b");
        node.Slots = [new SlotReference { Name = "Use Slot", TargetNodeId = "b" }];
        var diagnostic = SingleDiagnostic(WithNodes(node, other));
        Assert.Equal(DiagnosticCodes.InvalidId, diagnostic.Code);
    }

    [Fact]
    public void ForwardSlotReferenceIsAccepted()
    {
        var first = Group("a");
        var second = Group("b");
        first.Slots = [new SlotReference { Name = "interaction", TargetNodeId = "b" }];
        Assert.True(SceneValidator.Validate(WithNodes(first, second)).IsValid);
    }

    [Fact]
    public void SemanticSlotCyclesAreAccepted()
    {
        var first = Group("a");
        var second = Group("b");
        first.Slots = [new SlotReference { Name = "link", TargetNodeId = "b" }];
        second.Slots = [new SlotReference { Name = "link", TargetNodeId = "a" }];
        Assert.True(SceneValidator.Validate(WithNodes(first, second)).IsValid);
    }
}