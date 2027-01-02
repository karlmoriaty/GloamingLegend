// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;
using GloamingLegend.Editor;
using GloamingLegend.Editor.Workbench;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.Editor.Tests;

public sealed class WorkbenchBridgeTests
{
    [Fact]
    public void HelloReturnsProtocolVersionHostAndCapabilities()
    {
        var (_, _, bridge) = Create();
        var response = Parse(bridge.Handle("{\"id\":7,\"type\":\"workbench.hello\",\"protocolVersion\":1}"));
        Assert.Equal(7, response.GetProperty("id").GetInt32());
        Assert.True(response.GetProperty("ok").GetBoolean());
        var result = response.GetProperty("result");
        Assert.Equal(1, result.GetProperty("protocolVersion").GetInt32());
        Assert.Equal("gloaming-workbench-bridge", result.GetProperty("host").GetString());
        Assert.Contains("scene.authoring", result.GetProperty("capabilities").EnumerateArray().Select(item => item.GetString()));
        Assert.Contains("drift.check", result.GetProperty("capabilities").EnumerateArray().Select(item => item.GetString()));
        Assert.Contains("native.draft", result.GetProperty("capabilities").EnumerateArray().Select(item => item.GetString()));
        Assert.Contains("viewport.state", result.GetProperty("capabilities").EnumerateArray().Select(item => item.GetString()));
    }

    [Fact]
    public void NativeOpenIsUnavailableWithoutHandler()
    {
        var (_, _, bridge) = Create();
        var error = Error(bridge, """{"id":3,"type":"native.open"}""");
        Assert.Equal("GLW7002", error.GetProperty("code").GetString());
    }

    [Fact]
    public void NativeOpenInvokesHandlerAndReportsFailures()
    {
        var store = new SceneDocumentStore();
        store.Load(CreateScene());
        var calls = 0;
        var opening = new WorkbenchBridge(store, nativeDraftHandler: () => { calls++; return true; });
        var opened = Ok(opening, """{"id":4,"type":"native.open"}""");
        Assert.True(opened.GetProperty("opened").GetBoolean());
        Assert.Equal(1, calls);

        var failing = new WorkbenchBridge(store, nativeDraftHandler: () => false);
        var error = Error(failing, """{"id":5,"type":"native.open"}""");
        Assert.Equal("GLW2001", error.GetProperty("code").GetString());
    }

    [Fact]
    public void ViewportStateIsUnavailableWithoutHandlers()
    {
        var (_, _, bridge) = Create();
        Assert.Equal("GLW7002", Error(bridge, """{"id":3,"type":"viewport.state.load"}""").GetProperty("code").GetString());
        Assert.Equal("GLW7002", Error(bridge, """{"id":4,"type":"viewport.state.save","state":{"version":1}}""").GetProperty("code").GetString());
    }

    [Fact]
    public void ViewportStateLoadIgnoresMissingCorruptOrNonObjectSidecars()
    {
        var store = new SceneDocumentStore();
        store.Load(CreateScene());
        Assert.Equal(JsonValueKind.Null, Ok(new WorkbenchBridge(store, viewportStateLoad: () => null), """{"id":3,"type":"viewport.state.load"}""").GetProperty("state").ValueKind);
        Assert.Equal(JsonValueKind.Null, Ok(new WorkbenchBridge(store, viewportStateLoad: () => "{not json"), """{"id":4,"type":"viewport.state.load"}""").GetProperty("state").ValueKind);
        Assert.Equal(JsonValueKind.Null, Ok(new WorkbenchBridge(store, viewportStateLoad: () => "[1,2]"), """{"id":5,"type":"viewport.state.load"}""").GetProperty("state").ValueKind);

        var loaded = Ok(new WorkbenchBridge(store, viewportStateLoad: () => """{"version":1,"bookmarks":[{"slot":1}],"section":{"enabled":true}}"""),
            """{"id":6,"type":"viewport.state.load"}""");
        var state = loaded.GetProperty("state");
        Assert.Equal(1, state.GetProperty("version").GetInt32());
        Assert.Equal(1, state.GetProperty("bookmarks")[0].GetProperty("slot").GetInt32());
        Assert.True(state.GetProperty("section").GetProperty("enabled").GetBoolean());
    }

