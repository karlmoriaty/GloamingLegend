namespace GloamingLegend.SceneModel;

public static class SceneValidator
{
    public static ValidationResult Validate(SceneDocument scene, string? sourceDirectory = null)
    {
        var validator = new Validator(sourceDirectory);
        validator.Validate(scene);
        return new ValidationResult(validator.Diagnostics
            .OrderBy(static item => item.Path ?? "\uffff", StringComparer.Ordinal)
            .ThenBy(static item => item.Code, StringComparer.Ordinal)
            .ThenBy(static item => item.Message, StringComparer.Ordinal)
            .ToArray());
    }

    private sealed class Validator
    {
        private readonly string? _sourceDirectory;
        private readonly Dictionary<string, Material> _materials = new(StringComparer.Ordinal);
        private readonly HashSet<string> _nodeIds = new(StringComparer.Ordinal);

        internal Validator(string? sourceDirectory)
        {
            _sourceDirectory = sourceDirectory;
        }

        internal List<SceneDiagnostic> Diagnostics { get; } = [];

        internal void Validate(SceneDocument scene)
        {
            if (scene.SchemaVersion != SceneSchema.CurrentVersion)
            {
                Error(DiagnosticCodes.SchemaVersion, "/schemaVersion",
                    $"Unsupported schema version {scene.SchemaVersion}; expected {SceneSchema.CurrentVersion}.");
            }

            ValidateId(scene.Id, "/id");
            ValidateDisplayName(scene.Name, "/name");

            for (var index = 0; index < scene.Materials.Count; index++)
            {
                ValidateMaterial(scene.Materials[index], index);
            }

            var seenNodes = new HashSet<string>(StringComparer.Ordinal);
            for (var index = 0; index < scene.Nodes.Count; index++)
            {
                ValidateNode(scene.Nodes[index], index, seenNodes);
            }

            for (var index = 0; index < scene.Nodes.Count; index++)
            {
                ValidateSlots(scene.Nodes[index], index);
            }

            ValidateEnvironment(scene.Environment);
            ValidateAssets(scene.Assets);
            if (scene.Physics is { } physics)
            {
                ValidatePhysics(scene, physics);
            }
            for (var index = 0; index < scene.Nodes.Count; index++)
            {
                if (scene.Nodes[index].PhysicsBody is { } physicsBody)
                {
                    ValidatePhysicsBody(physicsBody, $"/nodes/{index}/physicsBody");
                }
            }
        }

        private void ValidateNode(SceneNode node, int index, HashSet<string> seenNodes)
        {
            var path = $"/nodes/{index}";
            ValidateId(node.Id, path + "/id");
            ValidateDisplayName(node.Name, path + "/name");
            if (!_nodeIds.Add(node.Id))
            {
                Error(DiagnosticCodes.DuplicateId, path + "/id", $"Duplicate node ID '{node.Id}'.");
            }

            if (!Enum.IsDefined(node.Kind))
            {
                Error(DiagnosticCodes.InvalidPayload, path + "/kind", $"Unknown node kind '{node.Kind}'.");
            }

            if (node.ParentId is not null && !seenNodes.Contains(node.ParentId))
            {
                Error(DiagnosticCodes.MissingParent, path + "/parentId",
                    $"Node '{node.Id}' must reference an earlier parent; '{node.ParentId}' was not found.");
            }
            seenNodes.Add(node.Id);

            ValidateTransform(node.Transform, path + "/transform");
            ValidateMetadata(node, path);

            switch (node.Kind)
            {
                case NodeKind.Mesh:
                    if (node.Geometry is null)
                    {
                        Error(DiagnosticCodes.RequiredValue, path + "/geometry", "Mesh nodes require geometry.");
                    }
                    else
                    {
                        ValidateGeometry(node.Geometry, path + "/geometry");
                    }
                    RequireNull(node.Light, path + "/light", "Mesh nodes cannot contain light settings.");
                    RequireNull(node.Camera, path + "/camera", "Mesh nodes cannot contain camera settings.");
                    break;
                case NodeKind.Light:
                    if (node.Light is null)
                    {
                        Error(DiagnosticCodes.RequiredValue, path + "/light", "Light nodes require light settings.");
                    }
                    else
                    {
                        ValidateLight(node.Light, path + "/light");
                    }
                    RequireNull(node.Geometry, path + "/geometry", "Light nodes cannot contain geometry.");
                    RequireNull(node.Camera, path + "/camera", "Light nodes cannot contain camera settings.");
                    break;
                case NodeKind.Camera:
                    if (node.Camera is null)
                    {
                        Error(DiagnosticCodes.RequiredValue, path + "/camera", "Camera nodes require camera settings.");
                    }
                    else
                    {
                        ValidateCamera(node.Camera, path + "/camera");
                    }
                    RequireNull(node.Geometry, path + "/geometry", "Camera nodes cannot contain geometry.");
                    RequireNull(node.Light, path + "/light", "Camera nodes cannot contain light settings.");
                    break;
                default:
                    RequireNull(node.Geometry, path + "/geometry", "Only mesh nodes can contain geometry.");
                    RequireNull(node.Light, path + "/light", "Only light nodes can contain light settings.");
                    RequireNull(node.Camera, path + "/camera", "Only camera nodes can contain camera settings.");
                    break;
            }

            if (node.Kind != NodeKind.Mesh && node.MaterialId is not null)
            {
                Error(DiagnosticCodes.InvalidPayload, path + "/materialId", "Only mesh nodes can reference a material.");
            }
            else if (node.MaterialId is not null && !_materials.ContainsKey(node.MaterialId))
            {
                Error(DiagnosticCodes.MissingReference, path + "/materialId",
                    $"Material '{node.MaterialId}' was not found.");
            }
        }

        private void ValidateTransform(Transform transform, string path)
        {
            ValidateVector(transform.Translation, 3, path + "/translation", DiagnosticCodes.InvalidTransform);
            ValidateVector(transform.Rotation, 4, path + "/rotation", DiagnosticCodes.InvalidTransform);
            ValidateVector(transform.Scale, 3, path + "/scale", DiagnosticCodes.InvalidTransform);

            if (transform.Rotation.Count == 4 && transform.Rotation.All(IsValidNumber))
            {
                var norm = Math.Sqrt(transform.Rotation.Sum(static value => value * value));
                if (Math.Abs(norm - 1) > 0.0001)
                {
                    Error(DiagnosticCodes.InvalidQuaternion, path + "/rotation",
                        $"Quaternion length must be 1 ± 0.0001; actual {norm}.");
                }
            }

            if (transform.Scale.Count == 3)
            {
                for (var index = 0; index < transform.Scale.Count; index++)
                {
                    if (IsValidNumber(transform.Scale[index]) && transform.Scale[index] <= 0)
                    {
                        Error(DiagnosticCodes.InvalidScale, $"{path}/scale/{index}", "Scale components must be positive.");
                    }
                }
            }
        }

