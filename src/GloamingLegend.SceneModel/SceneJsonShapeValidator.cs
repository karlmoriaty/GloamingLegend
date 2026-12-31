using System.Text.Json;

namespace GloamingLegend.SceneModel;

internal static class SceneJsonShapeValidator
{
    internal static void Validate(JsonElement root)
    {
        var diagnostics = new List<SceneDiagnostic>();
        if (root.ValueKind != JsonValueKind.Object)
        {
            return;
        }

        if (root.TryGetProperty("nodes", out var nodes) && nodes.ValueKind == JsonValueKind.Array)
        {
            var index = 0;
            foreach (var node in nodes.EnumerateArray())
            {
                ValidateNode(node, index, diagnostics);
                index++;
            }
        }

        if (root.TryGetProperty("materials", out var materials) && materials.ValueKind == JsonValueKind.Array)
        {
            var index = 0;
            foreach (var material in materials.EnumerateArray())
            {
                var path = $"/materials/{index}";
                RejectNull(material, "alphaCutoff", path, diagnostics);
                RejectNull(material, "emissiveStrength", path, diagnostics);
                RejectNull(material, "clearcoat", path, diagnostics);
                RejectNull(material, "clearcoatRoughness", path, diagnostics);
                RejectNull(material, "textures", path, diagnostics);
                if (material.ValueKind == JsonValueKind.Object
                    && material.TryGetProperty("textures", out var textures)
                    && textures.ValueKind == JsonValueKind.Object)
                {
                    foreach (var slot in new[] { "baseColor", "normal", "metallicRoughness", "occlusion", "emissive" })
                    {
                        RejectNull(textures, slot, path + "/textures", diagnostics);
                        if (textures.TryGetProperty(slot, out var reference) && reference.ValueKind == JsonValueKind.Object)
                        {
                            RejectNull(reference, "assetId", $"{path}/textures/{slot}", diagnostics);
                            RejectNull(reference, "uvSet", $"{path}/textures/{slot}", diagnostics);
                        }
                    }
                }
                index++;
            }
        }

        if (root.TryGetProperty("environment", out var environment))
        {
            RejectNull(environment, "backgroundColor", "/environment", diagnostics);
            RejectNull(environment, "ambientColor", "/environment", diagnostics);
            RejectNull(environment, "ambientIntensity", "/environment", diagnostics);
            RejectNull(environment, "hdri", "/environment", diagnostics);
            RejectNull(environment, "environmentIntensity", "/environment", diagnostics);
            RejectNull(environment, "rotationY", "/environment", diagnostics);
            RejectNull(environment, "post", "/environment", diagnostics);
            if (environment.ValueKind == JsonValueKind.Object
                && environment.TryGetProperty("post", out var post)
                && post.ValueKind == JsonValueKind.Object)
            {
                foreach (var field in new[] { "smaa", "vignette", "grain" })
                {
                    RejectNull(post, field, "/environment/post", diagnostics);
                }
                ValidatePostBlock(post, "bloom", "/environment/post", ["threshold", "strength", "radius"], diagnostics);
                ValidatePostBlock(post, "ao", "/environment/post", ["enabled", "radius", "intensity"], diagnostics);
                ValidatePostBlock(post, "dof", "/environment/post", ["enabled", "focusDistance", "aperture", "focalLength"], diagnostics);
            }
        }

        if (root.TryGetProperty("assets", out var assets))
        {
            if (assets.ValueKind == JsonValueKind.Null)
            {
                Error("/assets", "Field 'assets' cannot be null; omit it to use the default.", diagnostics);
            }
            if (assets.ValueKind == JsonValueKind.Array)
            {
                var assetIndex = 0;
                foreach (var asset in assets.EnumerateArray())
                {
                    var path = $"/assets/{assetIndex}";
                    if (asset.ValueKind == JsonValueKind.Null)
                    {
                        Error(path, "Asset entry cannot be null.", diagnostics);
                    }
                    else
                    {
                        RejectNull(asset, "id", path, diagnostics);
                        RejectNull(asset, "kind", path, diagnostics);
                        RejectNull(asset, "uri", path, diagnostics);
                        RejectNull(asset, "format", path, diagnostics);
                        RejectNull(asset, "gaussianCount", path, diagnostics);
                        RejectNull(asset, "shDegree", path, diagnostics);
                        RejectNull(asset, "runtimeBytes", path, diagnostics);
                    }
                    assetIndex++;
                }
            }
        }

        if (root.TryGetProperty("physics", out var physics))
        {
            if (physics.ValueKind == JsonValueKind.Null)
            {
                Error("/physics", "Field 'physics' cannot be null; omit it to disable physics settings.", diagnostics);
            }
            RejectNull(physics, "gravity", "/physics", diagnostics);
            RejectNull(physics, "fixedDeltaSeconds", "/physics", diagnostics);
            RejectNull(physics, "joints", "/physics", diagnostics);
            RejectNull(physics, "collisionMatrix", "/physics", diagnostics);
            RejectNull(physics, "solver", "/physics", diagnostics);
            if (physics.ValueKind == JsonValueKind.Object && physics.TryGetProperty("solver", out var solver) && solver.ValueKind == JsonValueKind.Object)
            {
                foreach (var field in new[] { "velocitySteps", "positionSteps", "baumgarte", "speculativeContactDistance", "penetrationSlop", "minVelocityForRestitution", "timeBeforeSleep", "pointVelocitySleepThreshold" })
                {
                    RejectNull(solver, field, "/physics/solver", diagnostics);
                }
            }
            if (physics.ValueKind == JsonValueKind.Object && physics.TryGetProperty("collisionMatrix", out var collisionMatrix) && collisionMatrix.ValueKind == JsonValueKind.Array)
            {
                var matrixIndex = 0;
                foreach (var mask in collisionMatrix.EnumerateArray())
                {
                    if (mask.ValueKind == JsonValueKind.Null)
                    {
                        Error($"/physics/collisionMatrix/{matrixIndex}", "Field 'collisionMatrix' entries cannot be null.", diagnostics);
                    }
                    matrixIndex++;
                }
            }
            if (physics.ValueKind == JsonValueKind.Object && physics.TryGetProperty("joints", out var joints) && joints.ValueKind == JsonValueKind.Array)
            {
                var jointIndex = 0;
                foreach (var joint in joints.EnumerateArray())
                {
                    var path = $"/physics/joints/{jointIndex}";
                    RejectNull(joint, "id", path, diagnostics);
                    RejectNull(joint, "kind", path, diagnostics);
                    RejectNull(joint, "bodyA", path, diagnostics);
                    RejectNull(joint, "bodyB", path, diagnostics);
                    RejectNull(joint, "pointA", path, diagnostics);
                    RejectNull(joint, "pointB", path, diagnostics);
                    RejectNull(joint, "axis", path, diagnostics);
                    RejectNull(joint, "min", path, diagnostics);
                    RejectNull(joint, "max", path, diagnostics);
                    RejectNull(joint, "springFrequency", path, diagnostics);
                    RejectNull(joint, "springDamping", path, diagnostics);
                    RejectNull(joint, "axisX", path, diagnostics);
                    RejectNull(joint, "axisY", path, diagnostics);
                    RejectNull(joint, "axisX2", path, diagnostics);
                    RejectNull(joint, "axisY2", path, diagnostics);
                    RejectNull(joint, "linearLimits", path, diagnostics);
                    RejectNull(joint, "angularLimits", path, diagnostics);
                    if (joint.ValueKind == JsonValueKind.Object)
                    {
                        foreach (var limitsName in new[] { "linearLimits", "angularLimits" })
                        {
                            if (joint.TryGetProperty(limitsName, out var limitArray) && limitArray.ValueKind == JsonValueKind.Array)
                            {
                                var limitIndex = 0;
                                foreach (var limit in limitArray.EnumerateArray())
                                {
                                    var limitPath = $"{path}/{limitsName}/{limitIndex}";
                                    RejectNull(limit, "mode", limitPath, diagnostics);
                                    RejectNull(limit, "min", limitPath, diagnostics);
                                    RejectNull(limit, "max", limitPath, diagnostics);
                                    limitIndex++;
                                }
                            }
                        }
                    }
                    jointIndex++;
                }
            }
        }

        if (diagnostics.Count > 0)
        {
            throw new SceneValidationException(diagnostics);
        }
    }

