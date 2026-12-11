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