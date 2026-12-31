using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using GloamingLegend.SceneModel;
using Xunit;

namespace GloamingLegend.SceneModel.Tests;

/// <summary>
/// Guards against drift between the C# POCO contract and schemas/scene.schema.json.
/// Semantic rules (references, ordering, normalization) intentionally stay in SceneValidator.
/// </summary>
public sealed class SchemaContractTests
{
    private static readonly JsonNode Schema = JsonNode.Parse(File.ReadAllText("scene.schema.json"))!;

    private static JsonNode Definition(string name) => Schema["$defs"]![name]!;

    private static HashSet<string> PocoProperties<T>()
    {
        return typeof(T)
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Select(property => JsonNamingPolicy.CamelCase.ConvertName(property.Name))
            .ToHashSet(StringComparer.Ordinal);
    }

    private static HashSet<string> SchemaProperties(JsonNode node)
    {
        return node["properties"]!.AsObject().Select(property => property.Key).ToHashSet(StringComparer.Ordinal);
    }

    private static HashSet<string> RequiredProperties<T>()
    {
        return typeof(T)
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Where(property => property.CustomAttributes.Any(attribute =>
                attribute.AttributeType.FullName == "System.Runtime.CompilerServices.RequiredMemberAttribute"))
            .Select(property => JsonNamingPolicy.CamelCase.ConvertName(property.Name))
            .ToHashSet(StringComparer.Ordinal);
    }

