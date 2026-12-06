using System.Text;
using System.Text.Json.Nodes;
using Xunit;

namespace GloamingLegend.Gltf.Tests;

internal static class GlbContainer
{
    public static (JsonNode Json, byte[] Bin) Parse(byte[] bytes)
    {
        Assert.Equal(0x46546C67, BitConverter.ToInt32(bytes, 0));
        Assert.Equal(2, BitConverter.ToInt32(bytes, 4));
        Assert.Equal(bytes.Length, BitConverter.ToInt32(bytes, 8));

        var jsonLength = BitConverter.ToInt32(bytes, 12);
        Assert.Equal(0x4E4F534A, BitConverter.ToInt32(bytes, 16));
        var jsonText = Encoding.UTF8.GetString(bytes, 20, jsonLength);

        var binHeader = 20 + jsonLength;
        var binLength = BitConverter.ToInt32(bytes, binHeader);
        Assert.Equal(0x004E4942, BitConverter.ToInt32(bytes, binHeader + 4));
        var bin = bytes[(binHeader + 8)..(binHeader + 8 + binLength)];
        Assert.Equal(binLength, bin.Length);

        return (JsonNode.Parse(jsonText)!, bin);
    }

    public static JsonNode NodeById(JsonNode json, string id)
    {
        return json["nodes"]!.AsArray().Single(node =>
            node!["extras"]?["gloamingLegend"]?["id"]?.GetValue<string>() == id)!;
    }

    public static JsonArray Accessors(JsonNode json) => json["accessors"]!.AsArray();

    public static JsonNode AccessorForAttribute(JsonNode json, string nodeId, string attribute)
    {
        var node = NodeById(json, nodeId);
        var mesh = json["meshes"]!.AsArray()[node["mesh"]!.GetValue<int>()]!;
        var primitive = mesh["primitives"]!.AsArray()[0]!;
        var accessorIndex = primitive["attributes"]![attribute]!.GetValue<int>();
        return Accessors(json)[accessorIndex]!;
    }

    public static void AssertClose(double expected, JsonNode? actual, double tolerance = 1e-5)
    {
        Assert.NotNull(actual);
        Assert.True(Math.Abs(expected - actual!.GetValue<double>()) <= tolerance,
            $"Expected {expected} but found {actual.GetValue<double>()}.");
    }
}