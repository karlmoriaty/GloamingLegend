if (args.Length != 4)
{
    Console.Error.WriteLine("Fake SceneHost expected four arguments.");
    return 90;
}

var mode = File.ReadAllText(args[0]).Trim();
if (mode == "exit-no-result")
{
    Console.Error.WriteLine("fake-host-no-result");
    return 23;
}
if (mode == "invalid-result")
{
    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(args[2]))!);
    File.WriteAllText(args[2], "{ invalid result json");
    return 1;
}

Console.Error.WriteLine($"Unknown fake SceneHost mode '{mode}'.");
return 91;