    private static void ValidatePostBlock(JsonElement post, string name, string path, string[] fields,
        List<SceneDiagnostic> diagnostics)
    {
        RejectNull(post, name, path, diagnostics);
        if (!post.TryGetProperty(name, out var block) || block.ValueKind != JsonValueKind.Object)
        {
            return;
        }
        foreach (var field in fields)
        {
            RejectNull(block, field, $"{path}/{name}", diagnostics);
        }
    }

    private static void ValidateNode(JsonElement node, int index, List<SceneDiagnostic> diagnostics)
    {
        if (node.ValueKind != JsonValueKind.Object)
        {
            return;
        }
        var path = $"/nodes/{index}";
        var kind = ReadKind(node);
        if (kind != "mesh")
        {
            RejectFields(node, path, diagnostics, "geometry", "materialId");
        }
        if (kind != "light")
        {
            RejectFields(node, path, diagnostics, "light");
        }
        if (kind != "camera")
        {
            RejectFields(node, path, diagnostics, "camera");
        }
        if (kind != "mesh")
        {
            RejectFields(node, path, diagnostics, "physicsBody");
        }
        if (node.TryGetProperty("physicsBody", out var physicsBody))
        {
            if (physicsBody.ValueKind == JsonValueKind.Null)
            {
                Error(path + "/physicsBody", "Field 'physicsBody' cannot be null; omit it to disable physics for this node.", diagnostics);
            }
            RejectNull(physicsBody, "motion", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "shape", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "params", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "points", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "vertices", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "indices", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "friction", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "restitution", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "linearDamping", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "angularDamping", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "collisionLayer", path + "/physicsBody", diagnostics);
            RejectNull(physicsBody, "trigger", path + "/physicsBody", diagnostics);
        }

        if (node.TryGetProperty("transform", out var transform))
        {
            RejectNull(transform, "translation", path + "/transform", diagnostics);
            RejectNull(transform, "rotation", path + "/transform", diagnostics);
            RejectNull(transform, "scale", path + "/transform", diagnostics);
        }
        if (node.TryGetProperty("geometry", out var geometry) && geometry.ValueKind == JsonValueKind.Object)
        {
            ValidateGeometry(geometry, path + "/geometry", diagnostics);
        }
        if (node.TryGetProperty("light", out var light) && light.ValueKind == JsonValueKind.Object)
        {
            ValidateLight(light, path + "/light", diagnostics);
        }
        if (node.TryGetProperty("camera", out var camera) && camera.ValueKind == JsonValueKind.Object)
        {
            ValidateCamera(camera, path + "/camera", diagnostics);
        }
        if (node.TryGetProperty("anchors", out var anchors) && anchors.ValueKind == JsonValueKind.Array)
        {
            var anchorIndex = 0;
            foreach (var anchor in anchors.EnumerateArray())
            {
                RejectNull(anchor, "translation", $"{path}/anchors/{anchorIndex}", diagnostics);
                RejectNull(anchor, "rotation", $"{path}/anchors/{anchorIndex}", diagnostics);
                anchorIndex++;
            }
        }
    }

