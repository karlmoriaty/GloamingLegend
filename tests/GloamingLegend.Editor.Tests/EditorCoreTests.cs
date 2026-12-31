using GloamingLegend.Editor;
using GloamingLegend.Editor.Commands;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Editor.Tests;

public sealed class EditorCoreTests
{
    [Fact]
    public void BusRestoresInitialSnapshotAfterHundredUndos()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        for (var index = 1; index <= 100; index++)
        {
            bus.Execute(new RenameNodeCommand("room", $"room-{index}"));
        }

        Assert.Equal(100, bus.UndoCount);
        while (bus.Undo())
        {
        }
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Equal(100, bus.RedoCount);

        while (bus.Redo())
        {
        }
        Assert.Equal("room-100", store.FindNode("room")!.Name);
    }

    [Fact]
    public void BusEvictsOldestUndoAtCapacity()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        for (var index = 1; index <= EditorCommandBus.Capacity + 1; index++)
        {
            bus.Execute(new RenameNodeCommand("room", $"room-{index}"));
        }

        Assert.Equal(EditorCommandBus.Capacity, bus.UndoCount);
        while (bus.Undo())
        {
        }
        Assert.Equal("room-1", store.FindNode("room")!.Name);
    }

    [Fact]
    public void NewCommandClearsRedo()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        bus.Execute(new RenameNodeCommand("room", "first"));
        Assert.True(bus.Undo());
        Assert.Equal(1, bus.RedoCount);
        bus.Execute(new RenameNodeCommand("room", "second"));
        Assert.Equal(0, bus.RedoCount);
    }

    [Fact]
    public void TransformCommandRoundTrips()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        bus.Execute(new SetNodeTransformCommand("room", [1, 2, 3], [0, 0, 0, 1], [2, 2, 2]));
        Assert.Equal([1d, 2d, 3d], store.FindNode("room")!.Transform.Translation);
        bus.Undo();
        Assert.Equal([0d, 0d, 0d], store.FindNode("room")!.Transform.Translation);
    }

    [Fact]
    public void MaterialCommandRoundTrips()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.Roughness, 0.5d));
        Assert.Equal(0.5d, store.FindMaterial("linen")!.Roughness);
        bus.Undo();
        Assert.Equal(1d, store.FindMaterial("linen")!.Roughness);
    }

    [Fact]
    public void MaterialCommandRoundTripsAllProperties()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.BaseColor, new[] { 0.1, 0.2, 0.3, 1d }));
        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.Metallic, 0.6d));
        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.Roughness, 0.25d));
        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.Emissive, new[] { 0.05, 0d, 0d }));
        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.DoubleSided, true));
        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.AlphaMode, AlphaMode.Mask));
        bus.Execute(new SetMaterialPropertyCommand("linen", MaterialProperty.AlphaCutoff, 0.4d));

        var material = store.FindMaterial("linen")!;
        Assert.Equal([0.1d, 0.2d, 0.3d, 1d], material.BaseColor.ToArray());
        Assert.Equal(0.6d, material.Metallic);
        Assert.Equal(0.25d, material.Roughness);
        Assert.Equal([0.05d, 0d, 0d], material.Emissive.ToArray());
        Assert.True(material.DoubleSided);
        Assert.Equal(AlphaMode.Mask, material.AlphaMode);
        Assert.Equal(0.4d, material.AlphaCutoff);

        while (bus.Undo())
        {
        }
        var reverted = store.FindMaterial("linen")!;
        Assert.Equal([1d, 1d, 1d, 1d], reverted.BaseColor.ToArray());
        Assert.Equal(0d, reverted.Metallic);
        Assert.Equal(1d, reverted.Roughness);
        Assert.Equal([0d, 0d, 0d], reverted.Emissive.ToArray());
        Assert.False(reverted.DoubleSided);
        Assert.Equal(AlphaMode.Opaque, reverted.AlphaMode);
        Assert.Null(reverted.AlphaCutoff);
    }

    [Fact]
    public void InspectorExposesEditableMaterialFields()
    {
        var document = CreateScene();
        var room = document.Nodes.Single(node => node.Id == "room");
        var section = Assert.Single(InspectorModelBuilder.Build(document, room), item => item.Title == "材质");
        var ids = section.Fields.Select(field => field.Id).ToArray();

        Assert.Contains("material.baseColor", ids);
        Assert.Contains("material.metallic", ids);
        Assert.Contains("material.roughness", ids);
        Assert.Contains("material.emissive", ids);
        Assert.Contains("material.doubleSided", ids);
        Assert.Contains("material.alphaMode", ids);
        Assert.Contains("material.alphaCutoff", ids);
        Assert.True(section.Fields.Single(field => field.Id == "material.id").ReadOnly);
        Assert.All(section.Fields.Where(field => field.Id != "material.id"), field => Assert.False(field.ReadOnly));
    }

    [Fact]
    public void InspectorExposesPhysicsBodyFields()
    {
        var document = CreateScene();
        var room = document.Nodes.Single(node => node.Id == "room");
        room.PhysicsBody = new PhysicsBodySettings
        {
            Motion = PhysicsMotionKind.Dynamic,
            Friction = 0.8,
            Restitution = 0.2,
            LinearDamping = 0.1,
            AngularDamping = 0.2,
            CollisionLayer = 3,
            Trigger = true,
        };

        var section = Assert.Single(InspectorModelBuilder.Build(document, room), item => item.Title == "物理");
        Assert.Equal("dynamic", section.Fields.Single(field => field.Id == "physics.motion").Value);
        Assert.Equal("0.8", section.Fields.Single(field => field.Id == "physics.friction").Value);
        Assert.Equal("3", section.Fields.Single(field => field.Id == "physics.collisionLayer").Value);
        Assert.Equal("true", section.Fields.Single(field => field.Id == "physics.trigger").Value);

        var opaqueSection = Assert.Single(InspectorModelBuilder.Build(document, room, effectiveOpaque: true), item => item.Title == "物理");
        Assert.All(opaqueSection.Fields, field => Assert.True(field.ReadOnly));
    }

    [Fact]
    public void LightingPresetCommandAppliesAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var originalNodeCount = store.RequireDocument().Nodes.Count;

        bus.Execute(new ApplyLightingPresetCommand("studio"));
        var applied = store.RequireDocument();
        Assert.Equal("studio", applied.Environment.Preset);
        Assert.Equal(ToneMappingKind.Aces, applied.Environment.ToneMapping);
        Assert.True(applied.Nodes.Count(node => node.Kind == NodeKind.Light) >= 3);

        bus.Undo();
        var reverted = store.RequireDocument();
        Assert.Equal("custom", reverted.Environment.Preset);
        Assert.Equal(originalNodeCount, reverted.Nodes.Count);
    }

    [Fact]
    public void TreeBuilderKeepsHierarchyAndOrphansAsRoots()
    {
        var document = CreateScene();
        var orphan = new SceneNode { Id = "orphan", Name = "Orphan", Kind = NodeKind.Mesh, ParentId = "missing" };
        document = new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = document.Id,
            Name = document.Name,
            Nodes = [.. document.Nodes, orphan],
            Materials = document.Materials,
            Environment = document.Environment,
        };

        var roots = SceneTreeBuilder.Build(document);
        var root = Assert.Single(roots, node => node.Id == "root");
        Assert.Equal(2, root.Children.Count);
        Assert.Contains(roots, node => node.Id == "orphan");
    }

    [Fact]
    public void InspectorMarksOpaqueNodesReadOnly()
    {
        var document = CreateScene();
        var editable = document.Nodes.Single(node => node.Id == "room");
        var opaque = new SceneNode { Id = "generated", Name = "Generated", Kind = NodeKind.Mesh, Opaque = true };

        var editableSections = InspectorModelBuilder.Build(document, editable);
        var opaqueSections = InspectorModelBuilder.Build(document, opaque);
        Assert.Contains(editableSections.SelectMany(section => section.Fields), field => !field.ReadOnly);
        Assert.All(opaqueSections.SelectMany(section => section.Fields), field => Assert.True(field.ReadOnly));
    }

    [Fact]
    public void LayoutSettingsRoundTripAndFallback()
    {
        var directory = Directory.CreateTempSubdirectory("gloaming-editor-layout-");
        try
        {
            var path = Path.Combine(directory.FullName, "editor-layout.json");
            var settings = new EditorLayoutSettings { LeftWidth = 333, BottomCollapsed = true };
            settings.Save(path);
            var loaded = EditorLayoutSettings.Load(path);
            Assert.Equal(333, loaded.LeftWidth);
            Assert.True(loaded.BottomCollapsed);

            File.WriteAllText(path, "{not-json");
            Assert.Equal(280, EditorLayoutSettings.Load(path).LeftWidth);
        }
        finally
        {
            directory.Delete(recursive: true);
        }
    }

    [Fact]
    public void CommandRegistrySearchesTitlesAndRejectsDuplicates()
    {
        var registry = new CommandRegistry();
        registry.Register(new EditorCommandDescriptor("rename-node", "重命名选中", "F2"));
        registry.Register(new EditorCommandDescriptor("reset-transform", "重置变换", null));

        Assert.Single(registry.Search("重命名"));
        Assert.Single(registry.Search("f2"));
        Assert.Equal(2, registry.Search("").Count);
        Assert.Throws<InvalidOperationException>(() =>
            registry.Register(new EditorCommandDescriptor("rename-node", "重复", null)));
    }

    [Fact]
    public void TreeBuilderMarksNonDesignerNodesOpaque()
    {
        var document = CreateScene();
        var designerNodeIds = new HashSet<string>(StringComparer.Ordinal) { "root", "room" };
        var roots = SceneTreeBuilder.Build(document, designerNodeIds);
        var all = Flatten(roots).ToDictionary(node => node.Id, StringComparer.Ordinal);
        Assert.False(all["room"].Opaque);
        Assert.True(all["light"].Opaque);
    }

    [Fact]
    public void InspectorEffectiveOpaqueMakesFieldsReadOnly()
    {
        var document = CreateScene();
        var room = document.Nodes.Single(node => node.Id == "room");
        var sections = InspectorModelBuilder.Build(document, room, effectiveOpaque: true);
        Assert.All(sections.SelectMany(section => section.Fields), field => Assert.True(field.ReadOnly));
    }

    [Fact]
    public void CommandBusEmitsAuditHashes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var audits = new List<CommandAuditEntry>();
        bus.Audit += (_, entry) => audits.Add(entry);

        bus.Execute(new RenameNodeCommand("room", "Renamed"));
        Assert.Single(audits);
        Assert.NotEqual(audits[0].BeforeHash, audits[0].AfterHash);
        bus.Undo();
        Assert.Equal(2, audits.Count);
        Assert.Equal(audits[0].BeforeHash, audits[1].AfterHash);
    }

    [Fact]
    public void AnimationTrimAndKeyframeMoveRoundTrip()
    {
        var document = CreateScene();
        document.Animations =
        [
            new AnimationClip
            {
                Id = "move",
                Name = "Move",
                Duration = 2,
                Tracks =
                [
                    new AnimationTrack
                    {
                        NodeId = "room",
                        Property = AnimationProperty.Translation,
                        Keyframes =
                        [
                            new AnimationKeyframe { Time = 0, Value = [0, 0, 0] },
                            new AnimationKeyframe { Time = 1, Value = [1, 0, 0] },
                            new AnimationKeyframe { Time = 2, Value = [2, 0, 0] },
                        ],
                    },
                ],
            },
        ];
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        bus.Execute(new SetAnimationClipRangeCommand("move", 0, 1.5));
        var clip = Assert.Single(store.RequireDocument().Animations);
        Assert.Equal(1.5, clip.Duration, 5);
        Assert.Equal([0.0, 1.0], clip.Tracks[0].Keyframes.Select(keyframe => keyframe.Time).ToArray());

        bus.Undo();
        clip = Assert.Single(store.RequireDocument().Animations);
        Assert.Equal(2.0, clip.Duration, 5);
        Assert.Equal(3, clip.Tracks[0].Keyframes.Count);

        bus.Execute(new MoveAnimationKeyframeCommand("move", 0, 1, 0.25));
        clip = Assert.Single(store.RequireDocument().Animations);
        Assert.Equal([0.0, 0.25, 2.0], clip.Tracks[0].Keyframes.Select(keyframe => keyframe.Time).ToArray());

        bus.Undo();
        clip = Assert.Single(store.RequireDocument().Animations);
        Assert.Equal([0.0, 1.0, 2.0], clip.Tracks[0].Keyframes.Select(keyframe => keyframe.Time).ToArray());
    }

    private static IEnumerable<SceneTreeNode> Flatten(IEnumerable<SceneTreeNode> nodes)
    {
        foreach (var node in nodes)
        {
            yield return node;
            foreach (var child in Flatten(node.Children)) yield return child;
        }
    }

    private static SceneDocument CreateScene()
    {
        return new SceneDocument
        {
            SchemaVersion = SceneSchema.CurrentVersion,
            Id = "scene",
            Name = "Scene",
            Nodes =
            [
                new SceneNode { Id = "root", Name = "Root", Kind = NodeKind.Group },
                new SceneNode
                {
                    Id = "room",
                    Name = "Room",
                    Kind = NodeKind.Mesh,
                    ParentId = "root",
                    MaterialId = "linen",
                    Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [2, 2, 2] },
                },
                new SceneNode
                {
                    Id = "light",
                    Name = "Light",
                    Kind = NodeKind.Light,
                    ParentId = "root",
                    Light = new LightSettings { Kind = LightKind.Point, Intensity = 2 },
                },
            ],
            Materials =
            [
                new Material { Id = "linen", Name = "linen", Roughness = 1 },
            ],
            Environment = new EnvironmentSettings(),
        };
    }
}