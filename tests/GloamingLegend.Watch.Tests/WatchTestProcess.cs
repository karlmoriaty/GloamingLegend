using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
using Xunit;

namespace GloamingLegend.Watch.Tests;

internal static class WatchTestArtifacts
{
    internal static string RepositoryRoot { get; } = LocateRepositoryRoot();

    private static string Configuration => new DirectoryInfo(AppContext.BaseDirectory).Parent!.Name;

    internal static string CliPath => RequiredArtifact(Path.Combine(
        RepositoryRoot, "src", "GloamingLegend.Cli", "bin", Configuration, "net10.0", "gloaming.dll"));

    internal static string SceneHostPath => RequiredArtifact(Path.Combine(
        RepositoryRoot, "src", "GloamingLegend.SceneHost", "bin", Configuration, "net10.0",
        "GloamingLegend.SceneHost.dll"));

    internal static string TestSceneHostPath => RequiredArtifact(Path.Combine(
        RepositoryRoot, "tests", "GloamingLegend.Watch.Tests", "TestSceneHost", "bin", Configuration,
        "net10.0", "GloamingLegend.Watch.Tests.TestSceneHost.dll"));

    private static string LocateRepositoryRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null && !File.Exists(Path.Combine(directory.FullName, "GloamingLegend.slnx")))
        {
            directory = directory.Parent;
        }
        Assert.NotNull(directory);
        return directory!.FullName;
    }

    private static string RequiredArtifact(string path)
    {
        Assert.True(File.Exists(path), $"Required watch test artifact was not found at {path}; build Release first.");
        return path;
    }
}

internal sealed record WatchProcessResult(
    int ExitCode,
    string StandardOutput,
    string StandardError,
    string LogDirectory)
{
    public string Details => $"Exit code: {ExitCode}\nstdout:\n{StandardOutput}\nstderr:\n{StandardError}\n"
        + $"logs: {LogDirectory}";
}

internal sealed class WatchTestProcess : IAsyncDisposable
{
    private const uint CtrlCEvent = 0;
    private const uint CreateNewConsole = 0x00000010;
    private const uint CreateNewProcessGroup = 0x00000200;
    private const uint CreateUnicodeEnvironment = 0x00000400;
    private const uint StartfUseShowWindow = 0x00000001;
    private const uint StartfUseStandardHandles = 0x00000100;
    private const uint GenericRead = 0x80000000;
    private const uint GenericWrite = 0x40000000;
    private const uint FileShareRead = 0x00000001;
    private const uint FileShareWrite = 0x00000002;
    private const uint CreateAlways = 2;
    private const uint OpenExisting = 3;
    private const uint FileAttributeNormal = 0x00000080;
    private const int ErrorInvalidHandle = 6;

    private static readonly TimeSpan StopTimeout = TimeSpan.FromSeconds(15);
    private static readonly TimeSpan CleanupTimeout = TimeSpan.FromSeconds(5);
    private static readonly object EnvironmentSync = new();

    private readonly Process _process;
    private readonly TaskCompletionSource<bool> _exited = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly string _stdoutPath;
    private readonly string _stderrPath;
    private bool _disposed;

    private WatchTestProcess(Process process, string logDirectory)
    {
        _process = process;
        LogDirectory = logDirectory;
        _stdoutPath = Path.Combine(logDirectory, "stdout.log");
        _stderrPath = Path.Combine(logDirectory, "stderr.log");
        _process.Exited += (_, _) => _exited.TrySetResult(true);
    }

    internal int Id => _process.Id;

    internal string LogDirectory { get; }

    internal bool HasExited => _exited.Task.IsCompleted;

    internal string StandardOutput => ReadSharedText(_stdoutPath);

    internal string StandardError => ReadSharedText(_stderrPath);

    internal string Details
    {
        get
        {
            PersistProcessMetadata();
            var exit = HasExited && !_disposed ? _process.ExitCode.ToString() : "running-or-disposed";
            var signalPath = Path.Combine(LogDirectory, "ctrl-c.log");
            var signal = File.Exists(signalPath) ? ReadSharedText(signalPath) : "not sent";
            return $"Process {Id} exit code: {exit}\nstdout:\n{StandardOutput}\nstderr:\n{StandardError}\n"
                + $"Ctrl+C signal:\n{signal}\nlogs: {LogDirectory}";
        }
    }