        private void ValidateGeometry(GeometryRef geometry, string path)
        {
            if (!Enum.IsDefined(geometry.Kind))
            {
                Error(DiagnosticCodes.InvalidGeometry, path + "/kind", $"Unknown geometry kind '{geometry.Kind}'.");
                return;
            }

            if (geometry.Kind is GeometryKind.Box or GeometryKind.Plane)
            {
                var count = geometry.Kind == GeometryKind.Box ? 3 : 2;
                if (geometry.Size is not null)
                {
                    ValidateVector(geometry.Size, count, path + "/size", DiagnosticCodes.InvalidGeometry);
                    for (var index = 0; index < geometry.Size.Count; index++)
                    {
                        if (IsValidNumber(geometry.Size[index]) && geometry.Size[index] <= 0)
                        {
                            Error(DiagnosticCodes.InvalidGeometry, $"{path}/size/{index}", "Geometry dimensions must be positive.");
                        }
                    }
                }
                RequireNull(geometry.Radius, path + "/radius", "Radius is only valid for spheres.");
                RequireNull(geometry.Segments, path + "/segments", "Segments are only valid for spheres.");
                RequireNull(geometry.Uri, path + "/uri", "URI is only valid for external geometry.");
                RequireNull(geometry.Node, path + "/node", "Source node is only valid for external geometry.");
            }
            else if (geometry.Kind == GeometryKind.Sphere)
            {
                RequireNull(geometry.Size, path + "/size", "Size is not valid for spheres; use radius.");
                RequireNull(geometry.Uri, path + "/uri", "URI is only valid for external geometry.");
                RequireNull(geometry.Node, path + "/node", "Source node is only valid for external geometry.");
                if (geometry.Radius is { } radius)
                {
                    ValidateNumber(radius, path + "/radius", DiagnosticCodes.InvalidGeometry);
                    if (IsValidNumber(radius) && radius <= 0)
                    {
                        Error(DiagnosticCodes.InvalidGeometry, path + "/radius", "Sphere radius must be positive.");
                    }
                }
                if (geometry.Segments is < 3 or > 256)
                {
                    Error(DiagnosticCodes.InvalidGeometry, path + "/segments", "Sphere segments must be between 3 and 256.");
                }
            }
            else
            {
                RequireNull(geometry.Size, path + "/size", "Size is only valid for built-in geometry.");
                RequireNull(geometry.Radius, path + "/radius", "Radius is only valid for spheres.");
                RequireNull(geometry.Segments, path + "/segments", "Segments are only valid for spheres.");
                ValidateExternalUri(geometry.Uri, path + "/uri");
            }
        }

        private void ValidateExternalUri(string? uri, string path)
        {
            if (string.IsNullOrWhiteSpace(uri))
            {
                Error(DiagnosticCodes.RequiredValue, path, "External geometry requires a URI.");
                return;
            }

            var extension = Path.GetExtension(uri);
            var validExtension = extension.Equals(".glb", StringComparison.OrdinalIgnoreCase)
                || extension.Equals(".gltf", StringComparison.OrdinalIgnoreCase);
            var segments = uri.Split('/');
            var invalid = uri.Contains('\\', StringComparison.Ordinal)
                || uri.StartsWith("/", StringComparison.Ordinal)
                || Path.IsPathRooted(uri)
                || Uri.TryCreate(uri, UriKind.Absolute, out _)
                || segments.Any(static segment => segment is ".." or "")
                || !validExtension;
            if (invalid)
            {
                Error(DiagnosticCodes.InvalidResourcePath, path,
                    "External URI must be a contained relative .glb/.gltf path without backslashes or '..'.");
                return;
            }

            if (_sourceDirectory is not null)
            {
                var basePath = Path.GetFullPath(_sourceDirectory);
                var combined = Path.GetFullPath(Path.Combine(basePath, uri.Replace('/', Path.DirectorySeparatorChar)));
                var contained = combined.StartsWith(basePath.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar,
                    StringComparison.OrdinalIgnoreCase);
                if (!contained || !File.Exists(combined))
                {
                    Error(DiagnosticCodes.MissingResource, path, $"External geometry file '{uri}' was not found.");
                }
            }
        }

        private void ValidateMaterial(Material material, int index)
        {
            var path = $"/materials/{index}";
            ValidateId(material.Id, path + "/id");
            ValidateDisplayName(material.Name, path + "/name");
            if (!_materials.TryAdd(material.Id, material))
            {
                Error(DiagnosticCodes.DuplicateId, path + "/id", $"Duplicate material ID '{material.Id}'.");
            }

            ValidateVector(material.BaseColor, 4, path + "/baseColor", DiagnosticCodes.InvalidMaterial, 0, 1);
            ValidateVector(material.Emissive, 3, path + "/emissive", DiagnosticCodes.InvalidMaterial, 0, null);
            ValidateRange(material.Metallic, path + "/metallic", DiagnosticCodes.InvalidMaterial, 0, 1);
            ValidateRange(material.Roughness, path + "/roughness", DiagnosticCodes.InvalidMaterial, 0, 1);
            if (!Enum.IsDefined(material.AlphaMode))
            {
                Error(DiagnosticCodes.InvalidMaterial, path + "/alphaMode", $"Unknown alpha mode '{material.AlphaMode}'.");
            }
            if (material.AlphaCutoff is { } cutoff)
            {
                ValidateRange(cutoff, path + "/alphaCutoff", DiagnosticCodes.InvalidMaterial, 0, 1);
                if (material.AlphaMode != AlphaMode.Mask)
                {
                    Error(DiagnosticCodes.InvalidMaterial, path + "/alphaCutoff", "Alpha cutoff is only valid for mask mode.");
                }
            }
            ValidateNonNegative(material.EmissiveStrength, path + "/emissiveStrength", DiagnosticCodes.InvalidMaterial);
            ValidateRange(material.Clearcoat, path + "/clearcoat", DiagnosticCodes.InvalidMaterial, 0, 1);
            ValidateRange(material.ClearcoatRoughness, path + "/clearcoatRoughness", DiagnosticCodes.InvalidMaterial, 0, 1);
            if (material.Textures is { } textures)
            {
                ValidateTextureRef(textures.BaseColor, path + "/textures/baseColor");
                ValidateTextureRef(textures.Normal, path + "/textures/normal");
                ValidateTextureRef(textures.MetallicRoughness, path + "/textures/metallicRoughness");
                ValidateTextureRef(textures.Occlusion, path + "/textures/occlusion");
                ValidateTextureRef(textures.Emissive, path + "/textures/emissive");
            }
        }

        private void ValidateTextureRef(TextureRef? reference, string path)
        {
            if (reference is null)
            {
                return;
            }
            ValidateId(reference.AssetId, path + "/assetId");
            if (reference.UvSet < 0 || reference.UvSet > 7)
            {
                Error(DiagnosticCodes.InvalidMaterial, path + "/uvSet", "Texture uvSet must be between 0 and 7.");
            }
        }

