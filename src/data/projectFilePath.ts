export const localFile = (value: string) => {
  if (/^file:/i.test(value)) { try { const url = new URL(value); return !url.hostname || url.hostname === 'localhost'; } catch { return false; } }
  return !!value && !value.startsWith('#') && !/^[a-z][\w+.-]*:/i.test(value) && !value.startsWith('//') || /^[a-z]:[\\/]/i.test(value);
};

/** Portable, project-relative identity for a registered file; never a filesystem read. */
export function projectFilePath(value?: string) {
  if (!value || value.length > 8192 || /[:?#\u0000-\u001f\u007f]/.test(value)) return;
  const parts = value.replace(/\\/g, '/').split('/');
  if (parts[0] === '.') parts.shift();
  return parts.every(part => part && part !== '.' && part !== '..') ? parts.join('/') : undefined;
}

/** A submitted document can describe a file even when there is no stored attachment. Do not treat sample code as a file declaration. */
export function markdownFileReferences(markdown: string, localSpaces=false) {
  const prose = markdown.replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '').replace(/(`+)[^\n]*?\1/g, '');
  // Agent Markdown may contain an unescaped absolute path with spaces.
  // Only opt in for the display of known local attachments, not for indexing.
  const links=localSpaces?prose.replace(/(!?\[[^\]\n]*\]\()((?:\/(?!\/)|[a-z]:[\\/]|file:\/\/\/|\.\.?\/)[^()<>\r\n"]{1,8192}\.[a-z0-9]{1,8})\)/gi,
    (_,prefix:string,file:string)=>prefix+'<'+file+'>)'):prose;
  return [...links.matchAll(/(!?)\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+["'][^\n]*?["'])?\s*\)/g)].map(match => ({
    label: match[2], address: match[3] ?? match[4], image: match[1] === '!',
  }));
}
