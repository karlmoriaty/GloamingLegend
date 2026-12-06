using System.Runtime.InteropServices;

namespace GloamingLegend.Cli;

internal sealed class ConsoleCancellation : IDisposable
{
    private readonly CancellationTokenSource _cancellation;
    private readonly ConsoleCancelEventHandler? _managedHandler;
    private readonly NativeControlHandler? _nativeHandler;
    private bool _disposed;

    private ConsoleCancellation(CancellationTokenSource cancellation,
        ConsoleCancelEventHandler? managedHandler, NativeControlHandler? nativeHandler)
    {
        _cancellation = cancellation;
        _managedHandler = managedHandler;
        _nativeHandler = nativeHandler;
    }

    internal static ConsoleCancellation Register(CancellationTokenSource cancellation)
    {
        if (!OperatingSystem.IsWindows())
        {
            ConsoleCancelEventHandler handler = (_, eventArgs) =>
            {
                eventArgs.Cancel = true;
                cancellation.Cancel();
            };
            Console.CancelKeyPress += handler;
            return new ConsoleCancellation(cancellation, handler, null);
        }

        if (!SetConsoleCtrlHandler(IntPtr.Zero, add: false))
        {
            throw new InvalidOperationException(
                $"Unable to enable Ctrl+C for the process group; Win32 error {Marshal.GetLastWin32Error()}.");
        }
        NativeControlHandler nativeHandler = controlType =>
        {
            if (controlType is not 0 and not 1) return false;

            cancellation.Cancel();
            return true;
        };
        if (!SetConsoleCtrlHandler(nativeHandler, add: true))
        {
            throw new InvalidOperationException(
                $"SetConsoleCtrlHandler failed with Win32 error {Marshal.GetLastWin32Error()}.");
        }
        return new ConsoleCancellation(cancellation, null, nativeHandler);
    }

    public void Dispose()
    {
        if (_disposed) return;
        if (_managedHandler is not null) Console.CancelKeyPress -= _managedHandler;
        if (_nativeHandler is not null) SetConsoleCtrlHandler(_nativeHandler, add: false);
        _disposed = true;
    }

    private delegate bool NativeControlHandler(uint controlType);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetConsoleCtrlHandler(NativeControlHandler handler, bool add);

    [DllImport("kernel32.dll", EntryPoint = "SetConsoleCtrlHandler", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
}