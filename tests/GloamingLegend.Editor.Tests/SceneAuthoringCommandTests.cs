// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using GloamingLegend.Editor;
using GloamingLegend.Editor.Commands;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Editor.Tests;

public sealed class SceneAuthoringCommandTests
{
    [Fact]
    public void AddNodeInsertsAfterParentSubtreeAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var crate = CreateBox("crate", "Crate");
        bus.Execute(new AddNodeCommand(crate, "room"));

        Assert.Equal(["root", "room", "crate", "light", "camera", "marker", "stage"], document.Nodes.Select(node => node.Id));
        var added = store.FindNode("crate")!;
        Assert.Equal("room", added.ParentId);
        Assert.NotSame(crate, added);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Null(store.FindNode("crate"));
    }

    [Fact]
    public void AddNodeAppendsRootlessNodeAndNestsFollowingSiblings()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);

        bus.Execute(new AddNodeCommand(new SceneNode { Id = "cluster", Name = "Cluster", Kind = NodeKind.Group }));
        Assert.Equal("cluster", document.Nodes[^1].Id);
        Assert.Null(document.Nodes[^1].ParentId);

        bus.Execute(new AddNodeCommand(CreateBox("chair", "Chair"), "cluster"));
        bus.Execute(new AddNodeCommand(CreateBox("table", "Table"), "cluster"));
        Assert.Equal(["cluster", "chair", "table"], document.Nodes.Select(node => node.Id).TakeLast(3));

        while (bus.Undo())
        {
        }

        Assert.DoesNotContain(document.Nodes, node => node.Id is "cluster" or "chair" or "table");
    }

    [Fact]
    public void AddNodeRejectsDuplicateIdAndMissingParent()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var duplicate = Assert.Throws<InvalidOperationException>(() => bus.Execute(new AddNodeCommand(CreateBox("room", "Dup"), "root")));
        Assert.Contains("already exists", duplicate.Message);
        var orphan = Assert.Throws<InvalidOperationException>(() => bus.Execute(new AddNodeCommand(CreateBox("crate", "Crate"), "ghost")));
        Assert.Contains("ghost", orphan.Message);

        Assert.Equal(0, bus.UndoCount);
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void DeleteNodeRemovesSubtreeStripsSlotsAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        bus.Execute(new DeleteNodeCommand("root"));

        Assert.Equal(["stage"], document.Nodes.Select(node => node.Id));
        Assert.Empty(store.FindNode("stage")!.Slots);
        SceneJsonSerializer.Serialize(document);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Equal(["aim", "lamp"], store.FindNode("stage")!.Slots.Select(slot => slot.Name));

        bus.Execute(new DeleteNodeCommand("light"));
        Assert.Equal(["aim"], store.FindNode("stage")!.Slots.Select(slot => slot.Name));
        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void DeleteNodeRestoresLeafAtIndexAndRejectsMissingNode()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        Assert.Throws<InvalidOperationException>(() => bus.Execute(new DeleteNodeCommand("ghost")));
        Assert.Equal(0, bus.UndoCount);

        bus.Execute(new DeleteNodeCommand("camera"));
        Assert.Equal(["root", "room", "light", "marker", "stage"], document.Nodes.Select(node => node.Id));
        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void DuplicateNodeCopiesSingleNodeAfterSourceSubtreeAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        bus.Execute(new DuplicateNodeCommand("room", "room-copy"));

        Assert.Equal(["root", "room", "room-copy", "light", "camera", "marker", "stage"], document.Nodes.Select(node => node.Id));
        var copy = store.FindNode("room-copy")!;
        Assert.Equal("Room Copy", copy.Name);
        Assert.Equal("root", copy.ParentId);
        Assert.Equal("linen", copy.MaterialId);
        Assert.Equal(new double[] { 2, 2, 2 }, copy.Geometry!.Size);
        Assert.NotSame(store.FindNode("room")!.Geometry, copy.Geometry);
        Assert.Equal(["door"], copy.Slots.Select(slot => slot.Name));

        Assert.Throws<InvalidOperationException>(() => bus.Execute(new DuplicateNodeCommand("room", "light")));
        Assert.Throws<InvalidOperationException>(() => bus.Execute(new DuplicateNodeCommand("ghost", "ghost-copy")));

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void SetEnvironmentCommandRoundTripsAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var next = new EnvironmentSettings
        {
            BackgroundColor = [0.1, 0.2, 0.3],
            AmbientColor = [0.4, 0.5, 0.6],
            AmbientIntensity = 0.7,
            ToneMapping = ToneMappingKind.Aces,
            Exposure = 1.4,
            Preset = "studio",
        };
        bus.Execute(new SetEnvironmentCommand(next));

        Assert.Equal(new double[] { 0.1, 0.2, 0.3 }, document.Environment.BackgroundColor);
        Assert.Equal(new double[] { 0.4, 0.5, 0.6 }, document.Environment.AmbientColor);
        Assert.Equal(0.7, document.Environment.AmbientIntensity);
        Assert.Equal(ToneMappingKind.Aces, document.Environment.ToneMapping);
        Assert.Equal(1.4, document.Environment.Exposure);
        Assert.Equal("studio", document.Environment.Preset);
        next.Exposure = 9;
        Assert.Equal(1.4, document.Environment.Exposure);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Throws<InvalidOperationException>(() => new SetEnvironmentCommand(new EnvironmentSettings()).Undo(document));
    }

    [Fact]
    public void SetPhysicsCommandRoundTripsAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var next = new PhysicsSettings
        {
            Gravity = [0, -4, 0],
            FixedDeltaSeconds = 0.02,
            Solver = new PhysicsSolverSettings { VelocitySteps = 12 },
            Joints =
            [
                new PhysicsJointSettings
                {
                    Id = "door-hinge",
                    Kind = PhysicsJointKind.Hinge,
                    BodyA = "room",
                    BodyB = "light",
                    Axis = [0, 1, 0],
                    Min = 0,
                    Max = 0.5,
                },
            ],
        };
        bus.Execute(new SetPhysicsCommand(next));

        Assert.Equal(new double[] { 0, -4, 0 }, document.Physics!.Gravity);
        Assert.Equal(0.02, document.Physics.FixedDeltaSeconds);
        Assert.Equal(12, document.Physics.Solver!.VelocitySteps);
        Assert.Equal("door-hinge", Assert.Single(document.Physics.Joints).Id);
        Assert.NotSame(next.Solver, document.Physics.Solver);
        Assert.NotSame(next.Joints, document.Physics.Joints);
        next.FixedDeltaSeconds = 0.25;
        next.Joints[0].Min = -1;
        Assert.Equal(0.02, document.Physics.FixedDeltaSeconds);
        Assert.Equal(0, document.Physics.Joints[0].Min);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Null(document.Physics);
        Assert.Throws<InvalidOperationException>(() => new SetPhysicsCommand(new PhysicsSettings()).Undo(document));
    }

    [Fact]
    public void SetPhysicsSolverCommandRoundTripsAndUndoes()
    {
        var document = CreateScene();
        document.Physics = new PhysicsSettings
        {
            Solver = new PhysicsSolverSettings { VelocitySteps = 8, Baumgarte = 0.3 },
        };
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var next = new PhysicsSolverSettings
        {
            VelocitySteps = 16,
            PositionSteps = 4,
            Baumgarte = 0.25,
            SpeculativeContactDistance = 0.03,
            PenetrationSlop = 0.04,
            MinVelocityForRestitution = 0.5,
            TimeBeforeSleep = 1.2,
            PointVelocitySleepThreshold = 0.05,
        };
        bus.Execute(new SetPhysicsSolverCommand(next));

        var solver = document.Physics!.Solver!;
        Assert.Equal(16, solver.VelocitySteps);
        Assert.Equal(4, solver.PositionSteps);
        Assert.Equal(0.25, solver.Baumgarte);
        Assert.Equal(0.03, solver.SpeculativeContactDistance);
        Assert.Equal(0.04, solver.PenetrationSlop);
        Assert.Equal(0.5, solver.MinVelocityForRestitution);
        Assert.Equal(1.2, solver.TimeBeforeSleep);
        Assert.Equal(0.05, solver.PointVelocitySleepThreshold);
        Assert.NotSame(next, solver);
        next.Baumgarte = 0.9;
        Assert.Equal(0.25, solver.Baumgarte);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Equal(8, document.Physics.Solver!.VelocitySteps);

        bus.Execute(new SetPhysicsSolverCommand(null));
        Assert.Null(document.Physics.Solver);
        Assert.True(bus.Undo());
        Assert.Equal(8, document.Physics.Solver!.VelocitySteps);

        Assert.Throws<InvalidOperationException>(() => new SetPhysicsSolverCommand(next).Undo(document));
        Assert.Throws<InvalidOperationException>(() => new SetPhysicsSolverCommand(next).Execute(CreateScene()));
    }

    [Fact]
    public void SetPhysicsCollisionMatrixCommandRoundTripsAndUndoes()
    {
        var document = CreateScene();
        var previous = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        document.Physics = new PhysicsSettings
        {
            CollisionMatrix = Array.AsReadOnly(previous.ToArray()),
        };
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var next = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        next[0] = 0xFFFFFFFDL;
        next[1] = 0xFFFFFFFEL;
        bus.Execute(new SetPhysicsCollisionMatrixCommand(next));

        var matrix = document.Physics!.CollisionMatrix!;
        Assert.Equal(32, matrix.Count);
        Assert.Equal(0xFFFFFFFDL, matrix[0]);
        Assert.Equal(0xFFFFFFFEL, matrix[1]);
        Assert.Equal(0xFFFFFFFFL, matrix[2]);
        Assert.NotSame(next, matrix);
        next[0] = 0;
        Assert.Equal(0xFFFFFFFDL, matrix[0]);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Equal(0xFFFFFFFFL, document.Physics.CollisionMatrix![0]);

        bus.Execute(new SetPhysicsCollisionMatrixCommand(null));
        Assert.Null(document.Physics.CollisionMatrix);
        Assert.True(bus.Undo());
        Assert.Equal(0xFFFFFFFFL, document.Physics.CollisionMatrix![0]);

        Assert.Throws<InvalidOperationException>(() => new SetPhysicsCollisionMatrixCommand(next).Undo(document));
        Assert.Throws<InvalidOperationException>(() => new SetPhysicsCollisionMatrixCommand(next).Execute(CreateScene()));
    }

    [Fact]
    public void SetPhysicsJointsCommandRoundTripsAndUndoes()
    {
        var document = CreateScene();
        var initialJoint = new PhysicsJointSettings
        {
            Id = "rope-initial",
            Kind = PhysicsJointKind.Distance,
            BodyA = "room",
            BodyB = "light",
            PointA = [0, 1, 0],
            PointB = [0, 0, 0],
            Min = 0.5,
            Max = 1.5,
        };
        document.Physics = new PhysicsSettings { Joints = [initialJoint] };
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var hinge = new PhysicsJointSettings
        {
            Id = "hinge-arm",
            Kind = PhysicsJointKind.Hinge,
            BodyA = "room",
            BodyB = "light",
            PointA = [0, 0.5, 0],
            PointB = [0, 0.5, 0],
            Axis = [0, 0, 1],
            Min = -0.5,
            Max = 0.5,
        };
        var next = new List<PhysicsJointSettings> { hinge };
        bus.Execute(new SetPhysicsJointsCommand(next));

        var joints = document.Physics!.Joints;
        Assert.Single(joints);
        Assert.Equal("hinge-arm", joints[0].Id);
        Assert.NotSame(next, joints);
        Assert.NotSame(hinge, joints[0]);
        hinge.PointA = [9, 9, 9];
        hinge.Axis = [9, 9, 9];
        Assert.Equal(new double[] { 0, 0.5, 0 }, joints[0].PointA);
        Assert.Equal(new double[] { 0, 0, 1 }, joints[0].Axis);

        Assert.True(bus.Undo());
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Equal("rope-initial", document.Physics.Joints[0].Id);

        bus.Execute(new SetPhysicsJointsCommand([]));
        Assert.Empty(document.Physics.Joints);
        Assert.True(bus.Undo());
        Assert.Single(document.Physics.Joints);

        Assert.Throws<InvalidOperationException>(() => new SetPhysicsJointsCommand([]).Undo(document));
        Assert.Throws<InvalidOperationException>(() => new SetPhysicsJointsCommand([]).Execute(CreateScene()));
    }

    [Fact]
    public void SetNodePhysicsBodyCommandRoundTripsAndUndoes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        var next = new PhysicsBodySettings
        {
            Motion = PhysicsMotionKind.Dynamic,
            Friction = 0.8,
            Restitution = 0.2,
            LinearDamping = 0.1,
            AngularDamping = 0.2,
            CollisionLayer = 3,
            Trigger = true,
        };
        bus.Execute(new SetNodePhysicsBodyCommand("room", next));

        var body = store.FindNode("room")!.PhysicsBody!;
        Assert.Equal(PhysicsMotionKind.Dynamic, body.Motion);
        Assert.Equal(0.8, body.Friction);
        Assert.Equal(0.2, body.Restitution);
        Assert.Equal(0.1, body.LinearDamping);
        Assert.Equal(0.2, body.AngularDamping);
        Assert.Equal(3, body.CollisionLayer);
        Assert.True(body.Trigger);
        Assert.NotSame(next, body);
        next.Friction = 0.1;
        Assert.Equal(0.8, body.Friction);

        bus.Execute(new DuplicateNodeCommand("room", "room-copy"));
        var copyBody = store.FindNode("room-copy")!.PhysicsBody!;
        Assert.Equal(PhysicsMotionKind.Dynamic, copyBody.Motion);
        Assert.Equal(0.8, copyBody.Friction);
        Assert.NotSame(body, copyBody);
        bus.Undo();
        bus.Undo();

        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
        Assert.Null(store.FindNode("room")!.PhysicsBody);
        Assert.Throws<InvalidOperationException>(() => new SetNodePhysicsBodyCommand("room", next).Undo(document));
        Assert.Throws<InvalidOperationException>(() => bus.Execute(new SetNodePhysicsBodyCommand("ghost", next)));
        Assert.Equal(0, bus.UndoCount);
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void SetLightPropertyCommandRoundTripsAllProperties()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        bus.Execute(new SetLightPropertyCommand("light", LightProperty.Kind, LightKind.Spot));
        Assert.Equal(LightKind.Spot, store.FindNode("light")!.Light!.Kind);
        Assert.True(bus.Undo());

        bus.Execute(new SetLightPropertyCommand("light", LightProperty.Color, new double[] { 0.9, 0.8, 0.7 }));
        Assert.Equal(new double[] { 0.9, 0.8, 0.7 }, store.FindNode("light")!.Light!.Color);
        Assert.True(bus.Undo());

        bus.Execute(new SetLightPropertyCommand("light", LightProperty.Intensity, 4.5));
        Assert.Equal(4.5, store.FindNode("light")!.Light!.Intensity);
        Assert.True(bus.Undo());

        bus.Execute(new SetLightPropertyCommand("light", LightProperty.Range, 12.0));
        Assert.Equal(12.0, store.FindNode("light")!.Light!.Range);
        Assert.True(bus.Undo());

        bus.Execute(new SetLightPropertyCommand("light", LightProperty.Kind, "spot"));
        bus.Execute(new SetLightPropertyCommand("light", LightProperty.InnerConeAngle, 0.2));
        Assert.Equal(0.2, store.FindNode("light")!.Light!.InnerConeAngle);
        Assert.True(bus.Undo());
        bus.Execute(new SetLightPropertyCommand("light", LightProperty.OuterConeAngle, 0.8));
        Assert.Equal(0.8, store.FindNode("light")!.Light!.OuterConeAngle);
        Assert.True(bus.Undo());
        bus.Execute(new SetLightPropertyCommand("light", LightProperty.Range, null));
        Assert.Null(store.FindNode("light")!.Light!.Range);
        Assert.True(bus.Undo());
        while (bus.Undo())
        {
        }

        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void SetLightPropertyCommandRejectsWrongTargetsAndTypes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        Assert.Throws<ArgumentException>(() => bus.Execute(new SetLightPropertyCommand("light", LightProperty.Intensity, "bright")));
        Assert.Throws<ArgumentException>(() => bus.Execute(new SetLightPropertyCommand("light", LightProperty.Color, new double[] { 1, 1 })));
        Assert.Throws<ArgumentException>(() => bus.Execute(new SetLightPropertyCommand("light", LightProperty.Kind, "flash")));
        Assert.Throws<InvalidOperationException>(() => bus.Execute(new SetLightPropertyCommand("room", LightProperty.Intensity, 2.0)));
        Assert.Throws<InvalidOperationException>(() => bus.Execute(new SetLightPropertyCommand("ghost", LightProperty.Intensity, 2.0)));

        Assert.Equal(0, bus.UndoCount);
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void SetCameraPropertyCommandRoundTripsAllProperties()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Yfov, null));
        Assert.Null(store.FindNode("camera")!.Camera!.Yfov);
        Assert.True(bus.Undo());

        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.AspectRatio, 1.5));
        Assert.Equal(1.5, store.FindNode("camera")!.Camera!.AspectRatio);
        Assert.True(bus.Undo());

        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Znear, 0.05));
        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Zfar, 200.0));
        Assert.Equal(0.05, store.FindNode("camera")!.Camera!.Znear);
        Assert.Equal(200.0, store.FindNode("camera")!.Camera!.Zfar);
        Assert.True(bus.Undo());
        Assert.True(bus.Undo());

        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Yfov, null));
        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Kind, "orthographic"));
        Assert.Equal(CameraKind.Orthographic, store.FindNode("camera")!.Camera!.Kind);
        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Xmag, 2.0));
        Assert.Equal(2.0, store.FindNode("camera")!.Camera!.Xmag);
        Assert.True(bus.Undo());
        bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Ymag, 1.5));
        Assert.Equal(1.5, store.FindNode("camera")!.Camera!.Ymag);
        Assert.True(bus.Undo());
        Assert.True(bus.Undo());
        Assert.True(bus.Undo());

        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    [Fact]
    public void SetCameraPropertyCommandRejectsWrongTargetsAndTypes()
    {
        var document = CreateScene();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bus = new EditorCommandBus(store);
        var initial = SceneJsonSerializer.Serialize(document);

        Assert.Throws<ArgumentException>(() => bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Yfov, "wide")));
        Assert.Throws<ArgumentException>(() => bus.Execute(new SetCameraPropertyCommand("camera", CameraProperty.Kind, "fisheye")));
        Assert.Throws<InvalidOperationException>(() => bus.Execute(new SetCameraPropertyCommand("room", CameraProperty.Yfov, 0.8)));
        Assert.Throws<InvalidOperationException>(() => bus.Execute(new SetCameraPropertyCommand("ghost", CameraProperty.Yfov, 0.8)));

        Assert.Equal(0, bus.UndoCount);
        Assert.Equal(initial, SceneJsonSerializer.Serialize(document));
    }

    private static SceneNode CreateBox(string id, string name) => new()
    {
        Id = id,
        Name = name,
        Kind = NodeKind.Mesh,
        Geometry = new GeometryRef { Kind = GeometryKind.Box, Size = [1, 1, 1] },
    };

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
                    Slots = [new SlotReference { Name = "door", TargetNodeId = "light" }],
                },
                new SceneNode
                {
                    Id = "light",
                    Name = "Light",
                    Kind = NodeKind.Light,
                    ParentId = "root",
                    Light = new LightSettings { Kind = LightKind.Point, Intensity = 2, Range = 8 },
                },
                new SceneNode
                {
                    Id = "camera",
                    Name = "Camera",
                    Kind = NodeKind.Camera,
                    ParentId = "root",
                    Camera = new CameraSettings { Kind = CameraKind.Perspective, Yfov = 0.9 },
                },
                new SceneNode { Id = "marker", Name = "Marker", Kind = NodeKind.Anchor, ParentId = "root" },
                new SceneNode
                {
                    Id = "stage",
                    Name = "Stage",
                    Kind = NodeKind.Group,
                    Slots =
                    [
                        new SlotReference { Name = "aim", TargetNodeId = "room" },
                        new SlotReference { Name = "lamp", TargetNodeId = "light" },
                    ],
                },
            ],
            Materials = [new Material { Id = "linen", Name = "linen", Roughness = 1 }],
            Environment = new EnvironmentSettings(),
        };
    }
}
