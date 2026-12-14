$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
Add-Type -Namespace QuanDeck -Name SelectionWindow -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern short GetAsyncKeyState(int key);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetProcessDPIAware();
'@
[void][QuanDeck.SelectionWindow]::SetProcessDPIAware()
$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
$textPattern = [System.Windows.Automation.TextPattern]::Pattern
$selectionPattern = [System.Windows.Automation.SelectionPattern]::Pattern
$start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
$end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End

function Get-SelectionState {
    $state = [ordered]@{ down = [QuanDeck.SelectionWindow]::GetAsyncKeyState(1) -lt 0 }
    $element = [System.Windows.Automation.AutomationElement]::FocusedElement
    if (!$element -or $element.Current.ProcessId -eq $Owner -or $element.Current.IsPassword) { return $state }
    for ($depth = 0; $element -and $depth -lt 5; $depth++) {
        $pattern = $null
        $id = $element.GetRuntimeId() -join ':'
        if ($element.TryGetCurrentPattern($textPattern, [ref]$pattern)) {
            $ranges = @($pattern.GetSelection())
            if ($ranges.Count -eq 1 -and $ranges[0].CompareEndpoints($start, $ranges[0], $end) -ne 0) {
                $range = $ranges[0]
                $bounds = @($range.GetBoundingRectangles())
                if ($bounds.Count) {
                    $rect = $bounds[0]
                    $same = $id -eq $script:lastElement -and $script:lastRange -and $range.Compare($script:lastRange)
                    if (!$same) { $script:revision++ }
                    $script:lastElement = $id
                    $script:lastRange = $range.Clone()
                    $state.id = "$id/$($script:revision)"
                    $state.x = $rect.X + $rect.Width / 2
                    $state.y = $rect.Top
                    $state.bottom = $rect.Bottom
                    return $state
                }
            }
        } elseif ($element.Current.ControlType -eq [System.Windows.Automation.ControlType]::DataGrid -and
            $element.TryGetCurrentPattern($selectionPattern, [ref]$pattern)) {
            $cells = @($pattern.Current.GetSelection())
            if ($cells.Count -gt 1 -and $cells.Count -le 512) {
                $keys = @($cells | ForEach-Object { $_.GetRuntimeId() -join ':' })
                $rect = $cells[0].Current.BoundingRectangle
                $state.id = "$id/$($keys -join ',')"
                $state.x = $rect.X + $rect.Width / 2
                $state.y = $rect.Top
                $state.bottom = $rect.Bottom
                return $state
            }
        }
        $element = $walker.GetParent($element)
    }
    return $state
}

$revision = 0
$previous = ''
while (Get-Process -Id $Owner -ErrorAction SilentlyContinue) {
    try { $state = Get-SelectionState } catch { $state = @{down = $false} }
    $line = ConvertTo-Json -InputObject $state -Compress
    if ($line -ne $previous) {
        [Console]::WriteLine($line)
        $previous = $line
    }
    Start-Sleep -Milliseconds 100
}