        private void ValidateLight(LightSettings light, string path)
        {
            if (!Enum.IsDefined(light.Kind))
            {
                Error(DiagnosticCodes.InvalidLight, path + "/kind", $"Unknown light kind '{light.Kind}'.");
                return;
            }
            ValidateVector(light.Color, 3, path + "/color", DiagnosticCodes.InvalidLight, 0, 1);
            ValidateNumber(light.Intensity, path + "/intensity", DiagnosticCodes.InvalidLight);
            if (IsValidNumber(light.Intensity) && light.Intensity < 0)
            {
                Error(DiagnosticCodes.InvalidLight, path + "/intensity", "Light intensity cannot be negative.");
            }

            if (light.Kind == LightKind.Directional && light.Range is not null)
            {
                Error(DiagnosticCodes.InvalidLight, path + "/range", "Directional lights cannot have a range.");
            }
            if (light.Range is { } range)
            {
                ValidateNumber(range, path + "/range", DiagnosticCodes.InvalidLight);
                if (IsValidNumber(range) && range <= 0)
                {
                    Error(DiagnosticCodes.InvalidLight, path + "/range", "Light range must be positive.");
                }
            }

            if (light.Kind != LightKind.Spot)
            {
                RequireNull(light.InnerConeAngle, path + "/innerConeAngle", "Cone angles are only valid for spot lights.");
                RequireNull(light.OuterConeAngle, path + "/outerConeAngle", "Cone angles are only valid for spot lights.");
                return;
            }

            var inner = light.InnerConeAngle ?? 0;
            var outer = light.OuterConeAngle ?? Math.PI / 4;
            ValidateNumber(inner, path + "/innerConeAngle", DiagnosticCodes.InvalidLight);
            ValidateNumber(outer, path + "/outerConeAngle", DiagnosticCodes.InvalidLight);
            if (IsValidNumber(inner) && IsValidNumber(outer) && (inner < 0 || inner >= outer || outer > Math.PI / 2))
            {
                Error(DiagnosticCodes.InvalidLight, path,
                    "Spot cones require 0 ≤ inner < outer ≤ π/2 radians.");
            }
        }

        private void ValidateCamera(CameraSettings camera, string path)
        {
            if (!Enum.IsDefined(camera.Kind))
            {
                Error(DiagnosticCodes.InvalidCamera, path + "/kind", $"Unknown camera kind '{camera.Kind}'.");
                return;
            }

            if (camera.Kind == CameraKind.Perspective)
            {
                RequireNull(camera.Xmag, path + "/xmag", "Perspective cameras cannot specify xmag.");
                RequireNull(camera.Ymag, path + "/ymag", "Perspective cameras cannot specify ymag.");
                ValidatePositive(camera.AspectRatio, path + "/aspectRatio", true);
                var yfov = camera.Yfov ?? Math.PI / 4;
                var znear = camera.Znear ?? 0.01;
                ValidateNumber(yfov, path + "/yfov", DiagnosticCodes.InvalidCamera);
                ValidateNumber(znear, path + "/znear", DiagnosticCodes.InvalidCamera);
                if (IsValidNumber(yfov) && (yfov <= 0 || yfov >= Math.PI))
                {
                    Error(DiagnosticCodes.InvalidCamera, path + "/yfov", "Perspective yfov must be between 0 and π.");
                }
                if (IsValidNumber(znear) && znear <= 0)
                {
                    Error(DiagnosticCodes.InvalidCamera, path + "/znear", "Perspective znear must be positive.");
                }
                ValidateZfar(camera.Zfar, znear, path);
            }
            else
            {
                RequireNull(camera.AspectRatio, path + "/aspectRatio", "Orthographic cameras cannot specify aspectRatio.");
                RequireNull(camera.Yfov, path + "/yfov", "Orthographic cameras cannot specify yfov.");
                ValidatePositive(camera.Xmag ?? 1, path + "/xmag", false);
                ValidatePositive(camera.Ymag ?? 1, path + "/ymag", false);
                var znear = camera.Znear ?? 0;
                ValidateNumber(znear, path + "/znear", DiagnosticCodes.InvalidCamera);
                if (IsValidNumber(znear) && znear < 0)
                {
                    Error(DiagnosticCodes.InvalidCamera, path + "/znear", "Orthographic znear cannot be negative.");
                }
                var zfar = camera.Zfar ?? 1000;
                ValidateZfar(zfar, znear, path);
            }
        }

        private void ValidateEnvironment(EnvironmentSettings environment)
        {
            ValidateVector(environment.BackgroundColor, 3, "/environment/backgroundColor",
                DiagnosticCodes.InvalidEnvironment, 0, 1);
            ValidateVector(environment.AmbientColor, 3, "/environment/ambientColor",
                DiagnosticCodes.InvalidEnvironment, 0, 1);
            ValidateNumber(environment.AmbientIntensity, "/environment/ambientIntensity", DiagnosticCodes.InvalidEnvironment);
            if (IsValidNumber(environment.AmbientIntensity) && environment.AmbientIntensity < 0)
            {
                Error(DiagnosticCodes.InvalidEnvironment, "/environment/ambientIntensity",
                    "Ambient intensity cannot be negative.");
            }
            if (!Enum.IsDefined(environment.ToneMapping))
            {
                Error(DiagnosticCodes.InvalidEnvironment, "/environment/toneMapping",
                    $"Unknown tone mapping '{environment.ToneMapping}'.");
            }
            if (environment.Hdri is not null)
            {
                ValidateId(environment.Hdri, "/environment/hdri");
            }
            ValidateNonNegative(environment.EnvironmentIntensity, "/environment/environmentIntensity",
                DiagnosticCodes.InvalidEnvironment);
            ValidateNumber(environment.RotationY, "/environment/rotationY", DiagnosticCodes.InvalidEnvironment);
            if (environment.Post is { } post)
            {
                ValidatePost(post, "/environment/post");
            }
        }

        private void ValidateAssets(IReadOnlyList<SceneAsset> assets)
        {
            var seenIds = new HashSet<string>(StringComparer.Ordinal);
            for (var index = 0; index < assets.Count; index++)
            {
                var asset = assets[index];
                var path = $"/assets/{index}";
                if (asset is null)
                {
                    Error(DiagnosticCodes.InvalidAsset, path, "Asset entry cannot be null.");
                    continue;
                }
                ValidateId(asset.Id, path + "/id");
                if (!seenIds.Add(asset.Id))
                {
                    Error(DiagnosticCodes.DuplicateId, path + "/id", $"Duplicate asset ID '{asset.Id}'.");
                }
                if (!Enum.IsDefined(asset.Kind))
                {
                    Error(DiagnosticCodes.InvalidAsset, path + "/kind", $"Unknown asset kind '{asset.Kind}'.");
                }
                if (!Enum.IsDefined(asset.Format))
                {
                    Error(DiagnosticCodes.InvalidAsset, path + "/format", $"Unknown splat format '{asset.Format}'.");
                }
                ValidateAssetUri(asset.Uri, path + "/uri");
                if (asset.GaussianCount is { } gaussianCount && gaussianCount < 0)
                {
                    Error(DiagnosticCodes.InvalidAsset, path + "/gaussianCount", "Asset gaussianCount must be >= 0.");
                }
                if (asset.ShDegree is { } shDegree && (shDegree < 0 || shDegree > 3))
                {
                    Error(DiagnosticCodes.InvalidAsset, path + "/shDegree", "Asset shDegree must be within 0 and 3.");
                }
                if (asset.RuntimeBytes is { } runtimeBytes)
                {
                    ValidateNumber(runtimeBytes, path + "/runtimeBytes", DiagnosticCodes.InvalidAsset);
                    if (IsValidNumber(runtimeBytes) && runtimeBytes < 0)
                    {
                        Error(DiagnosticCodes.InvalidAsset, path + "/runtimeBytes", "Asset runtimeBytes must be >= 0.");
                    }
                }
            }
        }

