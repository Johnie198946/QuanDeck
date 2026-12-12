interface MarkdownElement {
  type: string;
  tagName?: string;
  value?: string;
  children?: MarkdownElement[];
}

function textOf(node: MarkdownElement): string {
  return node.value ?? node.children?.map(textOf).join('') ?? '';
}

// Apply only to the displayed reply. Copying or editing the original Markdown keeps its sources.
export function rehypeReplyPhotos() {
  function visit(node: MarkdownElement) {
    const children = node.children;
    if (!children) return;
    for (let index = children.length - 1; index >= 0; index--) {
      const child = children[index];
      visit(child);
      if (child.tagName !== 'a') continue;
      const pictures = child.children?.filter(part => part.tagName === 'img');
      if (pictures?.length) {
        child.children = child.children!.filter(part => part.tagName !== 'img');
        children.splice(index, textOf(child).trim() ? 0 : 1, ...pictures);
        continue;
      }
      if (!/^(?:查看)?(?:图片|照片|配图|摄影)来源[\s↗]*$|^(?:image|photo) (?:source|credit)s?$/iu.test(textOf(child).trim())) continue;
      const before = children[index - 1], after = children[index + 1];
      if (before?.type === 'text' && after?.type === 'text' && /[（(]\s*$/u.test(before.value!) && /^\s*[）)]/u.test(after.value!)) {
        before.value = before.value!.replace(/[（(]\s*$/u, '');
        after.value = after.value!.replace(/^\s*[）)]/u, '');
      }
      if (before?.type === 'text' && /\s*[·|｜]\s*$/u.test(before.value!)) {
        before.value = before.value!.replace(/\s*[·|｜]\s*$/u, '');
      } else if (after?.type === 'text') {
        after.value = after.value!.replace(/^\s*[·|｜]\s*/u, '');
      }
      children.splice(index, 1);
    }
  }
  return visit;
}
