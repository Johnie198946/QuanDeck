// A common Agent format is “**小标题：**正文”. CommonMark treats the closing
// stars after Chinese punctuation as literal when the next character is text.
interface MarkdownNode {
  type: string;
  value?: string;
  children?: MarkdownNode[];
  position?: { start: { offset?: number } };
}

export function remarkChineseLabels() {
  return (tree: MarkdownNode, file: { value: unknown }) => {
    if (typeof file.value !== 'string') return;
    const source = file.value;
    function visit(node: MarkdownNode) {
      const first = node.children?.[0];
      if (node.type === 'paragraph' && first?.type === 'text' && first.value) {
        const label = /^\*\*([\p{Script=Han}][^*\n]{0,45}：)\*\*(?=[\p{L}\p{N}])/u.exec(first.value);
        const offset = first.position?.start.offset;
        if (label && offset !== undefined && source.startsWith(label[0], offset)) {
          node.children?.splice(0, 1, { type: 'strong', children: [{ type: 'text', value: label[1] }] },
            { type: 'text', value: first.value.slice(label[0].length) });
        }
      } else {
        node.children?.forEach(visit);
      }
    }
    visit(tree);
  };
}