    internal static WatchTestProcess Start(
        string workingDirectory,
        IEnumerable<string> arguments,
        string? sceneHostPath)
    {
        if (!OperatingSystem.IsWindows())
        {
            throw new PlatformNotSupportedException("The real Ctrl+C watch tests require Windows.");
        }

        var configuredLogRoot = Environment.GetEnvironmentVariable("GLOAMING_WATCH_LOG_DIR");
        var logRoot = string.IsNullOrWhiteSpace(configuredLogRoot)
            ? Path.Combine(AppContext.BaseDirectory, "TestResults", "watch-logs")
            : Path.GetFullPath(configuredLogRoot);
        var logDirectory = Path.Combine(logRoot,
            $"{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss-fff}-{Guid.NewGuid():N}");
        Directory.CreateDirectory(logDirectory);
        var stdoutPath = Path.Combine(logDirectory, "stdout.log");
        var stderrPath = Path.Combine(logDirectory, "stderr.log");
        var watchExecutable = Environment.GetEnvironmentVariable("GLOAMING_WATCH_EXECUTABLE");
        var allArguments = string.IsNullOrWhiteSpace(watchExecutable)
            ? new List<string> { "dotnet.exe", "exec", WatchTestArtifacts.CliPath }
            : new List<string> { Path.GetFullPath(watchExecutable) };
        allArguments.AddRange(arguments);
        var commandLine = string.Join(' ', allArguments.Select(QuoteArgument));
        var sceneHostOverride = sceneHostPath;
        if (string.Equals(Environment.GetEnvironmentVariable("GLOAMING_USE_PUBLISHED_HOST"), "1",
                StringComparison.Ordinal)
            && string.Equals(sceneHostPath, WatchTestArtifacts.SceneHostPath, StringComparison.OrdinalIgnoreCase))
        {
            sceneHostOverride = null;
        }

        lock (EnvironmentSync)
        {
            var previousHost = Environment.GetEnvironmentVariable("GLOAMING_SCENE_HOST");
            try
            {
                Environment.SetEnvironmentVariable("GLOAMING_SCENE_HOST", sceneHostOverride);
                return StartWindowsProcess(commandLine, workingDirectory, logDirectory, stdoutPath, stderrPath);
            }
            finally
            {
                Environment.SetEnvironmentVariable("GLOAMING_SCENE_HOST", previousHost);
            }
        }
    }

    internal async Task WaitUntilAsync(
        Func<string, string, bool> predicate,
        string description,
        TimeSpan timeout)
    {
        var stopwatch = Stopwatch.StartNew();
        while (stopwatch.Elapsed < timeout)
        {
            var stdout = StandardOutput;
            var stderr = StandardError;
            if (predicate(stdout, stderr)) return;
            if (HasExited) throw Failure($"Process exited while waiting for {description}.");
            await Task.Delay(25);
        }
        throw Failure($"Timed out after {timeout} waiting for {description}.");
    }

    internal async Task<WatchProcessResult> WaitForExitResultAsync(TimeSpan timeout)
    {
        await WaitForExitCoreAsync(timeout);
        PersistProcessMetadata();
        return new WatchProcessResult(_process.ExitCode, StandardOutput, StandardError, LogDirectory);
    }

    internal async Task<int> StopWithCtrlCAsync(TimeSpan? timeout = null)
    {
        if (!HasExited) SendCtrlC();
        await WaitForExitCoreAsync(timeout ?? StopTimeout);
        PersistProcessMetadata();
        return _process.ExitCode;
    }

    internal Exception Failure(string message) => new InvalidOperationException($"{message}\n{Details}");

    internal void TerminateForTeardown()
    {
        if (!HasExited) ForceCleanupProcessTree();
        PersistProcessMetadata();
    }

    public ValueTask DisposeAsync()
    {
        try
        {
            // 仅清场，不断言正常退出；Ctrl+C 契约由专门用例独立验证。
            TerminateForTeardown();
        }
        catch (Exception exception)
        {
            throw new InvalidOperationException($"Bounded watch process cleanup failed.\n{Details}", exception);
        }
        finally
        {
            _disposed = true;
            _process.Dispose();
        }
        return ValueTask.CompletedTask;
    }

