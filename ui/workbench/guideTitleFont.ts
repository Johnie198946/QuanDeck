import '../../src/assets/journey-ink/journey-ink.css';

// The supplied ink font covers only part of the Chinese character set. Keep a
// title in one typeface when the title includes dates, Latin text or missing ink.
let coverage: Array<[number, number]> | undefined;

export function guideTitleFont(title: string) {
  if (!coverage?.length) {
    coverage = [];
    for (const face of document.fonts) {
      if (face.family.replace(/["']/g, '') !== 'Journey Ink Acceptance') continue;
      for (const range of face.unicodeRange.split(',')) {
        const [start, end] = range.trim().slice(2).split('-');
        coverage.push([parseInt(start, 16), parseInt(end ?? start, 16)]);
      }
    }
    coverage.sort(([a], [b]) => a - b);
  }
  const supported = Array.from(title.trim()).every(character => {
    const code = character.codePointAt(0)!;
    // Ranges from separate unicode shards are disjoint.
    let low = 0, high = coverage!.length - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1;
      const [first, last] = coverage![mid];
      if (code < first) high = mid - 1;
      else if (code > last) low = mid + 1;
      else return true;
    }
    return false;
  });
  return supported && coverage.length ? 'qsg-ink-title' : undefined;
}
