// Markdown copied from a chat or a document can arrive as plain text only.
// Require the divider row so prose containing a vertical bar stays prose.
export function markdownRows(text: string): string[][] | undefined {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2 || !lines[0].includes("|") || !lines[1].includes("|")) return;
  const split = (line: string) => line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|"));
  const header = split(lines[0]);
  const divider = split(lines[1]);
  if (header.length !== divider.length || !divider.every(cell => /^:?-{1,}:?$/.test(cell))) return;
  if (!lines.slice(2).every(line => line.includes("|"))) return;
  return [header, ...lines.slice(2).map(split)];
}
