// Copyright (c) 2026 karlmoriaty <https://github.com/karlmoriaty>
// SPDX-License-Identifier: Apache-2.0
using System.Text.Json;

namespace GloamingLegend.Cli;

internal static class TemplateCli
{
    internal static int Run(string[] args, TextWriter output)
    {
        if (args.Length == 0) throw new ArgumentException("template requires list|new.");
        return args[0] switch
        {
            "list" => List(args.Skip(1).ToArray(), output),
            "new" => New(args.Skip(1).ToArray(), output),
            _ => throw new ArgumentException($"Unknown template command '{args[0]}'."),
        };
    }

    private static int List(string[] args, TextWriter output)
    {
        var root = FindTemplatesRoot();
        var raw = File.ReadAllText(Path.Combine(root, "index.json"));
        if (args.Contains("--json"))
        {
            output.Write(raw);
            return 0;
        }
        using var document = JsonDocument.Parse(raw);
        foreach (var item in document.RootElement.GetProperty("templates").EnumerateArray())
        {
            output.WriteLine($"{item.GetProperty("id").GetString()}  {item.GetProperty("name").GetString()}");
            output.WriteLine($"  {item.GetProperty("description").GetString()}");
        }
        return 0;
    }

    private static int New(string[] args, TextWriter output)
    {
        string? id = null;
        string? outputPath = null;
        var force = false;
        for (var index = 0; index < args.Length; index++)
        {
            switch (args[index])
            {
                case "--output":
                    if (++index >= args.Length) throw new ArgumentException("--output requires a value.");
                    outputPath = args[index];
                    break;
                case "--force":
                    force = true;
                    break;
                default:
                    if (id is not null) throw new ArgumentException("template new accepts exactly one template id.");
                    id = args[index];
                    break;
            }
        }
        if (id is null || outputPath is null)
        {
            throw new ArgumentException("template new requires <id> --output <path> [--force].");
        }
        var root = FindTemplatesRoot();
        var source = Path.Combine(root, id + ".scene.json");
        if (!File.Exists(source))
        {
            output.WriteLine($"REFUSED: template '{id}' was not found.");
            return 1;
        }
        var target = Path.GetFullPath(outputPath);
        if (File.Exists(target) && !force)
        {
            output.WriteLine($"REFUSED: '{target}' already exists (use --force).");
            return 1;
        }
        var directory = Path.GetDirectoryName(target);
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
        File.Copy(source, target, overwrite: force);
        output.WriteLine($"Created: {target}");
        return 0;
    }

    private static string FindTemplatesRoot()
    {
        var directory = new DirectoryInfo(Environment.CurrentDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "templates", "index.json");
            if (File.Exists(candidate)) return Path.GetDirectoryName(candidate)!;
            directory = directory.Parent;
        }
        throw new InvalidOperationException("templates/index.json was not found.");
    }
}