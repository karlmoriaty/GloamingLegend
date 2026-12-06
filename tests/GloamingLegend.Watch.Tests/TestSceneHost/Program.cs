using System.Diagnostics;
using System.Text.Json;

if (args.Length != 4)
{
    Console.Error.WriteLine("Watch test SceneHost expected four arguments.");
    return 90;
}

var control = JsonSerializer.Deserialize<WatchControl>(File.ReadAllText(args[0]),
    new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
    ?? throw new InvalidOperationException("Watch test SceneHost control was null.");

using (var active = new FileStream(control.ActivePath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
{
    LogInvocation(control.InvocationLog, "started");
    File.WriteAllText(control.StartedPath, Process.GetCurrentProcess().Id.ToString());
    try
    {
        if (control.Block)
        {
            var stopwatch = Stopwatch.StartNew();
            while (!File.Exists(control.ReleasePath))
            {
                if (stopwatch.Elapsed > TimeSpan.FromSeconds(30))
                {
                    throw new TimeoutException("Watch test SceneHost release gate was not opened within 30 seconds.");
                }
                Thread.Sleep(25);
            }
        }

        var scene = new
        {
            schemaVersion = 1,
            id = "scene",
            name = control.Name,
            nodes = new[] { new { id = "room", name = "Room", kind = "group" } },
            materials = Array.Empty<object>(),
            environment = new { },
        };
        File.WriteAllText(args[1], JsonSerializer.Serialize(scene));
        File.WriteAllText(args[2], "{\"cacheHit\":false,\"diagnostics\":[]}");
        LogInvocation(control.InvocationLog, "finished");
    }
    finally
    {
        active.Dispose();
        if (File.Exists(control.ActivePath)) File.Delete(control.ActivePath);
    }
}

return 0;

static void LogInvocation(string path, string eventName)
{
    var entry = JsonSerializer.Serialize(new
    {
        eventName,
        processId = Process.GetCurrentProcess().Id,
        timestamp = DateTimeOffset.UtcNow,
    });
    File.AppendAllText(path, entry + Environment.NewLine);
}

internal sealed class WatchControl
{
    public required string Name { get; init; }
    public required bool Block { get; init; }
    public required string StartedPath { get; init; }
    public required string ReleasePath { get; init; }
    public required string ActivePath { get; init; }
    public required string InvocationLog { get; init; }
}