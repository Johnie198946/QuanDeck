import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import limits from './question-limits.json' with {type:'json'};

export const collectAccelerator = 'CommandOrControl+Shift+Alt+C';
const max = limits.quoteChars;

// Copy before raising QuanDeck, and only accept a fresh pasteboard item.
const macCopy = `
ObjC.import('AppKit');
const board = $.NSPasteboard.generalPasteboard;
const workspace = $.NSWorkspace.sharedWorkspace;
const pid = workspace.frontmostApplication.processIdentifier;
const before = board.changeCount;
let result = '';
Application('System Events').keystroke('c', {using:['command down']});
for (let i = 0; i < 35; i++) {
  delay(0.04);
  if (workspace.frontmostApplication.processIdentifier !== pid) break;
  if (board.changeCount === before) continue;
  const version = board.changeCount;
  const value = ObjC.unwrap(board.stringForType($.NSPasteboardTypeString));
  if (board.changeCount !== version) break;
  if (typeof value === 'string') result = JSON.stringify(value.slice(0, ${max + 1}));
  break;
}
result;
`;

const windowsCopy = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Name ClipboardSource -Namespace QuanDeck -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern uint GetClipboardSequenceNumber();
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern System.IntPtr GetForegroundWindow();
'@
$source = [QuanDeck.ClipboardSource]::GetForegroundWindow()
$before = [QuanDeck.ClipboardSource]::GetClipboardSequenceNumber()
[System.Windows.Forms.SendKeys]::SendWait('^c')
for ($i = 0; $i -lt 35; $i++) {
  Start-Sleep -Milliseconds 40
  if ([QuanDeck.ClipboardSource]::GetForegroundWindow() -ne $source) { break }
  $version = [QuanDeck.ClipboardSource]::GetClipboardSequenceNumber()
  if ($version -eq $before) { continue }
  try { $value = [System.Windows.Forms.Clipboard]::GetText() } catch { continue }
  if ([QuanDeck.ClipboardSource]::GetClipboardSequenceNumber() -ne $version) { break }
  ConvertTo-Json -Compress -InputObject $value.Substring(0, [Math]::Min(${max + 1}, $value.Length))
  break
}
`;

export async function captureExternalSelection(platform = process.platform, run = promisify(execFile)) {
  const options = {encoding:'utf8', timeout:8000, maxBuffer:65536, windowsHide:true};
  try {
    const result = platform === 'darwin'
      ? await run('/usr/bin/osascript', ['-l','JavaScript','-e',macCopy], options)
      : await run('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',windowsCopy], options);
    const value = result.stdout.trim() ? JSON.parse(result.stdout.trim()) : '';
    // Native helpers return at most max + 1 UTF-16 units. Check that size
    // before normalizing so a truncated selection can never be accepted.
    if (typeof value === 'string' && value.length > max) return {error:'选段超过 ' + max + ' 字，请分段收藏。'};
    const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
    return text ? {text} : {error:'没有读取到选中的文字。请先选择可复制的文字。'};
  } catch {
    return {error:platform === 'darwin'
      ? '无法读取选段。请检查 QuanDeck 的辅助功能和 System Events 自动化权限。'
      : '无法读取选段。请在原应用中确认选中的文字可以复制。'};
  }
}
