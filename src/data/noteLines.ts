// Shared by change history and row anchors. Trim identical ends before allocating the diff table.
export function matchingNoteLines(left: string[], right: string[]): [number, number][] {
  const matches: [number, number][] = [];
  let start = 0, end = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) {
    matches.push([start, start]);
    start++;
  }
  while (start + end < left.length && start + end < right.length &&
    left[left.length - end - 1] === right[right.length - end - 1]) end++;
  const height = left.length - start - end, width = right.length - start - end;
  if ((height + 1) * (width + 1) <= 90_000) {
    const stride = width + 1, scores = new Uint16Array((height + 1) * stride);
    for (let a = height - 1; a >= 0; a--)
      for (let b = width - 1; b >= 0; b--)
        scores[a * stride + b] = left[start + a] === right[start + b] ? 1 + scores[(a + 1) * stride + b + 1] :
          Math.max(scores[(a + 1) * stride + b], scores[a * stride + b + 1]);
    let a = 0, b = 0;
    while (a < height && b < width) {
      if (left[start + a] === right[start + b]) matches.push([start + a++, start + b++]);
      else if (scores[(a + 1) * stride + b] >= scores[a * stride + b + 1]) a++;
      else b++;
    }
  } else {
    // Common unique lines supply ordered anchors even for book-length notes.
    const positions = new Map<string, number>();
    right.slice(start, right.length - end).forEach((line, i) => positions.set(line, positions.has(line) ? -1 : start + i));
    let last = start - 1;
    for (let i = start; i < left.length - end; i++) {
      const position = positions.get(left[i]) ?? -1;
      if (position > last) { matches.push([i, position]); last = position; }
    }
  }
  for (let offset = end; offset > 0; offset--) matches.push([left.length - offset, right.length - offset]);
  return matches;
}
