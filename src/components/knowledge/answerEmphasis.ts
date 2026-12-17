type SourcePoint = { line: number; column: number; offset?: number };

type AnswerNode = {
  type: string;
  value?: string;
  children?: AnswerNode[];
  data?: { hProperties?: Record<string, unknown> };
  position?: { start: SourcePoint; end: SourcePoint };
};

const text = (value: string): AnswerNode => ({ type: 'text', value });
const strong = (child: AnswerNode): AnswerNode => ({ type: 'strong', children: [child], position: child.position });
const colors = ['jade', 'blue', 'amber'] as const;

// GFM can read **标签：**正文 and **标签： **正文 as plain text when the two
// adjacent characters are CJK punctuation and a letter. Work on parsed prose
// so code, escaped examples, link destinations and stored Markdown stay intact.
function repair(node: AnswerNode, source: string): AnswerNode[] {
  if (!node.position) return [node];
  if (node.type === 'strong' && node.children?.some(child => child.type === 'strong')) {
    // With a second bold phrase on the same line, the parser can invert the
    // emphasis: **日期。**接着前往**车站**. Correct only that delimiter pattern.
    const raw = source.slice(node.position.start.offset, node.position.end.offset);
    const [left, middle, right] = node.children;
    if (node.children.length === 3 && left.type === 'text' && middle.type === 'strong' &&
        middle.children?.length === 1 && middle.children[0].type === 'text' && right.type === 'text' &&
        /^\*\*[^*\n]*[。！？，、；：）】」』]\*\*[\p{L}\p{N}][^*\n]*\*\*[^*\n]+\*\*$/u.test(raw)) {
      return [strong(left), middle.children[0], strong(right)];
    }
  }
  if (node.type !== 'text' || !node.value?.includes('**')) return [node];
  const {line, column, offset} = node.position.start;
  if (offset === undefined) return [node];
  const raw = source.slice(offset, node.position.end.offset);
  if (raw.includes('\\*')) return [node];

  // Markdown-to-HTML conversion drops points that lack a line and column.
  const pointAt = (index: number): SourcePoint => {
    const lines = raw.slice(0, index).split(/\r\n|\r|\n/u);
    return {
      line: line + lines.length - 1,
      column: lines.length === 1 ? column + index : lines.at(-1)!.length + 1,
      offset: offset + index,
    };
  };
  const parts: AnswerNode[] = [];
  let cursor = 0;
  let rawCursor = 0;
  const segment = (value:string) => {
    const start = raw.indexOf(value, rawCursor);
    if (start<0) return text(value);
    rawCursor = start + value.length;
    return {...text(value),position:{start:pointAt(start),end:pointAt(rawCursor)}};
  };
  for (const hit of node.value.matchAll(/(?<!\*)\*\*([^*\n]+?)\*\*(?!\*)/gu)) {
    const label = hit[1].trimEnd(), end = hit.index! + hit[0].length;
    if (!label || !raw.includes(hit[0])) continue;
    const tightPunctuation = /\p{P}$/u.test(label) && /^[\p{L}\p{N}]/u.test(node.value.slice(end));
    if (hit[1] === label && !tightPunctuation) continue;
    if (hit.index! > cursor) parts.push(segment(node.value.slice(cursor, hit.index)));
    parts.push(strong(segment(label.trimStart())));
    cursor = end;
  }
  if (!parts.length) return [node];
  if (cursor < node.value.length) parts.push(segment(node.value.slice(cursor)));
  return parts;
}

// Older writers saved <strong><br></strong> as a paragraph made of two
// lines of **. Keep the original offsets, including for text after the gap.
export function noteBlankLines(options?:{compact?:boolean}) {
  return (root: AnswerNode, file: { toString(): string }) => {
    const source = file.toString();
    root.children = root.children?.filter(block => {
      if (block.type !== 'paragraph' || !block.position) return true;
      const {start, end} = block.position;
      if (start.line + 1 === end.line && /^\*\*\r?\n\*\*$/u.test(source.slice(start.offset, end.offset))) {
        if (options?.compact) return false;
        block.children = [{type:'break'}];
      }
      return true;
    });
  };
}

export function answerEmphasis(options?: {starts?: ReadonlySet<string>}) {
  return (root: AnswerNode, file: { toString(): string }) => {
    const source = file.toString();
    const tones = new Map<string, string>();
    function visit(node: AnswerNode, inHeading: boolean) {
      if (!node.children) return;
      node.children = node.children.flatMap(child => repair(child, source));
      if (node.type === 'strong' && !inHeading && node.children.every(child => child.type === 'text')) {
        const label = node.children.map(child => child.value).join('').trim();
        // Keep an emphasized sentence bold, reserving capsules for short anchors.
        if (label && label.length <= 22 && !/[\n。！？；，!?;]/u.test(label)) {
          const tone = tones.get(label) ?? colors[tones.size % colors.length];
          tones.set(label, tone);
          node.data = { ...node.data, hProperties: { ...node.data?.hProperties, 'data-answer-highlight': tone } };
        }
      }
      for (const child of node.children) visit(child, inHeading || node.type === 'heading');
    }
    for (const block of root.children ?? []) {
      const start = block.position?.start.offset;
      if (start !== undefined && options?.starts?.size) {
        const end = source.indexOf('\n', start);
        if (options.starts.has(source.slice(start, end < 0 ? source.length : end))) tones.clear();
      }
      visit(block, false);
    }
  };
}