    private static WatchTestProcess StartWindowsProcess(
        string commandLine,
        string workingDirectory,
        string logDirectory,
        string stdoutPath,
        string stderrPath)
    {
        var security = new SecurityAttributes
        {
            Length = Marshal.SizeOf<SecurityAttributes>(),
            InheritHandle = 1,
        };
        using var standardInput = CreateInheritedFile("NUL", GenericRead, FileShareRead | FileShareWrite,
            OpenExisting, ref security);
        using var standardOutput = CreateInheritedFile(stdoutPath, GenericWrite, FileShareRead | FileShareWrite,
            CreateAlways, ref security);
        using var standardError = CreateInheritedFile(stderrPath, GenericWrite, FileShareRead | FileShareWrite,
            CreateAlways, ref security);
        var startupInfo = new StartupInfo
        {
            Size = Marshal.SizeOf<StartupInfo>(),
            Flags = StartfUseShowWindow | StartfUseStandardHandles,
            ShowWindow = 0,
            StandardInput = standardInput.DangerousGetHandle(),
            StandardOutput = standardOutput.DangerousGetHandle(),
            StandardError = standardError.DangerousGetHandle(),
        };
        var creationFlags = CreateNewConsole | CreateNewProcessGroup | CreateUnicodeEnvironment;
        if (!CreateProcess(null, new StringBuilder(commandLine), IntPtr.Zero, IntPtr.Zero,
                bInheritHandles: true, creationFlags, IntPtr.Zero, workingDirectory,
                ref startupInfo, out var processInformation))
        {
            var error = Marshal.GetLastWin32Error();
            throw new InvalidOperationException($"CreateProcess failed with Win32 error {error}: "
                + $"{new System.ComponentModel.Win32Exception(error).Message}. Command: {commandLine}");
        }

        try
        {
            var process = Process.GetProcessById(processInformation.ProcessId);
            process.EnableRaisingEvents = true;
            return new WatchTestProcess(process, logDirectory);
        }
        finally
        {
            CloseHandle(processInformation.ThreadHandle);
            CloseHandle(processInformation.ProcessHandle);
        }
    }

    private static SafeFileHandle CreateInheritedFile(
        string path,
        uint access,
        uint share,
        uint creationDisposition,
        ref SecurityAttributes security)
    {
        var handle = CreateFile(path, access, share, ref security, creationDisposition,
            FileAttributeNormal, IntPtr.Zero);
        if (handle.IsInvalid)
        {
            var error = Marshal.GetLastWin32Error();
            handle.Dispose();
            throw new InvalidOperationException($"CreateFile('{path}') failed with Win32 error {error}: "
                + $"{new System.ComponentModel.Win32Exception(error).Message}.");
        }
        return handle;
    }

    private void SendCtrlC()
    {
        if (!OperatingSystem.IsWindows()) throw Failure("Ctrl+C process-group signaling requires Windows.");

        var signalLog = new StringBuilder();
        signalLog.AppendLine($"Timestamp={DateTimeOffset.UtcNow:O}");
        signalLog.AppendLine($"ProcessId={Id}");
        var attached = false;
        try
        {
            var freed = FreeConsole();
            var freeError = Marshal.GetLastWin32Error();
            signalLog.AppendLine($"FreeConsole={freed}; Win32Error={freeError}");
            if (!freed && freeError != ErrorInvalidHandle)
            {
                throw Failure($"FreeConsole before AttachConsole failed with Win32 error {freeError}.");
            }

            attached = AttachConsole(checked((uint)Id));
            var attachError = Marshal.GetLastWin32Error();
            signalLog.AppendLine($"AttachConsole={attached}; Win32Error={attachError}");
            if (!attached)
            {
                throw Failure($"AttachConsole({Id}) failed with Win32 error {attachError}: "
                    + $"{new System.ComponentModel.Win32Exception(attachError).Message}.");
            }

            var ignoring = SetConsoleCtrlHandler(IntPtr.Zero, add: true);
            var ignoreError = Marshal.GetLastWin32Error();
            signalLog.AppendLine($"SetConsoleCtrlHandler(ignore)={ignoring}; Win32Error={ignoreError}");
            if (!ignoring) throw Failure($"SetConsoleCtrlHandler(ignore) failed with Win32 error {ignoreError}.");

            var generated = GenerateConsoleCtrlEvent(CtrlCEvent, checked((uint)Id));
            var generateError = Marshal.GetLastWin32Error();
            signalLog.AppendLine($"GenerateConsoleCtrlEvent={generated}; Win32Error={generateError}");
            if (!generated)
            {
                throw Failure($"GenerateConsoleCtrlEvent(CTRL_C_EVENT, {Id}) returned false with Win32 error "
                    + $"{generateError}: {new System.ComponentModel.Win32Exception(generateError).Message}. "
                    + "No successful stop is claimed.");
            }
        }
        finally
        {
            if (attached)
            {
                var restored = SetConsoleCtrlHandler(IntPtr.Zero, add: false);
                signalLog.AppendLine($"SetConsoleCtrlHandler(restore)={restored}; "
                    + $"Win32Error={Marshal.GetLastWin32Error()}");
                var detached = FreeConsole();
                signalLog.AppendLine($"FreeConsole(detach)={detached}; "
                    + $"Win32Error={Marshal.GetLastWin32Error()}");
            }
            File.WriteAllText(Path.Combine(LogDirectory, "ctrl-c.log"), signalLog.ToString());
        }
    }