    private static void ValidateGeometry(JsonElement geometry, string path, List<SceneDiagnostic> diagnostics)
    {
        switch (ReadKind(geometry))
        {
            case "box":
            case "plane":
                RejectNull(geometry, "size", path, diagnostics);
                RejectFields(geometry, path, diagnostics, "radius", "segments", "uri", "node");
                break;
            case "sphere":
                RejectNull(geometry, "radius", path, diagnostics);
                RejectNull(geometry, "segments", path, diagnostics);
                RejectFields(geometry, path, diagnostics, "size", "uri", "node");
                break;
            case "external":
                RejectNull(geometry, "uri", path, diagnostics);
                RejectFields(geometry, path, diagnostics, "size", "radius", "segments");
                break;
        }
    }

    private static void ValidateLight(JsonElement light, string path, List<SceneDiagnostic> diagnostics)
    {
        RejectNull(light, "color", path, diagnostics);
        RejectNull(light, "intensity", path, diagnostics);
        RejectNull(light, "innerConeAngle", path, diagnostics);
        RejectNull(light, "outerConeAngle", path, diagnostics);
        switch (ReadKind(light))
        {
            case "directional":
                RejectFields(light, path, diagnostics, "range", "innerConeAngle", "outerConeAngle");
                break;
            case "point":
                RejectFields(light, path, diagnostics, "innerConeAngle", "outerConeAngle");
                break;
        }
    }

    private static void ValidateCamera(JsonElement camera, string path, List<SceneDiagnostic> diagnostics)
    {
        if (ReadKind(camera) == "perspective")
        {
            RejectNull(camera, "yfov", path, diagnostics);
            RejectNull(camera, "znear", path, diagnostics);
            RejectFields(camera, path, diagnostics, "xmag", "ymag");
        }
        else
        {
            RejectNull(camera, "xmag", path, diagnostics);
            RejectNull(camera, "ymag", path, diagnostics);
            RejectNull(camera, "znear", path, diagnostics);
            RejectNull(camera, "zfar", path, diagnostics);
            RejectFields(camera, path, diagnostics, "aspectRatio", "yfov");
        }
    }

    private static string? ReadKind(JsonElement element)
    {
        return element.ValueKind == JsonValueKind.Object
            && element.TryGetProperty("kind", out var kind)
            && kind.ValueKind == JsonValueKind.String
            ? kind.GetString()
            : null;
    }

    private static void RejectFields(JsonElement element, string path, List<SceneDiagnostic> diagnostics,
        params string[] fields)
    {
        if (element.ValueKind != JsonValueKind.Object)
        {
            return;
        }
        foreach (var field in fields)
        {
            if (element.TryGetProperty(field, out _))
            {
                Error(path + "/" + field, $"Field '{field}' is forbidden for this discriminated kind.", diagnostics);
            }
        }
    }

    private static void RejectNull(JsonElement element, string field, string path,
        List<SceneDiagnostic> diagnostics)
    {
        if (element.ValueKind == JsonValueKind.Object
            && element.TryGetProperty(field, out var value)
            && value.ValueKind == JsonValueKind.Null)
        {
            Error(path + "/" + field, $"Field '{field}' cannot be null; omit it to use the default.", diagnostics);
        }
    }

    private static void Error(string path, string message, List<SceneDiagnostic> diagnostics)
    {
        diagnostics.Add(new SceneDiagnostic(
            DiagnosticCodes.JsonStructure,
            DiagnosticSeverity.Error,
            message,
            path));
    }
}