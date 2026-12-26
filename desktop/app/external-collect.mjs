import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import limits from './question-limits.json' with {type:'json'};

export const collectAccelerator = 'CommandOrControl+Shift+Alt+C';
const max = limits.quoteChars;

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

export async function captureExternalSelection(platform = process.platform, run = promisify(execFile), clipboard, {helper, anchor, decodeImage} = {}) {
  const options = {encoding:'utf8', timeout:8000, maxBuffer:65536, windowsHide:true};
  try {
    const result = platform === 'darwin'
      ? helper && await run(helper, [String(process.pid), '--capture', String(max),
          ...(anchor ? [anchor] : [])], options)
      : await run('powershell.exe', ['-NoLogo','-NoProfile','-NonInteractive','-STA','-Command',windowsCopy], options);
    const value = result?.stdout.trim() ? JSON.parse(result.stdout.trim()) : '';
    // Native helpers return at most max + 1 UTF-16 units. Check that size
    // before normalizing so a truncated selection can never be accepted.
    if (typeof value === 'string' && value.length > max) return {error:'选段超过 ' + max + ' 字，请分段收藏。'};
    const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
    if (text) return {text};
    const copied=await readCopiedContent(clipboard,decodeImage);
    return copied ?? {error:'没有读取到可收藏的文字或图片。请先在原应用中复制。'};
  } catch {
    return await readCopiedContent(clipboard,decodeImage) ?? {error:platform === 'darwin'
      ? '无法读取选段。请检查 QuanDeck 的辅助功能权限，或先复制后从菜单栏收藏。'
      : '无法读取选段。请在原应用中确认选中的文字可以复制。'};
  }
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
  const picture=await readCopiedImage(clipboard,decodeImage);
  if(picture)return picture;
  try {
    const text = (await clipboard.readText()).replace(/\r\n?/g,'\n').trim();
    if (text.length > max) return {error:'选段超过 '+max+' 字，请分段收藏。'};
    if (text) return {text};
  } catch { return; }
}