    [Fact]
    public void ViewportStateSaveValidatesStateAndReportsFailure()
    {
        var store = new SceneDocumentStore();
        store.Load(CreateScene());
        string? saved = null;
        var bridge = new WorkbenchBridge(store, viewportStateSave: json => { saved = json; return true; });
        var result = Ok(bridge, """{"id":3,"type":"viewport.state.save","state":{"version":1,"bookmarks":[],"section":{"enabled":false}}}""");
        Assert.True(result.GetProperty("saved").GetBoolean());
        Assert.NotNull(saved);
        using (var document = JsonDocument.Parse(saved!))
        {
            Assert.Equal(1, document.RootElement.GetProperty("version").GetInt32());
            Assert.False(document.RootElement.GetProperty("section").GetProperty("enabled").GetBoolean());
        }
        Assert.Equal("GLW1004", Error(bridge, """{"id":4,"type":"viewport.state.save","state":[1]}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, """{"id":5,"type":"viewport.state.save"}""").GetProperty("code").GetString());

        var failing = new WorkbenchBridge(store, viewportStateSave: _ => false);
        Assert.Equal("GLW2001", Error(failing, """{"id":6,"type":"viewport.state.save","state":{"version":1}}""").GetProperty("code").GetString());
    }

    [Fact]
    public void DriftCheckIsUnavailableWithoutHandler()
    {
        var (_, _, bridge) = Create();
        var request = $$"""{"id":3,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":640,"height":360}""";
        var error = Error(bridge, request);
        Assert.Equal("GLW7002", error.GetProperty("code").GetString());
    }

    [Fact]
    public void DriftCheckValidatesArgumentsAndForwardsRequest()
    {
        var store = new SceneDocumentStore();
        store.Load(CreateScene());
        WorkbenchDriftRequest? captured = null;
        var bridge = new WorkbenchBridge(
            store,
            driftHandler: request =>
            {
                captured = request;
                return new WorkbenchDriftResultDto(640, 360, 1.25, 0.05, request.ThresholdPercent, false, null,
                    "faithful.png", "native.png", "report.json");
            });

        var result = Ok(bridge, $$"""{"id":4,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":640,"height":360}""");
        Assert.NotNull(captured);
        Assert.Equal(640, captured!.Width);
        Assert.Equal(360, captured.Height);
        Assert.Equal(5, captured.ThresholdPercent);
        Assert.Equal(Convert.FromBase64String(PngSignatureBase64), captured.FaithfulPng);
        Assert.Equal(640, result.GetProperty("width").GetInt32());
        Assert.Equal(360, result.GetProperty("height").GetInt32());
        Assert.Equal(1.25, result.GetProperty("meanDiffPercent").GetDouble());
        Assert.Equal(0.05, result.GetProperty("changedPixelRatio").GetDouble());
        Assert.Equal(5, result.GetProperty("thresholdPercent").GetDouble());
        Assert.False(result.GetProperty("warning").GetBoolean());
        Assert.Equal(JsonValueKind.Null, result.GetProperty("error").ValueKind);
        Assert.Equal("faithful.png", result.GetProperty("faithfulPng").GetString());
        Assert.Equal("native.png", result.GetProperty("nativePng").GetString());
        Assert.Equal("report.json", result.GetProperty("reportPath").GetString());

        Ok(bridge, $$"""{"id":5,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":1280,"height":720,"thresholdPercent":2.5}""");
        Assert.Equal(1280, captured!.Width);
        Assert.Equal(720, captured.Height);
        Assert.Equal(2.5, captured.ThresholdPercent);

        Assert.Equal("GLW1004", Error(bridge, """{"id":6,"type":"drift.check","width":640,"height":360}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, """{"id":7,"type":"drift.check","faithfulPngBase64":"@@@","width":640,"height":360}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, """{"id":8,"type":"drift.check","faithfulPngBase64":"QUJD","width":640,"height":360}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, $$"""{"id":9,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":8,"height":360}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, $$"""{"id":10,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":640,"height":5000}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, $$"""{"id":11,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":640,"height":360,"thresholdPercent":-1}""").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, $$"""{"id":12,"type":"drift.check","faithfulPngBase64":"{{PngSignatureBase64}}","width":640,"height":360,"thresholdPercent":101}""").GetProperty("code").GetString());
    }

    private const string PngSignatureBase64 = "iVBORw0KGgo=";

    [Fact]
    public void HelloRejectsMismatchedProtocolVersion()
    {
        var (_, _, bridge) = Create();
        var error = Error(bridge, "{\"id\":8,\"type\":\"workbench.hello\",\"protocolVersion\":2}");
        Assert.Equal("GLW1006", error.GetProperty("code").GetString());
        Assert.Equal(8, Parse(bridge.Handle("{\"id\":8,\"type\":\"workbench.hello\",\"protocolVersion\":2}")).GetProperty("id").GetInt32());
    }

    [Fact]
    public void SnapshotProjectsTreeMaterialsWorldAndHistory()
    {
        var (_, _, bridge) = Create();
        var snapshot = Ok(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}");
        Assert.Equal(1, snapshot.GetProperty("protocolVersion").GetInt32());
        Assert.Equal("scene", snapshot.GetProperty("scene").GetProperty("id").GetString());
        Assert.Equal("Scene", snapshot.GetProperty("scene").GetProperty("name").GetString());
        Assert.Equal(4, snapshot.GetProperty("nodeCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, snapshot.GetProperty("selection").ValueKind);

        var tree = snapshot.GetProperty("tree");
        Assert.Equal(1, tree.GetArrayLength());
        Assert.Equal("root", tree[0].GetProperty("id").GetString());
        Assert.Equal("group", tree[0].GetProperty("kind").GetString());
        Assert.True(tree[0].GetProperty("opaque").GetBoolean());
        var childIds = tree[0].GetProperty("children").EnumerateArray().Select(item => item.GetProperty("id").GetString()!).ToArray();
        Assert.Equal(["room", "light", "cam"], childIds);

        var material = snapshot.GetProperty("materials")[0];
        Assert.Equal("linen", material.GetProperty("id").GetString());
        Assert.Equal("opaque", material.GetProperty("alphaMode").GetString());
        Assert.Equal(JsonValueKind.Null, material.GetProperty("alphaCutoff").ValueKind);

        var world = snapshot.GetProperty("world");
        Assert.Equal("linear", world.GetProperty("toneMapping").GetString());
        Assert.Equal("custom", world.GetProperty("preset").GetString());

        var history = snapshot.GetProperty("history");
        Assert.Equal(0, history.GetProperty("undoCount").GetInt32());
        Assert.False(history.GetProperty("dirty").GetBoolean());
        Assert.False(history.GetProperty("canUndo").GetBoolean());
        Assert.Equal(EditorCommandBus.Capacity, history.GetProperty("capacity").GetInt32());

        var animations = snapshot.GetProperty("animations");
        Assert.Equal(1, animations.GetArrayLength());
        var clip = animations[0];
        Assert.Equal("lamp-pulse", clip.GetProperty("id").GetString());
        Assert.Equal("Lamp pulse", clip.GetProperty("name").GetString());
        Assert.Equal(4, clip.GetProperty("duration").GetDouble());
        var track = clip.GetProperty("tracks")[0];
        Assert.Equal("light", track.GetProperty("nodeId").GetString());
        Assert.Equal("translation", track.GetProperty("property").GetString());
        Assert.Equal(2, track.GetProperty("keyframes").GetArrayLength());
        Assert.Equal([0, 1, 0], track.GetProperty("keyframes")[1].GetProperty("value").EnumerateArray().Select(item => item.GetDouble()));

        var problems = snapshot.GetProperty("problems");
        Assert.Equal(JsonValueKind.Array, problems.ValueKind);
        Assert.Equal(0, problems.GetArrayLength());
    }

    [Fact]
    public void SnapshotReportsValidationProblems()
    {
        var document = CreateScene();
        document.Nodes = document.Nodes
            .Select(node => node.Id == "room" ? CloneWithGhostMaterial(node) : node)
            .ToList();
        var store = new SceneDocumentStore();
        store.Load(document);
        var bridge = new WorkbenchBridge(store);
        var problems = Ok(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}").GetProperty("problems");
        Assert.True(problems.GetArrayLength() > 0);
        var first = problems.EnumerateArray().First();
        Assert.Equal("error", first.GetProperty("severity").GetString());
        Assert.Contains("materialId", first.GetProperty("path").GetString());
        Assert.False(string.IsNullOrWhiteSpace(first.GetProperty("code").GetString()));
        Assert.False(string.IsNullOrWhiteSpace(first.GetProperty("message").GetString()));
    }

    private static SceneNode CloneWithGhostMaterial(SceneNode node)
    {
        return new SceneNode
        {
            Id = node.Id,
            Name = node.Name,
            Kind = node.Kind,
            ParentId = node.ParentId,
            Transform = node.Transform,
            Geometry = node.Geometry,
            MaterialId = "ghost-material",
            Opaque = node.Opaque,
        };
    }

    [Fact]
    public void SelectProjectsStructuredDetailsAndReadOnlyState()
    {
        var (_, _, bridge) = Create();
        var selected = Ok(bridge, "{\"id\":2,\"type\":\"scene.select\",\"nodeId\":\"room\"}");
        var selection = selected.GetProperty("selection");
        Assert.Equal("room", selection.GetProperty("nodeId").GetString());
        Assert.Equal("mesh", selection.GetProperty("kind").GetString());
        Assert.Equal("root", selection.GetProperty("parentId").GetString());
        Assert.False(selection.GetProperty("readOnly").GetBoolean());
        Assert.Equal("linen", selection.GetProperty("materialId").GetString());
        Assert.Equal("linen", selection.GetProperty("material").GetProperty("name").GetString());
        Assert.Equal("box", selection.GetProperty("geometry").GetProperty("kind").GetString());
        Assert.Equal(3, selection.GetProperty("geometry").GetProperty("size").GetArrayLength());
        Assert.Equal([0, 0, 0], selection.GetProperty("transform").GetProperty("translation").EnumerateArray().Select(item => item.GetDouble()));
        var sectionTitles = selection.GetProperty("sections").EnumerateArray().Select(item => item.GetProperty("title").GetString()).ToArray();
        Assert.Contains("对象", sectionTitles);
        Assert.Contains("变换", sectionTitles);
        Assert.Contains("材质", sectionTitles);

        var opaque = Ok(bridge, "{\"id\":3,\"type\":\"scene.select\",\"nodeId\":\"root\"}").GetProperty("selection");
        Assert.True(opaque.GetProperty("readOnly").GetBoolean());
        Assert.All(opaque.GetProperty("sections").EnumerateArray().SelectMany(section => section.GetProperty("fields").EnumerateArray()),
            field => Assert.True(field.GetProperty("readOnly").GetBoolean()));

        var cleared = Ok(bridge, "{\"id\":4,\"type\":\"scene.select\",\"nodeId\":null}");
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("selection").ValueKind);

        var missing = Error(bridge, "{\"id\":5,\"type\":\"scene.select\",\"nodeId\":\"nope\"}");
        Assert.Equal("GLW2002", missing.GetProperty("code").GetString());
    }

    [Fact]
    public void RenameCommandMarksDirtyAndSupportsUndoRedo()
    {
        var (_, _, bridge) = Create();
        Ok(bridge, "{\"id\":1,\"type\":\"scene.select\",\"nodeId\":\"room\"}");
        var renamed = Ok(bridge, Command(2, "renameNode", "{\"nodeId\":\"room\",\"name\":\"Hall\"}"));
        Assert.Equal("Hall", renamed.GetProperty("selection").GetProperty("name").GetString());
        Assert.Equal("Hall", renamed.GetProperty("tree")[0].GetProperty("children")[0].GetProperty("name").GetString());
        Assert.True(renamed.GetProperty("history").GetProperty("dirty").GetBoolean());
        Assert.Equal(1, renamed.GetProperty("history").GetProperty("undoCount").GetInt32());
        Assert.True(bridge.IsDirty);

        var undone = Ok(bridge, "{\"id\":3,\"type\":\"edit.undo\"}");
        Assert.Equal("Room", undone.GetProperty("selection").GetProperty("name").GetString());
        Assert.Equal(1, undone.GetProperty("history").GetProperty("redoCount").GetInt32());
        Assert.True(undone.GetProperty("history").GetProperty("canRedo").GetBoolean());

        var redone = Ok(bridge, "{\"id\":4,\"type\":\"edit.redo\"}");
        Assert.Equal("Hall", redone.GetProperty("selection").GetProperty("name").GetString());
        Assert.Equal(0, redone.GetProperty("history").GetProperty("redoCount").GetInt32());

        bridge.MarkSaved();
        Assert.False(bridge.IsDirty);
        var afterSave = Ok(bridge, Command(5, "renameNode", "{\"nodeId\":\"room\",\"name\":\"Lounge\"}"));
        Assert.True(afterSave.GetProperty("history").GetProperty("dirty").GetBoolean());
    }

    [Fact]
    public void TransformAndDuplicateAndDeleteFlowThroughTheBus()
    {
        var (_, _, bridge) = Create();
        Ok(bridge, "{\"id\":1,\"type\":\"scene.select\",\"nodeId\":\"room\"}");
        var moved = Ok(bridge, Command(2, "setNodeTransform",
            "{\"nodeId\":\"room\",\"translation\":[1,2,3],\"rotation\":[0,0,0,1],\"scale\":[2,2,2]}"));
        var transform = moved.GetProperty("selection").GetProperty("transform");
        Assert.Equal([1, 2, 3], transform.GetProperty("translation").EnumerateArray().Select(item => item.GetDouble()));
        Assert.Equal([2, 2, 2], transform.GetProperty("scale").EnumerateArray().Select(item => item.GetDouble()));

        var duplicated = Ok(bridge, Command(3, "duplicateNode", "{\"nodeId\":\"room\",\"newId\":\"room-copy\"}"));
        Assert.Equal("room-copy", duplicated.GetProperty("selection").GetProperty("nodeId").GetString());
        Assert.Equal("Room Copy", duplicated.GetProperty("selection").GetProperty("name").GetString());
        Assert.Equal(5, duplicated.GetProperty("nodeCount").GetInt32());

        Ok(bridge, "{\"id\":4,\"type\":\"scene.select\",\"nodeId\":\"room\"}");
        var deleted = Ok(bridge, Command(5, "deleteNode", "{\"nodeId\":\"room\"}"));
        Assert.Equal(JsonValueKind.Null, deleted.GetProperty("selection").ValueKind);
        Assert.Equal(4, deleted.GetProperty("nodeCount").GetInt32());

        var restored = Ok(bridge, "{\"id\":6,\"type\":\"edit.undo\"}");
        Assert.Equal(5, restored.GetProperty("nodeCount").GetInt32());
    }

    [Fact]
    public void AddNodeAcceptsPrimitivePayloadsAndRejectsBadGeometry()
    {
        var (_, _, bridge) = Create();
        var added = Ok(bridge, Command(1, "addNode",
            "{\"node\":{\"id\":\"lamp-1\",\"name\":\"lamp-1\",\"kind\":\"light\",\"light\":{\"kind\":\"point\",\"color\":[1,0.86,0.68],\"intensity\":20,\"range\":8}},\"parentId\":null}"));
        Assert.Equal(5, added.GetProperty("nodeCount").GetInt32());
        var selected = Ok(bridge, "{\"id\":2,\"type\":\"scene.select\",\"nodeId\":\"lamp-1\"}").GetProperty("selection");
        Assert.Equal("light", selected.GetProperty("kind").GetString());
        Assert.Equal("point", selected.GetProperty("light").GetProperty("kind").GetString());
        Assert.Equal(20, selected.GetProperty("light").GetProperty("intensity").GetDouble());
        Assert.Equal(8, selected.GetProperty("light").GetProperty("range").GetDouble());

        var primitive = Ok(bridge, Command(3, "addNode",
            "{\"node\":{\"id\":\"box-1\",\"name\":\"box-1\",\"kind\":\"mesh\",\"geometry\":{\"kind\":\"box\",\"size\":[1,1,1]}},\"parentId\":\"root\"}"));
        Assert.Equal(6, primitive.GetProperty("nodeCount").GetInt32());
        var box = Ok(bridge, "{\"id\":4,\"type\":\"scene.select\",\"nodeId\":\"box-1\"}").GetProperty("selection");
        Assert.Equal("mesh", box.GetProperty("kind").GetString());
        Assert.Equal("root", box.GetProperty("parentId").GetString());
        Assert.Equal([1, 1, 1], box.GetProperty("geometry").GetProperty("size").EnumerateArray().Select(item => item.GetDouble()));

        var badGeometry = Error(bridge, Command(5, "addNode",
            "{\"node\":{\"id\":\"bad\",\"name\":\"bad\",\"kind\":\"mesh\",\"geometry\":{\"kind\":\"box\",\"size\":[1,1]}},\"parentId\":null}"));
        Assert.Equal("GLW1004", badGeometry.GetProperty("code").GetString());
        var conflicting = Error(bridge, Command(6, "addNode",
            "{\"node\":{\"id\":\"room\",\"name\":\"dup\",\"kind\":\"group\"},\"parentId\":null}"));
        Assert.Equal("GLW2001", conflicting.GetProperty("code").GetString());
    }

    [Fact]
    public void LightCameraAndMaterialPropertiesRoundTrip()
    {
        var (_, _, bridge) = Create();
        Ok(bridge, Command(1, "setLightProperty", "{\"nodeId\":\"light\",\"property\":\"intensity\",\"value\":42}"));
        Ok(bridge, Command(2, "setLightProperty", "{\"nodeId\":\"light\",\"property\":\"kind\",\"value\":\"spot\"}"));
        Ok(bridge, Command(3, "setLightProperty", "{\"nodeId\":\"light\",\"property\":\"innerConeAngle\",\"value\":0.2}"));
        var light = Ok(bridge, "{\"id\":4,\"type\":\"scene.select\",\"nodeId\":\"light\"}").GetProperty("selection").GetProperty("light");
        Assert.Equal(42, light.GetProperty("intensity").GetDouble());
        Assert.Equal("spot", light.GetProperty("kind").GetString());
        Assert.Equal(0.2, light.GetProperty("innerConeAngle").GetDouble());

        Ok(bridge, Command(5, "setCameraProperty", "{\"nodeId\":\"cam\",\"property\":\"yfov\",\"value\":0.6}"));
        var camera = Ok(bridge, "{\"id\":7,\"type\":\"scene.select\",\"nodeId\":\"cam\"}").GetProperty("selection").GetProperty("camera");
        Assert.Equal(0.6, camera.GetProperty("yfov").GetDouble());
        Assert.Equal("perspective", camera.GetProperty("kind").GetString());

        var undoBeforeFailure = Ok(bridge, "{\"id\":71,\"type\":\"scene.snapshot\"}").GetProperty("history").GetProperty("undoCount").GetInt32();
        var invalidCamera = Error(bridge, Command(72, "setCameraProperty", "{\"nodeId\":\"cam\",\"property\":\"kind\",\"value\":\"orthographic\"}"));
        Assert.Equal("GLW2001", invalidCamera.GetProperty("code").GetString());
        Assert.Contains("场景校验失败", invalidCamera.GetProperty("message").GetString());
        var afterFailure = Ok(bridge, "{\"id\":73,\"type\":\"scene.select\",\"nodeId\":\"cam\"}").GetProperty("selection");
        Assert.Equal("perspective", afterFailure.GetProperty("camera").GetProperty("kind").GetString());
        Assert.Equal(0.6, afterFailure.GetProperty("camera").GetProperty("yfov").GetDouble());
        Assert.Equal(undoBeforeFailure, Ok(bridge, "{\"id\":74,\"type\":\"scene.snapshot\"}").GetProperty("history").GetProperty("undoCount").GetInt32());

        var material = Ok(bridge, Command(8, "setMaterialProperty",
            "{\"materialId\":\"linen\",\"property\":\"roughness\",\"value\":0.3}"));
        Assert.Equal(0.3, material.GetProperty("materials")[0].GetProperty("roughness").GetDouble());
        Ok(bridge, Command(9, "setMaterialProperty", "{\"materialId\":\"linen\",\"property\":\"baseColor\",\"value\":[0.2,0.3,0.4,1]}"));
        Ok(bridge, Command(10, "setMaterialProperty", "{\"materialId\":\"linen\",\"property\":\"alphaMode\",\"value\":\"mask\"}"));
        Ok(bridge, Command(11, "setMaterialProperty", "{\"materialId\":\"linen\",\"property\":\"alphaCutoff\",\"value\":0.5}"));
        Ok(bridge, Command(12, "setMaterialProperty", "{\"materialId\":\"linen\",\"property\":\"doubleSided\",\"value\":true}"));
        var updated = Ok(bridge, "{\"id\":13,\"type\":\"scene.snapshot\"}").GetProperty("materials")[0];
        Assert.Equal([0.2, 0.3, 0.4, 1], updated.GetProperty("baseColor").EnumerateArray().Select(item => item.GetDouble()));
        Assert.Equal("mask", updated.GetProperty("alphaMode").GetString());
        Assert.Equal(0.5, updated.GetProperty("alphaCutoff").GetDouble());
        Assert.True(updated.GetProperty("doubleSided").GetBoolean());

        var badProperty = Error(bridge, Command(14, "setMaterialProperty", "{\"materialId\":\"linen\",\"property\":\"shininess\",\"value\":1}"));
        Assert.Equal("GLW1004", badProperty.GetProperty("code").GetString());
        var badMode = Error(bridge, Command(15, "setMaterialProperty", "{\"materialId\":\"linen\",\"property\":\"alphaMode\",\"value\":\"glass\"}"));
        Assert.Equal("GLW1004", badMode.GetProperty("code").GetString());
    }

    [Fact]
    public void EnvironmentEditsAndLightingPresetsUpdateWorld()
    {
        var (_, _, bridge) = Create();
        var world = Ok(bridge, Command(1, "setEnvironment",
            "{\"exposure\":1.4,\"toneMapping\":\"aces\",\"ambientIntensity\":0.5,\"backgroundColor\":[0.1,0.1,0.1]}"));
        var settings = world.GetProperty("world");
        Assert.Equal(1.4, settings.GetProperty("exposure").GetDouble());
        Assert.Equal("aces", settings.GetProperty("toneMapping").GetString());
        Assert.Equal(0.5, settings.GetProperty("ambientIntensity").GetDouble());
        Assert.Equal(0.1, settings.GetProperty("backgroundColor")[0].GetDouble());

        var badTone = Error(bridge, Command(2, "setEnvironment", "{\"toneMapping\":\"filmic\"}"));
        Assert.Equal("GLW1004", badTone.GetProperty("code").GetString());

        var preset = Ok(bridge, Command(3, "applyLightingPreset", "{\"preset\":\"studio\"}"));
        Assert.Equal("studio", preset.GetProperty("world").GetProperty("preset").GetString());
        Assert.Equal("aces", preset.GetProperty("world").GetProperty("toneMapping").GetString());
        var unknown = Error(bridge, Command(4, "applyLightingPreset", "{\"preset\":\"neon\"}"));
        Assert.Equal("GLW1004", unknown.GetProperty("code").GetString());
    }

    [Fact]
    public void SaveRequiresAHostHandlerAndTracksDirtyState()
    {
        var (store, _, bridge) = Create();
        var unavailable = Error(bridge, "{\"id\":1,\"type\":\"scene.save\"}");
        Assert.Equal("GLW7001", unavailable.GetProperty("code").GetString());

        var failing = new WorkbenchBridge(store, null, () => false);
        var failingResponse = Error(failing, "{\"id\":2,\"type\":\"scene.save\"}");
        Assert.Equal("GLW2001", failingResponse.GetProperty("code").GetString());

        var throwing = new WorkbenchBridge(store, null, () => throw new InvalidOperationException("disk full"));
        var throwingResponse = Error(throwing, "{\"id\":3,\"type\":\"scene.save\"}");
        Assert.Equal("GLW2001", throwingResponse.GetProperty("code").GetString());
        Assert.Contains("disk full", throwingResponse.GetProperty("message").GetString());

        var saveCount = 0;
        var saving = new WorkbenchBridge(store, null, () => { saveCount++; return true; });
        Ok(saving, Command(4, "renameNode", "{\"nodeId\":\"room\",\"name\":\"Den\"}"));
        Assert.True(saving.IsDirty);
        var saved = Ok(saving, "{\"id\":5,\"type\":\"scene.save\"}");
        Assert.Equal(1, saveCount);
        Assert.False(saved.GetProperty("history").GetProperty("dirty").GetBoolean());
        Assert.False(saving.IsDirty);
    }

    [Fact]
    public void SnapshotCenterDelegatesListCreateAndRestoreToHost()
    {
        var (store, _, _) = Create();
        var calls = new List<string>();
        var snapshots = new List<WorkbenchSnapshotInfoDto>();
        var bridge = new WorkbenchBridge(
            store,
            null,
            null,
            () => { calls.Add("list"); return snapshots.ToList(); },
            () =>
            {
                calls.Add("create");
                snapshots.Insert(0, new WorkbenchSnapshotInfoDto(
                    "snap-1",
                    "Manual",
                    DateTimeOffset.Parse("2026-12-22T01:00:00Z"),
                    [new WorkbenchSnapshotFileDto("interior.scene.cs", "abc123", 42)],
                    42));
                return snapshots.ToList();
            },
            id =>
            {
                calls.Add($"restore:{id}");
                return new WorkbenchSnapshotRestoreDto(id, "pre-1", snapshots.ToList());
            },
            limit =>
            {
                calls.Add($"audit:{limit}");
                return
                [
                    new WorkbenchAuditEntryDto(
                        7,
                        DateTimeOffset.Parse("2026-12-22T01:01:00Z"),
                        "renameNode",
                        "重命名",
                        "hash-a",
                        "hash-b"),
                ];
            });

        var empty = Ok(bridge, "{\"id\":1,\"type\":\"snapshot.list\"}");
        Assert.Equal(0, empty.GetProperty("snapshots").GetArrayLength());
        var created = Ok(bridge, "{\"id\":2,\"type\":\"snapshot.create\"}");
        var snapshot = created.GetProperty("snapshots")[0];
        Assert.Equal("snap-1", snapshot.GetProperty("id").GetString());
        Assert.Equal("Manual", snapshot.GetProperty("reason").GetString());
        Assert.Equal(42, snapshot.GetProperty("totalBytes").GetInt64());
        Assert.Equal("interior.scene.cs", snapshot.GetProperty("files")[0].GetProperty("name").GetString());

        var restored = Ok(bridge, "{\"id\":3,\"type\":\"snapshot.restore\",\"snapshotId\":\"snap-1\"}");
        Assert.Equal("snap-1", restored.GetProperty("restoredId").GetString());
        Assert.Equal("pre-1", restored.GetProperty("preRestoreId").GetString());
        Assert.Equal(1, restored.GetProperty("snapshots").GetArrayLength());

        var audit = Ok(bridge, "{\"id\":4,\"type\":\"audit.list\",\"limit\":25}");
        var entry = audit.GetProperty("entries")[0];
        Assert.Equal(7, entry.GetProperty("sequence").GetInt64());
        Assert.Equal("renameNode", entry.GetProperty("commandId").GetString());
        Assert.Equal("hash-b", entry.GetProperty("afterHash").GetString());
        Assert.Equal(["list", "create", "restore:snap-1", "audit:25"], calls);

        Assert.Equal("GLW1004", Error(bridge, "{\"id\":5,\"type\":\"snapshot.restore\"}").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, "{\"id\":6,\"type\":\"audit.list\",\"limit\":0}").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, "{\"id\":7,\"type\":\"audit.list\",\"limit\":\"all\"}").GetProperty("code").GetString());
        Ok(bridge, "{\"id\":8,\"type\":\"audit.list\"}");
        Assert.Equal("audit:100", calls[^1]);

        var ioBridge = new WorkbenchBridge(store, null, null, () => throw new IOException("disk gone"));
        var ioError = Error(ioBridge, "{\"id\":9,\"type\":\"snapshot.list\"}");
        Assert.Equal("GLW2001", ioError.GetProperty("code").GetString());
        Assert.Contains("disk gone", ioError.GetProperty("message").GetString());
    }

    [Fact]
    public void ReloadRequiresHostPortAndRefreshesSnapshot()
    {
        var (store, _, bridge) = Create();
        Assert.Equal("GLW7002", Error(bridge, "{\"id\":1,\"type\":\"scene.reload\"}").GetProperty("code").GetString());

        var failing = new WorkbenchBridge(store, null, null, null, null, null, null, () => false);
        Assert.Equal("GLW2001", Error(failing, "{\"id\":2,\"type\":\"scene.reload\"}").GetProperty("code").GetString());

        var calls = 0;
        var reloading = new WorkbenchBridge(store, null, null, null, null, null, null, () => { calls++; return true; });
        Ok(reloading, Command(3, "renameNode", "{\"nodeId\":\"room\",\"name\":\"Den\"}"));
        Assert.True(reloading.IsDirty);
        var snapshot = Ok(reloading, "{\"id\":4,\"type\":\"scene.reload\"}");
        Assert.Equal(1, calls);
        Assert.Equal("Den", snapshot.GetProperty("tree")[0].GetProperty("children")[0].GetProperty("name").GetString());
        Assert.False(snapshot.GetProperty("history").GetProperty("dirty").GetBoolean());
        Assert.False(reloading.IsDirty);
    }

    [Fact]
    public void SnapshotAndAuditReportCapabilityUnavailableWithoutHostPorts()
    {
        var (_, _, bridge) = Create();
        Assert.Equal("GLW7002", Error(bridge, "{\"id\":1,\"type\":\"snapshot.list\"}").GetProperty("code").GetString());
        Assert.Equal("GLW7002", Error(bridge, "{\"id\":2,\"type\":\"snapshot.create\"}").GetProperty("code").GetString());
        Assert.Equal("GLW7002", Error(bridge, "{\"id\":3,\"type\":\"snapshot.restore\",\"snapshotId\":\"x\"}").GetProperty("code").GetString());
        Assert.Equal("GLW7002", Error(bridge, "{\"id\":4,\"type\":\"audit.list\"}").GetProperty("code").GetString());
    }

    [Fact]
    public void AnimationCommandsMoveKeyframesAndTrimClipRange()
    {
        var (_, _, bridge) = Create();
        var moved = Ok(bridge, Command(1, "moveAnimationKeyframe",
            "{\"clipId\":\"lamp-pulse\",\"trackIndex\":0,\"keyframeIndex\":1,\"newTime\":3}"));
        var clip = moved.GetProperty("animations")[0];
        var keyframes = clip.GetProperty("tracks")[0].GetProperty("keyframes");
        Assert.Equal([0, 3], keyframes.EnumerateArray().Select(item => item.GetProperty("time").GetDouble()));
        Assert.Equal(1, moved.GetProperty("history").GetProperty("undoCount").GetInt32());

        var outOfRange = Error(bridge, Command(2, "moveAnimationKeyframe",
            "{\"clipId\":\"lamp-pulse\",\"trackIndex\":0,\"keyframeIndex\":1,\"newTime\":5}"));
        Assert.Equal("GLW1004", outOfRange.GetProperty("code").GetString());
        var missing = Error(bridge, Command(3, "moveAnimationKeyframe",
            "{\"clipId\":\"lamp-pulse\",\"trackIndex\":0,\"keyframeIndex\":0}"));
        Assert.Equal("GLW1004", missing.GetProperty("code").GetString());

        var trimmed = Ok(bridge, Command(4, "setAnimationClipRange", "{\"clipId\":\"lamp-pulse\",\"start\":1,\"end\":4}"));
        var trimmedClip = trimmed.GetProperty("animations")[0];
        Assert.Equal(3, trimmedClip.GetProperty("duration").GetDouble());
        // [1, 4] keeps only the 3s keyframe, so the track drops below two keyframes.
        Assert.Equal(0, trimmedClip.GetProperty("tracks").GetArrayLength());

        var badRange = Error(bridge, Command(5, "setAnimationClipRange", "{\"clipId\":\"lamp-pulse\",\"start\":2,\"end\":2}"));
        Assert.Equal("GLW1004", badRange.GetProperty("code").GetString());

        var undone = Ok(bridge, "{\"id\":6,\"type\":\"edit.undo\"}");
        var restored = undone.GetProperty("animations")[0];
        Assert.Equal(4, restored.GetProperty("duration").GetDouble());
        var restoredKeyframes = restored.GetProperty("tracks")[0].GetProperty("keyframes");
        Assert.Equal([0, 3], restoredKeyframes.EnumerateArray().Select(item => item.GetProperty("time").GetDouble()));
        var undoneAgain = Ok(bridge, "{\"id\":7,\"type\":\"edit.undo\"}");
        Assert.Equal([0, 4], undoneAgain.GetProperty("animations")[0].GetProperty("tracks")[0].GetProperty("keyframes")
            .EnumerateArray().Select(item => item.GetProperty("time").GetDouble()));
    }

    [Fact]
    public void SchemaV2MaterialAndWorldPropertiesRoundTrip()
    {
        var (_, _, bridge) = Create();
        var material = Ok(bridge, Command(1, "setMaterialProperty",
            "{\"materialId\":\"linen\",\"property\":\"emissiveStrength\",\"value\":4}")).GetProperty("materials")[0];
        Assert.Equal(4, material.GetProperty("emissiveStrength").GetDouble());
        material = Ok(bridge, Command(2, "setMaterialProperty",
            "{\"materialId\":\"linen\",\"property\":\"clearcoat\",\"value\":0.6}")).GetProperty("materials")[0];
        material = Ok(bridge, Command(3, "setMaterialProperty",
            "{\"materialId\":\"linen\",\"property\":\"clearcoatRoughness\",\"value\":0.2}")).GetProperty("materials")[0];
        Assert.Equal(0.6, material.GetProperty("clearcoat").GetDouble());
        Assert.Equal(0.2, material.GetProperty("clearcoatRoughness").GetDouble());
        Assert.Equal(JsonValueKind.Null, material.GetProperty("textures").ValueKind);

        var world = Ok(bridge, Command(4, "setEnvironment",
            "{\"hdri\":\"studio-hdri\",\"environmentIntensity\":1.4,\"rotationY\":0.5,\"toneMapping\":\"agx\"}")).GetProperty("world");
        Assert.Equal("studio-hdri", world.GetProperty("hdri").GetString());
        Assert.Equal(1.4, world.GetProperty("environmentIntensity").GetDouble());
        Assert.Equal(0.5, world.GetProperty("rotationY").GetDouble());
        Assert.Equal("agx", world.GetProperty("toneMapping").GetString());

        var cleared = Ok(bridge, Command(5, "setEnvironment", "{\"hdri\":null}")).GetProperty("world");
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("hdri").ValueKind);
        Ok(bridge, Command(6, "setEnvironment", "{\"hdri\":\"studio-hdri\"}"));

        var badHdri = Error(bridge, Command(7, "setEnvironment", "{\"hdri\":\"Bad HDRI\"}"));
        Assert.Equal("GLW2001", badHdri.GetProperty("code").GetString());
        var badClearcoat = Error(bridge, Command(8, "setMaterialProperty",
            "{\"materialId\":\"linen\",\"property\":\"clearcoat\",\"value\":1.5}"));
        Assert.Equal("GLW2001", badClearcoat.GetProperty("code").GetString());
        var unchanged = Ok(bridge, "{\"id\":9,\"type\":\"scene.snapshot\"}");
        Assert.Equal("studio-hdri", unchanged.GetProperty("world").GetProperty("hdri").GetString());
        Assert.Equal(0.6, unchanged.GetProperty("materials")[0].GetProperty("clearcoat").GetDouble());
        Assert.Equal(6, unchanged.GetProperty("history").GetProperty("undoCount").GetInt32());
    }

    [Fact]
    public void EnvironmentPostPatchMergesValidatesAndClears()
    {
        var (_, _, bridge) = Create();
        var patched = Ok(bridge, Command(1, "setEnvironment",
            "{\"post\":{\"bloom\":{\"strength\":0.6},\"ao\":{\"enabled\":false},\"smaa\":false,\"vignette\":0.2,\"grain\":0.05}}"))
            .GetProperty("world").GetProperty("post");
        Assert.Equal(0.8, patched.GetProperty("bloom").GetProperty("threshold").GetDouble());
        Assert.Equal(0.6, patched.GetProperty("bloom").GetProperty("strength").GetDouble());
        Assert.False(patched.GetProperty("ao").GetProperty("enabled").GetBoolean());
        Assert.Equal(0.25, patched.GetProperty("ao").GetProperty("radius").GetDouble());
        Assert.Equal(JsonValueKind.Null, patched.GetProperty("dof").ValueKind);
        Assert.False(patched.GetProperty("smaa").GetBoolean());
        Assert.Equal(0.2, patched.GetProperty("vignette").GetDouble());
        Assert.Equal(0.05, patched.GetProperty("grain").GetDouble());

        var merged = Ok(bridge, Command(2, "setEnvironment", "{\"post\":{\"dof\":{\"enabled\":true,\"aperture\":0.0002}}}"))
            .GetProperty("world").GetProperty("post");
        Assert.True(merged.GetProperty("dof").GetProperty("enabled").GetBoolean());
        Assert.Equal(0.0002, merged.GetProperty("dof").GetProperty("aperture").GetDouble());
        Assert.Equal(50, merged.GetProperty("dof").GetProperty("focalLength").GetDouble());
        Assert.Equal(0.6, merged.GetProperty("bloom").GetProperty("strength").GetDouble());

        var invalidValue = Error(bridge, Command(3, "setEnvironment", "{\"post\":{\"bloom\":{\"strength\":-1}}}"));
        Assert.Equal("GLW2001", invalidValue.GetProperty("code").GetString());
        var invalidShape = Error(bridge, Command(4, "setEnvironment", "{\"post\":{\"smaa\":\"yes\"}}"));
        Assert.Equal("GLW1004", invalidShape.GetProperty("code").GetString());
        var invalidType = Error(bridge, Command(5, "setEnvironment", "{\"post\":[]}"));
        Assert.Equal("GLW1004", invalidType.GetProperty("code").GetString());

        var cleared = Ok(bridge, Command(6, "setEnvironment", "{\"post\":null}")).GetProperty("world");
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("post").ValueKind);
        var afterFailure = Ok(bridge, "{\"id\":7,\"type\":\"scene.snapshot\"}").GetProperty("world");
        Assert.Equal(JsonValueKind.Null, afterFailure.GetProperty("post").ValueKind);
        Assert.Equal(3, Ok(bridge, "{\"id\":8,\"type\":\"scene.snapshot\"}").GetProperty("history").GetProperty("undoCount").GetInt32());
    }

    [Fact]
    public void PhysicsSettingsAndBodyCommandsRoundTripAndUndo()
    {
        var (_, _, bridge) = Create();
        var initial = Ok(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}");
        var physics = initial.GetProperty("physics");
        Assert.False(physics.GetProperty("enabled").GetBoolean());
        Assert.Equal([0, -9.81, 0], physics.GetProperty("gravity").EnumerateArray().Select(item => item.GetDouble()));
        Assert.Equal(1.0 / 60.0, physics.GetProperty("fixedDeltaSeconds").GetDouble(), 6);
        Assert.Equal(0, physics.GetProperty("jointCount").GetInt32());
        Assert.False(physics.GetProperty("hasCollisionMatrix").GetBoolean());
        Assert.False(physics.GetProperty("hasSolver").GetBoolean());
        Assert.Equal(JsonValueKind.Null, physics.GetProperty("solver").ValueKind);

        var enabled = Ok(bridge, Command(2, "setPhysics",
            "{\"enabled\":true,\"gravity\":[0,-10,0],\"fixedDeltaSeconds\":0.02}"));
        physics = enabled.GetProperty("physics");
        Assert.True(physics.GetProperty("enabled").GetBoolean());
        Assert.Equal([0, -10, 0], physics.GetProperty("gravity").EnumerateArray().Select(item => item.GetDouble()));
        Assert.Equal(0.02, physics.GetProperty("fixedDeltaSeconds").GetDouble());
        Assert.Equal(1, enabled.GetProperty("history").GetProperty("undoCount").GetInt32());

        var patched = Ok(bridge, Command(3, "setPhysics", "{\"fixedDeltaSeconds\":0.01}"));
        physics = patched.GetProperty("physics");
        Assert.True(physics.GetProperty("enabled").GetBoolean());
        Assert.Equal([0, -10, 0], physics.GetProperty("gravity").EnumerateArray().Select(item => item.GetDouble()));
        Assert.Equal(0.01, physics.GetProperty("fixedDeltaSeconds").GetDouble());

        var badDelta = Error(bridge, Command(4, "setPhysics", "{\"fixedDeltaSeconds\":0.5}"));
        Assert.Equal("GLW2001", badDelta.GetProperty("code").GetString());
        Assert.Equal(0.01, Ok(bridge, "{\"id\":5,\"type\":\"scene.snapshot\"}").GetProperty("physics").GetProperty("fixedDeltaSeconds").GetDouble());
        Assert.Equal(2, Ok(bridge, "{\"id\":6,\"type\":\"scene.snapshot\"}").GetProperty("history").GetProperty("undoCount").GetInt32());
        Assert.Equal("GLW1004", Error(bridge, Command(7, "setPhysics", "{\"gravity\":[0,1]}")).GetProperty("code").GetString());

        var disabled = Ok(bridge, Command(8, "setPhysics", "{\"enabled\":false}"));
        Assert.False(disabled.GetProperty("physics").GetProperty("enabled").GetBoolean());
        Assert.Equal([0, -9.81, 0], disabled.GetProperty("physics").GetProperty("gravity").EnumerateArray().Select(item => item.GetDouble()));

        Ok(bridge, "{\"id\":9,\"type\":\"scene.select\",\"nodeId\":\"room\"}");
        var body = Ok(bridge, Command(10, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"enabled\":true,\"motion\":\"dynamic\",\"friction\":0.7,\"restitution\":0.2,\"linearDamping\":0.1,\"angularDamping\":0.2,\"collisionLayer\":5,\"trigger\":true}"));
        var selection = body.GetProperty("selection");
        var physicsBody = selection.GetProperty("physicsBody");
        Assert.Equal("dynamic", physicsBody.GetProperty("motion").GetString());
        Assert.Equal(0.7, physicsBody.GetProperty("friction").GetDouble());
        Assert.Equal(0.2, physicsBody.GetProperty("restitution").GetDouble());
        Assert.Equal(0.1, physicsBody.GetProperty("linearDamping").GetDouble());
        Assert.Equal(0.2, physicsBody.GetProperty("angularDamping").GetDouble());
        Assert.Equal(5, physicsBody.GetProperty("collisionLayer").GetInt32());
        Assert.True(physicsBody.GetProperty("trigger").GetBoolean());
        var titles = selection.GetProperty("sections").EnumerateArray().Select(item => item.GetProperty("title").GetString()).ToArray();
        Assert.Contains("物理", titles);

        var mergedBody = Ok(bridge, Command(11, "setPhysicsBody", "{\"nodeId\":\"room\",\"friction\":0.4}"))
            .GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal(0.4, mergedBody.GetProperty("friction").GetDouble());
        Assert.Equal("dynamic", mergedBody.GetProperty("motion").GetString());
        Assert.Equal(5, mergedBody.GetProperty("collisionLayer").GetInt32());
        Assert.True(mergedBody.GetProperty("trigger").GetBoolean());

        var undoBefore = Ok(bridge, "{\"id\":12,\"type\":\"scene.snapshot\"}").GetProperty("history").GetProperty("undoCount").GetInt32();
        Assert.Equal("GLW2001", Error(bridge, Command(13, "setPhysicsBody", "{\"nodeId\":\"room\",\"friction\":-1}")).GetProperty("code").GetString());
        Assert.Equal("GLW2001", Error(bridge, Command(14, "setPhysicsBody", "{\"nodeId\":\"room\",\"restitution\":1.5}")).GetProperty("code").GetString());
        Assert.Equal("GLW2001", Error(bridge, Command(15, "setPhysicsBody", "{\"nodeId\":\"room\",\"collisionLayer\":32}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(16, "setPhysicsBody", "{\"nodeId\":\"room\",\"motion\":\"bouncy\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(17, "setPhysicsBody", "{\"nodeId\":\"room\",\"enabled\":\"yes\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(18, "setPhysicsBody", "{}")).GetProperty("code").GetString());
        Assert.Equal("GLW2001", Error(bridge, Command(19, "setPhysicsBody", "{\"nodeId\":\"ghost\",\"enabled\":true}")).GetProperty("code").GetString());
        var afterFailures = Ok(bridge, "{\"id\":20,\"type\":\"scene.snapshot\"}");
        Assert.Equal(undoBefore, afterFailures.GetProperty("history").GetProperty("undoCount").GetInt32());
        Assert.Equal(0.4, afterFailures.GetProperty("selection").GetProperty("physicsBody").GetProperty("friction").GetDouble());
        Assert.Equal(5, afterFailures.GetProperty("selection").GetProperty("physicsBody").GetProperty("collisionLayer").GetInt32());

        var clearedBody = Ok(bridge, Command(21, "setPhysicsBody", "{\"nodeId\":\"room\",\"enabled\":false}"));
        Assert.Equal(JsonValueKind.Null, clearedBody.GetProperty("selection").GetProperty("physicsBody").ValueKind);
        var clearedTitles = clearedBody.GetProperty("selection").GetProperty("sections").EnumerateArray().Select(item => item.GetProperty("title").GetString()).ToArray();
        Assert.DoesNotContain("物理", clearedTitles);

        var undoneBody = Ok(bridge, "{\"id\":22,\"type\":\"edit.undo\"}");
        Assert.Equal(0.4, undoneBody.GetProperty("selection").GetProperty("physicsBody").GetProperty("friction").GetDouble());
        Ok(bridge, "{\"id\":23,\"type\":\"edit.undo\"}");
        Ok(bridge, "{\"id\":24,\"type\":\"edit.undo\"}");
        Ok(bridge, "{\"id\":25,\"type\":\"edit.undo\"}");
        Ok(bridge, "{\"id\":26,\"type\":\"edit.undo\"}");
        Ok(bridge, "{\"id\":27,\"type\":\"edit.undo\"}");
        var allUndone = Ok(bridge, "{\"id\":28,\"type\":\"scene.snapshot\"}");
        Assert.False(allUndone.GetProperty("physics").GetProperty("enabled").GetBoolean());
        Assert.Equal(0, allUndone.GetProperty("history").GetProperty("undoCount").GetInt32());
    }

    [Fact]
    public void PhysicsBodyExplicitShapeCommandsRoundTripAndUndo()
    {
        var (_, _, bridge) = Create();
        Ok(bridge, "{\"id\":1,\"type\":\"scene.select\",\"nodeId\":\"room\"}");

        var convex = Ok(bridge, Command(2, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"enabled\":true,\"motion\":\"dynamic\",\"shape\":\"convex\",\"params\":[],\"points\":[1,0,0,-1,0,0,0,1,0,0,-1,0,0,0,1,0,0,-1]}"));
        var body = convex.GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal("convex", body.GetProperty("shape").GetString());
        Assert.Equal(0, body.GetProperty("params").GetArrayLength());
        Assert.Equal(18, body.GetProperty("points").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, body.GetProperty("vertices").ValueKind);
        Assert.Equal(JsonValueKind.Null, body.GetProperty("indices").ValueKind);

        var merged = Ok(bridge, Command(3, "setPhysicsBody", "{\"nodeId\":\"room\",\"friction\":0.6}"))
            .GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal(0.6, merged.GetProperty("friction").GetDouble());
        Assert.Equal("convex", merged.GetProperty("shape").GetString());
        Assert.Equal(18, merged.GetProperty("points").GetArrayLength());

        var undoBefore = Ok(bridge, "{\"id\":4,\"type\":\"scene.snapshot\"}").GetProperty("history").GetProperty("undoCount").GetInt32();
        Assert.Equal("GLW2001", Error(bridge, Command(5, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"trimesh\",\"motion\":\"dynamic\",\"params\":[],\"vertices\":[0,0,0,1,0,0,0,1,0],\"indices\":[0,1,2]}")).GetProperty("code").GetString());
        Assert.Equal("GLW2001", Error(bridge, Command(6, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"box\",\"params\":[1,2]}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(7, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"cone\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(8, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"convex\",\"points\":\"nope\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(9, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"box\",\"params\":[1,\"two\",3]}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(10, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"trimesh\",\"vertices\":[0,0,0,1,0,0,0,1,0],\"indices\":[0,1,\"2\"]}")).GetProperty("code").GetString());
        var afterFailures = Ok(bridge, "{\"id\":11,\"type\":\"scene.snapshot\"}");
        Assert.Equal(undoBefore, afterFailures.GetProperty("history").GetProperty("undoCount").GetInt32());
        Assert.Equal("convex", afterFailures.GetProperty("selection").GetProperty("physicsBody").GetProperty("shape").GetString());

        var mesh = Ok(bridge, Command(12, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"motion\":\"static\",\"shape\":\"trimesh\",\"params\":[],\"vertices\":[0,0,0,1,0,0,0,1,0],\"indices\":[0,1,2]}"))
            .GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal("trimesh", mesh.GetProperty("shape").GetString());
        Assert.Equal(9, mesh.GetProperty("vertices").GetArrayLength());
        Assert.Equal(3, mesh.GetProperty("indices").GetArrayLength());
        Assert.Equal(JsonValueKind.Null, mesh.GetProperty("points").ValueKind);

        var box = Ok(bridge, Command(13, "setPhysicsBody",
            "{\"nodeId\":\"room\",\"shape\":\"box\",\"params\":[0.5,1,1.5]}"))
            .GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal("box", box.GetProperty("shape").GetString());
        Assert.Equal([0.5, 1, 1.5], box.GetProperty("params").EnumerateArray().Select(item => item.GetDouble()));
        Assert.Equal(JsonValueKind.Null, box.GetProperty("vertices").ValueKind);

        var cleared = Ok(bridge, Command(14, "setPhysicsBody", "{\"nodeId\":\"room\",\"shape\":null}"))
            .GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("shape").ValueKind);
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("params").ValueKind);

        var undone = Ok(bridge, "{\"id\":15,\"type\":\"edit.undo\"}").GetProperty("selection").GetProperty("physicsBody");
        Assert.Equal("box", undone.GetProperty("shape").GetString());
        Assert.Equal([0.5, 1, 1.5], undone.GetProperty("params").EnumerateArray().Select(item => item.GetDouble()));
    }

    [Fact]
    public void PhysicsSolverCommandsRoundTripAndUndo()
    {
        var (_, _, bridge) = Create();
        var initial = Ok(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}");
        Assert.Equal(JsonValueKind.Null, initial.GetProperty("physics").GetProperty("solver").ValueKind);

        var disabledSolver = Error(bridge, Command(2, "setPhysicsSolver", "{\"enabled\":true,\"velocitySteps\":16}"));
        Assert.Equal("GLW2001", disabledSolver.GetProperty("code").GetString());
        Assert.Equal("Physics settings are not enabled.", disabledSolver.GetProperty("message").GetString());

        Ok(bridge, Command(3, "setPhysics", "{\"enabled\":true}"));
        var enabled = Ok(bridge, Command(4, "setPhysicsSolver", "{\"enabled\":true,\"velocitySteps\":16,\"baumgarte\":0.25,\"timeBeforeSleep\":1.2}"));
        var physics = enabled.GetProperty("physics");
        Assert.True(physics.GetProperty("hasSolver").GetBoolean());
        var solver = physics.GetProperty("solver");
        Assert.Equal(16, solver.GetProperty("velocitySteps").GetInt32());
        Assert.Equal(2, solver.GetProperty("positionSteps").GetInt32());
        Assert.Equal(0.25, solver.GetProperty("baumgarte").GetDouble());
        Assert.Equal(0.02, solver.GetProperty("speculativeContactDistance").GetDouble());
        Assert.Equal(0.02, solver.GetProperty("penetrationSlop").GetDouble());
        Assert.Equal(1.0, solver.GetProperty("minVelocityForRestitution").GetDouble());
        Assert.Equal(1.2, solver.GetProperty("timeBeforeSleep").GetDouble());
        Assert.Equal(0.03, solver.GetProperty("pointVelocitySleepThreshold").GetDouble());
        Assert.Equal(2, enabled.GetProperty("history").GetProperty("undoCount").GetInt32());

        var patched = Ok(bridge, Command(5, "setPhysicsSolver", "{\"positionSteps\":4}"));
        solver = patched.GetProperty("physics").GetProperty("solver");
        Assert.Equal(16, solver.GetProperty("velocitySteps").GetInt32());
        Assert.Equal(4, solver.GetProperty("positionSteps").GetInt32());
        Assert.Equal(0.25, solver.GetProperty("baumgarte").GetDouble());
        Assert.Equal(1.2, solver.GetProperty("timeBeforeSleep").GetDouble());
        Assert.Equal(3, patched.GetProperty("history").GetProperty("undoCount").GetInt32());

        var undoBefore = patched.GetProperty("history").GetProperty("undoCount").GetInt32();
        foreach (var bad in new[]
        {
            "{\"velocitySteps\":0}",
            "{\"positionSteps\":33}",
            "{\"baumgarte\":1.5}",
            "{\"speculativeContactDistance\":-0.1}",
            "{\"penetrationSlop\":1.2}",
            "{\"minVelocityForRestitution\":101}",
            "{\"timeBeforeSleep\":61}",
            "{\"pointVelocitySleepThreshold\":11}",
        })
        {
            Assert.Equal("GLW2001", Error(bridge, Command(6, "setPhysicsSolver", bad)).GetProperty("code").GetString());
        }
        Assert.Equal("GLW1004", Error(bridge, Command(7, "setPhysicsSolver", "{\"velocitySteps\":1.5}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(8, "setPhysicsSolver", "{\"baumgarte\":\"x\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(9, "setPhysicsSolver", "{\"enabled\":\"yes\"}")).GetProperty("code").GetString());
        var afterFailures = Ok(bridge, "{\"id\":10,\"type\":\"scene.snapshot\"}");
        Assert.Equal(undoBefore, afterFailures.GetProperty("history").GetProperty("undoCount").GetInt32());
        solver = afterFailures.GetProperty("physics").GetProperty("solver");
        Assert.Equal(16, solver.GetProperty("velocitySteps").GetInt32());
        Assert.Equal(4, solver.GetProperty("positionSteps").GetInt32());
        Assert.Equal(0.25, solver.GetProperty("baumgarte").GetDouble());

        var cleared = Ok(bridge, Command(11, "setPhysicsSolver", "{\"enabled\":false}"));
        Assert.False(cleared.GetProperty("physics").GetProperty("hasSolver").GetBoolean());
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("physics").GetProperty("solver").ValueKind);

        var restored = Ok(bridge, "{\"id\":12,\"type\":\"edit.undo\"}");
        solver = restored.GetProperty("physics").GetProperty("solver");
        Assert.Equal(16, solver.GetProperty("velocitySteps").GetInt32());
        Assert.Equal(4, solver.GetProperty("positionSteps").GetInt32());
        Assert.True(restored.GetProperty("physics").GetProperty("hasSolver").GetBoolean());
    }

    [Fact]
    public void PhysicsCollisionMatrixCommandsRoundTripAndUndo()
    {
        var (_, _, bridge) = Create();
        var initial = Ok(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}");
        Assert.Equal(JsonValueKind.Null, initial.GetProperty("physics").GetProperty("collisionMatrix").ValueKind);

        var disabledMatrix = Error(bridge, Command(2, "setPhysicsCollisionMatrix", "{\"enabled\":true}"));
        Assert.Equal("GLW2001", disabledMatrix.GetProperty("code").GetString());
        Assert.Equal("Physics settings are not enabled.", disabledMatrix.GetProperty("message").GetString());

        Ok(bridge, Command(3, "setPhysics", "{\"enabled\":true}"));
        var matrix = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        matrix[0] = 0xFFFFFFFDL;
        matrix[1] = 0xFFFFFFFEL;
        var matrixJson = $"[{string.Join(",", matrix)}]";
        var enabled = Ok(bridge, Command(4, "setPhysicsCollisionMatrix", $"{{\"enabled\":true,\"matrix\":{matrixJson}}}"));
        var physics = enabled.GetProperty("physics");
        Assert.True(physics.GetProperty("hasCollisionMatrix").GetBoolean());
        var snapshotMatrix = physics.GetProperty("collisionMatrix");
        Assert.Equal(32, snapshotMatrix.GetArrayLength());
        Assert.Equal(0xFFFFFFFDL, snapshotMatrix[0].GetInt64());
        Assert.Equal(0xFFFFFFFEL, snapshotMatrix[1].GetInt64());
        Assert.Equal(0xFFFFFFFFL, snapshotMatrix[2].GetInt64());
        Assert.Equal(2, enabled.GetProperty("history").GetProperty("undoCount").GetInt32());

        var undoBefore = enabled.GetProperty("history").GetProperty("undoCount").GetInt32();
        var asymmetric = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        asymmetric[0] = 0xFFFFFFFDL;
        var asymmetricMatrixJson = $"[{string.Join(",", asymmetric)}]";
        var outOfRange = new long[32];
        outOfRange[3] = 0x100000000L;
        var outOfRangeJson = $"[{string.Join(",", outOfRange)}]";
        var nonInteger = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        var nonIntegerJson = $"[1.5,{string.Join(",", nonInteger.Skip(1))}]";
        var negative = Enumerable.Repeat(0xFFFFFFFFL, 32).ToArray();
        negative[4] = -1;
        var negativeJson = $"[{string.Join(",", negative)}]";
        var asymmetricError = Error(bridge, Command(5, "setPhysicsCollisionMatrix", $"{{\"enabled\":true,\"matrix\":{asymmetricMatrixJson}}}"));
        Assert.Equal("GLW2001", asymmetricError.GetProperty("code").GetString());
        Assert.Equal(
            "场景校验失败：GL1702 /physics/collisionMatrix/0: Collision matrix must be symmetric between layers 0 and 1.",
            asymmetricError.GetProperty("message").GetString());
        var rangeError = Error(bridge, Command(6, "setPhysicsCollisionMatrix", $"{{\"enabled\":true,\"matrix\":{outOfRangeJson}}}"));
        Assert.Equal("GLW2001", rangeError.GetProperty("code").GetString());
        Assert.Equal(
            "场景校验失败：GL1702 /physics/collisionMatrix/3: Collision mask must be an unsigned 32-bit integer.",
            rangeError.GetProperty("message").GetString());
        Assert.Equal("GLW2001", Error(bridge, Command(7, "setPhysicsCollisionMatrix", $"{{\"enabled\":true,\"matrix\":{negativeJson}}}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(8, "setPhysicsCollisionMatrix", "{\"enabled\":true,\"matrix\":[1]}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(9, "setPhysicsCollisionMatrix", $"{{\"enabled\":true,\"matrix\":{nonIntegerJson}}}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(10, "setPhysicsCollisionMatrix", "{\"enabled\":\"yes\"}")).GetProperty("code").GetString());
        var afterFailures = Ok(bridge, "{\"id\":11,\"type\":\"scene.snapshot\"}");
        Assert.Equal(undoBefore, afterFailures.GetProperty("history").GetProperty("undoCount").GetInt32());
        snapshotMatrix = afterFailures.GetProperty("physics").GetProperty("collisionMatrix");
        Assert.Equal(0xFFFFFFFDL, snapshotMatrix[0].GetInt64());
        Assert.Equal(0xFFFFFFFEL, snapshotMatrix[1].GetInt64());

        var cleared = Ok(bridge, Command(12, "setPhysicsCollisionMatrix", "{\"enabled\":false}"));
        Assert.False(cleared.GetProperty("physics").GetProperty("hasCollisionMatrix").GetBoolean());
        Assert.Equal(JsonValueKind.Null, cleared.GetProperty("physics").GetProperty("collisionMatrix").ValueKind);
        var restored = Ok(bridge, "{\"id\":13,\"type\":\"edit.undo\"}");
        Assert.True(restored.GetProperty("physics").GetProperty("hasCollisionMatrix").GetBoolean());
        Assert.Equal(0xFFFFFFFDL, restored.GetProperty("physics").GetProperty("collisionMatrix")[0].GetInt64());

        Ok(bridge, Command(14, "setPhysicsCollisionMatrix", "{\"enabled\":false}"));
        var defaultMatrix = Ok(bridge, Command(15, "setPhysicsCollisionMatrix", "{\"enabled\":true}"));
        Assert.True(defaultMatrix.GetProperty("physics").GetProperty("hasCollisionMatrix").GetBoolean());
        snapshotMatrix = defaultMatrix.GetProperty("physics").GetProperty("collisionMatrix");
        Assert.Equal(32, snapshotMatrix.GetArrayLength());
        Assert.All(snapshotMatrix.EnumerateArray(), item => Assert.Equal(0xFFFFFFFFL, item.GetInt64()));
    }

    [Fact]
    public void PhysicsJointCommandsRoundTripAndUndo()
    {
        var (_, _, bridge) = Create();
        var initial = Ok(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}");
        Assert.Equal(0, initial.GetProperty("physics").GetProperty("jointCount").GetInt32());
        Assert.Equal(0, initial.GetProperty("physics").GetProperty("joints").GetArrayLength());

        var disabled = Error(bridge, Command(2, "setPhysicsJoints", "{\"joints\":[]}"));
        Assert.Equal("GLW2001", disabled.GetProperty("code").GetString());
        Assert.Equal("Physics settings are not enabled.", disabled.GetProperty("message").GetString());

        Ok(bridge, Command(3, "setPhysics", "{\"enabled\":true}"));
        const string rope = "{\"id\":\"rope\",\"kind\":\"distance\",\"bodyA\":\"room\",\"bodyB\":\"light\",\"pointA\":[0,1,0],\"pointB\":[0,0,0],\"min\":0,\"max\":2,\"springFrequency\":4,\"springDamping\":0.5}";
        const string sixDof = "{\"id\":\"arm\",\"kind\":\"sixdof\",\"bodyA\":\"room\",\"bodyB\":\"light\",\"pointA\":[0,0,0],\"pointB\":[0,0,0],\"springFrequency\":5,\"springDamping\":0.2,\"linearLimits\":[{\"mode\":\"fixed\"},{\"mode\":\"limited\",\"min\":-1,\"max\":1},{\"mode\":\"free\"}],\"angularLimits\":[{\"mode\":\"free\"},{\"mode\":\"limited\",\"min\":-0.5,\"max\":0.5},{\"mode\":\"fixed\"}]}";
        var applied = Ok(bridge, Command(4, "setPhysicsJoints", $"{{\"joints\":[{rope},{sixDof}]}}"));
        var physics = applied.GetProperty("physics");
        Assert.Equal(2, physics.GetProperty("jointCount").GetInt32());
        var joints = physics.GetProperty("joints");
        Assert.Equal(2, joints.GetArrayLength());
        Assert.Equal("rope", joints[0].GetProperty("id").GetString());
        Assert.Equal("distance", joints[0].GetProperty("kind").GetString());
        Assert.Equal(1, joints[0].GetProperty("pointA")[1].GetDouble());
        Assert.Equal(4, joints[0].GetProperty("springFrequency").GetDouble());
        Assert.Equal(JsonValueKind.Null, joints[0].GetProperty("axis").ValueKind);
        var arm = joints[1];
        Assert.Equal("sixdof", arm.GetProperty("kind").GetString());
        Assert.Equal("free", arm.GetProperty("angularLimits")[0].GetProperty("mode").GetString());
        Assert.Equal(-0.5, arm.GetProperty("angularLimits")[1].GetProperty("min").GetDouble());
        Assert.Equal(2, applied.GetProperty("history").GetProperty("undoCount").GetInt32());

        var undoBefore = applied.GetProperty("history").GetProperty("undoCount").GetInt32();
        var unknownBody = Error(bridge, Command(5, "setPhysicsJoints", "{\"joints\":[{\"id\":\"rope\",\"kind\":\"distance\",\"bodyA\":\"ghost\",\"bodyB\":\"light\",\"pointA\":[0,0,0],\"pointB\":[0,0,0],\"min\":0,\"max\":2}]}"));
        Assert.Equal("GLW2001", unknownBody.GetProperty("code").GetString());
        Assert.Equal(
            "场景校验失败：GL1702 /physics/joints/0/bodyA: Joint bodyA references unknown node 'ghost'.",
            unknownBody.GetProperty("message").GetString());
        var missingAxis = Error(bridge, Command(6, "setPhysicsJoints", "{\"joints\":[{\"id\":\"hinge\",\"kind\":\"hinge\",\"bodyA\":\"room\",\"bodyB\":\"light\",\"pointA\":[0,0,0],\"pointB\":[0,0,0]}]}"));
        Assert.Equal("GLW2001", missingAxis.GetProperty("code").GetString());
        Assert.Equal(
            "场景校验失败：GL1702 /physics/joints/0/axis: Hinge joints require an axis.",
            missingAxis.GetProperty("message").GetString());
        var badDistance = Error(bridge, Command(7, "setPhysicsJoints", "{\"joints\":[{\"id\":\"rope\",\"kind\":\"distance\",\"bodyA\":\"room\",\"bodyB\":\"light\",\"pointA\":[0,0,0],\"pointB\":[0,0,0],\"min\":2,\"max\":1}]}"));
        Assert.Equal("GLW2001", badDistance.GetProperty("code").GetString());
        Assert.Equal(
            "场景校验失败：GL1702 /physics/joints/0/max: Distance joint requires 0 <= min <= max.",
            badDistance.GetProperty("message").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(8, "setPhysicsJoints", "{\"joints\":{}}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(9, "setPhysicsJoints", "{\"joints\":[{\"id\":\"rope\",\"kind\":\"distance\",\"bodyA\":\"room\",\"bodyB\":\"light\",\"pointA\":[0,0]}]}")).GetProperty("code").GetString());
        var afterFailures = Ok(bridge, "{\"id\":10,\"type\":\"scene.snapshot\"}");
        Assert.Equal(undoBefore, afterFailures.GetProperty("history").GetProperty("undoCount").GetInt32());
        Assert.Equal(2, afterFailures.GetProperty("physics").GetProperty("joints").GetArrayLength());

        var cleared = Ok(bridge, Command(11, "setPhysicsJoints", "{\"joints\":[]}"));
        Assert.Equal(0, cleared.GetProperty("physics").GetProperty("jointCount").GetInt32());
        Assert.Equal(0, cleared.GetProperty("physics").GetProperty("joints").GetArrayLength());
        var restored = Ok(bridge, "{\"id\":12,\"type\":\"edit.undo\"}");
        Assert.Equal(2, restored.GetProperty("physics").GetProperty("joints").GetArrayLength());
        Assert.Equal("rope", restored.GetProperty("physics").GetProperty("joints")[0].GetProperty("id").GetString());
    }

    [Fact]
    public void ScalarPhysicsBodyEditsPreserveExplicitShapePayload()
    {
        var scene = CreateScene();
        var room = scene.Nodes.Single(node => node.Id == "room");
        double[] points = [0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5, 0, 0, 0, 0.5, 0, 0, -0.5];
        room.PhysicsBody = new PhysicsBodySettings
        {
            Motion = PhysicsMotionKind.Dynamic,
            Shape = PhysicsBodyShapeKind.Convex,
            Params = [],
            Points = points,
        };
        var store = new SceneDocumentStore();
        store.Load(scene);
        var bridge = new WorkbenchBridge(store, new EditorCommandBus(store));

        Ok(bridge, Command(2, "setPhysicsBody", "{\"nodeId\":\"room\",\"friction\":0.25}"));
        var edited = store.Document!.Nodes.Single(node => node.Id == "room").PhysicsBody!;
        Assert.Equal(0.25, edited.Friction);
        Assert.Equal(PhysicsBodyShapeKind.Convex, edited.Shape);
        Assert.Equal(points, edited.Points!);
        Assert.NotSame(points, edited.Points);

        Ok(bridge, "{\"id\":3,\"type\":\"edit.undo\"}");
        var restored = store.Document!.Nodes.Single(node => node.Id == "room").PhysicsBody!;
        Assert.Equal(0.5, restored.Friction);
        Assert.Equal(PhysicsBodyShapeKind.Convex, restored.Shape);
        Assert.Equal(points, restored.Points!);
    }

    [Fact]
    public void ReportsStableErrorCodesForMalformedRequests()
    {
        var (_, _, bridge) = Create();
        Assert.Equal("GLW1001", Error(bridge, "not json").GetProperty("code").GetString());
        Assert.Equal("GLW1001", Error(bridge, "[1,2,3]").GetProperty("code").GetString());
        Assert.Equal("GLW1001", Error(bridge, "{\"id\":1}").GetProperty("code").GetString());
        Assert.Equal("GLW1002", Error(bridge, "{\"id\":1,\"type\":\"scene.explode\"}").GetProperty("code").GetString());
        Assert.Equal("GLW1003", Error(bridge, Command(9, "launchRocket", "{}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, "{\"id\":1,\"type\":\"command.execute\",\"command\":\"renameNode\",\"args\":[]}").GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, Command(10, "renameNode", "{\"nodeId\":\"room\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW2001", Error(bridge, Command(11, "renameNode", "{\"nodeId\":\"missing\",\"name\":\"x\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1004", Error(bridge, "{\"id\":1,\"type\":\"scene.select\"}").GetProperty("code").GetString());

        var invalid = Parse(bridge.Handle("{\"type\":\"scene.snapshot\"}"));
        Assert.True(invalid.GetProperty("ok").GetBoolean());
        Assert.Equal(0, invalid.GetProperty("id").GetInt32());
    }

    [Fact]
    public void RequestsFailWithNoSceneWhenStoreIsEmpty()
    {
        var store = new SceneDocumentStore();
        var bridge = new WorkbenchBridge(store);
        Assert.Equal("GLW1005", Error(bridge, "{\"id\":1,\"type\":\"scene.snapshot\"}").GetProperty("code").GetString());
        Assert.Equal("GLW1005", Error(bridge, Command(2, "renameNode", "{\"nodeId\":\"room\",\"name\":\"x\"}")).GetProperty("code").GetString());
        Assert.Equal("GLW1005", Error(bridge, "{\"id\":3,\"type\":\"scene.save\"}").GetProperty("code").GetString());
    }

    private static (SceneDocumentStore Store, EditorCommandBus Bus, WorkbenchBridge Bridge) Create(Func<bool>? saveHandler = null)
    {
        var store = new SceneDocumentStore();
        store.Load(CreateScene());
        var bus = new EditorCommandBus(store);
        return (store, bus, new WorkbenchBridge(store, bus, saveHandler));
    }

    private static JsonElement Parse(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }

    private static JsonElement Ok(WorkbenchBridge bridge, string request)
    {
        var response = Parse(bridge.Handle(request));
        Assert.True(response.GetProperty("ok").GetBoolean(), response.ToString());
        return response.GetProperty("result");
    }

    private static JsonElement Error(WorkbenchBridge bridge, string request)
    {
        var response = Parse(bridge.Handle(request));
        Assert.False(response.GetProperty("ok").GetBoolean(), response.ToString());
        return response.GetProperty("error");
    }

    private static string Command(int id, string command, string args)
    {
        return $"{{\"id\":{id},\"type\":\"command.execute\",\"command\":\"{command}\",\"args\":{args}}}";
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
                new SceneNode { Id = "root", Name = "Root", Kind = NodeKind.Group, Opaque = true },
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
                new SceneNode
                {
                    Id = "cam",
                    Name = "Camera",
                    Kind = NodeKind.Camera,
                    ParentId = "root",
                    Camera = new CameraSettings { Kind = CameraKind.Perspective, Yfov = 0.8 },
                },
            ],
            Materials =
            [
                new Material { Id = "linen", Name = "linen", Roughness = 1 },
            ],
            Environment = new EnvironmentSettings(),
            Animations =
            [
                new AnimationClip
                {
                    Id = "lamp-pulse",
                    Name = "Lamp pulse",
                    Duration = 4,
                    Tracks =
                    [
                        new AnimationTrack
                        {
                            NodeId = "light",
                            Property = AnimationProperty.Translation,
                            Keyframes =
                            [
                                new AnimationKeyframe { Time = 0, Value = [0, 0, 0] },
                                new AnimationKeyframe { Time = 4, Value = [0, 1, 0] },
                            ],
                        },
                    ],
                },
            ],
        };
    }
}