        private void ValidateAssetUri(string? uri, string path)
        {
            if (string.IsNullOrWhiteSpace(uri) || uri.Length > 512 || uri.Any(char.IsControl))
            {
                Error(DiagnosticCodes.InvalidAsset, path, "Asset URI must be a non-empty path up to 512 characters without control characters.");
                return;
            }
            var normalized = uri.Replace('\\', '/');
            var segments = normalized.Split('/');
            if (normalized.StartsWith("/", StringComparison.Ordinal)
                || segments.Any(static segment => segment == ".."))
            {
                Error(DiagnosticCodes.InvalidAsset, path, "Asset URI must be relative or HTTP(S) and must not contain '..' segments.");
                return;
            }
            if (normalized.Contains("://", StringComparison.Ordinal)
                && !normalized.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
                && !normalized.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                Error(DiagnosticCodes.InvalidAsset, path, "Asset URI schemes other than http/https are not allowed.");
            }
        }

        private void ValidatePhysics(SceneDocument scene, PhysicsSettings physics)
        {
            ValidateVector(physics.Gravity, 3, "/physics/gravity", DiagnosticCodes.InvalidPhysics);
            ValidateNumber(physics.FixedDeltaSeconds, "/physics/fixedDeltaSeconds", DiagnosticCodes.InvalidPhysics);
            if (IsValidNumber(physics.FixedDeltaSeconds) && (physics.FixedDeltaSeconds < 0.001 || physics.FixedDeltaSeconds > 0.25))
            {
                Error(DiagnosticCodes.InvalidPhysics, "/physics/fixedDeltaSeconds", "Physics fixedDeltaSeconds must be within 0.001 and 0.25.");
            }
            ValidateCollisionMatrix(physics.CollisionMatrix);
            ValidateSolverSettings(physics.Solver);
            var nodeIds = scene.Nodes.Select(static item => item.Id).ToHashSet(StringComparer.Ordinal);
            var jointIds = new HashSet<string>(StringComparer.Ordinal);
            for (var index = 0; index < physics.Joints.Count; index++)
            {
                ValidatePhysicsJoint(physics.Joints[index], index, nodeIds, jointIds);
            }
        }

