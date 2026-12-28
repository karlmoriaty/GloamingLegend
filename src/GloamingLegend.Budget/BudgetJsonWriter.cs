using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace GloamingLegend.Budget;

public static class BudgetJsonWriter
{
    public static string Write(BudgetReport report)
    {
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream, new JsonWriterOptions
        {
            Indented = true,
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
            NewLine = "\n",
        }))
        {
            writer.WriteStartObject();
            writer.WriteNumber("schemaVersion", report.SchemaVersion);
            writer.WriteString("profile", report.Profile);
            writer.WriteString("scene", report.Scene);
            writer.WriteString("input", report.Input);
            writer.WriteNumber("bytes", report.Bytes);
            writer.WritePropertyName("counts");
            writer.WriteStartObject();
            writer.WriteNumber("nodes", report.Nodes);
            writer.WriteNumber("meshes", report.Meshes);
            writer.WriteNumber("materials", report.Materials);
            writer.WriteNumber("textures", report.Textures);
            writer.WriteNumber("drawCalls", report.DrawCalls);
            writer.WriteNumber("triangles", report.Triangles);
            writer.WriteEndObject();
            writer.WritePropertyName("textureMemory");
            writer.WriteStartObject();
            writer.WriteString("status", report.TextureMemoryStatus);
            writer.WriteNumber("estimatedBytes", Normalize(report.EstimatedTextureBytes));
            writer.WriteNumber("estimatedMib", Normalize(report.EstimatedTextureBytes / 1024 / 1024));
            writer.WriteEndObject();
            writer.WritePropertyName("firstFrame");
            writer.WriteStartObject();
            writer.WriteString("status", report.MeasuredFirstFrameMs is null ? "uncalibrated" : "measured");
            writer.WriteNumber("estimateMs", Normalize(report.FirstFrameEstimateMs));
            if (report.MeasuredFirstFrameMs is { } measured) writer.WriteNumber("measuredMs", Normalize(measured));
            else writer.WriteNull("measuredMs");
            writer.WriteNumber("targetMs", Normalize(report.FirstFrameTargetMs));
            writer.WriteEndObject();
            writer.WritePropertyName("budgets");
            writer.WriteStartObject();
            WriteCheck(writer, "drawCalls", report.Checks[0]);
            WriteCheck(writer, "triangles", report.Checks[1]);
            WriteCheck(writer, "textureMemory", report.Checks[2]);
            writer.WritePropertyName("firstFrame");
            writer.WriteStartObject();
            writer.WriteString("status", report.Checks[3].Status);
            if (report.Checks[3].Status != "waiting-for-measurement")
            {
                writer.WriteNumber("actualMs", Normalize(report.Checks[3].Actual));
                writer.WriteNumber("maxMs", Normalize(report.Checks[3].Max));
            }
            writer.WriteEndObject();
            writer.WriteEndObject();
            if (report.Splat is { } splat)
            {
                writer.WritePropertyName("splat");
                writer.WriteStartObject();
                writer.WriteString("profile", splat.Profile);
                writer.WriteString("status", splat.Status);
                writer.WriteNumber("gaussianCount", splat.GaussianCount);
                writer.WriteNumber("runtimeBytes", Normalize(splat.RuntimeBytes));
                writer.WriteNumber("runtimeMib", Normalize(Math.Round(splat.RuntimeBytes / 1024 / 1024, 3, MidpointRounding.AwayFromZero)));
                writer.WritePropertyName("checks");
                writer.WriteStartArray();
                foreach (var check in splat.Checks)
                {
                    writer.WriteStartObject();
                    writer.WriteString("metric", check.Metric);
                    writer.WriteNumber("actual", Normalize(check.Actual));
                    writer.WriteNumber("max", Normalize(check.Max));
                    writer.WriteString("status", check.Status);
                    writer.WriteEndObject();
                }
                writer.WriteEndArray();
                writer.WriteEndObject();
            }
            writer.WritePropertyName("warnings");
            writer.WriteStartArray();
            foreach (var warning in report.Warnings)
            {
                writer.WriteStartObject();
                writer.WriteString("code", warning.Code);
                writer.WriteString("message", warning.Message);
                writer.WriteEndObject();
            }
            writer.WriteEndArray();
            writer.WritePropertyName("measuredComparison");
            if (report.MeasuredComparison.Count == 0)
            {
                writer.WriteNullValue();
            }
            else
            {
                writer.WriteStartObject();
                foreach (var comparison in report.MeasuredComparison)
                {
                    writer.WritePropertyName(comparison.Metric);
                    writer.WriteStartObject();
                    writer.WriteNumber("estimated", Normalize(comparison.Estimated));
                    writer.WriteNumber("measured", Normalize(comparison.Measured));
                    writer.WriteNumber("deviationPercent", Normalize(comparison.DeviationPercent));
                    writer.WriteString("status", comparison.Status);
                    writer.WriteEndObject();
                }
                writer.WriteEndObject();
            }
            writer.WriteEndObject();
        }
        return Encoding.UTF8.GetString(stream.ToArray()) + "\n";
    }

    private static void WriteCheck(Utf8JsonWriter writer, string name, BudgetMetricCheck check)
    {
        writer.WritePropertyName(name);
        writer.WriteStartObject();
        writer.WriteString("status", check.Status);
        writer.WriteNumber("actual", Normalize(check.Actual));
        writer.WriteNumber("max", Normalize(check.Max));
        writer.WriteEndObject();
    }

    private static double Normalize(double value) => value == 0 ? 0 : value;
}