    private async Task WaitForExitCoreAsync(TimeSpan timeout)
    {
        var timeoutTask = Task.Delay(timeout);
        if (await Task.WhenAny(_exited.Task, timeoutTask) != _exited.Task)
        {
            throw Failure($"Process did not exit within {timeout}; its stdout/stderr have been preserved.");
        }
        await _exited.Task;
        _process.WaitForExit();
    }

    private void ForceCleanupProcessTree()
    {
        try
        {
            if (!_process.HasExited) _process.Kill(entireProcessTree: true);
        }
        catch (InvalidOperationException) { }
        catch (System.ComponentModel.Win32Exception) { }
        try
        {
            if (!_process.WaitForExit((int)CleanupTimeout.TotalMilliseconds))
            {
                throw new TimeoutException($"Forced cleanup of process {Id} did not finish within {CleanupTimeout}.");
            }
        }
        catch (InvalidOperationException) { }
    }

    private void PersistProcessMetadata()
    {
        Directory.CreateDirectory(LogDirectory);
        File.WriteAllText(Path.Combine(LogDirectory, "process.txt"), $"ProcessId={Id}\nHasExited={HasExited}\n");
    }

    internal static string ReadSharedText(string path)
    {
        if (!File.Exists(path)) return string.Empty;
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }

    private static string QuoteArgument(string argument)
    {
        if (argument.Length > 0 && argument.All(character => !char.IsWhiteSpace(character) && character != '"'))
        {
            return argument;
        }
        var result = new StringBuilder("\"");
        var backslashes = 0;
        foreach (var character in argument)
        {
            if (character == '\\')
            {
                backslashes++;
            }
            else if (character == '"')
            {
                result.Append('\\', backslashes * 2 + 1).Append('"');
                backslashes = 0;
            }
            else
            {
                result.Append('\\', backslashes).Append(character);
                backslashes = 0;
            }
        }
        result.Append('\\', backslashes * 2).Append('"');
        return result.ToString();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct SecurityAttributes
    {
        internal int Length;
        internal IntPtr SecurityDescriptor;
        internal int InheritHandle;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfo
    {
        internal int Size;
        internal IntPtr Reserved;
        internal IntPtr Desktop;
        internal IntPtr Title;
        internal int X;
        internal int Y;
        internal int XSize;
        internal int YSize;
        internal int XCountChars;
        internal int YCountChars;
        internal int FillAttribute;
        internal uint Flags;
        internal ushort ShowWindow;
        internal ushort Reserved2Size;
        internal IntPtr Reserved2;
        internal IntPtr StandardInput;
        internal IntPtr StandardOutput;
        internal IntPtr StandardError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        internal IntPtr ProcessHandle;
        internal IntPtr ThreadHandle;
        internal int ProcessId;
        internal int ThreadId;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateProcess(
        string? applicationName,
        StringBuilder commandLine,
        IntPtr processAttributes,
        IntPtr threadAttributes,
        [MarshalAs(UnmanagedType.Bool)] bool bInheritHandles,
        uint creationFlags,
        IntPtr environment,
        string currentDirectory,
        ref StartupInfo startupInfo,
        out ProcessInformation processInformation);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle CreateFile(
        string fileName,
        uint desiredAccess,
        uint shareMode,
        ref SecurityAttributes securityAttributes,
        uint creationDisposition,
        uint flagsAndAttributes,
        IntPtr templateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(IntPtr handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GenerateConsoleCtrlEvent(uint ctrlEvent, uint processGroupId);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool AttachConsole(uint processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool FreeConsole();

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetConsoleCtrlHandler(IntPtr handlerRoutine, [MarshalAs(UnmanagedType.Bool)] bool add);
}

internal sealed class WatchTempDirectory : IDisposable
{
    internal WatchTempDirectory()
    {
        FullName = Path.Combine(AppContext.BaseDirectory, "watch-temp", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(FullName);
    }

    internal string FullName { get; }

    public void Dispose()
    {
        if (Directory.Exists(FullName)) Directory.Delete(FullName, recursive: true);
    }
}