        private void ValidateCollisionMatrix(IReadOnlyList<long>? matrix)
        {
            if (matrix is null) return;
            if (matrix.Count != 32)
            {
                Error(DiagnosticCodes.InvalidPhysics, "/physics/collisionMatrix", $"Expected 32 collision layer masks; actual {matrix.Count}.");
                return;
            }
            for (var index = 0; index < 32; index++)
            {
                if (matrix[index] < 0 || matrix[index] > 0xFFFFFFFFL)
                {
                    Error(DiagnosticCodes.InvalidPhysics, $"/physics/collisionMatrix/{index}", "Collision mask must be an unsigned 32-bit integer.");
                }
            }
            for (var layerA = 0; layerA < 32; layerA++)
            {
                for (var layerB = layerA + 1; layerB < 32; layerB++)
                {
                    var allowedAB = matrix[layerA] >= 0 && matrix[layerA] <= 0xFFFFFFFFL && ((matrix[layerA] >> layerB) & 1L) != 0;
                    var allowedBA = matrix[layerB] >= 0 && matrix[layerB] <= 0xFFFFFFFFL && ((matrix[layerB] >> layerA) & 1L) != 0;
                    if (allowedAB != allowedBA)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, $"/physics/collisionMatrix/{layerA}", $"Collision matrix must be symmetric between layers {layerA} and {layerB}.");
                        break;
                    }
                }
            }
        }

        private void ValidateSolverSettings(PhysicsSolverSettings? solver)
        {
            if (solver is null) return;
            if (solver.VelocitySteps < 1 || solver.VelocitySteps > 64) Error(DiagnosticCodes.InvalidPhysics, "/physics/solver/velocitySteps", "Solver velocitySteps must be within 1..64.");
            if (solver.PositionSteps < 0 || solver.PositionSteps > 32) Error(DiagnosticCodes.InvalidPhysics, "/physics/solver/positionSteps", "Solver positionSteps must be within 0..32.");
            ValidateRange(solver.Baumgarte, "/physics/solver/baumgarte", DiagnosticCodes.InvalidPhysics, 0, 1);
            ValidateRange(solver.SpeculativeContactDistance, "/physics/solver/speculativeContactDistance", DiagnosticCodes.InvalidPhysics, 0, 1);
            ValidateRange(solver.PenetrationSlop, "/physics/solver/penetrationSlop", DiagnosticCodes.InvalidPhysics, 0, 1);
            ValidateRange(solver.MinVelocityForRestitution, "/physics/solver/minVelocityForRestitution", DiagnosticCodes.InvalidPhysics, 0, 100);
            ValidateRange(solver.TimeBeforeSleep, "/physics/solver/timeBeforeSleep", DiagnosticCodes.InvalidPhysics, 0, 60);
            ValidateRange(solver.PointVelocitySleepThreshold, "/physics/solver/pointVelocitySleepThreshold", DiagnosticCodes.InvalidPhysics, 0, 10);
        }

        private void ValidatePhysicsJoint(PhysicsJointSettings joint, int index, HashSet<string> nodeIds, HashSet<string> jointIds)
        {
            var path = $"/physics/joints/{index}";
            ValidateId(joint.Id, path + "/id");
            if (!string.IsNullOrEmpty(joint.Id) && !jointIds.Add(joint.Id))
            {
                Error(DiagnosticCodes.DuplicateId, path + "/id", $"Duplicate physics joint id '{joint.Id}'.");
            }
            if (!Enum.IsDefined(joint.Kind))
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/kind", $"Unknown physics joint kind '{joint.Kind}'.");
                return;
            }
            if (!nodeIds.Contains(joint.BodyA)) Error(DiagnosticCodes.InvalidPhysics, path + "/bodyA", $"Joint bodyA references unknown node '{joint.BodyA}'.");
            if (!nodeIds.Contains(joint.BodyB)) Error(DiagnosticCodes.InvalidPhysics, path + "/bodyB", $"Joint bodyB references unknown node '{joint.BodyB}'.");
            if (string.Equals(joint.BodyA, joint.BodyB, StringComparison.Ordinal)) Error(DiagnosticCodes.InvalidPhysics, path + "/bodyB", "A physics joint must connect two different nodes.");
            ValidateVector(joint.PointA, 3, path + "/pointA", DiagnosticCodes.InvalidPhysics);
            ValidateVector(joint.PointB, 3, path + "/pointB", DiagnosticCodes.InvalidPhysics);
            if (joint.Kind is PhysicsJointKind.Hinge or PhysicsJointKind.Slider)
            {
                if (joint.Axis is null) Error(DiagnosticCodes.InvalidPhysics, path + "/axis", $"{joint.Kind} joints require an axis.");
                else ValidateVector(joint.Axis, 3, path + "/axis", DiagnosticCodes.InvalidPhysics, requireNonZero: true);
            }
            else if (joint.Axis is not null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/axis", $"{joint.Kind} joints do not accept an axis.");
            }
            if (joint.Kind is not (PhysicsJointKind.Distance or PhysicsJointKind.SixDof))
            {
                if (joint.SpringFrequency is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/springFrequency", $"{joint.Kind} joints do not accept springFrequency.");
                if (joint.SpringDamping is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/springDamping", $"{joint.Kind} joints do not accept springDamping.");
            }
            if (joint.Kind != PhysicsJointKind.SixDof)
            {
                if (joint.AxisX is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/axisX", $"{joint.Kind} joints do not accept axisX.");
                if (joint.AxisY is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/axisY", $"{joint.Kind} joints do not accept axisY.");
                if (joint.AxisX2 is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/axisX2", $"{joint.Kind} joints do not accept axisX2.");
                if (joint.AxisY2 is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/axisY2", $"{joint.Kind} joints do not accept axisY2.");
                if (joint.LinearLimits is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/linearLimits", $"{joint.Kind} joints do not accept linearLimits.");
                if (joint.AngularLimits is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/angularLimits", $"{joint.Kind} joints do not accept angularLimits.");
            }
            switch (joint.Kind)
            {
                case PhysicsJointKind.Distance:
                    if (joint.Min is { } distanceMin) ValidateNumber(distanceMin, path + "/min", DiagnosticCodes.InvalidPhysics);
                    if (joint.Max is { } distanceMax) ValidateNumber(distanceMax, path + "/max", DiagnosticCodes.InvalidPhysics);
                    if (joint.Min is null || joint.Max is null) Error(DiagnosticCodes.InvalidPhysics, path + (joint.Min is null ? "/min" : "/max"), "Distance joints require min and max distances.");
                    else if (IsValidNumber(joint.Min.Value) && IsValidNumber(joint.Max.Value) && (joint.Min < 0 || joint.Min > joint.Max)) Error(DiagnosticCodes.InvalidPhysics, path + "/max", "Distance joint requires 0 <= min <= max.");
                    if (joint.SpringFrequency is null != joint.SpringDamping is null)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + (joint.SpringFrequency is null ? "/springFrequency" : "/springDamping"), "Distance joint springFrequency and springDamping must be provided together.");
                    }
                    else if (joint.SpringFrequency is { } springFrequency && joint.SpringDamping is { } springDamping)
                    {
                        ValidateNumber(springFrequency, path + "/springFrequency", DiagnosticCodes.InvalidPhysics);
                        ValidateNumber(springDamping, path + "/springDamping", DiagnosticCodes.InvalidPhysics);
                        if (IsValidNumber(springFrequency) && (springFrequency <= 0 || springFrequency > 100)) Error(DiagnosticCodes.InvalidPhysics, path + "/springFrequency", "Distance joint springFrequency must be greater than 0 and at most 100.");
                        if (IsValidNumber(springDamping) && (springDamping < 0 || springDamping > 10)) Error(DiagnosticCodes.InvalidPhysics, path + "/springDamping", "Distance joint springDamping must be within 0 and 10.");
                    }
                    break;
                case PhysicsJointKind.Point:
                    if (joint.Min is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/min", "Point joints do not accept min.");
                    if (joint.Max is not null) Error(DiagnosticCodes.InvalidPhysics, path + "/max", "Point joints do not accept max.");
                    break;
                case PhysicsJointKind.Hinge:
                    if (joint.Min is null != joint.Max is null) Error(DiagnosticCodes.InvalidPhysics, path + (joint.Min is null ? "/min" : "/max"), "Hinge joint min and max must be provided together.");
                    else if (joint.Min is not null && joint.Max is not null && IsValidNumber(joint.Min.Value) && IsValidNumber(joint.Max.Value) && (joint.Min < -Math.PI - 1e-9 || joint.Max > Math.PI + 1e-9 || joint.Min > 0 || joint.Max < 0))
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/min", "Hinge joint limits require -pi <= min <= 0 <= max <= pi.");
                    }
                    break;
                case PhysicsJointKind.Slider:
                    if (joint.Min is null != joint.Max is null) Error(DiagnosticCodes.InvalidPhysics, path + (joint.Min is null ? "/min" : "/max"), "Slider joint min and max must be provided together.");
                    else if (joint.Min is not null && joint.Max is not null && IsValidNumber(joint.Min.Value) && IsValidNumber(joint.Max.Value) && (joint.Min > 0 || joint.Max < 0))
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/min", "Slider joint limits require min <= 0 <= max.");
                    }
                    break;
                case PhysicsJointKind.SixDof:
                    ValidateSixDofJoint(joint, path);
                    break;
            }
        }

        private void ValidateSixDofJoint(PhysicsJointSettings joint, string path)
        {
            if (joint.AxisX is null != joint.AxisY is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path + (joint.AxisX is null ? "/axisX" : "/axisY"), "Sixdof joint axisX and axisY must be provided together (or both omitted for world X/Y defaults).");
            }
            else if (joint.AxisX is { } axisX && joint.AxisY is { } axisY)
            {
                ValidateVector(axisX, 3, path + "/axisX", DiagnosticCodes.InvalidPhysics, requireNonZero: true);
                ValidateVector(axisY, 3, path + "/axisY", DiagnosticCodes.InvalidPhysics, requireNonZero: true);
                if (axisX.Count == 3 && axisY.Count == 3)
                {
                    var crossX = axisX[1] * axisY[2] - axisX[2] * axisY[1];
                    var crossY = axisX[2] * axisY[0] - axisX[0] * axisY[2];
                    var crossZ = axisX[0] * axisY[1] - axisX[1] * axisY[0];
                    if (IsValidNumber(crossX) && IsValidNumber(crossY) && IsValidNumber(crossZ) && crossX * crossX + crossY * crossY + crossZ * crossZ <= 1e-12)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/axisY", "Sixdof joint axisX and axisY must not be collinear.");
                    }
                }
            }
            if (joint.AxisX2 is null != joint.AxisY2 is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path + (joint.AxisX2 is null ? "/axisX2" : "/axisY2"), "Sixdof joint axisX2 and axisY2 must be provided together (or both omitted to reuse body A axes).");
            }
            else if (joint.AxisX2 is { } axisX2 && joint.AxisY2 is { } axisY2)
            {
                ValidateVector(axisX2, 3, path + "/axisX2", DiagnosticCodes.InvalidPhysics, requireNonZero: true);
                ValidateVector(axisY2, 3, path + "/axisY2", DiagnosticCodes.InvalidPhysics, requireNonZero: true);
                if (axisX2.Count == 3 && axisY2.Count == 3)
                {
                    var crossX = axisX2[1] * axisY2[2] - axisX2[2] * axisY2[1];
                    var crossY = axisX2[2] * axisY2[0] - axisX2[0] * axisY2[2];
                    var crossZ = axisX2[0] * axisY2[1] - axisX2[1] * axisY2[0];
                    if (IsValidNumber(crossX) && IsValidNumber(crossY) && IsValidNumber(crossZ) && crossX * crossX + crossY * crossY + crossZ * crossZ <= 1e-12)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/axisY2", "Sixdof joint axisX2 and axisY2 must not be collinear.");
                    }
                }
            }
            if (joint.SpringFrequency is null != joint.SpringDamping is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path + (joint.SpringFrequency is null ? "/springFrequency" : "/springDamping"), "Sixdof joint springFrequency and springDamping must be provided together.");
            }
            else if (joint.SpringFrequency is { } springFrequency && joint.SpringDamping is { } springDamping)
            {
                ValidateNumber(springFrequency, path + "/springFrequency", DiagnosticCodes.InvalidPhysics);
                ValidateNumber(springDamping, path + "/springDamping", DiagnosticCodes.InvalidPhysics);
                if (IsValidNumber(springFrequency) && (springFrequency <= 0 || springFrequency > 100)) Error(DiagnosticCodes.InvalidPhysics, path + "/springFrequency", "Sixdof joint springFrequency must be greater than 0 and at most 100.");
                if (IsValidNumber(springDamping) && (springDamping < 0 || springDamping > 10)) Error(DiagnosticCodes.InvalidPhysics, path + "/springDamping", "Sixdof joint springDamping must be within 0 and 10.");
            }
            ValidateAxisLimits(joint.LinearLimits, path + "/linearLimits", angular: false);
            ValidateAxisLimits(joint.AngularLimits, path + "/angularLimits", angular: true);
        }

        private void ValidateAxisLimits(IReadOnlyList<PhysicsAxisLimit>? limits, string path, bool angular)
        {
            if (limits is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, "Sixdof joint requires linearLimits and angularLimits arrays with three axes each (translation/rotation X, Y, Z).");
                return;
            }
            if (limits.Count != 3)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, $"Expected 3 axis limits (X, Y, Z); actual {limits.Count}.");
                return;
            }
            for (var index = 0; index < limits.Count; index++)
            {
                var limit = limits[index];
                var itemPath = $"{path}/{index}";
                if (!Enum.IsDefined(limit.Mode))
                {
                    Error(DiagnosticCodes.InvalidPhysics, itemPath + "/mode", $"Unknown sixdof axis mode '{limit.Mode}'.");
                    continue;
                }
                if (limit.Mode != PhysicsAxisMode.Limited)
                {
                    if (limit.Min is not null) Error(DiagnosticCodes.InvalidPhysics, itemPath + "/min", "Sixdof min is only valid when mode is limited.");
                    if (limit.Max is not null) Error(DiagnosticCodes.InvalidPhysics, itemPath + "/max", "Sixdof max is only valid when mode is limited.");
                    continue;
                }
                if (limit.Min is null || limit.Max is null)
                {
                    Error(DiagnosticCodes.InvalidPhysics, itemPath + (limit.Min is null ? "/min" : "/max"), "Sixdof limited axis requires both min and max.");
                    continue;
                }
                ValidateNumber(limit.Min.Value, itemPath + "/min", DiagnosticCodes.InvalidPhysics);
                ValidateNumber(limit.Max.Value, itemPath + "/max", DiagnosticCodes.InvalidPhysics);
                if (IsValidNumber(limit.Min.Value) && IsValidNumber(limit.Max.Value) && limit.Min > limit.Max)
                {
                    Error(DiagnosticCodes.InvalidPhysics, itemPath + "/max", "Sixdof limited axis requires min <= max.");
                }
                if (angular && IsValidNumber(limit.Min.Value) && IsValidNumber(limit.Max.Value))
                {
                    if (limit.Min < -Math.PI - 1e-9) Error(DiagnosticCodes.InvalidPhysics, itemPath + "/min", "Sixdof angular limits must be within [-pi, pi].");
                    if (limit.Max > Math.PI + 1e-9) Error(DiagnosticCodes.InvalidPhysics, itemPath + "/max", "Sixdof angular limits must be within [-pi, pi].");
                }
            }
        }

        private void ValidatePhysicsBody(PhysicsBodySettings body, string path)
        {
            if (!Enum.IsDefined(body.Motion))
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/motion", $"Unknown physics motion kind '{body.Motion}'.");
            }
            ValidateNumber(body.Friction, path + "/friction", DiagnosticCodes.InvalidPhysics);
            if (IsValidNumber(body.Friction) && body.Friction < 0)
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/friction", "Physics friction cannot be negative.");
            }
            ValidateRange(body.Restitution, path + "/restitution", DiagnosticCodes.InvalidPhysics, 0, 1);
            ValidateRange(body.LinearDamping, path + "/linearDamping", DiagnosticCodes.InvalidPhysics, 0, 100);
            ValidateRange(body.AngularDamping, path + "/angularDamping", DiagnosticCodes.InvalidPhysics, 0, 100);
            if (body.CollisionLayer < 0 || body.CollisionLayer > 31)
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/collisionLayer", "Physics collisionLayer must be within 0..31.");
            }
            ValidatePhysicsBodyShape(body, path);
        }

        private void ValidatePhysicsBodyShape(PhysicsBodySettings body, string path)
        {
            if (body.Shape is not { } shape)
            {
                if (body.Params is { Count: > 0 } || body.Points is { Count: > 0 } || body.Vertices is { Count: > 0 } || body.Indices is { Count: > 0 })
                {
                    Error(DiagnosticCodes.InvalidPhysics, path + "/shape",
                        "Explicit shape payload (params/points/vertices/indices) requires physicsBody.shape.");
                }
                return;
            }
            if (!Enum.IsDefined(shape))
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/shape", $"Unknown physics body shape '{shape}'.");
                return;
            }

            switch (shape)
            {
                case PhysicsBodyShapeKind.Box:
                    ValidateShapeParams(body.Params, 3, path + "/params");
                    RejectShapePayload(body, shape, path);
                    break;
                case PhysicsBodyShapeKind.Sphere:
                    ValidateShapeParams(body.Params, 1, path + "/params");
                    RejectShapePayload(body, shape, path);
                    break;
                case PhysicsBodyShapeKind.Plane:
                    ValidateEmptyShapeParams(body.Params, shape, path + "/params");
                    RejectShapePayload(body, shape, path);
                    if (body.Motion != PhysicsMotionKind.Static)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/motion", "Plane physics shape must use static motion.");
                    }
                    if (body.Trigger)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/trigger", "Plane physics shape cannot be a trigger.");
                    }
                    break;
                case PhysicsBodyShapeKind.Convex:
                    ValidateEmptyShapeParams(body.Params, shape, path + "/params");
                    RejectShapePayload(body, shape, path);
                    ValidateFlatVec3(body.Points, path + "/points", "points", 4, 256);
                    break;
                case PhysicsBodyShapeKind.Trimesh:
                    ValidateEmptyShapeParams(body.Params, shape, path + "/params");
                    RejectShapePayload(body, shape, path);
                    ValidateFlatVec3(body.Vertices, path + "/vertices", "vertices", 3, null);
                    ValidateTrimeshIndices(body.Indices, body.Vertices, path + "/indices");
                    if (body.Motion != PhysicsMotionKind.Static)
                    {
                        Error(DiagnosticCodes.InvalidPhysics, path + "/motion", "Trimesh physics shape must use static motion.");
                    }
                    break;
            }
        }

        private void ValidateShapeParams(IReadOnlyList<double>? parameters, int count, string path)
        {
            if (parameters is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, $"Shape params must contain {count} component(s).");
                return;
            }
            if (parameters.Count != count)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, $"Expected {count} shape parameter(s); actual {parameters.Count}.");
            }
            for (var index = 0; index < parameters.Count; index++)
            {
                ValidateNumber(parameters[index], $"{path}/{index}", DiagnosticCodes.InvalidPhysics);
                if (IsValidNumber(parameters[index]) && parameters[index] <= 0)
                {
                    Error(DiagnosticCodes.InvalidPhysics, $"{path}/{index}", "Shape parameters must be positive.");
                }
            }
        }

        private void ValidateEmptyShapeParams(IReadOnlyList<double>? parameters, PhysicsBodyShapeKind shape, string path)
        {
            if (parameters is { Count: > 0 })
            {
                Error(DiagnosticCodes.InvalidPhysics, path, $"{shape} shape params must be empty; omit or use [].");
            }
        }

        private void RejectShapePayload(PhysicsBodySettings body, PhysicsBodyShapeKind shape, string path)
        {
            var allowedPoints = shape == PhysicsBodyShapeKind.Convex;
            var allowedVertices = shape == PhysicsBodyShapeKind.Trimesh;
            if (!allowedPoints && body.Points is { Count: > 0 })
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/points", $"Field 'points' is not valid for physics shape '{shape.ToString().ToLowerInvariant()}'.");
            }
            if (!allowedVertices && body.Vertices is { Count: > 0 })
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/vertices", $"Field 'vertices' is not valid for physics shape '{shape.ToString().ToLowerInvariant()}'.");
            }
            if (!allowedVertices && body.Indices is { Count: > 0 })
            {
                Error(DiagnosticCodes.InvalidPhysics, path + "/indices", $"Field 'indices' is not valid for physics shape '{shape.ToString().ToLowerInvariant()}'.");
            }
        }

        private void ValidateFlatVec3(IReadOnlyList<double>? values, string path, string field, int minPoints, int? maxPoints)
        {
            if (values is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, $"Shape requires '{field}' as flat xyz triples.");
                return;
            }
            if (values.Count % 3 != 0)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, $"Field '{field}' must contain a multiple of 3 coordinates.");
            }
            var pointCount = values.Count / 3;
            if (values.Count % 3 == 0 && (pointCount < minPoints || (maxPoints is { } maximum && pointCount > maximum)))
            {
                Error(DiagnosticCodes.InvalidPhysics, path,
                    maxPoints is { } limit
                        ? $"Field '{field}' must contain {minPoints}..{limit} points; actual {pointCount}."
                        : $"Field '{field}' must contain at least {minPoints} points; actual {pointCount}.");
            }
            for (var index = 0; index < values.Count; index++)
            {
                ValidateNumber(values[index], $"{path}/{index}", DiagnosticCodes.InvalidPhysics);
            }
        }

        private void ValidateTrimeshIndices(IReadOnlyList<int>? indices, IReadOnlyList<double>? vertices, string path)
        {
            if (indices is null)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, "Trimesh shape requires 'indices'.");
                return;
            }
            if (indices.Count == 0 || indices.Count % 3 != 0)
            {
                Error(DiagnosticCodes.InvalidPhysics, path, "Trimesh indices must contain a positive multiple of 3 entries.");
            }
            var vertexCount = vertices is not null && vertices.Count % 3 == 0 ? vertices.Count / 3 : (int?)null;
            for (var index = 0; index < indices.Count; index++)
            {
                if (indices[index] < 0)
                {
                    Error(DiagnosticCodes.InvalidPhysics, $"{path}/{index}", "Trimesh indices cannot be negative.");
                }
                else if (vertexCount is { } count && indices[index] >= count)
                {
                    Error(DiagnosticCodes.InvalidPhysics, $"{path}/{index}",
                        $"Trimesh index {indices[index]} is out of range for {count} vertices.");
                }
            }
            for (var start = 0; start + 2 < indices.Count; start += 3)
            {
                if (indices[start] == indices[start + 1] || indices[start] == indices[start + 2] || indices[start + 1] == indices[start + 2])
                {
                    Error(DiagnosticCodes.InvalidPhysics, $"{path}/{start}", "Trimesh triangle indices must reference distinct vertices.");
                }
            }
        }

        private void ValidatePost(PostSettings post, string path)
        {
            if (post.Bloom is { } bloom)
            {
                ValidateNonNegative(bloom.Threshold, path + "/bloom/threshold", DiagnosticCodes.InvalidEnvironment);
                ValidateNonNegative(bloom.Strength, path + "/bloom/strength", DiagnosticCodes.InvalidEnvironment);
                ValidateNonNegative(bloom.Radius, path + "/bloom/radius", DiagnosticCodes.InvalidEnvironment);
            }
            if (post.Ao is { } ao)
            {
                ValidateNumber(ao.Radius, path + "/ao/radius", DiagnosticCodes.InvalidEnvironment);
                if (IsValidNumber(ao.Radius) && ao.Radius <= 0)
                {
                    Error(DiagnosticCodes.InvalidEnvironment, path + "/ao/radius", "AO radius must be positive.");
                }
                ValidateNonNegative(ao.Intensity, path + "/ao/intensity", DiagnosticCodes.InvalidEnvironment);
            }
            if (post.Dof is { } dof)
            {
                ValidateNonNegative(dof.FocusDistance, path + "/dof/focusDistance", DiagnosticCodes.InvalidEnvironment);
                ValidateNumber(dof.Aperture, path + "/dof/aperture", DiagnosticCodes.InvalidEnvironment);
                if (IsValidNumber(dof.Aperture) && dof.Aperture <= 0)
                {
                    Error(DiagnosticCodes.InvalidEnvironment, path + "/dof/aperture", "DOF aperture must be positive.");
                }
                ValidateNumber(dof.FocalLength, path + "/dof/focalLength", DiagnosticCodes.InvalidEnvironment);
                if (IsValidNumber(dof.FocalLength) && dof.FocalLength <= 0)
                {
                    Error(DiagnosticCodes.InvalidEnvironment, path + "/dof/focalLength", "DOF focalLength must be positive.");
                }
            }
            ValidateRange(post.Vignette, path + "/vignette", DiagnosticCodes.InvalidEnvironment, 0, 1);
            ValidateRange(post.Grain, path + "/grain", DiagnosticCodes.InvalidEnvironment, 0, 1);
        }

        private void ValidateNonNegative(double value, string path, string code)
        {
            ValidateNumber(value, path, code);
            if (IsValidNumber(value) && value < 0)
            {
                Error(code, path, "Value cannot be negative.");
            }
        }

        private void ValidateMetadata(SceneNode node, string path)
        {
            var tags = new HashSet<string>(StringComparer.Ordinal);
            for (var index = 0; index < node.Tags.Count; index++)
            {
                var tag = node.Tags[index];
                if (string.IsNullOrWhiteSpace(tag) || tag.Length > 64)
                {
                    Error(DiagnosticCodes.InvalidMetadata, $"{path}/tags/{index}", "Tags must be non-empty and at most 64 characters.");
                }
                else if (!tags.Add(tag))
                {
                    Error(DiagnosticCodes.InvalidMetadata, $"{path}/tags/{index}", $"Duplicate tag '{tag}'.");
                }
            }

            var anchorNames = new HashSet<string>(StringComparer.Ordinal);
            for (var index = 0; index < node.Anchors.Count; index++)
            {
                var anchor = node.Anchors[index];
                var anchorPath = $"{path}/anchors/{index}";
                ValidateId(anchor.Name, anchorPath + "/name");
                if (!anchorNames.Add(anchor.Name))
                {
                    Error(DiagnosticCodes.InvalidMetadata, anchorPath + "/name", $"Duplicate anchor '{anchor.Name}'.");
                }
                ValidateVector(anchor.Translation, 3, anchorPath + "/translation", DiagnosticCodes.InvalidTransform);
                ValidateVector(anchor.Rotation, 4, anchorPath + "/rotation", DiagnosticCodes.InvalidTransform);
                if (anchor.Rotation.Count == 4 && anchor.Rotation.All(IsValidNumber))
                {
                    var norm = Math.Sqrt(anchor.Rotation.Sum(static value => value * value));
                    if (Math.Abs(norm - 1) > 0.0001)
                    {
                        Error(DiagnosticCodes.InvalidQuaternion, anchorPath + "/rotation", "Anchor rotation must be normalized.");
                    }
                }
            }

            var slotNames = new HashSet<string>(StringComparer.Ordinal);
            for (var index = 0; index < node.Slots.Count; index++)
            {
                var slot = node.Slots[index];
                if (!slotNames.Add(slot.Name))
                {
                    Error(DiagnosticCodes.InvalidMetadata, $"{path}/slots/{index}/name", $"Duplicate slot '{slot.Name}'.");
                }
            }
        }

        private void ValidateSlots(SceneNode node, int index)
        {
            for (var slotIndex = 0; slotIndex < node.Slots.Count; slotIndex++)
            {
                var slot = node.Slots[slotIndex];
                var path = $"/nodes/{index}/slots/{slotIndex}";
                ValidateId(slot.Name, path + "/name");
                if (!_nodeIds.Contains(slot.TargetNodeId))
                {
                    Error(DiagnosticCodes.MissingReference, path + "/targetNodeId",
                        $"Slot target '{slot.TargetNodeId}' was not found.");
                }
                if (slot.TargetNodeId == node.Id)
                {
                    Error(DiagnosticCodes.InvalidMetadata, path + "/targetNodeId", "A slot cannot reference its own node.");
                }
            }
        }

        private void ValidateId(string value, string path)
        {
            var valid = !string.IsNullOrEmpty(value) && value.Length <= 64
                && value[0] is >= 'a' and <= 'z'
                && value[^1] != '-'
                && !value.Contains("--", StringComparison.Ordinal)
                && value.All(static character => character is >= 'a' and <= 'z' or >= '0' and <= '9' or '-');
            if (!valid)
            {
                Error(DiagnosticCodes.InvalidId, path,
                    $"'{value}' is not a valid lowercase stable ID.");
            }
        }

        private void ValidateDisplayName(string value, string path)
        {
            if (string.IsNullOrWhiteSpace(value) || value.Length > 128)
            {
                Error(DiagnosticCodes.RequiredValue, path, "Display name must be non-empty and at most 128 characters.");
            }
        }

        private void ValidateZfar(double? zfar, double znear, string path)
        {
            if (zfar is not { } value)
            {
                return;
            }
            ValidateNumber(value, path + "/zfar", DiagnosticCodes.InvalidCamera);
            if (IsValidNumber(value) && IsValidNumber(znear) && value <= znear)
            {
                Error(DiagnosticCodes.InvalidCamera, path + "/zfar", "Camera zfar must be greater than znear.");
            }
        }

        private void ValidatePositive(double? value, string path, bool optional)
        {
            if (value is null && optional)
            {
                return;
            }
            if (value is null)
            {
                Error(DiagnosticCodes.RequiredValue, path, "A numeric value is required.");
                return;
            }
            ValidateNumber(value.Value, path, DiagnosticCodes.InvalidCamera);
            if (IsValidNumber(value.Value) && value <= 0)
            {
                Error(DiagnosticCodes.InvalidCamera, path, "Camera magnitude must be positive.");
            }
        }

        private void ValidateVector(IReadOnlyList<double> values, int count, string path, string code,
            double? minimum = null, double? maximum = null, bool requireNonZero = false)
        {
            if (values.Count != count)
            {
                Error(code, path, $"Expected {count} numeric components; actual {values.Count}.");
                return;
            }
            var nonZero = false;
            for (var index = 0; index < values.Count; index++)
            {
                ValidateNumber(values[index], $"{path}/{index}", code);
                if (IsValidNumber(values[index]) && Math.Abs(values[index]) > 1e-9) nonZero = true;
                if (IsValidNumber(values[index])
                    && ((minimum is not null && values[index] < minimum)
                        || (maximum is not null && values[index] > maximum)))
                {
                    Error(code, $"{path}/{index}", $"Value must be between {minimum} and {maximum}.");
                }
            }
            if (requireNonZero && !nonZero)
            {
                Error(code, path, "Vector must not be zero.");
            }
        }

        private void ValidateRange(double value, string path, string code, double minimum, double maximum)
        {
            ValidateNumber(value, path, code);
            if (IsValidNumber(value) && (value < minimum || value > maximum))
            {
                Error(code, path, $"Value must be between {minimum} and {maximum}.");
            }
        }

        private void ValidateNumber(double value, string path, string code)
        {
            if (!IsValidNumber(value))
            {
                Error(code, path, "Value must be finite and within the float range.");
            }
        }

        private static bool IsValidNumber(double value)
        {
            return double.IsFinite(value) && Math.Abs(value) <= float.MaxValue;
        }

        private void RequireNull(object? value, string path, string message)
        {
            if (value is not null)
            {
                Error(DiagnosticCodes.InvalidPayload, path, message);
            }
        }

        private void Error(string code, string path, string message)
        {
            Diagnostics.Add(new SceneDiagnostic(code, DiagnosticSeverity.Error, message, path));
        }
    }
}