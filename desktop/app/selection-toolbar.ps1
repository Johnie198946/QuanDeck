$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type -Namespace QuanDeck -Name SelectionWindow -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern short GetAsyncKeyState(int key);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetProcessDPIAware();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")]
private static extern uint GetWindowThreadProcessId(System.IntPtr window, out uint process);
public static bool IsOwnerWindow(System.IntPtr window, uint owner) {
    uint process;
    return window == System.IntPtr.Zero || (GetWindowThreadProcessId(window, out process) != 0 && process == owner);
}
[System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
public struct LastInput { public uint size; public uint tick; }
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool GetLastInputInfo(ref LastInput value);
public static uint LastInputTick() {
    var value = new LastInput { size = 8 };
    return GetLastInputInfo(ref value) ? value.tick : (uint)System.Environment.TickCount;
}
'@
[void][QuanDeck.SelectionWindow]::SetProcessDPIAware()
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$textPattern = [System.Windows.Automation.TextPattern]::Pattern
$selectionPattern = [System.Windows.Automation.SelectionPattern]::Pattern
$start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
$end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End

function Get-SelectionState {
    $state = [ordered]@{ down = [QuanDeck.SelectionWindow]::GetAsyncKeyState(1) -lt 0 }
    # No released selection can be used while dragging. Avoid cross-process
    # UI Automation calls until the source has a stable range.
    if ($state.down) { return $state }
    $element = [System.Windows.Automation.AutomationElement]::FocusedElement
    if (!$element -or $element.Current.ProcessId -eq $Owner -or $element.Current.IsPassword) { return $state }
    for ($depth = 0; $element -and $depth -lt 5; $depth++) {
        if ($element.Current.IsPassword) { return $state }
        $pattern = $null
        $id = $element.GetRuntimeId() -join ':'
        if ($element.TryGetCurrentPattern($textPattern, [ref]$pattern)) {
            foreach ($range in $pattern.GetSelection()) {
                if ($range.CompareEndpoints($start, $range, $end) -eq 0) { continue }
                $same = $id -eq $script:lastElement -and $script:lastRange -and $range.Compare($script:lastRange)
                if (!$same) { $script:revision++ }
                $script:lastElement = $id
                $script:lastRange = $range.Clone()
                $state.id = "$id/$($script:revision)"
                try { $bounds = @($range.GetBoundingRectangles()) } catch { $bounds = @() }
                if ($bounds.Count) {
                    $rect = $bounds[0]
                    # A new process cannot compare the live TextPatternRange.
                    # Include its extent, without reading a single character.
                    $last = $bounds[-1]
                    $extent = @($bounds.Count, $rect.Left, $rect.Top, $last.Right, $last.Bottom) |
                        ForEach-Object { [Math]::Round([double]$_) }
                    $state.id += '@' + ($extent -join ':')
                    $state.x = $rect.X + $rect.Width / 2
                    $state.y = $rect.Top
                    $state.bottom = $rect.Bottom
                }
                return $state
            }
        }
        if (($element.Current.ControlType -eq [System.Windows.Automation.ControlType]::DataGrid -or
             $element.Current.ControlType -eq [System.Windows.Automation.ControlType]::Table) -and
            $element.TryGetCurrentPattern($selectionPattern, [ref]$pattern)) {
            $cells = @($pattern.Current.GetSelection())
            if ($cells.Count -gt 1) {
                $first = $cells[0].GetRuntimeId() -join ':'
                $last = $cells[-1].GetRuntimeId() -join ':'
                $state.id = "$id/$($cells.Count)/$first/$last"
                try {
                    $rect = $cells[0].Current.BoundingRectangle
                    if (!$rect.IsEmpty) {
                        $state.x = $rect.X + $rect.Width / 2
                        $state.y = $rect.Top
                        $state.bottom = $rect.Bottom
                    }
                } catch { }
                return $state
            }
        }
        $element = $walker.GetParent($element)
    }
    return $state
}

$revision = 0
$previous = ''
$parent = Get-Process -Id $Owner -ErrorAction SilentlyContinue
$lastInput = $null
$lastWindow = $null
$tail = 0
while ($parent -and !$parent.HasExited) {
    $window = [QuanDeck.SelectionWindow]::GetForegroundWindow()
    $changed = $window -ne $lastWindow
    if ($changed) {
        $lastWindow = $window
        $internal = [QuanDeck.SelectionWindow]::IsOwnerWindow($window, $Owner)
    }
    if ($internal) {
        if ($previous -ne '{"down":false}') {
            $previous = '{"down":false}'
            [Console]::WriteLine($previous)
        }
        [void]$parent.WaitForExit(500)
        continue
    }
    $tick = [QuanDeck.SelectionWindow]::LastInputTick()
    if ($changed -or $tick -ne $lastInput) {
        $lastInput = $tick
        $tail = 3
    } elseif ($tail -le 0) {
        [void]$parent.WaitForExit(300)
        continue
    }
    $tail--
    try { $state = Get-SelectionState } catch { $state = @{down = $false} }
    if ($state.id) {
        # The one-shot Copy process must still be targeting the source window.
        $state.id = "$($window.ToInt64())|$($state.id)"
    }
    $line = ConvertTo-Json -InputObject $state -Compress
    if ($line -ne $previous) {
        [Console]::WriteLine($line)
        $previous = $line
    }
    [void]$parent.WaitForExit(100)
}
