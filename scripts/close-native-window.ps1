[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidateRange(1, 2147483647)]
    [int] $TargetProcessId,

    [Parameter(Mandatory = $true)]
    [ValidateNotNullOrEmpty()]
    [string] $ExpectedTitle
)

$nativeSource = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace NativeSmoke {
    public sealed class WindowInfo {
        public IntPtr Handle { get; set; }
        public uint ProcessId { get; set; }
        public string Title { get; set; }
    }

    public static class NativeWindowClose {
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int maxCount);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool PostMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);

        public static WindowInfo[] GetVisibleWindows(int processId) {
            var windows = new List<WindowInfo>();
            EnumWindows((hWnd, lParam) => {
                uint ownerProcessId;
                GetWindowThreadProcessId(hWnd, out ownerProcessId);
                if (ownerProcessId != (uint)processId || !IsWindowVisible(hWnd)) return true;

                var capacity = Math.Max(2, GetWindowTextLength(hWnd) + 1);
                var title = new StringBuilder(capacity);
                GetWindowText(hWnd, title, title.Capacity);
                windows.Add(new WindowInfo { Handle = hWnd, ProcessId = ownerProcessId, Title = title.ToString() });
                return true;
            }, IntPtr.Zero);
            return windows.ToArray();
        }

        public static bool PostClose(IntPtr hWnd) {
            const uint WM_CLOSE = 0x0010;
            return PostMessage(hWnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        }

        public static int LastError() {
            return Marshal.GetLastWin32Error();
        }
    }
}
'@

Add-Type -TypeDefinition $nativeSource -Language CSharp
$ownedWindows = @([NativeSmoke.NativeWindowClose]::GetVisibleWindows($TargetProcessId))
$matches = @($ownedWindows | Where-Object { $_.Title -ceq $ExpectedTitle })
if ($matches.Count -ne 1) {
    $candidates = @($ownedWindows | ForEach-Object { "'$($_.Title)' (HWND 0x$('{0:X}' -f $_.Handle.ToInt64()))" }) -join ', '
    throw "Expected exactly one visible top-level window titled '$ExpectedTitle' owned by PID $TargetProcessId; found $($matches.Count). Owned windows: $candidates"
}

$target = $matches[0]
if (-not [NativeSmoke.NativeWindowClose]::PostClose($target.Handle)) {
    $lastError = [NativeSmoke.NativeWindowClose]::LastError()
    throw "PostMessage(WM_CLOSE) failed for '$ExpectedTitle', PID $TargetProcessId, HWND 0x$('{0:X}' -f $target.Handle.ToInt64()) (Win32 error $lastError)."
}

[pscustomobject]@{
    processId = $TargetProcessId
    title = $target.Title
    hwnd = ('0x{0:X}' -f $target.Handle.ToInt64())
    message = 'WM_CLOSE'
    matchedWindowCount = $matches.Count
} | ConvertTo-Json -Compress
