/** Interpret escaped line breaks in legacy Markdown without rewriting stored results. */
export function taskOutputMarkdown(value: string) {
  if (value.includes('\n') || !value.includes('\\n\\n')) return value;
  const start = value.trimStart();
  if (!start.startsWith('#') && !start.startsWith('|') && !start.startsWith('- ')) return value;
  return value.replace(/(?:\\r)?\\n/g, '\n');
}
