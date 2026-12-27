import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import limits from './question-limits.json' with {type:'json'};

export const collectAccelerator = 'CommandOrControl+Shift+Alt+C';
const max = limits.quoteChars;

const windowsSource = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Name ClipboardSource -Namespace QuanDeck -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetClipboardSequenceNumber();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetForegroundWindow();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool SetProcessDPIAware();
'@
[void][QuanDeck.ClipboardSource]::SetProcessDPIAware()
$source = [QuanDeck.ClipboardSource]::GetForegroundWindow()
`;
const windowsVersion = windowsSource + `
ConvertTo-Json -Compress -InputObject @{copy=[QuanDeck.ClipboardSource]::GetClipboardSequenceNumber();source=$source.ToInt64()}
`;
function windowsTarget(anchor) {
  if (!anchor) return '';
  // Only interpolate numeric HWND, UI Automation IDs and rounded screen
  // coordinates. The observer never supplies selected text to this command.
  const target = /^(\d+)\|(-?\d+(?::-?\d+)*)\/(\d+)(?:@(\d+(?::-?\d+){4})|\/(-?\d+(?::-?\d+)*)\/(-?\d+(?::-?\d+)*))?$/.exec(anchor);
  if (!target) throw Error('Invalid selection');
  const [,hwnd,provider,count,extent,first,last]=target;
  const verify=first ? `
$pattern = $element.GetCurrentPattern([System.Windows.Automation.SelectionPattern]::Pattern)
$cells = @($pattern.Current.GetSelection())
if ($cells.Count -ne ${count} -or ($cells[0].GetRuntimeId() -join ':') -ne '${first}' -or
    ($cells[-1].GetRuntimeId() -join ':') -ne '${last}') { return }
` : `
$pattern = $element.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
$start = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::Start
$end = [System.Windows.Automation.Text.TextPatternRangeEndpoint]::End
$selected = $false
foreach ($range in $pattern.GetSelection()) {
  if ($range.CompareEndpoints($start, $range, $end) -eq 0) { continue }
  if ('${extent ?? ''}') {
    $bounds = @($range.GetBoundingRectangles())
    if (!$bounds.Count) { return }
    $extent = @($bounds.Count, $bounds[0].Left, $bounds[0].Top, $bounds[-1].Right, $bounds[-1].Bottom) |
      ForEach-Object { [Math]::Round([double]$_) }
    if (($extent -join ':') -ne '${extent ?? ''}') { return }
  }
  $selected = $true
  break
}
if (!$selected) { return }
`;
  return `
if ($source.ToInt64() -ne [long]'${hwnd}') { return }
$found = $false
for ($depth = 0; $element -and $depth -lt 5; $depth++) {
  if ($element.Current.IsPassword) { return }
  if (($element.GetRuntimeId() -join ':') -eq '${provider}') { $found = $true; break }
  $element = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($element)
}
if (!$found) { return }
` + verify;
}
function windowsCopy(anchor) {
  return windowsSource + `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase
$element = [System.Windows.Automation.AutomationElement]::FocusedElement
if ($element -and $element.Current.IsPassword) { return }
${windowsTarget(anchor)}
if ($source -eq [IntPtr]::Zero -or [QuanDeck.ClipboardSource]::GetForegroundWindow() -ne $source) { return }
$before = [QuanDeck.ClipboardSource]::GetClipboardSequenceNumber()
[System.Windows.Forms.SendKeys]::SendWait('^c')
for ($i = 0; $i -lt 35; $i++) {
  Start-Sleep -Milliseconds 40
  if ([QuanDeck.ClipboardSource]::GetForegroundWindow() -ne $source) { break }
  $version = [QuanDeck.ClipboardSource]::GetClipboardSequenceNumber()
  if ($version -eq $before) { continue }
  try { $value = [System.Windows.Forms.Clipboard]::GetText() } catch { continue }
  if ([QuanDeck.ClipboardSource]::GetClipboardSequenceNumber() -ne $version -or
      [QuanDeck.ClipboardSource]::GetForegroundWindow() -ne $source) { break }
  if ($value.Length) {
    ConvertTo-Json -Compress -InputObject $value.Substring(0, [Math]::Min(${max + 1}, $value.Length))
  } else {
    ConvertTo-Json -Compress -InputObject @{copy=$version;source=$source.ToInt64()}
  }
  break
}
`;
}

function plainContent(value) {
  // Helpers deliberately return max + 1 UTF-16 units on overflow. Do not
  // trim away the sentinel, or the empty edge cells of a spreadsheet.
  if (value.length > max) return {error:'选段超过 ' + max + ' 字，请分段收藏。'};
  const normalized = value.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return;
  return {text:normalized.includes('\t') ? normalized.replace(/\n$/, '') : normalized.trim()};
}

export async function captureExternalSelection(platform = process.platform, run = promisify(execFile), clipboard, {helper, anchor, decodeImage} = {}) {
  const options = {encoding:'utf8', timeout:8000, maxBuffer:65536, windowsHide:true};
  const failed = {error:platform === 'darwin'
    ? '无法读取选段。请重新选择、检查辅助功能权限，或复制后从菜单栏选择「收藏剪贴板」。'
    : '无法读取选段。请重新选择，或复制后从托盘选择「收藏剪贴板」。'};
  async function readNative(verify = false) {
    const result = platform === 'darwin'
      ? helper && await run(helper, [String(process.pid), ...verify ? ['--clipboard-version'] :
          ['--capture', String(max), ...anchor ? [anchor] : []]], options)
      : platform === 'win32' && await run('powershell.exe',
          ['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',verify ? windowsVersion : windowsCopy(anchor)], options);
    return result && result.stdout.trim() ? JSON.parse(result.stdout.trim()) : undefined;
  }
  try {
    const value = await readNative();
    if (typeof value === 'string') return plainContent(value) ?? failed;
    // Only a confirmed copy from the source can authorize reading a bitmap.
    // A missing/stale selection must never surface unrelated clipboard data.
    if (!Number.isSafeInteger(value?.copy) || !Number.isSafeInteger(value?.source) || !value.source) return failed;
    const picture = await readCopiedImage(clipboard, decodeImage);
    if (!picture) return failed;
    const current = await readNative(true);
    return current?.copy === value.copy && current.source === value.source ? picture : failed;
  } catch { return failed; }
}

export async function readCopiedImage(clipboard, decodeImage) {
  if (!clipboard) return;
  if (decodeImage) {
    try {
      const items = await clipboard.read();
      const png = items.find(item => item.types.includes('image/png'));
      const item = png ?? items.find(entry => entry.types.includes('image/jpeg'));
      if (item) {
        const mime = png ? 'image/png' : 'image/jpeg';
        const blob = await item.getType(mime);
        const maxImageBytes = 15 * 1024 * 1024;
        if (blob.size > maxImageBytes) return {error:'图片超过 15 MB，请缩小后再收藏。'};
        const bytes = await blob.arrayBuffer();
        const image = decodeImage(Buffer.from(bytes));
        if (!image.isEmpty()) {
          const {width,height} = image.getSize();
          if (width * height > 32_000_000) return {error:'图片尺寸过大，请缩小后再收藏。'};
          if (png) return {image:bytes};
          const encoded = image.toPNG();
          if (encoded.length > maxImageBytes) return {error:'图片超过 15 MB，请缩小后再收藏。'};
          return {image:Uint8Array.from(encoded).buffer};
        }
      }
    } catch { /* Other clipboard formats can still provide text. */ }
  }
}

export async function readCopiedContent(clipboard, decodeImage) {
  if (!clipboard) return;
  let text;
  try {
    const raw=await clipboard.readText();
    text=plainContent(raw);
    // Spreadsheets may advertise the same range as both TSV and a bitmap.
    if (text && raw.includes('\t')) return text;
  } catch { /* An image-only clipboard may not expose text. */ }
  return await readCopiedImage(clipboard,decodeImage) ?? text;
}
