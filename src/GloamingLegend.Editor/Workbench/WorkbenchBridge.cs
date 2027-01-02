// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;
using GloamingLegend.SceneModel;

namespace GloamingLegend.Editor.Workbench;

public sealed class WorkbenchBridge
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    private readonly SceneDocumentStore _store;
    private readonly EditorCommandBus _bus;
    private readonly Func<bool>? _saveHandler;
    private readonly Func<IReadOnlyList<WorkbenchSnapshotInfoDto>>? _snapshotList;
    private readonly Func<IReadOnlyList<WorkbenchSnapshotInfoDto>>? _snapshotCreate;
    private readonly Func<string, WorkbenchSnapshotRestoreDto>? _snapshotRestore;
    private readonly Func<int, IReadOnlyList<WorkbenchAuditEntryDto>>? _auditList;
    private readonly Func<bool>? _reloadHandler;
    private readonly Func<WorkbenchDriftRequest, WorkbenchDriftResultDto>? _driftHandler;
    private readonly Func<bool>? _nativeDraftHandler;
    private readonly Func<string?>? _viewportStateLoad;
    private readonly Func<string, bool>? _viewportStateSave;
    private string? _selectedNodeId;
    private string? _savedJson;

    public WorkbenchBridge(
        SceneDocumentStore store,
        EditorCommandBus? bus = null,
        Func<bool>? saveHandler = null,
        Func<IReadOnlyList<WorkbenchSnapshotInfoDto>>? snapshotList = null,
        Func<IReadOnlyList<WorkbenchSnapshotInfoDto>>? snapshotCreate = null,
        Func<string, WorkbenchSnapshotRestoreDto>? snapshotRestore = null,
        Func<int, IReadOnlyList<WorkbenchAuditEntryDto>>? auditList = null,
        Func<bool>? reloadHandler = null,
        Func<WorkbenchDriftRequest, WorkbenchDriftResultDto>? driftHandler = null,
        Func<bool>? nativeDraftHandler = null,
        Func<string?>? viewportStateLoad = null,
        Func<string, bool>? viewportStateSave = null)
    {
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _bus = bus ?? new EditorCommandBus(store);
        _saveHandler = saveHandler;
        _snapshotList = snapshotList;
        _snapshotCreate = snapshotCreate;
        _snapshotRestore = snapshotRestore;
        _auditList = auditList;
        _reloadHandler = reloadHandler;
        _driftHandler = driftHandler;
        _nativeDraftHandler = nativeDraftHandler;
        _viewportStateLoad = viewportStateLoad;
        _viewportStateSave = viewportStateSave;
        _savedJson = ComputeDocumentJson();
    }

    public EditorCommandBus Bus => _bus;

    public string? SelectedNodeId => _selectedNodeId;

    public bool IsDirty
    {
        get
        {
            if (_store.Document is null) return false;
            var current = ComputeDocumentJson();
            return current is null || !string.Equals(current, _savedJson, StringComparison.Ordinal);
        }
    }

    public void MarkSaved()
    {
        _savedJson = ComputeDocumentJson();
    }

    public string Handle(string requestJson)
    {
        var id = 0;
        try
        {
            if (requestJson is null)
            {
                throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidRequest, "请求不能为空。");
            }

            using var document = JsonDocument.Parse(requestJson);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidRequest, "请求必须是 JSON 对象。");
            }
            if (root.TryGetProperty("id", out var idElement) && idElement.ValueKind == JsonValueKind.Number && idElement.TryGetInt32(out var parsedId))
            {
                id = parsedId;
            }
            if (!root.TryGetProperty("type", out var typeElement) || typeElement.ValueKind != JsonValueKind.String)
            {
                throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidRequest, "请求缺少字符串字段 'type'。");
            }

            var result = Dispatch(typeElement.GetString()!, root);
            return JsonSerializer.Serialize(new WorkbenchResponse(id, true, result, null), JsonOptions);
        }
        catch (WorkbenchBridgeException exception)
        {
            return Fail(id, exception.Code, exception.Message);
        }
        catch (JsonException exception)
        {
            return Fail(id, WorkbenchErrorCodes.InvalidRequest, $"无效的 JSON：{exception.Message}");
        }
        catch (ArgumentException exception)
        {
            return Fail(id, WorkbenchErrorCodes.InvalidArguments, exception.Message);
        }
        catch (SceneValidationException exception)
        {
            var detail = string.Join("；", exception.Diagnostics.Take(3).Select(item => $"{item.Code} {item.Path}: {item.Message}"));
            return Fail(id, WorkbenchErrorCodes.CommandFailed, $"场景校验失败：{detail}");
        }
        catch (Exception exception) when (exception is InvalidOperationException or KeyNotFoundException)
        {
            var code = exception is KeyNotFoundException ? WorkbenchErrorCodes.NotFound : WorkbenchErrorCodes.CommandFailed;
            return Fail(id, code, exception.Message);
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
        {
            return Fail(id, WorkbenchErrorCodes.CommandFailed, exception.Message);
        }
    }

    private object Dispatch(string type, JsonElement root)
    {
        switch (type)
        {
            case "workbench.hello":
                if (root.TryGetProperty("protocolVersion", out var versionElement))
                {
                    if (versionElement.ValueKind != JsonValueKind.Number
                        || !versionElement.TryGetInt32(out var version)
                        || version != WorkbenchProtocol.Version)
                    {
                        throw new WorkbenchBridgeException(
                            WorkbenchErrorCodes.ProtocolMismatch,
                            $"协议版本不匹配：宿主为 v{WorkbenchProtocol.Version}。");
                    }
                }
                return new WorkbenchHello(WorkbenchProtocol.Version, WorkbenchProtocol.HostName, WorkbenchProtocol.Capabilities);
            case "scene.snapshot":
                return BuildSnapshot();
            case "scene.select":
                return HandleSelect(root);
            case "command.execute":
                return HandleCommand(root);
            case "edit.undo":
                _bus.Undo();
                return BuildSnapshot();
            case "edit.redo":
                _bus.Redo();
                return BuildSnapshot();
            case "scene.save":
                return HandleSave();
            case "scene.reload":
                return HandleReload();
            case "snapshot.list":
                return HandleSnapshotList();
            case "snapshot.create":
                return HandleSnapshotCreate();
            case "snapshot.restore":
                return HandleSnapshotRestore(root);
            case "audit.list":
                return HandleAuditList(root);
            case "drift.check":
                return HandleDriftCheck(root);
            case "native.open":
                return HandleNativeOpen();
            case "viewport.state.load":
                return HandleViewportStateLoad();
            case "viewport.state.save":
                return HandleViewportStateSave(root);
            default:
                throw new WorkbenchBridgeException(WorkbenchErrorCodes.UnknownRequest, $"未知请求类型 '{type}'。");
        }
    }

    private object HandleSelect(JsonElement root)
    {
        var document = RequireDocument();
        if (!root.TryGetProperty("nodeId", out var nodeElement))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "缺少字段 'nodeId'。");
        }
        if (nodeElement.ValueKind == JsonValueKind.Null)
        {
            _selectedNodeId = null;
            return BuildSnapshot();
        }
        if (nodeElement.ValueKind != JsonValueKind.String)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "nodeId 必须是字符串或 null。");
        }
        var nodeId = nodeElement.GetString();
        if (string.IsNullOrWhiteSpace(nodeId))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "nodeId 不能为空。");
        }
        if (!document.Nodes.Any(node => string.Equals(node.Id, nodeId, StringComparison.Ordinal)))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.NotFound, $"节点 '{nodeId}' 不存在。");
        }
        _selectedNodeId = nodeId;
        return BuildSnapshot();
    }

    private object HandleCommand(JsonElement root)
    {
        var document = RequireDocument();
        if (!root.TryGetProperty("command", out var commandElement) || commandElement.ValueKind != JsonValueKind.String)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "缺少字符串字段 'command'。");
        }
        if (!root.TryGetProperty("args", out var argsElement) || argsElement.ValueKind != JsonValueKind.Object)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "缺少对象字段 'args'。");
        }
        var commandName = commandElement.GetString()!;
        var command = WorkbenchCommandFactory.Create(document, commandName, argsElement);
        _bus.Execute(command);
        if (commandName == "duplicateNode"
            && argsElement.TryGetProperty("newId", out var newIdElement)
            && newIdElement.ValueKind == JsonValueKind.String)
        {
            _selectedNodeId = newIdElement.GetString();
        }
        if (_selectedNodeId is not null
            && !document.Nodes.Any(node => string.Equals(node.Id, _selectedNodeId, StringComparison.Ordinal)))
        {
            _selectedNodeId = null;
        }
        return BuildSnapshot();
    }

    private object HandleSave()
    {
        RequireDocument();
        if (_saveHandler is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.SaveUnavailable, "当前宿主未接入保存通道。");
        }
        bool saved;
        try
        {
            saved = _saveHandler();
        }
        catch (Exception exception) when (exception is IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CommandFailed, $"保存失败：{exception.Message}");
        }
        if (!saved)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CommandFailed, "保存回调返回失败。");
        }
        _savedJson = ComputeDocumentJson();
        return BuildSnapshot();
    }

    private object HandleReload()
    {
        if (_reloadHandler is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入模型重新加载。");
        }
        if (!_reloadHandler())
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CommandFailed, "重新加载失败：宿主未能读取已构建模型。");
        }
        _savedJson = ComputeDocumentJson();
        return BuildSnapshot();
    }

    private object HandleSnapshotList()
    {
        if (_snapshotList is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入快照中心。");
        }
        return new WorkbenchSnapshotListDto(_snapshotList());
    }

    private object HandleSnapshotCreate()
    {
        if (_snapshotCreate is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入快照中心。");
        }
        return new WorkbenchSnapshotListDto(_snapshotCreate());
    }

    private object HandleSnapshotRestore(JsonElement root)
    {
        if (_snapshotRestore is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入快照中心。");
        }
        if (!root.TryGetProperty("snapshotId", out var idElement)
            || idElement.ValueKind != JsonValueKind.String
            || string.IsNullOrWhiteSpace(idElement.GetString()))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "缺少字符串字段 'snapshotId'。");
        }
        // The host restores the scene files on disk; its file watcher then rebuilds and pushes scene.loaded.
        return _snapshotRestore(idElement.GetString()!.Trim());
    }

    private object HandleAuditList(JsonElement root)
    {
        if (_auditList is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入命令审计日志。");
        }
        var limit = 100;
        if (root.TryGetProperty("limit", out var limitElement)
            && (limitElement.ValueKind != JsonValueKind.Number
                || !limitElement.TryGetInt32(out limit)
                || limit < 1
                || limit > 500))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "limit 必须是 1–500 的整数。");
        }
        return new WorkbenchAuditListDto(_auditList(limit));
    }

    private object HandleDriftCheck(JsonElement root)
    {
        if (_driftHandler is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入双后端漂移检测。");
        }
        if (!root.TryGetProperty("faithfulPngBase64", out var imageElement)
            || imageElement.ValueKind != JsonValueKind.String
            || string.IsNullOrWhiteSpace(imageElement.GetString()))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "缺少非空字符串字段 'faithfulPngBase64'。");
        }
        byte[] faithfulPng;
        try
        {
            faithfulPng = Convert.FromBase64String(imageElement.GetString()!);
        }
        catch (FormatException)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "faithfulPngBase64 必须是有效的 Base64。");
        }
        if (faithfulPng.Length < 8
            || faithfulPng[0] != 0x89 || faithfulPng[1] != 0x50 || faithfulPng[2] != 0x4E || faithfulPng[3] != 0x47
            || faithfulPng[4] != 0x0D || faithfulPng[5] != 0x0A || faithfulPng[6] != 0x1A || faithfulPng[7] != 0x0A)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "faithfulPngBase64 不是有效的 PNG。");
        }
        if (!root.TryGetProperty("width", out var widthElement)
            || widthElement.ValueKind != JsonValueKind.Number
            || !widthElement.TryGetInt32(out var width)
            || width is < 16 or > 4096)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "width 必须是 16–4096 的整数。");
        }
        if (!root.TryGetProperty("height", out var heightElement)
            || heightElement.ValueKind != JsonValueKind.Number
            || !heightElement.TryGetInt32(out var height)
            || height is < 16 or > 4096)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "height 必须是 16–4096 的整数。");
        }
        var threshold = 5.0;
        if (root.TryGetProperty("thresholdPercent", out var thresholdElement))
        {
            if (thresholdElement.ValueKind != JsonValueKind.Number
                || !thresholdElement.TryGetDouble(out threshold)
                || double.IsNaN(threshold)
                || double.IsInfinity(threshold)
                || threshold < 0
                || threshold > 100)
            {
                throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "thresholdPercent 必须是 0–100 的数字。");
            }
        }
        return _driftHandler(new WorkbenchDriftRequest(faithfulPng, width, height, threshold));
    }

    private object HandleNativeOpen()
    {
        if (_nativeDraftHandler is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入原生草稿视口。");
        }
        if (!_nativeDraftHandler())
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CommandFailed, "无法打开原生草稿视口：当前没有可用的已构建模型。");
        }
        return new WorkbenchNativeDraftDto(true);
    }

    private object HandleViewportStateLoad()
    {
        if (_viewportStateLoad is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入视口状态存储。");
        }
        var json = _viewportStateLoad();
        if (string.IsNullOrWhiteSpace(json)) return new WorkbenchViewportStateDto(null);
        try
        {
            using var document = JsonDocument.Parse(json);
            return document.RootElement.ValueKind == JsonValueKind.Object
                ? new WorkbenchViewportStateDto(document.RootElement.Clone())
                : new WorkbenchViewportStateDto(null);
        }
        catch (JsonException)
        {
            return new WorkbenchViewportStateDto(null);
        }
    }

    private object HandleViewportStateSave(JsonElement root)
    {
        if (_viewportStateSave is null)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CapabilityUnavailable, "当前宿主未接入视口状态存储。");
        }
        if (!root.TryGetProperty("state", out var stateElement) || stateElement.ValueKind != JsonValueKind.Object)
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.InvalidArguments, "缺少对象字段 'state'。");
        }
        if (!_viewportStateSave(stateElement.GetRawText()))
        {
            throw new WorkbenchBridgeException(WorkbenchErrorCodes.CommandFailed, "视口状态保存回调返回失败。");
        }
        return new WorkbenchViewportStateSavedDto(true);
    }

    private WorkbenchSnapshotDto BuildSnapshot()
    {
        var document = RequireDocument();
        if (_selectedNodeId is not null && !document.Nodes.Any(node => string.Equals(node.Id, _selectedNodeId, StringComparison.Ordinal)))
        {
            _selectedNodeId = null;
        }
        var selected = _selectedNodeId is null
            ? null
            : document.Nodes.FirstOrDefault(node => string.Equals(node.Id, _selectedNodeId, StringComparison.Ordinal));
        var tree = SceneTreeBuilder.Build(document).Select(ToTreeNodeDto).ToList();
        var materials = document.Materials.Select(ToMaterialDto).ToList();
        var animations = document.Animations.Select(ToAnimationClipDto).ToList();
        var problems = SceneValidator.Validate(document).Diagnostics
            .Select(item => new WorkbenchProblemDto(item.Code, KindText(item.Severity), item.Path ?? string.Empty, item.Message))
            .ToList();
        var current = ComputeDocumentJson();
        var dirty = current is null || !string.Equals(current, _savedJson, StringComparison.Ordinal);
        var history = new WorkbenchHistoryDto(
            _bus.UndoCount,
            _bus.RedoCount,
            EditorCommandBus.Capacity,
            dirty,
            _bus.UndoCount > 0,
            _bus.RedoCount > 0);
        return new WorkbenchSnapshotDto(
            WorkbenchProtocol.Version,
            new WorkbenchSceneDto(document.Id, document.Name, document.SchemaVersion),
            tree,
            document.Nodes.Count,
            materials,
            ToWorldDto(document.Environment),
            ToPhysicsDto(document.Physics),
            animations,
            problems,
            selected is null ? null : BuildSelection(document, selected),
            history);
    }

    private SceneDocument RequireDocument()
    {
        return _store.Document
            ?? throw new WorkbenchBridgeException(WorkbenchErrorCodes.NoScene, "当前没有已加载的场景。");
    }

    private string? ComputeDocumentJson()
    {
        if (_store.Document is null) return null;
        try
        {
            return SceneJsonSerializer.Serialize(_store.Document);
        }
        catch (Exception exception) when (exception is InvalidOperationException or ArgumentException or NotSupportedException or SceneValidationException)
        {
            return null;
        }
    }

    private static WorkbenchSelectionDto BuildSelection(SceneDocument document, SceneNode node)
    {
        var material = node.MaterialId is null
            ? null
            : document.Materials.FirstOrDefault(item => string.Equals(item.Id, node.MaterialId, StringComparison.Ordinal));
        var sections = InspectorModelBuilder.Build(document, node)
            .Select(section => new WorkbenchSectionDto(
                section.Title,
                section.Fields.Select(field => new WorkbenchFieldDto(field.Id, field.Label, field.Value, field.ReadOnly)).ToList()))
            .ToList();
        return new WorkbenchSelectionDto(
            node.Id,
            node.Name,
            KindText(node.Kind),
            node.ParentId,
            node.Opaque,
            node.Opaque,
            new WorkbenchTransformDto(
                node.Transform.Translation.ToArray(),
                node.Transform.Rotation.ToArray(),
                node.Transform.Scale.ToArray()),
            node.MaterialId,
            material is null ? null : ToMaterialDto(material),
            node.Geometry is null
                ? null
                : new WorkbenchGeometryDto(
                    KindText(node.Geometry.Kind),
                    node.Geometry.Size?.ToArray(),
                    node.Geometry.Radius,
                    node.Geometry.Segments,
                    node.Geometry.AssetId,
                    node.Geometry.Uri,
                    node.Geometry.Node),
            node.Light is null
                ? null
                : new WorkbenchLightDto(
                    KindText(node.Light.Kind),
                    node.Light.Color.ToArray(),
                    node.Light.Intensity,
                    node.Light.Range,
                    node.Light.InnerConeAngle,
                    node.Light.OuterConeAngle),
            node.Camera is null
                ? null
                : new WorkbenchCameraDto(
                    KindText(node.Camera.Kind),
                    node.Camera.AspectRatio,
                    node.Camera.Yfov,
                    node.Camera.Znear,
                    node.Camera.Zfar,
                    node.Camera.Xmag,
                    node.Camera.Ymag),
            node.PhysicsBody is null
                ? null
                : new WorkbenchPhysicsBodyDto(
                    KindText(node.PhysicsBody.Motion),
                    node.PhysicsBody.Friction,
                    node.PhysicsBody.Restitution,
                    node.PhysicsBody.LinearDamping,
                    node.PhysicsBody.AngularDamping,
                    node.PhysicsBody.CollisionLayer,
                    node.PhysicsBody.Trigger,
                    node.PhysicsBody.Shape is { } shape ? KindText(shape) : null,
                    node.PhysicsBody.Params?.ToArray(),
                    node.PhysicsBody.Points?.ToArray(),
                    node.PhysicsBody.Vertices?.ToArray(),
                    node.PhysicsBody.Indices?.ToArray()),
            node.Tags.ToArray(),
            sections);
    }

    private static WorkbenchTreeNodeDto ToTreeNodeDto(SceneTreeNode node)
    {
        return new WorkbenchTreeNodeDto(
            node.Id,
            node.Name,
            KindText(node.Kind),
            node.Opaque,
            node.Children.Select(ToTreeNodeDto).ToList());
    }

    private static WorkbenchAnimationClipDto ToAnimationClipDto(AnimationClip clip)
    {
        return new WorkbenchAnimationClipDto(
            clip.Id,
            clip.Name,
            clip.Duration,
            clip.Tracks.Select(track => new WorkbenchAnimationTrackDto(
                track.NodeId,
                KindText(track.Property),
                track.Keyframes.Select(keyframe => new WorkbenchAnimationKeyframeDto(keyframe.Time, keyframe.Value.ToArray())).ToList())).ToList());
    }

    private static WorkbenchMaterialDto ToMaterialDto(Material material)
    {
        var textures = material.Textures is { } slots
            && (slots.BaseColor is not null || slots.Normal is not null || slots.MetallicRoughness is not null
                || slots.Occlusion is not null || slots.Emissive is not null)
            ? new WorkbenchTexturesDto(
                slots.BaseColor?.AssetId,
                slots.Normal?.AssetId,
                slots.MetallicRoughness?.AssetId,
                slots.Occlusion?.AssetId,
                slots.Emissive?.AssetId)
            : null;
        return new WorkbenchMaterialDto(
            material.Id,
            material.Name,
            material.BaseColor.ToArray(),
            material.Metallic,
            material.Roughness,
            material.Emissive.ToArray(),
            material.DoubleSided,
            KindText(material.AlphaMode),
            material.AlphaCutoff,
            material.EmissiveStrength,
            material.Clearcoat,
            material.ClearcoatRoughness,
            textures);
    }

    private static WorkbenchWorldDto ToWorldDto(EnvironmentSettings environment)
    {
        var post = environment.Post is { } settings
            ? new WorkbenchPostDto(
                settings.Bloom is { } bloom ? new WorkbenchBloomDto(bloom.Threshold, bloom.Strength, bloom.Radius) : null,
                settings.Ao is { } ao ? new WorkbenchAoDto(ao.Enabled, ao.Radius, ao.Intensity) : null,
                settings.Dof is { } dof ? new WorkbenchDofDto(dof.Enabled, dof.FocusDistance, dof.Aperture, dof.FocalLength) : null,
                settings.Smaa,
                settings.Vignette,
                settings.Grain)
            : null;
        return new WorkbenchWorldDto(
            environment.BackgroundColor.ToArray(),
            environment.AmbientColor.ToArray(),
            environment.AmbientIntensity,
            KindText(environment.ToneMapping),
            environment.Exposure,
            environment.Preset,
            environment.Hdri,
            environment.EnvironmentIntensity,
            environment.RotationY,
            post);
    }

    private static WorkbenchPhysicsDto ToPhysicsDto(PhysicsSettings? physics)
    {
        if (physics is null)
        {
            return new WorkbenchPhysicsDto(false, [0, -9.81, 0], 1.0 / 60.0, 0, [], false, null, false, null);
        }
        var solver = physics.Solver is { } settings
            ? new WorkbenchPhysicsSolverDto(
                settings.VelocitySteps,
                settings.PositionSteps,
                settings.Baumgarte,
                settings.SpeculativeContactDistance,
                settings.PenetrationSlop,
                settings.MinVelocityForRestitution,
                settings.TimeBeforeSleep,
                settings.PointVelocitySleepThreshold)
            : null;
        return new WorkbenchPhysicsDto(
            true,
            physics.Gravity.ToArray(),
            physics.FixedDeltaSeconds,
            physics.Joints.Count,
            physics.Joints.Select(ToPhysicsJointDto).ToArray(),
            physics.CollisionMatrix is not null,
            physics.CollisionMatrix?.ToArray(),
            physics.Solver is not null,
            solver);
    }

    private static WorkbenchPhysicsJointDto ToPhysicsJointDto(PhysicsJointSettings joint)
    {
        return new WorkbenchPhysicsJointDto(
            joint.Id,
            KindText(joint.Kind),
            joint.BodyA,
            joint.BodyB,
            joint.PointA.ToArray(),
            joint.PointB.ToArray(),
            joint.Axis?.ToArray(),
            joint.Min,
            joint.Max,
            joint.SpringFrequency,
            joint.SpringDamping,
            joint.AxisX?.ToArray(),
            joint.AxisY?.ToArray(),
            joint.AxisX2?.ToArray(),
            joint.AxisY2?.ToArray(),
            ToAxisLimitDtos(joint.LinearLimits),
            ToAxisLimitDtos(joint.AngularLimits));
    }

    private static IReadOnlyList<WorkbenchPhysicsAxisLimitDto>? ToAxisLimitDtos(IReadOnlyList<PhysicsAxisLimit>? limits)
    {
        return limits?.Select(limit => new WorkbenchPhysicsAxisLimitDto(KindText(limit.Mode), limit.Min, limit.Max)).ToArray();
    }

    private static string KindText<TEnum>(TEnum value)
        where TEnum : struct, Enum
    {
        return value.ToString().ToLowerInvariant();
    }

    private static string Fail(int id, string code, string message)
    {
        return JsonSerializer.Serialize(
            new WorkbenchResponse(id, false, null, new WorkbenchError(code, message)),
            JsonOptions);
    }
}
