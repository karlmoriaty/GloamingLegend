using System.Text.Json;
using System.Text.Json.Serialization;

namespace GloamingLegend.SceneModel;

public sealed class LowercaseEnumConverter<TEnum> : JsonConverter<TEnum>
    where TEnum : struct, Enum
{
    public override TEnum Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        if (reader.TokenType != JsonTokenType.String)
        {
            throw new JsonException($"Expected a string for {typeof(TEnum).Name}.");
        }

        var text = reader.GetString();
        foreach (var name in Enum.GetNames<TEnum>())
        {
            if (string.Equals(text, name.ToLowerInvariant(), StringComparison.Ordinal))
            {
                return Enum.Parse<TEnum>(name, ignoreCase: false);
            }
        }

        throw new JsonException($"Unknown {typeof(TEnum).Name} value '{text}'.");
    }

    public override void Write(Utf8JsonWriter writer, TEnum value, JsonSerializerOptions options)
    {
        writer.WriteStringValue(value.ToString().ToLowerInvariant());
    }
}