    private static HashSet<string> SchemaRequired(JsonNode node)
    {
        return node["required"]?.AsArray().Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal)
            ?? new HashSet<string>(StringComparer.Ordinal);
    }

    private static HashSet<string> EnumNames<T>() where T : struct, Enum
    {
        return Enum.GetNames<T>().Select(name => name.ToLowerInvariant()).ToHashSet(StringComparer.Ordinal);
    }

    [Theory]
    [InlineData(typeof(SceneDocument), null)]
    [InlineData(typeof(SceneNode), "sceneNode")]
    [InlineData(typeof(Transform), "transform")]
    [InlineData(typeof(Material), "material")]
    [InlineData(typeof(LightSettings), "light")]
    [InlineData(typeof(EnvironmentSettings), "environment")]
    [InlineData(typeof(SceneAsset), "asset")]
    [InlineData(typeof(Anchor), "anchor")]
    [InlineData(typeof(SlotReference), "slotReference")]
    [InlineData(typeof(PhysicsBodySettings), "physicsBody")]
    public void PocoPropertiesMatchSchemaProperties(Type type, string? definitionName)
    {
        var schemaNode = definitionName is null ? Schema : Definition(definitionName);
        var poco = type
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Select(property => JsonNamingPolicy.CamelCase.ConvertName(property.Name))
            .ToHashSet(StringComparer.Ordinal);
        Assert.Equal(poco, SchemaProperties(schemaNode));
    }

    [Theory]
    [InlineData(typeof(SceneDocument), null)]
    [InlineData(typeof(SceneNode), "sceneNode")]
    [InlineData(typeof(Material), "material")]
    [InlineData(typeof(SceneAsset), "asset")]
    [InlineData(typeof(Anchor), "anchor")]
    [InlineData(typeof(SlotReference), "slotReference")]
    [InlineData(typeof(LightSettings), "light")]
    [InlineData(typeof(Transform), "transform")]
    [InlineData(typeof(EnvironmentSettings), "environment")]
    [InlineData(typeof(PhysicsBodySettings), "physicsBody")]
    public void RequiredMembersMatchSchemaRequired(Type type, string? definitionName)
    {
        var schemaNode = definitionName is null ? Schema : Definition(definitionName);
        var required = type
            .GetProperties(BindingFlags.Public | BindingFlags.Instance)
            .Where(property => property.CustomAttributes.Any(attribute =>
                attribute.AttributeType.FullName == "System.Runtime.CompilerServices.RequiredMemberAttribute"))
            .Select(property => JsonNamingPolicy.CamelCase.ConvertName(property.Name))
            .ToHashSet(StringComparer.Ordinal);
        Assert.Equal(required, SchemaRequired(schemaNode));
    }

    [Fact]
    public void GeometryBranchesCoverPocoProperties()
    {
        var branches = Definition("geometry")["oneOf"]!.AsArray();
        var union = branches.SelectMany(branch => SchemaProperties(branch!)).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(PocoProperties<GeometryRef>(), union);

        var kinds = branches
            .Select(branch => branch!["properties"]!["kind"]!["const"]!.GetValue<string>())
            .ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<GeometryKind>(), kinds);

        foreach (var branch in branches)
        {
            Assert.Contains("kind", SchemaRequired(branch!));
        }
    }

    [Fact]
    public void ExternalGeometryBranchRequiresUri()
    {
        var branch = Definition("geometry")["oneOf"]!.AsArray()
            .Single(item => item!["properties"]!["kind"]!["const"]!.GetValue<string>() == "external");
        Assert.Equal(["kind", "uri"], SchemaRequired(branch!).Order(StringComparer.Ordinal));
    }

    [Fact]
    public void CameraBranchesCoverPocoProperties()
    {
        var branches = Definition("camera")["oneOf"]!.AsArray();
        var union = branches.SelectMany(branch => SchemaProperties(branch!)).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(PocoProperties<CameraSettings>(), union);

        var kinds = branches
            .Select(branch => branch!["properties"]!["kind"]!["const"]!.GetValue<string>())
            .ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<CameraKind>(), kinds);
    }

    [Fact]
    public void NodeKindEnumMatchesSchema()
    {
        var values = Definition("sceneNode")["properties"]!["kind"]!["enum"]!.AsArray()
            .Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<NodeKind>(), values);
    }

    [Fact]
    public void AlphaModeEnumMatchesSchema()
    {
        var values = Definition("material")["properties"]!["alphaMode"]!["enum"]!.AsArray()
            .Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<AlphaMode>(), values);
    }

    [Fact]
    public void LightKindEnumMatchesSchema()
    {
        var values = Definition("light")["properties"]!["kind"]!["enum"]!.AsArray()
            .Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<LightKind>(), values);
    }

    [Fact]
    public void AssetEnumsMatchSchema()
    {
        var asset = Definition("asset");
        var kinds = asset["properties"]!["kind"]!["enum"]!.AsArray()
            .Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<AssetKind>(), kinds);
        var formats = asset["properties"]!["format"]!["enum"]!.AsArray()
            .Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<SplatFormat>(), formats);
        Assert.Equal(["format", "id", "kind", "uri"], SchemaRequired(asset).Order(StringComparer.Ordinal));
    }

    [Fact]
    public void PhysicsBodyShapeEnumMatchesSchema()
    {
        var values = Definition("physicsBody")["properties"]!["shape"]!["enum"]!.AsArray()
            .Select(item => item!.GetValue<string>()).ToHashSet(StringComparer.Ordinal);
        Assert.Equal(EnumNames<PhysicsBodyShapeKind>(), values);
    }

    [Fact]
    public void SchemaVersionMatchesCurrentVersion()
    {
        Assert.Equal(SceneSchema.CurrentVersion, Schema["properties"]!["schemaVersion"]!["const"]!.GetValue<int>());
    }

    [Fact]
    public void StableIdConstraintsMatchContract()
    {
        Assert.Equal(64, Definition("id")["maxLength"]!.GetValue<int>());
        Assert.Equal(128, Definition("displayName")["maxLength"]!.GetValue<int>());
        var tagItems = Definition("sceneNode")["properties"]!["tags"]!["items"]!;
        Assert.Equal(64, tagItems["maxLength"]!.GetValue<int>());
        Assert.True(Definition("sceneNode")["properties"]!["tags"]!["uniqueItems"]!.GetValue<bool>());
    }

    [Fact]
    public void SchemaUses2020TwelveDialect()
    {
        Assert.Equal("https://json-schema.org/draft/2020-12/schema", Schema["$schema"]!.GetValue<string>());
        Assert.False(Schema["additionalProperties"]!.GetValue<bool>());
    }
}